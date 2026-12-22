import type { EscrowContract } from './api';
import { buildStatement } from './statement';
import { toCsv, type Cell } from './csv';

export type PartyRole = 'client' | 'freelancer' | 'both';

export interface PartyStatementRow {
  id: number;
  title: string;
  status: EscrowContract['status'];
  role: 'client' | 'freelancer' | 'both';
  token: string;
  totalAmount: number;
  fundedAmount: number;
  releasedToFreelancer: number;
  refundedToClient: number;
  heldInEscrow: number;
  netForParty: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface PartyStatementTotals {
  escrowCount: number;
  totalBudget: number;
  funded: number;
  releasedToFreelancer: number;
  refundedToClient: number;
  heldInEscrow: number;
  netForParty: number;
}

export interface PartyStatement {
  address: string;
  roleFilter: PartyRole;
  rows: PartyStatementRow[];
  totals: PartyStatementTotals;
}

function normalizeAddress(value: string): string {
  return value.trim().toUpperCase();
}

export function roleForParty(contract: EscrowContract, address: string): 'client' | 'freelancer' | 'both' | null {
  const party = normalizeAddress(address);
  const isClient = normalizeAddress(contract.client) === party;
  const isFreelancer = normalizeAddress(contract.freelancer) === party;
  if (isClient && isFreelancer) return 'both';
  if (isClient) return 'client';
  if (isFreelancer) return 'freelancer';
  return null;
}

export function buildPartyStatement(
  contracts: EscrowContract[],
  address: string,
  roleFilter: PartyRole = 'both',
): PartyStatement {
  const rows: PartyStatementRow[] = [];

  for (const contract of contracts) {
    const role = roleForParty(contract, address);
    if (!role) continue;
    if (roleFilter !== 'both' && role !== 'both' && role !== roleFilter) continue;
    if (roleFilter !== 'both' && role === 'both') {
      // include when filtering either side because the wallet is both parties
    }

    const statement = buildStatement(contract);
    const releasedToFreelancer = statement.totals.toFreelancer;
    const refundedToClient = statement.totals.toClient;
    const heldInEscrow = statement.totals.held;

    let netForParty = 0;
    if (role === 'freelancer') {
      netForParty = releasedToFreelancer;
    } else if (role === 'client') {
      netForParty = refundedToClient - contract.fundedAmount;
    } else {
      // same wallet on both sides: net cash effect is refunded + released - funded (should be 0 when reconciled)
      netForParty = releasedToFreelancer + refundedToClient - contract.fundedAmount;
    }

    rows.push({
      id: contract.id,
      title: contract.title,
      status: contract.status,
      role,
      token: contract.token,
      totalAmount: contract.totalAmount,
      fundedAmount: contract.fundedAmount,
      releasedToFreelancer,
      refundedToClient,
      heldInEscrow,
      netForParty,
      createdAt: contract.createdAt,
      updatedAt: contract.updatedAt,
    });
  }

  rows.sort((a, b) => {
    const ad = a.updatedAt || a.createdAt || '';
    const bd = b.updatedAt || b.createdAt || '';
    if (ad !== bd) return bd.localeCompare(ad);
    return b.id - a.id;
  });

  const totals = rows.reduce<PartyStatementTotals>(
    (acc, row) => {
      acc.escrowCount += 1;
      acc.totalBudget += row.totalAmount;
      acc.funded += row.fundedAmount;
      acc.releasedToFreelancer += row.releasedToFreelancer;
      acc.refundedToClient += row.refundedToClient;
      acc.heldInEscrow += row.heldInEscrow;
      acc.netForParty += row.netForParty;
      return acc;
    },
    {
      escrowCount: 0,
      totalBudget: 0,
      funded: 0,
      releasedToFreelancer: 0,
      refundedToClient: 0,
      heldInEscrow: 0,
      netForParty: 0,
    },
  );

  return { address, roleFilter, rows, totals };
}

export const PARTY_STATEMENT_HEADERS = [
  'escrowId',
  'title',
  'status',
  'role',
  'token',
  'totalAmount',
  'fundedAmount',
  'releasedToFreelancer',
  'refundedToClient',
  'heldInEscrow',
  'netForParty',
  'createdAt',
  'updatedAt',
];

export function partyStatementToCsv(statement: PartyStatement): string {
  const rows: Cell[][] = statement.rows.map((row) => [
    row.id,
    row.title,
    row.status,
    row.role,
    row.token,
    row.totalAmount,
    row.fundedAmount,
    row.releasedToFreelancer,
    row.refundedToClient,
    row.heldInEscrow,
    row.netForParty,
    row.createdAt ?? '',
    row.updatedAt ?? '',
  ]);
  rows.push([
    'TOTALS',
    '',
    '',
    statement.roleFilter,
    '',
    statement.totals.totalBudget,
    statement.totals.funded,
    statement.totals.releasedToFreelancer,
    statement.totals.refundedToClient,
    statement.totals.heldInEscrow,
    statement.totals.netForParty,
    '',
    '',
  ]);
  return toCsv(PARTY_STATEMENT_HEADERS, rows);
}
