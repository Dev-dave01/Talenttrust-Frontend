'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getRevisions, type ContractRevision } from '@/lib/api';
import { expandRevisionChanges } from '@/lib/revisionDiff';

type Status = 'idle' | 'loading' | 'ready' | 'error';

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return 'none';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 404) return 'Revision history is not available for this escrow.';
    if (err.kind === 'schema') {
      return 'Revision history could not be read because the API returned unexpected data.';
    }
    return err.userMessage || err.message;
  }
  return 'Could not load revision history. Please try again.';
}

export function RevisionHistory({ id }: { id: number }) {
  const [revisions, setRevisions] = useState<ContractRevision[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(false);
  const mounted = useRef(false);
  const requestSeq = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestSeq.current += 1;
    };
  }, []);

  const load = useCallback(async () => {
    if (loaded.current) return;
    loaded.current = true;
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setStatus('loading');
    setError(null);

    try {
      const data = await getRevisions(id);
      if (!mounted.current || seq !== requestSeq.current) return;
      setRevisions([...data].sort((a, b) => b.revision - a.revision));
      setStatus('ready');
    } catch (err) {
      if (!mounted.current || seq !== requestSeq.current) return;
      loaded.current = false;
      setError(errorMessage(err));
      setStatus('error');
    }
  }, [id]);

  return (
    <details
      className="card revision-history"
      onToggle={(event) => {
        if (event.currentTarget.open) void load();
      }}
    >
      <summary className="revision-summary">Revision history</summary>

      {status === 'idle' && <p className="small muted">Open to see how this escrow changed over time.</p>}

      {status === 'loading' && (
        <p role="status" className="small muted">
          Loading revision history…
        </p>
      )}

      {status === 'error' && (
        <div className="revision-error stack" role="alert">
          <p className="small">{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {status === 'ready' && revisions.length === 0 && (
        <p role="status" className="small muted">
          No revisions have been recorded for this escrow.
        </p>
      )}

      {status === 'ready' && revisions.length > 0 && (
        <ol className="revision-list">
          {revisions.map((revision) => (
            <li key={revision.revision} className="revision-item">
              <h3>Revision {revision.revision}</h3>
              <p className="small muted">
                <time dateTime={revision.at}>{formatTimestamp(revision.at)}</time>
                {revision.actor && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="mono">{revision.actor}</span>
                  </>
                )}
              </p>
              <dl className="kv revision-diff">
                {expandRevisionChanges(revision).map((change, index) => (
                  <div key={`${revision.revision}-${change.field}-${index}`}>
                    <dt className="mono">{change.field}</dt>
                    <dd>
                      <span className="revision-old">{formatValue(change.from)}</span>
                      <span aria-hidden="true"> → </span>
                      <span className="revision-new">{formatValue(change.to)}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
