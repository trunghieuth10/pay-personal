import type { TransactionRecord } from './types';

export type ReportChartPeriod = 'today' | '7d' | 'month' | 'year';
export type PortfolioPieMode = 'pie_assets' | 'pie_liabilities' | 'pie_networth';
export type ReportPieMode =
  | 'pie_debit_tag'
  | 'pie_credit_tag'
  | 'pie_debit_cat'
  | 'pie_credit_cat'
  | 'pie_bank'
  | 'pie_wallet'
  | 'pie_source'
  | 'pie_inout'
  | PortfolioPieMode;
export type ReportChartMode = ReportPieMode | 'bar';

export interface PortfolioChartSnapshot {
  bankTotal: number;
  bankCount: number;
  walletsTotal: number;
  walletsCount: number;
  savingsPrincipal: number;
  savingsCount: number;
  preciousValue: number;
  preciousCount: number;
  debtLendRemaining: number;
  debtLendCount: number;
  cardsBilled: number;
  cardsUnbilled: number;
  cardsDebtTotal: number;
  cardsCount: number;
  debtBorrowRemaining: number;
  debtBorrowCount: number;
}

export function isPortfolioPieMode(mode: string): mode is PortfolioPieMode {
  return mode === 'pie_assets' || mode === 'pie_liabilities' || mode === 'pie_networth';
}

export function buildPortfolioPieBreakdown(
  snapshot: PortfolioChartSnapshot,
  mode: PortfolioPieMode,
): PieBreakdownResult {
  const rawItems: Array<{ label: string; value: number; count: number; color: string }> = [];

  if (mode === 'pie_assets') {
    if (snapshot.bankTotal > 0) {
      rawItems.push({ label: 'Tài khoản NH', value: snapshot.bankTotal, count: snapshot.bankCount, color: '#2563eb' });
    }
    if (snapshot.walletsTotal > 0) {
      rawItems.push({ label: 'Ví tiền & Ví ĐT', value: snapshot.walletsTotal, count: snapshot.walletsCount, color: '#06b6d4' });
    }
    if (snapshot.savingsPrincipal > 0) {
      rawItems.push({ label: 'Sổ tiết kiệm', value: snapshot.savingsPrincipal, count: snapshot.savingsCount, color: '#10b981' });
    }
    if (snapshot.preciousValue > 0) {
      rawItems.push({ label: 'Vàng / Bạc / NT', value: snapshot.preciousValue, count: snapshot.preciousCount, color: '#f59e0b' });
    }
    if (snapshot.debtLendRemaining > 0) {
      rawItems.push({ label: 'Cho vay (Phải thu)', value: snapshot.debtLendRemaining, count: snapshot.debtLendCount, color: '#8b5cf6' });
    }
  } else if (mode === 'pie_liabilities') {
    const billed = Math.max(0, snapshot.cardsBilled);
    const unbilled = Math.max(0, snapshot.cardsUnbilled);
    if (billed > 0) {
      rawItems.push({ label: 'Thẻ TD (đã chốt)', value: billed, count: snapshot.cardsCount, color: '#ef4444' });
    }
    if (unbilled > 0) {
      rawItems.push({ label: 'Thẻ TD (chưa chốt)', value: unbilled, count: snapshot.cardsCount, color: '#f97316' });
    }
    if (billed === 0 && unbilled === 0 && snapshot.cardsDebtTotal > 0) {
      rawItems.push({ label: 'Dư nợ Thẻ TD', value: snapshot.cardsDebtTotal, count: snapshot.cardsCount, color: '#ef4444' });
    }
    if (snapshot.debtBorrowRemaining > 0) {
      rawItems.push({ label: 'Đi vay (Phải trả)', value: snapshot.debtBorrowRemaining, count: snapshot.debtBorrowCount, color: '#ec4899' });
    }
  } else {
    const totalAssets =
      Math.max(0, snapshot.bankTotal) +
      Math.max(0, snapshot.walletsTotal) +
      Math.max(0, snapshot.savingsPrincipal) +
      Math.max(0, snapshot.preciousValue) +
      Math.max(0, snapshot.debtLendRemaining);
    const totalLiabilities = Math.max(0, snapshot.cardsDebtTotal) + Math.max(0, snapshot.debtBorrowRemaining);
    const assetCount =
      snapshot.bankCount + snapshot.walletsCount + snapshot.savingsCount + snapshot.preciousCount + snapshot.debtLendCount;
    const liabCount = snapshot.cardsCount + snapshot.debtBorrowCount;
    if (totalAssets > 0) {
      rawItems.push({ label: 'Tổng tài sản (+)', value: totalAssets, count: assetCount, color: '#10b981' });
    }
    if (totalLiabilities > 0) {
      rawItems.push({ label: 'Nghĩa vụ nợ (-)', value: totalLiabilities, count: liabCount, color: '#ef4444' });
    }
  }

  const sorted = rawItems.sort((a, b) => b.value - a.value);
  const total = sorted.reduce((acc, item) => acc + item.value, 0);
  const count = sorted.reduce((acc, item) => acc + item.count, 0);
  if (sorted.length === 0 || total <= 0) {
    return { mode, total: 0, count: 0, excludedCount: 0, slices: [] };
  }

  const slices: PieSlice[] = sorted.map((item) => ({
    label: item.label,
    value: item.value,
    count: item.count,
    percent: Math.round((item.value / total) * 1000) / 10,
    color: item.color,
  }));

  return { mode, total, count, excludedCount: 0, slices };
}

