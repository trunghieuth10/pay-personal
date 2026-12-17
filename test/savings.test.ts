import { describe, expect, it } from 'vitest';
import {
  calculateSimpleInterest,
  computeMaturityDate,
  computeSavingsSummary,
  formatSavingsReminderMessage,
  selectDueSavingsReminders,
} from '../src/shared/savings';
import type { SavingsBookRecord } from '../src/shared/types';

const baseBook: SavingsBookRecord = {
  id: 1,
  bank_code: 'CAKE',
  bank_name: 'Cake by VPBank',
  book_name: 'Quỹ dự phòng 6 tháng',
  account_number: 'TK001',
  principal: 100_000_000,
  interest_rate_pct: 6.0,
  term_months: 6,
  open_date: '2026-01-31',
  maturity_date: '2026-07-31',
  rollover_mode: 'principal_and_interest',
  status: 'active',
  settled_at: null,
  settled_amount: null,
  early_withdrawal_rate_pct: 0.1,
  reminder_enabled: true,
  reminder_days_before: 3,
  last_maturity_notified_date: null,
  linked_open_tx_id: null,
  linked_settle_tx_id: null,
  note: '',
  created_at: '2026-01-31T02:00:00.000Z',
  updated_at: '2026-01-31T02:00:00.000Z',
};

describe('Savings Books calculations & maturity reminders', () => {
  it('computes maturity date with end-of-month clamping and demand savings null', () => {
    expect(computeMaturityDate('2026-01-31', 1)).toBe('2026-02-28');
    expect(computeMaturityDate('2024-01-31', 1)).toBe('2024-02-29'); // leap year
    expect(computeMaturityDate('2026-01-31', 6)).toBe('2026-07-31');
    expect(computeMaturityDate('2026-01-31', 0)).toBeNull();
  });

  it('calculates simple interest accurately using 365-day year', () => {
    // 100,000,000 * 6% * (365/365) = 6,000,000
    expect(calculateSimpleInterest(100_000_000, 6, 365)).toBe(6_000_000);
    // 100,000,000 * 6% * (181/365) = 2,975,342
    expect(calculateSimpleInterest(100_000_000, 6, 181)).toBe(2_975_342);
  });

  it('computes active savings progress, accrued interest, and due-soon flag', () => {
    // 2026-07-29 VN time -> 2 days until 2026-07-31 maturity (within 3-day reminder)
    const now = new Date('2026-07-29T03:00:00.000Z');
    const summary = computeSavingsSummary(baseBook, now);
    expect(summary.total_term_days).toBe(181);
    expect(summary.days_until_maturity).toBe(2);
    expect(summary.is_due_soon).toBe(true);
    expect(summary.is_matured).toBe(false);
    expect(summary.expected_interest).toBe(2_975_342);
    expect(summary.expected_maturity_total).toBe(102_975_342);
    expect(summary.progress_pct).toBeGreaterThanOrEqual(98);
    expect(summary.early_withdrawal_interest).toBeLessThan(summary.accrued_interest);
  });

  it('selects due reminders and formats Telegram HTML message', () => {
    const dueNow = new Date('2026-07-31T02:00:00.000Z');
    const s1 = computeSavingsSummary(baseBook, dueNow);
    const s2 = computeSavingsSummary({ ...baseBook, id: 2, reminder_enabled: false }, dueNow);
    const s3 = computeSavingsSummary({ ...baseBook, id: 3, status: 'settled', settled_amount: 103_000_000 }, dueNow);
    const due = selectDueSavingsReminders([s1, s2, s3]);
    expect(due).toHaveLength(1);
    expect(due[0].book.id).toBe(1);
    const msg = formatSavingsReminderMessage(due);
    expect(msg).toContain('Quỹ dự phòng 6 tháng');
    expect(msg).toContain('Đáo hạn HÔM NAY');
  });
});
