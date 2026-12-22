'use client';

import { FormEvent, RefObject, useEffect, useRef, useState } from 'react';
import {
  MilestoneBuilder,
  newMilestone,
  validateMilestones,
  type MilestoneInput,
  type MilestoneValidation,
} from '@/components/MilestoneBuilder';
import { ApiError, apiWithMeta, EscrowContract, unwrapContract } from '@/lib/api';
import { useEscrowMutation } from '@/hooks/useEscrowMutation';
import { CONTRACTS_PREFIX } from '@/lib/swr';

interface EditEscrowDialogProps {
  contract: EscrowContract;
  etag: string | null;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

interface ConflictState {
  contract: EscrowContract;
  etag: string | null;
}

function milestonesAsInputs(contract: EscrowContract): MilestoneInput[] {
  return contract.milestones.map((milestone) =>
    newMilestone(milestone.title, String(milestone.amount)),
  );
}

export function EditEscrowDialog({ contract, etag, triggerRef, onClose }: EditEscrowDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(contract.title);
  const [milestones, setMilestones] = useState(() => milestonesAsInputs(contract));
  const [milestoneErrors, setMilestoneErrors] = useState<MilestoneValidation | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [saving, setSaving] = useState(false);
  const { run, sync } = useEscrowMutation();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      triggerRef.current?.focus();
    };
  }, [triggerRef]);

  const close = () => {
    dialogRef.current?.close();
    onClose();
  };

  const save = async (currentEtag: string | null = etag) => {
    const nextTitle = title.trim();
    const nextMilestoneErrors = validateMilestones(milestones);
    setTitleError(nextTitle ? null : 'Enter an escrow title.');
    setMilestoneErrors(nextMilestoneErrors);
    setSubmitError(null);
    if (!nextTitle || !nextMilestoneErrors.valid) return;
    if (!currentEtag) {
      setSubmitError('A current ETag is unavailable, so this escrow cannot be safely edited. Refresh and try again.');
      return;
    }

    setSaving(true);
    try {
      const result = await run(contract.id, 'edit', {
        body: {
          title: nextTitle,
          milestones: milestones.map((milestone) => ({
            title: milestone.title.trim(),
            amount: Number(milestone.amount.trim()),
          })),
        },
        headers: { 'If-Match': currentEtag },
      });
      if (!result.contract) {
        const latestResponse = await apiWithMeta<unknown>(`${CONTRACTS_PREFIX}/${contract.id}`, { retries: 0 });
        const latest = unwrapContract(latestResponse.data);
        if (!latest) throw new Error('The saved escrow could not be refreshed. Reload the page to see the latest version.');
        await sync(latest);
      }
      close();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 409 || error.status === 412)) {
        try {
          const response = await apiWithMeta<unknown>(`${CONTRACTS_PREFIX}/${contract.id}`, { retries: 0 });
          const latest = unwrapContract(response.data);
          if (!latest) throw new Error('The latest escrow response was invalid.');
          await sync(latest);
          setConflict({ contract: latest, etag: response.etag });
          setSubmitError(null);
        } catch (refreshError) {
          setSubmitError(
            refreshError instanceof Error
              ? `The escrow changed, but its latest version could not be loaded: ${refreshError.message}`
              : 'The escrow changed, but its latest version could not be loaded.',
          );
        }
      } else {
        setSubmitError(error instanceof Error ? error.message : 'Could not update the escrow. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save();
  };

  const reapply = () => {
    if (!conflict) return;
    const latest = conflict.contract;
    setConflict(null);
    void save(conflict.etag);
    if (latest.status !== 'Created') {
      setConflict({ ...conflict, etag: null });
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="dispute-dialog"
      aria-labelledby="edit-escrow-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) close();
      }}
    >
      <form className="dispute-form" onSubmit={submit} noValidate aria-busy={saving}>
        <div className="dispute-heading">
          <div>
            <h2 id="edit-escrow-title">Edit escrow</h2>
            <p className="muted">Escrow #{contract.id}: {contract.title}</p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={close} disabled={saving}>
            Close
          </button>
        </div>

        <div className="field">
          <label htmlFor="edit-escrow-name">Title</label>
          <input
            id="edit-escrow-name"
            className="input"
            value={title}
            disabled={saving}
            onChange={(event) => setTitle(event.target.value)}
            aria-invalid={Boolean(titleError)}
            aria-describedby={titleError ? 'edit-escrow-name-error' : undefined}
          />
          {titleError && <span id="edit-escrow-name-error" className="field-error">{titleError}</span>}
        </div>

        <MilestoneBuilder
          milestones={milestones}
          onChange={setMilestones}
          currencySymbol={contract.token}
          errors={milestoneErrors}
        />

        {conflict && (
          <section className="alert alert-error" aria-labelledby="edit-conflict-heading">
            <h3 id="edit-conflict-heading">This escrow changed since you opened it</h3>
            <p>The current server version is shown below. Review it before choosing whether to reapply your draft.</p>
            <p><strong>Server title:</strong> {conflict.contract.title}</p>
            <p><strong>Server milestones:</strong></p>
            <ul>
              {conflict.contract.milestones.map((milestone) => (
                <li key={`${milestone.index}-${milestone.title}`}>
                  {milestone.title} — {milestone.amount} {conflict.contract.token}
                </li>
              ))}
            </ul>
            {conflict.contract.status !== 'Created' && (
              <p>This escrow is no longer in Created status, so your changes cannot be reapplied.</p>
            )}
            {!conflict.etag && <p>A current ETag is unavailable, so your changes cannot be safely reapplied.</p>}
            <div className="row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving || !conflict.etag || conflict.contract.status !== 'Created'}
                onClick={reapply}
              >
                Reapply my changes
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => {
                  setTitle(conflict.contract.title);
                  setMilestones(milestonesAsInputs(conflict.contract));
                  setMilestoneErrors(null);
                  setTitleError(null);
                  setConflict(null);
                  setSubmitError(null);
                }}
              >
                Discard my changes
              </button>
            </div>
          </section>
        )}

        {submitError && <div className="alert alert-error" role="alert">{submitError}</div>}

        <div className="row dispute-actions">
          <button type="submit" className="btn btn-primary" disabled={saving || Boolean(conflict)}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={close} disabled={saving}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
