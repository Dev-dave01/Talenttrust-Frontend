'use client';

import React, { useState, useCallback } from 'react';
import { StarRating } from '@/components/reputation/StarRating';
import {
  buildIssueReputationTx,
  buildRateClientTx,
} from '@/lib/stellar/escrow';
import { escrowErrorMessage } from '@/lib/stellar/errors';
import { simulateSignSubmit, TxStatus } from '@/lib/stellar/submit';
import { isTransactionCancelled } from '@/lib/stellar/transaction';
import { useWallet } from '@/components/wallet/WalletProvider';
import { OnChainEscrow, getContract } from '@/lib/stellar/escrow';
import { parseContractError } from '@/lib/stellar/errors';

type OnChainRatingPanelProps = {
  id: number;
  mode: 'freelancer' | 'client';
};

type PanelState = {
  selectedRating: number | null;
  confirmOpen: boolean;
  txStatus: TxStatus;
  txError: string | null;
  txHash: string | null;
};

export function OnChainRatingPanel({ id, mode }: OnChainRatingPanelProps) {
  const { address } = useWallet();
  const [state, setState] = useState<PanelState>({
    selectedRating: null,
    confirmOpen: false,
    txStatus: 'idle',
    txError: null,
    txHash: null,
  });

  // Load escrow data to check status
  const [escrow, setEscrow] = useState<OnChainEscrow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    getContract(id).then(setEscrow).finally(() => setLoading(false));
  }, [id]);

  const handleRatingSubmit = useCallback(
    async (rating: number) => {
      if (!address || !escrow) return;

      setState((s) => ({ ...s, txStatus: 'simulating' }));

      try {
        // Build the appropriate transaction
        let txFn: () => Promise<{ xdr: string; networkPassphrase: string }>;
        if (mode === 'client') {
          txFn = () => buildRateClientTx(id, rating, address);
        } else {
          txFn = () => buildIssueReputationTx(id, rating, address);
        }

        const { xdr } = await txFn();
        const hash = await simulateSignSubmit(xdr, address, (s, detail) => {
          if (s === 'confirmed' && detail) {
            setState((s) => ({ ...s, txStatus: s, txHash: detail }));
          } else {
            setState((s) => ({ ...s, txStatus: s }));
          }
        }, { signal: undefined });

        if (hash && hash !== 'cancelled') {
          setState((s) => ({
            ...s,
            txStatus: 'submitting',
            txHash: hash,
          }));
          await getContract(id);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setState((s) => ({
          ...s,
          txStatus: 'error',
          txError: parseContractError(message),
        }));
      }
    },
    [address, escrow, id, mode]
  );

  // Open confirmation dialog
  const openConfirm = useCallback(
    (rating: number) => {
      setState((s) => ({
        ...s,
        selectedRating: rating,
        confirmOpen: true,
      }));
    },
    []
  );

  const closeConfirm = useCallback(() => {
    setState((s) => ({ ...s, confirmOpen: false, selectedRating: null }));
  }, []);

  const confirmRating = useCallback(
    async () => {
      if (state.selectedRating === null) return;
      closeConfirm();
      await handleRatingSubmit(state.selectedRating);
    },
    [state.selectedRating, closeConfirm, handleRatingSubmit]
  );

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading contract"
        className="card"
      >
        <p className="small muted">Loading contract…</p>
      </div>
    );
  }

  if (!escrow) return null;

  return (
    <div>
      {state.confirmOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="rating-confirm-title"
          className="onchain-dialog-backdrop"
        >
          <div className="confirm onchain-dialog">
            <div className="confirm-body">
              <h2 id="rating-confirm-title" className="confirm-title">
                {mode === 'freelancer' ? 'Rate freelancer' : 'Rate client'}
              </h2>
              <p className="confirm-description">
                Are you sure you want to submit {state.selectedRating} star{' s'}[
                  state.selectedRating !== 1 ? 's' : ''
                ] rating{' '}
                {mode === 'freelancer' ? 'for the freelancer' : 'for the client'}?
              </p>
              <div className="confirm-actions">
                <button
                  type="button"
                  onClick={confirmRating}
                  autoFocus
                  className="btn btn-primary"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={closeConfirm}
                  className="btn btn-secondary"
                >
                  Go back
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <StarRating
        onSubmit={openConfirm}
        disabled={state.txStatus !== 'idle'}
        error={state.txError || null}
      />
    </div>
  );
}