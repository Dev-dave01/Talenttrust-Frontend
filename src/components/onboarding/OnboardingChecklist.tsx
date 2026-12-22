'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useOptionalWallet, useWallet } from '@/components/wallet/WalletProvider';
import { computeOnboardingStatus, OnboardingStep, OnboardingStatus, friendbotUrl, accountExists } from '@/lib/onboarding';
import { safeGet, safeSet, safeRemove } from '@/lib/safeStorage';
import { site } from '@/lib/site';
import { useRouter } from 'next/navigation';

const DISMISS_KEY_PREFIX = 'tt.onboarding.dismiss.';
const STORAGE_VERSION = 1;

/** Persist dismissal of the onboarding checklist for a given address.
 * Key format: tt.onboarding.dismiss.{addressVersioned}
 * Versioned so we can bump semantics later without breaking existing data. */
function getDismissKey(address: string): string {
  return `${DISMISS_KEY_PREFIX}v${STORAGE_VERSION}:${address}`;
}

function isDismissed(address: string, storage: Storage): boolean {
  return safeGet(getDismissKey(address), storage) === '1';
}

function markDismissed(address: string, storage: Storage): void {
  safeSet(getDismissKey(address), '1', storage);
}

/** Offer Friendbot funding on testnet only.
 * After funding, re-checks the account and updates the onboarding state.
 */
