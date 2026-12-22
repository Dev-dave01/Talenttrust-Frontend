# OnChainEscrowActions

On-chain escrow controls for a single Soroban escrow contract. The component reads contract state, computes which actions the connected wallet may take, builds the matching transaction, and runs the shared simulate → sign → submit → poll pipeline.

## File locations

- Component: `src/components/onchain/OnChainEscrowActions.tsx`
- On-chain read/build helpers: `src/lib/stellar/escrow.ts`
- Action submit wrapper (UI status mapping): `src/lib/stellar/submit.ts`
- Generic transaction pipeline: `src/lib/stellar/transaction.ts`
- Contract/create-form pipeline variant: `src/lib/stellar/createContract/submit.ts`
- Create-on-chain form: `src/components/escrow/OnchainCreateForm.tsx`
- Error mapping: `src/lib/stellar/errors.ts`
- Fake RPC/wallet for tests: `src/test/fakeSoroban.ts`
- Tests: `src/components/onchain/__tests__/OnChainEscrowActions.test.tsx`, `src/components/onchain/__tests__/OnChainEscrowActions.flow.test.tsx`, `src/components/onchain/__tests__/guards.test.ts`

## `OnChainEscrowActions` props

```ts
export type OnChainEscrowActionsProps = { id: number };
```

| Prop | Type | Required | Description |
|------|------|----------|-------------|
| `id` | `number` | Yes | Escrow contract id passed to `getContract(id)` and to the `deposit_funds` / `release_milestone` / `cancel_contract` builders. |

The page route `src/app/contracts/onchain/[id]/page.tsx` parses and validates the `id` segment, then renders `<OnChainEscrowActions id={parsed} />`.

## Data model (from `src/lib/stellar/escrow.ts`)

`getContract(id)` simulates the contract `get_contract` read, decodes the returned ScVal with `decodeEscrow`, and returns an `OnChainEscrow`:

```ts
type ContractStatus = 'Created' | 'Funded' | 'Completed' | 'Cancelled' | 'Disputed' | 'Resolved';

type OnChainMilestone = { title: string; amount: bigint; released: boolean };

type OnChainEscrow = {
  id: number;
  client: string;
  freelancer: string;
  token: string;
  totalAmount: bigint;    // stroops
  fundedAmount: bigint;   // stroops
  releasedAmount: bigint; // stroops
  status: ContractStatus;
  milestones: OnChainMilestone[];
};
```

Amounts are `bigint` stroops (1 XLM = 10,000,000 stroops). `formatStroops` renders them for display; it never converts stroops through `Number`.

## Guards (`computeGuards`)

`computeGuards` is a pure, exported function used by the component and unit-tested directly:

```ts
export function computeGuards(
  escrow: OnChainEscrow | null,
  callerAddress: string | null
): ActionGuards;
```

It returns:

```ts
type ActionGuards = {
  canFund: boolean;
  canReleaseMilestone: (index: number) => boolean;
  canCancel: boolean;
};
```

### Guard rules (every rule that exists in code)

1. **No escrow or no caller address** → no actions: `canFund: false`, `canReleaseMilestone: () => false`, `canCancel: false`.
2. **Client check**: `isClient` is true only when `escrow.client.toLowerCase() === callerAddress.toLowerCase()`. Every action requires `isClient`.
3. **Terminal states**: `Completed`, `Cancelled`, `Disputed`, and `Resolved` are terminal (`isTerminal = true`). No action is available in a terminal state.
4. **Fund** (`canFund`): `isClient && (status is Created or Funded) && remaining > 0n && !isTerminal`, where `remaining = totalAmount - fundedAmount`.
5. **Release milestone** (`canReleaseMilestone(i)`): requires `isClient && status is Funded && !isTerminal`; the milestone must exist; `milestone.released` must be `false`; and available balance must cover it (`fundedAmount - releasedAmount >= milestone.amount`).
6. **Cancel** (`canCancel`): `isClient && (status is Created or Funded) && !isTerminal`.

Practical consequences from the guard tests:
- A `Created` escrow can be funded/cancelled by the client, but milestones cannot be released until status is `Funded`.
- A fully funded escrow (`fundedAmount === totalAmount`) cannot be funded again.
- A funded escrow with insufficient available balance, or an already-released milestone, cannot release that milestone.
- The freelancer, an anonymous visitor, or an out-of-bounds milestone index gets no actions.

## UI states and status stages

### Contract load states

- Initial load: `role="status"` with "Loading contract…".
- Load failure: `role="alert"` showing `parseContractError(err)` (including `EscrowDecodeError` field details).
- Loaded: contract metadata (status/total/funded/released), read-only note for non-clients, and action sections gated by guards.

### Transaction status stages (`TxStatus`)

The component tracks `TxStatus` from `src/lib/stellar/submit.ts`:

| Status | Meaning | UI |
|--------|---------|----|
| `idle` | No transaction in progress | Progress area hidden |
| `simulating` | Building/simulating the transaction | `role="status"` "Simulating transaction…" |
| `awaiting_signature` | Wallet signature requested (Freighter) | `role="status"` "Waiting for signature…" |
| `submitting` | Submitted to RPC, waiting for confirmation | `role="status"` "Submitting…" |
| `confirmed` | Confirmed on chain | `role="status"` "Confirmed!" and optional "View on Explorer" link (`explorerTxUrl(hash)`) |
| `error` | Failed or rejected | `role="alert"` with the mapped error message |

`STATUS_LABELS` in the component renders the in-progress labels; `TxProgress` renders the confirmed/error/idle states.

### Action flow

`runTx(buildFn)` is the shared action runner:

1. Requires a connected wallet address.
2. Aborts any previous in-flight submission (`AbortController`), resets tx state.
3. Builds XDR with the action builder (`buildDepositTx`, `buildReleaseTx`, or `buildCancelTx`).
4. Calls `simulateSignSubmit(xdr, address, onStatus, { signal })`.
5. On status callback, ignores updates after abort; stores `txHash` when confirmed.
6. On success, reloads contract state with `getContract(id)`.
7. On error, ignores `TransactionCancelledError`/aborts; otherwise sets `error` status with `parseContractError(err)`.

Buttons are disabled while busy (`simulating`, `awaiting_signature`, or `submitting`). The component also aborts an in-flight submission on unmount.

### Action-specific behavior

- **Fund**: validates a positive XLM amount, converts to stroops with `BigInt(Math.round(xlmVal * 10_000_000))`, rejects amounts above remaining, then builds `deposit_funds`.
- **Release milestone**: builds `release_milestone` for the selected milestone index.
- **Cancel**: opens an `alertdialog` showing the refund amount (`fundedAmount - releasedAmount`). Confirm builds `cancel_contract`; Go back / Escape dismisses without submitting.

## Transaction pipeline (what runs under the hood)

### `simulateSignSubmit` (`src/lib/stellar/submit.ts`)

The on-chain actions component uses the XDR-string overload:

```ts
simulateSignSubmit(txXdr, signerAddress, onStatus, options?) -> Promise<string> // tx hash
```

It forwards pipeline stages to the UI, mapping `signing` to `awaiting_signature`, then delegates to `submitTransaction(...)` with the RPC server, Freighter signer, configured network passphrase, and error label.

### `submitTransaction` (`src/lib/stellar/transaction.ts`)

The generic pipeline stages are `TransactionStage = 'simulating' | 'signing' | 'submitting' | 'confirmed'`.

1. **simulating**: if given XDR, parse + `simulateTransaction` + `assembleTransaction`; if given a built `Transaction`, call `prepareTransaction`.
2. **signing**: request wallet signature (`signTransaction` / Freighter).
3. **submitting**: `sendTransaction` with retry on `TRY_AGAIN_LATER` (default 3 attempts, exponential backoff), accepts `PENDING`/`DUPLICATE`, fails on `ERROR`.
4. **polling**: `getTransaction` until `SUCCESS` (returns hash + decoded return value), `FAILED` (throws), or timeout.
5. **confirmed**: emits `confirmed` with the hash.

Cancellation is cooperative via `AbortSignal`; aborted work throws `TransactionCancelledError` (`isTransactionCancelled` detects it). Poll/send defaults include 30s timeout, 2s poll interval, and limited poll-error retries.

### `OnchainCreateForm` (create-contract flow)

`src/components/escrow/OnchainCreateForm.tsx` builds and submits a new on-chain escrow (it is rendered from the escrow dashboard "New on-chain escrow" form).

- **Wallet/network guards**: on mount it reads the Freighter address and network passphrase. It blocks submission when the wallet is not connected, the network cannot be read, or the passphrase does not match `TESTNET_PASSPHRASE` (configured network passphrase).
- **Input validation**: parses milestone amounts as XLM strings into stroops (`stroopsFromXlm`), requires 1–20 milestones, and shows conversion/validation errors.
- **Confirmation**: shows a `window.confirm` summary (client, freelancer, token SAC, milestone lines) before signing.
- **Pipeline**: builds the unsigned tx with `buildCreateContractTx(...)`, then calls `simulateSignSubmit(tx, { signal })` from `src/lib/stellar/createContract/submit.ts`.
- **Stages (`OnchainPhase`)**: `idle`, `simulating`, `signing`, `submitting`, `confirmed`, `error`. The UI shows "Simulating… / Waiting for signature… / Submitting…" while in flight, disables submit while busy or wallet-blocked, shows an error alert on failure, and shows the created escrow id plus an explorer transaction link on confirmation.
- **Cancellation safety**: uses an `AbortController`; aborts on unmount and ignores `TransactionCancelledError`/aborted submissions.

## Error mapping

`parseContractError` (`src/lib/stellar/errors.ts`) normalizes errors for display:

- Known Soroban contract codes (`Error(Contract, #N)`) map to the user-facing messages in `CONTRACT_ERROR_TABLE` (e.g. `#10` invalid status, `#12` milestone already released, `#13` insufficient funds).
- Known legacy/error-name matches map to the same table messages.
- Wallet rejection/cancel text → "Signature rejected: you cancelled the request in your wallet."
- Network/passphrase mismatch → testnet switch guidance.
- Missing wallet/extension → connect Freighter guidance.
- Balance/fee/XLM errors → fund account guidance.
- Timeout/timed out → RPC timeout guidance with explorer suggestion.
- Otherwise returns the original error message.

The component shows mapped errors in an `alert` and ignores cancellation/abort errors.

## Adding a new on-chain action (worked `fakeSoroban` test example)

When adding an action, keep the same pattern:
1. Add/extend a builder in `src/lib/stellar/escrow.ts` (or the relevant builder module).
2. Add guard logic in `computeGuards` and cover it in `guards.test.ts`.
3. Wire the button/UI in `OnChainEscrowActions.tsx` through `runTx`.
4. Add a component test (mock builders/submit) and/or an integration-flow test (real pipeline + fake RPC/wallet).

`src/test/fakeSoroban.ts` provides a configurable fake Soroban RPC server and fake Freighter wallet. It records calls (`getAccount`, `simulateTransaction`, `signTransaction`, `sendTransaction`, `getTransaction`) so tests can assert ordering without hitting a network.

```ts
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { vi } from 'vitest';
import OnChainEscrowActions from '../OnChainEscrowActions';
import { useWallet } from '@/components/wallet/WalletProvider';
import {
  createFakeSoroban,
  installFakeSoroban,
  buildEscrowScVal,
  FAKE_TX_HASH,
} from '@/test/fakeSoroban';
import type { OnChainEscrow } from '@/lib/stellar/escrow';

// jsdom uses a different Uint8Array realm than Node; the Stellar SDK XDR
// checks reject it. Restore Node's constructor before building transactions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).Uint8Array = Object.getPrototypeOf(Buffer);

vi.mock('@/components/wallet/WalletProvider');

// Mock only the boundaries. The real builders and submit pipeline run.
vi.mock('@/lib/stellar/rpc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/stellar/rpc')>();
  const fake = await import('@/test/fakeSoroban');
  return {
    ...fake.rpcModuleWithFake(actual),
    simulateRead: async () => {
      const installed = fake.getFakeSoroban();
      const rv = installed.script.readRetval;
      if (rv === undefined) throw new Error('readRetval not scripted');
      const { xdr } = await import('@stellar/stellar-sdk');
      return rv instanceof xdr.ScVal ? rv : fake.buildEscrowScVal(rv);
    },
  };
});
vi.mock('@/lib/stellar/freighter', async () => {
  const fake = await import('@/test/fakeSoroban');
  return fake.freighterModuleWithFake();
});

const CLIENT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const FUNDED: OnChainEscrow = {
  id: 1,
  client: CLIENT,
  freelancer: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAC6PV',
  token: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
  totalAmount: 100_000_000n,
  fundedAmount: 100_000_000n,
  releasedAmount: 0n,
  status: 'Funded',
  milestones: [{ title: 'Design', amount: 50_000_000n, released: false }],
};

it('releases a milestone through the real pipeline', async () => {
  // 1) Arrange: connected client + fake chain state.
  (useWallet as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    address: CLIENT,
    isConnecting: false,
    error: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
  });

  const fake = createFakeSoroban({
    readRetval: buildEscrowScVal(FUNDED),
    walletAddress: CLIENT,
    pollSequence: ['SUCCESS'], // getTransaction returns SUCCESS immediately
  });
  installFakeSoroban(fake);

  // 2) Act: render and click the action.
  render(<OnChainEscrowActions id={1} />);
  const release = await screen.findByRole('button', { name: /release milestone 1/i });
  await act(async () => {
    fireEvent.click(release);
  });

  // 3) Assert: UI confirmed and pipeline order hit RPC + wallet boundaries.
  const link = await screen.findByRole('link', { name: /view on explorer/i });
  expect(link).toHaveAttribute(
    'href',
    `https://stellar.expert/explorer/testnet/tx/${FAKE_TX_HASH}`
  );
  expect(fake.calls).toEqual(
    expect.arrayContaining(['simulateTransaction', 'signTransaction', 'sendTransaction', 'getTransaction'])
  );
  expect(fake.calls.indexOf('simulateTransaction')).toBeLessThan(fake.calls.indexOf('signTransaction'));
});
```

Notes for fake-driven tests:
- `readRetval` is the ScVal/map the fake returns for `get_contract` reads (use `buildEscrowScVal`).
- `actionSimulateError` makes non-read simulations fail (e.g. `'Error(Contract, #10)'`), which should prevent signing/submission.
- `signRejection` makes the fake wallet throw (e.g. user cancelled).
- `pollSequence` controls confirmation polling (`NOT_FOUND`/`SUCCESS`/`FAILED`); the last value repeats.
- `onSimulate`/`onSign` hooks can pause the pipeline so a test can assert in-progress labels.
- Call `installFakeSoroban(null)` in cleanup.
