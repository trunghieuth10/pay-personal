const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Formats a date as DDMMYY in Vietnam timezone (Asia/Ho_Chi_Minh), e.g. 131226 for 13/12/2026. */
export function formatVietnamDdMmYy(dateInput?: string | Date | null): string {
  const date =
    dateInput instanceof Date
      ? dateInput
      : dateInput
        ? new Date(dateInput)
        : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).formatToParts(safeDate);
  const dd = parts.find((p) => p.type === 'day')?.value || '01';
  const mm = parts.find((p) => p.type === 'month')?.value || '01';
  const yy = parts.find((p) => p.type === 'year')?.value || '26';
  return `${dd}${mm}${yy}`;
}

function randomBase32Chars(length = 4): string {
  const out: string[] = [];
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      out.push(CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]);
    }
    return out.join('');
  }
  for (let i = 0; i < length; i++) {
    out.push(CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]);
  }
  return out.join('');
}

function deterministicBase32FromId(id: number, length = 4): string {
  let hash = (Math.abs(Math.floor(id)) * 2654435761) >>> 0;
  const out: string[] = [];
  for (let i = 0; i < length; i++) {
    out.push(CODE_ALPHABET[hash % CODE_ALPHABET.length]);
    hash = Math.floor(hash / CODE_ALPHABET.length) ^ ((hash * 31) >>> 5);
    hash = hash >>> 0;
  }
  return out.join('');
}

/**
 * Generates a gap-free, date-anchored display code using DDMMYY (2-digit day, month, year)
 * plus a short collision-resistant suffix, e.g. `GD131226-K7M4`.
 */
export function generateDisplayCode(prefix = 'GD', dateInput?: string | Date | null): string {
  const cleanPrefix =
    String(prefix || 'GD')
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase()
      .slice(0, 6) || 'GD';
  const ddmmyy = formatVietnamDdMmYy(dateInput);
  return `${cleanPrefix}${ddmmyy}-${randomBase32Chars(4)}`;
}

/**
 * Returns the stored `tx_code` when available, or deterministically derives a clean
 * DDMMYY-based code for legacy transactions so raw auto-increment IDs with gaps are not exposed.
 */
export function formatTransactionCode(tx: {
  id?: number | null;
  tx_code?: string | null;
  transaction_date?: string | null;
  created_at?: string | null;
}): string {
  const existing = (tx.tx_code || '').trim();
  if (existing) return existing;
  const ddmmyy = formatVietnamDdMmYy(tx.transaction_date || tx.created_at);
  const idNum = Number(tx.id || 0);
  if (Number.isFinite(idNum) && idNum > 0) {
    return `GD${ddmmyy}-${deterministicBase32FromId(idNum, 4)}`;
  }
  return `GD${ddmmyy}-0000`;
}