async function fundWithFriendbot(
  address: string,
  rpc: ReturnType<typeof import('@/lib/stellar/rpc').getRpcServer>,
): Promise<{ funded: boolean; error?: string }> {
  const url = friendbotUrl(address);
  const timeoutMs = 10_000; // 10 second timeout for the funding request

  try {
    // Open Friendbot in a new tab/window and wait briefly for the account to be funded.
    // We use a simple timeout approach – the user clicks, a new tab opens to Friendbot,
    // and after the timeout we re-check the account.
    const fundingWindow = window.open(url, '_blank');
    if (!fundingWindow) {
      return { error: 'Popup blocked. Please allow popups for this site.' };
    }

    // Wait for the funding to propagate and the account to appear.
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        await rpc.getAccount(address);
        return { funded: true };
      } catch {
        // Account not yet funded, keep polling.
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    // Timeout reached – account may or may not be funded; re-check once more.
    try {
      await rpc.getAccount(address);
      return { funded: true };
    } catch {
      return { funded: false, error: 'Friendbot funding timed out. Please try again.' };
    }
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** OnboardingChecklist – rendered on /contracts for testnet users.
 * Shows a dismissible checklist of steps and offers Friendbot funding on testnet.
 * Never renders on mainnet (caller responsibility). */
export function OnboardingChecklist() {
  const { state } = useWallet();
  const router = useRouter();

  // Never show on mainnet – the caller should guard against this, but we double-check.
  if (site.network === 'mainnet') {
    return null;
  }

  // Persistent dismissal per address.
  const storage = typeof localStorage !== 'undefined' ? localStorage : null;
  const address = state.address ?? null;

  // Load dismissal status once.
  const [dismissed, setDismissed] = useState<boolean>(false);
  useEffect(() => {
    if (address && storage) {
      setDismissed(isDismissed(address, storage));
    }
  }, [address, storage]);

  // Re-mark dismissed when the user dismisses.
  const handleDismiss = useCallback(() => {
    if (address && storage) {
      markDismissed(address, storage);
      setDismissed(true);
    }
  }, [address, storage]);

  // Compute onboarding status.
  const [status, setStatus] = useState<OnboardingStatus>({
    ready: false,
    steps: {} as Record<OnboardingStep, 'pass' | 'fail' | 'unknown'>,
    address: null,
    explanation: '',
  });

  useEffect(() => {
    if (!address) {
      setStatus({
        ready: false,
        steps: {} as Record<OnboardingStep, 'pass' | 'fail' | 'unknown'>,
        address: null,
        explanation: 'Connect your wallet to see onboarding steps.',
      });
      return;
    }
    setStatus(computeOnboardingStatus(/*installed*/ true, state.type !== 'disconnected', address, state.passphrase));
  }, [address, state.type, state.passphrase]);

  // If the user dismissed and later returns, we don't re-show unless they refresh.
  if (dismissed && status.ready) {
    return null;
  }

  // If already ready, no need to show checklist.
  if (status.ready) {
    return null;
  }

  // Friendbot funding logic.
  const [fundingError, setFundingError] = useState<string | null>(null);

  const handleFundFriendbot = useCallback(async () => {
    setFundingError(null);
    if (!address) return;
    // We need the RPC server – create it inline or reuse getRpcServer.
    // To keep this pure/isolated, we create the server here.
    const { getRpcServer } = await import('@/lib/stellar/rpc');
    const rpc = getRpcServer();
    const result = await fundWithFriendbot(address, rpc);
    if (result.funded) {
      // Re-compute status after funding.
      setStatus(computeOnboardingStatus(/*installed*/ true, state.type !== 'disconnected', address, state.passphrase));
    } else {
      setFundingError(result.error ?? 'Unknown error during Friendbot funding.');
    }
  }, [address, state.type]);

  return (
    <div
      className="onboarding-checklist"
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: '8px',
        background: '#f8fafc',
        padding: '1rem',
        marginBottom: '1rem',
      }}
    >
      {!dismissed && !status.ready && !status.ready
        ? (
            <>
              <h3 className="font-medium mb-2">Welcome to TalentTrust</h3>
              <p className="text-sm text-muted- mb-3">
                To get started, complete the following steps:
              </p>

              {/* Install step */}
              <div className="flex items-baseline gap-2 mb-1">
                <span className={status.steps.install === 'pass' ? 'text-success' : 'text-muted'}">
                  {status.steps.install === 'pass' ? '✓' : '○'} Freighter installed
                </span>
              </div>

              {/* Connect step */}
              <div className="flex items-baseline gap-2 mb-1">
                <span className={status.steps.connect === 'pass' ? 'text-success' : 'text-muted'}>
                  {status.steps.connect === 'pass' ? '✓' : '○'} Wallet connected
                </span>
              </div>

              {/* Network step */}
              <div className="flex items-baseline gap-2 mb-1">
                <span className={status.steps.network === 'pass' ? 'text-success' : 'text-muted'}>
                  {status.steps.network === 'pass' ? '✓' : '○'} Correct network
                </span>
              </div>

              {/* Funded step – only on testnet */}
              {site.network === 'testnet' ? (
                <div className="flex items-baseline gap-2 mb-1">
                  <span
                    className={
                      status.steps.funded === 'pass'
                        ? 'text-success'
                        : status.steps.funded === 'fail'
                          ? 'text-error'
                          : 'text-muted'
                    }
                  >
                    {status.steps.funded === 'pass'
                      ? '✓'
                      : status.steps.funded === 'fail'
                        ? '○'
                        : '⟳'}
                    {status.steps.funded === 'pass'
                      ? ' Funded'
                      : status.steps.funded === 'fail'
                        ? 'No XLM'
                        : 'Checking...'}
                  </span>
                </div>
              ) : (
                <div className="flex items-baseline gap-2 mb-1">
                  <span className={status.steps.funded === 'pass' ? 'text-success' : 'text-muted'}>
                    {status.steps.funded === 'pass' ? '✓' : '○'} Funded
                  </span>
                </div>
              )}

              {/* First escrow step placeholder – shown after first transaction */}
              {status.steps.firstEscrow !== 'pass' && (
                <div className="flex items-baseline gap-2 mb-1">
                  <span className={status.steps.firstEscrow === 'fail' ? 'text-error' : 'text-muted'}>
                    {status.steps.firstEscrow === 'fail' ? '○' : '⟳'} First escrow
                  </span>
                </div>
              )}

              {/* Friendbot funding button (testnet only) */}
              {site.network === 'testnet' && !status.steps.funded?.includes('pass')
                ? (
                    <button
                      onClick={handleFundFriendbot}
                      className="mt-2 inline-block px-3 py-1 text-sm font-medium text-blue-600 bg-blue-50 rounded hover:bg-blue-100"
                      disabled={!!fundingError}
                    >
                      Fund with Friendbot
                    </button>
                  )
                    : null}

              {/* Funding error message */}
              {fundingError && (
                <p className="mt-2 text-sm text-error">{fundingError}</p>
              )}

              {/* Dismiss button */}
              <button
                onClick={handleDismiss}
                className="mt-2 float-right ml-2 px-3 py-1 text-sm text-gray-500 hover:text-gray-800"
              >
               Dismiss
              </button>
            </>
          )
        : null}
    </div>
  );
}