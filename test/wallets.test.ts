import { describe, expect, it } from 'vitest';
import {
  computeWalletSummary,
  computeWalletsOverviewTotals,
  findWalletProvider,
} from '../src/shared/wallets';
import type { WalletRecord } from '../src/shared/types';

const cashWallet: WalletRecord = {
  id: 1,
  name: 'Ví tiền mặt cá nhân',
  wallet_type: 'cash',
  provider_code: 'CASH',
  account_ref: '',
  currency: 'VND',
  initial_balance: 2_000_000,
  color: '#10b981',
  is_default: true,
  is_archived: false,
  note: '',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const momoWallet: WalletRecord = {
  id: 2,
  name: 'MoMo cá nhân',
  wallet_type: 'ewallet',
  provider_code: 'MOMO',
  account_ref: '0901234567',
  currency: 'VND',
  initial_balance: 500_000,
  color: '#a50064',
  is_default: false,
  is_archived: false,
  note: '',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

describe('Multi-Wallet balance & overview calculations', () => {
  it('resolves built-in wallet providers', () => {
    expect(findWalletProvider('momo')?.name).toBe('Ví MoMo');
    expect(findWalletProvider('ZALOPAY')?.defaultType).toBe('ewallet');
    expect(findWalletProvider('CASH')?.defaultType).toBe('cash');
  });

  it('computes real-time wallet balance from initial balance + credits - debits', () => {
    const s1 = computeWalletSummary(cashWallet, {
      total_in: 5_000_000,
      total_out: 1_250_000,
      tx_count: 6,
      last_tx_at: '2026-05-01T10:00:00.000Z',
    });
    expect(s1.current_balance).toBe(5_750_000);
    expect(s1.tx_count).toBe(6);

    const s2 = computeWalletSummary(momoWallet, {
      total_in: 1_000_000,
      total_out: 300_000,
      tx_count: 3,
      last_tx_at: null,
    });
    expect(s2.current_balance).toBe(1_200_000);

    const archived = computeWalletSummary({ ...momoWallet, id: 3, is_archived: true });
    const totals = computeWalletsOverviewTotals([s1, s2, archived]);
    expect(totals.total_balance).toBe(6_950_000);
    expect(totals.cash_balance).toBe(5_750_000);
    expect(totals.ewallet_balance).toBe(1_200_000);
    expect(totals.active_count).toBe(2);
    expect(totals.archived_count).toBe(1);
  });
});
