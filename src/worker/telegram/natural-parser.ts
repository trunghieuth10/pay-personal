import { findBank } from '../../shared/banks';
import type { ParsedTransactionResult } from '../../shared/types';
import { matchSavedBankAccount, normalizeAccountNumber } from '../../shared/vietqr';

export function parseShorthandAmount(raw: string): number {
  const clean = raw.trim();
  if (!clean) return 0;
  const m = clean.match(
    /^([+-]?\s*\d+(?:[.,]\d{1,2})?)\s*(tr|triệu|trieu|k|nghin|ngàn)?$|^([+-]?\s*\d{1,3}(?:[.,]\d{3})+|\d{4,10})\s*(?:đ|₫|d|vnd|vnđ)?$/i,
  );
  if (!m) return 0;
  if (m[1] && m[2]) {
    const num = Number(m[1].replace(/\s+/g, '').replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.round(num * (m[2].toLowerCase().startsWith('tr') ? 1_000_000 : 1_000));
  }
  const digits = (m[3] || m[1] || '').replace(/[^0-9]/g, '');
  const val = Number.parseInt(digits, 10) || 0;
  return val > 0 && val <= 1_000_000_000_000 ? val : 0;
}

export function extractNaturalVnDateTime(text: string, nowMs = Date.now()): string | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const vnNow = new Date(nowMs + 7 * 3600 * 1000);
  let year = vnNow.getUTCFullYear();
  let month = vnNow.getUTCMonth() + 1;
  let day = vnNow.getUTCDate();
  const nowHour = vnNow.getUTCHours();
  const nowMinute = vnNow.getUTCMinutes();

  let explicitDate = false;
  if (/\bh[oô]m\s+qua\b/i.test(clean)) {
    const prev = new Date(vnNow.getTime() - 86400 * 1000);
    year = prev.getUTCFullYear();
    month = prev.getUTCMonth() + 1;
    day = prev.getUTCDate();
    explicitDate = true;
  } else if (/\bh[oô]m\s+kia\b/i.test(clean)) {
    const prev = new Date(vnNow.getTime() - 2 * 86400 * 1000);
    year = prev.getUTCFullYear();
    month = prev.getUTCMonth() + 1;
    day = prev.getUTCDate();
    explicitDate = true;
  } else {
    const dateMatch = clean.match(/(?:ng[aà]y\s+)?(?<!\d)(\d{1,2})[/-](\d{1,2})(?:[/-](20\d{2}))?(?!\d)/i);
    if (dateMatch) {
      const d = Number(dateMatch[1]);
      const m = Number(dateMatch[2]);
      if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
        day = d;
        month = m;
        if (dateMatch[3]) year = Number(dateMatch[3]);
        explicitDate = true;
      }
    }
  }

  const timeMatch = clean.match(
    /(?:l[uú]c\s*)?(?<!\d)(\d{1,2})(?:\s*[h:]\s*(\d{1,2})|\s*h(?![a-zA-Z0-9]))(?:\s*(s[aá]ng|tr[uư]a|chi[eề]u|t[oố]i|[đd][eê]m|am|pm))?(?!\d)/i,
  );
  if (!timeMatch) {
    if (!explicitDate) return null;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T00:00:00+07:00`;
  }

  let hour = Number(timeMatch[1]);
  const minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
  const period = (timeMatch[3] || '').toLowerCase();

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

  if (/^(?:chi[eề]u|t[oố]i|[đd][eê]m|pm)$/.test(period)) {
    if (hour < 12) hour += 12;
  } else if (/^tr[uư]a$/.test(period)) {
    if (hour >= 1 && hour <= 11) hour += 12;
  } else if (/^(?:s[aá]ng|am)$/.test(period)) {
    if (hour === 12) hour = 0;
  }

  if (!explicitDate && (hour > nowHour || (hour === nowHour && minute > nowMinute + 5))) {
    const prev = new Date(Date.UTC(year, month - 1, day) - 86400 * 1000);
    year = prev.getUTCFullYear();
    month = prev.getUTCMonth() + 1;
    day = prev.getUTCDate();
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+07:00`;
}

const QUICK_BANK_TOKEN_RE =
  /\b(vietcombank|vcb|techcombank|tcb|mbbank|mbb|mb|acb|bidv|vietinbank|vtb|tpbank|tpb|vpbank|vpb|sacombank|stb|vib|hdbank|hdb|msb|ocb|shb|seabank|cake|timo|momo|zalopay|vnpay|agribank|vikki)\b/i;

