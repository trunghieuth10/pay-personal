import { describe, expect, it } from 'vitest';
import { ALL_MODULE_IDS, isModuleEnabled, normalizeEnabledModules } from '../src/shared/modules';
import { autoMapStatementHeaders, parseStatementDate, parseStatementMoney } from '../src/shared/statement';
import { exportFullBackup, validateBackupPayload } from '../src/worker/db-maintenance';
import { importTransactionsCsv } from '../src/worker/db';
import { createMemoryD1 } from './helpers/d1-sqlite';
import type { FullBackupPayload } from '../src/shared/types';

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

describe('modules toggle helpers', () => {
  it('defaults to all modules when raw is null/undefined/empty', () => {
    expect(normalizeEnabledModules(undefined)).toEqual(ALL_MODULE_IDS);
    expect(normalizeEnabledModules(null)).toEqual(ALL_MODULE_IDS);
    expect(normalizeEnabledModules('')).toEqual(ALL_MODULE_IDS);
  });

  it('normalizes array, JSON string, and comma-separated inputs while filtering unknown ids', () => {
    expect(normalizeEnabledModules(['precious', 'orders', 'unknown', 'precious'])).toEqual([
      'precious',
      'orders',
    ]);
    expect(normalizeEnabledModules('["vietqr","mcp"]')).toEqual(['vietqr', 'mcp']);
    expect(normalizeEnabledModules('orders, voice, unknown')).toEqual(['orders', 'voice']);
    expect(normalizeEnabledModules([])).toEqual([]);
  });

  it('keeps only settings permanently enabled while all other sidebar items are toggleable', () => {
    const enabled = ['orders', 'vietqr'] as const;
    expect(isModuleEnabled(enabled, 'settings')).toBe(true);
    expect(isModuleEnabled(enabled, 'orders')).toBe(true);
    expect(isModuleEnabled(enabled, 'dashboard')).toBe(false);
    expect(isModuleEnabled(enabled, 'transactions')).toBe(false);
    expect(isModuleEnabled(enabled, 'precious')).toBe(false);
    expect(isModuleEnabled(enabled, 'mcp')).toBe(false);
  });
});

