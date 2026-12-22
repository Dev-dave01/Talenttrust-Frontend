import { getEscrow } from '@/lib/escrowMetadata';
import { notFound } from 'next/navigation';
import { EscrowOverview } from '@/components/escrow/EscrowOverview';
import { parseEscrowIdParam } from '@/lib/routeParams';

export { generateMetadata } from '@/lib/escrowMetadata';

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const numericId = parseEscrowIdParam(id);
  if (numericId === null) notFound();

  const contract = await getEscrow(numericId);
  return <EscrowOverview id={numericId} initialContract={contract ?? undefined} />;
}
