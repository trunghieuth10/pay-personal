import { normalizeCsvHeader } from './csv';

export const STATEMENT_FIELD_ALIASES = {
  date: ['ngày giao dịch', 'thời gian', 'ngày', 'ngày gd', 'date', 'transaction date', 'transaction_date', 'posting date'],
  amount: ['số tiền', 'số tiền (vnd)', 'số tiền gd', 'amount', 'sotien'],
  credit: ['tiền vào', 'ghi có', 'thu', 'phát sinh có', 'credit', 'tien vao', 'ghi co'],
  debit: ['tiền ra', 'ghi nợ', 'chi', 'phát sinh nợ', 'debit', 'tien ra', 'ghi no'],
  type: ['loại', 'loại giao dịch', 'loại gd', 'type', 'transaction_type', 'direction'],
  ref: ['mã tham chiếu', 'mã giao dịch', 'số bút toán', 'reference', 'reference_code', 'ref', 'trace'],
  memo: ['nội dung', 'nội dung giao dịch', 'diễn giải', 'mô tả', 'description', 'memo', 'content', 'detail'],
  account: ['số tài khoản', 'stk', 'tài khoản', 'account', 'account_number'],
  bank: ['ngân hàng', 'mã ngân hàng', 'bank', 'bank_code'],
  sender: ['người chuyển', 'đối ứng', 'người gửi', 'sender', 'sender_name', 'counterparty'],
  balance: ['số dư', 'số dư sau giao dịch', 'số dư sau gd', 'balance', 'balance_after'],
  hidden: ['ẩn khỏi báo cáo', 'ẩn bc', 'exclude_from_report', 'hidden'],
} as const;

export type StatementFieldKey = keyof typeof STATEMENT_FIELD_ALIASES;
export type StatementColumnMapping = Record<StatementFieldKey, number>;

export function autoMapStatementHeaders(headers: string[]): StatementColumnMapping {
  const normalizedHeaders = headers.map((h) => normalizeCsvHeader(h));
  const result = {} as StatementColumnMapping;
  for (const [key, aliases] of Object.entries(STATEMENT_FIELD_ALIASES) as Array<[StatementFieldKey, readonly string[]]>) {
    const normAliases = aliases.map((a) => normalizeCsvHeader(a));
    result[key] = normalizedHeaders.findIndex((h) => normAliases.includes(h));
  }
  return result;
}

/**
 * Parses Excel serial dates (e.g. 46369 -> 2026-12-13 VN time), DD/MM/YYYY [HH:mm[:ss]],
 * or ISO timestamps into a valid UTC ISO string.
 */
export function parseStatementDate(rawInput: string | number | null | undefined): string | null {
  const input = String(rawInput ?? '').trim();
  if (!input) return null;

  // Excel serial date (days since 1899-12-30; valid range roughly 1970..2100 -> 25569..73050)
  if (/^\d{5}(?:\.\d+)?$/.test(input)) {
    const num = Number(input);
    if (num >= 25569 && num <= 73050) {
      const epochSec = Math.round((num - 25569) * 86400);
      // Treat Excel local wall-clock serial as Vietnam UTC+7
      return new Date((epochSec - 7 * 3600) * 1000).toISOString();
    }
  }

  const vn = input.replace(
    /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/,
    (_, d: string, m: string, y: string) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`,
  );
  if (/^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(vn)) {
    const iso = vn.length === 10 ? `${vn}T00:00:00` : vn.replace(' ', 'T');
    const datePart = iso.slice(0, 10);
    const check = new Date(`${datePart}T00:00:00Z`);
    if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== datePart) {
      return null;
    }
    const finalDate = new Date(/(Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : `${iso}+07:00`);
    return Number.isNaN(finalDate.getTime()) ? null : finalDate.toISOString();
  }

  const fallback = new Date(input);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}

export function parseStatementMoney(rawValue: string | number | null | undefined): number {
  const s = String(rawValue ?? '').trim();
  if (!s) return 0;
  const clean = s.replace(/\s*(?:₫|VND|VNĐ|đ)$/i, '').trim();
  if (!clean) return 0;
  const sign = clean.startsWith('-') ? -1 : 1;
  const unsigned = clean.replace(/^[+-]/, '').trim();
  if (/^(?:\d+|\d{1,3}([., ])\d{3}(?:\1\d{3})*)$/.test(unsigned)) {
    const num = Number(unsigned.replace(/[., ]/g, ''));
    return Number.isSafeInteger(num) ? sign * num : 0;
  }
  const stripped = unsigned.replace(/[^0-9.]/g, '');
  const parsed = Number(stripped);
  return Number.isFinite(parsed) ? sign * Math.round(parsed) : 0;
}
