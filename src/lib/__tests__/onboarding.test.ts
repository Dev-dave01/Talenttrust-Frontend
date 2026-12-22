import { describe, it, expect, vi } from 'vitest';
import {
  evaluateInstall,
  evaluateConnect,
  evaluateNetwork,
  evaluateFunded,
  evaluateFirstEscrow,
  computeOnboardingStatus,
  stepToExplanation,
  OnboardingStep,
  OnboardingStatus,
} from '@/lib/onboarding';

// ── Mock getRpcServer ──────────────────────────────────────────────
vi.mock('@/lib/stellar/rpc', () => {
  const actual = vi.importActual('@/lib/stellar/rpc');
  return {
    ...actual,
    getRpcServer: vi.fn().mockReturnValue({
      url: 'https://soroban-testnet.stellar.org',
      getAccount: vi.fn(),
    }),
  };
});

import { getRpcServer } from '@/lib/stellar/rpc';

const mockGetRpcServer = getRpcServer;

// Restore after mock – the real getRpcServer returns a Server instance.
// For tests we just use the mock URL.

describe('onboarding – step evaluation (pure functions)', () => {
  describe('evaluateInstall', () => {
    it('returns pass for true', () => {
      expect(evaluateInstall(true)).toBe('pass');
    });
    it('returns false for false', () => {
      expect(evaluateInstall(false)).toBe('fail');
    });
    it('returns unknown for undefined', () => {
      expect(evaluateInstall(undefined)).toBe('unknown');
    });
  });

  describe('evaluateConnect', () => {
    it('returns pass when connected and address provided', () => {
      expect(evaluateConnect(true, 'G...')).toBe('pass');
    });
    it('returns fail when connected but no address', () => {
      expect(evaluateConnect(true, null)).toBe('fail');
    });
    it('returns fail when not connected', () => {
      expect(evaluateConnect(false, 'G...')).toBe('fail');
    });
  });

  describe('evaluateNetwork', () => {
    it('returns pass on testnet with testnet passphrase', () => {
      expect(
        evaluateNetwork('Test SDF Network ; September 2015', 'testnet'),
      ).toBe('pass');
    });
    it('returns pass on mainnet with mainnet passphrase', () => {
      expect(
        evaluateNetwork('Public Global Stellar Network ; October 2015', 'mainnet'),
      ).toBe('pass');
    });
    it('returns fail on mainnet with testnet passphrase', () => {
      expect(evaluateNetwork('Test SDF Network ; September 2015', 'mainnet')).toBe('fail');
    });
    it('returns unknown for undefined passphrase', () => {
      expect(evaluateNetwork(undefined, 'testnet')).toBe('unknown');
    });
  });

  describe('evaluateFunded', () => {
    it('returns pass on testnet when address provided', () => {
      const rpc = mockGetRpcServer();
      expect(evaluateFunded('G...', rpc)).toBe('pass');
    });
    it('returns unknown when address is null', () => {
      expect(evaluateFunded(null, mockGetRpcServer())).toBe('unknown');
    });
  });

  describe('evaluateFirstEscrow', () => {
    it('returns pass when hasSignedEscrow is true', () => {
      expect(evaluateFirstEscrow(true)).toBe('pass');
    });
    it('returns fail when hasSignedEscrow is false', () => {
      expect(evaluateFirstEscrow(false)).toBe('fail');
    });
    it('returns unknown for undefined', () => {
      expect(evaluateFirstEscrow(undefined)).toBe('unknown');
    });
  });
});

describe('onboarding – computeOnboardingStatus', () => {
  it('returns ready: true when all steps pass on testnet', () => {
    const status = computeOnboardingStatus(
      true, // installed
      true, // connected
      'GASH75QA5Z7OAUJIR73RSOVCI7YX7HRO3PJQ3X77XU73MI4RDP5A7V4K', // address
      'Test SDF Network ; September 2015', // passphrase
    );
    expect(status.ready).toBe(true);
    expect(status.explanation).toBe('');
    expect(status.steps.install).toBe('pass');
    expect(status.steps.connect).toBe('pass');
    expect(status.steps.network).toBe('pass');
    expect(status.steps.funded).toBe('pass');
  });

  it('returns ready: false and explanation when install is missing', () => {
    const status = computeOnboardingStatus(
      false, // installed
      true,
      'GASH75QA5Z7OAUJIR73RSOVCI7YX7HRO3PJQ3X77XU73MI4RDP5A7V4K',
      'Test SDF Network ; September 2015',
    );
    expect(status.ready).toBe(false);
    expect(status.explanation).not.toBe('');
    expect(status.steps.install).toBe('fail');
  });

  it('returns explanation for wrong network on mainnet', () => {
    const status = computeOnboardingStatus(
      true,
      true,
      'GASH75QA5Z7OAUJIR73RSOVCI7YX7HRO3PJQ3X77XU73MI4RDP5A7V4K',
      'Public Global Stellar Network ; October 2015',
    );
    expect(status.ready).toBe(false);
    expect(status.steps.network).toBe('fail');
    expect(status.explanation).toContain('Wrong network');
  });
});

describe('onboarding – stepToExplanation', () => {
  it('returns install explanation on fail', () => {
    expect(stepToExplanation('install', 'fail')).toContain('Freighter is not installed');
  });
  it('returns connect explanation on fail', () => {
    expect(stepToExplanation('connect', 'fail')).toContain('Wallet is not connected');
  });
  it('returns network explanation on fail', () => {
    expect(stepToExplanation('network', 'fail')).toContain('Wrong network');
  });
  it('returns funded explanation on fail', () => {
    expect(stepToExplanation('funded', 'fail')).toContain('No XLM');
  });
  it('returns firstEscrow explanation on fail', () => {
    expect(stepToExplanation('firstEscrow', 'fail')).toContain('First escrow');
  });
});