import { describe, it, expect } from 'vitest';
import { buildPartyStatement } from '@/lib/escrowPartyStatement';
import type { EscrowContract } from '@/lib/api';

const base = (over: Partial<EscrowContract> = {}): EscrowContract => ({
  id: 1,
  title: 'Escrow',
  client: 'GCLIENT',
  freelancer: 'GFREELANCER',
  token: 'USDC',
  milestones: [{ index: 0, title: 'Work', amount: 100, released: false }],
  totalAmount: 100,
  fundedAmount: 100,
  releasedAmount: 0,
  status: 'Funded',
  reputationIssued: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  ...over,
});

describe('buildPartyStatement', () => {
  it('aggregates mixed roles for the same wallet', () => {
    const contracts: EscrowContract[] = [
      base({ id: 1, client: 'GWALLET', freelancer: 'GOTHER', status: 'Funded', fundedAmount: 100, releasedAmount: 0, totalAmount: 100 }),
      base({ id: 2, client: 'GOTHER2', freelancer: 'GWALLET', status: 'Completed', fundedAmount: 200, releasedAmount: 200, milestones: [{ index: 0, title: 'Done', amount: 200, released: true }], totalAmount: 200 }),
    ];

    const statement = buildPartyStatement(contracts, 'GWALLET', 'both');
    expect(statement.rows).toHaveLength(2);
    expect(statement.totals.escrowCount).toBe(2);
    expect(statement.totals.funded).toBe(300);
    expect(statement.totals.releasedToFreelancer).toBe(200);
    expect(statement.totals.refundedToClient).toBe(0);
    expect(statement.totals.heldInEscrow).toBe(100);

    const asClient = statement.rows.find((r) => r.id === 1)!;
    expect(asClient.role).toBe('client');
    expect(asClient.netForParty).toBe(-100); // funded, nothing returned
    const asFreelancer = statement.rows.find((r) => r.id === 2)!;
    expect(asFreelancer.role).toBe('freelancer');
    expect(asFreelancer.netForParty).toBe(200);
  });

  it('handles cancelled/refunded escrow', () => {
    const contracts: EscrowContract[] = [
      base({
        id: 3,
        client: 'GWALLET',
        freelancer: 'GOTHER',
        status: 'Cancelled',
        fundedAmount: 100,
        releasedAmount: 30,
        totalAmount: 100,
        milestones: [
          { index: 0, title: 'A', amount: 30, released: true },
          { index: 1, title: 'B', amount: 70, released: false },
        ],
      }),
    ];
    const statement = buildPartyStatement(contracts, 'GWALLET', 'client');
    expect(statement.rows).toHaveLength(1);
    const row = statement.rows[0];
    expect(row.releasedToFreelancer).toBe(30);
    expect(row.refundedToClient).toBe(70);
    expect(row.heldInEscrow).toBe(0);
    expect(statement.totals.refundedToClient).toBe(70);
  });

  it('handles disputed zero-release (resolved to client)', () => {
    const contracts: EscrowContract[] = [
      base({
        id: 4,
        client: 'GWALLET',
        freelancer: 'GOTHER',
        status: 'Resolved',
        fundedAmount: 100,
        releasedAmount: 0,
        totalAmount: 100,
        milestones: [{ index: 0, title: 'Work', amount: 100, released: false }],
        dispute: { raisedBy: 'GOTHER', reason: 'nope', freelancerBps: 0, resolvedAt: '2026-02-01T00:00:00Z' },
      }),
    ];
    const statement = buildPartyStatement(contracts, 'GWALLET', 'both');
    expect(statement.rows[0].releasedToFreelancer).toBe(0);
    expect(statement.rows[0].refundedToClient).toBe(100);
    expect(statement.rows[0].heldInEscrow).toBe(0);
  });

  it('returns empty state when no contracts match', () => {
    const statement = buildPartyStatement([base({ client: 'A', freelancer: 'B' })], 'GWALLET', 'both');
    expect(statement.rows).toEqual([]);
    expect(statement.totals.escrowCount).toBe(0);
    expect(statement.totals.funded).toBe(0);
    expect(statement.totals.netForParty).toBe(0);
  });
});
