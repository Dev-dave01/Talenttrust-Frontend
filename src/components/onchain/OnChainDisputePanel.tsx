'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { buildOpenDisputeTx, buildResolveDisputeTx, formatStroops, type OnChainEscrow } from '@/lib/stellar/escrow';
import { simulateSignSubmit, type TxStatus } from '@/lib/stellar/submit';
import { parseContractError } from '@/lib/stellar/errors';
import { explorerTxUrl } from '@/lib/stellar/config';
import { isTransactionCancelled } from '@/lib/stellar/transaction';
import { previewSplit, parsePercent } from '@/components/disputes/ResolveDisputeForm';
import type { ActionGuards } from './OnChainEscrowActions';

type Props = {
  id: number;
  escrow: OnChainEscrow;
  address: string | null;
  guards: Pick<ActionGuards, 'canDispute' | 'canResolve'>;
  disabled?: boolean;
  onBusy?: boolean;
  onAfterSuccess?: () => Promise<void> | void;
};

const STATUS_LABELS: Record<TxStatus, string> = {
  idle: '',
  simulating: 'Simulating transaction…',
  awaiting_signature: 'Waiting for signature…',
  submitting: 'Submitting…',
  confirmed: 'Confirmed!',
  error: '',
};

function xlm(stroops: bigint): string {
  return `${formatStroops(stroops)} XLM`;
}

