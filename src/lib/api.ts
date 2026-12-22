import { site } from './site';
import {
  parseContract,
  parseContractList,
  parseReputation,
  parseRevisionList,
  parseStats,
  unwrapData,
} from './schemas';
import {
  parseContract,
  parseContractList,
  parseHistory,
  parseReputation,
  parseStats,
  unwrapData,
  type ActivityEvent,
} from './schemas';

export interface Milestone {
  index: number;
  title: string;
  amount: number;
  released: boolean;
}

export interface EscrowContract {
  id: number;
  title: string;
  client: string;
  freelancer: string;
  token: string;
  milestones: Milestone[];
  totalAmount: number;
  fundedAmount: number;
  releasedAmount: number;
  status: 'Created' | 'Funded' | 'Completed' | 'Disputed' | 'Resolved' | 'Cancelled';
  reputationIssued: boolean;
  dispute?: Dispute | null;
  /** Some API versions expose the dispute timestamp at the top level. */
  disputeOpenedAt?: string;
  disputedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Dispute {
  raisedBy: string;
  reason: string;
  openedAt?: string;
  freelancerBps?: number | null;
  resolvedAt?: string | null;
}

export interface RevisionMilestone {
  index: number;
  title: string;
  amount: number | string;
  released: boolean;
}

export interface ContractRevisionChange {
  field: string;
  from: unknown;
  to: unknown;
}

export interface ContractRevision {
  revision: number;
  at: string;
  actor?: string;
  changes: ContractRevisionChange[];
}

export interface Reputation {
  address: string;
  completedContracts: number;
  totalRating: number;
  averageRating: number;
}

export interface Stats {
  contracts: number;
  byStatus: Record<EscrowContract["status"], number>;
  totalEscrowed: number;
  totalReleased: number;
}

export interface EscrowHistoryPage {
  events: ActivityEvent[];
  nextCursor: string | null;
}

export async function getStats(): Promise<Stats> {
  const res = await api<unknown>('/stats');
  const parsed = parseStats(unwrapData(res), 'data');
  if (!parsed.ok) {
    throw new ApiError({
      kind: 'schema',
      message: `${parsed.path}: ${parsed.message}`,
      userMessage: `Invalid stats payload (${parsed.path}).`,
    });
  }
  return parsed.data;
}

export async function getRevisions(id: number): Promise<ContractRevision[]> {
  const res = await api<unknown>(`/api/v1/contracts/${encodeURIComponent(String(id))}/revisions`);
  const parsed = parseRevisionList(unwrapData(res), 'data');
  if (!parsed.ok) {
    throw new ApiError({
      kind: 'schema',
      message: `${parsed.path}: ${parsed.message}`,
      userMessage: `Invalid revision history (${parsed.path}).`,
    });
  }
  return parsed.data;
}
export type ApiErrorKind = 'network' | 'timeout' | 'http' | 'aborted' | 'parse' | 'schema';

const FRIENDLY_CODES: Record<string, string> = {
  contract_not_found: 'That escrow could not be found. It may have been removed.',
  invalid_status: 'That action is not allowed while the escrow is in its current state.',
  over_funded: 'That deposit would fund the escrow more than its total budget.',
  insufficient_funds: 'There is not enough money in escrow for that action.',
  already_released: 'That milestone has already been released.',
  already_rated: 'The freelancer has already been rated for this escrow.',
  invalid_split: 'The dispute split is invalid. It must be between 0 and 100%.',
  invalid_rating: 'Ratings must be a whole number from 1 to 5.',
  unauthorized: 'You are not allowed to perform that action.',
  contract_locked: 'That escrow cannot be modified because it is locked.',
  forbidden: 'You are not allowed to perform that action.',
};
const FRIENDLY_KIND: Record<ApiErrorKind, string> = {
  network: 'We could not reach the TalentTrust API. Check your connection and try again.',
  timeout: 'The TalentTrust API took too long to respond. Please try again.',
  http: 'The TalentTrust API returned an error. Please try again.',
  aborted: 'The request was cancelled.',
  parse: 'The TalentTrust API sent a response we could not read. Please try again.',
  schema: 'The API returned data in an unexpected shape. Please refresh or try again later.',
};

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly code?: string;
  readonly userMessage: string;

