import { describe, expect, it } from 'vitest';
import { createMemoryD1 } from './helpers/d1-sqlite';
import {
  exportBankAccountsCsv,
  exportCreditCardsCsv,
  exportSavingsBooksCsv,
  exportWalletsCsv,
  importBankAccountsCsv,
  importCreditCardsCsv,
  importSavingsBooksCsv,
  importWalletsCsv,
} from '../src/worker/finance-csv';
import { isModuleEnabled, NEWLY_TOGGLEABLE_MODULE_IDS, TOGGLEABLE_MODULES } from '../src/shared/modules';
import { ensureSchema, getSettings, updateSettings } from '../src/worker/db';

describe('Finance CSV export/import & Sidebar module toggle rules', () => {
  it('allows toggling all 14 non-settings modules off while keeping settings locked on', () => {
    const allIds = TOGGLEABLE_MODULES.map((m) => m.id);
    expect(allIds.length).toBe(14);
    for (const id of allIds) {
      expect(isModuleEnabled([], id)).toBe(false);
      expect(isModuleEnabled([id], id)).toBe(true);
    }
    expect(isModuleEnabled([], 'settings')).toBe(true);
    expect(isModuleEnabled(allIds, 'settings')).toBe(true);
  });

  it('round-trips and deduplicates Bank Accounts CSV', async () => {
    const db = createMemoryD1();
    const csvIn = [
      'bank_code,bank_name,account_number,account_holder,default_prefix,aliases,is_default',
      'VCB,Vietcombank,1234567890,NGUYEN VAN A,DH,TK chinh;Quy chung,1',
    ].join('\n');

    const first = await importBankAccountsCsv(db, csvIn);
    expect(first.imported).toBe(1);
    expect(first.skipped).toBe(0);

    const dup = await importBankAccountsCsv(db, csvIn);
    expect(dup.imported).toBe(0);
    expect(dup.skipped).toBe(1);

    const exported = await exportBankAccountsCsv(db);
    expect(exported).toContain('VCB');
    expect(exported).toContain('1234567890');
    expect(exported).toContain('NGUYEN VAN A');
  });

  it('round-trips and deduplicates Credit Cards CSV', async () => {
    const db = createMemoryD1();
    const csvIn = [
      'bank_code,bank_name,account_number,account_holder,credit_limit,statement_day,payment_due_day,cashback_rate_pct,cashback_cap_monthly,aliases',
      'TCB,Techcombank,X4895,NGUYEN VAN A,50000000,25,10,1.5,300000,Visa chinh',
    ].join('\n');

    const first = await importCreditCardsCsv(db, csvIn);
    expect(first.imported).toBe(1);

    const dup = await importCreditCardsCsv(db, csvIn);
    expect(dup.imported).toBe(0);
    expect(dup.skipped).toBe(1);

    const exported = await exportCreditCardsCsv(db);
    expect(exported).toContain('TCB');
    expect(exported).toContain('X4895');
    expect(exported).toContain('50000000');
  });

  it('round-trips and deduplicates Wallets CSV', async () => {
    const db = createMemoryD1();
    const csvIn = [
      'name,wallet_type,provider_code,account_ref,initial_balance,initial_balance_date,note,is_default',
      'Vi tien mat,cash,CASH,,1500000,2026-01-01,Chi tieu hang ngay,1',
    ].join('\n');

    const first = await importWalletsCsv(db, csvIn);
    expect(first.imported).toBe(1);

    const dup = await importWalletsCsv(db, csvIn);
    expect(dup.imported).toBe(0);
    expect(dup.skipped).toBe(1);

    const exported = await exportWalletsCsv(db);
    expect(exported).toContain('Vi tien mat');
    expect(exported).toContain('1500000');
  });

  it('round-trips and deduplicates Savings Books CSV', async () => {
    const db = createMemoryD1();
    const csvIn = [
      'book_name,bank_code,bank_name,principal,interest_rate_annual,term_months,start_date,maturity_date,rollover_mode,status,note',
      'So tiet kiem 6T,VCB,Vietcombank,100000000,5.2,6,2026-01-01,2026-07-01,principal_and_interest,active,Quy du phong',
    ].join('\n');

    const first = await importSavingsBooksCsv(db, csvIn);
    expect(first.imported).toBe(1);

    const dup = await importSavingsBooksCsv(db, csvIn);
    expect(dup.imported).toBe(0);
    expect(dup.skipped).toBe(1);

    const exported = await exportSavingsBooksCsv(db);
    expect(exported).toContain('So tiet kiem 6T');
    expect(exported).toContain('100000000');
  });

  it('migrates legacy 8-module enabled_modules once without losing off-toggles or hiding core tabs', async () => {
    const db = createMemoryD1();
    await ensureSchema(db);
    // Simulate a pre-v2 database where only 8 modules existed and user disabled billing & voice
    await db
      .prepare("DELETE FROM settings WHERE key IN ('db_schema_version', 'modules_v2_migrated')")
      .run();
    await db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES ('enabled_modules', ?, '2026-01-01T00:00:00Z')
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .bind(JSON.stringify(['precious', 'orders', 'vietqr', 'qrdisplay', 'webhooks', 'mcp']))
      .run();

    // Use a fresh D1 wrapper object to bypass WeakMap initializedDbs
    const dbReopened = {
      prepare: db.prepare.bind(db),
      batch: db.batch.bind(db),
      exec: db.exec.bind(db),
      dump: db.dump?.bind(db),
    } as D1Database;

    const settings = await getSettings(dbReopened, {} as any);
    for (const coreId of NEWLY_TOGGLEABLE_MODULE_IDS) {
      expect(settings.enabled_modules).toContain(coreId);
    }
    expect(settings.enabled_modules).not.toContain('billing');
    expect(settings.enabled_modules).not.toContain('voice');

    // If the user now intentionally turns off 'dashboard', ensureSchema must NOT re-enable it
    await updateSettings(dbReopened, {
      enabled_modules: settings.enabled_modules.filter((m) => m !== 'dashboard'),
    }, {} as any);
    const dbReopened2 = {
      prepare: db.prepare.bind(db),
      batch: db.batch.bind(db),
      exec: db.exec.bind(db),
      dump: db.dump?.bind(db),
    } as D1Database;
    const after = await getSettings(dbReopened2, {} as any);
    expect(after.enabled_modules).not.toContain('dashboard');
  });
});
