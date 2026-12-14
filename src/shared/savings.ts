import type { SavingsBookRecord, SavingsBookSummary, SavingsInterestPaymentMode, SavingsRolloverMode } from './types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export const SAVINGS_TERM_PRESETS: Array<{ months: number; label: string }> = [
  { months: 0, label: 'Không kỳ hạn' },
  { months: 1, label: '1 tháng' },
  { months: 3, label: '3 tháng' },
  { months: 6, label: '6 tháng' },
  { months: 9, label: '9 tháng' },
  { months: 12, label: '12 tháng' },
  { months: 18, label: '18 tháng' },
  { months: 24, label: '24 tháng' },
  { months: 36, label: '36 tháng' },
];

export const SAVINGS_ROLLOVER_LABELS: Record<SavingsRolloverMode, string> = {
  principal_and_interest: 'Tái tục gốc & lãi',
  principal_only: 'Tái tục gốc, lãi về TK',
  none: 'Tất toán toàn bộ về TK',
};

export const SAVINGS_INTEREST_PAYMENT_LABELS: Record<SavingsInterestPaymentMode, string> = {
  end_of_term: 'Lãi cuối kỳ',
  upfront: 'Lãi đầu kỳ',
  monthly: 'Lãi định kỳ hàng tháng',
};

export function toVnDateString(now: Date = new Date()): string {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseYmdUtc(dateStr: string): Date | null {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

export function diffDaysYmd(fromDate: string, toDate: string): number {
  const a = parseYmdUtc(fromDate);
  const b = parseYmdUtc(toDate);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

/**
 * Adds `termMonths` calendar months to `openDate` (YYYY-MM-DD), clamping day to
 * end-of-month (e.g. 2026-01-31 + 1 month -> 2026-02-28).
 * Returns null for demand savings (`termMonths <= 0`).
 */
export function computeMaturityDate(openDate: string, termMonths: number): string | null {
  const months = Math.max(0, Math.trunc(Number(termMonths) || 0));
  if (months <= 0) return null;
  const base = parseYmdUtc(openDate);
  if (!base) return null;
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth();
  const d = base.getUTCDate();
  const targetMonthIndex = m + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Standard Vietnamese bank simple-interest formula:
 * interest = round(principal * (annualRatePct / 100) * (days / 365))
 */
export function calculateSimpleInterest(principal: number, annualRatePct: number, days: number): number {
  const p = Math.max(0, Number(principal) || 0);
  const r = Math.max(0, Number(annualRatePct) || 0);
  const d = Math.max(0, Number(days) || 0);
  if (p <= 0 || r <= 0 || d <= 0) return 0;
  return Math.round((p * (r / 100) * d) / 365);
}

export function computeSavingsSummary(
  book: SavingsBookRecord,
  now: Date = new Date(),
): SavingsBookSummary {
  const today = toVnDateString(now);
  const maturityDate = book.maturity_date || computeMaturityDate(book.open_date, book.term_months);
  const isDemand = book.term_months <= 0 || !maturityDate;

  const endRefDate =
    book.status === 'settled' && book.settled_at
      ? book.settled_at.slice(0, 10)
      : today;

  const rawElapsed = Math.max(0, diffDaysYmd(book.open_date, endRefDate));
  const totalTermDays = !isDemand && maturityDate ? Math.max(1, diffDaysYmd(book.open_date, maturityDate)) : 0;
  const daysElapsed = !isDemand && totalTermDays > 0 ? Math.min(rawElapsed, totalTermDays) : rawElapsed;
  const daysUntilMaturity = !isDemand && maturityDate ? diffDaysYmd(today, maturityDate) : null;

  const progressPct =
    book.status === 'settled'
      ? 100
      : !isDemand && totalTermDays > 0
        ? Math.min(100, Math.max(0, Math.round((daysElapsed / totalTermDays) * 100)))
        : 0;

  const expectedInterest = !isDemand
    ? calculateSimpleInterest(book.principal, book.interest_rate_pct, totalTermDays)
    : calculateSimpleInterest(book.principal, book.interest_rate_pct, Math.max(rawElapsed, 30));

  const interestMode: SavingsInterestPaymentMode = book.interest_payment_mode || 'end_of_term';

  const earlyWithdrawalInterest = calculateSimpleInterest(
    book.principal,
    book.early_withdrawal_rate_pct,
    rawElapsed,
  );

  const accruedInterest =
    book.status === 'settled' && typeof book.settled_amount === 'number'
      ? interestMode === 'upfront'
        ? Math.max(0, expectedInterest - Math.max(0, book.principal - book.settled_amount))
        : interestMode === 'monthly'
          ? expectedInterest
          : Math.max(0, book.settled_amount - book.principal)
      : interestMode === 'upfront'
        ? expectedInterest
        : calculateSimpleInterest(book.principal, book.interest_rate_pct, daysElapsed);

  const expectedMaturityTotal =
    interestMode === 'upfront' || interestMode === 'monthly'
      ? book.principal
      : book.principal + expectedInterest;

  const isMatured = book.status === 'active' && daysUntilMaturity !== null && daysUntilMaturity <= 0;
  const isDueSoon =
    book.status === 'active' &&
    daysUntilMaturity !== null &&
    daysUntilMaturity >= 0 &&
    daysUntilMaturity <= Math.max(0, book.reminder_days_before);

  return {
    book: { ...book, interest_payment_mode: interestMode, maturity_date: maturityDate },
    days_elapsed: rawElapsed,
    total_term_days: totalTermDays,
    days_until_maturity: daysUntilMaturity,
    progress_pct: progressPct,
    expected_interest: expectedInterest,
    expected_maturity_total: expectedMaturityTotal,
    accrued_interest: accruedInterest,
    early_withdrawal_interest: earlyWithdrawalInterest,
    is_due_soon: isDueSoon,
    is_matured: isMatured,
  };
}

export function selectDueSavingsReminders(summaries: SavingsBookSummary[]): SavingsBookSummary[] {
  return summaries.filter(
    (s) =>
      s.book.status === 'active' &&
      s.book.reminder_enabled &&
      s.days_until_maturity !== null &&
      s.days_until_maturity <= Math.max(0, s.book.reminder_days_before) &&
      s.days_until_maturity >= -7,
  );
}

function fmtVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))}đ`;
}

export function formatSavingsReminderMessage(items: SavingsBookSummary[]): string {
  if (items.length === 0) return '';
  const header =
    items.length === 1
      ? '🏦 <b>Nhắc đáo hạn Sổ tiết kiệm</b>'
      : `🏦 <b>Nhắc đáo hạn ${items.length} Sổ tiết kiệm</b>`;

  const lines = items.map((item) => {
    const b = item.book;
    const d = item.days_until_maturity ?? 0;
    const dueLabel =
      d < 0
        ? `Quá hạn ${Math.abs(d)} ngày (${b.maturity_date})`
        : d === 0
          ? `Đáo hạn HÔM NAY (${b.maturity_date})`
          : `Còn ${d} ngày (${b.maturity_date})`;
    const payMode = b.interest_payment_mode || 'end_of_term';
    const interestNote =
      payMode === 'upfront'
        ? `lãi đầu kỳ đã nhận +${fmtVnd(item.expected_interest)}`
        : payMode === 'monthly'
          ? `lãi định kỳ +${fmtVnd(item.expected_interest)}`
          : `+${fmtVnd(item.expected_interest)}`;
    return [
      `• <b>${b.book_name}</b> (${b.bank_name})`,
      `  Gốc: <b>${fmtVnd(b.principal)}</b> · Lãi ${b.interest_rate_pct}%/năm (${b.term_months}T · ${SAVINGS_INTEREST_PAYMENT_LABELS[payMode]})`,
      `  Nhận khi đáo hạn: <b>${fmtVnd(item.expected_maturity_total)}</b> (${interestNote})`,
      `  ⏰ ${dueLabel} · ${SAVINGS_ROLLOVER_LABELS[b.rollover_mode]}`,
    ].join('\n');
  });

  return `${header}\n\n${lines.join('\n\n')}`;
}
