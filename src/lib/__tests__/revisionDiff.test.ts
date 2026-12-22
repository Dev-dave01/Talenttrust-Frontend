import { describe, expect, it } from 'vitest';
import type { ContractRevision, EscrowContract } from '@/lib/api';
import { diffContracts, expandRevisionChanges } from '@/lib/revisionDiff';

const base: EscrowContract = {
  id: 7,
  title: 'Website',
  client: 'GCLIENT',
  freelancer: 'GFREELANCER',
  token: 'XLM',
  milestones: [
    { index: 0, title: 'Design', amount: 100, released: false },
    { index: 1, title: 'Build', amount: 200, released: false },
  ],
  totalAmount: 300,
  fundedAmount: 300,
  releasedAmount: 0,
  status: 'Funded',
  reputationIssued: false,
};

describe('diffContracts', () => {
  it('reports nothing for identical revisions', () => {
    expect(diffContracts(base, { ...base, milestones: [...base.milestones] })).toEqual([]);
  });

  it('ignores milestone array order when the indexed milestones are unchanged', () => {
    const shuffled = { ...base, milestones: [...base.milestones].reverse() };
    expect(diffContracts(base, shuffled)).toEqual([]);
  });

  it('reports top-level changes', () => {
    const next: EscrowContract = { ...base, title: 'Website v2', fundedAmount: 250, status: 'Created' };
    expect(diffContracts(base, next)).toEqual([
      { field: 'title', from: 'Website', to: 'Website v2' },
      { field: 'fundedAmount', from: 300, to: 250 },
      { field: 'status', from: 'Funded', to: 'Created' },
    ]);
  });

  it('reports per-milestone title, amount and released changes by index', () => {
    const next: EscrowContract = {
      ...base,
      milestones: [
        { index: 0, title: 'Design v2', amount: 120, released: true },
        base.milestones[1],
      ],
    };
    expect(diffContracts(base, next)).toEqual([
      { field: 'milestones[0].title', from: 'Design', to: 'Design v2' },
      { field: 'milestones[0].amount', from: 100, to: 120 },
      { field: 'milestones[0].released', from: false, to: true },
    ]);
  });

  it('reports added and removed milestones', () => {
    const removed = { ...base, milestones: [base.milestones[1]] };
    expect(diffContracts(base, removed)).toEqual([
      { field: 'milestones[0]', from: base.milestones[0], to: undefined },
    ]);
    expect(diffContracts(removed, base)).toEqual([
      { field: 'milestones[0]', from: undefined, to: base.milestones[0] },
    ]);
  });
});

describe('expandRevisionChanges', () => {
  it('expands backend milestone changes into readable per-field rows', () => {
    const revision: ContractRevision = {
      revision: 2,
      at: '2026-01-02T10:00:00.000Z',
      actor: 'GCLIENT',
      changes: [
        { field: 'title', from: 'Website', to: 'Website v2' },
        {
          field: 'milestones',
          from: [{ index: 0, title: 'Design', amount: '100', released: false }],
          to: [{ index: 0, title: 'UX', amount: 100, released: true }],
        },
      ],
    };

    expect(expandRevisionChanges(revision)).toEqual([
      { field: 'title', from: 'Website', to: 'Website v2' },
      { field: 'milestones[0].title', from: 'Design', to: 'UX' },
      { field: 'milestones[0].released', from: false, to: true },
    ]);
  });
});