  constructor(opts: { kind: ApiErrorKind; message?: string; status?: number; code?: string; userMessage?: string }) {
    super(opts.message ?? opts.userMessage ?? FRIENDLY_KIND[opts.kind]);
    this.name = 'ApiError';
    this.kind = opts.kind;
    this.status = opts.status;
    this.code = opts.code;
    this.userMessage = opts.userMessage ?? (opts.code && FRIENDLY_CODES[opts.code]) ?? FRIENDLY_KIND[opts.kind];
  }
}

export interface ApiOptions {
  method?: string;
  body?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
}

export interface ApiResponse<T> {
  data: T;
  etag: string | null;
}

const responseEtags = new Map<string, string>();

export function getResponseEtag(path: string): string | null {
  return responseEtags.get(path) ?? null;
}

const DEFAULT_TIMEOUT_MS = 10000;
const MAX_RETRIES = 2;
const RETRY_STATUSES = new Set([429, 502, 503, 504]);
const BACKOFF_MS = [250, 750];
const MAX_RETRY_AFTER_MS = 5000;

export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^-?\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return seconds >= 0 ? seconds * 1000 : null;
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, parsedDate - now);
  }

  return null;
}

const isAbortSignalLike = (s: unknown): s is AbortSignal =>
  typeof s === 'object' && s !== null && typeof (s as AbortSignal).aborted === 'boolean';

export function combineSignals(signals: AbortSignal[]): AbortSignal {
  const live = signals.filter(isAbortSignalLike);
  if (live.length === 1) return live[0];
  const AnyCtor = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any;
  if (typeof AnyCtor === 'function') return AnyCtor(live);
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  for (const s of live) {
    if (s.aborted) {
      controller.abort();
      break;
    }
    s.addEventListener('abort', onAbort, { once: true });
  }
  return controller.signal;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new ApiError({ kind: 'aborted' }));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ApiError({ kind: 'aborted' }));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

function backoffDelay(attempt: number): number {
  const base = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
  const jitter = base * 0.25 * Math.random();
  return Math.round(base + jitter);
}

function readError(data: unknown): { code?: string; message?: string } {
  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    return {
      code: typeof rec.error === 'string' ? rec.error : typeof rec.code === 'string' ? rec.code : undefined,
      message: typeof rec.message === 'string' ? rec.message : undefined,
    };
  }
  return {};
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text().catch(() => null);
  if (text !== null && text.trim() === '') return {};
  try {
    if (text === null) throw new Error('Response body could not be read');
    return JSON.parse(text);
  } catch {
    if (!res.ok) return {};
    throw new ApiError({
      kind: 'parse',
      status: res.status,
      message: `Invalid JSON in response (${res.status})`,
    });
  }
}

function isGet(method: string): boolean {
  return method.toUpperCase() === 'GET';
}

