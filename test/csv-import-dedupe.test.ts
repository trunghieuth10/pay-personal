import { describe, expect, it } from 'vitest';
import {
  createDebt,
  createManualTransaction,
  exportDebtsCsv,
  exportTransactionsCsv,
  importDebtsCsv,
  importTransactionsCsv,
} from '../src/worker/db';
import { importPreciousHoldingsCsv } from '../src/worker/precious';
import { createMemoryD1 } from './helpers/d1-sqlite';

describe('CSV export/import deduplication', () => {
  it('skips duplicate precious holdings when importing the same CSV twice or with duplicate rows inside CSV', async () => {
    const db = createMemoryD1();
    const csv = [
      'Ngày,Loại,Hành động,Thương hiệu,Số lượng,Đơn vị,Đơn giá,Ghi chú',
      '2026-12-10,Vàng,Mua,Nhẫn tròn trơn 9999,2,chỉ,14150000,Lô 1',
      '2026-12-10,Vàng,Mua,Nhẫn tròn trơn 9999,2,chỉ,14150000,Lô 1',
      '2026-12-11,Bạc,Mua,Bạc Phú Quý,10,lượng,1200000,Lô 2',
    ].join('\n');

    const first = await importPreciousHoldingsCsv(db, csv);
    expect(first.imported).toBe(2);
    expect(first.skipped).toBe(1);

    const second = await importPreciousHoldingsCsv(db, csv);
    expect(second.imported).toBe(0);
    expect(second.skipped).toBe(3);
  });

  it('skips duplicate debts when exporting and re-importing CSV', async () => {
    const db = createMemoryD1();
    await createDebt(db, {
      direction: 'lend',
      counterparty_name: 'Nguyen Van A',
      title: 'Cho vay nhap hang',
      principal_amount: 5_000_000,
      started_at: '2026-12-10',
    });

    const exportedCsv = await exportDebtsCsv(db);
    const reimport = await importDebtsCsv(db, exportedCsv);
    expect(reimport.imported).toBe(0);
    expect(reimport.skipped).toBe(1);

    const mixedCsv = [
      'Loại,Đối tác,Khoản vay,Tiền gốc,Ngày bắt đầu',
      'Cho vay,Nguyen Van A,Cho vay nhap hang,5000000,2026-12-10',
      'Đi vay,Tran Thi B,Tam ung,2000000,2026-12-12',
      'Đi vay,Tran Thi B,Tam ung,2000000,2026-12-12',
    ].join('\n');

    const second = await importDebtsCsv(db, mixedCsv);
    expect(second.imported).toBe(1);
    expect(second.skipped).toBe(2);
  });

  it('skips duplicate manual transactions without reference_code even when timestamps differ by milliseconds or formula-escaped quotes', async () => {
    const db = createMemoryD1();
    await createManualTransaction(db, {
      amount: 250_000,
      transaction_type: 'debit',
      bank_code: 'CASH',
      bank_name: 'Tiền mặt',
      description: '=Tien an trua',
      transaction_date: '2026-12-14T05:30:15.412Z',
    });

    const exportedCsv = await exportTransactionsCsv(db, {});
    const reimport = await importTransactionsCsv(db, exportedCsv);
    expect(reimport.imported).toBe(0);
    expect(reimport.skipped).toBe(1);

    // Also simulate Excel stripping milliseconds
    const excelCsv = [
      'Thời gian,Ngân hàng,Loại,Số tiền (VND),Nội dung',
      '2026-12-14T05:30:15Z,CASH,debit,250000,=Tien an trua',
    ].join('\n');
    const reimportExcel = await importTransactionsCsv(db, excelCsv);
    expect(reimportExcel.imported).toBe(0);
    expect(reimportExcel.skipped).toBe(1);
  });
});
