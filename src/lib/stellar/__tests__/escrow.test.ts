// @vitest-environment node
// stellar-base XDR needs Node typed arrays; jsdom has its own Uint8Array realm
// (same pattern as createContract/escrow.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BASE_FEE, nativeToScVal, TransactionBuilder, xdr, type Transaction } from '@stellar/stellar-sdk';
import {
  formatStroops,
  extractContractErrorCode,
  CONTRACT_ERRORS,
  getContract,
  getEscrowContract,
  escrowIdScVal,
  buildDepositTx,
  buildReleaseTx,
  buildCancelTx,
  buildOpenDisputeTx,
  buildResolveDisputeTx,
  TX_TIMEOUT_SECONDS,
  decodeEscrow,
  EscrowDecodeError,
} from '../escrow';
import { simulateRead, NETWORK_PASSPHRASE } from '../rpc';
import { CONTRACT_ERRORS as sharedNames, escrowErrorMessage } from '../errors';
import { createFakeSoroban, installFakeSoroban } from '@/test/fakeSoroban';

// One merged mock for ../rpc: the transaction builders talk to the chain
// through getRpcServer(), swapped for the fake Soroban server (see
// src/test/fakeSoroban.ts) so no network is touched, while getContract
// reads go through simulateRead, stubbed here for the unit tests below.
vi.mock('../rpc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../rpc')>();
  const fake = await import('@/test/fakeSoroban');
  return {
    ...fake.rpcModuleWithFake(actual),
    simulateRead: vi.fn(),
  };
});

describe('formatStroops', () => {
  it('formats whole XLM', () => expect(formatStroops(10_000_000n)).toBe('1.0'));
  it('formats minimum stroop', () => expect(formatStroops(1n)).toBe('0.0000001'));
  it('formats zero', () => expect(formatStroops(0n)).toBe('0.0'));
  it('formats 10 XLM', () => expect(formatStroops(100_000_000n)).toBe('10.0'));
  it('trims trailing zeros', () => expect(formatStroops(10_500_000n)).toBe('1.05'));
  it('preserves all 7 decimals when needed', () =>
    expect(formatStroops(10_000_001n)).toBe('1.0000001'));
});

describe('extractContractErrorCode', () => {
  it('extracts code 5', () =>
    expect(extractContractErrorCode('Error(Contract, #5)')).toBe(5));
  it('extracts code 13', () =>
    expect(extractContractErrorCode('Error(Contract, #13)')).toBe(13));
  it('returns null for unrecognised string', () =>
    expect(extractContractErrorCode('unknown error')).toBeNull());
  it('returns null for empty string', () =>
    expect(extractContractErrorCode('')).toBeNull());
});

describe('TX_TIMEOUT_SECONDS', () => {
  const CLIENT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

  beforeEach(() => {
    installFakeSoroban(createFakeSoroban());
  });
  afterEach(() => {
    installFakeSoroban(null);
  });

  it('is 180 seconds', () => expect(TX_TIMEOUT_SECONDS).toBe(180));

  it.each([
    ['deposit', () => buildDepositTx(1, 10_000_000n, CLIENT)],
    ['release', () => buildReleaseTx(1, 0, CLIENT)],
    ['cancel', () => buildCancelTx(1, CLIENT)],
  ])(
    'bounds the %s transaction validity to 180 s (decoded timeBounds.maxTime)',
    async (_name, build) => {
      const before = Math.floor(Date.now() / 1000);
      const built = await build();
      const after = Math.floor(Date.now() / 1000);
      const tx = TransactionBuilder.fromXDR(built.xdr, built.networkPassphrase) as Transaction;
      const maxTime = Number(tx.timeBounds?.maxTime ?? '0');
      expect(maxTime).toBeGreaterThanOrEqual(before + TX_TIMEOUT_SECONDS);
      expect(maxTime).toBeLessThanOrEqual(after + TX_TIMEOUT_SECONDS);
    }
  );
});

