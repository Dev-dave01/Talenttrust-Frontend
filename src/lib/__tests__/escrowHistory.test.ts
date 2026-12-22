import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ActivityEvent, EscrowHistoryEntry } from '@/lib/escrowHistory';

// Mock the API and events modules before importing the module under test.
vi.mock('@/lib/api', () => ({
  getEscrowHistory: vi.fn(),
}));

vi.mock('@/lib/stellar/events', () => ({
  fetchEscrowEvents: vi.fn(),
}));

import { getEscrowHistory } from '@/lib/api';
import { fetchEscrowEvents } from '@/lib/stellar/events';
import {
  compareEventsAsc,
  mergeEscrowEvents,
  loadEscrowActivity,
  eventKey,
  type SourcedActivityEvent,
} from '@/lib/escrowHistory';

const mockedGetEscrowHistory = vi.mocked(getEscrowHistory);
const mockedFetchEscrowEvents = vi.mocked(fetchEscrowEvents);

function makeEvent(overrides: Partial<ActivityEvent> = {}): ActivityEvent {
  return {
    id: '1',
    type: 'created',
    ledger: 100,
    txHash: 'tx-1',
    timestamp: 1_700_000_000,
    ...overrides,
  };
}

function makeHistoryEntry(overrides: Partial<EscrowHistoryEntry> = {}): EscrowHistoryEntry {
  return {
    id: 'h-1',
    type: 'created',
    ledger: 100,
    txHash: 'tx-1',
    timestamp: 1_700_000_000,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('compareEventsAsc', () => {
  it('orders events by ledger ascending', () => {
    const a = makeEvent({ id: 'a', ledger: 100, txHash: 'tx-a' });
    const b = makeEvent({ id: 'b', ledger: 200, txHash: 'tx-b' });
    expect(compareEventsAsc(a, b)).toBeLessThan(0);
    expect(compareEventsAsc(b, a)).toBeGreaterThan(0);
  });

  it('breaks ledger ties by timestamp ascending', () => {
    const a = makeEvent({ id: 'a', ledger: 100, timestamp: 1_700_000_000, txHash: 'tx-a' });
    const b = makeEvent({ id: 'b', ledger: 100, timestamp: 1_700_000_100, txHash: 'tx-b' });
    expect(compareEventsAsc(a, b)).toBeLessThan(0);
  });

  it('breaks timestamp ties by tx hash then id', () => {
    const a = makeEvent({ id: 'a', ledger: 100, timestamp: 1_700_000_000, txHash: 'tx-a' });
    const b = makeEvent({ id: 'b', ledger: 100, timestamp: 1_700_000_000, txHash: 'tx-b' });
    expect(compareEventsAsc(a, b)).toBeLessThan(0);

    const c = makeEvent({ id: 'c', ledger: 100, timestamp: 1_700_000_000, txHash: 'tx-a' });
    expect(compareEventsAsc(a, c)).toBeLessThan(0);
  });

  it('returns 0 for identical events', () => {
    const a = makeEvent();
    const b = makeEvent();
    expect(compareEventsAsc(a, b)).toBe(0);
  });
});

describe('eventKey', () => {
  it('combines tx hash and event id', () => {
    const e = makeEvent({ txHash: 'tx-1', id: 'evt-1' });
    expect(eventKey(e)).toBe('tx-1:evt-1');
  });
});

describe('mergeEscrowEvents', () => {
  it('merges indexed and live events and tags their source', () => {
    const indexed: SourcedActivityEvent[] = [
      { ...makeEvent({ id: 'i-1', ledger: 100, txHash: 'tx-1' }), source: 'indexed' },
    ];
    const live: SourcedActivityEvent[] = [
      { ...makeEvent({ id: 'l-1', ledger: 200, txHash: 'tx-2' }), source: 'live' },
    ];

    const merged = mergeEscrowEvents(indexed, live);

    expect(merged).toHaveLength(2);
    expect(merged[0].source).toBe('indexed');
    expect(merged[1].source).toBe('live');
  });

  it('orders merged events ascending with compareEventsAsc', () => {
    const indexed: SourcedActivityEvent[] = [
      { ...makeEvent({ id: 'i-2', ledger: 300, txHash: 'tx-3' }), source: 'indexed' },
      { ...makeEvent({ id: 'i-1', ledger: 100, txHash: 'tx-1' }), source: 'indexed' },
    ];
    const live: SourcedActivityEvent[] = [
      { ...makeEvent({ id: 'l-1', ledger: 200, txHash: 'tx-2' }), source: 'live' },
    ];

    const merged = mergeEscrowEvents(indexed, live);

    expect(merged.map((e) => e.ledger)).toEqual([100, 200, 300]);
  });

  it('de-duplicates events by tx hash and event key', () => {
    const indexed: SourcedActivityEvent[] = [
      { ...makeEvent({ id: 'evt-1', ledger: 100, txHash: 'tx-1' }), source: 'indexed' },
      { ...makeEvent({ id: 'evt-2', ledger: 150, txHash: 'tx-2' }), source: 'indexed' },
    ];
    const live: SourcedActivityEvent[] = [
      // Same tx hash + id as indexed entry -> duplicate
      { ...makeEvent({ id: 'evt-1', ledger: 100, txHash: 'tx-1' }), source: 'live' },
      // Same tx hash but different event id -> distinct event
      { ...makeEvent({ id: 'evt-3', ledger: 150, txHash: 'tx-2' }), source: 'live' },
      // New event
      { ...makeEvent({ id: 'evt-4', ledger: 200, txHash: 'tx-3' }), source: 'live' },
    ];

    const merged = mergeEscrowEvents(indexed, live);

    expect(merged).toHaveLength(4);
    const keys = merged.map(eventKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('prefers the indexed source when the same event appears in both', () => {
    const indexed: SourcedActivityEvent[] = [
      { ...makeEvent({ id: 'evt-1', ledger: 100, txHash: 'tx-1' }), source: 'indexed' },
    ];
    const live: SourcedActivityEvent[] = [
      { ...makeEvent({ id: 'evt-1', ledger: 100, txHash: 'tx-1' }), source: 'live' },
    ];

    const merged = mergeEscrowEvents(indexed, live);

    expect(merged).toHaveLength(1);
    expect(merged[0].source).toBe('indexed');
  });

  it('handles empty inputs', () => {
    expect(mergeEscrowEvents([], [])).toEqual([]);
  });
});

describe('loadEscrowActivity', () => {
  it('pages through API history using the cursor until exhausted', async () => {
    mockedGetEscrowHistory
      .mockResolvedValueOnce({
        entries: [makeHistoryEntry({ id: 'h-1', ledger: 100, txHash: 'tx-1' })],
        nextCursor: 'cursor-1',
      })
      .mockResolvedValueOnce({
        entries: [makeHistoryEntry({ id: 'h-2', ledger: 200, txHash: 'tx-2' })],
        nextCursor: null,
      });
    mockedFetchEscrowEvents.mockResolvedValueOnce([]);

    const result = await loadEscrowActivity('escrow-1');

    expect(mockedGetEscrowHistory).toHaveBeenCalledTimes(2);
    expect(mockedGetEscrowHistory).toHaveBeenNthCalledWith(1, 'escrow-1', undefined);
    expect(mockedGetEscrowHistory).toHaveBeenNthCalledWith(2, 'escrow-1', 'cursor-1');
    expect(result.events).toHaveLength(2);
    expect(result.events.every((e) => e.source === 'indexed')).toBe(true);
    expect(result.partial).toBe(false);
  });

  it('merges API history with live RPC events and de-duplicates', async () => {
    mockedGetEscrowHistory.mockResolvedValueOnce({
      entries: [
        makeHistoryEntry({ id: 'evt-1', ledger: 100, txHash: 'tx-1' }),
        makeHistoryEntry({ id: 'evt-2', ledger: 200, txHash: 'tx-2' }),
      ],
      nextCursor: null,
    });
    mockedFetchEscrowEvents.mockResolvedValueOnce([
      makeEvent({ id: 'evt-2', ledger: 200, txHash: 'tx-2' }),
      makeEvent({ id: 'evt-3', ledger: 300, txHash: 'tx-3' }),
    ]);

    const result = await loadEscrowActivity('escrow-1');

    expect(result.events).toHaveLength(3);
    expect(result.events.map((e) => e.ledger)).toEqual([100, 200, 300]);
    expect(result.events.find((e) => e.ledger === 100)?.source).toBe('indexed');
    expect(result.events.find((e) => e.ledger === 300)?.source).toBe('live');
    expect(result.partial).toBe(false);
  });

  it('still returns live events when API history fails', async () => {
    mockedGetEscrowHistory.mockRejectedValueOnce(new Error('API down'));
    mockedFetchEscrowEvents.mockResolvedValueOnce([
      makeEvent({ id: 'evt-1', ledger: 100, txHash: 'tx-1' }),
    ]);

    const result = await loadEscrowActivity('escrow-1');

    expect(result.events).toHaveLength(1);
    expect(result.events[0].source).toBe('live');
    expect(result.partial).toBe(true);
    expect(result.errors.history).toBeInstanceOf(Error);
  });

  it('still returns indexed events when RPC fails', async () => {
    mockedGetEscrowHistory.mockResolvedValueOnce({
      entries: [makeHistoryEntry({ id: 'evt-1', ledger: 100, txHash: 'tx-1' })],
      nextCursor: null,
    });
    mockedFetchEscrowEvents.mockRejectedValueOnce(new Error('RPC down'));

    const result = await loadEscrowActivity('escrow-1');

    expect(result.events).toHaveLength(1);
    expect(result.events[0].source).toBe('indexed');
    expect(result.partial).toBe(true);
    expect(result.errors.live).toBeInstanceOf(Error);
  });

  it('returns empty events and partial flag when both sources fail', async () => {
    mockedGetEscrowHistory.mockRejectedValueOnce(new Error('API down'));
    mockedFetchEscrowEvents.mockRejectedValueOnce(new Error('RPC down'));

    const result = await loadEscrowActivity('escrow-1');

    expect(result.events).toEqual([]);
    expect(result.partial).toBe(true);
    expect(result.errors.history).toBeInstanceOf(Error);
    expect(result.errors.live).toBeInstanceOf(Error);
  });
});