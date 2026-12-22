import { getEscrowHistory } from './api';
import { fetchEscrowEvents } from './stellar/events';
import { compareEventsAsc, type ActivityEvent } from './stellar/events';

export type HistorySource = 'indexed' | 'live';

export interface SourcedActivityEvent extends ActivityEvent {
  source: HistorySource;
}

export interface EscrowHistoryResult {
  events: SourcedActivityEvent[];
  partial: boolean;
  failedSources: HistorySource[];
  errors: Partial<Record<HistorySource, string>>;
}

export interface LoadEscrowHistoryOptions {
  /** Maximum number of API pages to fetch before stopping. */
  maxPages?: number;
  /** Optional abort signal forwarded to fetches. */
  signal?: AbortSignal;
}

const DEFAULT_MAX_PAGES = 20;

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return 'Unknown error';
  }
}

function eventKey(event: ActivityEvent): string {
  const anyEvent = event as ActivityEvent & Record<string, unknown>;
  const candidates = [
    anyEvent.id,
    anyEvent.eventId,
    anyEvent.key,
    anyEvent.ledger !== undefined && anyEvent.txHash !== undefined
      ? `${anyEvent.ledger}:${anyEvent.txHash}:${anyEvent.type ?? ''}`
      : undefined,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.length > 0) return candidate;
  }
  return `${event.txHash ?? ''}:${event.type ?? ''}:${event.timestamp ?? ''}`;
}

function dedupeKey(event: ActivityEvent): string {
  const txHash = (event as ActivityEvent & { txHash?: string }).txHash ?? '';
  return `${txHash}::${eventKey(event)}`;
}

function mergeEvents(
  indexed: SourcedActivityEvent[],
  live: SourcedActivityEvent[],
): SourcedActivityEvent[] {
  const seen = new Set<string>();
  const merged: SourcedActivityEvent[] = [];

  // Indexed entries take precedence when the same event appears in both sources.
  for (const event of [...indexed, ...live]) {
    const key = dedupeKey(event);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(event);
  }

  return merged.sort(compareEventsAsc);
}

async function loadIndexedEvents(
  escrowId: string,
  options: LoadEscrowHistoryOptions,
): Promise<SourcedActivityEvent[]> {
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const events: SourcedActivityEvent[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;

  for (let page = 0; page < maxPages; page += 1) {
    const response = await getEscrowHistory(escrowId, cursor);
    const entries = response?.events ?? [];

    for (const entry of entries) {
      events.push({ ...entry, source: 'indexed' });
    }

    const nextCursor = response?.nextCursor ?? undefined;
    if (!nextCursor || nextCursor === cursor || seenCursors.has(nextCursor)) break;
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  return events;
}

async function loadLiveEvents(escrowId: string): Promise<SourcedActivityEvent[]> {
  const events = await fetchEscrowEvents(escrowId);
  return events.map((event) => ({ ...event, source: 'live' as const }));
}

export async function loadEscrowHistory(
  escrowId: string,
  options: LoadEscrowHistoryOptions = {},
): Promise<EscrowHistoryResult> {
  const failedSources: HistorySource[] = [];
  const errors: Partial<Record<HistorySource, string>> = {};

  let indexed: SourcedActivityEvent[] = [];
  let live: SourcedActivityEvent[] = [];

  try {
    indexed = await loadIndexedEvents(escrowId, options);
  } catch (err) {
    failedSources.push('indexed');
    errors.indexed = errorMessage(err);
  }

  try {
    live = await loadLiveEvents(escrowId);
  } catch (err) {
    failedSources.push('live');
    errors.live = errorMessage(err);
  }

  const events = mergeEvents(indexed, live);

  return {
    events,
    partial: failedSources.length > 0,
    failedSources,
    errors,
  };
}

export default loadEscrowHistory;