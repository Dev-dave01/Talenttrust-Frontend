import { describe, it, expect } from 'vitest';
import { buildPartyStatement, partyStatementToCsv, PARTY_STATEMENT_HEADERS } from '@/lib/escrowPartyStatement';
import type { EscrowContract } from '@/lib/api';

const contract: EscrowContract = {
  id: 9,
  title: 'Design, "phase 1"',
  client: 'GWALLET',
  freelancer: 'GOTHER',
  token: 'USDC',
  milestones: [{ index: 0, title: 'A', amount: 100, released: true }],
  totalAmount: 100,
  fundedAmount: 100,
  releasedAmount: 100,
  status: 'Completed',
  reputationIssued: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
};

describe('partyStatementToCsv', () => {
  it('exports rows and totals with headers', () => {
    const statement = buildPartyStatement([contract], 'GWALLET', 'both');
    const csv = partyStatementToCsv(statement);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(PARTY_STATEMENT_HEADERS.join(','));
    expect(lines).toHaveLength(3); // header + 1 row + totals
    expect(lines[1]).toContain('9');
    expect(lines[1]).toContain('"Design, ""phase 1"""');
    expect(lines[2]).toContain('TOTALS');
    expect(lines[2]).toContain('100');
  });

  it('exports header + totals row for empty statement', () => {
    const statement = buildPartyStatement([], 'GWALLET', 'both');
    const csv = partyStatementToCsv(statement);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith('TOTALS,')).toBe(true);
  });
});
