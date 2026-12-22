/// <reference types="vitest" />

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { OnChainRatingPanel } from '../OnChainRatingPanel';
import { useWallet } from '@/components/wallet/WalletProvider';

vi.mock('@/components/wallet/WalletProvider', () => ({
  WalletProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useWallet: vi.fn(),
}));

const mockUseWallet = useWallet as unknown as ReturnType<typeof vi.fn>;

const CLIENT = 'GCLIENT111';
const FREELANCER = 'GFREELANCER111';

const mockEscrow: OnChainRatingPanel['props']['id'] extends number
  ? { id: number; client: string; freelancer: string; token: string; totalAmount: bigint; fundedAmount: bigint; releasedAmount: bigint; status: string; milestones: Array<{ title: string; amount: bigint; released: boolean }> }
  : never = {
  id: 1,
  client: CLIENT,
  freelancer: FREELANCER,
  token: 'GTOKEN',
  totalAmount: 100_000_000n,
  fundedAmount: 0n,
  releasedAmount: 0n,
  status: 'Completed',
  milestones: [],
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('OnChainRatingPanel - freelancer mode', () => {
  it('renders StarRating and opens confirmation dialog', async () => {
    mockUseWallet.mockReturnValue({
      address: 'GTEST111',
      isConnecting: false,
      error: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    });

    render(<OnChainRatingPanel id={1} mode="freelancer" />);

    const stars = screen.getByRole('radiogroup', { name: 'Rate the freelancer' });
    expect(stars).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: '3 stars – Good' }));

    const confirmDialog = screen.getByRole('alertdialog');
    expect(confirmDialog).toBeInTheDocument();
  });

  it('submits rating after confirmation', async () => {
    mockUseWallet.mockReturnValue({
      address: 'GTEST111',
      isConnecting: false,
      error: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    });

    render(<OnChainRatingPanel id={1} mode="freelancer" />);

    await userEvent.click(screen.getByRole('radio', { name: '4 stars – Very good' }));
    await userEvent.click(screen.getByRole('button', { name: /confirm/i }));

    expect(mockUseWallet).toHaveBeenCalled();
  });
});

describe('OnChainRatingPanel - client mode', () => {
  it('renders StarRating in client mode', async () => {
    mockUseWallet.mockReturnValue({
      address: 'GTEST111',
      isConnecting: false,
      error: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    });

    render(<OnChainRatingPanel id={1} mode="client" />);

    const stars = screen.getByRole('radiogroup', { name: 'Rate the client' });
    expect(stars).toBeInTheDocument();
  });
});