export default function OnChainDisputePanel({
  id,
  escrow,
  address,
  guards,
  disabled = false,
  onBusy = false,
  onAfterSuccess,
}: Props) {
  const [txStatus, setTxStatus] = useState<TxStatus>('idle');
  const [txError, setTxError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'open' | 'resolve' | null>(null);
  const [bps, setBps] = useState(5000);
  const [percent, setPercent] = useState('50');
  const [bondToOpener, setBondToOpener] = useState(true);
  const controllerRef = useRef<AbortController | null>(null);

  const held = escrow.fundedAmount - escrow.releasedAmount;
  const split = previewSplit(Number(held), bps);
  const valid = parsePercent(percent) !== null;

  useEffect(() => () => controllerRef.current?.abort(), []);

  const run = useCallback(
    async (buildFn: () => Promise<{ xdr: string; networkPassphrase: string }>) => {
      if (!address) return;
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setTxStatus('idle');
      setTxError(null);
      setTxHash(null);
      try {
        const { xdr } = await buildFn();
        const hash = await simulateSignSubmit(
          xdr,
          address,
          (status, detail) => {
            if (controller.signal.aborted) return;
            setTxStatus(status);
            if (status === 'confirmed' && detail) setTxHash(detail);
          },
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setTxHash(hash);
        setTxStatus('confirmed');
        setConfirmAction(null);
        await onAfterSuccess?.();
      } catch (err) {
        if (isTransactionCancelled(err) || controller.signal.aborted) return;
        setTxStatus('error');
        setTxError(parseContractError(err));
      }
    },
    [address, onAfterSuccess],
  );

  const updatePercent = (value: string) => {
    setPercent(value);
    const next = parsePercent(value);
    if (next !== null) setBps(next);
  };

  const canAct = !disabled && !onBusy && txStatus !== 'simulating' && txStatus !== 'awaiting_signature' && txStatus !== 'submitting';

  return (
    <div className="stack onchain-dispute-panel">
      <h3>Dispute</h3>

      {guards.canDispute && (
        <div className="stack">
          <p className="small muted">Open a dispute if the work or payment cannot be agreed. This action is signed by your connected wallet.</p>
          {confirmAction !== 'open' ? (
            <button type="button" className="btn btn-secondary" disabled={!canAct} onClick={() => setConfirmAction('open')}>
              Raise dispute
            </button>
          ) : (
            <div className="notice stack">
              <p className="small">
                Confirm: open a dispute for escrow #{id}. This will lock the contract on-chain until an arbiter resolves it.
              </p>
              <div className="row">
                <button type="button" className="btn btn-primary btn-sm" disabled={!canAct} onClick={() => void run(() => buildOpenDisputeTx(id, address!))}>
                  Confirm dispute
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={!canAct} onClick={() => setConfirmAction(null)}>
                  Go back
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {guards.canResolve && (
        <div className="stack">
          <p className="small muted">
            Held for dispute: <strong>{xlm(held)}</strong>. Confirm a split before signing the resolution.
          </p>
          <label>
            <span className="small">Freelancer share (%)</span>
            <input
              className="input"
              type="number"
              min="0"
              max="100"
              step="0.01"
              inputMode="decimal"
              value={percent}
              aria-label="Freelancer share percent"
              onChange={(event) => updatePercent(event.target.value)}
              disabled={!canAct}
            />
          </label>
          <input
            className="resolve-slider"
            type="range"
            min="0"
            max="10000"
            step="1"
            value={bps}
            aria-label="Freelancer share"
            onChange={(event) => {
              const next = Number(event.target.value);
              setBps(next);
              setPercent((next / 100).toFixed(2).replace(/\.?0+$/, ''));
            }}
            disabled={!canAct}
          />
          <div className="row resolve-presets" aria-label="Payout split presets">
            {[0, 2500, 5000, 7500, 10000].map((preset) => (
              <button
                key={preset}
                type="button"
                className="btn btn-secondary btn-sm"
                aria-pressed={bps === preset}
                disabled={!canAct}
                onClick={() => {
                  setBps(preset);
                  setPercent((preset / 100).toString());
                }}
              >
                {preset / 100}%
              </button>
            ))}
          </div>
          <dl className="resolve-preview" aria-live="polite">
            <div>
              <dt>Freelancer receives</dt>
              <dd>{xlm(BigInt(split.freelancer))}</dd>
            </div>
            <div>
              <dt>Client refunded</dt>
              <dd>{xlm(BigInt(split.client))}</dd>
            </div>
          </dl>
          <label className="row small">
            <input
              type="checkbox"
              checked={bondToOpener}
              onChange={(event) => setBondToOpener(event.target.checked)}
              disabled={!canAct}
            />
            Return dispute bond to the opener
          </label>
          {!valid && <p className="small alert alert-error" role="alert">Enter a percentage from 0 to 100 with up to two decimal places.</p>}

          {confirmAction !== 'resolve' ? (
            <button type="button" className="btn btn-primary" disabled={!canAct || !valid} onClick={() => setConfirmAction('resolve')}>
              Review resolution
            </button>
          ) : (
            <div className="notice stack">
              <p className="small">
                Confirm: freelancer receives {xlm(BigInt(split.freelancer))}; client is refunded {xlm(BigInt(split.client))}.
                The dispute bond will {bondToOpener ? 'be returned to the opener' : 'go to the counterparty'}.
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!canAct || !valid}
                  onClick={() => void run(() => buildResolveDisputeTx(address!, id, bps, bondToOpener))}
                >
                  Confirm resolution
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={!canAct} onClick={() => setConfirmAction(null)}>
                  Change split
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {txStatus !== 'idle' && txStatus !== 'error' && txStatus !== 'confirmed' && (
        <p role="status" aria-live="polite" className="tx-progress small muted">
          {STATUS_LABELS[txStatus]}
        </p>
      )}
      {txStatus === 'confirmed' && (
        <p role="status" className="alert tx-progress tx-progress-ok small">
          Confirmed!{' '}
          {txHash && (
            <a href={explorerTxUrl(txHash)} target="_blank" rel="noopener noreferrer" className="alert-link">
              View on Explorer
            </a>
          )}
        </p>
      )}
      {txStatus === 'error' && (
        <p role="alert" className="alert alert-error tx-progress small">
          {txError ?? 'An error occurred.'}
        </p>
      )}
    </div>
  );
}