describe('dispute transaction builders', () => {
  const CALLER = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

  beforeEach(() => {
    installFakeSoroban(createFakeSoroban());
  });
  afterEach(() => {
    installFakeSoroban(null);
  });

  it('encodes open_dispute(id: u64, caller: address)', async () => {
    const built = await buildOpenDisputeTx(42, CALLER);
    const tx = TransactionBuilder.fromXDR(built.xdr, built.networkPassphrase) as Transaction;
    const op = tx.operations[0] as unknown as {
      func: { invokeContract: { functionName: { toString(): string }; args: xdr.ScVal[] } };
    };
    const invoke = op.func.invokeContract;

    expect(invoke.functionName.toString()).toBe('open_dispute');
    expect(invoke.args[0].toXDR('base64')).toBe(nativeToScVal(42n, { type: 'u64' }).toXDR('base64'));
    expect(invoke.args[1].toXDR('base64')).toBe(nativeToScVal(CALLER, { type: 'address' }).toXDR('base64'));
  });

  it('encodes resolve_dispute(caller, id: u64, freelancer_bps: u32, bond_to_opener: bool)', async () => {
    const built = await buildResolveDisputeTx(CALLER, 42, 7500, true);
    const tx = TransactionBuilder.fromXDR(built.xdr, built.networkPassphrase) as Transaction;
    const op = tx.operations[0] as unknown as {
      func: { invokeContract: { functionName: { toString(): string }; args: xdr.ScVal[] } };
    };
    const invoke = op.func.invokeContract;

    expect(invoke.functionName.toString()).toBe('resolve_dispute');
    expect(invoke.args[0].toXDR('base64')).toBe(nativeToScVal(CALLER, { type: 'address' }).toXDR('base64'));
    expect(invoke.args[1].toXDR('base64')).toBe(nativeToScVal(42n, { type: 'u64' }).toXDR('base64'));
    expect(invoke.args[2].toXDR('base64')).toBe(xdr.ScVal.scvU32(7500).toXDR('base64'));
    expect(invoke.args[3].toXDR('base64')).toBe(xdr.ScVal.scvBool(true).toXDR('base64'));
  });
});


describe('CONTRACT_ERRORS', () => {
  it('re-exports the shared derived lookup', () => expect(CONTRACT_ERRORS).toBe(sharedNames));
  it('maps 5 → ContractNotFound', () => expect(CONTRACT_ERRORS[5]).toBe('ContractNotFound'));
  it('maps 10 → InvalidStatus', () => expect(CONTRACT_ERRORS[10]).toBe('InvalidStatus'));
  it('maps 12 → MilestoneAlreadyReleased', () =>
    expect(CONTRACT_ERRORS[12]).toBe('MilestoneAlreadyReleased'));
  it('maps 13 → InsufficientFunds', () =>
    expect(CONTRACT_ERRORS[13]).toBe('InsufficientFunds'));
  it('maps 9 → OverFunded', () => expect(CONTRACT_ERRORS[9]).toBe('OverFunded'));
});