export interface PieSlice {
  label: string;
  value: number;
  percent: number;
  count: number;
  color: string;
}

export interface PieBreakdownResult {
  mode: ReportPieMode;
  total: number;
  count: number;
  excludedCount: number;
  slices: PieSlice[];
}

export interface DailyBarBucket {
  date: string; // YYYY-MM-DD (VN time)
  label: string; // DD/MM
  credit: number;
  debit: number;
  count: number;
}

export interface DailyBarSeriesResult {
  creditTotal: number;
  debitTotal: number;
  count: number;
  excludedCount: number;
  bars: DailyBarBucket[];
}

const DEFAULT_PALETTE = [
  '#2563eb', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ef4444', // red
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#ec4899', // pink
  '#64748b', // slate (Khác / Chưa gắn thẻ)
];

export function toVnDateKey(isoOrSql: string): string {
  const raw = (isoOrSql || '').trim();
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) {
    return new Date(parsed + 7 * 3600 * 1000).toISOString().slice(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10);
  }
  return '';
}

export function buildPieBreakdown(
  transactions: TransactionRecord[],
  mode: ReportPieMode,
  maxSlices = 6,
  walletMap?: Map<number, { name: string; color?: string }>,
  categoryMap?: Map<number, { name: string; color?: string }>,
): PieBreakdownResult {
  let excludedCount = 0;
  const buckets = new Map<string, { value: number; count: number; color?: string }>();

  for (const tx of transactions) {
    if (tx.exclude_from_report) {
      excludedCount++;
      continue;
    }

    if (mode === 'pie_debit_cat' || mode === 'pie_credit_cat') {
      const expect = mode === 'pie_debit_cat' ? 'debit' : 'credit';
      if (tx.transaction_type !== expect) continue;
      const cInfo = tx.category_id ? categoryMap?.get(tx.category_id) : undefined;
      const key = cInfo ? cInfo.name : tx.category_id ? `Danh mục #${tx.category_id}` : 'Chưa phân loại';
      const cur = buckets.get(key) || {
        value: 0,
        count: 0,
        color: cInfo?.color || '#94a3b8',
      };
      cur.value += tx.amount;
      cur.count += 1;
      buckets.set(key, cur);
    } else if (mode === 'pie_debit_tag') {
      if (tx.transaction_type !== 'debit') continue;
      const primaryTag = tx.tags && tx.tags.length > 0 ? tx.tags[0] : null;
      const key = primaryTag ? primaryTag.name : 'Chưa gắn thẻ';
      const cur = buckets.get(key) || {
        value: 0,
        count: 0,
        color: primaryTag?.color || '#94a3b8',
      };
      cur.value += tx.amount;
      cur.count += 1;
      buckets.set(key, cur);
    } else if (mode === 'pie_credit_tag') {
      if (tx.transaction_type !== 'credit') continue;
      const primaryTag = tx.tags && tx.tags.length > 0 ? tx.tags[0] : null;
      const key = primaryTag ? primaryTag.name : 'Chưa gắn thẻ';
      const cur = buckets.get(key) || {
        value: 0,
        count: 0,
        color: primaryTag?.color || '#94a3b8',
      };
      cur.value += tx.amount;
      cur.count += 1;
      buckets.set(key, cur);
    } else if (mode === 'pie_bank') {
      const key = (tx.bank_name || tx.bank_code || 'Khác').trim();
      const cur = buckets.get(key) || { value: 0, count: 0 };
      cur.value += tx.amount;
      cur.count += 1;
      buckets.set(key, cur);
    } else if (mode === 'pie_wallet') {
      const wInfo = tx.wallet_id ? walletMap?.get(tx.wallet_id) : undefined;
      const key = wInfo ? wInfo.name : tx.wallet_id ? `Ví #${tx.wallet_id}` : 'Chưa gắn ví';
      const cur = buckets.get(key) || {
        value: 0,
        count: 0,
        color: wInfo?.color || (tx.wallet_id ? undefined : '#94a3b8'),
      };
      cur.value += tx.amount;
      cur.count += 1;
      buckets.set(key, cur);
    } else if (mode === 'pie_source') {
      const src = (tx.source || '').toLowerCase();
      const key =
        src === 'webhook'
          ? 'Điện thoại'
          : src === 'email'
            ? 'Email ngân hàng'
            : src === 'manual'
              ? 'Ghi thủ công'
              : src === 'csv'
                ? 'Nhập CSV'
                : 'Nguồn khác';
      const cur = buckets.get(key) || { value: 0, count: 0 };
      cur.value += tx.amount;
      cur.count += 1;
      buckets.set(key, cur);
    } else if (mode === 'pie_inout') {
      const key = tx.transaction_type === 'debit' ? 'Tiền ra (-)' : 'Tiền vào (+)';
      const color = tx.transaction_type === 'debit' ? '#ef4444' : '#10b981';
      const cur = buckets.get(key) || { value: 0, count: 0, color };
      cur.value += tx.amount;
      cur.count += 1;
      buckets.set(key, cur);
    }
  }

  const sorted = Array.from(buckets.entries())
    .map(([label, stats]) => ({ label, ...stats }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);

  const total = sorted.reduce((acc, item) => acc + item.value, 0);
  const count = sorted.reduce((acc, item) => acc + item.count, 0);

  if (sorted.length === 0 || total <= 0) {
    return { mode, total: 0, count: 0, excludedCount, slices: [] };
  }

  const head = sorted.slice(0, maxSlices);
  const tail = sorted.slice(maxSlices);
  if (tail.length > 0) {
    const otherVal = tail.reduce((acc, item) => acc + item.value, 0);
    const otherCount = tail.reduce((acc, item) => acc + item.count, 0);
    head.push({
      label: 'Khác',
      value: otherVal,
      count: otherCount,
      color: '#64748b',
    });
  }

  const slices: PieSlice[] = head.map((item, idx) => ({
    label: item.label,
    value: item.value,
    count: item.count,
    percent: Math.round((item.value / total) * 1000) / 10,
    color: item.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length],
  }));

  return { mode, total, count, excludedCount, slices };
}

