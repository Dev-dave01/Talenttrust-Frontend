import type {
  ContractRevision,
  ContractRevisionChange,
  Dispute,
  EscrowContract,
  Milestone,
  Reputation,
  RevisionMilestone,
  Stats,
} from './api';
import type { ActivityEvent } from './stellar/events';

export type ParseOk<T> = { ok: true; data: T };
export type ParseErr = { ok: false; path: string; message: string };
export type ParseResult<T> = ParseOk<T> | ParseErr;

const STATUSES = new Set([
  'Created',
  'Funded',
  'Completed',
  'Disputed',
  'Resolved',
  'Cancelled',
]);

function fail(path: string, message: string): ParseErr {
  return { ok: false, path, message };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finiteNumber(v: unknown, path: string): ParseResult<number> {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    return fail(path, `expected finite number, got ${typeof v}`);
  }
  return { ok: true, data: v };
}

function str(v: unknown, path: string): ParseResult<string> {
  if (typeof v !== 'string') return fail(path, `expected string, got ${typeof v}`);
  return { ok: true, data: v };
}

function bool(v: unknown, path: string): ParseResult<boolean> {
  if (typeof v !== 'boolean') return fail(path, `expected boolean, got ${typeof v}`);
  return { ok: true, data: v };
}

export function parseMilestone(raw: unknown, path = 'milestone'): ParseResult<Milestone> {
  if (!isRecord(raw)) return fail(path, 'expected object');
  const index = finiteNumber(raw.index, `${path}.index`);
  if (!index.ok) return index;
  const title = str(raw.title, `${path}.title`);
  if (!title.ok) return title;
  const amount = finiteNumber(raw.amount, `${path}.amount`);
  if (!amount.ok) return amount;
  const released = bool(raw.released, `${path}.released`);
  if (!released.ok) return released;
  return {
    ok: true,
    data: {
      index: index.data,
      title: title.data,
      amount: amount.data,
      released: released.data,
    },
  };
}

function parseDispute(raw: unknown, path: string): ParseResult<Dispute | null | undefined> {
  if (raw === undefined) return { ok: true, data: undefined };
  if (raw === null) return { ok: true, data: null };
  if (!isRecord(raw)) return fail(path, 'expected object or null');
  const raisedBy = str(raw.raisedBy, `${path}.raisedBy`);
  if (!raisedBy.ok) return raisedBy;
  const reason = str(raw.reason, `${path}.reason`);
  if (!reason.ok) return reason;
  const dispute: Dispute = { raisedBy: raisedBy.data, reason: reason.data };
  if (raw.openedAt !== undefined && raw.openedAt !== null) {
    const o = str(raw.openedAt, `${path}.openedAt`);
    if (!o.ok) return o;
    dispute.openedAt = o.data;
  } else if (raw.openedAt === null) {
    dispute.openedAt = null;
  }
  if (raw.resolvedAt !== undefined && raw.resolvedAt !== null) {
    const r = str(raw.resolvedAt, `${path}.resolvedAt`);
    if (!r.ok) return r;
    dispute.resolvedAt = r.data;
  } else if (raw.resolvedAt === null) {
    dispute.resolvedAt = null;
  }
  if (raw.freelancerBps !== undefined && raw.freelancerBps !== null) {
    const b = finiteNumber(raw.freelancerBps, `${path}.freelancerBps`);
    if (!b.ok) return b;
    dispute.freelancerBps = b.data;
  } else if (raw.freelancerBps === null) {
    dispute.freelancerBps = null;
  }
  return { ok: true, data: dispute };
}

