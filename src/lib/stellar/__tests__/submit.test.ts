import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetRpcServer,
  mockRunSubmit,
  DEFAULT_PASSPHRASE,
  DEFAULT_SERVER,
} = vi.hoisted(() => {
  const DEFAULT_PASSPHRASE = 'Test SDF Network ; September 2015';
  const DEFAULT_SERVER = { name: 'default-rpc-server' };
  return {
    mockGetRpcServer: vi.fn(),
    mockRunSubmit: vi.fn(),
    DEFAULT_PASSPHRASE,
    DEFAULT_SERVER,
  };
});

vi.mock('../rpc', () => ({
  getRpcServer: mockGetRpcServer,
  NETWORK_PASSPHRASE: DEFAULT_PASSPHRASE,
}));

vi.mock('../transaction', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../transaction')>();
  return {
    ...actual,
    submitTransaction: mockRunSubmit,
  };
});

import { escrowErrorMessage } from '../errors';
import { signTransaction as freighterSignTransaction } from '../freighter';
import { simulateSignSubmit } from '../submit';
import {
  TransactionCancelledError,
  type RpcSubmitServer,
  type SubmitResult,
  type SubmitTransactionOptions,
  type TransactionStage,
} from '../transaction';

const TX_XDR = 'AAAAAgAAAAB-test-transaction-xdr';
const SIGNER = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const HASH = 'aabbcc001122334455667788';
const onStatus = vi.fn();

function mockSuccessfulSubmission(result: SubmitResult = { hash: HASH, returnValue: undefined }) {
  mockRunSubmit.mockResolvedValue(result);
}

function lastSubmissionOptions(): SubmitTransactionOptions {
  const call = mockRunSubmit.mock.calls.at(-1);
  expect(call).toBeDefined();
  return call![1] as SubmitTransactionOptions;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetRpcServer.mockReturnValue(DEFAULT_SERVER);
  mockSuccessfulSubmission();
});

describe('simulateSignSubmit status mapping', () => {
  it('maps signing to awaiting_signature and forwards every pipeline stage with its detail', async () => {
    const forwardedStages: Array<{ stage: TransactionStage; detail?: string }> = [
      { stage: 'simulating' },
      { stage: 'signing', detail: 'confirm in wallet' },
      { stage: 'submitting', detail: 'broadcasting' },
      { stage: 'confirmed', detail: `hash ${HASH}` },
    ];

    mockRunSubmit.mockImplementation(async (_txXdr, options) => {
      for (const { stage, detail } of forwardedStages) {
        options.onStatus?.(stage, detail);
      }
      return { hash: HASH, returnValue: 'ok' };
    });

    await expect(simulateSignSubmit(TX_XDR, SIGNER, onStatus)).resolves.toBe(HASH);
    expect(onStatus.mock.calls).toEqual([
      ['simulating', undefined],
      ['awaiting_signature', 'confirm in wallet'],
      ['submitting', 'broadcasting'],
      ['confirmed', `hash ${HASH}`],
    ]);
  });
});

describe('simulateSignSubmit error handling', () => {
  it('rethrows TransactionCancelledError unchanged', async () => {
    const cancellation = new TransactionCancelledError('cancelled by caller');
    mockRunSubmit.mockRejectedValue(cancellation);

    await expect(simulateSignSubmit(TX_XDR, SIGNER, onStatus)).rejects.toBe(cancellation);
  });

  it('converts contract errors to their friendly message', async () => {
    const friendlyMessage = escrowErrorMessage(13);
    expect(friendlyMessage).toBeDefined();
    mockRunSubmit.mockRejectedValue(
      new Error('HostError: Error(Contract, #13)'),
    );

    await expect(simulateSignSubmit(TX_XDR, SIGNER, onStatus)).rejects.toThrow(friendlyMessage!);
  });
});

describe('simulateSignSubmit option defaults and overrides', () => {
  it('supplies default server, signer, network passphrase, and error label', async () => {
    await expect(simulateSignSubmit(TX_XDR, SIGNER, onStatus)).resolves.toBe(HASH);

    expect(mockGetRpcServer).toHaveBeenCalledTimes(1);
    expect(mockRunSubmit).toHaveBeenCalledWith(TX_XDR, expect.any(Object));
    const options = lastSubmissionOptions();
    expect(options.server).toBe(DEFAULT_SERVER);
    expect(options.sign).toBe(freighterSignTransaction);
    expect(options.networkPassphrase).toBe(DEFAULT_PASSPHRASE);
    expect(options.signerAddress).toBe(SIGNER);
    expect(options.errorLabel).toBe('Submit failed');
    expect(options.onStatus).toEqual(expect.any(Function));
  });

  it('honours caller-supplied server, sign, and networkPassphrase overrides', async () => {
    const customServer: RpcSubmitServer = {
      prepareTransaction: vi.fn(),
      simulateTransaction: vi.fn(),
      sendTransaction: vi.fn(),
      getTransaction: vi.fn(),
    };
    const customSign = vi.fn(async (xdr: string) => xdr);
    const options: SubmitTransactionOptions = {
      server: customServer,
      sign: customSign,
      networkPassphrase: 'Custom Network Passphrase',
      errorLabel: 'Custom submit error',
      timeoutMs: 5_000,
    };

    await expect(simulateSignSubmit(TX_XDR, SIGNER, onStatus, options)).resolves.toBe(HASH);

    expect(mockGetRpcServer).not.toHaveBeenCalled();
    const forwarded = lastSubmissionOptions();
    expect(forwarded.server).toBe(customServer);
    expect(forwarded.sign).toBe(customSign);
    expect(forwarded.networkPassphrase).toBe('Custom Network Passphrase');
    expect(forwarded.errorLabel).toBe('Custom submit error');
    expect(forwarded.timeoutMs).toBe(5_000);
    expect(forwarded.signerAddress).toBe(SIGNER);
    expect(forwarded.onStatus).not.toBe(onStatus);
  });
});
