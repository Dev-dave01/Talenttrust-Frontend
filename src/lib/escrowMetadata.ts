import type { Metadata } from 'next';
import { cache } from 'react';
import type { EscrowContract } from './api';
import { site } from './site';

export const getEscrow = cache(async (id: number): Promise<EscrowContract | null | undefined> => {
  try {
    const response = await fetch(`${site.apiUrl}/api/v1/contracts/${id}`, { cache: 'no-store' });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    const { data } = (await response.json()) as { data?: EscrowContract };
    return data;
  } catch {
    return undefined;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const key = Number(id);
  const label = `Escrow #${id}`;
  if (!Number.isSafeInteger(key) || key <= 0 || String(key) !== id) return { title: label };
  const escrow = await getEscrow(key);
  const name = typeof escrow?.title === 'string' ? escrow.title.trim() : '';
  const title = name ? `${label}: ${name}` : label;
  const description = escrow?.status ? `${title}. Status: ${escrow.status}.` : label;
  return { title, description, openGraph: { title, description } };
}