export function parseContract(raw: unknown, path = 'data'): ParseResult<EscrowContract> {
  if (!isRecord(raw)) return fail(path, 'expected object');

  const id = finiteNumber(raw.id, `${path}.id`);
  if (!id.ok) return id;
  const title = str(raw.title, `${path}.title`);
  if (!title.ok) return title;
  const client = str(raw.client, `${path}.client`);
  if (!client.ok) return client;
  const freelancer = str(raw.freelancer, `${path}.freelancer`);
  if (!freelancer.ok) return freelancer;
  const token = str(raw.token, `${path}.token`);
  if (!token.ok) return token;

  if (!Array.isArray(raw.milestones)) {
    return fail(`${path}.milestones`, 'expected array');
  }
  const milestones: Milestone[] = [];
  for (let i = 0; i < raw.milestones.length; i++) {
    const m = parseMilestone(raw.milestones[i], `${path}.milestones[${i}]`);
    if (!m.ok) return m;
    milestones.push(m.data);
  }

  const totalAmount = finiteNumber(raw.totalAmount, `${path}.totalAmount`);
  if (!totalAmount.ok) return totalAmount;
  const fundedAmount = finiteNumber(raw.fundedAmount, `${path}.fundedAmount`);
  if (!fundedAmount.ok) return fundedAmount;
  const releasedAmount = finiteNumber(raw.releasedAmount, `${path}.releasedAmount`);
  if (!releasedAmount.ok) return releasedAmount;

  if (typeof raw.status !== 'string' || !STATUSES.has(raw.status)) {
    return fail(`${path}.status`, `expected known status, got ${String(raw.status)}`);
  }
  const reputationIssued = bool(raw.reputationIssued, `${path}.reputationIssued`);
  if (!reputationIssued.ok) return reputationIssued;

  const dispute = parseDispute(raw.dispute, `${path}.dispute`);
  if (!dispute.ok) return dispute;

  const out: EscrowContract = {
    id: id.data,
    title: title.data,
    client: client.data,
    freelancer: freelancer.data,
    token: token.data,
    milestones,
    totalAmount: totalAmount.data,
    fundedAmount: fundedAmount.data,
    releasedAmount: releasedAmount.data,
    status: raw.status as EscrowContract['status'],
    reputationIssued: reputationIssued.data,
  };
  if (dispute.data !== undefined) out.dispute = dispute.data;

  for (const key of ['disputeOpenedAt', 'disputedAt', 'createdAt', 'updatedAt'] as const) {
    if (raw[key] !== undefined && raw[key] !== null) {
      const s = str(raw[key], `${path}.${key}`);
      if (!s.ok) return s;
      out[key] = s.data;
    } else if (raw[key] === null) {
      out[key] = null;
    }
  }
  return { ok: true, data: out };
}

export function parseContractList(raw: unknown, path = 'data'): ParseResult<EscrowContract[]> {
  if (!Array.isArray(raw)) return fail(path, 'expected array');
  const list: EscrowContract[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = parseContract(raw[i], `${path}[${i}]`);
    if (!c.ok) return c;
    list.push(c.data);
  }
  return { ok: true, data: list };
}

function safeInteger(v: unknown, path: string): ParseResult<number> {
  const parsed = finiteNumber(v, path);
  if (!parsed.ok) return parsed;
  if (!Number.isSafeInteger(parsed.data)) return fail(path, 'expected safe integer');
  return parsed;
}

function parseRevisionMilestone(raw: unknown, path: string): ParseResult<RevisionMilestone> {
  if (!isRecord(raw)) return fail(path, 'expected object');
  const index = safeInteger(raw.index, `${path}.index`);
  if (!index.ok) return index;
  const title = str(raw.title, `${path}.title`);
  if (!title.ok) return title;

  let amount: number | string;
  if (typeof raw.amount === 'string') {
    if (!/^-?\d+$/.test(raw.amount.trim())) return fail(`${path}.amount`, 'expected decimal string');
    amount = raw.amount.trim();
  } else {
    const parsed = safeInteger(raw.amount, `${path}.amount`);
    if (!parsed.ok) return parsed;
    amount = parsed.data;
  }

  const released = bool(raw.released, `${path}.released`);
  if (!released.ok) return released;
  return { ok: true, data: { index: index.data, title: title.data, amount, released: released.data } };
}

function parseRevisionMilestoneList(raw: unknown, path: string): ParseResult<RevisionMilestone[]> {
  if (!Array.isArray(raw)) return fail(path, 'expected array');
  const milestones: RevisionMilestone[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const parsed = parseRevisionMilestone(raw[i], `${path}[${i}]`);
    if (!parsed.ok) return parsed;
    milestones.push(parsed.data);
  }
  return { ok: true, data: milestones };
}

function parseRevisionChange(raw: unknown, path: string): ParseResult<ContractRevisionChange> {
  if (!isRecord(raw)) return fail(path, 'expected object');
  const field = str(raw.field, `${path}.field`);
  if (!field.ok) return field;
  if (!field.data.trim()) return fail(`${path}.field`, 'expected non-empty string');
  if (!Object.prototype.hasOwnProperty.call(raw, 'from') || !Object.prototype.hasOwnProperty.call(raw, 'to')) {
    return fail(path, 'expected from and to');
  }

  if (field.data === 'milestones') {
    const from = parseRevisionMilestoneList(raw.from, `${path}.from`);
    if (!from.ok) return from;
    const to = parseRevisionMilestoneList(raw.to, `${path}.to`);
    if (!to.ok) return to;
    return { ok: true, data: { field: field.data, from: from.data, to: to.data } };
  }

  if (field.data === 'title') {
    const from = str(raw.from, `${path}.from`);
    if (!from.ok) return from;
    const to = str(raw.to, `${path}.to`);
    if (!to.ok) return to;
    return { ok: true, data: { field: field.data, from: from.data, to: to.data } };
  }

  return { ok: true, data: { field: field.data, from: raw.from, to: raw.to } };
}

