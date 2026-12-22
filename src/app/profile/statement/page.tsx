import type { Metadata } from 'next';
import { PartyStatementPage } from '@/components/PartyStatementPage';

export const metadata: Metadata = { title: 'Wallet statement' };

export default function ProfileStatementRoute() {
  return (
    <div className="container">
      <div className="page-head">
        <h1>Wallet statement</h1>
        <p>Cross-escrow statement for the connected wallet. Totals are derived from fetched escrow records.</p>
      </div>
      <PartyStatementPage />
    </div>
  );
}
