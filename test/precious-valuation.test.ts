import { describe, expect, it } from 'vitest';
import { computePreciousSummary } from '../src/shared/precious-assets';
import type { PreciousHoldingRecord, PreciousQuoteRecord } from '../src/shared/types';

describe('precious asset valuation & fallback matching', () => {
  it('matches MANUAL:GOLD holdings by brand name and converts luong/chi units', () => {
    const quotes: PreciousQuoteRecord[] = [
      {
        code: 'DOJI:NHAN_9999',
        asset_type: 'gold',
        name: 'Vàng nhẫn DOJI Hưng Thịnh Vượng',
        unit: 'chỉ',
        buy_price: 13_070_000,
        sell_price: 13_470_000,
        change_buy: 0,
        change_sell: 0,
        source_name: 'DOJI',
        source_code: 'doji',
        sync_status: 'ok',
        sync_error: null,
        is_manual: false,
        updated_at: '2026-12-14T10:00:00Z',
      },
    ];

    const holdings: PreciousHoldingRecord[] = [
      {
        id: 1,
        asset_type: 'gold',
        action: 'buy',
        quote_code: 'MANUAL:GOLD',
        brand_name: 'Vàng nhẫn DOJI Hưng Thịnh Vượng',
        quantity: 2,
        unit: 'chỉ',
        unit_price: 14_000_000,
        total_amount: 28_000_000,
        trade_date: '2026-12-01',
        note: null,
        image_data_url: null,
        is_hidden: false,
        linked_transaction_id: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];

    // MANUAL:GOLD retains user-entered unit_price instead of fuzzy-matching market quotes
    const manualSummary = computePreciousSummary('gold', holdings, quotes);
    expect(manualSummary.total_cost).toBe(28_000_000);
    expect(manualSummary.current_value).toBe(28_000_000);
    expect(manualSummary.pnl_amount).toBe(0);

    // UNBRANDED:GOLD_9999 matches 9999 ring gold benchmark quote
    const unbrandedSummary = computePreciousSummary(
      'gold',
      [{ ...holdings[0], quote_code: 'UNBRANDED:GOLD_9999' }],
      quotes,
    );
    expect(unbrandedSummary.total_cost).toBe(28_000_000);
    expect(unbrandedSummary.current_value).toBe(26_140_000);
    expect(unbrandedSummary.pnl_amount).toBe(-1_860_000);
  });
});
