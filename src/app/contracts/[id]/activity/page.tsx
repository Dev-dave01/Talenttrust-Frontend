import { getEscrow } from '@/lib/escrowMetadata';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EscrowActivity } from '@/components/escrow/EscrowActivity';
import { parseEscrowIdParam } from '@/lib/routeParams';

export { generateMetadata } from '@/lib/escrowMetadata';

export default async function EscrowActivityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const numericId = parseEscrowIdParam(id);
  if (numericId === null) notFound();

  const contract = await getEscrow(numericId);
  return (
    <div className="container">
      <div className="page-head">
        <h1>Escrow #{numericId} activity</h1>
        {contract?.title && <p>{contract.title}</p>}
        <p>On-chain events emitted by the escrow contract for this escrow, oldest first.</p>
      </div>

      <div className="row" style={{ marginBottom: 16, gap: 8 }}>
        <Link href={`/contracts/${numericId}`} className="btn btn-secondary btn-sm">
          Back to escrow
        </Link>
        <Link href="/contracts" className="btn btn-secondary btn-sm">
          All escrows
        </Link>
      </div>

      <EscrowActivity escrowId={numericId} />
    </div>
  );
}