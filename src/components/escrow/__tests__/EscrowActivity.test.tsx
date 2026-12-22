import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { decodeEvent } from '@/lib/stellar/events';
import { rawEvent } from '@/test/eventFixtures';

const { fetchEscrowEvents, loadEscrowHistory } = vi.hoisted(() => ({
  fetchEscrowEvents: vi.fn(),
  loadEscrowHistory: vi.fn(),
}));

vi.mock('@/lib/stellar/events', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/stellar/events')>()),
  fetchEscrowEvents,
}));

vi.mock('@/lib/escrowHistory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/escrowHistory')>()),
  loadEscrowHistory,
}));

import { EscrowActivity } from '../EscrowActivity';

const created = decodeEvent(rawEvent('created', { ledger: 10, id: '10-1' }));
const deposit = decodeEvent(rawEvent('deposit', { ledger: 20, id: '20-1' }));
const released = decodeEvent(rawEvent('released', { ledger: 30, id: '30-1' }));

function historyResult(
  events: typeof created[],
  overrides: Partial<{
    indexedFailed: boolean;
    liveFailed: boolean;
    indexedError: string;
    liveError: string;
  }> = {},
) {
  return {
    events: events.map((event) => ({ event, source: 'indexed' as const })),
    indexedFailed: false,
    liveFailed: false,
    indexedError: undefined,
    liveError: undefined,
    ...overrides,
  };
}

describe('EscrowActivity', () => {
  beforeEach(() => {
    fetchEscrowEvents.mockReset();
    loadEscrowHistory.mockReset();
    loadEscrowHistory.mockResolvedValue(historyResult([]));
  });

  afterEach(() => {
    cleanup();
  });

  it('shows a loading state while events are fetched', async () => {
    loadEscrowHistory.mockReturnValue(new Promise(() => {}));
    render(<EscrowActivity escrowId={4} />);

    expect(screen.getByRole('status')).toHaveTextContent(/loading on-chain activity/i);
    await waitFor(() => expect(loadEscrowHistory).toHaveBeenCalledWith(4));
  });

  it('renders the populated timeline oldest first with transaction links', async () => {
    loadEscrowHistory.mockResolvedValue(historyResult([created, deposit]));
    render(<EscrowActivity escrowId={4} />);

    const list = await screen.findByRole('list', { name: /on-chain activity for escrow #4/i });
    const items = screen.getAllByRole('listitem');
    expect(list.tagName).toBe('OL');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Escrow #4 created for 300 XLM');
    expect(items[1]).toHaveTextContent('Escrow #4 funded with 150 XLM');

    const links = screen.getAllByRole('link', { name: /view transaction/i });
    expect(links[0]).toHaveAttribute(
      'href',
      `https://stellar.expert/explorer/testnet/tx/${created.txHash}`,
    );
    expect(links[1]).toHaveAttribute(
      'href',
      `https://stellar.expert/explorer/testnet/tx/${deposit.txHash}`,
    );
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(links[0]).toHaveAttribute('rel', 'noreferrer');
  });

  it('renders indexed-only history for escrows older than the RPC window', async () => {
    loadEscrowHistory.mockResolvedValue(historyResult([created, deposit]));
    render(<EscrowActivity escrowId={4} />);

    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(2));
    expect(screen.getAllByText(/indexed/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/live/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('merges indexed and live events and labels each source', async () => {
    loadEscrowHistory.mockResolvedValue({
      events: [
        { event: created, source: 'indexed' as const },
        { event: deposit, source: 'indexed' as const },
        { event: released, source: 'live' as const },
      ],
      indexedFailed: false,
      liveFailed: false,
      indexedError: undefined,
      liveError: undefined,
    });
    render(<EscrowActivity escrowId={4} />);

    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(3));
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Escrow #4 created for 300 XLM');
    expect(items[0]).toHaveTextContent(/indexed/i);
    expect(items[1]).toHaveTextContent('Escrow #4 funded with 150 XLM');
    expect(items[1]).toHaveTextContent(/indexed/i);
    expect(items[2]).toHaveTextContent(/released/i);
    expect(items[2]).toHaveTextContent(/live/i);
  });

  it('renders the remaining source with a partial-results notice when the indexer fails', async () => {
    loadEscrowHistory.mockResolvedValue({
      events: [{ event: deposit, source: 'live' as const }],
      indexedFailed: true,
      liveFailed: false,
      indexedError: 'history API unavailable',
      liveError: undefined,
    });
    render(<EscrowActivity escrowId={4} />);

    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
    expect(screen.getByText('Escrow #4 funded with 150 XLM')).toBeInTheDocument();
    expect(screen.getByText(/live/i)).toBeInTheDocument();
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(/partial/i);
    expect(notice).toHaveTextContent(/history API unavailable/i);
  });

  it('renders the remaining source with a partial-results notice when the RPC fails', async () => {
    loadEscrowHistory.mockResolvedValue({
      events: [{ event: created, source: 'indexed' as const }],
      indexedFailed: false,
      liveFailed: true,
      indexedError: undefined,
      liveError: 'RPC down',
    });
    render(<EscrowActivity escrowId={4} />);

    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
    expect(screen.getByText('Escrow #4 created for 300 XLM')).toBeInTheDocument();
    expect(screen.getByText(/indexed/i)).toBeInTheDocument();
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(/partial/i);
    expect(notice).toHaveTextContent(/RPC down/i);
  });

  it('shows an empty state when the escrow has no events', async () => {
    loadEscrowHistory.mockResolvedValue(historyResult([]));
    render(<EscrowActivity escrowId={7} />);

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(/no on-chain activity for this escrow/i),
    );
  });

  it('shows an error state and retries the failed request', async () => {
    loadEscrowHistory.mockRejectedValueOnce(new Error('RPC down'));
    const user = userEvent.setup();
    render(<EscrowActivity escrowId={4} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/couldn't load the activity/i);
    expect(alert).toHaveTextContent('RPC down');

    loadEscrowHistory.mockResolvedValueOnce(historyResult([deposit]));
    await user.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => expect(screen.getByText('Escrow #4 funded with 150 XLM')).toBeInTheDocument());
    expect(loadEscrowHistory).toHaveBeenCalledTimes(2);
  });

  it('reports an HTTP status from the RPC in the error state', async () => {
    loadEscrowHistory.mockRejectedValue(
      Object.assign(new Error('failed'), { response: { status: 503 } }),
    );
    render(<EscrowActivity escrowId={4} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/HTTP 503/i);
  });

  it('rejects an invalid escrow id without calling the RPC', async () => {
    render(<EscrowActivity escrowId={0} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid escrow id/i);
    expect(loadEscrowHistory).not.toHaveBeenCalled();
    expect(fetchEscrowEvents).not.toHaveBeenCalled();
  });
});