describe('getContract', () => {
  const mockSimulateRead = vi.mocked(simulateRead);

  beforeEach(() => {
    mockSimulateRead.mockReset();
  });

  it('delegates to simulateRead with a u64 ScVal id and decodes the result', async () => {
    mockSimulateRead.mockResolvedValue(escrowFixture() as xdr.ScVal);

    const result = await getContract(42);

    expect(mockSimulateRead).toHaveBeenCalledTimes(1);
    const [method, args] = mockSimulateRead.mock.calls[0];
    expect(method).toBe('get_contract');
    expect(args).toHaveLength(1);
    expect(args[0]).toBeInstanceOf(xdr.ScVal);
    expect((args[0] as xdr.ScVal).type).toBe('scvU64');
    expect((args[0] as xdr.ScVal).toXDR('base64')).toBe(
      xdr.ScVal.scvU64(42n).toXDR('base64')
    );

    expect(result.id).toBe(42);
    expect(result.status).toBe('Created');
    expect(result.milestones).toHaveLength(1);
  });

  it('maps contract error code 5 to a readable not-found message', async () => {
    mockSimulateRead.mockRejectedValue(
      new Error('HostError: Error(Contract, #5)')
    );

    await expect(getContract(99)).rejects.toThrow(escrowErrorMessage(5));
  });

  it('formats other contract simulation errors using the shared table', async () => {
    mockSimulateRead.mockRejectedValue(
      new Error('HostError: Error(Contract, #3)')
    );

    await expect(getContract(99)).rejects.toThrow(escrowErrorMessage(3));
  });

  it('preserves unknown simulation messages', async () => {
    mockSimulateRead.mockRejectedValue(new Error('Unexpected RPC response'));
    await expect(getContract(99)).rejects.toThrow('Unexpected RPC response');
  });
});

const escrowFixture = (overrides: Record<string, unknown> = {}) => {
  const fields: Record<string, unknown> = {
    client: 'GCLIENT',
    freelancer: 'GFREELANCER',
    token: 'CTOKEN',
    total_amount: 2n ** 100n,
    funded_amount: 0n,
    released_amount: 0n,
    status: ['Created'],
    milestones: [{ title: 'Build', amount: -(2n ** 100n), released: false }],
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) delete fields[key];
  }
  return nativeToScVal(fields);
};

describe('decodeEscrow', () => {
  it.each(['Created', 'Funded', 'Completed', 'Cancelled', 'Disputed', 'Resolved'] as const)(
    'decodes the %s contract status strictly', (status) => {
      const decoded = decodeEscrow(escrowFixture({ status: [status] }), 9);
      expect(decoded.status).toBe(status);
      expect(decoded.id).toBe(9);
    },
  );

  it('preserves large and negative i128 amounts', () => {
    const decoded = decodeEscrow(escrowFixture(), 1);
    expect(decoded.totalAmount).toBe(2n ** 100n);
    expect(decoded.milestones[0].amount).toBe(-(2n ** 100n));
  });

  it.each([
    ['missing status', { status: undefined }, 'status'],
    ['wrong amount type', { total_amount: '100' }, 'total_amount'],
    ['wrong milestone type', { milestones: 'none' }, 'milestones'],
    ['unknown status variant', { status: ['Unexpected'] }, 'status'],
  ])('rejects %s with a field-specific error', (_name, overrides, field) => {
    expect(() => decodeEscrow(escrowFixture(overrides), 1)).toThrow(EscrowDecodeError);
    expect(() => decodeEscrow(escrowFixture(overrides), 1)).toThrow(field);
  });

  it('rejects a missing required milestone field', () => {
    expect(() => decodeEscrow(escrowFixture({ milestones: [{ title: 'Build', released: false }] }), 1))
      .toThrow(/milestones\[0\]\.amount/);
  });
});

describe('escrowIdScVal', () => {
  it('encodes a non-negative integer id as scvU64', () => {
    const scv = escrowIdScVal(42);
    expect(scv.type).toBe('scvU64');
    expect(scv.value).toBe(42n);
    expect(scv.toXDR('base64')).toBe(xdr.ScVal.scvU64(42n).toXDR('base64'));
  });

  it('accepts a bigint id', () => {
    expect(escrowIdScVal(7n).toXDR('base64')).toBe(xdr.ScVal.scvU64(7n).toXDR('base64'));
  });

  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, '7' as unknown as number])(
    'rejects invalid id %s',
    (id) => {
      expect(() => escrowIdScVal(id)).toThrow();
    },
  );

  it.each([-1n])('rejects negative bigint id %s', (id) => {
    expect(() => escrowIdScVal(id)).toThrow(RangeError);
  });
});

