import type { ContractRevision, EscrowContract, RevisionMilestone } from './api';

export interface FieldDiff {
  field: string;
  from: unknown;
  to: unknown;
}

type MilestoneLike = Pick<RevisionMilestone, 'index' | 'title' | 'amount' | 'released'>;

const TOP_LEVEL_FIELDS = [
  'title',
  'client',
  'freelancer',
  'token',
  'totalAmount',
  'fundedAmount',
  'releasedAmount',
  'status',
  'reputationIssued',
  'dispute',
  'disputeOpenedAt',
  'disputedAt',
  'createdAt',
  'updatedAt',
] as const;

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

function isMilestoneList(value: unknown): value is MilestoneLike[] {
  return (
    Array.isArray(value) &&
    value.every(
      (m) =>
        !!m &&
        typeof m === 'object' &&
        typeof (m as MilestoneLike).index === 'number' &&
        typeof (m as MilestoneLike).title === 'string' &&
        (typeof (m as MilestoneLike).amount === 'number' || typeof (m as MilestoneLike).amount === 'string') &&
        typeof (m as MilestoneLike).released === 'boolean',
    )
  );
}

function byIndex(milestones: readonly MilestoneLike[]): Map<number, MilestoneLike> {
  return new Map(milestones.map((m) => [m.index, m]));
}

export function diffMilestones(prev: readonly MilestoneLike[], next: readonly MilestoneLike[]): FieldDiff[] {
  const before = byIndex(prev);
  const after = byIndex(next);
  const indices = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b);
  const diffs: FieldDiff[] = [];

  for (const index of indices) {
    const a = before.get(index);
    const b = after.get(index);
    if (!a || !b) {
      diffs.push({ field: `milestones[${index}]`, from: a, to: b });
      continue;
    }
    if (a.title !== b.title) diffs.push({ field: `milestones[${index}].title`, from: a.title, to: b.title });
    if (String(a.amount) !== String(b.amount)) {
      diffs.push({ field: `milestones[${index}].amount`, from: a.amount, to: b.amount });
    }
    if (a.released !== b.released) {
      diffs.push({ field: `milestones[${index}].released`, from: a.released, to: b.released });
    }
  }
  return diffs;
}

export function diffContracts(prev: EscrowContract, next: EscrowContract): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  for (const field of TOP_LEVEL_FIELDS) {
    if (!sameValue(prev[field], next[field])) {
      diffs.push({ field, from: prev[field], to: next[field] });
    }
  }
  diffs.push(...diffMilestones(prev.milestones, next.milestones));
  return diffs;
}

export function expandRevisionChanges(revision: ContractRevision): FieldDiff[] {
  return revision.changes.flatMap(({ field, from, to }) => {
    if (field === 'milestones' && isMilestoneList(from) && isMilestoneList(to)) {
      return diffMilestones(from, to);
    }
    return [{ field, from, to }];
  });
}
