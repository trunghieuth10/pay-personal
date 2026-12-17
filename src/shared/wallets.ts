import type {
  WalletRecord,
  WalletSummary,
  WalletType,
} from './types';

export const WALLET_TYPE_LABELS: Record<WalletType, string> = {
  cash: 'Tiền mặt',
  ewallet: 'Ví điện tử',
  fund: 'Quỹ riêng',
};

export interface WalletProviderPreset {
  code: string;
  name: string;
  defaultType: WalletType;
  color: string;
}

export const WALLET_PROVIDER_PRESETS: readonly WalletProviderPreset[] = [
  { code: 'CASH', name: 'Tiền mặt', defaultType: 'cash', color: '#10b981' },
  { code: 'MOMO', name: 'Ví MoMo', defaultType: 'ewallet', color: '#a50064' },
  { code: 'ZALOPAY', name: 'ZaloPay', defaultType: 'ewallet', color: '#0068ff' },
  { code: 'SHOPEEPAY', name: 'ShopeePay', defaultType: 'ewallet', color: '#ee4d2d' },
  { code: 'VNPAY', name: 'Ví VNPAY', defaultType: 'ewallet', color: '#005baa' },
  { code: 'VIETTELMONEY', name: 'Viettel Money', defaultType: 'ewallet', color: '#e60012' },
  { code: 'GRABPAY', name: 'GrabPay / Moca', defaultType: 'ewallet', color: '#00b14f' },
  { code: 'APPLEPAY', name: 'Apple Pay', defaultType: 'ewallet', color: '#334155' },
  { code: 'FUND', name: 'Quỹ gia đình / Nhóm', defaultType: 'fund', color: '#8b5cf6' },
  { code: 'OTHER', name: 'Ví khác', defaultType: 'ewallet', color: '#64748b' },
];

export function findWalletProvider(code: string): WalletProviderPreset | undefined {
  const norm = String(code || '').trim().toUpperCase();
  return WALLET_PROVIDER_PRESETS.find((p) => p.code === norm);
}

export interface WalletTxAggregate {
  total_in: number;
  total_out: number;
  tx_count: number;
  last_tx_at: string | null;
}

export function computeWalletSummary(
  wallet: WalletRecord,
  agg?: WalletTxAggregate,
): WalletSummary {
  const totalIn = Math.max(0, Math.round(Number(agg?.total_in || 0)));
  const totalOut = Math.max(0, Math.round(Number(agg?.total_out || 0)));
  const txCount = Math.max(0, Math.trunc(Number(agg?.tx_count || 0)));
  const currentBalance = Math.round(wallet.initial_balance + totalIn - totalOut);
  return {
    wallet,
    total_in: totalIn,
    total_out: totalOut,
    current_balance: currentBalance,
    tx_count: txCount,
    last_tx_at: agg?.last_tx_at || null,
  };
}

export function computeWalletsOverviewTotals(items: WalletSummary[]): {
  total_balance: number;
  cash_balance: number;
  ewallet_balance: number;
  fund_balance: number;
  active_count: number;
  archived_count: number;
} {
  let totalBalance = 0;
  let cashBalance = 0;
  let ewalletBalance = 0;
  let fundBalance = 0;
  let activeCount = 0;
  let archivedCount = 0;

  for (const item of items) {
    if (item.wallet.is_archived) {
      archivedCount += 1;
      continue;
    }
    activeCount += 1;
    totalBalance += item.current_balance;
    if (item.wallet.wallet_type === 'cash') {
      cashBalance += item.current_balance;
    } else if (item.wallet.wallet_type === 'ewallet') {
      ewalletBalance += item.current_balance;
    } else {
      fundBalance += item.current_balance;
    }
  }

  return {
    total_balance: totalBalance,
    cash_balance: cashBalance,
    ewallet_balance: ewalletBalance,
    fund_balance: fundBalance,
    active_count: activeCount,
    archived_count: archivedCount,
  };
}

export interface WalletMatchCandidateTx {
  bank_code?: string | null;
  bank_name?: string | null;
  account_number?: string | null;
  description?: string | null;
}

function normRefDigits(raw: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

/**
 * Automatically matches an incoming or manual transaction to an active wallet:
 * 1) Exact provider_code + account_ref match (e.g. MOMO + phone number)
 * 2) Exact provider_code match when there is only 1 active wallet for that provider
 * 3) Exact provider_code match with is_default = true
 */
export function matchWalletForTransaction(
  tx: WalletMatchCandidateTx,
  wallets: readonly WalletRecord[],
): WalletRecord | null {
  const active = wallets.filter((w) => !w.is_archived);
  if (active.length === 0) return null;

  const txCode = String(tx.bank_code || '').trim().toUpperCase();
  const txBankUpper = String(tx.bank_name || '').trim().toUpperCase();
  const txAccNorm = normRefDigits(tx.account_number || '');
  const txDescNorm = normRefDigits(tx.description || '');

  const sameProvider = active.filter((w) => {
    const pCode = String(w.provider_code || '').trim().toUpperCase();
    if (!pCode) return false;
    if (txCode && pCode === txCode) return true;
    if (pCode !== 'OTHER' && pCode !== 'CASH' && txBankUpper.includes(pCode)) return true;
    return false;
  });

  if (sameProvider.length === 0) return null;

  // Priority 1: account_ref match (phone / wallet ID)
  if (txAccNorm.length >= 4 || txDescNorm.length >= 4) {
    const byRef = sameProvider.find((w) => {
      const ref = normRefDigits(w.account_ref);
      if (ref.length < 4) return false;
      const tail = ref.slice(-4);
      return (
        (txAccNorm && (txAccNorm.includes(ref) || ref.includes(txAccNorm) || txAccNorm.endsWith(tail))) ||
        (txDescNorm && txDescNorm.includes(ref))
      );
    });
    if (byRef) return byRef;
  }

  // Priority 2: single active wallet for this provider
  if (sameProvider.length === 1) return sameProvider[0];

  // Priority 3: default wallet for this provider
  const def = sameProvider.find((w) => w.is_default);
  return def || null;
}
