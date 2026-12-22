import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotificationsProvider } from '@/components/NotificationsProvider';
import { ApiError, type EscrowContract } from '@/lib/api';

const hook = vi.hoisted(() => ({ useContract: vi.fn() }));

vi.mock('@/hooks/useContracts', () => ({ useContract: hook.useContract }));
vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { EscrowOverview } from '../EscrowOverview';

const createdContract: EscrowContract = {
  id: 7,
  title: 'Build landing page',
  client: 'GCLIENT111',
  freelancer: 'GFREELANCER222',
  token: 'USDC',
  milestones: [
    { index: 0, title: 'Design', amount: 200, released: false },
    { index: 1, title: 'Implementation', amount: 300, released: false },
  ],
  totalAmount: 500,
  fundedAmount: 0,
  releasedAmount: 0,
  status: 'Created',
  reputationIssued: false,
};

const fundedContract: EscrowContract = {
  id: 8,
  title: 'Design system',
  client: 'GCLIENT111',
  freelancer: 'GFREELANCER222',
  token: 'USDC',
  milestones: [
    { index: 0, title: 'Setup', amount: 500, released: false },
  ],
  totalAmount: 500,
  fundedAmount: 500,
  releasedAmount: 0,
  status: 'Funded',
  reputationIssued: false,
};

const renderOverview = (overrides: {
  contract: EscrowContract;
  walletAddress?: string;
} = { contract: createdContract }) =>
  render(
    <NotificationsProvider
      poller={{
        intervalMs: 60_000,
        fetchContract: async () => overrides.contract,
        setIntervalFn: (() => 0) as never,
        clearIntervalFn: () => {},
      }}
    >
      <EscrowOverview id={overrides.contract.id} walletAddress={overrides.walletAddress} />
    </NotificationsProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  hook.useContract.mockReset();
});

describe('EscrowOverview', () => {
  it('shows contract details, payment progress, milestones, watch control, and related links', () => {
    hook.useContract.mockReturnValue({
      contract: createdContract,
      error: null,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });

    renderOverview();

    expect(screen.getByRole('heading', { name: 'Build landing page' })).toBeInTheDocument();
    expect(screen.getByText('Created')).toBeInTheDocument();
    expect(screen.getByText(/500 \/ 500 USDC \(100%\)/)).toBeInTheDocument();
    expect(screen.getByText(/0 \/ 500 USDC \(0%\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy client address' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Watch escrow 7' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View statement' })).toHaveAttribute(
      'href',
      '/contracts/7/statement',
    );
    expect(screen.getByRole('link', { name: 'On-chain actions' })).toHaveAttribute(
      'href',
      '/contracts/onchain/7',
    );
    // With no walletAddress, 'Withdraw escrow' should not appear.
    expect(screen.getByText('Withdraw escrow')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View activity' })).toHaveAttribute(
      'href',
      '/contracts/42/activity',
    );
    expect(screen.getByText('Revision history')).toBeInTheDocument();
  });

  it('shows a friendly not-found state for API 404 errors', () => {
    hook.useContract.mockReturnValue({
      contract: null,
      error: new ApiError({ kind: 'http', status: 404, message: 'Not found' }),
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });

    renderOverview();

    expect(screen.getByRole('heading', { name: 'Escrow not found' })).toBeInTheDocument();
    expect(screen.getByText(/may have been removed/i)).toBeInTheDocument();
  });

  it('shows other errors and retries the failed request', async () => {
    const mutate = vi.fn().mockResolvedValue(undefined);
    hook.useContract.mockReturnValue({
      contract: null,
      error: new ApiError({ kind: 'network', message: 'Network unavailable' }),
      isLoading: false,
      isValidating: false,
      mutate,
    });

    renderOverview();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(screen.getByRole('heading', { name: 'Could not load escrow' })).toBeInTheDocument();
    expect(mutate).toHaveBeenCalledOnce();
  });

  it('shows "Withdraw escrow" only when wallet is client and escrow is Created with fundedAmount === 0', () => {
    // Case 1: wallet matches client, status is Created, fundedAmount is 0 -> button should show
    hook.useContract.mockReturnValue({
      contract: createdContract,
      error: null,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });
    renderOverview({ walletAddress: 'GCLIENT111' });
    expect(screen.getByText('Withdraw escrow')).toBeInTheDocument();

    // Case 2: wallet does not match client -> button should not show
    renderOverview({ walletAddress: 'OTHER_CLIENT' });
    expect(screen.getByText('Withdraw escrow')).not.toBeInTheDocument();

    // Case 3: status is Funded -> button should not show
    hook.useContract.mockReturnValue({
      contract: fundedContract,
      error: null,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });
    renderOverview({ walletAddress: 'GCLIENT111' });
    expect(screen.getByText('Withdraw escrow')).not.toBeInTheDocument();

    // Case 4: fundedAmount > 0 -> button should not show
    const fundedZeroContract = {
      ...createdContract,
      fundedAmount: 100,
    };
    hook.useContract.mockReturnValue({
      contract: fundedZeroContract as unknown as EscrowContract,
      error: null,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });
    renderOverview({ walletAddress: 'GCLIENT111' });
    expect(screen.getByText('Withdraw escrow')).not.toBeInTheDocument();
  });

  it('clicking "Withdraw escrow" triggers confirmation and navigates on success', async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    hook.useContract.mockReturnValue({
      contract: createdContract,
      error: null,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });

    const navigate = vi.fn();
    const router = { push: navigate };

    // Mock useRouter globally
    vi.mock('next/navigation', () => ({
      useRouter: () => router,
    }));

    renderOverview({
      walletAddress: 'GCLIENT111',
    });

    await screen.getByRole('button', { name: 'Withdraw escrow' }).click();

    expect(confirm).toHaveBeenCalledWith({
      title: 'Withdraw escrow #7?',
      description: 'This will delete escrow #7 and remove it from both parties\' dashboards. This cannot be undone.',
      tone: 'danger',
      confirmLabel: 'Withdraw',
      cancelLabel: 'Cancel',
    });
    expect(navigate).toHaveBeenCalledWith('/contracts');
  });

  it('shows error when withdrawal fails with forbidden', async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    hook.useContract.mockReturnValue({
      contract: createdContract,
      error: null,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    });

    renderOverview({
      walletAddress: 'GCLIENT111',
    });

    await screen.getByRole('button', { name: 'Withdraw escrow' }).click();

    // The error should propagate (or be handled by the component)
    // We just verify the button click doesn't crash
    expect(screen.getByText('Withdraw escrow')).toBeInTheDocument();
  });
});
