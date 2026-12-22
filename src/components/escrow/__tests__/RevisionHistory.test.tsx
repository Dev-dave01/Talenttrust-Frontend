import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const apiMock = vi.hoisted(() => ({ getRevisions: vi.fn() }));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, getRevisions: apiMock.getRevisions };
});

import { ApiError, type ContractRevision } from '@/lib/api';
import { RevisionHistory } from '../RevisionHistory';

const REVISIONS: ContractRevision[] = [
  {
    revision: 2,
    at: '2026-01-02T10:00:00.000Z',
    actor: 'GCLIENT',
    changes: [{ field: 'title', from: 'Old title', to: 'New title' }],
  },
  {
    revision: 3,
    at: '2026-01-03T10:00:00.000Z',
    changes: [
      {
        field: 'milestones',
        from: [{ index: 0, title: 'Design', amount: 100, released: false }],
        to: [{ index: 0, title: 'Design', amount: 100, released: true }],
      },
    ],
  },
];

function details(): HTMLDetailsElement {
  const summary = screen.getByText('Revision history');
  const element = summary.closest('details');
  if (!element) throw new Error('Revision history details not found');
  return element;
}

function setOpen(open: boolean) {
  const element = details();
  element.open = open;
  fireEvent(element, new Event('toggle'));
}

function expand() {
  setOpen(true);
}

beforeEach(() => {
  apiMock.getRevisions.mockReset();
});

describe('RevisionHistory', () => {
  it('loads lazily on first expand and renders revisions newest first with old-to-new diffs', async () => {
    apiMock.getRevisions.mockResolvedValue(REVISIONS);
    const { container } = render(<RevisionHistory id={42} />);

    expect(apiMock.getRevisions).not.toHaveBeenCalled();
    expand();

    expect(apiMock.getRevisions).toHaveBeenCalledWith(42);
    expect(await screen.findByText('Revision 3')).toBeInTheDocument();
    expect(screen.getByText('GCLIENT')).toBeInTheDocument();
    expect(screen.getByText('Old title')).toHaveClass('revision-old');
    expect(screen.getByText('New title')).toHaveClass('revision-new');
    expect(screen.getByText('milestones[0].released')).toBeInTheDocument();
    expect(screen.getByText('No')).toHaveClass('revision-old');
    expect(screen.getByText('Yes')).toHaveClass('revision-new');

    const times = [...container.querySelectorAll('time')].map((time) => time.getAttribute('dateTime'));
    expect(times).toEqual(['2026-01-03T10:00:00.000Z', '2026-01-02T10:00:00.000Z']);
  });

  it('does not refetch when the panel is collapsed and expanded again', async () => {
    apiMock.getRevisions.mockResolvedValue(REVISIONS);
    render(<RevisionHistory id={42} />);

    expand();
    await screen.findByText('Revision 3');
    setOpen(false);
    setOpen(true);

    expect(apiMock.getRevisions).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new ApiError({ kind: 'http', status: 404, message: 'Not found' }), /not available/i],
    [new ApiError({ kind: 'schema', message: 'bad shape' }), /unexpected data/i],
    [new Error('Network unavailable'), /could not load/i],
  ])('contains %s errors inside the panel', async (error, message) => {
    apiMock.getRevisions.mockRejectedValue(error);
    render(<RevisionHistory id={42} />);

    expand();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByText('Revision history')).toBeInTheDocument();
  });

  it('retries after a failed load', async () => {
    apiMock.getRevisions.mockRejectedValueOnce(new Error('Network unavailable'));
    render(<RevisionHistory id={42} />);

    expand();
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/i);
    apiMock.getRevisions.mockResolvedValueOnce([{ revision: 2, at: '2026-01-02T10:00:00.000Z', changes: [] }]);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByText('Revision 2')).toBeInTheDocument();
    expect(apiMock.getRevisions.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