export async function apiWithMeta<T>(path: string, init: ApiOptions = {}): Promise<ApiResponse<T>> {
  const method = init.method ?? 'GET';
  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = isGet(method) ? init.retries ?? MAX_RETRIES : 0;
  const url = `${site.apiUrl}${path}`;

  let attempt = 0;
  for (;;) {
    if (init.signal?.aborted) throw new ApiError({ kind: 'aborted' });

    const timeoutController = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
    }, timeoutMs);
    const signals = [timeoutController.signal];
    if (init.signal) signals.push(init.signal);
    const signal = combineSignals(signals);

    let res: Response;
    try {
      const headers = new Headers(init.headers);
      if (init.body !== undefined && !headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      res = await fetch(url, {
        method,
        headers: init.body !== undefined || init.headers !== undefined ? headers : undefined,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        cache: 'no-store',
        signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (init.signal?.aborted) throw new ApiError({ kind: 'aborted' });
      const kind: ApiErrorKind = timedOut ? 'timeout' : 'network';
      if (attempt < maxRetries) {
        attempt += 1;
        await sleep(backoffDelay(attempt - 1), init.signal ?? new AbortController().signal);
        continue;
      }
      throw new ApiError({ kind, message: (e as Error)?.message });
    }
    clearTimeout(timer);

    const data = await readBody(res);

    if (!res.ok) {
      const { code } = readError(data);
      if (attempt < maxRetries && RETRY_STATUSES.has(res.status)) {
        attempt += 1;
        const retryAfterMs = parseRetryAfter(res.headers.get('retry-after'));
        const delayMs =
          retryAfterMs !== null ? Math.min(retryAfterMs, MAX_RETRY_AFTER_MS) : backoffDelay(attempt - 1);
        await sleep(delayMs, init.signal ?? new AbortController().signal);
        continue;
      }
      throw new ApiError({
        kind: 'http',
        status: res.status,
        code,
        message: readError(data).message || `Request failed (${res.status})`,
      });
    }

    const etag = res.headers.get('etag');
    if (etag) responseEtags.set(path, etag);
    else responseEtags.delete(path);
    return { data: data as T, etag };
  }
}

export async function api<T>(path: string, init: ApiOptions = {}): Promise<T> {
  const { data } = await apiWithMeta<T>(path, init);
  return data;
}

/** Unwrap the Reputation that the rate endpoint returns, if present. */
export function unwrapReputation(payload: unknown): Reputation | null {
  const raw = unwrapData(payload);
  const parsed = parseReputation(raw, 'data');
  return parsed.ok ? parsed.data : null;
}

export function unwrapContract(payload: unknown): EscrowContract | null {
  const raw = unwrapData(payload);
  const parsed = parseContract(raw, 'data');
  return parsed.ok ? parsed.data : null;
}

/** View filter values persisted in the URL ?view= param. */
export type ViewFilter = 'all' | 'client' | 'freelancer';

/**
 * Fetch escrow contracts with optional server-side filters.
 *
 * The backend supports:
 *   ?party=<address>  – returns contracts where client OR freelancer equals address
 *   ?status=<status>  – filter by status
 *
 * Uses URLSearchParams so the query string is always correctly encoded.
 */
export async function listContracts(opts?: {
  party?: string;
  status?: EscrowContract['status'];
}): Promise<EscrowContract[]> {
  const params = new URLSearchParams();
  if (opts?.party) params.set('party', opts.party);
  if (opts?.status) params.set('status', opts.status);
  const qs = params.toString();
  const res = await api<unknown>(`/api/v1/contracts${qs ? `?${qs}` : ''}`);
  const list = parseContractList(unwrapData(res), 'data');
  if (!list.ok) {
    throw new ApiError({
      kind: 'schema',
      message: `${list.path}: ${list.message}`,
      userMessage: `Invalid contract list (${list.path}).`,
    });
  }
  return list.data;
}

/**
 * Fetch one page of indexed escrow activity history.
 *
 * Calls GET /api/v1/contracts/:id/history?cursor=<cursor>. The response is
 * parsed with `parseHistory` and mapped to `ActivityEvent` entries so the
 * activity timeline can merge it with live RPC events.
 */
export async function getEscrowHistory(id: number | string, cursor?: string | null): Promise<EscrowHistoryPage> {
  const params = new URLSearchParams();
  if (cursor) params.set('cursor', cursor);
  const qs = params.toString();
  const res = await api<unknown>(`/api/v1/contracts/${encodeURIComponent(String(id))}/history${qs ? `?${qs}` : ''}`);
  const parsed = parseHistory(unwrapData(res), 'data');
  if (!parsed.ok) {
    throw new ApiError({
      kind: 'schema',
      message: `${parsed.path}: ${parsed.message}`,
      userMessage: `Invalid escrow history payload (${parsed.path}).`,
    });
  }
  return parsed.data;
}
