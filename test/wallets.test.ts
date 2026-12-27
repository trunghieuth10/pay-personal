import { describe, expect, it } from 'vitest';
import {
  computeWalletSummary,
  computeWalletsOverviewTotals,
  findWalletProvider,
  matchWalletForTransaction,
} from '../src/shared/wallets';
import type { WalletRecord } from '../src/shared/types';
import { createManualTransaction, ensureSchema } from '../src/worker/db';
import {
  createWallet,
  deleteWallet,
  linkTransactionsToWallet,
  listWalletsOverview,
  updateWallet,
} from '../src/worker/wallets-db';
import { createMemoryD1 } from './helpers/d1-sqlite';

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

  it('auto-matches incoming and manual transactions to active wallets consistently', () => {
    const momo2: WalletRecord = {
      ...momoWallet,
      id: 4,
      name: 'MoMo cửa hàng',
      account_ref: '0988777666',
      is_default: true,
    };
    const archivedMomo: WalletRecord = {
      ...momoWallet,
      id: 5,
      name: 'MoMo cũ',
      account_ref: '0911222333',
      is_archived: true,
    };

    // 1. Exact provider + account_ref match (even with spaces/punctuation)
    expect(
      matchWalletForTransaction(
        { bank_code: 'MOMO', account_number: '0901 234 567' },
        [cashWallet, momoWallet, momo2, archivedMomo],
      )?.id,
    ).toBe(momoWallet.id);

    // 2. Single active wallet for provider matches even without account_number
    expect(
      matchWalletForTransaction(
        { bank_code: 'CASH', account_number: null },
        [cashWallet, momoWallet, momo2],
      )?.id,
    ).toBe(cashWallet.id);

    // 3. Multiple active wallets for same provider -> falls back to provider default wallet
    expect(
      matchWalletForTransaction(
        { bank_code: 'MOMO', account_number: null },
        [cashWallet, momoWallet, momo2],
      )?.id,
    ).toBe(momo2.id);

    // 4. Archived wallet is never auto-matched
    expect(
      matchWalletForTransaction(
        { bank_code: 'MOMO', account_number: '0911222333' },
        [archivedMomo],
      ),
    ).toBeNull();

    // 5. Unrelated bank code does not falsely match a wallet
    expect(
      matchWalletForTransaction(
        { bank_code: 'VCB', account_number: '123456789' },
        [cashWallet, momoWallet, momo2],
      ),
    ).toBeNull();
  });

  it('auto-seeds default Ví tiền mặt once, auto-links manual CASH tx, and supports link/unlink', async () => {
    const db = createMemoryD1();
    await ensureSchema(db);

    const overview = await listWalletsOverview(db);
    expect(overview.wallets).toHaveLength(1);
    const defaultCash = overview.wallets[0].wallet;
    expect(defaultCash.name).toBe('Ví tiền mặt');
    expect(defaultCash.wallet_type).toBe('cash');
    expect(defaultCash.provider_code).toBe('CASH');
    expect(defaultCash.is_default).toBe(true);

    // Manual CASH transaction auto-links to default cash wallet
    const manualTx = await createManualTransaction(db, {
      transaction_type: 'debit',
      amount: 120_000,
      bank_code: 'CASH',
      bank_name: 'Tiền mặt / Ghi tay',
      description: 'Ăn trưa ghi tay',
    });
    expect(manualTx.wallet_id).toBe(defaultCash.id);

    // Create a MoMo wallet and link/unlink the transaction
    const momo = await createWallet(db, {
      name: 'Ví MoMo',
      wallet_type: 'ewallet',
      provider_code: 'MOMO',
      initial_balance: 500_000,
    });
    const linked = await linkTransactionsToWallet(db, momo.wallet.id, [manualTx.id], 'link');
    expect(linked.updated).toBe(1);
    expect(linked.wallet.current_balance).toBe(380_000);

    const unlinked = await linkTransactionsToWallet(db, momo.wallet.id, [manualTx.id], 'unlink');
    expect(unlinked.wallet.current_balance).toBe(500_000);

    // Deleting the seeded cash wallet should not resurrect it
    await deleteWallet(db, defaultCash.id);
    const afterDelete = await listWalletsOverview(db);
    expect(afterDelete.wallets.some((w) => w.wallet.id === defaultCash.id)).toBe(false);
  });

  it('rejects duplicate active wallets by provider+name or provider+account_ref', async () => {
    const db = createMemoryD1();
    await ensureSchema(db);

    const cash = await createWallet(db, {
      name: 'Tiền mặt',
      wallet_type: 'cash',
      provider_code: 'CASH',
    });

    // Duplicate provider + name (case & extra spaces)
    await expect(
      createWallet(db, {
        name: '  tiền   MẶT ',
        wallet_type: 'cash',
        provider_code: 'CASH',
      }),
    ).rejects.toThrow(/Đã tồn tại ví/);

    const momo1 = await createWallet(db, {
      name: 'MoMo Hiếu',
      wallet_type: 'ewallet',
      provider_code: 'MOMO',
      account_ref: '0901 234 567',
    });

    // Duplicate provider + account_ref (even with different name & formatting)
    await expect(
      createWallet(db, {
        name: 'MoMo phụ',
        wallet_type: 'ewallet',
        provider_code: 'MOMO',
        account_ref: '0901234567',
      }),
    ).rejects.toThrow(/cùng số ví\/SĐT/);

    // Updating self without conflict should succeed
    const updatedSelf = await updateWallet(db, momo1.wallet.id, { initial_balance: 250_000 });
    expect(updatedSelf.wallet.initial_balance).toBe(250_000);

    // Renaming another wallet to collide should fail
    await expect(
      updateWallet(db, cash.wallet.id, { provider_code: 'MOMO', name: 'MoMo Hiếu' }),
    ).rejects.toThrow(/Đã tồn tại ví/);

    // Archiving frees the name for a new active wallet
    await updateWallet(db, cash.wallet.id, { is_archived: true });
    const recreated = await createWallet(db, {
      name: 'Tiền mặt',
      wallet_type: 'cash',
      provider_code: 'CASH',
    });
    expect(recreated.wallet.id).not.toBe(cash.wallet.id);
  });
});