export function buildDailyBarSeries(
  transactions: TransactionRecord[],
  dateKeys: string[],
): DailyBarSeriesResult {
  const map = new Map<string, DailyBarBucket>();
  for (const key of dateKeys) {
    map.set(key, {
      date: key,
      label: `${key.slice(8, 10)}/${key.slice(5, 7)}`,
      credit: 0,
      debit: 0,
      count: 0,
    });
  }

  let creditTotal = 0;
  let debitTotal = 0;
  let count = 0;
  let excludedCount = 0;

  for (const tx of transactions) {
    if (tx.exclude_from_report) {
      excludedCount++;
      continue;
    }
    const key = toVnDateKey(tx.transaction_date);
    if (!key) continue;
    let bucket = map.get(key);
    if (!bucket && dateKeys.length === 0) {
      bucket = {
        date: key,
        label: `${key.slice(8, 10)}/${key.slice(5, 7)}`,
        credit: 0,
        debit: 0,
        count: 0,
      };
      map.set(key, bucket);
    }
    if (!bucket) continue;
    if (tx.transaction_type === 'debit') {
      bucket.debit += tx.amount;
      debitTotal += tx.amount;
    } else {
      bucket.credit += tx.amount;
      creditTotal += tx.amount;
    }
    bucket.count += 1;
    count += 1;
  }

  const bars = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  return { creditTotal, debitTotal, count, excludedCount, bars };
}

