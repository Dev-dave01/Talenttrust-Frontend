'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { listContracts, type EscrowContract } from '@/lib/api';
import { buildPartyStatement, partyStatementToCsv, type PartyRole } from '@/lib/escrowPartyStatement';
import { downloadCsv } from '@/lib/exportContracts';
import { useWallet } from '@/components/wallet/WalletProvider';

function formatAmount(amount: number, token: string): string {
  if (!Number.isFinite(amount)) return `- ${token}`;
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 7 })} ${token}`;
}

function formatDate(value?: string): string {
  if (!value) return '?';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

export function PartyStatementPage() {
  const { state } = useWallet();
  const address = state.type === 'connected' || state.type === 'wrong-network' || state.type === 'network-unreadable'
    ? state.address
    : null;

  const [role, setRole] = useState<PartyRole>('both');
  const [contracts, setContracts] = useState<EscrowContract[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!address) {
      setContracts(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    listContracts({ party: address })
      .then((data) => {
        if (cancelled) return;
        setContracts(data);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError((e as Error)?.message || 'Failed to load statement.');
        setContracts(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [address]);

  const statement = useMemo(() => {
    if (!address || !contracts) return null;
    return buildPartyStatement(contracts, address, role);
  }, [address, contracts, role]);

  if (!address) {
    return (
      <div className="card" role="status" aria-live="polite">
        <h2>Connect a wallet</h2>
        <p className="muted">Connect your wallet to view a cross-escrow statement for your address. No statement data is fetched while disconnected.</p>
      </div>
    );
  }

  return (
    <div className="stack" style={{ display: 'grid', gap: 16 }}>
      <div className="card">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end', justifyContent: 'space-between' }}>
          <div>
            <div className="small muted">Connected wallet</div>
            <div style={{ wordBreak: 'break-all' }}>{address}</div>
          </div>
          <label className="field" style={{ minWidth: 180 }}>
            <span>Role filter</span>
            <select className="input" value={role} onChange={(e) => setRole(e.target.value as PartyRole)} aria-label="Role filter">
              <option value="both">Client + freelancer</option>
              <option value="client">Client only</option>
              <option value="freelancer">Freelancer only</option>
            </select>
          </label>
        </div>
      </div>

      {loading && <div className="card muted" role="status" aria-live="polite">Loading statement?</div>}
      {error && <div className="card alert alert-error" role="alert">{error}</div>}

      {!loading && !error && statement && (
        <>
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <h2 style={{ margin: 0 }}>Totals</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => downloadCsv(partyStatementToCsv(statement), `talenttrust-party-statement-${address.slice(0, 8)}.csv`)}
                disabled={statement.rows.length === 0}
              >
                Export CSV
              </button>
            </div>
            <div className="grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginTop: 12 }}>
              <div><div className="small muted">Escrows</div><strong>{statement.totals.escrowCount}</strong></div>
              <div><div className="small muted">Total budget</div><strong>{formatAmount(statement.totals.totalBudget, 'units')}</strong></div>
              <div><div className="small muted">Funded</div><strong>{formatAmount(statement.totals.funded, 'units')}</strong></div>
              <div><div className="small muted">Released to freelancer</div><strong>{formatAmount(statement.totals.releasedToFreelancer, 'units')}</strong></div>
              <div><div className="small muted">Refunded to client</div><strong>{formatAmount(statement.totals.refundedToClient, 'units')}</strong></div>
              <div><div className="small muted">Held in escrow</div><strong>{formatAmount(statement.totals.heldInEscrow, 'units')}</strong></div>
            </div>
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Escrows</h2>
            {statement.rows.length === 0 ? (
              <p className="muted" role="status">No escrows found for this wallet and filter.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Title</th>
                      <th>Status</th>
                      <th>Role</th>
                      <th>Funded</th>
                      <th>Released</th>
                      <th>Refunded</th>
                      <th>Held</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statement.rows.map((row) => (
                      <tr key={row.id}>
                        <td>#{row.id}</td>
                        <td>
                          <Link href={`/contracts`}>{row.title}</Link>
                        </td>
                        <td>{row.status}</td>
                        <td>{row.role}</td>
                        <td>{formatAmount(row.fundedAmount, row.token)}</td>
                        <td>{formatAmount(row.releasedToFreelancer, row.token)}</td>
                        <td>{formatAmount(row.refundedToClient, row.token)}</td>
                        <td>{formatAmount(row.heldInEscrow, row.token)}</td>
                        <td>{formatDate(row.updatedAt || row.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
