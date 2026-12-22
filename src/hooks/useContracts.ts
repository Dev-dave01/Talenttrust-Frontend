'use client';

import { useMemo } from 'react';
import useSWR from 'swr';
import { ApiError, apiWithMeta, EscrowContract, getResponseEtag, Reputation, unwrapContract } from '@/lib/api';
import { contractKey, contractsListKey, type ContractFilters } from '@/lib/swr';

interface ContractListResponse {
  data: EscrowContract[];
}

export function useContracts(filters?: ContractFilters) {
  const { data, error, isValidating, isLoading, mutate } = useSWR<ContractListResponse>(contractsListKey(filters), {
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
  });
  const contracts = useMemo(
    () => (data?.data ? [...data.data].sort((a, b) => b.id - a.id) : null),
    [data],
  );
  return {
    contracts,
    error: (error as ApiError | null) ?? null,
    isLoading,
    isValidating,
    mutate,
  };
}

export function useContract(id: number | string | null, initialContract?: EscrowContract) {
  const { data, error, isValidating, isLoading, mutate } = useSWR<
    EscrowContract | { data: EscrowContract }
  >(id == null ? null : contractKey(id), initialContract ? { fallbackData: initialContract, revalidateOnMount: false } : {});
  >(id == null ? null : contractKey(id), async (key: string) => {
    const response = await apiWithMeta<unknown>(key, { retries: 0 });
    const parsed = unwrapContract(response.data);
    if (!parsed) {
      throw new ApiError({
        kind: 'schema',
        message: 'Invalid contract response.',
        userMessage: 'Invalid contract response.',
      });
    }
    return parsed;
  });
  const contract = data && 'data' in data ? data.data : data ?? null;
  return {
    contract,
    etag: id == null ? null : getResponseEtag(contractKey(id)),
    error: (error as ApiError | null) ?? null,
    isLoading,
    isValidating,
    mutate,
  };
}

export function useReputation(address: string | null) {
  const key = address ? `/api/v1/reputation/${encodeURIComponent(address)}` : null;
  const { data, error, isValidating, isLoading, mutate } = useSWR<Reputation>(key);
  return {
    reputation: data ?? null,
    error: (error as ApiError | null) ?? null,
    isLoading,
    isValidating,
    mutate,
  };
}