describe('transaction builder argument encoding', () => {
  const CLIENT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

  beforeEach(() => {
    installFakeSoroban(createFakeSoroban());
  });
  afterEach(() => {
    installFakeSoroban(null);
  });

  /** Decode the first operation's invokeContract call from a built transaction. */
  function invokeArgs(built: { xdr: string; networkPassphrase: string }) {
    const tx = TransactionBuilder.fromXDR(built.xdr, built.networkPassphrase) as Transaction;
    const op = tx.operations[0] as unknown as {
      func: { invokeContract: { functionName: { toString(): string }; args: xdr.ScVal[] } };
    };
    const invoke = op.func.invokeContract;
    return { name: invoke.functionName.toString(), args: invoke.args };
  }

  it('deposit_funds encodes id as u64 and amount as i128', async () => {
    const { name, args } = invokeArgs(await buildDepositTx(7, 5_000_000n, CLIENT));
    expect(name).toBe('deposit_funds');
    expect(args).toHaveLength(2);
    expect(args[0].type).toBe('scvU64');
    expect(args[0].value).toBe(7n);
    expect(args[1].type).toBe('scvI128');
  });

  it('release_milestone encodes id as u64 and milestone index as u32', async () => {
    const { name, args } = invokeArgs(await buildReleaseTx(7, 2, CLIENT));
    expect(name).toBe('release_milestone');
    expect(args).toHaveLength(2);
    expect(args[0].type).toBe('scvU64');
    expect(args[0].value).toBe(7n);
    expect(args[1].type).toBe('scvU32');
    expect(args[1].value).toBe(2);
  });

  it('cancel_contract encodes id as u64', async () => {
    const { name, args } = invokeArgs(await buildCancelTx(7, CLIENT));
    expect(name).toBe('cancel_contract');
    expect(args).toHaveLength(1);
    expect(args[0].type).toBe('scvU64');
    expect(args[0].value).toBe(7n);
  });

  it('getContract passes a u64 id to simulateRead', async () => {
    vi.mocked(simulateRead).mockResolvedValue(escrowFixture() as xdr.ScVal);
    await getContract(9);
    const [, args] = vi.mocked(simulateRead).mock.calls[0];
    expect((args[0] as xdr.ScVal).type).toBe('scvU64');
    expect((args[0] as xdr.ScVal).value).toBe(9n);
  });
});

describe('fake Soroban ABI checks', () => {
  it('rejects a u32-encoded escrow id argument', async () => {
    const fake = createFakeSoroban();
    installFakeSoroban(fake);
    try {
      const tx = {
        operations: [
          {
            func: {
              invokeContract: {
                functionName: 'release_milestone',
                args: [xdr.ScVal.scvU32(1), xdr.ScVal.scvU32(0)],
              },
            },
          },
        ],
      };
      await expect(fake.server.simulateTransaction(tx)).rejects.toThrow(/scvU64/);
    } finally {
      installFakeSoroban(null);
    }
  });

  it('accepts correctly typed escrow arguments', async () => {
    const fake = createFakeSoroban({ readRetval: escrowFixture() as xdr.ScVal });
    installFakeSoroban(fake);
    try {
      const contract = getEscrowContract();
      const account = await fake.server.getAccount(CLIENT_ADDR);
      const op = contract.call(
        'release_milestone',
        escrowIdScVal(3),
        nativeToScVal(1, { type: 'u32' }),
      );
      const tx = new TransactionBuilder(account, {
        fee: BASE_FEE,
        networkPassphrase: NETWORK_PASSPHRASE,
      }).addOperation(op).setTimeout(180).build();
      const sim = (await fake.server.simulateTransaction(tx)) as { result?: { retval?: xdr.ScVal } };
      expect(sim.result?.retval).toBeInstanceOf(xdr.ScVal);
    } finally {
      installFakeSoroban(null);
    }
  });
});

const CLIENT_ADDR = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
