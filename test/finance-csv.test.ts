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
import { isModuleEnabled, TOGGLEABLE_MODULES } from '../src/shared/modules';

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
});
