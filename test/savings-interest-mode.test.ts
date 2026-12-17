import { describe, expect, it } from 'vitest';
import { computeSavingsSummary } from '../src/shared/savings';
import type { SavingsBookRecord } from '../src/shared/types';

function makeBook(overrides: Partial<SavingsBookRecord> = {}): SavingsBookRecord {
  return {
    id: 1,
    bank_code: 'VCB',
    bank_name: 'Vietcombank',
    book_name: 'Sổ test',
    account_number: '',
    principal: 100_000_000,
    interest_rate_pct: 6,
    term_months: 6,
    open_date: '2026-01-01',
    maturity_date: '2026-07-01',
    rollover_mode: 'principal_and_interest',
    interest_payment_mode: 'end_of_term',
    status: 'active',
    settled_at: null,
    settled_amount: null,
    early_withdrawal_rate_pct: 0.1,
    reminder_enabled: true,
    reminder_days_before: 3,
    last_maturity_notified_date: null,
    linked_open_tx_id: null,
    linked_interest_tx_id: null,
    linked_settle_tx_id: null,
    note: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('savings interest payment mode summary', () => {
  it('adds expected interest to maturity total for end_of_term', () => {
    const summary = computeSavingsSummary(
      makeBook({ interest_payment_mode: 'end_of_term' }),
      new Date('2026-04-01T00:00:00Z'),
    );
    expect(summary.expected_interest).toBeGreaterThan(0);
    expect(summary.expected_maturity_total).toBe(100_000_000 + summary.expected_interest);
  });

  it('returns only principal at maturity for upfront and monthly modes', () => {
    const upfront = computeSavingsSummary(
      makeBook({ interest_payment_mode: 'upfront' }),
      new Date('2026-04-01T00:00:00Z'),
    );
    expect(upfront.expected_interest).toBeGreaterThan(0);
    expect(upfront.accrued_interest).toBe(upfront.expected_interest);
    expect(upfront.expected_maturity_total).toBe(100_000_000);

    const monthly = computeSavingsSummary(
      makeBook({ interest_payment_mode: 'monthly' }),
      new Date('2026-04-01T00:00:00Z'),
    );
    expect(monthly.expected_maturity_total).toBe(100_000_000);
  });
});