describe('smart bank statement import helpers', () => {
  it('auto-maps Vietnamese & English bank statement headers with split credit/debit', () => {
    const mapping = autoMapStatementHeaders([
      'STT',
      'Ngày giao dịch',
      'Mã giao dịch',
      'Tiền vào',
      'Tiền ra',
      'Số dư sau GD',
      'Nội dung giao dịch',
    ]);
    expect(mapping.date).toBe(1);
    expect(mapping.ref).toBe(2);
    expect(mapping.credit).toBe(3);
    expect(mapping.debit).toBe(4);
    expect(mapping.balance).toBe(5);
    expect(mapping.memo).toBe(6);
  });

  it('parses Excel serial dates (VN UTC+7) and DD/MM/YYYY strings to ISO', () => {
    // 45658 = 2025-01-01 00:00:00 UTC+7 => 2024-12-31T17:00:00.000Z
    expect(parseStatementDate(45658)).toBe('2024-12-31T17:00:00.000Z');
    // 45658.5 = 2025-01-01 12:00:00 UTC+7 => 2025-01-01T05:00:00.000Z
    expect(parseStatementDate(45658.5)).toBe('2025-01-01T05:00:00.000Z');

    const vnDate = parseStatementDate('15/06/2025 09:30:00');
    expect(vnDate).toBe('2025-06-15T02:30:00.000Z');

    expect(parseStatementDate('')).toBeNull();
  });

  it('parses formatted money values cleanly', () => {
    expect(parseStatementMoney('1,250,000')).toBe(1250000);
    expect(parseStatementMoney('1.250.000 VND')).toBe(1250000);
    expect(parseStatementMoney('-500,000')).toBe(-500000);
    expect(parseStatementMoney(250000)).toBe(250000);
    expect(parseStatementMoney('')).toBe(0);
  });

  it('persists reference_code, balance_after, order_id and deduplicates on re-import', async () => {
    const db = createMemoryD1();
    const csv = [
      'Ngày giao dịch,Ngân hàng,Mã giao dịch,Mã đơn,Tiền vào,Tiền ra,Số dư sau GD,Nội dung giao dịch',
      '45658.5,VCB,FT25001001,DH101,500000,,10500000,Thanh toan don DH101',
      '15/06/2025 09:30:00,MB,FT25001002,,0,120000,10380000,Mua van phong pham',
    ].join('\n');

    const first = await importTransactionsCsv(db, csv);
    expect(first.imported).toBe(2);
    expect(first.skipped).toBe(0);

    const rows = await db
      .prepare('SELECT tx_code, order_id, reference_code, amount, transaction_type, balance_after FROM transactions ORDER BY id ASC')
      .all<{
        tx_code: string | null;
        order_id: string | null;
        reference_code: string | null;
        amount: number;
        transaction_type: string;
        balance_after: number | null;
      }>();

    expect(rows.results).toHaveLength(2);
    expect(rows.results[0]).toMatchObject({
      order_id: 'DH101',
      reference_code: 'FT25001001',
      amount: 500000,
      transaction_type: 'credit',
      balance_after: 10500000,
    });
    expect(rows.results[0].tx_code).toMatch(/^GD\d{6}-/);
    expect(rows.results[1]).toMatchObject({
      reference_code: 'FT25001002',
      amount: 120000,
      transaction_type: 'debit',
      balance_after: 10380000,
    });

    // Re-importing the exact same statement must skip both rows by reference_code
    const second = await importTransactionsCsv(db, csv);
    expect(second.imported).toBe(0);
    expect(second.skipped).toBe(2);

    // Statement without reference_code must still deduplicate by (type, amount, date, description)
    const noRefCsv = [
      'Ngày giao dịch,Ngân hàng,Tiền vào,Nội dung giao dịch',
      '16/06/2025 10:00:00,VCB,250000,Thu tien ca phe sang',
    ].join('\n');
    const noRefFirst = await importTransactionsCsv(db, noRefCsv);
    expect(noRefFirst.imported).toBe(1);
    const noRefSecond = await importTransactionsCsv(db, noRefCsv);
    expect(noRefSecond.imported).toBe(0);
    expect(noRefSecond.skipped).toBe(1);

    // Exported backup includes a verifiable SHA-256 checksum
    const exported = await exportFullBackup(db, { includeSecrets: false });
    expect(exported.checksum).toMatch(/^[a-f0-9]{64}$/);
    const check = await validateBackupPayload(exported);
    expect(check.valid).toBe(true);
    expect(check.checksum_status).toBe('verified');
    expect(check.counts.transactions).toBe(3);
  });
});

describe('backup SHA-256 dry-run validation', () => {
  it('verifies valid SHA-256 checksum and rejects tampered payloads', async () => {
    const tables: Record<string, Record<string, unknown>[]> = {
      settings: [{ key: 'app_title', value: 'My Ledger' }],
      transactions: [],
    };
    const checksum = await sha256Hex(JSON.stringify(tables));
    const validPayload: FullBackupPayload = {
      format: 'pay-personal-backup',
      version: 1,
      exported_at: '2026-12-13T00:00:00.000Z',
      include_secrets: false,
      counts: { settings: 1, transactions: 0 },
      checksum,
      tables,
    };

    const okRes = await validateBackupPayload(validPayload);
    expect(okRes.valid).toBe(true);
    expect(okRes.checksum_status).toBe('verified');
    expect(okRes.warnings).toEqual([]);

    const tamperedPayload: FullBackupPayload = {
      ...validPayload,
      tables: {
        ...tables,
        settings: [{ key: 'app_title', value: 'Tampered' }],
      },
    };
    const badRes = await validateBackupPayload(tamperedPayload);
    expect(badRes.valid).toBe(false);
    expect(badRes.checksum_status).toBe('mismatch');
    expect(badRes.warnings.length).toBeGreaterThan(0);
  });

  it('accepts legacy backups without checksum with a warning', async () => {
    const legacyPayload: FullBackupPayload = {
      format: 'pay-personal-backup',
      version: 1,
      exported_at: '2026-01-01T00:00:00.000Z',
      include_secrets: false,
      counts: { settings: 1 },
      tables: { settings: [{ key: 'app_title', value: 'Legacy' }] },
    };
    const res = await validateBackupPayload(legacyPayload);
    expect(res.valid).toBe(true);
    expect(res.checksum_status).toBe('missing');
    expect(res.warnings.length).toBeGreaterThan(0);
  });
});
