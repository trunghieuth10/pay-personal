import { describe, expect, it } from 'vitest';
import { buildPortfolioPieBreakdown } from '../src/shared/report-charts';
import { TELEGRAM_MENU_ITEMS, TELEGRAM_MENU_PRESETS } from '../src/shared/telegram-menu';
import { createManualTransaction, createTransactionTag, setTransactionTags } from '../src/worker/db';
import { createSavingsBook } from '../src/worker/savings-db';
import {
  buildExportCsvMenu,
  buildFullFinancialReportMessage,
  buildPortfolioOverviewMessage,
  buildReportChartPayload,
  buildReportMessage,
  buildSavingsDetailMessage,
  buildSavingsOverviewMessage,
} from '../src/worker/telegram-bot';
import { createMemoryD1 } from './helpers/d1-sqlite';

function extractKeyboard(replyMarkup: unknown): Array<Array<{ text: string; callback_data?: string }>> {
  const rm = replyMarkup as { inline_keyboard?: Array<Array<{ text: string; callback_data?: string }>> } | undefined;
  return rm?.inline_keyboard || [];
}

describe('Telegram Bot Financial Reports & Inline Button Layout', () => {
  it('buildReportMessage aggregates full SQL totals with top debit tags and <= 3 buttons/row', async () => {
    const db = createMemoryD1();
    const foodTag = await createTransactionTag(db, { name: 'Ăn uống', color: '#f59e0b' });
    const nowIso = new Date().toISOString();

    const tx1 = await createManualTransaction(db, {
      amount: 150000,
      transaction_type: 'debit',
      bank_code: 'VCB',
      bank_name: 'Vietcombank',
      description: 'Cơm trưa',
      transaction_date: nowIso,
    });
    await setTransactionTags(db, tx1.id, [foodTag.id]);

    await createManualTransaction(db, {
      amount: 500000,
      transaction_type: 'credit',
      bank_code: 'VCB',
      bank_name: 'Vietcombank',
      description: 'Thu nhập mẫu',
      transaction_date: nowIso,
    });

    await createManualTransaction(db, {
      amount: 999000,
      transaction_type: 'debit',
      bank_code: 'VCB',
      bank_name: 'Vietcombank',
      description: 'Chuyển nội bộ',
      transaction_date: nowIso,
      exclude_from_report: true,
    });

    const report = await buildReportMessage(db, 'month');
    expect(report.text).toContain('Tổng thu (1 GD)');
    expect(report.text).toContain('Tổng chi (1 GD)');
    expect(report.text).toContain('Giao dịch tính báo cáo: <b>2</b>');
    expect(report.text).toContain('Đã ẩn khỏi báo cáo: <b>1</b> GD');
    expect(report.text).toContain('Chi tiêu theo thẻ (Top 5)');
    expect(report.text).toContain('Ăn uống');

    const kb = extractKeyboard(report.reply_markup);
    for (const row of kb) {
      expect(row.length).toBeLessThanOrEqual(3);
    }
    const callbacks = kb.flat().map((b) => b.callback_data);
    expect(callbacks).toContain('fin:portfolio');
    expect(callbacks).toContain('rpt:today');
    expect(callbacks).toContain('rpt:year');
  });

  it('buildPortfolioOverviewMessage includes Bank Accounts & Report shortcuts with <= 3 buttons/row', async () => {
    const db = createMemoryD1();
    const portfolio = await buildPortfolioOverviewMessage(db, 'https://example.com');
    const kb = extractKeyboard(portfolio.reply_markup);
    for (const row of kb) {
      expect(row.length).toBeLessThanOrEqual(3);
    }
    const callbacks = kb.flat().map((b) => b.callback_data);
    expect(callbacks).toContain('cfg:sec:banks');
    expect(callbacks).toContain('fin:wallets');
    expect(callbacks).toContain('fin:savings');
    expect(callbacks).toContain('cc:list');
    expect(callbacks).toContain('debt:list:active');
    expect(callbacks).toContain('precious:view:portfolio');
    expect(callbacks).toContain('rpt:full:month');
    expect(callbacks).toContain('rptchart:month:pie_assets');
  });

  it('buildSavingsOverviewMessage opens detail screen before settle and buildSavingsDetailMessage shows settle action', async () => {
    const db = createMemoryD1();
    const created = await createSavingsBook(db, {
      book_name: 'Sổ mẫu 6T',
      bank_code: 'VCB',
      bank_name: 'Vietcombank',
      principal: 50000000,
      interest_rate_pct: 6.5,
      term_months: 6,
      open_date: '2026-12-01',
    });

    const listMsg = await buildSavingsOverviewMessage(db, 'https://example.com');
    const listKb = extractKeyboard(listMsg.reply_markup);
    for (const row of listKb) {
      expect(row.length).toBeLessThanOrEqual(3);
    }
    const listCallbacks = listKb.flat().map((b) => b.callback_data);
    expect(listCallbacks).toContain(`sav:view:${created.book.id}`);
    expect(listCallbacks).not.toContain(`sav:settle_ask:${created.book.id}`);

    const detailMsg = await buildSavingsDetailMessage(db, created.book.id, 'https://example.com');
    expect(detailMsg).not.toBeNull();
    expect(detailMsg!.text).toContain('Sổ mẫu 6T');
    const detailKb = extractKeyboard(detailMsg!.reply_markup);
    for (const row of detailKb) {
      expect(row.length).toBeLessThanOrEqual(3);
    }
    const detailCallbacks = detailKb.flat().map((b) => b.callback_data);
    expect(detailCallbacks).toContain(`sav:settle_ask:${created.book.id}`);
    expect(detailCallbacks).toContain('fin:savings');
    expect(detailCallbacks).toContain('fin:portfolio');
  });

  it('buildExportCsvMenu keeps <= 3 buttons per row across all periods', () => {
    const menu = buildExportCsvMenu('month', '0');
    const kb = extractKeyboard(menu.reply_markup);
    for (const row of kb) {
      expect(row.length).toBeLessThanOrEqual(3);
    }
    const callbacks = kb.flat().map((b) => b.callback_data);
    expect(callbacks).toContain('expmenu:today:0');
    expect(callbacks).toContain('expmenu:7d:0');
    expect(callbacks).toContain('expmenu:month:0');
    expect(callbacks).toContain('expmenu:year:0');
    expect(callbacks).toContain('expmenu:all:0');
  });

  it('TELEGRAM_MENU_ITEMS includes bank_accounts synced across Web customizer and Telegram Bot', () => {
    expect(TELEGRAM_MENU_ITEMS.some((i) => i.id === 'bank_accounts' && i.label === '🏦 Tài khoản NH')).toBe(true);
    expect(TELEGRAM_MENU_PRESETS.full.buttons).toContain('bank_accounts');
  });

  it('buildPortfolioPieBreakdown & buildFullFinancialReportMessage & buildReportChartPayload cover all financial categories', async () => {
    const db = createMemoryD1();
    await createSavingsBook(db, {
      book_name: 'Sổ mẫu 12T',
      bank_code: 'VCB',
      bank_name: 'Vietcombank',
      principal: 100000000,
      interest_rate_pct: 7.0,
      term_months: 12,
      open_date: '2026-12-01',
    });

    const pfPie = buildPortfolioPieBreakdown(
      {
        bankTotal: 25000000,
        bankCount: 1,
        walletsTotal: 5000000,
        walletsCount: 1,
        savingsPrincipal: 100000000,
        savingsCount: 1,
        preciousValue: 20000000,
        preciousCount: 1,
        debtLendRemaining: 10000000,
        debtLendCount: 1,
        cardsBilled: 8000000,
        cardsUnbilled: 2000000,
        cardsDebtTotal: 10000000,
        cardsCount: 1,
        debtBorrowRemaining: 15000000,
        debtBorrowCount: 1,
      },
      'pie_assets',
    );
    expect(pfPie.total).toBe(160000000);
    expect(pfPie.slices.map((s) => s.label)).toContain('Sổ tiết kiệm');
    expect(pfPie.slices.map((s) => s.label)).toContain('Tài khoản NH');

    const fullRpt = await buildFullFinancialReportMessage(db, 'month', undefined, 'https://example.com');
    expect(fullRpt.text).toContain('BÁO CÁO TÀI CHÍNH ĐẦY ĐỦ');
    expect(fullRpt.text).toContain('TÀI SẢN RÒNG ƯỚC TÍNH');
    expect(fullRpt.text).toContain('Sổ tiết kiệm');
    expect(fullRpt.text).toContain('Thẻ tín dụng');
    const fullKb = extractKeyboard(fullRpt.reply_markup);
    for (const row of fullKb) {
      expect(row.length).toBeLessThanOrEqual(3);
    }
    const fullCbs = fullKb.flat().map((b) => b.callback_data);
    expect(fullCbs).toContain('rptchart:month:pie_assets');
    expect(fullCbs).toContain('rptchart:month:pie_liabilities');
    expect(fullCbs).toContain('rptchart:month:pie_networth');

    const assetChart = await buildReportChartPayload(db, 'month', 'pie_assets');
    expect(assetChart.png.slice(0, 8)).toEqual(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(assetChart.caption).toContain('CƠ CẤU TÀI SẢN');
    expect(assetChart.caption).toContain('Sổ tiết kiệm');
    const chartKb = extractKeyboard(assetChart.reply_markup);
    for (const row of chartKb) {
      expect(row.length).toBeLessThanOrEqual(3);
    }
  });
});