export function buildMonthlyBarSeries(
  transactions: TransactionRecord[],
  year: string,
): DailyBarSeriesResult {
  const map = new Map<string, DailyBarBucket>();
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const key = `${year}-${mm}`;
    map.set(key, {
      date: key,
      label: `T${m}`,
      credit: 0,
      debit: 0,
      count: 0,
    });
  }

  let creditTotal = 0;
  let debitTotal = 0;
  let count = 0;
  let excludedCount = 0;

  for (const tx of transactions) {
    if (tx.exclude_from_report) {
      excludedCount++;
      continue;
    }
    const dayKey = toVnDateKey(tx.transaction_date);
    if (!dayKey || !dayKey.startsWith(`${year}-`)) continue;
    const monthKey = dayKey.slice(0, 7);
    const bucket = map.get(monthKey);
    if (!bucket) continue;
    if (tx.transaction_type === 'debit') {
      bucket.debit += tx.amount;
      debitTotal += tx.amount;
    } else {
      bucket.credit += tx.amount;
      creditTotal += tx.amount;
    }
    bucket.count += 1;
    count += 1;
  }

  const bars = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  return { creditTotal, debitTotal, count, excludedCount, bars };
}
export const CHART_BASE_WIDTH = 640;
export const CHART_BASE_HEIGHT = 360;
export const DEFAULT_CHART_IMAGE_SCALE = 2;

export const CHART_IMAGE_PRESETS = [
  { scale: 1, label: '1× Tiêu chuẩn', shortLabel: '1× (640p)' },
  { scale: 1.5, label: '1.5× Rõ nét', shortLabel: '1.5× (960p)' },
  { scale: 2, label: '2× HD (Khuyên dùng)', shortLabel: '2× HD' },
  { scale: 3, label: '3× Full HD', shortLabel: '3× FHD' },
  { scale: 4, label: '4× Siêu nét', shortLabel: '4× 2K' },
] as const;

export function normalizeChartImageScale(raw: unknown, fallback = DEFAULT_CHART_IMAGE_SCALE): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  const clamped = Math.min(4, Math.max(1, num));
  return Math.round(clamped * 100) / 100;
}

export function getChartImageDimensions(scale: unknown): { scale: number; width: number; height: number } {
  const s = normalizeChartImageScale(scale);
  return {
    scale: s,
    width: Math.round(CHART_BASE_WIDTH * s),
    height: Math.round(CHART_BASE_HEIGHT * s),
  };
}

export function parseChartImageQualityInput(raw: string): number | null {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/,/g, '.')
    .replace(/(?:px|x|×)$/i, '')
    .trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  // Values >= 320 are treated as pixel width (e.g., 1280 -> 2x, 1920 -> 3x)
  const scale = num >= 320 ? num / CHART_BASE_WIDTH : num;
  if (scale < 1 || scale > 4) return null;
  return Math.round(scale * 100) / 100;
}