function parseRevision(raw: unknown, path: string): ParseResult<ContractRevision> {
  if (!isRecord(raw)) return fail(path, 'expected object');
  const revision = safeInteger(raw.revision, `${path}.revision`);
  if (!revision.ok) return revision;
  const at = str(raw.at, `${path}.at`);
  if (!at.ok) return at;
  if (!Array.isArray(raw.changes)) return fail(`${path}.changes`, 'expected array');

  const changes: ContractRevisionChange[] = [];
  for (let i = 0; i < raw.changes.length; i += 1) {
    const change = parseRevisionChange(raw.changes[i], `${path}.changes[${i}]`);
    if (!change.ok) return change;
    changes.push(change.data);
  }

  const out: ContractRevision = { revision: revision.data, at: at.data, changes };
  if (raw.actor !== undefined && raw.actor !== null) {
    const actor = str(raw.actor, `${path}.actor`);
    if (!actor.ok) return actor;
    out.actor = actor.data;
  }
  return { ok: true, data: out };
}

export function parseRevisionList(raw: unknown, path = 'data'): ParseResult<ContractRevision[]> {
  if (!Array.isArray(raw)) return fail(path, 'expected array');
  const revisions: ContractRevision[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const parsed = parseRevision(raw[i], `${path}[${i}]`);
    if (!parsed.ok) return parsed;
    revisions.push(parsed.data);
  }
  return { ok: true, data: revisions };
}

export function parseReputation(raw: unknown, path = 'data'): ParseResult<Reputation> {
  if (!isRecord(raw)) return fail(path, 'expected object');
  const address = str(raw.address, `${path}.address`);
  if (!address.ok) return address;
  const completedContracts = finiteNumber(raw.completedContracts, `${path}.completedContracts`);
  if (!completedContracts.ok) return completedContracts;
  const totalRating = finiteNumber(raw.totalRating, `${path}.totalRating`);
  if (!totalRating.ok) return totalRating;
  const averageRating = finiteNumber(raw.averageRating, `${path}.averageRating`);
  if (!averageRating.ok) return averageRating;
  return {
    ok: true,
    data: {
      address: address.data,
      completedContracts: completedContracts.data,
      totalRating: totalRating.data,
      averageRating: averageRating.data,
    },
  };
}

export function parseStats(raw: unknown, path = 'data'): ParseResult<Stats> {
  if (!isRecord(raw)) return fail(path, 'expected object');
  const contracts = finiteNumber(raw.contracts, `${path}.contracts`);
  if (!contracts.ok) return contracts;
  const totalEscrowed = finiteNumber(raw.totalEscrowed, `${path}.totalEscrowed`);
  if (!totalEscrowed.ok) return totalEscrowed;
  const totalReleased = finiteNumber(raw.totalReleased, `${path}.totalReleased`);
  if (!totalReleased.ok) return totalReleased;
  if (!isRecord(raw.byStatus)) return fail(`${path}.byStatus`, 'expected object');
  const byStatus = {} as Stats['byStatus'];
  for (const s of STATUSES) {
    const n = finiteNumber(raw.byStatus[s], `${path}.byStatus.${s}`);
    if (!n.ok) return n;
    byStatus[s as EscrowContract['status']] = n.data;
  }
  return {
    ok: true,
    data: {
      contracts: contracts.data,
      byStatus,
      totalEscrowed: totalEscrowed.data,
      totalReleased: totalReleased.data,
    },
  };
}

/** Prefer unwrapping `{ data: T }` then parse `T`. */
export function unwrapData(raw: unknown): unknown {
  if (isRecord(raw) && 'data' in raw) return raw.data;
  return raw;
}

const ACTIVITY_TYPES = new Set<ActivityEvent['type']>([
  'created',
  'funded',
  'milestone_released',
  'dispute_opened',
  'dispute_resolved',
  'reputation_issued',
  'cancelled',
]);

function optionalStr(v: unknown, path: string): ParseResult<string | undefined> {
  if (v === undefined || v === null) return { ok: true, data: undefined };
  return str(v, path);
}

function optionalNumber(v: unknown, path: string): ParseResult<number | undefined> {
  if (v === undefined || v === null) return { ok: true, data: undefined };
  return finiteNumber(v, path);
}

