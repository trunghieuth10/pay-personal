import { describe, expect, it } from 'vitest';
import { ensureSchema, getDashboardSummary, invalidateTransactionCaches } from '../src/worker/db';
import { createMemoryD1 } from './helpers/d1-sqlite';

async function insertTx(
  db: D1Database,
  opts: {
    bankCode: string;
    bankName: string;
    accountNumber: string;
    amount: number;
    type: 'credit' | 'debit';
    date: string;
    balanceAfter: number | null;
  },
) {
  await db
    .prepare(
      `INSERT INTO transactions (
        order_id, reference_code, amount, bank_code, bank_name, account_number,
        sender_name, transaction_type, transaction_date, description, balance_after,
        source, webhook_status, exclude_from_report, raw_data, created_at
      ) VALUES (NULL, NULL, ?, ?, ?, ?, NULL, ?, ?, 'test tx', ?, 'manual', 'no_endpoint', 0, '', ?)`,
    )
    .bind(
      opts.amount,
      opts.bankCode,
      opts.bankName,
      opts.accountNumber,
      opts.type,
      opts.date,
      opts.balanceAfter,
      opts.date,
    )
    .run();
  invalidateTransactionCaches(db);
}

describe('Bank account balance anchor + post-anchor delta', () => {
  it('auto-deducts/credits transactions without balance_after after anchor and resets when a real balance_after arrives', async () => {
    const db = createMemoryD1() as unknown as D1Database;
    await ensureSchema(db);

    await db
      .prepare(
        `INSERT INTO bank_accounts (
          bank_code, bank_bin, bank_name, account_number, account_holder,
          default_prefix, aliases_json, account_type, is_default, created_at
        ) VALUES ('VCB', '970436', 'Vietcombank', '0011009999999', 'NGUYEN VAN A', 'DH', '[]', 'bank', 1, '2026-12-01T00:00:00.000Z')`,
      )
      .run();

    // 1. Before any balance_after anchor: transaction without balance_after keeps latest_balance null
    await insertTx(db, {
      bankCode: 'VCB',
      bankName: 'Vietcombank',
      accountNumber: '0011009999999',
      amount: 100_000,
      type: 'debit',
      date: '2026-12-30T01:00:00.000Z',
      balanceAfter: null,
    });
    let summary = await getDashboardSummary(db);
    let vcb = summary.account_summaries.find((a) => a.account_number === '0011009999999');
    expect(vcb?.latest_balance).toBeNull();

    // 2. Anchor arrives (e.g. initial balance = 10,000,000); earlier null-balance tx must NOT be double-subtracted
    await insertTx(db, {
      bankCode: 'VCB',
      bankName: 'Vietcombank',
      accountNumber: '0011009999999',
      amount: 10_000_000,
      type: 'credit',
      date: '2026-12-30T02:00:00.000Z',
      balanceAfter: 10_000_000,
    });
    summary = await getDashboardSummary(db);
    vcb = summary.account_summaries.find((a) => a.account_number === '0011009999999');
    expect(vcb?.latest_balance).toBe(10_000_000);

    // 3. Subsequent debit & credit WITHOUT balance_after auto-adjust from anchor
    await insertTx(db, {
      bankCode: 'VCB',
      bankName: 'Vietcombank',
      accountNumber: '0011009999999',
      amount: 650_000,
      type: 'debit',
      date: '2026-12-30T03:00:00.000Z',
      balanceAfter: null,
    });
    await insertTx(db, {
      bankCode: 'VCB',
      bankName: 'Vietcombank',
      accountNumber: '0011009999999',
      amount: 150_000,
      type: 'credit',
      date: '2026-12-30T04:00:00.000Z',
      balanceAfter: null,
    });
    summary = await getDashboardSummary(db);
    vcb = summary.account_summaries.find((a) => a.account_number === '0011009999999');
    expect(vcb?.latest_balance).toBe(9_500_000);

    // 4. New bank transaction WITH real balance_after resets anchor cleanly
    await insertTx(db, {
      bankCode: 'VCB',
      bankName: 'Vietcombank',
      accountNumber: '0011009999999',
      amount: 200_000,
      type: 'debit',
      date: '2026-12-30T05:00:00.000Z',
      balanceAfter: 9_280_000, // e.g. includes 20k bank fee
    });
    summary = await getDashboardSummary(db);
    vcb = summary.account_summaries.find((a) => a.account_number === '0011009999999');
    expect(vcb?.latest_balance).toBe(9_280_000);
  });
});
