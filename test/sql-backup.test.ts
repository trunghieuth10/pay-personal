import { describe, expect, it } from 'vitest';
import {
  parseSqlBackupToPayload,
  serializeBackupToSql,
  SQL_BACKUP_TABLES_ORDER,
} from '../src/shared/sql-backup';
import type { FullBackupPayload } from '../src/shared/types';

describe('SQL Backup & Restore serialization and parsing', () => {
  it('round-trips complex rows (quotes, newlines, NULLs, wallets, savings, transactions)', () => {
    const sample: FullBackupPayload = {
      format: 'pay-personal-backup',
      version: 1,
      exported_at: '2026-12-12T08:00:00.000Z',
      include_secrets: false,
      counts: {
        wallets: 1,
        transactions: 1,
        savings_books: 1,
        wallet_transfers: 1,
      },
      tables: {
        settings: [
          { key: 'theme', value: 'dark' },
          { key: 'domain_lock_enabled', value: 'true' },
        ],
        wallets: [
          {
            id: 1,
            name: "Ví MoMo O'Brien",
            wallet_type: 'ewallet',
            provider_code: 'MOMO',
            initial_balance: 500000,
            is_default: 1,
            note: 'Dòng 1\nDòng 2; có dấu chấm phẩy',
          },
        ],
        transactions: [
          {
            id: 10,
            amount: 150000,
            bank_code: 'MOMO',
            bank_name: 'Ví MoMo',
            account_number: null,
            transaction_type: 'debit',
            description: "Mua cà phê 'Highlands'; hóa đơn #10",
            exclude_from_report: 0,
            wallet_id: 1,
          },
        ],
        savings_books: [
          {
            id: 2,
            bank_code: 'VCB',
            book_name: 'Tiết kiệm 6 tháng',
            principal: 50000000,
            interest_rate_pct: 5.5,
            linked_open_tx_id: 10,
            linked_settle_tx_id: null,
          },
        ],
        wallet_transfers: [
          {
            id: 3,
            from_kind: 'bank_account',
            from_id: 1,
            from_label: 'VCB · 1234',
            to_kind: 'wallet',
            to_id: 1,
            to_label: 'Ví MoMo (MOMO)',
            amount: 1000000,
            fee: 0,
            debit_tx_id: 10,
            credit_tx_id: 11,
            fee_tx_id: null,
          },
        ],
      },
    };

    const sql = serializeBackupToSql(sample);
    expect(sql).toContain('INSERT OR REPLACE INTO "wallets"');
    expect(sql).toContain('INSERT OR REPLACE INTO "savings_books"');
    expect(sql).toContain('INSERT OR REPLACE INTO "wallet_transfers"');
    // domain_lock_enabled must never be exported into SQL backup
    expect(sql).not.toContain('domain_lock_enabled');
    // include_secrets: false preserves secret keys in settings DELETE
    expect(sql).toContain('DELETE FROM "settings" WHERE "key" NOT IN');

    const parsed = parseSqlBackupToPayload(sql);
    expect(parsed.format).toBe('pay-personal-backup');
    expect(parsed.version).toBe(1);
    expect(parsed.include_secrets).toBe(false);
    expect(parsed.counts.wallets).toBe(1);
    expect(parsed.counts.transactions).toBe(1);
    expect(parsed.counts.savings_books).toBe(1);
    expect(parsed.counts.wallet_transfers).toBe(1);

    expect(parsed.tables.wallets[0].name).toBe("Ví MoMo O'Brien");
    expect(parsed.tables.wallets[0].note).toBe('Dòng 1\nDòng 2; có dấu chấm phẩy');
    expect(parsed.tables.transactions[0].account_number).toBeNull();
    expect(parsed.tables.transactions[0].description).toBe("Mua cà phê 'Highlands'; hóa đơn #10");
    expect(parsed.tables.savings_books[0].interest_rate_pct).toBe(5.5);
    expect(parsed.tables.savings_books[0].linked_settle_tx_id).toBeNull();
  });

  it('ignores non-whitelisted tables and rejects SQL with no valid rows', () => {
    expect(() => parseSqlBackupToPayload('DROP TABLE transactions; SELECT 1;')).toThrow();
    expect(SQL_BACKUP_TABLES_ORDER).toContain('wallets');
    expect(SQL_BACKUP_TABLES_ORDER).toContain('wallet_transfers');
    expect(SQL_BACKUP_TABLES_ORDER).toContain('savings_books');
  });
});