function foldForAccountMatch(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

export function parseQuickNaturalExpense(
  text: string,
  nowMs = Date.now(),
  savedAccounts: Array<{
    bank_code: string;
    bank_name?: string | null;
    account_number: string;
    account_holder?: string | null;
    aliases?: string[];
    is_saved?: boolean;
    is_default?: boolean;
  }> = [],
): ParsedTransactionResult | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 300) return null;

  const amtMatch = clean.match(
    /([+-]?\s*\d+(?:[.,]\d{1,2})?)\s*(tr|triệu|trieu|k|nghin|ngàn)\b|([+-]?\s*\d{1,3}(?:[.,]\d{3})+|\d{4,10})\s*(?:đ|₫|d|vnd|vnđ)?\b/i,
  );
  if (!amtMatch) return null;

  let amount = 0;
  const matchedToken = amtMatch[0];
  if (amtMatch[1] && amtMatch[2]) {
    const num = Number(amtMatch[1].replace(/\s+/g, '').replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) return null;
    const unit = amtMatch[2].toLowerCase();
    amount = Math.round(num * (unit.startsWith('tr') ? 1_000_000 : 1_000));
  } else if (amtMatch[3]) {
    const digits = amtMatch[3].replace(/[^0-9]/g, '');
    amount = Number.parseInt(digits, 10) || 0;
  }
  if (amount <= 0 || amount > 1_000_000_000_000) return null;

  const isCredit =
    /(?:^\s*\+|\b(?:thu|nhận|nhan|lương|luong|cọc|coc|hoàn|hoan|nạp|nap|bán|ban|khách chuyển|khach chuyen)\b)/i.test(
      clean,
    );
  const desc = clean.replace(matchedToken, '').replace(/\s+/g, ' ').trim() || clean;

  let bankCode = 'CASH';
  let bankName = 'Ghi nhanh Telegram';
  let accountNumber: string | null = null;

  const isExplicitCash = /\b(?:tiền\s+mặt|tien\s+mat|cash)\b/i.test(desc);
  if (!isExplicitCash) {
    const stkMatch = desc.match(/(?:\b(?:stk|tk)\s*|\*)(\d{3,16})\b/i);
    const hintedDigits = stkMatch?.[1] || null;
    const bankMatch = desc.match(QUICK_BANK_TOKEN_RE);
    const matchedBank = bankMatch ? findBank(bankMatch[1]) : undefined;

    // 1. Match known account nicknames or full account numbers (handles spaced/accented names like "tu tk vi ca nhan" -> "ViCaNhan", "quy nhom" -> "QuỹNhóm")
    const compactDesc = foldForAccountMatch(desc).replace(/[^a-z0-9]/g, '');
    let matchedKnown: (typeof savedAccounts)[number] | null = null;
    if (savedAccounts.length > 0) {
      const candidates = savedAccounts
        .map((acc) => {
          const accNorm = normalizeAccountNumber(acc.account_number);
          const accCompact = foldForAccountMatch(accNorm).replace(/[^a-z0-9]/g, '');
          const holderCompact = acc.account_holder
            ? foldForAccountMatch(acc.account_holder).replace(/[^a-z0-9]/g, '')
            : '';
          let score = 0;
          if (accCompact.length >= 3 && !/^\d+$/.test(accCompact) && compactDesc.includes(accCompact)) {
            score = Math.max(score, accCompact.length + 10);
          } else if (accNorm.length >= 5 && /^\d+$/.test(accNorm) && compactDesc.includes(accNorm)) {
            score = Math.max(score, accNorm.length + 10);
          } else if (hintedDigits && accNorm.endsWith(hintedDigits)) {
            score = Math.max(score, hintedDigits.length + 5);
          }
          if (holderCompact.length >= 4 && compactDesc.includes(holderCompact)) {
            score = Math.max(score, holderCompact.length);
          }
          for (const alias of acc.aliases || []) {
            const aliasCompact = foldForAccountMatch(alias).replace(/[^a-z0-9]/g, '');
            if (aliasCompact.length >= 2 && compactDesc.includes(aliasCompact)) {
              score = Math.max(score, aliasCompact.length + 12);
            }
          }
          if (score > 0 && matchedBank && acc.bank_code.toUpperCase() === matchedBank.code.toUpperCase()) {
            score += 20;
          }
          if (score > 0 && acc.is_saved) score += 2;
          if (score > 0 && acc.is_default) score += 1;
          return { acc, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);

      if (candidates.length > 0) {
        matchedKnown = candidates[0].acc;
      }
    }

    if (matchedKnown) {
      bankCode = matchedKnown.bank_code.toUpperCase();
      bankName = matchedKnown.bank_name || findBank(bankCode)?.shortName || bankCode;
      accountNumber = normalizeAccountNumber(matchedKnown.account_number);
    } else if (matchedBank) {
      bankCode = matchedBank.code;
      bankName = matchedBank.shortName;
      const saved = matchSavedBankAccount(bankCode, hintedDigits, savedAccounts);
      if (saved) {
        accountNumber = normalizeAccountNumber(saved.account_number);
        if (saved.bank_name) bankName = saved.bank_name;
      } else if (hintedDigits) {
        accountNumber = hintedDigits;
      }
    }
  }

  return {
    is_transaction: true,
    amount,
    bank_code: bankCode,
    bank_name: bankName,
    account_number: accountNumber,
    sender_name: null,
    transaction_type: isCredit ? 'credit' : 'debit',
    transaction_date: extractNaturalVnDateTime(clean, nowMs) || new Date(nowMs).toISOString(),
    description: desc.slice(0, 220),
    reference_code: null,
    order_id: null,
    balance_after: null,
    sender_account: null,
    sender_bank: null,
    raw_fields: {},
  };
}