/**
 * Parse a single backend-indexed history entry into the same `ActivityEvent`
 * shape produced by `fetchEscrowEvents`, so `describeEvent` works unchanged.
 */
export function parseHistoryEntry(
  raw: unknown,
  path = 'history',
): ParseResult<ActivityEvent> {
  if (!isRecord(raw)) return fail(path, 'expected object');

  if (typeof raw.type !== 'string' || !ACTIVITY_TYPES.has(raw.type as ActivityEvent['type'])) {
    return fail(`${path}.type`, `expected known activity type, got ${String(raw.type)}`);
  }
  const type = raw.type as ActivityEvent['type'];

  const escrowId = finiteNumber(raw.escrowId, `${path}.escrowId`);
  if (!escrowId.ok) return escrowId;

  const txHash = str(raw.txHash, `${path}.txHash`);
  if (!txHash.ok) return txHash;

  const ledger = finiteNumber(raw.ledger, `${path}.ledger`);
  if (!ledger.ok) return ledger;

  const closedAt = str(raw.closedAt, `${path}.closedAt`);
  if (!closedAt.ok) return closedAt;

  const event: ActivityEvent = {
    type,
    escrowId: escrowId.data,
    txHash: txHash.data,
    ledger: ledger.data,
    closedAt: closedAt.data,
  };

  const eventKey = optionalStr(raw.eventKey ?? raw.id, `${path}.eventKey`);
  if (!eventKey.ok) return eventKey;
  if (eventKey.data !== undefined) event.eventKey = eventKey.data;

  const pagingToken = optionalStr(raw.pagingToken, `${path}.pagingToken`);
  if (!pagingToken.ok) return pagingToken;
  if (pagingToken.data !== undefined) event.pagingToken = pagingToken.data;

  const amount = optionalNumber(raw.amount, `${path}.amount`);
  if (!amount.ok) return amount;
  if (amount.data !== undefined) event.amount = amount.data;

  const milestoneIndex = optionalNumber(raw.milestoneIndex, `${path}.milestoneIndex`);
  if (!milestoneIndex.ok) return milestoneIndex;
  if (milestoneIndex.data !== undefined) event.milestoneIndex = milestoneIndex.data;

  const rating = optionalNumber(raw.rating, `${path}.rating`);
  if (!rating.ok) return rating;
  if (rating.data !== undefined) event.rating = rating.data;

  const address = optionalStr(raw.address, `${path}.address`);
  if (!address.ok) return address;
  if (address.data !== undefined) event.address = address.data;

  const raisedBy = optionalStr(raw.raisedBy, `${path}.raisedBy`);
  if (!raisedBy.ok) return raisedBy;
  if (raisedBy.data !== undefined) event.raisedBy = raisedBy.data;

  const reason = optionalStr(raw.reason, `${path}.reason`);
  if (!reason.ok) return reason;
  if (reason.data !== undefined) event.reason = reason.data;

  const freelancerBps = optionalNumber(raw.freelancerBps, `${path}.freelancerBps`);
  if (!freelancerBps.ok) return freelancerBps;
  if (freelancerBps.data !== undefined) event.freelancerBps = freelancerBps.data;

  return { ok: true, data: event };
}

/**
 * Parse a backend history response. Accepts either a bare array or an object
 * with an `entries`/`events`/`items` array (optionally wrapped in `data`).
 */
export function parseHistory(raw: unknown, path = 'data'): ParseResult<ActivityEvent[]> {
  const unwrapped = unwrapData(raw);
  let list: unknown;
  if (Array.isArray(unwrapped)) {
    list = unwrapped;
  } else if (isRecord(unwrapped)) {
    list = unwrapped.entries ?? unwrapped.events ?? unwrapped.items;
  }
  if (!Array.isArray(list)) return fail(path, 'expected array of history entries');

  const out: ActivityEvent[] = [];
  for (let i = 0; i < list.length; i++) {
    const e = parseHistoryEntry(list[i], `${path}[${i}]`);
    if (!e.ok) return e;
    out.push(e.data);
  }
  return { ok: true, data: out };
}

export function parseMilestoneList(raw: unknown, path = 'data'): ParseResult<Milestone[]> {
  if (!Array.isArray(raw)) return fail(path, 'expected array');
  const list: Milestone[] = [];
  for (let i = 0; i < raw.length; i++) {
    const m = parseMilestone(raw[i], `${path}[${i}]`);
    if (!m.ok) return m;
    list.push(m.data);
  }
  return { ok: true, data: list };
}
