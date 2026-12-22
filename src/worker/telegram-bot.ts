import { getCategoryBudgetSummary, getCategoryReport, listCategories, setTransactionCategory } from './categories-db';
import {
  ALL_TELEGRAM_MENU_LABELS,
  buildTelegramQuickReplyMarkup,
  DEFAULT_TELEGRAM_MENU_BUTTONS,
  normalizeTelegramMenuButtons,
  normalizeTelegramMenuColumns,
  TELEGRAM_MENU_ITEMS,
  TELEGRAM_MENU_PRESETS,
  type TelegramMenuButtonId,
} from '../shared/telegram-menu';
import { findBank } from '../shared/banks';
import type { AppSettings, ParsedTransactionResult, PaymentLinkRecord, SavingsBookVisionExtraction, TransactionRecord, TransactionTagRecord } from '../shared/types';
import {
  buildDailyBarSeries,
  buildMonthlyBarSeries,
  buildPieBreakdown,
  buildPortfolioPieBreakdown,
  getChartImageDimensions,
  isPortfolioPieMode,
  normalizeChartImageScale,
  parseChartImageQualityInput,
  type PortfolioChartSnapshot,
  type ReportChartMode,
  type ReportChartPeriod,
} from '../shared/report-charts';
import { isCreditCardRepaymentText } from '../shared/credit-cards';
import { shouldAutoExcludeFromReport } from '../shared/report-exclude';
import { renderBarChartPng, renderPieChartPng } from './chart-png';
import { formatVND, generateVietQRPayload, matchSavedBankAccount, normalizeAccountNumber } from '../shared/vietqr';
import { classifyWithWorkersAi, isAiRuntimeAvailable } from './ai-classifier';
import { generateRandomSecret } from './crypto';
import {
  cancelPaymentLink,
  createPaymentLink,
  createTransactionTag,
  deleteInboundEvent,
  deleteTransactionTag,
  deleteTransactionsByIds,
  ensureSchema,
  exportFullBackup,
  exportTransactionsCsv,
  getDashboardSummary,
  getSettings,
  createManualTransaction,
  getTransactionDetail,
  getTransactionReportSummary,
  advanceCreditCardInstallment,
  createCreditCardInstallment,
  invalidateBankAccountsCache,
  listBankAccounts,
  listCreditCardSummaries,
  repayCreditCard,
  convertTransactionToCreditCardRepayment,
  deleteBankAccountWithOptions,
  listKnownAccounts,
  listInboundEvents,
  listPaymentLinks,
  listTransactions,
  sanitizeStoredImageDataUrl,
  addDebtPayment,
  createDebt,
  deleteDebt,
  exportDebtsCsv,
  getDebtById,
  listDebts,
  updateDebt,
  listTransactionTags,
  setTransactionTags,
  updateSettings,
  updateTransaction,
} from './db';
import {
  buildTransactionInlineKeyboard,
  escapeHtml,
  formatTransactionAlertHtml,
  formatVietnamSqlDateTime,
  resolveTransactionChannelContext,
  resolveTransactionChannelPresentation,
  parseTelegramChatIds,
  retryTransactionDeliveries,
  sendTelegramDocument,
  sendTelegramMessage,
  sendTelegramPhoto,
  telegramApiCall,
} from './dispatcher';
import type { Env } from './env';
import { parseBankNotification } from './parser';
import { reparseInboundEventWithAi } from './pipeline';
import { renderVietQrPng } from './qr-png';
import { s3ListBackupObjects, s3PutBackupObject } from './s3-backup';
import { bytesToBase64 } from '../shared/halftone';
import { extractReceiptTransactionWithVision, extractSavingsBookWithVision, matchesImageMagicBytes, type TelegramReceiptExtraction } from './vision';
import { normalizeViSearchText } from '../shared/precious-assets';
import { convertTransactionToPreciousHolding, createPreciousHolding, getPreciousHoldingByTransactionId, listPreciousOverview, sendPreciousTelegramAlertIfDue, syncPreciousMarketPrices } from './precious';
import { listWalletsOverview } from './wallets-db';
import { createSavingsBook, getSavingsBookSummaryLite, listSavingsOverview, settleSavingsBook } from './savings-db';

export const TELEGRAM_BOT_COMMANDS = [
  { command: 'start', description: 'Khởi động bot & mở bảng điều khiển' },
  { command: 'menu', description: 'Mở bảng điều khiển & bàn phím tắt' },
  { command: 'taisan', description: 'Tổng quan tài sản ròng & số dư (/assets, /balance)' },
  { command: 'vi', description: 'Ví tiền & Ví điện tử (/wallets)' },
  { command: 'tietkiem', description: 'Sổ tiết kiệm & đáo hạn (/savings)' },
  { command: 'ghinhanh', description: 'Ghi thu / chi chọn tài khoản (/add)' },
  { command: 'scan', description: 'Quét hoá đơn từ ảnh (/hoadon, /bill)' },
  { command: 'chi', description: 'Quét ảnh hoá đơn & ép loại Chi tiền' },
  { command: 'thu', description: 'Quét ảnh hoá đơn & ép loại Thu tiền' },
  { command: 'ganday', description: 'Xem các giao dịch gần nhất (/recent)' },
  { command: 'tim', description: 'Tìm giao dịch (/tim hoặc /search từ khoá)' },
  { command: 'gd', description: 'Xem / sửa giao dịch (/gd hoặc /tx 12)' },
  { command: 'sua', description: 'Sửa GD (/sua hoặc /edit 12 200k | Nội dung)' },
  { command: 'ghichu', description: 'Thêm / sửa ghi chú GD (/note 12 nội dung)' },
  { command: 'homnay', description: 'Báo cáo thu chi hôm nay (/today)' },
  { command: 'thang', description: 'Báo cáo thu chi tháng này (/month)' },
  { command: 'nam', description: 'Báo cáo thu chi năm nay (/year)' },
  { command: 'bieudo', description: 'Biểu đồ tròn & cột (/chart)' },
  { command: 'the', description: 'Thẻ tín dụng, sao kê & trả nợ (/cards)' },
  { command: 'vang', description: 'Sổ Vàng, Bạc, Ngoại tệ & báo giá (/gold)' },
  { command: 'tag', description: 'Lọc giao dịch theo thẻ phân loại (/tags)' },
  { command: 'taothe', description: 'Tạo thẻ phân loại (/newtag Ăn uống)' },
  { command: 'no', description: 'Quản lý Vay / Nợ & công nợ (/debts)' },
  { command: 'qr', description: 'Tạo ảnh VietQR (/qr 150k Don A)' },
  { command: 'link', description: 'Tạo hoặc xem link thanh toán (/paylink)' },
  { command: 'hopthu', description: 'Xem Hộp thư đến (/inbox)' },
  { command: 'spam', description: 'Xem thư bị lọc Spam' },
  { command: 'xuat', description: 'Xuất file CSV (/export)' },
  { command: 'caidat', description: 'Cài đặt hệ thống & sao lưu (/settings)' },
  { command: 'members', description: 'Thành viên nhóm & cấp quyền' },
  { command: 'id', description: 'Xem User ID & Chat ID của bạn' },
  { command: 'cancel', description: 'Huỷ thao tác đang nhập' },
  { command: 'help', description: 'Hướng dẫn ghi thu chi & lệnh bot' },
];

export const QUICK_REPLY_KEYBOARD = buildTelegramQuickReplyMarkup(DEFAULT_TELEGRAM_MENU_BUTTONS, 3);

export function getQuickReplyKeyboard(settings?: Pick<AppSettings, 'telegram_menu_buttons' | 'telegram_menu_columns'> | null) {
  return buildTelegramQuickReplyMarkup(
    normalizeTelegramMenuButtons(settings?.telegram_menu_buttons),
    normalizeTelegramMenuColumns(settings?.telegram_menu_columns),
  );
}

export const QUICK_MENU_LABELS = ALL_TELEGRAM_MENU_LABELS;

interface PendingBotAction {
  action: 'edit_tx' | 'edit_note' | 'add_tag' | 'add_bank' | 'add_user' | 'lookup_user' | 'create_qr' | 'search_tx' | 'create_tag' | 'view_tx' | 'edit_tx_cmd' | 'create_debt' | 'pay_debt' | 'create_tx' | 'cc_repay' | 'cc_create' | 'cc_new_inst' | 'precious_add' | 'chart_scale';
  tx_id?: number;
  debt_id?: number;
  card_id?: number;
  precious_asset_type?: 'gold' | 'silver' | 'fx';
  precious_quote_code?: string;
  tx_type?: 'debit' | 'credit';
  bank_code?: string;
  bank_name?: string;
  account_number?: string | null;
  prompt_msg_id?: number;
  source_msg_id?: number;
  created_at: number;
}

const PENDING_TTL_MS = 15 * 60 * 1000;

async function getSettingValue(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ? LIMIT 1')
    .bind(key)
    .first<{ value: string }>();
  return row ? String(row.value) : null;
}

async function setSettingValue(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    )
    .bind(key, value, new Date().toISOString())
    .run();
}

async function deleteSettingValue(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
}

async function getPendingAction(
  db: D1Database,
  chatId: string,
  fromId: string,
): Promise<PendingBotAction | null> {
  const raw = await getSettingValue(db, `tg_pending:${chatId}:${fromId}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingBotAction;
    if (!parsed || !parsed.action || Date.now() - Number(parsed.created_at || 0) > PENDING_TTL_MS) {
      await deleteSettingValue(db, `tg_pending:${chatId}:${fromId}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function setPendingAction(
  db: D1Database,
  chatId: string,
  fromId: string,
  token: string,
  action: PendingBotAction,
): Promise<void> {
  const prev = await getPendingAction(db, chatId, fromId);
  if (prev?.prompt_msg_id) {
    await telegramApiCall(token, 'deleteMessage', {
      chat_id: chatId,
      message_id: prev.prompt_msg_id,
    }).catch(() => {});
  }
  await setSettingValue(db, `tg_pending:${chatId}:${fromId}`, JSON.stringify(action));
}

async function clearPendingAction(
  db: D1Database,
  chatId: string,
  fromId: string,
  token?: string,
  promptMsgId?: number,
): Promise<void> {
  await deleteSettingValue(db, `tg_pending:${chatId}:${fromId}`);
  if (token && promptMsgId) {
    await telegramApiCall(token, 'deleteMessage', {
      chat_id: chatId,
      message_id: promptMsgId,
    }).catch(() => {});
  }
}

async function sendMenuAndReplaceOld(
  db: D1Database,
  token: string,
  chatId: string,
  category: string,
  htmlText: string,
  extra?: { reply_markup?: unknown },
): Promise<{ ok: boolean; message_id?: number }> {
  const key = `tg_menu:${chatId}:${category}`;
  const oldRaw = await getSettingValue(db, key);
  const oldMsgId = oldRaw ? Number(oldRaw) : 0;

  let sent = await sendTelegramMessage(token, chatId, htmlText, extra);
  if (!sent.ok && extra?.reply_markup) {
    console.warn('[finmark] sendMenuAndReplaceOld with reply_markup failed, retrying plain:', sent.description);
    sent = await sendTelegramMessage(token, chatId, htmlText);
  }
  if (sent.ok && sent.message_id) {
    if (Number.isInteger(oldMsgId) && oldMsgId > 0 && oldMsgId !== sent.message_id) {
      await telegramApiCall(token, 'deleteMessage', {
        chat_id: chatId,
        message_id: oldMsgId,
      }).catch(() => {});
    }
    await setSettingValue(db, key, String(sent.message_id));
  }
  return sent;
}

function vnDateStr(daysOffset = 0): string {
  const d = new Date(Date.now() + daysOffset * 86400 * 1000 + 7 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

function vnMonthStartStr(): string {
  return `${vnDateStr(0).slice(0, 7)}-01`;
}

function vnYearStartStr(): string {
  return `${vnDateStr(0).slice(0, 4)}-01-01`;
}

function isAuthorizedTelegramActor(
  settings: AppSettings,
  fromId: string,
  _chatId: string,
): boolean {
  if (!fromId) return false;
  const allowed = (settings.telegram_allowed_users || []).map((s) => s.trim()).filter(Boolean);
  if (allowed.length > 0) {
    return allowed.includes(fromId);
  }
  const recipients = parseTelegramChatIds(settings.telegram_chat_id);
  return recipients.includes(fromId);
}

function isTelegramAdminActor(settings: AppSettings, fromId: string): boolean {
  if (!fromId) return false;
  const allowed = (settings.telegram_allowed_users || []).map((s) => s.trim()).filter(Boolean);
  if (allowed.length > 0) {
    return allowed.includes(fromId);
  }
  const recipients = parseTelegramChatIds(settings.telegram_chat_id);
  return recipients.includes(fromId);
}

function parseShorthandAmount(raw: string): number {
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

type DebtBotFilter = 'active' | 'lend' | 'borrow' | 'overdue';

async function buildDebtListMessage(
  db: D1Database,
  filter: DebtBotFilter = 'active',
  origin = '',
): Promise<{ text: string; reply_markup: unknown }> {
  const { items, summary } = await listDebts(db, {
    direction: filter === 'lend' || filter === 'borrow' ? filter : undefined,
    status: filter === 'overdue' ? 'overdue' : 'active',
  });
  const lines = [
    '📒 <b>QUẢN LÝ SỔ VAY / NỢ</b>',
    '',
    `↗️ Đang cho vay (Phải thu): <b>${formatVND(summary.total_lend_remaining)}</b> (${summary.open_lend_count} khoản)`,
    `↙️ Đang đi vay (Phải trả): <b>${formatVND(summary.total_borrow_remaining)}</b> (${summary.open_borrow_count} khoản)`,
    `⚖️ Cân đối ròng: <b>${summary.net_balance >= 0 ? '+' : ''}${formatVND(summary.net_balance)}</b>`,
    `⏰ Quá hạn: <b>${summary.overdue_count}</b> · Sắp hạn (7 ngày): <b>${summary.due_soon_count}</b>`,
  ];

  const shown = items.slice(0, 6);
  if (shown.length > 0) {
    lines.push('', '<b>Danh sách (bấm nút bên dưới để thao tác):</b>');
    for (const d of shown) {
      const icon = d.direction === 'lend' ? '↗️' : '↙️';
      const due = d.due_date ? ` · Hạn ${d.due_date}` : '';
      const warn = d.is_overdue ? ' ⚠️<i>Quá hạn</i>' : d.is_due_soon ? ' ⏳<i>Sắp hạn</i>' : '';
      lines.push(`${icon} <b>${escapeHtml(d.counterparty_name)}</b> — ${escapeHtml(d.title)}: <b>${formatVND(d.remaining_amount)}</b>${due}${warn}`);
    }
    if (items.length > 6) {
      lines.push(`<i>...và ${items.length - 6} khoản khác.</i>`);
    }
  } else {
    lines.push('', '<i>Không có khoản vay/nợ nào khớp bộ lọc.</i>');
  }

  const itemRows: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>> = [];
  for (let i = 0; i < shown.length; i += 2) {
    const row = shown.slice(i, i + 2).map((d) => ({
      text: `${d.direction === 'lend' ? '↗️' : '↙️'} ${d.counterparty_name.slice(0, 16)}`,
      callback_data: `debt:view:${d.id}`,
    }));
    itemRows.push(row);
  }

  const keyboard: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>> = [
    [
      { text: filter === 'active' ? '✅ Đang mở' : 'Đang mở', callback_data: 'debt:list:active' },
      { text: filter === 'lend' ? '✅ Cho vay' : 'Cho vay', callback_data: 'debt:list:lend' },
    ],
    [
      { text: filter === 'borrow' ? '✅ Đi vay' : 'Đi vay', callback_data: 'debt:list:borrow' },
      { text: filter === 'overdue' ? '✅ Quá hạn' : 'Quá hạn', callback_data: 'debt:list:overdue' },
    ],
    ...itemRows,
    [
      { text: '➕ Tạo khoản mới', callback_data: 'debt:new' },
      { text: '📊 Biểu đồ', callback_data: 'debt:chart' },
      { text: '📤 Xuất CSV', callback_data: 'debt:csv' },
    ],
    [
      { text: '⬅️ Tài sản', callback_data: 'fin:portfolio' },
      ...(origin.startsWith('https://')
        ? [{ text: '🌐 Mở Web', web_app: { url: `${origin}/#debts` } }]
        : []),
      { text: '❌ Đóng', callback_data: 'ui:close' },
    ],
  ];

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

async function buildDebtDetailMessage(
  db: D1Database,
  debtId: number,
): Promise<{ text: string; reply_markup: unknown } | null> {
  const d = await getDebtById(db, debtId);
  if (!d) return null;

  const statusText: Record<string, string> = {
    open: d.is_overdue ? '⚠️ Quá hạn' : d.is_due_soon ? '⏳ Sắp đến hạn' : 'Đang mở',
    partial: d.is_overdue ? '⚠️ Trả 1 phần (Quá hạn)' : '🔄 Trả 1 phần',
    settled: '✅ Đã tất toán',
    cancelled: '🚫 Đã huỷ',
  };

  const lines = [
    `${d.direction === 'lend' ? '↗️ <b>CHO VAY (PHẢI THU)</b>' : '↙️ <b>ĐI VAY (PHẢI TRẢ)</b>'}`,
    `👤 Đối tác: <b>${escapeHtml(d.counterparty_name)}</b>${d.counterparty_phone ? ` (${escapeHtml(d.counterparty_phone)})` : ''}`,
    `📝 Nội dung: ${escapeHtml(d.title)}`,
    `💵 Tiền gốc: <b>${formatVND(d.principal_amount)}</b>`,
    `✅ Đã ${d.direction === 'lend' ? 'thu' : 'trả'}: <b>${formatVND(d.paid_amount)}</b>`,
    `⏳ Còn lại: <b>${formatVND(d.remaining_amount)}</b>`,
    `📌 Trạng thái: <b>${statusText[d.status] || d.status}</b>`,
    `📅 Ngày lập: <code>${d.started_at}</code>${d.due_date ? ` · Hạn trả: <code>${d.due_date}</code>` : ''}`,
  ];
  if (d.interest_rate > 0) lines.push(`📈 Lãi suất: <b>${d.interest_rate}%/năm</b>`);
  if (d.note) lines.push(`🗒️ Ghi chú: <i>${escapeHtml(d.note)}</i>`);

  if (d.payments && d.payments.length > 0) {
    lines.push('', '<b>Lịch sử thanh toán gần đây:</b>');
    for (const pm of d.payments.slice(0, 5)) {
      lines.push(`• <code>${pm.paid_at}</code>: <b>${formatVND(pm.amount)}</b>${pm.note ? ` (${escapeHtml(pm.note)})` : ''}`);
    }
  }

  const isActive = d.status === 'open' || d.status === 'partial';
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  if (isActive) {
    rows.push([
      { text: '✅ Tất toán (+Sổ GD)', callback_data: `debt:settle_tx:${d.id}` },
      { text: '💵 Nhập trả/thu', callback_data: `debt:pay:${d.id}` },
    ]);
    rows.push([
      { text: '✅ Tất toán (chỉ sổ nợ)', callback_data: `debt:settle:${d.id}` },
    ]);
  }
  rows.push([
    { text: d.status === 'cancelled' ? '♻️ Mở lại' : '🚫 Huỷ khoản', callback_data: `debt:togglecancel:${d.id}` },
    { text: '🗑️ Xoá khoản', callback_data: `debt:del:${d.id}` },
  ]);
  rows.push([
    { text: '⬅️ Danh sách Vay/Nợ', callback_data: 'debt:list:active' },
    { text: '❌ Đóng', callback_data: 'ui:close' },
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

async function buildDebtChartPayload(db: D1Database, env?: Env): Promise<{ png: Uint8Array; caption: string; reply_markup: unknown }> {
  const [{ summary }, settings] = await Promise.all([listDebts(db), getSettings(db, env ?? ({} as Env))]);
  const lendPaid = Math.max(0, summary.total_lend_principal - summary.total_lend_remaining);
  const borrowPaid = Math.max(0, summary.total_borrow_principal - summary.total_borrow_remaining);
  const slices = [
    { label: 'Phải thu (Cho vay)', value: summary.total_lend_remaining, count: summary.open_lend_count, color: '#10b981' },
    { label: 'Phải trả (Đi vay)', value: summary.total_borrow_remaining, count: summary.open_borrow_count, color: '#ef4444' },
    { label: 'Đã thu/trả xong', value: lendPaid + borrowPaid, count: summary.settled_count, color: '#3b82f6' },
  ].filter((s) => s.value > 0);

  if (slices.length === 0) {
    slices.push({ label: 'Chưa có công nợ', value: 1, count: 0, color: '#94a3b8' });
  }

  const total = slices.reduce((acc, s) => acc + s.value, 0) || 1;
  const normalizedSlices = slices.map((s) => ({
    ...s,
    percent: Math.round((s.value / total) * 100),
  }));

  const png = renderPieChartPng({
    title: 'TONG QUAN CONG NO VAY / CHO VAY',
    subtitle: `Phai thu: ${formatVND(summary.total_lend_remaining)} | Phai tra: ${formatVND(summary.total_borrow_remaining)}`,
    totalLabel: 'Can doi rong',
    slices: normalizedSlices,
    scale: settings.chart_image_scale,
  });

  const caption = [
    '📊 <b>BIỂU ĐỒ BÁO CÁO VAY / NỢ</b>',
    `↗️ Phải thu: <b>${formatVND(summary.total_lend_remaining)}</b>`,
    `↙️ Phải trả: <b>${formatVND(summary.total_borrow_remaining)}</b>`,
    `⚖️ Cân đối ròng: <b>${summary.net_balance >= 0 ? '+' : ''}${formatVND(summary.net_balance)}</b>`,
    `⏰ Quá hạn: <b>${summary.overdue_count}</b> · Đã tất toán: <b>${summary.settled_count}</b>`,
  ].join('\n');

  return {
    png,
    caption,
    reply_markup: {
      inline_keyboard: [
        [
          { text: '⬅️ Sổ Vay / Nợ', callback_data: 'debt:list:active' },
          { text: '📤 Xuất CSV', callback_data: 'debt:csv' },
        ],
      ],
    },
  };
}


type PreciousBotView = 'portfolio' | 'holdings' | 'gold' | 'silver' | 'fx' | 'world' | 'schedule';

function formatPreciousScheduleLabel(s: AppSettings): string {
  const hh = String(s.precious_telegram_hour ?? 8).padStart(2, '0');
  const mm = String(s.precious_telegram_minute ?? 0).padStart(2, '0');
  const weekdays = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  switch (s.precious_telegram_schedule_mode) {
    case 'hourly':
      return `Mỗi giờ lúc :${mm} (${s.precious_telegram_start_hour}h–${s.precious_telegram_end_hour}h)`;
    case 'daily':
      return `Mỗi ngày lúc ${hh}:${mm}`;
    case 'weekly':
      return `Mỗi tuần ${weekdays[s.precious_telegram_weekday ?? 1] || 'Thứ 2'} lúc ${hh}:${mm}`;
    case 'monthly':
      return `Mỗi tháng ngày ${s.precious_telegram_monthday ?? 1} lúc ${hh}:${mm}`;
    default:
      return `Mỗi ${s.precious_telegram_interval_minutes} phút (${s.precious_telegram_start_hour}h–${s.precious_telegram_end_hour}h)`;
  }
}

function buildPreciousWebButton(origin: string): Record<string, unknown> {
  const targetUrl = `${origin}/#precious`;
  return origin.startsWith('https://')
    ? { text: '🌐 Mở Sổ Vàng & Bạc', web_app: { url: targetUrl } }
    : { text: '🌐 Mở Sổ Vàng & Bạc', url: targetUrl };
}

async function buildPreciousBotMessage(
  db: D1Database,
  env: Env,
  origin: string,
  view: PreciousBotView = 'portfolio',
  searchQuery?: string,
): Promise<{ text: string; reply_markup: { inline_keyboard: Array<Array<Record<string, unknown>>> } }> {
  const [overview, settings] = await Promise.all([
    listPreciousOverview(db, env),
    getSettings(db, env),
  ]);

  const erroredCount = overview.quotes.filter((q) => q.sync_status === 'error').length;
  const lines: string[] = [];
  const cleanQuery = (searchQuery || '').trim();

  if (cleanQuery) {
    const qNorm = normalizeViSearchText(cleanQuery);
    const matched = overview.quotes
      .filter((q) => {
        const hay = normalizeViSearchText(`${q.name} ${q.code} ${q.source_name || ''}`);
        return hay.includes(qNorm);
      })
      .slice(0, 15);
    lines.push(`🔍 <b>TÌM GIÁ VÀNG · BẠC · NGOẠI TỆ: "${escapeHtml(cleanQuery)}"</b>`, '');
    if (matched.length === 0) {
      lines.push('<i>Không tìm thấy mã giá nào khớp từ khoá. Thử /vang sjc, /vang doji, /vang pnj, /vang usd...</i>');
    } else {
      for (const q of matched) {
        const isWorld = q.unit === 'USD/oz' || q.unit === 'điểm';
        const buyStr = isWorld ? q.buy_price.toFixed(2) : `${Math.round(q.buy_price).toLocaleString('vi-VN')}đ`;
        const sellStr = isWorld ? q.sell_price.toFixed(2) : `${Math.round(q.sell_price).toLocaleString('vi-VN')}đ`;
        const errTag = q.sync_status === 'error' ? ' ⚠️' : '';
        if (isWorld) {
          lines.push(`• <b>${escapeHtml(q.name)}</b>: <code>${sellStr}</code> ${escapeHtml(q.unit)}${errTag}`);
        } else {
          const spread = q.sell_price > 0 && q.buy_price > 0 ? Math.round(q.sell_price - q.buy_price) : 0;
          const spreadNote = spread > 0 ? ` (chênh ${spread.toLocaleString('vi-VN')}đ)` : '';
          lines.push(
            `• <b>${escapeHtml(q.name)}</b> (/${escapeHtml(q.unit)}): Mua <code>${buyStr}</code> · Bán <code>${sellStr}</code>${spreadNote}${errTag}`,
          );
        }
      }
    }
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            { text: '💼 Sổ tích lũy', callback_data: 'precious:view:portfolio' },
            { text: '🔄 Cập nhật giá', callback_data: 'precious:refresh' },
          ],
          [buildPreciousWebButton(origin), { text: '❌ Đóng', callback_data: 'ui:close' }],
        ],
      },
    };
  }

  if (view === 'schedule') {
    const curPct = Number(settings.precious_telegram_min_change_pct || 0);
    lines.push('⏰ <b>CẤU HÌNH BÁO GIÁ TELEGRAM</b>', '');
    lines.push(`• Trạng thái: <b>${settings.precious_telegram_enabled ? '🟢 Đang BẬT' : '⚪ Đang TẮT'}</b>`);
    lines.push(`• Lịch gửi: <b>${escapeHtml(formatPreciousScheduleLabel(settings))}</b>`);
    lines.push(`• Ngưỡng biến động tối thiểu: <b>${curPct}%</b>`);
    lines.push(`• Cron cập nhật giá: <b>${settings.precious_cron_minutes} phút/lần</b>`);
    if (Array.isArray(settings.precious_telegram_quote_codes) && settings.precious_telegram_quote_codes.length > 0) {
      lines.push(`• Số mã theo dõi trong bản tin: <b>${settings.precious_telegram_quote_codes.length} mã</b> (chỉnh thứ tự trên Web)`);
    }
    if (settings.precious_telegram_last_sent_at) {
      lines.push(`• Gửi gần nhất: <code>${escapeHtml(settings.precious_telegram_last_sent_at.slice(0, 19).replace('T', ' '))}</code>`);
    }
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: settings.precious_telegram_enabled ? '🔕 Tắt báo giá' : '🔔 Bật báo giá',
              callback_data: 'precious:toggle',
            },
            { text: '📤 Gửi test ngay', callback_data: 'precious:test' },
          ],
          [
            { text: '⏱️ Mỗi X phút', callback_data: 'precious:mode:interval' },
            { text: '🕐 Mỗi giờ', callback_data: 'precious:mode:hourly' },
          ],
          [
            { text: '📅 Mỗi ngày 08:00', callback_data: 'precious:mode:daily' },
            { text: '📆 Mỗi tuần T2', callback_data: 'precious:mode:weekly' },
            { text: '🗓️ Mỗi tháng N1', callback_data: 'precious:mode:monthly' },
          ],
          [
            { text: `${curPct === 0 ? '✅ ' : ''}0%`, callback_data: 'precious:minpct:0' },
            { text: `${curPct === 0.3 ? '✅ ' : ''}0.3%`, callback_data: 'precious:minpct:0.3' },
            { text: `${curPct === 0.5 ? '✅ ' : ''}0.5%`, callback_data: 'precious:minpct:0.5' },
          ],
          [
            { text: `${curPct === 1 ? '✅ ' : ''}1%`, callback_data: 'precious:minpct:1' },
            { text: `${curPct === 2 ? '✅ ' : ''}2%`, callback_data: 'precious:minpct:2' },
          ],
          [
            { text: '⬅️ Sổ Vàng & Bạc', callback_data: 'precious:view:portfolio' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  if (view === 'holdings') {
    const visibleHoldings = overview.holdings.filter((h) => !h.is_hidden).slice(0, 12);
    lines.push('📋 <b>LỊCH SỬ TÍCH LUỸ VÀNG · BẠC · NGOẠI TỆ</b>', '');
    if (visibleHoldings.length === 0) {
      lines.push('<i>Chưa có lô tích luỹ nào. Bấm "➕ Ghi mua / bán" bên dưới để thêm ngay.</i>');
    } else {
      for (const h of visibleHoldings) {
        const icon = h.asset_type === 'gold' ? '🟡' : h.asset_type === 'silver' ? '⚪' : '💱';
        const act = h.action === 'sell' ? 'Bán' : 'Mua';
        const noteStr = h.note ? ` · <i>${escapeHtml(h.note.slice(0, 32))}</i>` : '';
        lines.push(
          `${icon} <b>${act} ${h.quantity.toLocaleString('vi-VN')} ${escapeHtml(h.unit)}</b> ${escapeHtml(h.brand_name)} — <code>${formatVND(h.total_amount)}</code> (${escapeHtml(h.trade_date)})${noteStr}`,
        );
      }
      if (overview.holdings.length > visibleHoldings.length) {
        lines.push('', `<i>Hiển thị ${visibleHoldings.length}/${overview.holdings.length} bản ghi gần nhất. Mở Web để xem & lọc đầy đủ.</i>`);
      }
    }
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            { text: '➕ Ghi mua / bán mới', callback_data: 'precious:add' },
            { text: '⬅️ Tổng quan sổ', callback_data: 'precious:view:portfolio' },
          ],
          [buildPreciousWebButton(origin), { text: '❌ Đóng', callback_data: 'ui:close' }],
        ],
      },
    };
  }

  if (view === 'gold' || view === 'silver' || view === 'fx' || view === 'world') {
    const titleMap = {
      gold: '🟡 BẢNG GIÁ VÀNG TRONG NƯỚC',
      silver: '⚪ BẢNG GIÁ BẠC',
      fx: '💱 TỶ GIÁ NGOẠI TỆ',
      world: '🌍 GIÁ THẾ GIỚI & DXY',
    };
    lines.push(`<b>${titleMap[view]}</b>`, '');
    const allType = overview.quotes.filter((q) => q.asset_type === view);
    const filtered = allType.slice(0, 12);
    if (filtered.length === 0) {
      lines.push('<i>Chưa có dữ liệu. Bấm "🔄 Cập nhật giá" để đồng bộ từ nguồn.</i>');
    } else {
      for (const q of filtered) {
        const isWorld = q.unit === 'USD/oz' || q.unit === 'điểm';
        const buyStr = isWorld ? q.buy_price.toFixed(2) : `${Math.round(q.buy_price).toLocaleString('vi-VN')}đ`;
        const sellStr = isWorld ? q.sell_price.toFixed(2) : `${Math.round(q.sell_price).toLocaleString('vi-VN')}đ`;
        const errTag = q.sync_status === 'error' ? ' ⚠️' : '';
        if (isWorld) {
          lines.push(`• <b>${escapeHtml(q.name)}</b>: <code>${sellStr}</code> ${escapeHtml(q.unit)}${errTag}`);
        } else {
          lines.push(`• <b>${escapeHtml(q.name)}</b> (/${escapeHtml(q.unit)}): Mua <code>${buyStr}</code> · Bán <code>${sellStr}</code>${errTag}`);
        }
      }
      if (allType.length > filtered.length) {
        lines.push('', `<i>Còn ${allType.length - filtered.length} mã nữa — gõ <code>/vang từ_khoá</code> để tìm nhanh.</i>`);
      }
    }
    if (erroredCount > 0) {
      lines.push('', `⚠️ Có <b>${erroredCount}</b> hạng mục đang lỗi nguồn cập nhật.`);
    }
  } else {
    lines.push('🪙 <b>SỔ VÀNG, BẠC &amp; NGOẠI TỆ</b>', '');
    for (const t of ['gold', 'silver', 'fx'] as const) {
      const s = overview.summaries[t];
      const label = t === 'gold' ? '🟡 Vàng' : t === 'silver' ? '⚪ Bạc' : '💱 Ngoại tệ';
      const unitLabel = t === 'gold' ? 'chỉ' : t === 'silver' ? 'lượng' : 'đv';
      const sign = s.pnl_amount >= 0 ? '+' : '';
      lines.push(
        `${label}: <b>${s.total_quantity.toLocaleString('vi-VN')} ${unitLabel}</b> · Giá trị <code>${formatVND(s.current_value)}</code> (${sign}${formatVND(s.pnl_amount)} / ${sign}${s.pnl_pct}%)`,
      );
    }
    const pinnedCodes = Array.isArray(settings.precious_pinned_quote_codes)
      ? settings.precious_pinned_quote_codes.filter(Boolean).slice(0, 5)
      : [];
    const tgCodes = Array.isArray(settings.precious_telegram_quote_codes)
      ? settings.precious_telegram_quote_codes.filter(Boolean).slice(0, 5)
      : [];
    const defaultCodes = ['GOLD:SJL1L10', 'GOLD:SJ9999', 'SILVER:WORLD_LUONG', 'FX:USD'];
    const watchCodes = pinnedCodes.length > 0 ? pinnedCodes : tgCodes.length > 0 ? tgCodes : defaultCodes;
    const topQuotes = watchCodes
      .map((c) => overview.quotes.find((q) => q.code === c))
      .filter((q): q is NonNullable<typeof q> => Boolean(q));
    if (topQuotes.length > 0) {
      lines.push('', pinnedCodes.length > 0 ? '📌 <b>Giá ghim theo dõi nhanh:</b>' : '📊 <b>Giá tham khảo nhanh:</b>');
      for (const q of topQuotes) {
        const isWorld = q.unit === 'USD/oz' || q.unit === 'điểm';
        if (isWorld) {
          lines.push(`• <b>${escapeHtml(q.name)}</b>: <code>${q.sell_price.toFixed(2)}</code> ${escapeHtml(q.unit)}`);
        } else {
          lines.push(
            `• <b>${escapeHtml(q.name)}</b>: Mua <code>${Math.round(q.buy_price).toLocaleString('vi-VN')}đ</code> · Bán <code>${Math.round(q.sell_price).toLocaleString('vi-VN')}đ</code>`,
          );
        }
      }
    }
    lines.push(
      '',
      `⏰ Báo giá Telegram: <b>${settings.precious_telegram_enabled ? 'BẬT' : 'TẮT'}</b> — ${escapeHtml(formatPreciousScheduleLabel(settings))}`,
      '<i>Mẹo: gõ <code>/vang doji</code> hoặc <code>/vang usd</code> để tra cứu nhanh từng mã.</i>',
    );
    if (erroredCount > 0) {
      lines.push(`⚠️ Có <b>${erroredCount}</b> hạng mục đang lỗi cập nhật nguồn.`);
    }
  }

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🟡 Vàng', callback_data: 'precious:view:gold' },
          { text: '⚪ Bạc', callback_data: 'precious:view:silver' },
        ],
        [
          { text: '💱 Ngoại tệ', callback_data: 'precious:view:fx' },
          { text: '🌍 Thế giới', callback_data: 'precious:view:world' },
        ],
        [
          { text: '📋 Lịch sử tích luỹ', callback_data: 'precious:view:holdings' },
          { text: '➕ Ghi mua/bán', callback_data: 'precious:add' },
        ],
        [
          { text: '💼 Sổ tích lũy', callback_data: 'precious:view:portfolio' },
          { text: '🔄 Cập nhật giá', callback_data: 'precious:refresh' },
          { text: '⏰ Lịch báo giá', callback_data: 'precious:view:schedule' },
        ],
        [
          { text: '⬅️ Tài sản', callback_data: 'fin:portfolio' },
          buildPreciousWebButton(origin),
          { text: '❌ Đóng', callback_data: 'ui:close' },
        ],
      ],
    },
  };
}

export async function buildPortfolioOverviewMessage(
  db: D1Database,
  origin?: string,
): Promise<{ text: string; reply_markup: unknown }> {
  const [dash, accounts, walletsOv, savingsOv, creditCardsRes, debtsRes, preciousOv] = await Promise.all([
    getDashboardSummary(db),
    listBankAccounts(db).catch(() => []),
    listWalletsOverview(db).catch(() => null),
    listSavingsOverview(db).catch(() => null),
    listCreditCardSummaries(db).catch(() => ({ cards: [], payment_accounts: [] })),
    listDebts(db, { status: 'active' }).catch(() => null),
    listPreciousOverview(db).catch(() => null),
  ]);
  const creditCards = creditCardsRes.cards || [];

  const nonCardAccounts = accounts.filter((a) => a.account_type !== 'credit_card');
  const bankSummaries = dash.account_summaries || [];
  const bankTotal = bankSummaries.reduce(
    (sum, s) => sum + (s.latest_balance !== null && Number.isFinite(s.latest_balance) ? s.latest_balance : 0),
    0,
  );
  const bankKnown = bankSummaries.filter((s) => s.latest_balance !== null && Number.isFinite(s.latest_balance)).length;
  const walletsTotal = walletsOv?.summary?.total_balance ?? 0;
  const walletsCount = walletsOv?.summary?.active_count ?? 0;
  const savingsPrincipal = savingsOv?.summary?.total_principal ?? 0;
  const savingsInterest = savingsOv?.summary?.total_expected_interest ?? 0;
  const savingsCount = savingsOv?.summary?.active_count ?? 0;
  const cardsDebt = creditCards.reduce((sum, c) => sum + (c.total_debt || 0), 0);
  const debtNet = debtsRes?.summary?.net_balance ?? 0;
  const debtLend = debtsRes?.summary?.total_lend_remaining ?? 0;
  const debtBorrow = debtsRes?.summary?.total_borrow_remaining ?? 0;
  const preciousList = preciousOv?.summaries ? Object.values(preciousOv.summaries) : [];
  const preciousVal = preciousList.reduce((sum, s) => sum + (s.current_value || 0), 0);
  const preciousPnl = preciousList.reduce((sum, s) => sum + (s.pnl_amount || 0), 0);

  const netWorth = bankTotal + walletsTotal + savingsPrincipal + preciousVal + debtNet - cardsDebt;

  const lines = [
    '💼 <b>TỔNG QUAN TÀI SẢN &amp; CÔNG NỢ</b>',
    `💎 Tài sản ròng ước tính: <b>${netWorth >= 0 ? '' : '-'}${formatVND(Math.abs(netWorth))}</b>`,
    '',
    `🏦 <b>Tài khoản NH</b> (${nonCardAccounts.length} TK · ${bankKnown} có số dư): <code>${bankKnown > 0 ? formatVND(bankTotal) : '—'}</code>`,
    `👛 <b>Ví tiền &amp; Ví ĐT</b> (${walletsCount} ví): <code>${formatVND(walletsTotal)}</code>`,
    `🐷 <b>Sổ tiết kiệm</b> (${savingsCount} sổ): <code>${formatVND(savingsPrincipal)}</code>${savingsInterest > 0 ? ` <i>(lãi +${formatVND(savingsInterest)})</i>` : ''}`,
    `💳 <b>Dư nợ Thẻ tín dụng</b> (${creditCards.length} thẻ): <code>${cardsDebt > 0 ? `-${formatVND(cardsDebt)}` : formatVND(0)}</code>`,
    `📒 <b>Vay / Nợ ròng</b>: <code>${debtNet >= 0 ? '+' : ''}${formatVND(debtNet)}</code> <i>(Thu ${formatVND(debtLend)} · Trả ${formatVND(debtBorrow)})</i>`,
    `🪙 <b>Vàng / Bạc / NT</b>: <code>${formatVND(preciousVal)}</code>${preciousVal > 0 ? ` <i>(${preciousPnl >= 0 ? '+' : ''}${formatVND(preciousPnl)})</i>` : ''}`,
  ];

  const topBanks = bankSummaries.filter((s) => s.latest_balance !== null).slice(0, 6);
  if (topBanks.length > 0) {
    lines.push('', '<b>Số dư gần nhất theo Tài khoản NH:</b>');
    for (const b of topBanks) {
      lines.push(`• ${escapeHtml(b.bank_name || b.bank_code)} (<code>${escapeHtml(b.account_number)}</code>): <code>${formatVND(b.latest_balance || 0)}</code>`);
    }
  }

  const keyboard: Array<Array<Record<string, unknown>>> = [
    [
      { text: '🏦 TK ngân hàng', callback_data: 'cfg:sec:banks' },
      { text: '👛 Ví tiền', callback_data: 'fin:wallets' },
      { text: '🐷 Tiết kiệm', callback_data: 'fin:savings' },
    ],
    [
      { text: '💳 Thẻ TD', callback_data: 'cc:list' },
      { text: '📒 Vay / Nợ', callback_data: 'debt:list:active' },
      { text: '🪙 Vàng / Bạc', callback_data: 'precious:view:portfolio' },
    ],
    [
      { text: '📑 BC đầy đủ', callback_data: 'rpt:full:month' },
      { text: '🥧 Biểu đồ TS', callback_data: 'rptchart:month:pie_assets' },
      { text: '🔄 Làm mới', callback_data: 'fin:portfolio' },
    ],
    [
      ...(origin && /^https:\/\//i.test(origin)
        ? [{ text: '🌐 Mở Web', web_app: { url: `${origin}/#dashboard` } }]
        : []),
      { text: '❌ Đóng', callback_data: 'ui:close' },
    ],
  ];

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

async function buildWalletsOverviewMessage(
  db: D1Database,
  origin?: string,
): Promise<{ text: string; reply_markup: unknown }> {
  const ov = await listWalletsOverview(db);
  const activeWallets = ov.wallets.filter((w) => !w.wallet.is_archived);
  const lines = [
    '👛 <b>VÍ TIỀN &amp; VÍ ĐIỆN TỬ</b>',
    `💰 Tổng số dư (${ov.summary.active_count} ví): <b>${formatVND(ov.summary.total_balance)}</b>`,
    `• Tiền mặt: <code>${formatVND(ov.summary.cash_balance)}</code> · Ví ĐT: <code>${formatVND(ov.summary.ewallet_balance)}</code> · Quỹ riêng: <code>${formatVND(ov.summary.fund_balance)}</code>`,
  ];

  if (activeWallets.length === 0) {
    lines.push('', '<i>Chưa có ví tiền mặt hoặc ví điện tử nào. Mở Web để tạo ví mới.</i>');
  } else {
    lines.push('');
    for (const item of activeWallets.slice(0, 12)) {
      const w = item.wallet;
      const icon = w.wallet_type === 'ewallet' ? '📱' : w.wallet_type === 'fund' ? '🎯' : '💵';
      lines.push(
        `${icon} <b>${escapeHtml(w.name)}</b> (<code>${escapeHtml(w.provider_code)}</code>): <b>${formatVND(item.current_balance)}</b>`,
      );
      lines.push(
        `   <i>Thu +${formatVND(item.total_in)} · Chi -${formatVND(item.total_out)} (${item.tx_count} GD)</i>`,
      );
    }
  }

  const keyboard: Array<Array<Record<string, unknown>>> = [
    [
      { text: '⬅️ Tài sản', callback_data: 'fin:portfolio' },
      { text: '🐷 Tiết kiệm', callback_data: 'fin:savings' },
      { text: '🔄 Làm mới', callback_data: 'fin:wallets' },
    ],
    [
      ...(origin && /^https:\/\//i.test(origin)
        ? [{ text: '🌐 Mở Quản lý Ví', web_app: { url: `${origin}/#wallets` } }]
        : []),
      { text: '❌ Đóng', callback_data: 'ui:close' },
    ],
  ];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

export async function buildSavingsOverviewMessage(
  db: D1Database,
  origin?: string,
): Promise<{ text: string; reply_markup: unknown }> {
  const ov = await listSavingsOverview(db);
  const activeBooks = ov.items.filter((s) => s.book.status === 'active');
  const lines = [
    '🐷 <b>SỔ TIẾT KIỆM</b>',
    `💰 Tổng gốc đang gửi (${ov.summary.active_count} sổ): <b>${formatVND(ov.summary.total_principal)}</b>`,
    `📈 Lãi dự kiến: <b>+${formatVND(ov.summary.total_expected_interest)}</b>${ov.summary.due_soon_count > 0 ? ` · ⚠️ <b>${ov.summary.due_soon_count} sổ sắp đáo hạn</b>` : ''}`,
  ];

  if (activeBooks.length === 0) {
    lines.push('', '<i>Chưa có sổ tiết kiệm nào đang gửi. Bạn có thể gửi ảnh chụp sổ vào bot để AI tự quét &amp; mở sổ.</i>');
  } else {
    lines.push('');
    for (const item of activeBooks.slice(0, 12)) {
      const b = item.book;
      const mat = b.term_months > 0 && b.maturity_date ? `ĐH ${b.maturity_date}` : 'Không kỳ hạn';
      const dueTag = item.is_matured ? ' 🔴 Đã đáo hạn' : item.is_due_soon ? ' 🟡 Sắp ĐH' : '';
      const payLabel =
        b.interest_payment_mode === 'upfront'
          ? 'Đầu kỳ'
          : b.interest_payment_mode === 'monthly'
            ? 'Hàng tháng'
            : 'Cuối kỳ';
      const codeTag = b.account_number ? ` · <code>${escapeHtml(b.account_number)}</code>` : '';
      const imgTag = (b.has_image || b.image_data_url) ? ' 📷' : '';
      lines.push(
        `🏦 <b>${escapeHtml(b.book_name)}</b> (${escapeHtml(b.bank_name || b.bank_code)})${dueTag}${imgTag}`,
      );
      lines.push(
        `   Gốc <code>${formatVND(b.principal)}</code> · ${b.interest_rate_pct}%/năm (${payLabel}) · Lãi <code>+${formatVND(item.expected_interest)}</code> · ${mat}${codeTag}`,
      );
    }
    lines.push('', '<i>💡 Mẹo: Gửi ảnh chụp sổ tiết kiệm vào bot và chọn "Quét sổ tiết kiệm (AI)" để mở nhanh kèm ảnh.</i>');
  }

  const bookRows: Array<Array<Record<string, unknown>>> = [];
  const shownBooks = activeBooks.slice(0, 6);
  for (let i = 0; i < shownBooks.length; i += 2) {
    bookRows.push(
      shownBooks.slice(i, i + 2).map((item) => ({
        text: `🐷 ${item.book.book_name.slice(0, 20)}`,
        callback_data: `sav:view:${item.book.id}`,
      })),
    );
  }

  const keyboard: Array<Array<Record<string, unknown>>> = [
    ...bookRows,
    [
      { text: '⬅️ Tài sản', callback_data: 'fin:portfolio' },
      { text: '👛 Ví tiền', callback_data: 'fin:wallets' },
      { text: '🔄 Làm mới', callback_data: 'fin:savings' },
    ],
    [
      ...(origin && /^https:\/\//i.test(origin)
        ? [{ text: '🌐 Mở Sổ tiết kiệm', web_app: { url: `${origin}/#savings` } }]
        : []),
      { text: '❌ Đóng', callback_data: 'ui:close' },
    ],
  ];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

export async function buildSavingsDetailMessage(
  db: D1Database,
  bookId: number,
  origin?: string,
): Promise<{ text: string; reply_markup: unknown } | null> {
  const item = await getSavingsBookSummaryLite(db, bookId);
  if (!item) return null;
  const b = item.book;
  const payLabel =
    b.interest_payment_mode === 'upfront'
      ? 'Trả lãi đầu kỳ'
      : b.interest_payment_mode === 'monthly'
        ? 'Trả lãi hàng tháng'
        : 'Trả lãi cuối kỳ';
  const statusLabel =
    b.status !== 'active'
      ? '✅ Đã tất toán'
      : item.is_matured
        ? '🔴 Đã đáo hạn'
        : item.is_due_soon
          ? `🟡 Sắp đáo hạn (${item.days_until_maturity ?? 0} ngày)`
          : '🟢 Đang gửi';
  const lines = [
    `🐷 <b>CHI TIẾT SỔ TIẾT KIỆM</b>`,
    `🏦 <b>${escapeHtml(b.book_name)}</b> (${escapeHtml(b.bank_name || b.bank_code)})`,
    b.account_number ? `🔢 Số sổ / HĐ: <code>${escapeHtml(b.account_number)}</code>` : null,
    `📌 Trạng thái: <b>${statusLabel}</b>`,
    `💰 Tiền gốc: <b>${formatVND(b.principal)}</b>`,
    `📈 Lãi suất: <b>${b.interest_rate_pct}%/năm</b> (${payLabel})`,
    `⏳ Kỳ hạn: <b>${b.term_months > 0 ? `${b.term_months} tháng` : 'Không kỳ hạn'}</b>`,
    `📅 Ngày gửi: <code>${escapeHtml(b.open_date)}</code>${b.maturity_date ? ` · Đáo hạn: <code>${escapeHtml(b.maturity_date)}</code>` : ''}`,
    `💵 Lãi dự kiến: <b>+${formatVND(item.expected_interest)}</b> · Tổng nhận: <b>${formatVND(item.expected_maturity_total)}</b>`,
    b.note ? `🗒️ Ghi chú: <i>${escapeHtml(b.note)}</i>` : null,
  ].filter(Boolean) as string[];

  const keyboard: Array<Array<Record<string, unknown>>> = [];
  if (b.status === 'active') {
    keyboard.push([
      { text: '💸 Tất toán sổ', callback_data: `sav:settle_ask:${b.id}` },
      ...(origin && /^https:\/\//i.test(origin)
        ? [{ text: '🌐 Sửa trên Web', web_app: { url: `${origin}/#savings` } }]
        : []),
    ]);
  }
  keyboard.push([
    { text: '⬅️ Danh sách sổ', callback_data: 'fin:savings' },
    { text: '💼 Tài sản', callback_data: 'fin:portfolio' },
    { text: '❌ Đóng', callback_data: 'ui:close' },
  ]);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

async function buildCreditCardsListMessage(db: D1Database, origin: string) {
  const { cards } = await listCreditCardSummaries(db);
  if (cards.length === 0) {
    return {
      text: [
        '💳 <b>QUẢN LÝ THẺ TÍN DỤNG</b>',
        '',
        'Chưa có thẻ tín dụng nào được cấu hình.',
        'Hãy vào <b>Cài đặt → Tài khoản ngân hàng</b> trên Web và chọn loại <b>Thẻ tín dụng</b> để theo dõi sao kê, hạn mức và trả góp.',
      ].join('\n'),
      reply_markup: {
        inline_keyboard: [
          [{ text: '➕ Thêm thẻ mới', callback_data: 'cc:new' }],
          [
            { text: '⬅️ Tài sản', callback_data: 'fin:portfolio' },
            ...(origin.startsWith('https://')
              ? [{ text: '🌐 Mở Web', web_app: { url: `${origin}/#credit-cards` } }]
              : []),
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  let totalDebt = 0;
  let totalBilled = 0;
  const lines: string[] = ['💳 <b>QUẢN LÝ THẺ TÍN DỤNG</b>', ''];
  const cardButtons: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>> = [];

  for (const item of cards) {
    totalDebt += item.total_debt;
    totalBilled += item.billed_amount;
    const tail = item.card.account_number.slice(-4);
    const dueLabel =
      item.billed_amount > 0 && item.days_until_due >= 0 && item.days_until_due <= 5
        ? ` ⚠️ Còn ${item.days_until_due} ngày (${item.due_date})`
        : ` (Hạn ${item.due_date})`;
    lines.push(
      `• <b>${escapeHtml(item.card.bank_name)} *${escapeHtml(tail)}</b>: Dư nợ <b>${formatVND(item.total_debt)}</b>${item.credit_limit > 0 ? ` (${item.utilization_pct}%)` : ''}`,
      `  Chốt: <b>${formatVND(item.billed_amount)}</b> · Chưa chốt: ${formatVND(item.unbilled_amount)}${dueLabel}`,
    );
    if (item.estimated_cashback > 0) {
      lines.push(`  Hoàn tiền ước tính (${item.cashback_rate_pct}%): <b>+${formatVND(item.estimated_cashback)}</b>`);
    }
    if (item.installment_remaining_total > 0) {
      lines.push(`  Trả góp còn: ${formatVND(item.installment_remaining_total)} (${formatVND(item.installment_monthly_due)}/tháng)`);
    }
    cardButtons.push([
      {
        text: `💳 ${item.card.bank_name} *${tail} · Xem / Trả nợ`,
        callback_data: `cc:view:${item.card.id}`,
      },
    ]);
  }

  lines.splice(
    2,
    0,
    `Tổng dư nợ: <b>${formatVND(totalDebt)}</b> · Cần trả kỳ chốt: <b>${formatVND(totalBilled)}</b>`,
    '',
  );

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...cardButtons,
        [
          { text: '➕ Thêm thẻ mới', callback_data: 'cc:new' },
          { text: '🔄 Làm mới', callback_data: 'cc:list' },
        ],
        [
          { text: '⬅️ Tài sản', callback_data: 'fin:portfolio' },
          ...(origin.startsWith('https://')
            ? [{ text: '🌐 Mở Web', web_app: { url: `${origin}/#credit-cards` } }]
            : []),
          { text: '❌ Đóng', callback_data: 'ui:close' },
        ],
      ],
    },
  };
}

async function buildCreditCardDetailMessage(db: D1Database, cardId: number) {
  const { cards } = await listCreditCardSummaries(db);
  const item = cards.find((c) => c.card.id === cardId);
  if (!item) return null;

  const tail = item.card.account_number.slice(-4);
  const lines = [
    `💳 <b>${escapeHtml(item.card.bank_name)} *${escapeHtml(tail)}</b> (${escapeHtml(item.card.account_holder)})`,
    `• Dư nợ hiện tại: <b>${formatVND(item.total_debt)}</b>${item.credit_limit > 0 ? ` / ${formatVND(item.credit_limit)} (${item.utilization_pct}%)` : ''}`,
    `• Đã chốt (cần trả): <b>${formatVND(item.billed_amount)}</b>`,
    `• Chưa chốt (kỳ này): <b>${formatVND(item.unbilled_amount)}</b>`,
    `• Ngày chốt: ${item.statement_day} (${item.statement_date}) · Hạn trả: <b>${item.due_date}</b>`,
  ];
  if (item.cashback_rate_pct > 0) {
    lines.push(`• Hoàn tiền ước tính (${item.cashback_rate_pct}%): <b>+${formatVND(item.estimated_cashback)}</b>`);
  }

  const activeInst = item.installments.filter((p) => p.status === 'active');
  if (activeInst.length > 0) {
    lines.push('', `<b>Trả góp đang chạy (${activeInst.length}):</b>`);
    for (const p of activeInst.slice(0, 5)) {
      lines.push(`• ${escapeHtml(p.title)}: ${p.paid_months}/${p.total_months} kỳ (${formatVND(p.monthly_amount)}/tháng)`);
    }
  }

  if (item.recent_transactions.length > 0) {
    lines.push('', '<b>Giao dịch gần đây:</b>');
    for (const tx of item.recent_transactions.slice(0, 5)) {
      const sign = tx.transaction_type === 'debit' ? '-' : '+';
      lines.push(`• ${sign}${formatVND(tx.amount)} — ${escapeHtml((tx.description || '').slice(0, 48))}`);
    }
  }

  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  const payRow: Array<{ text: string; callback_data: string }> = [];
  if (item.billed_amount > 0) {
    payRow.push({
      text: `✅ Trả hết đã chốt (${formatVND(item.billed_amount)})`,
      callback_data: `cc:repay_billed:${item.card.id}`,
    });
  }
  payRow.push({
    text: '💵 Nhập số tiền trả',
    callback_data: `cc:repay_custom:${item.card.id}`,
  });
  rows.push(payRow);
  rows.push([
    {
      text: '🔗 Gán từ GD chuyển đi',
      callback_data: `cc:from_tx:${item.card.id}`,
    },
    {
      text: '➕ Tạo trả góp',
      callback_data: `cc:newinst:${item.card.id}`,
    },
  ]);

  for (const p of activeInst.slice(0, 3)) {
    rows.push([
      {
        text: `📦 +1 kỳ: ${p.title.slice(0, 20)} (${p.paid_months}/${p.total_months})`,
        callback_data: `cc:inst:${p.id}:${item.card.id}`,
      },
    ]);
  }

  rows.push([{ text: '🗑️ Xoá thẻ', callback_data: `cc:del:${item.card.id}` }]);
  rows.push([
    { text: '⬅️ Danh sách thẻ', callback_data: 'cc:list' },
    { text: '❌ Đóng', callback_data: 'ui:close' },
  ]);

  return {
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: rows },
  };
}

export async function buildReportMessage(
  db: D1Database,
  period: 'today' | '7d' | 'month' | 'year',
): Promise<{ text: string; reply_markup: unknown }> {
  const today = vnDateStr(0);
  const dateFrom =
    period === 'today'
      ? today
      : period === '7d'
        ? vnDateStr(-6)
        : period === 'year'
          ? vnYearStartStr()
          : vnMonthStartStr();
  const title =
    period === 'today'
      ? `📊 <b>BÁO CÁO HÔM NAY</b> (${today})`
      : period === '7d'
        ? `📊 <b>BÁO CÁO 7 NGÀY QUA</b> (${dateFrom} → ${today})`
        : period === 'year'
          ? `📅 <b>BÁO CÁO NĂM ${today.slice(0, 4)}</b> (${dateFrom} → ${today})`
          : `📅 <b>BÁO CÁO THÁNG ${today.slice(5, 7)}/${today.slice(0, 4)}</b>`;

  const summary = await getTransactionReportSummary(db, {
    date_from: dateFrom,
    date_to: today,
  });

  const { credit, debit, creditCount, debitCount, excludedCount, byBank, topDebitTags } = summary;
  const net = credit - debit;
  const netSign = net >= 0 ? '+' : '-';
  const countedTotal = creditCount + debitCount;
  const lines = [
    title,
    '',
    `💰 Tổng thu (${creditCount} GD): <b>+${formatVND(credit)}</b>`,
    `🔻 Tổng chi (${debitCount} GD): <b>-${formatVND(debit)}</b>`,
    `⚖️ Chênh lệch: <b>${netSign}${formatVND(Math.abs(net))}</b>`,
    `🧾 Giao dịch tính báo cáo: <b>${countedTotal}</b>`,
    excludedCount > 0 ? `🙈 Đã ẩn khỏi báo cáo: <b>${excludedCount}</b> GD` : null,
  ].filter(Boolean) as string[];

  if (topDebitTags.length > 0) {
    lines.push('', '🏷️ <b>Chi tiêu theo thẻ (Top 5):</b>');
    for (const tg of topDebitTags) {
      const pct = debit > 0 ? Math.round((tg.amount / debit) * 100) : 0;
      lines.push(`• ${escapeHtml(tg.tag_name)} (${tg.count}): <b>-${formatVND(tg.amount)}</b> (${pct}%)`);
    }
  }

  if (byBank.length > 0) {
    lines.push('', '🏦 <b>Theo nguồn / ngân hàng:</b>');
    for (const stats of byBank.slice(0, 6)) {
      lines.push(
        `• ${escapeHtml(stats.bank_name)} (${stats.count}): +${formatVND(stats.credit)} / -${formatVND(stats.debit)}`,
      );
    }
  }

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: period === 'today' ? '✅ Hôm nay' : 'Hôm nay', callback_data: 'rpt:today' },
          { text: period === '7d' ? '✅ 7 ngày' : '7 ngày', callback_data: 'rpt:7d' },
        ],
        [
          { text: period === 'month' ? '✅ Tháng này' : 'Tháng này', callback_data: 'rpt:month' },
          { text: period === 'year' ? '✅ Năm nay' : 'Năm nay', callback_data: 'rpt:year' },
        ],
        [
          { text: '📑 Báo cáo đầy đủ', callback_data: `rpt:full:${period}` },
          { text: '🥧 Biểu đồ TS', callback_data: `rptchart:${period}:pie_assets` },
        ],
        [
          { text: '🥧 Biểu đồ Thu/Chi', callback_data: `rptchart:${period}:pie_debit_tag` },
          { text: '📊 Biểu đồ cột', callback_data: `rptchart:${period}:bar` },
        ],
        [
          { text: '📤 CSV Thu', callback_data: `exp:${period}:credit:0` },
          { text: '📤 CSV Chi', callback_data: `exp:${period}:debit:0` },
          { text: '📤 CSV Tất cả', callback_data: `exp:${period}:all:0` },
        ],
        [
          { text: '💼 Tài sản', callback_data: 'fin:portfolio' },
          { text: '📂 Theo DM', callback_data: 'rpt:cat:debit' },
        ],
        [
          { text: '🏷️ Lọc thẻ', callback_data: 'tags:list:1' },
          { text: '🧾 DS GD', callback_data: 'txs:all:1' },
        ],
        [{ text: '❌ Đóng', callback_data: 'ui:close' }],
      ],
    },
  };
}

interface FullPortfolioSnapshot extends PortfolioChartSnapshot {
  nonCardAccountCount: number;
  walletsCash: number;
  walletsEwallet: number;
  walletsFund: number;
  savingsInterest: number;
  savingsDueSoon: number;
  preciousPnl: number;
  cardsInstallmentRemaining: number;
  debtOverdueCount: number;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
}

async function loadFullPortfolioSnapshot(db: D1Database, env?: Env): Promise<FullPortfolioSnapshot> {
  const [dash, accounts, walletsOv, savingsOv, creditCardsRes, debtsRes, preciousOv] = await Promise.all([
    getDashboardSummary(db).catch(() => null),
    listBankAccounts(db).catch(() => []),
    listWalletsOverview(db).catch(() => null),
    listSavingsOverview(db).catch(() => null),
    listCreditCardSummaries(db).catch(() => ({ cards: [], payment_accounts: [] })),
    listDebts(db, { status: 'active' }).catch(() => null),
    listPreciousOverview(db, env).catch(() => null),
  ]);

  const nonCardAccounts = accounts.filter((a) => a.account_type !== 'credit_card');
  const cardAccKeys = new Set<string>();
  for (const a of accounts) {
    if (a.account_type === 'credit_card') {
      const b = (a.bank_code || '').toUpperCase();
      const n = (a.account_number || '').replace(/\D+/g, '');
      if (n) {
        cardAccKeys.add(`${b}::${n}`);
        if (n.length >= 4) cardAccKeys.add(`${b}::${n.slice(-4)}`);
      }
    }
  }
  const bankSummaries = (dash?.account_summaries || []).filter((s) => {
    const b = (s.bank_code || '').toUpperCase();
    const n = (s.account_number || '').replace(/\D+/g, '');
    if (!n) return true;
    return !cardAccKeys.has(`${b}::${n}`) && !(n.length >= 4 && cardAccKeys.has(`${b}::${n.slice(-4)}`));
  });
  const bankTotal = bankSummaries.reduce(
    (sum, s) => sum + (s.latest_balance !== null && Number.isFinite(s.latest_balance) ? Math.max(0, s.latest_balance) : 0),
    0,
  );
  const bankCount = bankSummaries.filter((s) => s.latest_balance !== null && Number.isFinite(s.latest_balance)).length;

  const walletsTotal = Math.max(0, walletsOv?.summary?.total_balance ?? 0);
  const walletsCount = walletsOv?.summary?.active_count ?? 0;
  const walletsCash = walletsOv?.summary?.cash_balance ?? 0;
  const walletsEwallet = walletsOv?.summary?.ewallet_balance ?? 0;
  const walletsFund = walletsOv?.summary?.fund_balance ?? 0;

  const savingsPrincipal = Math.max(0, savingsOv?.summary?.total_principal ?? 0);
  const savingsInterest = savingsOv?.summary?.total_expected_interest ?? 0;
  const savingsCount = savingsOv?.summary?.active_count ?? 0;
  const savingsDueSoon = savingsOv?.summary?.due_soon_count ?? 0;

  const preciousList = preciousOv?.summaries ? Object.values(preciousOv.summaries) : [];
  const preciousValue = preciousList.reduce((sum, s) => sum + Math.max(0, s.current_value || 0), 0);
  const preciousPnl = preciousList.reduce((sum, s) => sum + (s.pnl_amount || 0), 0);
  const preciousCount = preciousList.filter((s) => (s.current_value || 0) > 0).length;

  const creditCards = creditCardsRes.cards || [];
  const cardsDebtTotal = creditCards.reduce((sum, c) => sum + Math.max(0, c.total_debt || 0), 0);
  const cardsBilled = creditCards.reduce((sum, c) => sum + Math.max(0, c.billed_amount || 0), 0);
  const cardsUnbilled = creditCards.reduce((sum, c) => sum + Math.max(0, c.unbilled_amount || 0), 0);
  const cardsInstallmentRemaining = creditCards.reduce((sum, c) => sum + Math.max(0, c.installment_remaining_total || 0), 0);

  const debtLendRemaining = Math.max(0, debtsRes?.summary?.total_lend_remaining ?? 0);
  const debtLendCount = debtsRes?.summary?.open_lend_count ?? 0;
  const debtBorrowRemaining = Math.max(0, debtsRes?.summary?.total_borrow_remaining ?? 0);
  const debtBorrowCount = debtsRes?.summary?.open_borrow_count ?? 0;
  const debtOverdueCount = debtsRes?.summary?.overdue_count ?? 0;

  const totalAssets = bankTotal + walletsTotal + savingsPrincipal + preciousValue + debtLendRemaining;
  const totalLiabilities = cardsDebtTotal + debtBorrowRemaining;
  const netWorth = totalAssets - totalLiabilities;

  return {
    bankTotal,
    bankCount,
    nonCardAccountCount: nonCardAccounts.length,
    walletsTotal,
    walletsCount,
    walletsCash,
    walletsEwallet,
    walletsFund,
    savingsPrincipal,
    savingsInterest,
    savingsCount,
    savingsDueSoon,
    preciousValue,
    preciousPnl,
    preciousCount,
    cardsBilled,
    cardsUnbilled,
    cardsDebtTotal,
    cardsCount: creditCards.length,
    cardsInstallmentRemaining,
    debtLendRemaining,
    debtLendCount,
    debtBorrowRemaining,
    debtBorrowCount,
    debtOverdueCount,
    totalAssets,
    totalLiabilities,
    netWorth,
  };
}

export async function buildFullFinancialReportMessage(
  db: D1Database,
  period: ReportChartPeriod = 'month',
  env?: Env,
  origin?: string,
): Promise<{ text: string; reply_markup: unknown }> {
  const today = vnDateStr(0);
  const dateFrom =
    period === 'today'
      ? today
      : period === '7d'
        ? vnDateStr(-6)
        : period === 'year'
          ? vnYearStartStr()
          : vnMonthStartStr();
  const periodLabel =
    period === 'today'
      ? `Hôm nay (${today})`
      : period === '7d'
        ? `7 ngày (${dateFrom} → ${today})`
        : period === 'year'
          ? `Năm ${today.slice(0, 4)}`
          : `Tháng ${today.slice(5, 7)}/${today.slice(0, 4)}`;

  const [cashflow, pf] = await Promise.all([
    getTransactionReportSummary(db, { date_from: dateFrom, date_to: today }),
    loadFullPortfolioSnapshot(db, env),
  ]);

  const netCash = cashflow.credit - cashflow.debit;
  const lines: string[] = [
    `📑 <b>BÁO CÁO TÀI CHÍNH ĐẦY ĐỦ — ${periodLabel}</b>`,
    '',
    `💎 <b>TÀI SẢN RÒNG ƯỚC TÍNH: ${pf.netWorth >= 0 ? '' : '-'}${formatVND(Math.abs(pf.netWorth))}</b>`,
    `<i>Tổng tài sản ${formatVND(pf.totalAssets)} · Nghĩa vụ nợ ${formatVND(pf.totalLiabilities)}</i>`,
    '',
    `<b>1. Dòng tiền Thu / Chi (${periodLabel})</b>`,
    `• Thu (${cashflow.creditCount} GD): <b>+${formatVND(cashflow.credit)}</b>`,
    `• Chi (${cashflow.debitCount} GD): <b>-${formatVND(cashflow.debit)}</b>`,
    `• Chênh lệch: <b>${netCash >= 0 ? '+' : '-'}${formatVND(Math.abs(netCash))}</b>${cashflow.excludedCount > 0 ? ` <i>(ẩn ${cashflow.excludedCount} GD)</i>` : ''}`,
  ];

  if (cashflow.topDebitTags.length > 0) {
    const tagStr = cashflow.topDebitTags
      .slice(0, 3)
      .map((t) => `${escapeHtml(t.tag_name)} (${formatVND(t.amount)})`)
      .join(' · ');
    lines.push(`• Top chi: ${tagStr}`);
  }

  lines.push(
    '',
    `<b>2. Tài sản hiện có (${formatVND(pf.totalAssets)})</b>`,
    `• 🏦 Tài khoản NH (${pf.nonCardAccountCount} TK · ${pf.bankCount} có SD): <code>${formatVND(pf.bankTotal)}</code>`,
    `• 👛 Ví tiền &amp; Ví ĐT (${pf.walletsCount} ví): <code>${formatVND(pf.walletsTotal)}</code>`,
    `• 🐷 Sổ tiết kiệm (${pf.savingsCount} sổ): <code>${formatVND(pf.savingsPrincipal)}</code>${pf.savingsInterest > 0 ? ` <i>(lãi +${formatVND(pf.savingsInterest)})</i>` : ''}${pf.savingsDueSoon > 0 ? ` ⚠️ <b>${pf.savingsDueSoon} sắp ĐH</b>` : ''}`,
    `• 🪙 Vàng / Bạc / NT: <code>${formatVND(pf.preciousValue)}</code>${pf.preciousValue > 0 ? ` <i>(${pf.preciousPnl >= 0 ? '+' : ''}${formatVND(pf.preciousPnl)})</i>` : ''}`,
    `• ↗️ Cho vay phải thu (${pf.debtLendCount} khoản): <code>${formatVND(pf.debtLendRemaining)}</code>`,
    '',
    `<b>3. Nghĩa vụ &amp; Công nợ (${formatVND(pf.totalLiabilities)})</b>`,
    `• 💳 Thẻ tín dụng (${pf.cardsCount} thẻ): <code>${formatVND(pf.cardsDebtTotal)}</code>${pf.cardsBilled > 0 ? ` <i>(chốt ${formatVND(pf.cardsBilled)})</i>` : ''}${pf.cardsInstallmentRemaining > 0 ? ` · Trả góp ${formatVND(pf.cardsInstallmentRemaining)}` : ''}`,
    `• ↙️ Đi vay phải trả (${pf.debtBorrowCount} khoản): <code>${formatVND(pf.debtBorrowRemaining)}</code>${pf.debtOverdueCount > 0 ? ` ⚠️ <b>${pf.debtOverdueCount} quá hạn</b>` : ''}`,
  );

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: period === 'today' ? '✅ Hôm nay' : 'Hôm nay', callback_data: 'rpt:full:today' },
          { text: period === '7d' ? '✅ 7 ngày' : '7 ngày', callback_data: 'rpt:full:7d' },
        ],
        [
          { text: period === 'month' ? '✅ Tháng này' : 'Tháng này', callback_data: 'rpt:full:month' },
          { text: period === 'year' ? '✅ Năm nay' : 'Năm nay', callback_data: 'rpt:full:year' },
        ],
        [
          { text: '🥧 Biểu đồ Tài sản', callback_data: `rptchart:${period}:pie_assets` },
          { text: '🥧 Biểu đồ Công nợ', callback_data: `rptchart:${period}:pie_liabilities` },
        ],
        [
          { text: '⚖️ Biểu đồ TS / Nợ', callback_data: `rptchart:${period}:pie_networth` },
          { text: '📊 Cột Thu/Chi', callback_data: `rptchart:${period}:bar` },
        ],
        [
          { text: '📊 Chỉ Thu/Chi', callback_data: `rpt:${period}` },
          { text: '💼 Quản lý Tài sản', callback_data: 'fin:portfolio' },
        ],
        [
          ...(origin && /^https:\/\//i.test(origin)
            ? [{ text: '🌐 Mở Web', web_app: { url: `${origin}/#dashboard` } }]
            : []),
          { text: '❌ Đóng', callback_data: 'ui:close' },
        ],
      ],
    },
  };
}


export async function buildReportChartPayload(
  db: D1Database,
  period: ReportChartPeriod,
  mode: ReportChartMode = 'pie_debit_tag',
  env?: Env,
): Promise<{ png: Uint8Array; caption: string; reply_markup: unknown }> {
  const today = vnDateStr(0);
  const dateFrom =
    period === 'today'
      ? today
      : period === '7d'
        ? vnDateStr(-6)
        : period === 'year'
          ? vnYearStartStr()
          : vnMonthStartStr();
  const periodLabel =
    period === 'today'
      ? `Hom nay (${today})`
      : period === '7d'
        ? `7 ngay (${dateFrom} - ${today})`
        : period === 'year'
          ? `Nam ${today.slice(0, 4)}`
          : `Thang ${today.slice(5, 7)}/${today.slice(0, 4)}`;
  const periodTitleHtml =
    period === 'today'
      ? `Hôm nay (${today})`
      : period === '7d'
        ? `7 ngày qua (${dateFrom} → ${today})`
        : period === 'year'
          ? `Năm ${today.slice(0, 4)} (${dateFrom} → ${today})`
          : `Tháng ${today.slice(5, 7)}/${today.slice(0, 4)}`;

  const settings = await getSettings(db, env ?? ({} as Env));

  const formatCompactTotal = (val: number) =>
    val >= 1_000_000_000
      ? `${(val / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`
      : val >= 1_000_000
        ? `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
        : val >= 1_000
          ? `${Math.round(val / 1_000)}k`
          : `${Math.round(val)}`;

  let png: Uint8Array;
  let captionLines: string[];

  if (isPortfolioPieMode(mode)) {
    const pf = await loadFullPortfolioSnapshot(db, env);
    const breakdown = buildPortfolioPieBreakdown(pf, mode);
    const modeTitle =
      mode === 'pie_assets'
        ? 'CO CAU TAI SAN'
        : mode === 'pie_liabilities'
          ? 'CO CAU CONG NO'
          : 'TAI SAN VS CONG NO';
    const modeTitleHtml =
      mode === 'pie_assets'
        ? 'Cơ cấu Tài sản'
        : mode === 'pie_liabilities'
          ? 'Cơ cấu Công nợ'
          : 'Tài sản vs Nghĩa vụ nợ';

    png = renderPieChartPng({
      title: `${modeTitle} (${today})`,
      subtitle: `Tai san rong: ${pf.netWorth >= 0 ? '' : '-'}${formatCompactTotal(Math.abs(pf.netWorth))}`,
      totalLabel: formatCompactTotal(breakdown.total),
      slices: breakdown.slices,
      scale: settings.chart_image_scale,
    });
    captionLines = [
      `🥧 <b>BIỂU ĐỒ ${modeTitleHtml.toUpperCase()}</b> (${today})`,
      `💎 Tài sản ròng ước tính: <b>${pf.netWorth >= 0 ? '' : '-'}${formatVND(Math.abs(pf.netWorth))}</b>`,
      breakdown.total > 0
        ? `📌 Tổng cơ cấu: <b>${formatVND(breakdown.total)}</b>`
        : '<i>Chưa có số liệu dương cho biểu đồ hạng mục này.</i>',
      ...breakdown.slices.map(
        (s) => `• ${escapeHtml(s.label)}: <b>${s.percent}%</b> (${formatVND(s.value)})`,
      ),
    ];
  } else {
  const res = await listTransactions(db, {
    page: 1,
    limit: 500,
    date_from: dateFrom,
    date_to: today,
  });

  if (mode === 'bar') {
    let series;
    if (period === 'year') {
      series = buildMonthlyBarSeries(res.data, today.slice(0, 4));
    } else {
      const dateKeys: string[] = [];
      if (period === 'today') {
        dateKeys.push(today);
      } else if (period === '7d') {
        for (let i = -6; i <= 0; i++) dateKeys.push(vnDateStr(i));
      } else {
        const daysInMonthSoFar = Math.max(1, Number(today.slice(8, 10)) || 1);
        for (let d = 1; d <= daysInMonthSoFar; d++) {
          dateKeys.push(`${today.slice(0, 8)}${String(d).padStart(2, '0')}`);
        }
      }
      series = buildDailyBarSeries(res.data, dateKeys);
    }
    png = renderBarChartPng({
      title: `THU CHI - ${periodLabel}`,
      subtitle: `${series.count} giao dich tinh bao cao`,
      creditTotal: series.creditTotal,
      debitTotal: series.debitTotal,
      bars: series.bars,
      scale: settings.chart_image_scale,
    });
    const net = series.creditTotal - series.debitTotal;
    captionLines = [
      `📊 <b>BIỂU ĐỒ CỘT THU CHI — ${periodTitleHtml}</b>`,
      `💰 Tổng thu: <b>+${formatVND(series.creditTotal)}</b>`,
      `🔻 Tổng chi: <b>-${formatVND(series.debitTotal)}</b>`,
      `⚖️ Chênh lệch: <b>${net >= 0 ? '+' : '-'}${formatVND(Math.abs(net))}</b>`,
      series.excludedCount > 0 ? `🙈 Đã ẩn khỏi báo cáo: <b>${series.excludedCount}</b> GD` : '',
    ].filter(Boolean);
  } else {
    const breakdown = buildPieBreakdown(res.data, mode, 6);
    const modeTitle =
      mode === 'pie_debit_tag'
        ? 'CHI THEO THE'
        : mode === 'pie_credit_tag'
          ? 'THU THEO THE'
          : mode === 'pie_bank'
            ? 'THEO NGAN HANG'
            : 'TI LE THU / CHI';
    const modeTitleHtml =
      mode === 'pie_debit_tag'
        ? 'Chi tiêu theo Thẻ'
        : mode === 'pie_credit_tag'
          ? 'Thu nhập theo Thẻ'
          : mode === 'pie_bank'
            ? 'Cơ cấu theo Ngân hàng'
            : 'Tỉ lệ Tiền vào / Tiền ra';

    const compactTotal =
      breakdown.total >= 1_000_000_000
        ? `${(breakdown.total / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`
        : breakdown.total >= 1_000_000
          ? `${(breakdown.total / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
          : breakdown.total >= 1_000
            ? `${Math.round(breakdown.total / 1_000)}k`
            : `${breakdown.total}`;

    png = renderPieChartPng({
      title: `${modeTitle} - ${periodLabel}`,
      subtitle: `${breakdown.count} giao dich tinh bao cao`,
      totalLabel: compactTotal,
      slices: breakdown.slices,
      scale: settings.chart_image_scale,
    });
    captionLines = [
      `🥧 <b>BIỂU ĐỒ TRÒN (${modeTitleHtml}) — ${periodTitleHtml}</b>`,
      `🧾 Tổng cộng (${breakdown.count} GD): <b>${formatVND(breakdown.total)}</b>`,
      ...breakdown.slices.slice(0, 5).map(
        (s) => `• ${escapeHtml(s.label)}: <b>${s.percent}%</b> (${formatVND(s.value)})`,
      ),
      breakdown.excludedCount > 0 ? `🙈 Đã ẩn khỏi báo cáo: <b>${breakdown.excludedCount}</b> GD` : '',
    ].filter(Boolean);
  }
  }

  const isPfMode = isPortfolioPieMode(mode);
  return {
    png,
    caption: captionLines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: mode === 'pie_assets' ? '✅ Cơ cấu TS' : '💼 Cơ cấu TS', callback_data: `rptchart:${period}:pie_assets` },
          { text: mode === 'pie_liabilities' ? '✅ Công nợ' : '💳 Công nợ', callback_data: `rptchart:${period}:pie_liabilities` },
          { text: mode === 'pie_networth' ? '✅ TS / Nợ' : '⚖️ TS / Nợ', callback_data: `rptchart:${period}:pie_networth` },
        ],
        [
          { text: mode === 'pie_debit_tag' ? '✅ Chi thẻ' : '🏷️ Chi thẻ', callback_data: `rptchart:${period}:pie_debit_tag` },
          { text: mode === 'pie_credit_tag' ? '✅ Thu thẻ' : '🏷️ Thu thẻ', callback_data: `rptchart:${period}:pie_credit_tag` },
          { text: mode === 'pie_bank' ? '✅ Ngân hàng' : '🏦 Ngân hàng', callback_data: `rptchart:${period}:pie_bank` },
        ],
        [
          { text: mode === 'pie_inout' ? '✅ Thu/Chi' : '⚖️ Thu/Chi', callback_data: `rptchart:${period}:pie_inout` },
          { text: mode === 'bar' ? '✅ Cột ngày' : '📊 Cột ngày', callback_data: `rptchart:${period}:bar` },
        ],
        ...(!isPfMode
          ? [
              [
                { text: period === 'today' ? '✅ Hôm nay' : 'Hôm nay', callback_data: `rptchart:today:${mode}` },
                { text: period === '7d' ? '✅ 7 ngày' : '7 ngày', callback_data: `rptchart:7d:${mode}` },
              ],
              [
                { text: period === 'month' ? '✅ Tháng này' : 'Tháng này', callback_data: `rptchart:month:${mode}` },
                { text: period === 'year' ? '✅ Năm nay' : 'Năm nay', callback_data: `rptchart:year:${mode}` },
              ],
              mode === 'pie_debit_tag'
                ? [{ text: '📤 Xuất CSV Chi đã lọc', callback_data: `exp:${period}:debit:0` }]
                : mode === 'pie_credit_tag'
                  ? [{ text: '📤 Xuất CSV Thu đã lọc', callback_data: `exp:${period}:credit:0` }]
                  : [
                      { text: '📤 CSV Thu', callback_data: `exp:${period}:credit:0` },
                      { text: '📤 CSV Chi', callback_data: `exp:${period}:debit:0` },
                      { text: '📤 Tất cả', callback_data: `exp:${period}:all:0` },
                    ],
            ]
          : []),
        [{ text: '❌ Đóng', callback_data: 'ui:close' }],
      ],
    },
  };
}

export function buildExportCsvMenu(
  period: 'today' | '7d' | 'month' | 'year' | 'all' = 'month',
  hiddenMode: '0' | '1' | '2' | boolean = '0',
): { text: string; reply_markup: unknown } {
  const modeFlag: '0' | '1' | '2' =
    hiddenMode === true || hiddenMode === '1'
      ? '1'
      : hiddenMode === '2'
        ? '2'
        : '0';
  const periodLabel =
    period === 'today'
      ? 'Hôm nay'
      : period === '7d'
        ? '7 ngày qua'
        : period === 'month'
          ? 'Tháng này'
          : period === 'year'
            ? 'Năm nay'
            : 'Tất cả giao dịch';
  const modeDesc =
    modeFlag === '2'
      ? 'Chỉ xuất giao dịch đang ẩn báo cáo'
      : modeFlag === '1'
        ? 'Có bao gồm cả giao dịch ẩn báo cáo'
        : 'Không bao gồm (chỉ GD tính báo cáo)';

  return {
    text: [
      '📤 <b>XUẤT FILE CSV CHI TIẾT</b>',
      '',
      `📅 Khoảng thời gian: <b>${periodLabel}</b>`,
      `🙈 Chế độ ẩn báo cáo: <b>${modeDesc}</b>`,
      '',
      '<i>Chọn bộ lọc bên dưới rồi bấm Xuất Thu, Xuất Chi hoặc Tất cả để tải file .csv:</i>',
    ].join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: period === 'today' ? '✅ Hôm nay' : 'Hôm nay', callback_data: `expmenu:today:${modeFlag}` },
          { text: period === '7d' ? '✅ 7 ngày' : '7 ngày', callback_data: `expmenu:7d:${modeFlag}` },
          { text: period === 'month' ? '✅ Tháng này' : 'Tháng này', callback_data: `expmenu:month:${modeFlag}` },
        ],
        [
          { text: period === 'year' ? '✅ Năm nay' : 'Năm nay', callback_data: `expmenu:year:${modeFlag}` },
          { text: period === 'all' ? '✅ Tất cả' : 'Tất cả', callback_data: `expmenu:all:${modeFlag}` },
        ],
        [
          { text: modeFlag === '0' ? '✅ Chỉ tính BC' : 'Chỉ tính BC', callback_data: `expmenu:${period}:0` },
          { text: modeFlag === '1' ? '✅ Gồm cả ẩn' : 'Gồm cả ẩn', callback_data: `expmenu:${period}:1` },
          { text: modeFlag === '2' ? '✅ Chỉ GD ẩn BC' : 'Chỉ GD ẩn BC', callback_data: `expmenu:${period}:2` },
        ],
        [
          { text: '💰 Xuất Thu', callback_data: `exp:${period}:credit:${modeFlag}` },
          { text: '🔻 Xuất Chi', callback_data: `exp:${period}:debit:${modeFlag}` },
          { text: '📋 Tất cả', callback_data: `exp:${period}:all:${modeFlag}` },
        ],
        [{ text: '❌ Đóng', callback_data: 'ui:close' }],
      ],
    },
  };
}

function formatTxListLines(items: TransactionRecord[], header: string): string {
  if (items.length === 0) {
    return `${header}\n\n<i>Không tìm thấy giao dịch nào khớp điều kiện.</i>`;
  }
  const lines = [header, ''];
  for (const tx of items) {
    const sign = tx.transaction_type === 'debit' ? '🔻 -' : '💰 +';
    const tagsStr =
      tx.tags && tx.tags.length > 0 ? ` [${tx.tags.map((t) => escapeHtml(t.name)).join(', ')}]` : '';
    const desc = tx.description ? ` — ${escapeHtml(tx.description.slice(0, 70))}` : '';
    const dt = formatVietnamSqlDateTime(tx.transaction_date).slice(0, 16);
    lines.push(
      `• <b>${sign}${formatVND(tx.amount)}</b> (${escapeHtml(tx.bank_name)})${tagsStr}\n   🕒 ${dt}${desc}`,
    );
  }
  lines.push('', '💡 <i>Bấm trực tiếp vào giao dịch bên dưới để xem chi tiết, sửa hoặc gắn thẻ.</i>');
  return lines.join('\n');
}

export function buildTxQuickSelectRows(
  txs: TransactionRecord[],
  backCallback = 'txs:all:1',
): Array<Array<{ text: string; callback_data: string }>> {
  return txs.map((tx) => {
    const sign = tx.transaction_type === 'debit' ? '🔻 -' : '💰 +';
    const bank = (tx.bank_name || tx.bank_code || '').trim();
    const rawDesc = (tx.description || '').replace(/\s+/g, ' ').trim();
    const shortDesc = rawDesc ? rawDesc.slice(0, 18) + (rawDesc.length > 18 ? '…' : '') : '';
    const parts = [`${sign}${formatVND(tx.amount)}`, bank, shortDesc].filter(Boolean);
    const label = parts.join(' · ');
    const fullCb = `tx:view:${tx.id}|${backCallback}`;
    return [
      {
        text: label.slice(0, 58),
        callback_data: fullCb.length <= 64 ? fullCb : `tx:view:${tx.id}`,
      },
    ];
  });
}

function buildSingleTxActionRows(
  tx: TransactionRecord,
  allTags: TransactionTagRecord[],
  tagPage = 1,
): Array<Array<{ text: string; callback_data: string }>> {
  const perPage = 6;
  const totalTagPages = Math.max(1, Math.ceil(allTags.length / perPage));
  const safeTagPage = Math.min(totalTagPages, Math.max(1, Math.floor(tagPage) || 1));
  const sliceTags = allTags.slice((safeTagPage - 1) * perPage, safeTagPage * perPage);
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < sliceTags.length; i += 3) {
    rows.push(
      sliceTags.slice(i, i + 3).map((tg) => {
        const active = Boolean(tx.tags?.some((x) => x.id === tg.id));
        return {
          text: `${active ? '✅ ' : '🏷️ '}${tg.name}`,
          callback_data: `tx:tag:${tx.id}:${tg.id}:${safeTagPage}`,
        };
      }),
    );
  }
  if (totalTagPages > 1) {
    const tNav: Array<{ text: string; callback_data: string }> = [];
    if (safeTagPage > 1) tNav.push({ text: '⬅️ Thẻ trước', callback_data: `tx:tagpage:${tx.id}:${safeTagPage - 1}` });
    tNav.push({ text: `📑 Thẻ ${safeTagPage}/${totalTagPages}`, callback_data: 'ui:noop' });
    if (safeTagPage < totalTagPages) tNav.push({ text: 'Thẻ sau ➡️', callback_data: `tx:tagpage:${tx.id}:${safeTagPage + 1}` });
    rows.push(tNav);
  }
  rows.push([
    { text: tx.note ? '🗒️ Sửa ghi chú' : '🗒️ Ghi chú', callback_data: `tx:noteprompt:${tx.id}` },
    { text: '✏️ Sửa ND', callback_data: `tx:editprompt:${tx.id}` },
    { text: '🏦 Đổi TK', callback_data: `tx:setacc:${tx.id}` },
  ]);
  rows.push([
    {
      text: tx.exclude_from_report ? '👁️ Hiện BC' : '🙈 Ẩn BC',
      callback_data: `tx:togglereport:${tx.id}`,
    },
    tx.linked_debt
      ? { text: '📒 Xem Vay/Nợ', callback_data: `debt:view:${tx.linked_debt.id}` }
      : { text: '📒 Vay/Nợ', callback_data: `tx:todebt:${tx.id}` },
    { text: '🪙 Vàng/NT', callback_data: `tx:toprec:${tx.id}` },
  ]);
  rows.push([
    { text: '📂 Danh mục', callback_data: `tx:catpick:${tx.id}:1` },
    { text: '➕ Thêm thẻ', callback_data: `tx:addtagprompt:${tx.id}` },
    ...(tx.transaction_type === 'debit'
      ? [{ text: '💳 Trả thẻ TD', callback_data: `tx:tocc:${tx.id}` }]
      : []),
    { text: '🗑️ Xóa GD', callback_data: `tx:del:${tx.id}` },
  ]);
  return rows;
}

async function buildRecentTxMessage(
  db: D1Database,
  typeFilter: 'all' | 'credit' | 'debit',
  page: number,
): Promise<{ text: string; reply_markup: unknown }> {
  const limit = 6;
  const safePage = Math.max(1, page);
  const res = await listTransactions(db, {
    page: safePage,
    limit,
    type: typeFilter === 'all' ? undefined : typeFilter,
  });
  const totalPages = Math.max(1, Math.ceil(res.total / limit));
  const currentPage = Math.min(totalPages, safePage);
  const label =
    typeFilter === 'credit' ? 'Tiền vào (+)' : typeFilter === 'debit' ? 'Tiền ra (-)' : 'Tất cả';
  const header = `🧾 <b>GIAO DỊCH GẦN NHẤT · ${label}</b> (Trang ${currentPage}/${totalPages} · ${res.total} GD)`;

  const txRows = buildTxQuickSelectRows(res.data, `txs:${typeFilter}:${currentPage}`);

  const navRow: Array<{ text: string; callback_data: string }> = [];
  if (totalPages > 1) {
    if (currentPage > 1) navRow.push({ text: '⬅️ Trang trước', callback_data: `txs:${typeFilter}:${currentPage - 1}` });
    navRow.push({ text: `📄 ${currentPage}/${totalPages}`, callback_data: 'ui:noop' });
    if (currentPage < totalPages) navRow.push({ text: 'Trang sau ➡️', callback_data: `txs:${typeFilter}:${currentPage + 1}` });
  }

  const keyboard = [
    [
      { text: typeFilter === 'all' ? '✅ Tất cả' : 'Tất cả', callback_data: 'txs:all:1' },
      { text: typeFilter === 'credit' ? '✅ Tiền vào (+)' : 'Tiền vào (+)', callback_data: 'txs:credit:1' },
      { text: typeFilter === 'debit' ? '✅ Tiền ra (-)' : 'Tiền ra (-)', callback_data: 'txs:debit:1' },
    ],
    ...txRows,
    ...(navRow.length > 0 ? [navRow] : []),
    [
      { text: '📤 Xuất CSV đang lọc', callback_data: `exp:all:${typeFilter}:1` },
      { text: '📊 Xem báo cáo', callback_data: 'rpt:today' },
    ],
    [{ text: '❌ Đóng', callback_data: 'ui:close' }],
  ];

  return {
    text:
      res.data.length > 0
        ? `${header}\n<i>Chọn một giao dịch bên dưới để xem chi tiết & tùy chỉnh:</i>`
        : `${header}\n\n<i>Chưa có giao dịch nào.</i>`,
    reply_markup: { inline_keyboard: keyboard },
  };
}

async function buildTxDetailMessage(
  db: D1Database,
  txId: number,
  tagPage = 1,
  backCallback = 'txs:all:1',
): Promise<{ text: string; reply_markup: unknown } | null> {
  const tx = await getTransactionDetail(db, txId);
  if (!tx) return null;
  const [tags, channelCtx] = await Promise.all([
    listTransactionTags(db),
    resolveTransactionChannelContext(db),
  ]);
  const channel = resolveTransactionChannelPresentation(tx, channelCtx);
  const sign = tx.transaction_type === 'debit' ? '🔻 -' : '💰 +';
  const tagLabels =
    tx.tags && tx.tags.length > 0
      ? tx.tags.map((t) => `#${escapeHtml(t.name)}`).join(' ')
      : '<i>Chưa gắn</i>';

  const lines = [
    '🧾 <b>CHI TIẾT GIAO DỊCH</b>',
    `<b>${sign}${formatVND(tx.amount)}</b> — <b>${escapeHtml(tx.bank_name)}</b> · ${channel.badge}`,
    channel.accountLine,
    tx.order_id ? `📦 Mã đơn: <code>${escapeHtml(tx.order_id)}</code>` : null,
    tx.reference_code ? `🔗 Mã GD NH: <code>${escapeHtml(tx.reference_code)}</code>` : null,
    tx.balance_after !== null && tx.balance_after !== undefined
      ? `💵 Số dư sau: <code>${formatVND(tx.balance_after)}</code>`
      : null,
    tx.sender_name ? `👤 Đối ứng: ${escapeHtml(tx.sender_name)}` : null,
    `📝 Nội dung: ${escapeHtml(tx.description || '—')}`,
    tx.note ? `🗒️ Ghi chú: ${escapeHtml(tx.note)}` : null,
    `🏷️ Thẻ: ${tagLabels}`,
    tx.linked_debt
      ? `📒 Vay/Nợ: <b>${tx.linked_debt.direction === 'lend' ? 'Cho vay' : 'Đi vay'} — ${escapeHtml(tx.linked_debt.counterparty_name)}</b> (${tx.linked_debt.status === 'settled' ? 'Đã tất toán' : `Còn ${formatVND(tx.linked_debt.remaining_amount)}`})`
      : null,
    tx.exclude_from_report ? '🙈 Báo cáo: <i>Đã ẩn khỏi báo cáo thu chi</i>' : null,
    `🕒 Thời gian GD: <code>${formatVietnamSqlDateTime(tx.transaction_date)}</code>`,
    `📌 Lưu sổ lúc: <code>${formatVietnamSqlDateTime(tx.created_at)}</code>`,
    '',
    `✏️ <i>Sửa nhanh:</i> <code>/sua ${tx.id} 250k | Nội dung mới</code>`,
  ].filter(Boolean);

  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(tags.length / perPage));
  const safePage = Math.min(totalPages, Math.max(1, Math.floor(tagPage) || 1));
  const tagButtons: Array<Array<{ text: string; callback_data: string }>> = [];
  const sliceTags = tags.slice((safePage - 1) * perPage, safePage * perPage);
  for (let i = 0; i < sliceTags.length; i += 3) {
    tagButtons.push(
      sliceTags.slice(i, i + 3).map((tg) => {
        const active = Boolean(tx.tags?.some((x) => x.id === tg.id));
        return {
          text: `${active ? '✅ ' : '🏷️ '}${tg.name}`,
          callback_data: `txd:tag:${tx.id}:${tg.id}:${safePage}`,
        };
      }),
    );
  }
  if (totalPages > 1) {
    const navRow: Array<{ text: string; callback_data: string }> = [];
    if (safePage > 1) navRow.push({ text: '⬅️ Thẻ trước', callback_data: `txd:tagpage:${tx.id}:${safePage - 1}` });
    navRow.push({ text: `📑 Thẻ ${safePage}/${totalPages}`, callback_data: 'ui:noop' });
    if (safePage < totalPages) navRow.push({ text: 'Thẻ sau ➡️', callback_data: `txd:tagpage:${tx.id}:${safePage + 1}` });
    tagButtons.push(navRow);
  }

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...tagButtons,
        [
          { text: tx.note ? '🗒️ Sửa ghi chú' : '🗒️ Ghi chú', callback_data: `tx:noteprompt:${tx.id}` },
          { text: '✏️ Sửa ND', callback_data: `tx:editprompt:${tx.id}` },
          { text: '🏦 Đổi TK', callback_data: `tx:setacc:${tx.id}` },
        ],
        [
          {
            text: tx.exclude_from_report ? '👁️ Hiện BC' : '🙈 Ẩn BC',
            callback_data:
              new TextEncoder().encode(`tx:togglereport:${tx.id}|${backCallback}`).length <= 64
                ? `tx:togglereport:${tx.id}|${backCallback}`
                : `tx:togglereport:${tx.id}`,
          },
          tx.linked_debt
            ? { text: '📒 Xem Vay/Nợ', callback_data: `debt:view:${tx.linked_debt.id}` }
            : { text: '📒 Vay/Nợ', callback_data: `tx:todebt:${tx.id}` },
          { text: '🪙 Vàng/NT', callback_data: `tx:toprec:${tx.id}` },
        ],
        [
          { text: '➕ Thêm thẻ', callback_data: `tx:addtagprompt:${tx.id}` },
          ...(tx.transaction_type === 'debit'
            ? [{ text: '💳 Trả thẻ TD', callback_data: `tx:tocc:${tx.id}` }]
            : []),
          ...(tags.length > 0 ? [{ text: '🗑️ Xóa thẻ', callback_data: `tx:deltagmenu:${tx.id}` }] : []),
        ],
        [
          { text: '🔄 Gửi lại Webhook', callback_data: `tx:retry:${tx.id}` },
          { text: '🗑️ Xóa GD', callback_data: `tx:del:${tx.id}` },
        ],
        [
          { text: '⬅️ Quay lại', callback_data: backCallback },
          { text: '❌ Đóng', callback_data: 'ui:close' },
        ],
      ],
    },
  };
}

async function buildTagsMenuMessage(db: D1Database, page = 1): Promise<{ text: string; reply_markup: unknown }> {
  const tags = await listTransactionTags(db);
  if (tags.length === 0) {
    return {
      text: '🏷️ <b>Chưa có thẻ phân loại nào.</b>\nGõ <code>/taothe Ăn uống</code> để tạo thẻ ngay trên Bot.',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🧾 GD gần nhất', callback_data: 'txs:all:1' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }
  const perPage = 8;
  const totalPages = Math.max(1, Math.ceil(tags.length / perPage));
  const safePage = Math.min(totalPages, Math.max(1, page));
  const slice = tags.slice((safePage - 1) * perPage, safePage * perPage);
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  for (let i = 0; i < slice.length; i += 2) {
    rows.push(
      slice.slice(i, i + 2).map((tg) => ({
        text: `🏷️ ${tg.name} (${tg.count ?? 0})`,
        callback_data: `tag:filter:${tg.id}:1`,
      })),
    );
  }
  const navRow: Array<{ text: string; callback_data: string }> = [];
  if (safePage > 1) navRow.push({ text: '⬅️ Trước', callback_data: `tags:list:${safePage - 1}` });
  if (safePage < totalPages) navRow.push({ text: 'Sau ➡️', callback_data: `tags:list:${safePage + 1}` });
  if (navRow.length > 0) rows.push(navRow);
  rows.push([
    { text: '🧾 GD gần nhất', callback_data: 'txs:all:1' },
    { text: '❌ Đóng', callback_data: 'ui:close' },
  ]);
  return {
    text: `🏷️ <b>Chọn thẻ để lọc nhanh giao dịch</b> (Trang ${safePage}/${totalPages}):\n💡 <i>Tạo thêm thẻ:</i> <code>/taothe Tên thẻ</code>`,
    reply_markup: { inline_keyboard: rows },
  };
}

async function buildTagFilteredTxMessage(
  db: D1Database,
  tagId: number,
  page: number,
): Promise<{ text: string; reply_markup: unknown }> {
  const limit = 6;
  const safePage = Math.max(1, page);
  const [tags, res] = await Promise.all([
    listTransactionTags(db),
    listTransactions(db, { page: safePage, limit, tag_id: tagId }),
  ]);
  const tag = tags.find((t) => t.id === tagId);
  const totalPages = Math.max(1, Math.ceil(res.total / limit));
  const currentPage = Math.min(totalPages, safePage);
  const header = `🏷️ <b>THẺ: ${escapeHtml(tag?.name || `#${tagId}`)}</b> (Trang ${currentPage}/${totalPages} · ${res.total} GD)`;

  const txRows = buildTxQuickSelectRows(res.data, `tag:filter:${tagId}:${currentPage}`);
  const navRow: Array<{ text: string; callback_data: string }> = [];
  if (totalPages > 1) {
    if (currentPage > 1) navRow.push({ text: '⬅️ Trang trước', callback_data: `tag:filter:${tagId}:${currentPage - 1}` });
    navRow.push({ text: `📄 ${currentPage}/${totalPages}`, callback_data: 'ui:noop' });
    if (currentPage < totalPages) navRow.push({ text: 'Trang sau ➡️', callback_data: `tag:filter:${tagId}:${currentPage + 1}` });
  }

  return {
    text:
      res.data.length > 0
        ? `${header}\n<i>Chọn một giao dịch bên dưới để xem chi tiết & tùy chỉnh:</i>`
        : `${header}\n\n<i>Chưa có giao dịch nào gắn thẻ này.</i>`,
    reply_markup: {
      inline_keyboard: [
        ...txRows,
        ...(navRow.length > 0 ? [navRow] : []),
        [
          { text: '📤 Xuất CSV thẻ này', callback_data: `exp:all:all:1:${tagId}` },
          { text: '🏷️ Đổi thẻ khác', callback_data: 'tags:list:1' },
        ],
        [
          { text: '📊 Báo cáo', callback_data: 'rpt:today' },
          { text: '❌ Đóng', callback_data: 'ui:close' },
        ],
      ],
    },
  };
}

async function buildInboundBoxMessage(
  db: D1Database,
  box: 'inbox' | 'spam',
  page = 1,
): Promise<{ text: string; reply_markup: unknown }> {
  const perPage = 5;
  const safePage = Math.max(1, page);
  const fetched = await listInboundEvents(db, {
    box,
    limit: perPage + 1,
    offset: (safePage - 1) * perPage,
    includePayload: false,
  });
  const hasNext = fetched.length > perPage;
  const events = fetched.slice(0, perPage);

  const title =
    box === 'spam'
      ? `🛡️ <b>HỘP THƯ SPAM / BỎ QUA</b> (Trang ${safePage})`
      : `📥 <b>HỘP THƯ CHÍNH</b> (Trang ${safePage})`;

  const lines = [title, ''];
  if (events.length === 0) {
    lines.push('<i>Không có tin nào ở trang này.</i>');
  } else {
    events.forEach((ev, idx) => {
      const dt = formatVietnamSqlDateTime(ev.received_at).slice(0, 16);
      const ch = ev.channel === 'email' ? 'Email' : 'Webhook';
      const prev = escapeHtml((ev.preview || ev.subject || '').slice(0, 75));
      lines.push(
        `${idx + 1}. [${ch}] <b>${escapeHtml(ev.sender || '—')}</b> (${ev.status})\n   🕒 ${dt} · ${prev}`,
      );
    });
  }

  const actionRows: Array<Array<{ text: string; callback_data: string }>> = [];
  if (box === 'spam') {
    events.slice(0, 4).forEach((ev, idx) => {
      actionRows.push([
        { text: `✨ AI đọc mục ${idx + 1}`, callback_data: `ev:reparse:${ev.id}` },
        { text: `🗑️ Xóa mục ${idx + 1}`, callback_data: `ev:del:${ev.id}` },
      ]);
    });
  }
  const navRow: Array<{ text: string; callback_data: string }> = [];
  if (safePage > 1) navRow.push({ text: '⬅️ Trang trước', callback_data: `box:${box}:${safePage - 1}` });
  if (hasNext) navRow.push({ text: 'Trang sau ➡️', callback_data: `box:${box}:${safePage + 1}` });
  if (navRow.length > 0) actionRows.push(navRow);

  actionRows.push([
    { text: box === 'inbox' ? '✅ Hộp thư chính' : '📥 Hộp thư chính', callback_data: 'box:inbox:1' },
    { text: box === 'spam' ? '✅ Hộp thư Spam' : '🛡️ Hộp thư Spam', callback_data: 'box:spam:1' },
    { text: '❌ Đóng', callback_data: 'ui:close' },
  ]);

  return {
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: actionRows },
  };
}

interface TelegramUserInfo {
  id?: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramChatMemberInfo {
  status?: string;
  user?: TelegramUserInfo;
  can_delete_messages?: boolean;
  custom_title?: string;
}

interface TrackedGroupMember {
  id: string;
  username?: string;
  name: string;
  is_bot?: boolean;
  last_seen_at: string;
}

function formatTelegramUserName(u?: TelegramUserInfo | null): string {
  if (!u) return 'Người dùng';
  const full = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
  const base = full || (u.username ? `@${u.username}` : `User ${u.id ?? ''}`);
  return u.username && full ? `${base} (@${u.username})` : base;
}

function formatChatMemberStatus(status?: string): string {
  switch ((status || '').toLowerCase()) {
    case 'creator':
      return '👑 Chủ nhóm';
    case 'administrator':
      return '🛡️ Quản trị viên';
    case 'member':
      return '👤 Thành viên';
    case 'restricted':
      return '⚠️ Bị hạn chế';
    case 'left':
      return '🚪 Đã rời nhóm';
    case 'kicked':
      return '🚫 Bị chặn';
    default:
      return status || 'Không rõ';
  }
}

async function getTrackedGroupMembers(db: D1Database, chatId: string): Promise<TrackedGroupMember[]> {
  const raw = await getSettingValue(db, `tg_members:${chatId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TrackedGroupMember[]) : [];
  } catch {
    return [];
  }
}

async function recordGroupMembersSeen(
  db: D1Database,
  chatId: string,
  users: Array<TelegramUserInfo | undefined | null>,
  removedUserId?: string,
): Promise<void> {
  const validUsers = users.filter((u): u is TelegramUserInfo => Boolean(u?.id));
  if (validUsers.length === 0 && !removedUserId) return;
  const existing = await getTrackedGroupMembers(db, chatId);
  const byId = new Map(existing.map((m) => [m.id, m]));
  if (removedUserId) byId.delete(removedUserId);
  const nowIso = new Date().toISOString();
  for (const u of validUsers) {
    const id = String(u.id);
    byId.set(id, {
      id,
      username: u.username || byId.get(id)?.username,
      name: [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.username || `User ${id}`,
      is_bot: Boolean(u.is_bot),
      last_seen_at: nowIso,
    });
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at))
    .slice(0, 100);
  await setSettingValue(db, `tg_members:${chatId}`, JSON.stringify(merged));
}

async function buildGroupMembersMessage(
  db: D1Database,
  token: string,
  chatId: string,
  chatType: string,
  settings: AppSettings,
): Promise<{ text: string; reply_markup: unknown }> {
  const allowedSet = new Set((settings.telegram_allowed_users || []).map((x) => x.trim()).filter(Boolean));
  const isGroup = chatType === 'group' || chatType === 'supergroup';

  if (!isGroup) {
    const allowedList = Array.from(allowedSet);
    const lines = [
      '👥 <b>QUẢN LÝ USER & THÀNH VIÊN</b>',
      `💬 Chat hiện tại: <code>${escapeHtml(chatId)}</code> (Chat riêng)`,
      `🔐 User được cấp quyền Bot (${allowedList.length}): ${
        allowedList.length > 0 ? allowedList.map((id) => `<code>${escapeHtml(id)}</code>`).join(', ') : '<i>Chưa giới hạn</i>'
      }`,
      '',
      '💡 <i>Gửi lệnh <code>/members</code> trong nhóm để xem Admin & thành viên nhóm, hoặc nhập User ID để tra cứu.</i>',
    ];
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔍 Tra cứu User ID', callback_data: 'cfg:lookupuser' }],
          [{ text: '❌ Đóng', callback_data: 'ui:close' }],
        ],
      },
    };
  }

  const [countRes, adminsRes, tracked] = await Promise.all([
    telegramApiCall<number>(token, 'getChatMemberCount', { chat_id: chatId }),
    telegramApiCall<TelegramChatMemberInfo[]>(token, 'getChatAdministrators', { chat_id: chatId }),
    getTrackedGroupMembers(db, chatId),
  ]);

  const admins = adminsRes.ok && Array.isArray(adminsRes.result) ? adminsRes.result : [];
  const adminIds = new Set(admins.map((a) => String(a.user?.id || '')));

  const candidateIds = Array.from(
    new Set([
      ...tracked.map((m) => m.id),
      ...Array.from(allowedSet),
    ]),
  )
    .filter((id) => id && !adminIds.has(id))
    .slice(0, 12);

  const memberDetails = await Promise.all(
    candidateIds.map(async (uid) => {
      const res = await telegramApiCall<TelegramChatMemberInfo>(token, 'getChatMember', {
        chat_id: chatId,
        user_id: Number(uid) || uid,
      });
      return { uid, info: res.ok ? res.result : undefined };
    }),
  );

  const lines: string[] = [
    '👥 <b>THÀNH VIÊN NHÓM</b>',
    `💬 Chat ID: <code>${escapeHtml(chatId)}</code> · Tổng TV: <b>${countRes.ok && countRes.result ? countRes.result : '—'}</b>`,
    '',
    `🛡️ <b>Quản trị viên (${admins.length}):</b>`,
  ];

  if (admins.length === 0) {
    lines.push('<i>Không lấy được danh sách Quản trị viên.</i>');
  } else {
    for (const adm of admins) {
      const uid = String(adm.user?.id || '');
      const role = adm.status === 'creator' ? '👑' : adm.user?.is_bot ? '🤖' : '🛡️';
      const perm = adm.user?.is_bot
        ? adm.can_delete_messages
          ? ' · ✅ Xóa tin'
          : ' · ⚠️ Chưa bật quyền xóa tin'
        : allowedSet.has(uid)
          ? ' · ✅ Bot'
          : '';
      lines.push(
        `• ${role} <b>${escapeHtml(formatTelegramUserName(adm.user))}</b> — <code>${escapeHtml(uid)}</code>${perm}`,
      );
    }
  }

  lines.push('');
  lines.push('👤 <b>Thành viên đã ghi nhận / cấp quyền:</b>');
  const grantCandidates: Array<{ id: string; name: string }> = [];
  if (memberDetails.length === 0) {
    lines.push('<i>Chưa ghi nhận thành viên thường nào tương tác. Reply tin của thành viên và gõ /user hoặc bấm Tra cứu User ID.</i>');
  } else {
    for (const { uid, info } of memberDetails) {
      const trackedInfo = tracked.find((m) => m.id === uid);
      const displayName = info?.user
        ? formatTelegramUserName(info.user)
        : trackedInfo
          ? `${trackedInfo.name}${trackedInfo.username ? ` (@${trackedInfo.username})` : ''}`
          : `User ${uid}`;
      const statusLbl = info?.status ? formatChatMemberStatus(info.status) : 'Đã từng tương tác';
      const hasBotAccess = allowedSet.has(uid);
      if (!hasBotAccess && info?.status !== 'left' && info?.status !== 'kicked' && !info?.user?.is_bot) {
        grantCandidates.push({ id: uid, name: trackedInfo?.name || info?.user?.first_name || uid });
      }
      lines.push(
        `• <b>${escapeHtml(displayName)}</b> — <code>${escapeHtml(uid)}</code> (${statusLbl}${hasBotAccess ? ' · ✅ Bot' : ''})`,
      );
    }
  }

  const inlineRows: Array<Array<{ text: string; callback_data: string }>> = [];
  if (grantCandidates.length > 0) {
    inlineRows.push(
      grantCandidates.slice(0, 2).map((c) => ({
        text: `➕ Cấp quyền ${c.name.slice(0, 14)}`,
        callback_data: `cfg:grantuser:${c.id}`,
      })),
    );
  }
  inlineRows.push([
    { text: '🔍 Tra cứu User ID', callback_data: 'cfg:lookupuser' },
    { text: '🔄 Làm mới', callback_data: 'cfg:members' },
  ]);
  inlineRows.push([{ text: '❌ Đóng', callback_data: 'ui:close' }]);

  return {
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: inlineRows },
  };
}

async function buildUserLookupMessage(
  token: string,
  chatId: string,
  targetUserId: string,
  settings: AppSettings,
): Promise<{ text: string; reply_markup: unknown }> {
  const cleanId = targetUserId.trim();
  const allowedSet = new Set((settings.telegram_allowed_users || []).map((x) => x.trim()).filter(Boolean));
  const res = await telegramApiCall<TelegramChatMemberInfo>(token, 'getChatMember', {
    chat_id: chatId,
    user_id: Number(cleanId) || cleanId,
  });

  if (!res.ok || !res.result?.user) {
    return {
      text: `⚠️ Không tìm thấy User <code>${escapeHtml(cleanId)}</code> trong nhóm này.\n<i>Chi tiết: ${escapeHtml(res.description || 'User chưa ở trong nhóm hoặc ID không đúng')}</i>`,
      reply_markup: {
        inline_keyboard: [
          [
            { text: '👥 Thành viên nhóm', callback_data: 'cfg:members' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  const m = res.result;
  const u = m.user!;
  const uid = String(u.id || cleanId);
  const hasBotAccess = allowedSet.has(uid);
  const lines = [
    '👤 <b>THÔNG TIN THÀNH VIÊN</b>',
    `• Tên: <b>${escapeHtml([u.first_name, u.last_name].filter(Boolean).join(' ') || '—')}</b>`,
    `• Username: ${u.username ? `@${escapeHtml(u.username)}` : '<i>Không có</i>'}`,
    `• User ID: <code>${escapeHtml(uid)}</code>`,
    `• Loại: ${u.is_bot ? '🤖 Bot' : '👤 Người dùng'}`,
    `• Vai trò nhóm: ${formatChatMemberStatus(m.status)}${m.custom_title ? ` (${escapeHtml(m.custom_title)})` : ''}`,
    m.status === 'administrator'
      ? `• Quyền xóa tin: ${m.can_delete_messages ? '✅ Có' : '⛔ Chưa bật'}`
      : null,
    `• Quyền điều khiển Bot: ${hasBotAccess ? '✅ Đã cấp quyền' : '⛔ Chưa cấp quyền'}`,
  ].filter(Boolean);

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          hasBotAccess
            ? { text: '➖ Gỡ quyền Bot', callback_data: `cfg:revokeuser:${uid}` }
            : { text: '➕ Cấp quyền Bot', callback_data: `cfg:grantuser:${uid}` },
        ],
        [
          { text: '👥 Thành viên nhóm', callback_data: 'cfg:members' },
          { text: '❌ Đóng', callback_data: 'ui:close' },
        ],
      ],
    },
  };
}

type TelegramSettingsSection = 'home' | 'banks' | 'ai' | 'tele' | 'prefs' | 'users' | 'backup' | 'menu';

async function buildQuickSettingsMessage(
  db: D1Database,
  env: Env,
  section: TelegramSettingsSection = 'home',
): Promise<{ text: string; reply_markup: unknown }> {
  const [settings, banks] = await Promise.all([getSettings(db, env ?? ({} as Env)), listBankAccounts(db)]);
  const defaultBank = banks.find((b) => b.is_default) || banks[0];
  const debounceMs = typeof settings.search_debounce_ms === 'number' ? settings.search_debounce_ms : 250;
  const ccReminderTime = settings.credit_card_reminder_time || '08:00';
  const chartDim = getChartImageDimensions(settings.chart_image_scale);
  const hiddenModeLabel =
    settings.telegram_hidden_mode === 'only_hidden'
      ? 'Chỉ gửi kênh ẩn giao dịch'
      : settings.telegram_hidden_mode === 'parallel'
        ? 'Gửi song song'
        : 'Gửi kênh chính';

  if (section === 'banks') {
    const lines = [
      '🏦 <b>TÀI KHOẢN &amp; THẺ NGÂN HÀNG</b>',
      '',
      `• Tự tạo thẻ tín dụng khi phát hiện GD thẻ: <b>${settings.auto_create_credit_cards ? 'BẬT' : 'TẮT'}</b>`,
      `• Giờ nhắc hạn thẻ tín dụng: <b>${escapeHtml(ccReminderTime)}</b> (giờ VN)`,
      '',
      '<i>Chọn tài khoản mặc định để nhận mã VietQR nhanh:</i>',
    ];
    const bankButtons: Array<Array<{ text: string; callback_data: string }>> = [];
    for (const b of banks.slice(0, 8)) {
      const mark = b.is_default ? '✅ ' : '';
      const kind = b.account_type === 'credit_card' ? '💳 ' : '';
      lines.push(`• ${mark}${kind}${escapeHtml(b.bank_name)} — <code>${escapeHtml(b.account_number)}</code>`);
      bankButtons.push([
        {
          text: `${mark}${kind}${b.bank_code} · ${b.account_number}`,
          callback_data: `cfg:bank:${b.id}`,
        },
      ]);
    }
    if (banks.length === 0) {
      lines.push('<i>Chưa có tài khoản nào. Bấm nút bên dưới để thêm mới.</i>');
    }
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          ...bankButtons,
          [
            { text: '➕ Thêm TK ngân hàng', callback_data: 'cfg:addbank' },
            { text: '💳 Thẻ tín dụng', callback_data: 'cc:list' },
          ],
          [
            {
              text: settings.auto_create_credit_cards ? '✅ Tự tạo thẻ TD: BẬT' : '💳 Tự tạo thẻ TD: TẮT',
              callback_data: 'cfg:autocard:toggle',
            },
          ],
          [
            { text: `${ccReminderTime === '07:00' ? '✅ ' : ''}Nhắc TD 07:00`, callback_data: 'cfg:ccremind:07:00' },
            { text: `${ccReminderTime === '08:00' ? '✅ ' : ''}Nhắc TD 08:00`, callback_data: 'cfg:ccremind:08:00' },
          ],
          [
            { text: `${ccReminderTime === '09:00' ? '✅ ' : ''}Nhắc TD 09:00`, callback_data: 'cfg:ccremind:09:00' },
            { text: `${ccReminderTime === '20:00' ? '✅ ' : ''}Nhắc TD 20:00`, callback_data: 'cfg:ccremind:20:00' },
          ],
          [
            { text: '⬅️ Tài sản', callback_data: 'fin:portfolio' },
            { text: '⚙️ Cài đặt', callback_data: 'cfg:home' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  if (section === 'ai') {
    const lines = [
      '🤖 <b>AI &amp; BỘ LỌC NHẬN TIN</b>',
      '',
      `• AI lọc &amp; đọc giao dịch: <b>${settings.ai_fallback_enabled ? 'Đang BẬT' : 'Đang TẮT'}</b>`,
      `• Báo lỗi AI qua Telegram: <b>${settings.ai_fallback_telegram_notify ? 'Đang BẬT' : 'Đang TẮT'}</b>`,
      `• Chỉ nhận Email NH chính thức: <b>${settings.strict_email_whitelist ? 'Đang BẬT' : 'Đang TẮT'}</b>`,
    ];
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: settings.ai_fallback_enabled ? '🤖 Tắt AI tự động' : '🤖 Bật AI tự động',
              callback_data: 'cfg:ai:toggle',
            },
          ],
          [
            {
              text: settings.ai_fallback_telegram_notify ? '🔔 Tắt báo lỗi AI' : '🔔 Bật báo lỗi AI',
              callback_data: 'cfg:aitelenotify:toggle',
            },
          ],
          [
            {
              text: settings.strict_email_whitelist ? '🛡️ Tắt lọc Email NH' : '🛡️ Bật lọc Email NH',
              callback_data: 'cfg:whitelist:toggle',
            },
          ],
          [
            { text: '⬅️ Quay lại', callback_data: 'cfg:home' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  if (section === 'tele') {
    const lines = [
      '📡 <b>TELEGRAM BOT &amp; MÃ QR</b>',
      '',
      `• Báo đơn tự động Telegram: <b>${settings.telegram_enabled ? 'Đang BẬT' : 'Đang TẮT'}</b>`,
      `• Thời gian tự xoá QR thu tiền: <b>${settings.telegram_qr_ttl_minutes || 10} phút</b>`,
      `• Kênh nhận GD ẩn BC: <code>${escapeHtml(settings.telegram_hidden_chat_id || '(chưa gắn)')}</code> (${hiddenModeLabel})`,
    ];
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: settings.telegram_enabled ? '🔕 Tắt báo đơn Telegram' : '🔔 Bật báo đơn Telegram',
              callback_data: 'cfg:tele:toggle',
            },
          ],
          [
            { text: `${settings.telegram_qr_ttl_minutes === 5 ? '✅ ' : ''}QR 5p`, callback_data: 'cfg:qrttl:5' },
            { text: `${(settings.telegram_qr_ttl_minutes || 10) === 10 ? '✅ ' : ''}QR 10p`, callback_data: 'cfg:qrttl:10' },
          ],
          [
            { text: `${settings.telegram_qr_ttl_minutes === 15 ? '✅ ' : ''}QR 15p`, callback_data: 'cfg:qrttl:15' },
            { text: `${settings.telegram_qr_ttl_minutes === 30 ? '✅ ' : ''}QR 30p`, callback_data: 'cfg:qrttl:30' },
          ],
          [
            {
              text: `${(settings.telegram_hidden_mode || 'same') === 'same' ? '✅ ' : ''}Ẩn→Chính`,
              callback_data: 'cfg:hiddenmode:same',
            },
            {
              text: `${settings.telegram_hidden_mode === 'parallel' ? '✅ ' : ''}Ẩn→Song song`,
              callback_data: 'cfg:hiddenmode:parallel',
            },
            {
              text: `${settings.telegram_hidden_mode === 'only_hidden' ? '✅ ' : ''}Chỉ kênh ẩn`,
              callback_data: 'cfg:hiddenmode:only_hidden',
            },
          ],
          [
            { text: '⬅️ Quay lại', callback_data: 'cfg:home' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  if (section === 'prefs') {
    const lines = [
      '🔍 <b>TÌM KIẾM &amp; CHẤT LƯỢNG BIỂU ĐỒ</b>',
      '',
      `• Độ trễ tìm kiếm Sổ GD (Web): <b>${debounceMs} ms</b>`,
      `• Chất lượng ảnh biểu đồ báo cáo: <b>${chartDim.scale}× (${chartDim.width}×${chartDim.height} px)</b>`,
      '<i>💡 Giờ nhắc hạn thẻ tín dụng đã chuyển sang mục Tài khoản &amp; Thẻ.</i>',
    ];
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            { text: `${debounceMs === 0 ? '✅ ' : ''}0ms`, callback_data: 'cfg:debounce:0' },
            { text: `${debounceMs === 250 ? '✅ ' : ''}250ms`, callback_data: 'cfg:debounce:250' },
          ],
          [
            { text: `${debounceMs === 500 ? '✅ ' : ''}500ms`, callback_data: 'cfg:debounce:500' },
            { text: `${debounceMs === 800 ? '✅ ' : ''}800ms`, callback_data: 'cfg:debounce:800' },
          ],
          [
            { text: `${chartDim.scale === 1 ? '✅ ' : ''}1× (640p)`, callback_data: 'cfg:chartscale:1' },
            { text: `${chartDim.scale === 1.5 ? '✅ ' : ''}1.5× (960p)`, callback_data: 'cfg:chartscale:1.5' },
            { text: `${chartDim.scale === 2 ? '✅ ' : ''}2× HD`, callback_data: 'cfg:chartscale:2' },
          ],
          [
            { text: `${chartDim.scale === 3 ? '✅ ' : ''}3× FHD`, callback_data: 'cfg:chartscale:3' },
            { text: `${chartDim.scale === 4 ? '✅ ' : ''}4× 2K`, callback_data: 'cfg:chartscale:4' },
            { text: '✏️ Tuỳ chỉnh', callback_data: 'cfg:chartscale:custom' },
          ],
          [
            { text: '⬅️ Quay lại', callback_data: 'cfg:home' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  if (section === 'users') {
    const allowed = (settings.telegram_allowed_users || []).join(', ') || '(theo Chat ID)';
    const lines = [
      '👥 <b>QUYỀN ĐIỀU KHIỂN BOT</b>',
      '',
      `• Danh sách User ID: <code>${escapeHtml(allowed)}</code>`,
    ];
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            { text: '➕ Thêm User điều khiển', callback_data: 'cfg:adduser' },
            { text: '👥 Thành viên nhóm', callback_data: 'cfg:members' },
          ],
          [{ text: '🔍 Tra cứu User ID', callback_data: 'cfg:lookupuser' }],
          [
            { text: '⬅️ Quay lại', callback_data: 'cfg:home' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  if (section === 'backup') {
    const s3Ready = Boolean(
      settings.backup_s3_endpoint &&
        settings.backup_s3_bucket &&
        settings.backup_s3_access_key &&
        settings.backup_s3_secret_key,
    );
    const lines = [
      '💾 <b>SAO LƯU &amp; KHÔI PHỤC DỮ LIỆU</b>',
      '',
      `• Kho đám mây S3/R2: <b>${s3Ready ? `Đã gắn (${escapeHtml(settings.backup_s3_bucket || '')})` : 'Chưa cấu hình'}</b>`,
      '• Hỗ trợ xuất file <code>.json</code> về Telegram hoặc đẩy thẳng lên S3 / Cloudflare R2.',
      '• Để khôi phục dữ liệu (từ file hoặc từ S3/R2), mở Web → <b>Cài đặt → Sao lưu &amp; Khôi phục</b>.',
    ];
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [{ text: '📤 Tải file sao lưu (.json)', callback_data: 'cfg:backup:export' }],
          [
            { text: '☁️ Sao lưu lên S3/R2', callback_data: 'cfg:backup:s3upload' },
            { text: '☁️ Danh sách S3/R2', callback_data: 'cfg:backup:s3list' },
          ],
          [
            { text: '⬅️ Quay lại', callback_data: 'cfg:home' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  if (section === 'menu') {
    const activeIds = normalizeTelegramMenuButtons(settings.telegram_menu_buttons);
    const activeSet = new Set<TelegramMenuButtonId>(activeIds);
    const cols = normalizeTelegramMenuColumns(settings.telegram_menu_columns);
    const lines = [
      '🎛️ <b>TÙY CHỈNH BÀN PHÍM MENU NHANH</b>',
      '',
      `• Đang bật: <b>${activeIds.length}/${TELEGRAM_MENU_ITEMS.length}</b> nút · Bố cục: <b>${cols} cột/hàng</b>`,
      '• Bấm vào từng nút bên dưới để bật/tắt, sau đó bấm <b>💾 Áp dụng menu</b>.',
      '<i>Mẹo: Để kéo-thả đổi vị trí thứ tự từng nút, chỉnh trực tiếp trong Web → Cài đặt → Telegram Bot.</i>',
    ];
    const toggleRows: Array<Array<{ text: string; callback_data: string }>> = [];
    for (let i = 0; i < TELEGRAM_MENU_ITEMS.length; i += 2) {
      toggleRows.push(
        TELEGRAM_MENU_ITEMS.slice(i, i + 2).map((item) => ({
          text: `${activeSet.has(item.id) ? '✅ ' : '⬜ '}${item.shortLabel}`,
          callback_data: `cfg:menu:toggle:${item.id}`,
        })),
      );
    }
    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          ...toggleRows,
          [
            { text: '✨ Gọn (6 nút)', callback_data: 'cfg:menu:preset:compact' },
            { text: '🏪 Thu ngân', callback_data: 'cfg:menu:preset:cashier' },
          ],
          [
            { text: '📋 Đầy đủ', callback_data: 'cfg:menu:preset:full' },
            { text: '🙈 Ẩn menu', callback_data: 'cfg:menu:preset:empty' },
          ],
          [
            { text: `${cols === 2 ? '✅ ' : ''}2 cột`, callback_data: 'cfg:menu:cols:2' },
            { text: `${cols === 3 ? '✅ ' : ''}3 cột`, callback_data: 'cfg:menu:cols:3' },
            { text: '💾 Áp dụng menu', callback_data: 'cfg:menu:apply' },
          ],
          [
            { text: '⬅️ Quay lại', callback_data: 'cfg:home' },
            { text: '❌ Đóng', callback_data: 'ui:close' },
          ],
        ],
      },
    };
  }

  const lines = [
    '⚙️ <b>CÀI ĐẶT HỆ THỐNG</b>',
    '',
    `🏦 TK mặc định: <b>${defaultBank ? `${escapeHtml(defaultBank.bank_code)} · ${escapeHtml(defaultBank.account_number)}` : '(chưa có)'}</b> (${banks.length} TK/thẻ)`,
    `🤖 AI đọc tin: <b>${settings.ai_fallback_enabled ? 'BẬT' : 'TẮT'}</b> · 📡 Báo Telegram: <b>${settings.telegram_enabled ? 'BẬT' : 'TẮT'}</b>`,
    `⏱️ QR tự xoá: <b>${settings.telegram_qr_ttl_minutes || 10}p</b> · 🖼️ Biểu đồ: <b>${chartDim.scale}× (${chartDim.width}p)</b> · 🔍 <b>${debounceMs}ms</b> · ⏰ <b>${escapeHtml(ccReminderTime)}</b>`,
    '',
    '<i>Chọn mục bên dưới để chỉnh nhanh:</i>',
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🏦 Tài khoản & Thẻ', callback_data: 'cfg:sec:banks' },
          { text: '🤖 AI & Bộ lọc', callback_data: 'cfg:sec:ai' },
        ],
        [
          { text: '📡 Telegram & QR', callback_data: 'cfg:sec:tele' },
          { text: '🔍 Tuỳ chọn & Biểu đồ', callback_data: 'cfg:sec:prefs' },
        ],
        [
          { text: '👥 Quyền Bot', callback_data: 'cfg:sec:users' },
          { text: '💾 Sao lưu dữ liệu', callback_data: 'cfg:sec:backup' },
        ],
        [
          { text: '🎛️ Tùy chỉnh Menu', callback_data: 'cfg:sec:menu' },
          { text: '⏰ Lịch báo giá Vàng/NT', callback_data: 'precious:view:schedule' },
        ],
        [{ text: '❌ Đóng', callback_data: 'ui:close' }],
      ],
    },
  };
}

async function buildSearchTxMessage(
  db: D1Database,
  query: string,
  page = 1,
): Promise<{ text: string; reply_markup: unknown }> {
  const limit = 6;
  const safePage = Math.max(1, page);
  const res = await listTransactions(db, { page: safePage, limit, search: query });
  const totalPages = Math.max(1, Math.ceil(res.total / limit));
  const currentPage = Math.min(totalPages, safePage);
  const encodedQ = query.slice(0, 24);
  const header = `🔍 <b>TÌM "${escapeHtml(query)}"</b> (Trang ${currentPage}/${totalPages} · ${res.total} GD)`;
  const txRows = buildTxQuickSelectRows(res.data, `srch:${currentPage}:${encodedQ}`);
  const navRow: Array<{ text: string; callback_data: string }> = [];
  if (totalPages > 1) {
    if (currentPage > 1) navRow.push({ text: '⬅️ Trang trước', callback_data: `srch:${currentPage - 1}:${encodedQ}` });
    navRow.push({ text: `📄 ${currentPage}/${totalPages}`, callback_data: 'ui:noop' });
    if (currentPage < totalPages) navRow.push({ text: 'Trang sau ➡️', callback_data: `srch:${currentPage + 1}:${encodedQ}` });
  }

  return {
    text:
      res.data.length > 0
        ? `${header}\n<i>Chọn một giao dịch bên dưới để xem chi tiết & tùy chỉnh:</i>`
        : `${header}\n\n<i>Không tìm thấy giao dịch phù hợp.</i>`,
    reply_markup: {
      inline_keyboard: [
        ...txRows,
        ...(navRow.length > 0 ? [navRow] : []),
        [{ text: '❌ Đóng', callback_data: 'ui:close' }],
      ],
    },
  };
}

function buildMainMenuText(): string {
  return [
    '🤖 <b>Trợ lý Finmark Bot</b>',
    '',
    '<b>Ghi giao dịch nhanh:</b>',
    '• Nhắn tự do: <code>ăn phở 55k</code>, <code>185k ăn tối lúc 8h tối</code>, <code>nhận lương 15tr</code>',
    '• Hoặc forward tin nhắn biến động ngân hàng vào đây.',
    '• Gửi ảnh hoá đơn (kèm /scan hoặc bấm nút xác nhận) — đọc bill tiết kiệm token.',
    '',
    '<b>Các lệnh đầy đủ:</b>',
    '• /start · /menu · /help — Bảng điều khiển & hướng dẫn',
    '• /ghinhanh · /ganday · /tim <i>từ_khoá</i> — Ghi & tra cứu GD',
    '• /gd <i>id</i> · /sua <i>id số_tiền | nội_dung</i> — Xem & sửa GD',
    '• /homnay · /thang · /nam — Báo cáo thu chi ngày/tháng/năm',
    '• /bieudo [<i>homnay|7|thang|nam</i>] — Biểu đồ tròn & cột',
    '• /the · /no — Thẻ tín dụng & sổ Vay / Nợ',
    '• /tag · /taothe <i>tên</i> — Lọc & tạo thẻ phân loại',
    '• /qr <i>số_tiền nội_dung</i> · /link — VietQR & link thanh toán',
    '• /hopthu · /spam · /xuat — Hộp thư & xuất file CSV',
    '• /caidat · /members · /id · /cancel — Cài đặt, quyền & ID',
  ].join('\n');
}

export function buildDetailedHelpText(): string {
  return [
    '📖 <b>HƯỚNG DẪN & BẢNG LỆNH ĐẦY ĐỦ</b>',
    '',
    '<b>1. Ghi giao dịch & Quét hoá đơn (AI)</b>',
    '• Nhắn tự do: <code>ăn phở 55k</code>, <code>185k ăn tối lúc 8h tối</code>, <code>nhận lương 15tr</code>',
    '• Forward SMS / thông báo biến động ngân hàng vào đây để tự nhận diện.',
    '• <code>/ghinhanh</code> (<i>/ghitay, /add, /log</i>) — Ghi thu/chi có chọn tài khoản từng bước',
    '• <code>/scan</code> (<i>/quet, /hoadon, /bill</i>) — Gửi kèm ảnh hoặc reply ảnh để AI đọc hoá đơn',
    '• <code>/chi</code> · <code>/thu</code> — Quét ảnh hoá đơn và ép loại Chi tiền hoặc Thu tiền (kèm ghi chú sau lệnh nếu cần)',
    '<i>Mẹo tiết kiệm token: Chat riêng gửi ảnh sẽ hỏi xác nhận 0-token trước; trong nhóm chỉ quét khi kèm lệnh.</i>',
    '',
    '<b>2. Tra cứu & Chỉnh sửa giao dịch</b>',
    '• <code>/ganday</code> (<i>/recent, /txs</i>) — Danh sách giao dịch gần nhất',
    '• <code>/tim &lt;từ_khoá&gt;</code> (<i>/search, /find</i>) — Tìm giao dịch theo nội dung/ngân hàng',
    '• <code>/gd &lt;id&gt;</code> (<i>/tx</i>) — Xem chi tiết, đổi Thu/Chi, gắn thẻ, ẩn báo cáo',
    '• <code>/sua &lt;id&gt; &lt;tiền&gt; | &lt;nội_dung&gt;</code> (<i>/edit</i>) — Sửa nhanh số tiền & mô tả',
    '• <code>/ghichu &lt;id&gt; &lt;ghi_chú&gt;</code> (<i>/note</i>) — Thêm/xoá ghi chú (gõ <code>/empty</code> để xoá)',
    '',
    '<b>3. Báo cáo & Biểu đồ</b>',
    '• <code>/homnay</code> (<i>/today, /baocao, /report</i>) — Báo cáo thu chi hôm nay',
    '• <code>/thang</code> (<i>/month</i>) · <code>/nam</code> (<i>/year</i>) — Báo cáo tháng & năm nay',
    '• <code>/baocaodaydu</code> (<i>/tonghop, /fullreport</i>) — Báo cáo đầy đủ Thu/Chi, Tài sản & Công nợ',
    '• <code>/bieudo [taisan|no|rong|thang|nam|cot]</code> (<i>/chart</i>) — Vẽ ảnh biểu đồ đầy đủ hạng mục',
    '',
    '<b>4. Tài sản, Ví, Tiết kiệm, Thẻ, Nợ & Vàng bạc</b>',
    '• <code>/taisan</code> (<i>/sodu, /assets, /balance</i>) — Tổng quan tài sản ròng',
    '• <code>/tk</code> (<i>/taikhoan, /banks</i>) — Quản lý Tài khoản ngân hàng & TK mặc định',
    '• <code>/vi</code> (<i>/wallets</i>) · <code>/tietkiem</code> (<i>/savings</i>) — Ví tiền & sổ tiết kiệm',
    '• <code>/the</code> (<i>/cards, /credit</i>) — Thẻ tín dụng, sao kê, trả góp & trả nợ',
    '• <code>/no</code> (<i>/vayno, /debts</i>) — Quản lý Vay / Nợ & ghi nhận thanh toán',
    '• <code>/vang</code> (<i>/giavang, /gold, /precious</i>) — Sổ Vàng, Bạc, Ngoại tệ & giá thị trường',
    '',
    '<b>5. Thẻ phân loại, VietQR & Link thu tiền</b>',
    '• <code>/tag</code> (<i>/tags</i>) — Lọc GD theo thẻ · <code>/taothe &lt;tên&gt;</code> (<i>/newtag</i>) — Tạo thẻ mới',
    '• <code>/qr &lt;tiền&gt; &lt;nội_dung&gt;</code> (<i>/vietqr</i>) — Tạo ảnh mã VietQR 1 chạm',
    '• <code>/link [tiền nội_dung]</code> (<i>/paylink</i>) — Tạo hoặc xem link thanh toán',
    '',
    '<b>6. Hộp thư, Xuất file & Hệ thống</b>',
    '• <code>/hopthu</code> (<i>/inbox</i>) · <code>/spam</code> — Xem Hộp thư đến & thư bị lọc Spam',
    '• <code>/xuat</code> (<i>/export, /csv</i>) — Xuất file CSV giao dịch gửi vào chat',
    '• <code>/caidat</code> (<i>/settings</i>) — Cấu hình bot, tài khoản mặc định & Menu nhanh',
    '• <code>/members</code> (<i>/thanhvien, /user</i>) · <code>/id</code> — Thành viên nhóm & xem User/Chat ID',
    '• <code>/cancel</code> (<i>/huy</i>) · <code>/empty</code> — Huỷ thao tác đang nhập / xoá trống trường',
  ].join('\n');
}


interface TelegramPhotoSize {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  file_size?: number;
}

interface TelegramDocumentInfo {
  file_id: string;
  file_unique_id: string;
  mime_type?: string;
  file_name?: string;
  file_size?: number;
}

interface TelegramMessageMediaSource {
  photo?: TelegramPhotoSize[];
  document?: TelegramDocumentInfo;
  caption?: string;
}

interface TelegramReceiptDraft {
  id: string;
  chat_id: string;
  from_id: string;
  file_id: string;
  file_unique_id: string;
  mime_type: string;
  hint?: string;
  forced_type?: 'debit' | 'credit' | null;
  sender_label: string;
  status: 'pending_scan' | 'ready' | 'saved';
  extraction?: TelegramReceiptExtraction;
  savings_extraction?: SavingsBookVisionExtraction | null;
  image_data_url?: string | null;
  from_cache?: boolean;
  created_at: number;
}

const TELEGRAM_RECEIPT_MAX_BYTES = 2 * 1024 * 1024;
const TELEGRAM_RECEIPT_DRAFT_TTL_MS = 30 * 60 * 1000;
const TELEGRAM_RECEIPT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const TELEGRAM_SCAN_COMMANDS = new Set(['/scan', '/quet', '/hoadon', '/bill', '/chi', '/thu']);

function isTelegramScanCommand(cmd: string): boolean {
  return TELEGRAM_SCAN_COMMANDS.has(cmd.toLowerCase());
}

function getForcedTypeFromScanCommand(cmd: string): 'debit' | 'credit' | null {
  const lower = cmd.toLowerCase();
  if (lower === '/chi') return 'debit';
  if (lower === '/thu') return 'credit';
  return null;
}

function pickBestTelegramReceiptImage(
  source?: TelegramMessageMediaSource | null,
): {
  file_id: string;
  file_unique_id: string;
  mime_type: string;
  file_size?: number;
  too_large?: boolean;
} | null {
  if (!source) return null;

  if (Array.isArray(source.photo) && source.photo.length > 0) {
    const valid = source.photo.filter(
      (item) =>
        item &&
        typeof item.file_id === 'string' &&
        item.file_id &&
        typeof item.file_unique_id === 'string' &&
        item.file_unique_id,
    );
    if (valid.length === 0) return null;

    const withinLimit = valid.filter(
      (item) => !item.file_size || item.file_size <= TELEGRAM_RECEIPT_MAX_BYTES,
    );
    if (withinLimit.length === 0) {
      const smallest = [...valid].sort((a, b) => (a.width || 0) - (b.width || 0))[0];
      return {
        file_id: smallest.file_id,
        file_unique_id: smallest.file_unique_id,
        mime_type: 'image/jpeg',
        file_size: smallest.file_size,
        too_large: true,
      };
    }

    // Prefer medium/large Telegram variant (<= 1280px) to save bandwidth and Vision tokens
    const optimal = withinLimit.filter((item) => (item.width || 0) <= 1280);
    const chosen =
      optimal.length > 0
        ? [...optimal].sort((a, b) => (b.width || 0) - (a.width || 0))[0]
        : [...withinLimit].sort((a, b) => (a.width || 0) - (b.width || 0))[0];

    return {
      file_id: chosen.file_id,
      file_unique_id: chosen.file_unique_id,
      mime_type: 'image/jpeg',
      file_size: chosen.file_size,
    };
  }

  if (source.document?.file_id && source.document?.file_unique_id) {
    const mime = (source.document.mime_type || '').toLowerCase();
    const fileName = (source.document.file_name || '').toLowerCase();
    const inferredMime =
      mime === 'image/png' || fileName.endsWith('.png')
        ? 'image/png'
        : mime === 'image/webp' || fileName.endsWith('.webp')
          ? 'image/webp'
          : mime === 'image/jpeg' || mime === 'image/jpg' || /\.(jpe?g)$/.test(fileName)
            ? 'image/jpeg'
            : null;
    if (!inferredMime) return null;

    if (source.document.file_size && source.document.file_size > TELEGRAM_RECEIPT_MAX_BYTES) {
      return {
        file_id: source.document.file_id,
        file_unique_id: source.document.file_unique_id,
        mime_type: inferredMime,
        file_size: source.document.file_size,
        too_large: true,
      };
    }

    return {
      file_id: source.document.file_id,
      file_unique_id: source.document.file_unique_id,
      mime_type: inferredMime,
      file_size: source.document.file_size,
    };
  }

  return null;
}

async function downloadTelegramImageAsDataUrl(
  token: string,
  fileId: string,
  fallbackMime = 'image/jpeg',
): Promise<string> {
  const fileInfo = (await telegramApiCall(token, 'getFile', { file_id: fileId })) as {
    ok?: boolean;
    result?: { file_path?: string; file_size?: number };
    description?: string;
  };
  const filePath = fileInfo?.result?.file_path;
  if (!fileInfo?.ok || !filePath) {
    throw new Error(fileInfo?.description || 'Không lấy được thông tin file ảnh từ Telegram');
  }
  if (fileInfo.result?.file_size && fileInfo.result.file_size > TELEGRAM_RECEIPT_MAX_BYTES) {
    throw new Error('Ảnh vượt quá giới hạn 2 MB');
  }

  const downloadUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;
  const resp = await fetch(downloadUrl);
  if (!resp.ok) {
    throw new Error(`Không tải được ảnh từ Telegram (HTTP ${resp.status})`);
  }
  const buffer = await resp.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    throw new Error('Dữ liệu ảnh tải về bị trống');
  }
  if (bytes.byteLength > TELEGRAM_RECEIPT_MAX_BYTES) {
    throw new Error('Ảnh vượt quá giới hạn 2 MB');
  }

  let detectedMime: 'image/png' | 'image/jpeg' | 'image/webp' | null = null;
  if (matchesImageMagicBytes('image/jpeg', bytes)) detectedMime = 'image/jpeg';
  else if (matchesImageMagicBytes('image/png', bytes)) detectedMime = 'image/png';
  else if (matchesImageMagicBytes('image/webp', bytes)) detectedMime = 'image/webp';
  else if (fallbackMime === 'image/jpeg' || fallbackMime === 'image/png' || fallbackMime === 'image/webp') {
    detectedMime = fallbackMime;
  }

  if (!detectedMime) {
    throw new Error('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP');
  }

  return `data:${detectedMime};base64,${bytesToBase64(bytes)}`;
}

async function getTelegramReceiptDraft(db: D1Database, draftId: string): Promise<TelegramReceiptDraft | null> {
  const raw = await getSettingValue(db, `tg_rcpt:${draftId}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as TelegramReceiptDraft;
    if (!parsed || !parsed.id || Date.now() - Number(parsed.created_at || 0) > TELEGRAM_RECEIPT_DRAFT_TTL_MS) {
      await deleteSettingValue(db, `tg_rcpt:${draftId}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function saveTelegramReceiptDraft(db: D1Database, draft: TelegramReceiptDraft): Promise<void> {
  await setSettingValue(db, `tg_rcpt:${draft.id}`, JSON.stringify(draft));
}

async function getCachedReceiptExtraction(
  db: D1Database,
  fileUniqueId: string,
): Promise<TelegramReceiptExtraction | null> {
  const raw = await getSettingValue(db, `tg_rcpt_cache:${fileUniqueId}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { extraction?: TelegramReceiptExtraction; cached_at?: number };
    if (!parsed?.extraction || Date.now() - Number(parsed.cached_at || 0) > TELEGRAM_RECEIPT_CACHE_TTL_MS) {
      await deleteSettingValue(db, `tg_rcpt_cache:${fileUniqueId}`);
      return null;
    }
    return parsed.extraction;
  } catch {
    return null;
  }
}

async function saveCachedReceiptExtraction(
  db: D1Database,
  fileUniqueId: string,
  extraction: TelegramReceiptExtraction,
): Promise<void> {
  await setSettingValue(
    db,
    `tg_rcpt_cache:${fileUniqueId}`,
    JSON.stringify({ extraction, cached_at: Date.now() }),
  );
}

function buildReceiptPreviewMessage(draft: TelegramReceiptDraft): {
  text: string;
  reply_markup: { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> };
} {
  const ext = draft.extraction!;
  const isCredit = ext.transaction_type === 'credit';
  const typeLabel = isCredit ? '🟢 Thu tiền' : '🔴 Chi tiền';
  const amountText = ext.amount ? formatVND(ext.amount) : 'Không rõ';
  const lines = [
    `🧾 <b>Kết quả đọc hoá đơn</b>${draft.from_cache ? ' <i>(từ cache · 0 token)</i>' : ''}`,
    '',
    `• Loại: <b>${typeLabel}</b>`,
    `• Số tiền: <b>${escapeHtml(amountText)}</b>`,
    ext.description ? `• Nội dung: ${escapeHtml(ext.description)}` : null,
    ext.bank_name ? `• Ngân hàng: ${escapeHtml(ext.bank_name)}` : null,
    ext.reference_code ? `• Mã GD: <code>${escapeHtml(ext.reference_code)}</code>` : null,
    '',
    '<i>Kiểm tra lại rồi bấm Lưu giao dịch vào sổ:</i>',
  ].filter(Boolean);

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '✅ Lưu giao dịch', callback_data: `rcpt:save:${draft.id}` },
          { text: '🔄 Đổi Thu/Chi', callback_data: `rcpt:flip:${draft.id}` },
        ],
        [{ text: '❌ Huỷ', callback_data: `rcpt:drop:${draft.id}` }],
      ],
    },
  };
}

async function scanReceiptDraftWithCache(params: {
  db: D1Database;
  env: Env;
  settings: AppSettings;
  token: string;
  draft: TelegramReceiptDraft;
}): Promise<{ draft: TelegramReceiptDraft; error?: string }> {
  const { db, env, settings, token, draft } = params;
  let extraction = await getCachedReceiptExtraction(db, draft.file_unique_id);
  let fromCache = false;
  let storedImageDataUrl = sanitizeStoredImageDataUrl(draft.image_data_url);

  if (extraction) {
    fromCache = true;
    if (!storedImageDataUrl) {
      try {
        const downloaded = await downloadTelegramImageAsDataUrl(token, draft.file_id, draft.mime_type);
        storedImageDataUrl = downloaded.length <= 600_000 ? downloaded : null;
      } catch {
        storedImageDataUrl = null;
      }
    }
  } else {
    if (!isAiRuntimeAvailable(env, settings)) {
      return {
        draft,
        error: 'Chưa cấu hình AI Vision (Workers AI hoặc API AI tương thích OpenAI) để đọc ảnh hoá đơn.',
      };
    }
    const imageDataUrl = await downloadTelegramImageAsDataUrl(token, draft.file_id, draft.mime_type);
    storedImageDataUrl = imageDataUrl.length <= 600_000 ? imageDataUrl : null;
    extraction = await extractReceiptTransactionWithVision({
      ai: env.AI,
      settings,
      allowLocal: env.ALLOW_LOCAL_WEBHOOKS === 'true',
      imageDataUrl,
      hint: draft.hint,
    });
    await saveCachedReceiptExtraction(db, draft.file_unique_id, extraction);
  }

  const finalExtraction: TelegramReceiptExtraction = {
    ...extraction,
    transaction_type: draft.forced_type || extraction.transaction_type,
  };

  const updated: TelegramReceiptDraft = {
    ...draft,
    status: 'ready',
    extraction: finalExtraction,
    image_data_url: storedImageDataUrl,
    from_cache: fromCache,
  };
  await saveTelegramReceiptDraft(db, updated);
  return { draft: updated };
}

async function insertTransactionFromReceiptDraft(params: {
  db: D1Database;
  settings: AppSettings;
  draft: TelegramReceiptDraft;
}): Promise<TransactionRecord | null> {
  const { db, settings, draft } = params;
  const ext = draft.extraction;
  if (!ext || !ext.amount || ext.amount <= 0) return null;

  const savedAccounts = await listKnownAccounts(db);
  let bankCode = ext.bank_code || 'CASH';
  let bankName = ext.bank_name || 'Hoá đơn ảnh';
  let accountNumber: string | null = null;
  if (ext.bank_code) {
    const matchedAcc = matchSavedBankAccount(ext.bank_code, null, savedAccounts);
    if (matchedAcc) {
      accountNumber = normalizeAccountNumber(matchedAcc.account_number);
      bankName = matchedAcc.bank_name || bankName;
    }
  }

  const nowIso = new Date().toISOString();
  const txDateIso = (() => {
    if (ext.transaction_date) {
      const d = new Date(ext.transaction_date);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    return nowIso;
  })();

  const description = ext.description || ext.merchant_or_counterparty || 'Giao dịch từ ảnh hoá đơn';
  const autoExclude = shouldAutoExcludeFromReport(
    {
      bank_code: bankCode,
      bank_name: bankName,
      account_number: accountNumber,
      sender_name: draft.sender_label || null,
      order_id: null,
      description,
      transaction_type: ext.transaction_type,
    },
    settings.report_exclude_rules,
  )
    ? 1
    : 0;

  const storedImg = sanitizeStoredImageDataUrl(draft.image_data_url);
  const ins = await db
    .prepare(
      `INSERT INTO transactions (
        order_id, reference_code, amount, bank_code, bank_name, account_number,
        sender_name, transaction_type, transaction_date, description, balance_after,
        source, webhook_status, exclude_from_report, image_data_url, raw_data, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'telegram', 'no_endpoint', ?, ?, ?, ?)`,
    )
    .bind(
      null,
      ext.reference_code,
      Math.round(ext.amount),
      bankCode,
      bankName,
      accountNumber,
      draft.sender_label || null,
      ext.transaction_type,
      txDateIso,
      description,
      null,
      autoExclude,
      storedImg,
      JSON.stringify({ receipt_file_unique_id: draft.file_unique_id, model: ext.model_used }).slice(0, 4000),
      nowIso,
    )
    .run();

  const txId = Number(ins.meta.last_row_id);
  return getTransactionDetail(db, txId);
}

async function handleIncomingReceiptImage(params: {
  db: D1Database;
  env: Env;
  settings: AppSettings;
  token: string;
  chatId: string;
  chatType: string;
  fromId: string;
  senderLabel: string;
  source: TelegramMessageMediaSource;
  explicitScan: boolean;
  forcedType?: 'debit' | 'credit' | null;
  hint?: string;
}): Promise<void> {
  const { db, env, settings, token, chatId, chatType, fromId, senderLabel, source, explicitScan, forcedType, hint } =
    params;
  const picked = pickBestTelegramReceiptImage(source);
  if (!picked) {
    if (explicitScan) {
      await sendTelegramMessage(token, chatId, '⚠️ Chỉ hỗ trợ quét ảnh hoá đơn định dạng JPG, PNG hoặc WebP.');
    }
    return;
  }
  if (picked.too_large) {
    await sendTelegramMessage(token, chatId, '⚠️ Ảnh vượt quá 2 MB, vui lòng gửi ảnh nén (photo) để tiết kiệm token.');
    return;
  }

  // Group chats: zero-token gatekeeping — ignore plain photos without explicit /scan command
  if ((chatType === 'group' || chatType === 'supergroup') && !explicitScan) {
    return;
  }

  const draftId = generateRandomSecret('', 8).replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || String(Date.now()).slice(-8);
  const draft: TelegramReceiptDraft = {
    id: draftId,
    chat_id: chatId,
    from_id: fromId,
    file_id: picked.file_id,
    file_unique_id: picked.file_unique_id,
    mime_type: picked.mime_type,
    hint: hint?.trim() || undefined,
    forced_type: forcedType || null,
    sender_label: senderLabel,
    status: 'pending_scan',
    created_at: Date.now(),
  };
  await saveTelegramReceiptDraft(db, draft);

  // Private chat without /scan: ask 0-token confirmation first so random photos never burn AI tokens
  if (!explicitScan) {
    await sendTelegramMessage(
      token,
      chatId,
      '📷 <b>Nhận ảnh mới</b>\n<i>Chưa gọi AI để tiết kiệm token. Chọn loại dữ liệu cần AI quét từ ảnh này:</i>',
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🤖 Quét hoá đơn (AI)', callback_data: `rcpt:scan:${draftId}` },
              { text: '🐷 Quét sổ tiết kiệm', callback_data: `rcpt:scansav:${draftId}` },
            ],
            [
              { text: '❌ Bỏ qua', callback_data: `rcpt:drop:${draftId}` },
            ],
          ],
        },
      },
    );
    return;
  }

  try {
    const res = await scanReceiptDraftWithCache({ db, env, settings, token, draft });
    if (res.error) {
      await deleteSettingValue(db, `tg_rcpt:${draftId}`);
      await sendTelegramMessage(token, chatId, `⚠️ ${escapeHtml(res.error)}`);
      return;
    }
    const ext = res.draft.extraction;
    if (!ext || !ext.is_receipt || !ext.amount || ext.amount <= 0) {
      await deleteSettingValue(db, `tg_rcpt:${draftId}`);
      await sendTelegramMessage(
        token,
        chatId,
        'ℹ️ Ảnh này không phải hoá đơn/biên lai có số tiền rõ ràng nên chưa lưu giao dịch.',
      );
      return;
    }
    const preview = buildReceiptPreviewMessage(res.draft);
    await sendTelegramMessage(token, chatId, preview.text, { reply_markup: preview.reply_markup });
  } catch (err) {
    await deleteSettingValue(db, `tg_rcpt:${draftId}`);
    await sendTelegramMessage(
      token,
      chatId,
      `⚠️ Không quét được hoá đơn: ${escapeHtml(err instanceof Error ? err.message : 'Lỗi AI Vision')}`,
    );
  }
}

async function createTransactionFromTelegramText(params: {
  db: D1Database;
  env: Env;
  settings: AppSettings;
  chatId: string;
  messageId: number;
  senderLabel: string;
  text: string;
}): Promise<{ tx: TransactionRecord | null; note?: string }> {
  const { db, env, settings, senderLabel, text } = params;
  let parsed = parseBankNotification({
    sender: senderLabel,
    subject: '',
    text,
    customPrefixes: settings.order_prefixes,
  });

  const savedAccounts = await listKnownAccounts(db);
  if (!parsed.is_transaction || parsed.amount <= 0) {
    const quick = parseQuickNaturalExpense(text, Date.now(), savedAccounts);
    if (quick) parsed = quick;
  }

  if (
    (!parsed.is_transaction || parsed.amount <= 0) &&
    settings.ai_fallback_enabled &&
    isAiRuntimeAvailable(env, settings)
  ) {
    const aiOut = await classifyWithWorkersAi({
      ai: env.AI,
      model: settings.ai_model,
      settings,
      allowLocal: env.ALLOW_LOCAL_WEBHOOKS === 'true',
      sender: senderLabel,
      subject: 'Telegram Message',
      text,
      customPrefixes: settings.order_prefixes,
      fallback: parsed,
    });
    parsed = aiOut.result;
  }

  if (parsed.is_transaction && parsed.amount > 0) {
    if (!parsed.transaction_date) {
      const naturalDt = extractNaturalVnDateTime(text);
      if (naturalDt) parsed.transaction_date = naturalDt;
    }
    if (parsed.bank_code && parsed.bank_code !== 'CASH') {
      const matchedAcc = matchSavedBankAccount(parsed.bank_code, parsed.account_number, savedAccounts);
      if (matchedAcc) {
        parsed.account_number = normalizeAccountNumber(matchedAcc.account_number);
      }
    }
  }

  if (!parsed.is_transaction || parsed.amount <= 0) {
    return {
      tx: null,
      note: 'Không nhận diện được số tiền giao dịch. Thử gõ kiểu: <code>ăn trưa 45k</code> hoặc <code>/tim từ khóa</code>.',
    };
  }

  const nowIso = new Date().toISOString();
  const txDateIso = (() => {
    if (parsed.transaction_date) {
      const d = new Date(parsed.transaction_date);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    return nowIso;
  })();

  const autoExclude = shouldAutoExcludeFromReport(
    {
      bank_code: parsed.bank_code || 'CASH',
      bank_name: parsed.bank_name || 'Telegram',
      account_number: parsed.account_number,
      sender_name: parsed.sender_name || senderLabel || null,
      order_id: parsed.order_id,
      description: parsed.description,
      transaction_type: parsed.transaction_type,
    },
    settings.report_exclude_rules,
  )
    ? 1
    : 0;

  const ins = await db
    .prepare(
      `INSERT INTO transactions (
        order_id, reference_code, amount, bank_code, bank_name, account_number,
        sender_name, transaction_type, transaction_date, description, balance_after,
        source, webhook_status, exclude_from_report, raw_data, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'telegram', 'no_endpoint', ?, ?, ?)`,
    )
    .bind(
      parsed.order_id,
      parsed.reference_code,
      Math.round(parsed.amount),
      parsed.bank_code || 'CASH',
      parsed.bank_name || 'Telegram',
      parsed.account_number,
      parsed.sender_name || senderLabel || null,
      parsed.transaction_type,
      txDateIso,
      parsed.description,
      parsed.balance_after,
      autoExclude,
      text.slice(0, 4000),
      nowIso,
    )
    .run();

  const txId = Number(ins.meta.last_row_id);
  const tx = await getTransactionDetail(db, txId);
  return { tx };
}

export async function handleTelegramWebhookUpdate(
  env: Env,
  update: Record<string, unknown>,
  origin = '',
): Promise<void> {
  await ensureSchema(env.DB);
  const settings = await getSettings(env.DB, env);
  const token = settings.telegram_bot_token.trim();
  if (!token) return;

  // 0. Handle Bot Membership / Admin Promotion Events (my_chat_member)
  const myChatMember = update.my_chat_member as
    | {
        chat?: { id?: number; type?: string; title?: string };
        from?: TelegramUserInfo;
        new_chat_member?: { status?: string; user?: TelegramUserInfo };
      }
    | undefined;

  if (myChatMember?.chat?.id) {
    const chatId = String(myChatMember.chat.id);
    const chatType = myChatMember.chat.type || '';
    const isGroupOrChannel = chatType === 'group' || chatType === 'supergroup' || chatType === 'channel';
    const newStatus = myChatMember.new_chat_member?.status || '';
    const isAdmin = newStatus === 'administrator' || newStatus === 'creator';
    const actorId = String(myChatMember.from?.id ?? '');

    if ((chatType === 'group' || chatType === 'supergroup') && myChatMember.from?.id) {
      await recordGroupMembersSeen(env.DB, chatId, [myChatMember.from]);
    }

    if (isGroupOrChannel && isAdmin) {
      const existingIds = parseTelegramChatIds(settings.telegram_chat_id);
      const hasConfiguredAuth =
        (settings.telegram_allowed_users || []).length > 0 || existingIds.length > 0;
      const actorAllowed =
        hasConfiguredAuth && actorId ? isAuthorizedTelegramActor(settings, actorId, chatId) : false;

      if (actorAllowed && !existingIds.includes(chatId)) {
        const nextIds = [...existingIds, chatId];
        await updateSettings(env.DB, { telegram_chat_id: nextIds.join(', ') }, env);
        const title = myChatMember.chat.title ? ` (<b>${escapeHtml(myChatMember.chat.title)}</b>)` : '';
        await sendTelegramMessage(
          token,
          chatId,
          `✅ Đã tự động lưu ID nhóm <code>${escapeHtml(chatId)}</code>${title} vào danh sách nhận thông báo đơn hàng.`,
        );
      }
    }
    return;
  }

  // 1. Handle Inline Button Callback Queries
  const cb = update.callback_query as
    | {
        id?: string;
        from?: TelegramUserInfo;
        message?: { chat?: { id?: number; type?: string }; message_id?: number };
        data?: string;
      }
    | undefined;

  if (cb && cb.id && cb.message?.chat?.id && cb.message?.message_id) {
    const chatId = String(cb.message.chat.id);
    const chatType = cb.message.chat.type || 'private';
    const msgId = cb.message.message_id;
    const fromId = String(cb.from?.id ?? chatId);

    if ((chatType === 'group' || chatType === 'supergroup') && cb.from?.id) {
      await recordGroupMembersSeen(env.DB, chatId, [cb.from]);
    }

    if (!isAuthorizedTelegramActor(settings, fromId, chatId)) {
      await telegramApiCall(token, 'answerCallbackQuery', {
        callback_query_id: cb.id,
        text: `Bạn chưa được cấp quyền điều khiển bot (ID: ${fromId}).`,
        show_alert: true,
      });
      return;
    }
    const data = String(cb.data || '');
    if (data.startsWith('cfg:') && !isTelegramAdminActor(settings, fromId)) {
      await telegramApiCall(token, 'answerCallbackQuery', {
        callback_query_id: cb.id,
        text: 'Chỉ người dùng được cấp quyền quản trị Bot mới được thay đổi cấu hình.',
        show_alert: true,
      });
      return;
    }
    await telegramApiCall(token, 'answerCallbackQuery', { callback_query_id: cb.id });

    if (data.startsWith('rcpt:')) {
      const parts = data.split(':');
      const action = parts[1] || '';
      const draftId = parts[2] || '';
      const draft = draftId ? await getTelegramReceiptDraft(env.DB, draftId) : null;
      if (!draft || draft.chat_id !== chatId) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: '⌛ Phiên quét hoá đơn đã hết hạn hoặc đã xử lý.',
        }).catch(() => {});
        return;
      }

      if (action === 'drop') {
        await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: '🗑️ Đã bỏ qua ảnh hoá đơn (0 token).',
        }).catch(() => {});
        return;
      }

      if (action === 'scan') {
        try {
          const res = await scanReceiptDraftWithCache({
            db: env.DB,
            env,
            settings,
            token,
            draft,
          });
          if (res.error) {
            await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
            await telegramApiCall(token, 'editMessageText', {
              chat_id: chatId,
              message_id: msgId,
              text: `⚠️ ${escapeHtml(res.error)}`,
              parse_mode: 'HTML',
            }).catch(() => {});
            return;
          }
          const ext = res.draft.extraction;
          if (!ext || !ext.is_receipt || !ext.amount || ext.amount <= 0) {
            await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
            await telegramApiCall(token, 'editMessageText', {
              chat_id: chatId,
              message_id: msgId,
              text: 'ℹ️ Ảnh này không phải hoá đơn/biên lai có số tiền rõ ràng nên chưa lưu giao dịch.',
            }).catch(() => {});
            return;
          }
          const preview = buildReceiptPreviewMessage(res.draft);
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: preview.text,
            parse_mode: 'HTML',
            reply_markup: preview.reply_markup,
          }).catch(() => {});
        } catch (err) {
          await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: `⚠️ Không quét được hoá đơn: ${escapeHtml(err instanceof Error ? err.message : 'Lỗi AI Vision')}`,
            parse_mode: 'HTML',
          }).catch(() => {});
        }
        return;
      }

      if (action === 'flip') {
        if (!draft.extraction) return;
        const nextType: 'debit' | 'credit' = draft.extraction.transaction_type === 'credit' ? 'debit' : 'credit';
        const updatedDraft: TelegramReceiptDraft = {
          ...draft,
          extraction: { ...draft.extraction, transaction_type: nextType },
        };
        await saveTelegramReceiptDraft(env.DB, updatedDraft);
        const preview = buildReceiptPreviewMessage(updatedDraft);
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: preview.text,
          parse_mode: 'HTML',
          reply_markup: preview.reply_markup,
        }).catch(() => {});
        return;
      }

      if (action === 'save') {
        if (draft.status === 'saved' || !draft.extraction) return;
        const savedTx = await insertTransactionFromReceiptDraft({
          db: env.DB,
          settings,
          draft,
        });
        await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
        if (!savedTx) {
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: '⚠️ Không lưu được giao dịch từ hoá đơn này.',
          }).catch(() => {});
          return;
        }
        const [allTags, channelCtx] = await Promise.all([
          listTransactionTags(env.DB),
          resolveTransactionChannelContext(env.DB),
        ]);
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: `✅ <b>Đã lưu GD #${savedTx.id} từ hoá đơn${savedTx.image_data_url ? ' (đã đính kèm ảnh)' : ''}!</b>\n\n${formatTransactionAlertHtml(savedTx, channelCtx)}`,
          parse_mode: 'HTML',
          reply_markup: buildTransactionInlineKeyboard(savedTx, allTags),
        }).catch(() => {});
        return;
      }

      if (action === 'scansav') {
        if (!isAiRuntimeAvailable(env, settings)) {
          await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: '⚠️ Chưa cấu hình AI Vision để đọc ảnh sổ tiết kiệm.',
          }).catch(() => {});
          return;
        }
        try {
          const imageDataUrl = await downloadTelegramImageAsDataUrl(token, draft.file_id, draft.mime_type);
          const storedImageDataUrl = imageDataUrl.length <= 600_000 ? imageDataUrl : null;
          const ext = await extractSavingsBookWithVision({
            ai: env.AI,
            settings,
            allowLocal: env.ALLOW_LOCAL_WEBHOOKS === 'true',
            imageDataUrl,
            hint: draft.hint,
          });
          if (!ext.is_savings_book && (!ext.principal || ext.principal <= 0)) {
            await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
            await telegramApiCall(token, 'editMessageText', {
              chat_id: chatId,
              message_id: msgId,
              text: 'ℹ️ Ảnh này không phải sổ tiết kiệm có số tiền gốc rõ ràng.',
            }).catch(() => {});
            return;
          }
          const updatedDraft: TelegramReceiptDraft = {
            ...draft,
            status: 'ready',
            savings_extraction: ext,
            image_data_url: storedImageDataUrl,
          };
          await saveTelegramReceiptDraft(env.DB, updatedDraft);
          const payModeLabel =
            ext.interest_payment_mode === 'upfront'
              ? 'Trả lãi đầu kỳ'
              : ext.interest_payment_mode === 'monthly'
                ? 'Trả lãi hàng tháng'
                : 'Trả lãi cuối kỳ';
          const previewLines = [
            '🐷 <b>AI ĐỌC SỔ TIẾT KIỆM</b>',
            `🏦 Ngân hàng: <b>${escapeHtml(ext.bank_name || ext.bank_code || 'Chưa rõ')}</b>`,
            `📘 Tên sổ: <b>${escapeHtml(ext.book_name || `Sổ tiết kiệm ${ext.bank_name || ''}`.trim())}</b>`,
            ext.account_number ? `🔖 Mã sổ: <code>${escapeHtml(ext.account_number)}</code>` : null,
            `💰 Số tiền gốc: <b>${ext.principal ? formatVND(ext.principal) : 'Chưa rõ'}</b>`,
            `📈 Lãi suất: <b>${ext.interest_rate_pct ?? 0}%/năm</b> · Kỳ hạn: <b>${ext.term_months ?? 6} tháng</b>`,
            `📅 Ngày mở: <code>${escapeHtml(ext.open_date || 'Hôm nay')}</code>${ext.maturity_date ? ` → ĐH: <code>${escapeHtml(ext.maturity_date)}</code>` : ''}`,
            `💸 Phương thức trả lãi: <b>${payModeLabel}</b>`,
            storedImageDataUrl ? '📷 Ảnh chụp sổ sẽ được đính kèm khi lưu.' : '⚠️ Ảnh > 450 KB nên chỉ lưu thông tin, không đính kèm ảnh gốc.',
          ].filter(Boolean);
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: previewLines.join('\n'),
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '✅ Lưu mở sổ tiết kiệm', callback_data: `rcpt:savesav:${draftId}` },
                  { text: '❌ Huỷ', callback_data: `rcpt:drop:${draftId}` },
                ],
              ],
            },
          }).catch(() => {});
        } catch (err) {
          await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: `⚠️ Không quét được sổ tiết kiệm: ${escapeHtml(err instanceof Error ? err.message : 'Lỗi AI Vision')}`,
            parse_mode: 'HTML',
          }).catch(() => {});
        }
        return;
      }

      if (action === 'savesav') {
        const ext = draft.savings_extraction;
        if (draft.status === 'saved' || !ext || !ext.principal || ext.principal <= 0) {
          await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: '⚠️ Dữ liệu sổ tiết kiệm không hợp lệ hoặc thiếu số tiền gốc.',
          }).catch(() => {});
          return;
        }
        try {
          const created = await createSavingsBook(env.DB, {
            bank_code: ext.bank_code || ext.bank_name || 'OTHER',
            bank_name: ext.bank_name || undefined,
            book_name: ext.book_name || `Sổ tiết kiệm ${ext.bank_name || ''}`.trim() || 'Sổ tiết kiệm',
            account_number: ext.account_number || undefined,
            principal: Math.round(ext.principal),
            interest_rate_pct: ext.interest_rate_pct ?? 0,
            term_months: ext.term_months ?? 6,
            open_date: ext.open_date || undefined,
            maturity_date: ext.maturity_date || undefined,
            interest_payment_mode: ext.interest_payment_mode,
            rollover_mode: ext.rollover_mode,
            note: ext.note || undefined,
            image_data_url: draft.image_data_url ?? null,
          });
          await deleteSettingValue(env.DB, `tg_rcpt:${draftId}`);
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: [
              `✅ <b>Đã mở sổ tiết kiệm #${created.book.id}${created.book.image_data_url ? ' (kèm ảnh)' : ''}!</b>`,
              `🏦 <b>${escapeHtml(created.book.book_name)}</b> (${escapeHtml(created.book.bank_name)})`,
              `💰 Gốc: <code>${formatVND(created.book.principal)}</code> · ${created.book.interest_rate_pct}%/năm`,
              `📈 Lãi dự kiến: <code>+${formatVND(created.expected_interest)}</code>`,
            ].join('\n'),
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[{ text: '🐷 Xem Sổ tiết kiệm', callback_data: 'fin:savings' }]],
            },
          }).catch(() => {});
        } catch (err) {
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: `⚠️ Lưu sổ tiết kiệm thất bại: ${escapeHtml(err instanceof Error ? err.message : 'Lỗi DB')}`,
            parse_mode: 'HTML',
          }).catch(() => {});
        }
        return;
      }
      return;
    }

    const savViewMatch = data.match(/^sav:view:(\d+)$/);
    if (savViewMatch) {
      const bookId = Number(savViewMatch[1]);
      const msg = await buildSavingsDetailMessage(env.DB, bookId, origin);
      if (!msg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: '⚠️ Không tìm thấy sổ tiết kiệm này.',
          reply_markup: { inline_keyboard: [[{ text: '⬅️ Sổ tiết kiệm', callback_data: 'fin:savings' }]] },
        }).catch(() => {});
        return;
      }
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: msg.reply_markup,
      }).catch(() => {});
      return;
    }

    const savSettleAskMatch = data.match(/^sav:settle_ask:(\d+)$/);
    if (savSettleAskMatch) {
      const bookId = Number(savSettleAskMatch[1]);
      const found = await getSavingsBookSummaryLite(env.DB, bookId);
      const item = found && found.book.status === 'active' ? found : null;
      if (!item) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: '⚠️ Không tìm thấy sổ tiết kiệm đang gửi này.',
          reply_markup: { inline_keyboard: [[{ text: '⬅️ Sổ tiết kiệm', callback_data: 'fin:savings' }]] },
        }).catch(() => {});
        return;
      }
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: [
          `💸 <b>Xác nhận tất toán sổ?</b>`,
          `🏦 <b>${escapeHtml(item.book.book_name)}</b> (${escapeHtml(item.book.bank_name)})`,
          `💰 Gốc: <code>${formatVND(item.book.principal)}</code>`,
          `📈 Dự kiến nhận (đúng hạn): <code>${formatVND(item.expected_maturity_total)}</code>`,
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Xác nhận tất toán', callback_data: `sav:settle_ok:${bookId}` },
              { text: '⬅️ Quay lại', callback_data: `sav:view:${bookId}` },
            ],
          ],
        },
      }).catch(() => {});
      return;
    }

    const savSettleOkMatch = data.match(/^sav:settle_ok:(\d+)$/);
    if (savSettleOkMatch) {
      const bookId = Number(savSettleOkMatch[1]);
      try {
        const res = await settleSavingsBook(env.DB, bookId, {});
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: `✅ <b>Đã tất toán sổ ${escapeHtml(res.book.book_name)}!</b>\nSố tiền tất toán: <code>${formatVND(res.book.settled_amount ?? res.expected_maturity_total)}</code>`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: '🐷 Xem Sổ tiết kiệm', callback_data: 'fin:savings' }]],
          },
        }).catch(() => {});
      } catch (err) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: `⚠️ Tất toán thất bại: ${escapeHtml(err instanceof Error ? err.message : 'Lỗi')}`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: '⬅️ Quay lại', callback_data: 'fin:savings' }]],
          },
        }).catch(() => {});
      }
      return;
    }

    if (data === 'fin:portfolio' || data === 'fin:wallets' || data === 'fin:savings') {
      const msg =
        data === 'fin:wallets'
          ? await buildWalletsOverviewMessage(env.DB, origin)
          : data === 'fin:savings'
            ? await buildSavingsOverviewMessage(env.DB, origin)
            : await buildPortfolioOverviewMessage(env.DB, origin);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'ui:close') {
      const delRes = await telegramApiCall(token, 'deleteMessage', {
        chat_id: chatId,
        message_id: msgId,
      });
      if (!delRes.ok) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: '✅ Đã đóng.',
          reply_markup: { inline_keyboard: [] },
        });
      }
      return;
    }

    if (data === 'tx:hidekbd') {
      await telegramApiCall(token, 'editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: msgId,
        reply_markup: { inline_keyboard: [] },
      });
      return;
    }

    const debtListMatch = data.match(/^debt:list:(active|lend|borrow|overdue)$/);
    if (debtListMatch) {
      const msg = await buildDebtListMessage(env.DB, debtListMatch[1] as DebtBotFilter, origin);
      const isPhotoMsg = Boolean((cb.message as { photo?: unknown[] } | undefined)?.photo?.length);
      if (isPhotoMsg) {
        await telegramApiCall(token, 'deleteMessage', { chat_id: chatId, message_id: msgId }).catch(() => {});
        await sendTelegramMessage(token, chatId, msg.text, { reply_markup: msg.reply_markup });
      } else {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: msg.text,
          parse_mode: 'HTML',
          reply_markup: msg.reply_markup,
        });
      }
      return;
    }

    if (data === 'debt:chart') {
      const chart = await buildDebtChartPayload(env.DB, env);
      await sendTelegramPhoto(token, chatId, chart.png, chart.caption, {
        reply_markup: chart.reply_markup,
      });
      return;
    }

    if (data === 'debt:csv') {
      const csv = await exportDebtsCsv(env.DB);
      const filename = `so-vay-no-${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}.csv`;
      await sendTelegramDocument(
        token,
        chatId,
        csv,
        filename,
        '📤 File CSV danh sách Vay / Nợ hiện tại.',
      );
      return;
    }

    if (data === 'debt:new') {
      const promptRes = await sendTelegramMessage(
        token,
        chatId,
        [
          '➕ <b>Tạo khoản Vay / Nợ mới</b>',
          'Nhập theo mẫu: <code>cho_vay | Tên người | Số tiền | Nội dung</code>',
          'Hoặc đi vay: <code>di_vay | Tên người | Số tiền | Nội dung</code>',
          'VD: <code>cho_vay | Anh Minh | 2tr | Ứng tiền nhập hàng</code>',
          '• Gõ /cancel để hủy',
        ].join('\n'),
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'create_debt',
        prompt_msg_id: promptRes.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const debtViewMatch = data.match(/^debt:view:(\d+)$/);
    if (debtViewMatch) {
      const msg = await buildDebtDetailMessage(env.DB, Number(debtViewMatch[1]));
      if (!msg) {
        await sendTelegramMessage(token, chatId, 'Không tìm thấy khoản vay/nợ này.');
        return;
      }
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const debtPayPromptMatch = data.match(/^debt:pay:(\d+)$/);
    if (debtPayPromptMatch) {
      const debtId = Number(debtPayPromptMatch[1]);
      const d = await getDebtById(env.DB, debtId);
      if (!d) return;
      const promptRes = await sendTelegramMessage(
        token,
        chatId,
        [
          `💵 <b>Nhập số tiền ${d.direction === 'lend' ? 'thu nợ' : 'trả nợ'} cho ${escapeHtml(d.counterparty_name)}</b>`,
          `Còn lại: <b>${formatVND(d.remaining_amount)}</b>`,
          'Nhập: <code>số_tiền | ghi chú</code> (VD: <code>500k | CK VCB</code>)',
          '• Gõ /cancel để hủy',
        ].join('\n'),
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'pay_debt',
        debt_id: debtId,
        prompt_msg_id: promptRes.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const debtSettleMatch = data.match(/^debt:(settle|settle_tx):(\d+)$/);
    if (debtSettleMatch) {
      const withTx = debtSettleMatch[1] === 'settle_tx';
      const debtId = Number(debtSettleMatch[2]);
      const d = await getDebtById(env.DB, debtId);
      if (!d || d.remaining_amount <= 0) return;
      await addDebtPayment(env.DB, debtId, {
        amount: d.remaining_amount,
        note: 'Tất toán qua Telegram',
        create_transaction: withTx,
      });
      const updatedMsg = await buildDebtDetailMessage(env.DB, debtId);
      if (updatedMsg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: updatedMsg.text,
          parse_mode: 'HTML',
          reply_markup: updatedMsg.reply_markup,
        });
      }
      return;
    }

    const debtCancelMatch = data.match(/^debt:togglecancel:(\d+)$/);
    if (debtCancelMatch) {
      const debtId = Number(debtCancelMatch[1]);
      const d = await getDebtById(env.DB, debtId);
      if (!d) return;
      await updateDebt(env.DB, debtId, { status: d.status === 'cancelled' ? 'open' : 'cancelled' });
      const updatedMsg = await buildDebtDetailMessage(env.DB, debtId);
      if (updatedMsg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: updatedMsg.text,
          parse_mode: 'HTML',
          reply_markup: updatedMsg.reply_markup,
        });
      }
      return;
    }

    const debtDelMatch = data.match(/^debt:del:(\d+)$/);
    if (debtDelMatch) {
      await deleteDebt(env.DB, Number(debtDelMatch[1]));
      const listMsg = await buildDebtListMessage(env.DB, 'active', origin);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: listMsg.text,
        parse_mode: 'HTML',
        reply_markup: listMsg.reply_markup,
      });
      return;
    }

    if (data === 'tx:newmenu') {
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: '➕ <b>Ghi thu / chi thủ công</b>\nChọn loại giao dịch bạn muốn ghi:',
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '💸 Chi tiền (-)', callback_data: 'tx:new:debit' },
              { text: '💰 Thu tiền (+)', callback_data: 'tx:new:credit' },
            ],
            [{ text: '❌ Đóng', callback_data: 'ui:close' }],
          ],
        },
      });
      return;
    }

    const txNewDirMatch = data.match(/^tx:new:(debit|credit)$/);
    if (txNewDirMatch) {
      const dir = txNewDirMatch[1] as 'debit' | 'credit';
      const accounts = await listKnownAccounts(env.DB);
      const buttons: Array<Array<{ text: string; callback_data: string }>> = [];
      for (let i = 0; i < accounts.length; i += 2) {
        buttons.push(
          accounts.slice(i, i + 2).map((acc, offset) => {
            const labelAcc = acc.account_number.length > 10 ? `•••${acc.account_number.slice(-4)}` : acc.account_number;
            return {
              text: `${acc.bank_code} • ${labelAcc}`,
              callback_data: `tx:newacc:${dir}:k:${i + offset}`,
            };
          }),
        );
      }
      buttons.push([
        { text: '💵 Tiền mặt (CASH)', callback_data: `tx:newacc:${dir}:CASH` },
        { text: '⬅️ Quay lại', callback_data: 'tx:newmenu' },
      ]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: `${dir === 'debit' ? '💸 <b>Chi tiền (-)</b>' : '💰 <b>Thu tiền (+)</b>'}\nChọn tài khoản ${dir === 'debit' ? 'chi' : 'nhận'}:`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buttons },
      });
      return;
    }

    const txNewAccMatch = data.match(/^tx:newacc:(debit|credit):(CASH|k:\d+)$/);
    if (txNewAccMatch) {
      const dir = txNewAccMatch[1] as 'debit' | 'credit';
      const target = txNewAccMatch[2];
      let bankCode = 'CASH';
      let bankName = 'Tiền mặt / Ghi tay';
      let accountNumber: string | null = null;
      if (target.startsWith('k:')) {
        const idx = Number(target.slice(2));
        const accounts = await listKnownAccounts(env.DB);
        const picked = accounts[idx];
        if (picked) {
          bankCode = picked.bank_code;
          bankName = picked.bank_name;
          accountNumber = picked.account_number;
        }
      }
      const promptRes = await sendTelegramMessage(
        token,
        chatId,
        [
          `${dir === 'debit' ? '💸 <b>Ghi chi</b>' : '💰 <b>Ghi thu</b>'} từ <b>${escapeHtml(bankName)}</b>${accountNumber ? ` (<code>${escapeHtml(accountNumber)}</code>)` : ''}`,
          'Nhập: <code>số_tiền | nội dung</code> (VD: <code>150k | Ăn trưa</code>)',
          '• Gõ /cancel để hủy',
        ].join('\n'),
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'create_tx',
        tx_type: dir,
        bank_code: bankCode,
        bank_name: bankName,
        account_number: accountNumber,
        prompt_msg_id: promptRes.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const txSetAccMatch = data.match(/^tx:setacc:(\d+)$/);
    if (txSetAccMatch) {
      const txId = Number(txSetAccMatch[1]);
      const tx = await getTransactionDetail(env.DB, txId);
      if (!tx) return;
      const accounts = await listKnownAccounts(env.DB);
      const buttons: Array<Array<{ text: string; callback_data: string }>> = [];
      for (let i = 0; i < accounts.length; i += 2) {
        const pair = accounts.slice(i, i + 2).map((acc, offset) => {
          const labelAcc = acc.account_number.length > 10 ? `•••${acc.account_number.slice(-4)}` : acc.account_number;
          const isCurrent =
            tx.bank_code.toUpperCase() === acc.bank_code.toUpperCase() &&
            normalizeAccountNumber(tx.account_number) === normalizeAccountNumber(acc.account_number);
          return {
            text: `${isCurrent ? '✅ ' : ''}${acc.bank_code} • ${labelAcc}`,
            callback_data: `tx:pickacc:${txId}:k:${i + offset}`,
          };
        });
        buttons.push(pair);
      }
      const isCash = tx.bank_code.toUpperCase() === 'CASH';
      buttons.push([
        {
          text: `${isCash ? '✅ ' : ''}💵 Tiền mặt (CASH)`,
          callback_data: `tx:pickacc:${txId}:CASH`,
        },
        { text: '⬅️ Quay lại chi tiết GD', callback_data: `tx:view:${txId}` },
      ]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: `🏦 <b>Chọn tài khoản cho giao dịch #${txId}</b>\nSố tiền: <b>${formatVND(tx.amount)}</b>\nHiện tại: <b>${escapeHtml(tx.bank_name || tx.bank_code)}</b>${tx.account_number ? ` (<code>${escapeHtml(tx.account_number)}</code>)` : ''}`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buttons },
      });
      return;
    }

    const txPickAccMatch = data.match(/^tx:pickacc:(\d+):(CASH|k:\d+)$/);
    if (txPickAccMatch) {
      const txId = Number(txPickAccMatch[1]);
      const target = txPickAccMatch[2];
      if (target === 'CASH') {
        await updateTransaction(env.DB, txId, {
          bank_code: 'CASH',
          bank_name: 'Tiền mặt / Ghi tay',
          account_number: null,
        });
      } else if (target.startsWith('k:')) {
        const idx = Number(target.slice(2));
        const accounts = await listKnownAccounts(env.DB);
        const picked = accounts[idx];
        if (picked) {
          await updateTransaction(env.DB, txId, {
            bank_code: picked.bank_code,
            bank_name: picked.bank_name,
            account_number: picked.account_number,
          });
        }
      }
      const msg = await buildTxDetailMessage(env.DB, txId);
      if (msg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: msg.text,
          parse_mode: 'HTML',
          reply_markup: msg.reply_markup,
        });
      }
      return;
    }

    const txToDebtMenuMatch = data.match(/^tx:todebt:(\d+)$/);
    if (txToDebtMenuMatch) {
      const txId = Number(txToDebtMenuMatch[1]);
      const tx = await getTransactionDetail(env.DB, txId);
      if (!tx) return;
      if (tx.linked_debt) {
        const msg = await buildDebtDetailMessage(env.DB, tx.linked_debt.id);
        if (msg) {
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: msg.text,
            parse_mode: 'HTML',
            reply_markup: msg.reply_markup,
          });
          return;
        }
      }
      const matchDir = tx.transaction_type === 'credit' ? 'lend' : 'borrow';
      const { items: openDebts } = await listDebts(env.DB, { status: 'active', direction: matchDir });
      const attachRows = openDebts.slice(0, 3).map((d) => [
        {
          text: `💵 Gắn ${d.direction === 'lend' ? 'thu nợ' : 'trả nợ'}: ${d.counterparty_name} (${formatVND(d.remaining_amount)})`,
          callback_data: `tx:paydebt:${tx.id}:${d.id}`,
        },
      ]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: [
          `📒 <b>Chuyển giao dịch #${tx.id} (${formatVND(tx.amount)}) sang Vay / Nợ</b>`,
          `Đối ứng: <b>${escapeHtml(tx.sender_name || 'Chưa rõ')}</b>`,
          `Nội dung: <i>${escapeHtml(tx.description || '—')}</i>`,
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '↗️ Tạo khoản Cho vay', callback_data: `tx:mkdebt:${tx.id}:lend` },
              { text: '↙️ Tạo khoản Đi vay', callback_data: `tx:mkdebt:${tx.id}:borrow` },
            ],
            ...attachRows,
            [{ text: '⬅️ Quay lại chi tiết GD', callback_data: `tx:view:${tx.id}` }],
          ],
        },
      });
      return;
    }

    const txMkDebtMatch = data.match(/^tx:mkdebt:(\d+):(lend|borrow)$/);
    if (txMkDebtMatch) {
      const txId = Number(txMkDebtMatch[1]);
      const dir = txMkDebtMatch[2] as 'lend' | 'borrow';
      const tx = await getTransactionDetail(env.DB, txId);
      if (!tx) return;
      const created = await createDebt(env.DB, {
        direction: dir,
        counterparty_name: tx.sender_name || 'Đối tác',
        title: tx.description || `Giao dịch #${tx.id}`,
        principal_amount: tx.amount,
        started_at: (tx.transaction_date || tx.created_at).slice(0, 10),
        note: `Tạo từ giao dịch #${tx.id} qua Telegram`,
        linked_transaction_id: tx.id,
        create_transaction: false,
      });
      const detailMsg = await buildDebtDetailMessage(env.DB, created.id);
      if (detailMsg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: detailMsg.text,
          parse_mode: 'HTML',
          reply_markup: detailMsg.reply_markup,
        });
      }
      return;
    }

    const txPayDebtMatch = data.match(/^tx:paydebt:(\d+):(\d+)$/);
    if (txPayDebtMatch) {
      const txId = Number(txPayDebtMatch[1]);
      const debtId = Number(txPayDebtMatch[2]);
      const tx = await getTransactionDetail(env.DB, txId);
      if (!tx) return;
      await addDebtPayment(env.DB, debtId, {
        amount: tx.amount,
        paid_at: (tx.transaction_date || tx.created_at).slice(0, 10),
        note: tx.description || `Thanh toán từ GD #${tx.id}`,
        linked_transaction_id: tx.id,
        create_transaction: false,
      });
      const detailMsg = await buildDebtDetailMessage(env.DB, debtId);
      if (detailMsg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: detailMsg.text,
          parse_mode: 'HTML',
          reply_markup: detailMsg.reply_markup,
        });
      }
      return;
    }

    const chartMatch = data.match(/^rptchart:(today|7d|month|year)(?::(pie_debit_tag|pie_credit_tag|pie_bank|pie_inout|pie_assets|pie_liabilities|pie_networth|bar))?$/);
    if (chartMatch) {
      const period = chartMatch[1] as ReportChartPeriod;
      const mode = (chartMatch[2] || 'pie_debit_tag') as ReportChartMode;
      const chart = await buildReportChartPayload(env.DB, period, mode, env);
      const isPhotoMsg = Boolean((cb.message as { photo?: unknown[] } | undefined)?.photo?.length);
      if (isPhotoMsg) {
        await telegramApiCall(token, 'deleteMessage', { chat_id: chatId, message_id: msgId }).catch(() => {});
      }
      await sendTelegramPhoto(token, chatId, chart.png, chart.caption, {
        reply_markup: chart.reply_markup,
      });
      return;
    }

    const fullRptMatch = data.match(/^rpt:full:(today|7d|month|year)$/);
    if (fullRptMatch) {
      const period = fullRptMatch[1] as ReportChartPeriod;
      const msg = await buildFullFinancialReportMessage(env.DB, period, env, origin);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'rpt:today' || data === 'rpt:7d' || data === 'rpt:month' || data === 'rpt:year') {
      const period = data === 'rpt:7d' ? '7d' : data === 'rpt:month' ? 'month' : data === 'rpt:year' ? 'year' : 'today';
      const msg = await buildReportMessage(env.DB, period);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const expMenuMatch = data.match(/^expmenu:(today|7d|month|year|all):(0|1|2)$/);
    if (expMenuMatch) {
      const period = expMenuMatch[1] as 'today' | '7d' | 'month' | 'year' | 'all';
      const modeFlag = expMenuMatch[2] as '0' | '1' | '2';
      const menu = buildExportCsvMenu(period, modeFlag);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: menu.text,
        parse_mode: 'HTML',
        reply_markup: menu.reply_markup,
      });
      return;
    }

    const expMatch = data.match(/^exp:(today|7d|month|year|all)(?::(all|credit|debit)(?::(0|1|2)(?::(\d+))?)?)?$/);
    if (expMatch) {
      const period = expMatch[1] as 'today' | '7d' | 'month' | 'year' | 'all';
      const dir = (expMatch[2] || 'all') as 'all' | 'credit' | 'debit';
      const modeFlag: '0' | '1' | '2' =
        expMatch[3] === '1' ? '1' : expMatch[3] === '2' ? '2' : '0';
      const tagId = expMatch[4] ? Number(expMatch[4]) : undefined;
      const today = vnDateStr(0);
      const dateFrom =
        period === 'today'
          ? today
          : period === '7d'
            ? vnDateStr(-6)
            : period === 'month'
              ? vnMonthStartStr()
              : period === 'year'
                ? vnYearStartStr()
                : undefined;
      const csv = await exportTransactionsCsv(env.DB, {
        date_from: dateFrom,
        date_to: dateFrom ? today : undefined,
        type: dir === 'all' ? undefined : dir,
        report_visibility: modeFlag === '2' ? 'hidden' : modeFlag === '1' ? 'all' : 'visible',
        tag_id: tagId,
      });
      const dirLabel = dir === 'credit' ? 'Tiền vào (Thu)' : dir === 'debit' ? 'Tiền ra (Chi)' : 'Tất cả';
      const periodLabel =
        period === 'today'
          ? `Hôm nay (${today})`
          : period === '7d'
            ? `7 ngày (${dateFrom} → ${today})`
            : period === 'month'
              ? `Tháng này (${dateFrom} → ${today})`
              : period === 'year'
                ? `Năm nay (${dateFrom} → ${today})`
                : 'Tất cả thời gian';
      const hiddenLabel =
        modeFlag === '2'
          ? 'Chỉ GD ẩn BC'
          : modeFlag === '1'
            ? 'Gồm cả GD ẩn BC'
            : 'Chỉ GD tính BC';
      const tagSuffix = tagId ? ` · Thẻ #${tagId}` : '';
      const payloadCsv = csv.startsWith('\uFEFF') ? csv : `\uFEFF${csv}`;
      await sendTelegramDocument(
        token,
        chatId,
        `finmark-${period}-${dir}-${today}.csv`,
        payloadCsv,
        'text/csv; charset=utf-8',
        `📤 CSV ${dirLabel} · ${periodLabel} · ${hiddenLabel}${tagSuffix}`,
      );
      return;
    }

    const txsMatch = data.match(/^txs:(all|credit|debit):(\d+)$/);
    if (txsMatch) {
      const msg = await buildRecentTxMessage(
        env.DB,
        txsMatch[1] as 'all' | 'credit' | 'debit',
        Number(txsMatch[2]),
      );
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const txViewMatch = data.match(/^tx:view:(\d+)(?:\|(.+))?$/);
    if (txViewMatch) {
      const backCb = txViewMatch[2] || 'txs:all:1';
      const msg = await buildTxDetailMessage(env.DB, Number(txViewMatch[1]), 1, backCb);
      if (msg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: msg.text,
          parse_mode: 'HTML',
          reply_markup: msg.reply_markup,
        });
      }
      return;
    }

    const txRetryMatch = data.match(/^tx:retry:(\d+)$/);
    if (txRetryMatch) {
      const txId = Number(txRetryMatch[1]);
      const detail = await getTransactionDetail(env.DB, txId);
      if (detail) {
        const retryRes = await retryTransactionDeliveries(env.DB, detail, settings, env.ALLOW_LOCAL_WEBHOOKS === 'true');
        const teleNote = retryRes.telegram.skipped
          ? ''
          : retryRes.telegram.ok
            ? '\n✅ Đã gửi lại thông báo Telegram.'
            : `\n⚠️ Telegram lỗi: ${escapeHtml(retryRes.telegram.description || 'Không xác định')}`;
        await sendTelegramMessage(
          token,
          chatId,
          `🔄 Đã kích hoạt gửi lại cho GD <code>#${txId}</code>.${teleNote}`,
        );
      }
      return;
    }

    const rptCatMatch = data.match(/^rpt:cat:(debit|credit)(?::(\d{4}-\d{2}))?$/);
    if (rptCatMatch) {
      const direction = rptCatMatch[1] === 'credit' ? 'credit' : 'debit';
      const monthKey = rptCatMatch[2] || new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
      const [rep, bud] = await Promise.all([
        getCategoryReport(env.DB, { month_key: monthKey, direction }),
        direction === 'debit' ? getCategoryBudgetSummary(env.DB, monthKey).catch(() => null) : Promise.resolve(null),
      ]);
      const lines: string[] = [
        `📂 <b>BÁO CÁO ${direction === 'debit' ? 'CHI TIÊU' : 'THU NHẬP'} THEO DANH MỤC (${monthKey})</b>`,
        `Tổng: <b>${formatVND(rep.grand_total)}</b>`,
      ];
      if (direction === 'debit' && bud && bud.total_budget != null) {
        const diff = (bud.over_amount || 0) > 0
          ? `Vượt <b>${formatVND(bud.over_amount || 0)}</b>`
          : `Còn <b>${formatVND(bud.remaining_amount || 0)}</b>`;
        lines.push(`Ngân sách: <b>${formatVND(bud.total_budget)}</b> · ${diff}`);
      }
      lines.push('');
      if (rep.groups.length === 0) {
        lines.push('Chưa có giao dịch được tính vào báo cáo trong tháng này.');
      } else {
        for (const g of rep.groups.slice(0, 12)) {
          lines.push(`• <b>${escapeHtml(g.name)}</b>: ${formatVND(g.total_amount)} (${g.pct}% · ${g.tx_count} GD)`);
          for (const ch of g.children.slice(0, 5)) {
            lines.push(`   ↳ ${escapeHtml(ch.name)}: ${formatVND(ch.total_amount)} (${ch.pct}%)`);
          }
        }
      }
      const [y, m] = monthKey.split('-').map(Number);
      const prevD = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
      const nextD = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: direction === 'debit' ? '✅ Chi tiêu' : 'Chi tiêu', callback_data: `rpt:cat:debit:${monthKey}` },
              { text: direction === 'credit' ? '✅ Thu nhập' : 'Thu nhập', callback_data: `rpt:cat:credit:${monthKey}` },
            ],
            [
              { text: `⬅️ ${prevD}`, callback_data: `rpt:cat:${direction}:${prevD}` },
              { text: `${nextD} ➡️`, callback_data: `rpt:cat:${direction}:${nextD}` },
            ],
            [
              { text: '📊 Báo cáo chung', callback_data: 'rpt:month' },
              { text: '❌ Đóng', callback_data: 'ui:close' },
            ],
          ],
        },
      });
      return;
    }

    const catPickMatch = data.match(/^tx:catpick:(\d+)(?::(\d+))?$/);
    if (catPickMatch) {
      const txId = Number(catPickMatch[1]);
      const page = Math.max(1, Number(catPickMatch[2] || 1));
      const allCatsWithHidden = await listCategories(env.DB, true);
      const visibleCats = allCatsWithHidden.filter((c) => !c.is_hidden);
      const txDetail = await getTransactionDetail(env.DB, txId);
      const parentMap = new Map(allCatsWithHidden.filter((c) => c.parent_id === null).map((c) => [c.id, c.name]));
      const dirCats = txDetail
        ? visibleCats.filter((c) => c.direction === 'both' || c.direction === txDetail.transaction_type)
        : visibleCats;
      const listToPick = dirCats.length > 0 ? dirCats : visibleCats;
      const perPage = 8;
      const totalPages = Math.max(1, Math.ceil(listToPick.length / perPage));
      const safePage = Math.min(totalPages, page);
      const slice = listToPick.slice((safePage - 1) * perPage, safePage * perPage);
      const rows: Array<Array<{ text: string; callback_data: string }>> = [];
      for (let i = 0; i < slice.length; i += 2) {
        rows.push(
          slice.slice(i, i + 2).map((c) => {
            const selected = txDetail?.category_id === c.id;
            const prefix = selected ? '✅ ' : c.parent_id ? '• ' : '📂 ';
            return {
              text: `${prefix}${c.name}`.slice(0, 30),
              callback_data: `tx:setcat:${txId}:${c.id}`,
            };
          }),
        );
      }
      const navRow: Array<{ text: string; callback_data: string }> = [];
      if (safePage > 1) navRow.push({ text: '⬅️ Trước', callback_data: `tx:catpick:${txId}:${safePage - 1}` });
      if (safePage < totalPages) navRow.push({ text: 'Sau ➡️', callback_data: `tx:catpick:${txId}:${safePage + 1}` });
      if (navRow.length > 0) rows.push(navRow);
      const bottomRow: Array<{ text: string; callback_data: string }> = [];
      if (txDetail?.category_id) {
        bottomRow.push({ text: '✖️ Bỏ danh mục', callback_data: `tx:setcat:${txId}:0` });
      }
      bottomRow.push({ text: '↩️ Quay lại GD', callback_data: `tx:view:${txId}` });
      rows.push(bottomRow);
      const currentCat = txDetail?.category_id ? allCatsWithHidden.find((c) => c.id === txDetail.category_id) : undefined;
      const curLabel = currentCat
        ? `${currentCat.parent_id && parentMap.get(currentCat.parent_id) ? `${parentMap.get(currentCat.parent_id)} › ` : ''}${currentCat.name}`
        : 'Chưa phân loại';
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: `📂 <b>CHỌN DANH MỤC CHO GD #${txId}</b>\nHiện tại: <i>${escapeHtml(curLabel)}</i>\nTrang ${safePage}/${totalPages}`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: rows },
      });
      return;
    }

    const setCatMatch = data.match(/^tx:setcat:(\d+):(\d+)$/);
    if (setCatMatch) {
      const txId = Number(setCatMatch[1]);
      const catId = Number(setCatMatch[2]);
      await setTransactionCategory(env.DB, txId, catId > 0 ? catId : null);
      const allCats = await listCategories(env.DB, true);
      const picked = catId > 0 ? allCats.find((c) => c.id === catId) : undefined;
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: picked
          ? `✅ Đã gắn danh mục <b>${escapeHtml(picked.name)}</b> cho GD <code>#${txId}</code>.`
          : `✅ Đã gỡ danh mục của GD <code>#${txId}</code>.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '📂 Đổi danh mục', callback_data: `tx:catpick:${txId}:1` },
              { text: '↩️ Xem lại GD', callback_data: `tx:view:${txId}` },
            ],
          ],
        },
      });
      return;
    }

    const tagsListMatch = data.match(/^(?:tags:list|tagmenu)(?::(\d+))?$/);
    if (tagsListMatch) {
      const msg = await buildTagsMenuMessage(env.DB, Number(tagsListMatch[1] || 1));
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const tagFilterMatch = data.match(/^tag:filter:(\d+):(\d+)$/);
    if (tagFilterMatch) {
      const msg = await buildTagFilteredTxMessage(
        env.DB,
        Number(tagFilterMatch[1]),
        Number(tagFilterMatch[2]),
      );
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'ui:noop') return;

    const txToggleReportMatch = data.match(/^tx:togglereport:(\d+)(?:\|(.+))?$/);
    if (txToggleReportMatch) {
      const txId = Number(txToggleReportMatch[1]);
      const backCb = txToggleReportMatch[2];
      const existing = await getTransactionDetail(env.DB, txId);
      if (!existing) return;
      const updated = await updateTransaction(env.DB, txId, {
        exclude_from_report: !existing.exclude_from_report,
      });
      if (!updated) return;
      if (backCb) {
        const msg = await buildTxDetailMessage(env.DB, txId, 1, backCb);
        if (msg) {
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: msg.text,
            parse_mode: 'HTML',
            reply_markup: msg.reply_markup,
          });
        }
      } else {
        const [allTags, channelCtx] = await Promise.all([
          listTransactionTags(env.DB),
          resolveTransactionChannelContext(env.DB),
        ]);
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: formatTransactionAlertHtml(updated.transaction, channelCtx),
          parse_mode: 'HTML',
          reply_markup: buildTransactionInlineKeyboard(updated.transaction, allTags),
        });
      }
      return;
    }

    const txTagPageMatch = data.match(/^tx:tagpage:(\d+):(\d+)$/);
    if (txTagPageMatch) {
      const txId = Number(txTagPageMatch[1]);
      const tagPage = Number(txTagPageMatch[2]);
      const [tx, allTags] = await Promise.all([
        getTransactionDetail(env.DB, txId),
        listTransactionTags(env.DB),
      ]);
      if (!tx) return;
      await telegramApiCall(token, 'editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: msgId,
        reply_markup: buildTransactionInlineKeyboard(tx, allTags, tagPage),
      });
      return;
    }

    const txTagMatch = data.match(/^tx:tag:(\d+):(\d+)(?::(\d+))?$/);
    if (txTagMatch) {
      const txId = Number(txTagMatch[1]);
      const tagId = Number(txTagMatch[2]);
      const tagPage = Number(txTagMatch[3] || 1);
      const tx = await getTransactionDetail(env.DB, txId);
      if (!tx) return;
      const currentIds = (tx.tags || []).map((t) => t.id);
      const nextIds = currentIds.includes(tagId)
        ? currentIds.filter((x) => x !== tagId)
        : [...currentIds, tagId];
      const updatedTags = await setTransactionTags(env.DB, txId, nextIds);
      tx.tags = updatedTags;
      const [allTags, channelCtx] = await Promise.all([
        listTransactionTags(env.DB),
        resolveTransactionChannelContext(env.DB),
      ]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: formatTransactionAlertHtml(tx, channelCtx),
        parse_mode: 'HTML',
        reply_markup: buildTransactionInlineKeyboard(tx, allTags, tagPage),
      });
      return;
    }

    const txdTagPageMatch = data.match(/^txd:tagpage:(\d+):(\d+)$/);
    if (txdTagPageMatch) {
      const txId = Number(txdTagPageMatch[1]);
      const tagPage = Number(txdTagPageMatch[2]);
      const msg = await buildTxDetailMessage(env.DB, txId, tagPage);
      if (!msg) return;
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const txdTagMatch = data.match(/^txd:tag:(\d+):(\d+)(?::(\d+))?$/);
    if (txdTagMatch) {
      const txId = Number(txdTagMatch[1]);
      const tagId = Number(txdTagMatch[2]);
      const tagPage = Number(txdTagMatch[3] || 1);
      const tx = await getTransactionDetail(env.DB, txId);
      if (!tx) return;
      const currentIds = (tx.tags || []).map((t) => t.id);
      const nextIds = currentIds.includes(tagId)
        ? currentIds.filter((x) => x !== tagId)
        : [...currentIds, tagId];
      await setTransactionTags(env.DB, txId, nextIds);
      const msg = await buildTxDetailMessage(env.DB, txId, tagPage);
      if (!msg) return;
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const txCardMatch = data.match(/^tx:card:(\d+)$/);
    if (txCardMatch) {
      const txId = Number(txCardMatch[1]);
      const [tx, allTags, channelCtx] = await Promise.all([
        getTransactionDetail(env.DB, txId),
        listTransactionTags(env.DB),
        resolveTransactionChannelContext(env.DB),
      ]);
      if (!tx) return;
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: formatTransactionAlertHtml(tx, channelCtx),
        parse_mode: 'HTML',
        reply_markup: buildTransactionInlineKeyboard(tx, allTags),
      });
      return;
    }

    const txEditPromptMatch = data.match(/^tx:editprompt:(\d+)$/);
    if (txEditPromptMatch) {
      const txId = Number(txEditPromptMatch[1]);
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          `✏️ <b>Nhập nội dung mới cho GD #${txId}</b> (hoặc <code>số_tiền | nội_dung</code>):`,
          '• Gõ /empty để xóa trắng nội dung',
          '• Gõ /cancel để hủy',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'edit_tx',
        tx_id: txId,
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const txNotePromptMatch = data.match(/^tx:noteprompt:(\d+)$/);
    if (txNotePromptMatch) {
      const txId = Number(txNotePromptMatch[1]);
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          `🗒️ <b>Nhập ghi chú cho GD #${txId}</b> <i>(nội dung gốc của thanh toán vẫn được giữ nguyên)</i>:`,
          '• Gõ /empty để xóa ghi chú',
          '• Gõ /cancel để hủy',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'edit_note',
        tx_id: txId,
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const txAddTagPromptMatch = data.match(/^tx:addtagprompt:(\d+)$/);
    if (txAddTagPromptMatch) {
      const txId = Number(txAddTagPromptMatch[1]);
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          `➕ <b>Nhập tên thẻ mới để tạo & gắn cho GD #${txId}:</b>`,
          '• Gõ /cancel để hủy',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'add_tag',
        tx_id: txId,
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const txDelTagMenuMatch = data.match(/^tx:deltagmenu:(\d+)$/);
    if (txDelTagMenuMatch) {
      const txId = Number(txDelTagMenuMatch[1]);
      const allTags = await listTransactionTags(env.DB);
      const rows: Array<Array<{ text: string; callback_data: string }>> = [];
      for (let i = 0; i < allTags.length; i += 2) {
        rows.push(
          allTags.slice(i, i + 2).map((tg) => ({
            text: `🗑️ Xóa "${tg.name}"`,
            callback_data: `tx:deltag:${txId}:${tg.id}`,
          })),
        );
      }
      rows.push([
        { text: '⬅️ Quay lại giao dịch', callback_data: `tx:card:${txId}` },
        { text: '❌ Đóng', callback_data: 'ui:close' },
      ]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: `🏷️ <b>Chọn thẻ muốn xóa khỏi hệ thống</b> (GD #${txId}):`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: rows },
      });
      return;
    }

    const txDelTagMatch = data.match(/^tx:deltag:(\d+):(\d+)$/);
    if (txDelTagMatch) {
      const txId = Number(txDelTagMatch[1]);
      const tagId = Number(txDelTagMatch[2]);
      await deleteTransactionTag(env.DB, tagId);
      const [tx, allTags, channelCtx] = await Promise.all([
        getTransactionDetail(env.DB, txId),
        listTransactionTags(env.DB),
        resolveTransactionChannelContext(env.DB),
      ]);
      if (tx) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: formatTransactionAlertHtml(tx, channelCtx),
          parse_mode: 'HTML',
          reply_markup: buildTransactionInlineKeyboard(tx, allTags),
        });
      }
      return;
    }

    const txDelMatch = data.match(/^tx:del:(\d+)$/);
    if (txDelMatch) {
      const txId = Number(txDelMatch[1]);
      await deleteTransactionsByIds(env.DB, [txId]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: `🗑️ Đã xóa giao dịch <code>#${txId}</code> khỏi sổ.`,
        parse_mode: 'HTML',
      });
      return;
    }

    const boxMatch = data.match(/^box:(inbox|spam)(?::(\d+))?$/);
    if (boxMatch) {
      const msg = await buildInboundBoxMessage(
        env.DB,
        boxMatch[1] === 'spam' ? 'spam' : 'inbox',
        Number(boxMatch[2] || 1),
      );
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const evReparseMatch = data.match(/^ev:reparse:(\d+)$/);
    if (evReparseMatch) {
      const evId = Number(evReparseMatch[1]);
      try {
        const out = await reparseInboundEventWithAi({ db: env.DB, env, eventId: evId });
        await sendTelegramMessage(
          token,
          chatId,
          out.ok && out.transaction
            ? `✅ AI đã ghi sổ tin <code>#${evId}</code> → GD <code>#${out.transaction.id}</code> (${formatVND(out.transaction.amount)})`
            : `ℹ️ Tin <code>#${evId}</code>: ${escapeHtml(out.message)}`,
        );
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `⚠️ Lỗi phân tích tin <code>#${evId}</code>: ${escapeHtml(err instanceof Error ? err.message : 'Lỗi')}`,
        );
      }
      return;
    }

    const evDelMatch = data.match(/^ev:del:(\d+)$/);
    if (evDelMatch) {
      const evId = Number(evDelMatch[1]);
      await deleteInboundEvent(env.DB, evId);
      await sendTelegramMessage(token, chatId, `🗑️ Đã xóa tin đến <code>#${evId}</code>.`);
      return;
    }

    const plCancelMatch = data.match(/^pl:cancel:(\d+)$/);
    if (plCancelMatch) {
      await cancelPaymentLink(env.DB, Number(plCancelMatch[1]));
      await sendTelegramMessage(token, chatId, `❌ Đã hủy link thanh toán #${plCancelMatch[1]}.`);
      return;
    }

    const qrCancelMatch = data.match(/^qr:cancel:([A-Za-z0-9_-]+)$/);
    if (qrCancelMatch) {
      const code = qrCancelMatch[1];
      const sess = await env.DB
        .prepare("SELECT id, payment_link_id FROM telegram_qr_sessions WHERE order_code = ? AND status = 'pending' LIMIT 1")
        .bind(code)
        .first<{ id: number; payment_link_id: number | null }>();
      if (sess) {
        await env.DB
          .prepare("UPDATE telegram_qr_sessions SET status = 'cancelled' WHERE id = ?")
          .bind(sess.id)
          .run();
        if (sess.payment_link_id) {
          await cancelPaymentLink(env.DB, Number(sess.payment_link_id)).catch(() => {});
        }
      }
      await telegramApiCall(token, 'deleteMessage', { chat_id: chatId, message_id: msgId }).catch(() => {});
      await sendTelegramMessage(token, chatId, `❌ Đã hủy và xóa mã VietQR (<code>${escapeHtml(code)}</code>).`, {
        reply_markup: { inline_keyboard: [[{ text: '❌ Đóng', callback_data: 'ui:close' }]] },
      });
      return;
    }

    if (data === 'cfg:home' || /^cfg:sec:(home|banks|ai|tele|prefs|users|backup|menu)$/.test(data)) {
      const sec = (data === 'cfg:home' ? 'home' : data.split(':')[2]) as TelegramSettingsSection;
      const msg = await buildQuickSettingsMessage(env.DB, env, sec);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const menuToggleMatch = data.match(/^cfg:menu:toggle:([a-z_]+)$/);
    if (menuToggleMatch) {
      const btnId = menuToggleMatch[1] as TelegramMenuButtonId;
      const current = normalizeTelegramMenuButtons(settings.telegram_menu_buttons);
      const next = current.includes(btnId)
        ? current.filter((x) => x !== btnId)
        : [...current, btnId];
      await updateSettings(env.DB, { telegram_menu_buttons: next }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'menu');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const menuPresetMatch = data.match(/^cfg:menu:preset:(compact|cashier|full|empty)$/);
    if (menuPresetMatch) {
      const presetKey = menuPresetMatch[1] as 'compact' | 'cashier' | 'full' | 'empty';
      const nextBtns: TelegramMenuButtonId[] =
        presetKey === 'empty' ? [] : [...TELEGRAM_MENU_PRESETS[presetKey].buttons];
      const nextCols: 2 | 3 = presetKey === 'empty' ? 3 : TELEGRAM_MENU_PRESETS[presetKey].columns;
      await updateSettings(env.DB, { telegram_menu_buttons: nextBtns, telegram_menu_columns: nextCols }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'menu');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const menuColsMatch = data.match(/^cfg:menu:cols:(2|3)$/);
    if (menuColsMatch) {
      await updateSettings(env.DB, { telegram_menu_columns: Number(menuColsMatch[1]) === 2 ? 2 : 3 }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'menu');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:menu:apply') {
      const freshSettings = await getSettings(env.DB, env);
      const activeBtns = normalizeTelegramMenuButtons(freshSettings.telegram_menu_buttons);
      await sendTelegramMessage(
        token,
        chatId,
        activeBtns.length > 0
          ? `✅ Đã cập nhật bàn phím nhanh Telegram (${activeBtns.length} nút).`
          : '✅ Đã ẩn bàn phím nhanh Telegram (gõ /menu hoặc /caidat bất cứ lúc nào để mở lại).',
        { reply_markup: getQuickReplyKeyboard(freshSettings) },
      );
      return;
    }

    if (data === 'cfg:tele:toggle') {
      await updateSettings(env.DB, { telegram_enabled: !settings.telegram_enabled }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'tele');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:aitelenotify:toggle') {
      await updateSettings(env.DB, { ai_fallback_telegram_notify: !settings.ai_fallback_telegram_notify }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'ai');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:autocard:toggle') {
      await updateSettings(env.DB, { auto_create_credit_cards: !settings.auto_create_credit_cards }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'banks');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:whitelist:toggle') {
      await updateSettings(env.DB, { strict_email_whitelist: !settings.strict_email_whitelist }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'ai');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const debounceMatch = data.match(/^cfg:debounce:(\d+)$/);
    if (debounceMatch) {
      const ms = Math.min(5000, Math.max(0, Number(debounceMatch[1]) || 0));
      await updateSettings(env.DB, { search_debounce_ms: ms }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'prefs');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:chartscale:custom') {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          '🖼️ <b>Nhập chất lượng ảnh biểu đồ báo cáo tuỳ chỉnh</b>',
          '',
          'Bạn có thể nhập một trong hai kiểu:',
          '• Hệ số phóng đại từ <code>1</code> đến <code>4</code> (VD: <code>1.5</code>, <code>2.5</code>, <code>3</code>)',
          '• Hoặc chiều rộng px từ <code>640</code> đến <code>2560</code> (VD: <code>1280</code>, <code>1600</code>, <code>1920</code>)',
          '',
          '• Gõ /cancel để huỷ',
        ].join('\n'),
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'chart_scale',
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const chartScaleMatch = data.match(/^cfg:chartscale:(\d+(?:\.\d+)?)$/);
    if (chartScaleMatch) {
      const nextScale = normalizeChartImageScale(chartScaleMatch[1]);
      await updateSettings(env.DB, { chart_image_scale: nextScale }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'prefs');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const ccRemindMatch = data.match(/^cfg:ccremind:((?:[01]\d|2[0-3]):[0-5]\d)$/);
    if (ccRemindMatch) {
      await updateSettings(env.DB, { credit_card_reminder_time: ccRemindMatch[1] }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'banks');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:backup:s3upload') {
      try {
        const backup = await exportFullBackup(env.DB, { includeSecrets: true });
        const ts = new Date(Date.now() + 7 * 3600 * 1000).toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const uploaded = await s3PutBackupObject(
          {
            endpoint: settings.backup_s3_endpoint,
            region: settings.backup_s3_region,
            bucket: settings.backup_s3_bucket,
            prefix: settings.backup_s3_prefix,
            accessKeyId: settings.backup_s3_access_key,
            secretAccessKey: settings.backup_s3_secret_key,
          },
          `finmark-backup-${ts}.json`,
          JSON.stringify(backup, null, 2),
        );
        await sendTelegramMessage(
          token,
          chatId,
          `☁️ <b>Đã sao lưu lên S3/R2 thành công</b>\n• File: <code>${escapeHtml(uploaded.key)}</code>\n• Dung lượng: <b>${Math.max(1, Math.round(uploaded.size / 1024))} KB</b> (${backup.counts?.transactions ?? 0} GD)`,
        );
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `❌ Sao lưu S3/R2 thất bại: ${escapeHtml(err instanceof Error ? err.message : 'Lỗi không xác định')}`,
        );
      }
      return;
    }

    if (data === 'cfg:backup:s3list') {
      try {
        const items = await s3ListBackupObjects(
          {
            endpoint: settings.backup_s3_endpoint,
            region: settings.backup_s3_region,
            bucket: settings.backup_s3_bucket,
            prefix: settings.backup_s3_prefix,
            accessKeyId: settings.backup_s3_access_key,
            secretAccessKey: settings.backup_s3_secret_key,
          },
          10,
        );
        const lines = items.length
          ? [
              `☁️ <b>SAO LƯU TRÊN S3/R2 (${items.length} file gần nhất)</b>`,
              '',
              ...items.map(
                (it, idx) =>
                  `${idx + 1}. <code>${escapeHtml(it.key)}</code> (${Math.max(1, Math.round(it.size / 1024))} KB)`,
              ),
              '',
              '<i>Để khôi phục từ các file trên, mở Web → Cài đặt → Sao lưu &amp; Khôi phục.</i>',
            ]
          : ['☁️ Chưa có file sao lưu <code>.json</code> nào trong bucket S3/R2.'];
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: lines.join('\n'),
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '☁️ Sao lưu lên S3/R2 ngay', callback_data: 'cfg:backup:s3upload' }],
              [
                { text: '⬅️ Quay lại', callback_data: 'cfg:sec:backup' },
                { text: '❌ Đóng', callback_data: 'ui:close' },
              ],
            ],
          },
        });
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `❌ Không đọc được danh sách S3/R2: ${escapeHtml(err instanceof Error ? err.message : 'Lỗi không xác định')}`,
        );
      }
      return;
    }

    if (data === 'cfg:backup:export') {
      const backup = await exportFullBackup(env.DB, { includeSecrets: true });
      const today = vnDateStr(0);
      const txCount = backup.counts?.transactions ?? 0;
      const accCount = backup.counts?.bank_accounts ?? 0;
      await sendTelegramDocument(
        token,
        chatId,
        `finmark-backup-${today}.json`,
        JSON.stringify(backup, null, 2),
        'application/json; charset=utf-8',
        `💾 Bản sao lưu toàn phần mềm (${today}) · ${txCount} GD · ${accCount} TK/thẻ`,
      );
      return;
    }

    const hiddenModeMatch = data.match(/^cfg:hiddenmode:(same|parallel|only_hidden)$/);
    if (hiddenModeMatch) {
      const mode = hiddenModeMatch[1] as 'same' | 'parallel' | 'only_hidden';
      await updateSettings(env.DB, { telegram_hidden_mode: mode }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'tele');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const qrTtlMatch = data.match(/^cfg:qrttl:(\d+)$/);
    if (qrTtlMatch) {
      const ttl = Math.min(1440, Math.max(1, Number(qrTtlMatch[1]) || 10));
      await updateSettings(env.DB, { telegram_qr_ttl_minutes: ttl }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'tele');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:ai:toggle') {
      await updateSettings(env.DB, { ai_fallback_enabled: !settings.ai_fallback_enabled }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'ai');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const srchMatch = data.match(/^srch:(\d+):(.+)$/);
    if (srchMatch) {
      const msg = await buildSearchTxMessage(env.DB, srchMatch[2], Number(srchMatch[1]));
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:addbank') {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          '🏦 <b>Nhập thông tin tài khoản mới theo mẫu:</b>',
          '<code>MãNH | Số tài khoản | Tên chủ TK</code>',
          '(VD: <code>VCB | 1012345678 | NGUYEN VAN A</code>)',
          '• Gõ /empty để bỏ qua tên chủ TK (hoặc <code>MãNH | STK</code>)',
          '• Gõ /cancel để hủy',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'add_bank',
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    if (data === 'cfg:members') {
      const msg = await buildGroupMembersMessage(env.DB, token, chatId, chatType, settings);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:lookupuser') {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          '🔍 <b>Nhập Telegram User ID cần tra cứu</b> (VD: <code>123456789</code>):',
          '• Hoặc reply tin nhắn của thành viên đó với lệnh <code>/user</code>',
          '• Gõ /cancel để hủy',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'lookup_user',
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const grantUserMatch = data.match(/^cfg:grantuser:(-?\d+)$/);
    if (grantUserMatch) {
      const targetId = grantUserMatch[1];
      const nextAllowed = Array.from(new Set([...(settings.telegram_allowed_users || []), targetId]));
      await updateSettings(env.DB, { telegram_allowed_users: nextAllowed }, env);
      const updatedSettings = await getSettings(env.DB, env);
      const msg = await buildUserLookupMessage(token, chatId, targetId, updatedSettings);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const revokeUserMatch = data.match(/^cfg:revokeuser:(-?\d+)$/);
    if (revokeUserMatch) {
      const targetId = revokeUserMatch[1];
      const nextAllowed = (settings.telegram_allowed_users || []).filter((id) => id !== targetId);
      await updateSettings(env.DB, { telegram_allowed_users: nextAllowed }, env);
      const updatedSettings = await getSettings(env.DB, env);
      const msg = await buildUserLookupMessage(token, chatId, targetId, updatedSettings);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'cfg:adduser') {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          '👤 <b>Nhập Telegram User ID muốn cấp quyền điều khiển Bot</b> (gõ /id để xem ID):',
          '• Gõ /cancel để hủy',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'add_user',
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const cfgBankMatch = data.match(/^cfg:bank:(\d+)$/);
    if (cfgBankMatch) {
      await env.DB.batch([
        env.DB.prepare('UPDATE bank_accounts SET is_default = 0'),
        env.DB.prepare('UPDATE bank_accounts SET is_default = 1 WHERE id = ?').bind(Number(cfgBankMatch[1])),
      ]);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'banks');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const txToPrecMatch = data.match(/^tx:toprec:(\d+)$/);
    if (txToPrecMatch) {
      const txId = Number(txToPrecMatch[1]);
      const existing = await getPreciousHoldingByTransactionId(env.DB, txId);
      if (existing) {
        await sendTelegramMessage(
          token,
          chatId,
          `✅ Giao dịch <code>#${txId}</code> đã liên kết sang Sổ Vàng &amp; Bạc: <b>${escapeHtml(existing.brand_name)}</b> (${existing.quantity} ${escapeHtml(existing.unit)}).`,
        );
        return;
      }
      const txDetail = await getTransactionDetail(env.DB, txId);
      if (!txDetail) return;
      const actLabel = txDetail.transaction_type === 'credit' ? 'Bán ra' : 'Mua vào';
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: [
          `🪙 <b>Liên kết GD #${txId} sang Sổ Vàng, Bạc &amp; Ngoại tệ</b>`,
          `• Số tiền: <b>${formatVND(txDetail.amount)}</b> (${actLabel})`,
          '• Chọn loại tài sản bên dưới:',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🟡 Vàng', callback_data: `tx:toprec_type:${txId}:gold` },
              { text: '⚪ Bạc', callback_data: `tx:toprec_type:${txId}:silver` },
              { text: '💱 Ngoại tệ', callback_data: `tx:toprec_type:${txId}:fx` },
            ],
            [{ text: '⬅️ Quay lại GD', callback_data: `tx:view:${txId}` }],
          ],
        },
      });
      return;
    }

    const txToPrecTypeMatch = data.match(/^tx:toprec_type:(\d+):(gold|silver|fx)$/);
    if (txToPrecTypeMatch) {
      const txId = Number(txToPrecTypeMatch[1]);
      const assetType = txToPrecTypeMatch[2] as 'gold' | 'silver' | 'fx';
      const [txDetail, overview] = await Promise.all([
        getTransactionDetail(env.DB, txId),
        listPreciousOverview(env.DB, env),
      ]);
      if (!txDetail) return;
      const quotes = overview.quotes.filter((q) => q.asset_type === assetType && (q.buy_price > 0 || q.sell_price > 0)).slice(0, 6);
      const quoteButtons = quotes.map((q, idx) => {
        const refPrice = txDetail.transaction_type === 'credit' ? q.sell_price || q.buy_price : q.buy_price || q.sell_price;
        const estQty = refPrice > 0 ? Math.round((txDetail.amount / refPrice) * 10000) / 10000 : 1;
        return [
          {
            text: `${q.name} (${estQty} ${q.unit} @ ${Math.round(refPrice).toLocaleString('vi-VN')}đ)`,
            callback_data: `tx:toprec_q:${txId}:${assetType}:${idx}`,
          },
        ];
      });
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: [
          `🪙 <b>Chọn thương hiệu / mã giá cho GD #${txId}</b> (${formatVND(txDetail.amount)})`,
          '<i>Hệ thống sẽ tự tính số lượng theo giá hiện tại và ẩn GD gốc khỏi báo cáo thu chi.</i>',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            ...quoteButtons,
            [{ text: '⬅️ Chọn lại loại', callback_data: `tx:toprec:${txId}` }],
          ],
        },
      });
      return;
    }

    const txToPrecQuoteMatch = data.match(/^tx:toprec_q:(\d+):(gold|silver|fx):(\d+)$/);
    if (txToPrecQuoteMatch) {
      const txId = Number(txToPrecQuoteMatch[1]);
      const assetType = txToPrecQuoteMatch[2] as 'gold' | 'silver' | 'fx';
      const idx = Number(txToPrecQuoteMatch[3]);
      const [txDetail, overview] = await Promise.all([
        getTransactionDetail(env.DB, txId),
        listPreciousOverview(env.DB, env),
      ]);
      if (!txDetail) return;
      const quotes = overview.quotes.filter((q) => q.asset_type === assetType && (q.buy_price > 0 || q.sell_price > 0)).slice(0, 6);
      const chosen = quotes[idx];
      if (!chosen) return;
      const refPrice = txDetail.transaction_type === 'credit' ? chosen.sell_price || chosen.buy_price : chosen.buy_price || chosen.sell_price;
      const res = await convertTransactionToPreciousHolding(env.DB, {
        transactionId: txId,
        asset_type: assetType,
        quote_code: chosen.code,
        brand_name: chosen.name,
        unit: chosen.unit,
        unit_price: refPrice,
        exclude_from_report: true,
      });
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: [
          `✅ <b>Đã liên kết GD #${txId} sang Sổ Vàng, Bạc &amp; Ngoại tệ!</b>`,
          `• Tài sản: <b>${escapeHtml(res.holding.brand_name)}</b>`,
          `• Số lượng: <b>${res.holding.quantity} ${escapeHtml(res.holding.unit)}</b>`,
          `• Đơn giá / Tỷ giá: <code>${formatVND(res.holding.unit_price)}</code>`,
          `• Thành tiền: <code>${formatVND(res.holding.total_amount)}</code>`,
          '• Đã tự động ẩn giao dịch ngân hàng gốc khỏi báo cáo thu chi.',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🪙 Mở Sổ Vàng & Bạc', callback_data: 'precious:view:portfolio' },
              { text: '❌ Đóng', callback_data: 'ui:close' },
            ],
          ],
        },
      });
      return;
    }

    if (data === 'precious:refresh') {
      await syncPreciousMarketPrices(env.DB, env);
      const msg = await buildPreciousBotMessage(env.DB, env, origin, 'portfolio');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const preciousViewMatch = data.match(/^precious:view:(portfolio|holdings|gold|silver|fx|world|schedule)$/);
    if (preciousViewMatch) {
      const msg = await buildPreciousBotMessage(env.DB, env, origin, preciousViewMatch[1] as PreciousBotView);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const preciousMinPctMatch = data.match(/^precious:minpct:(\d+(?:\.\d+)?)$/);
    if (preciousMinPctMatch) {
      const pct = Math.max(0, Math.min(50, Number(preciousMinPctMatch[1]) || 0));
      await updateSettings(env.DB, { precious_telegram_min_change_pct: pct }, env);
      const msg = await buildPreciousBotMessage(env.DB, env, origin, 'schedule');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'precious:add') {
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: '➕ <b>GHI MUA / BÁN TÍCH LUỸ</b>\n\nChọn loại tài sản muốn ghi nhận:',
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '🟡 Vàng', callback_data: 'precious:add_type:gold' },
              { text: '⚪ Bạc', callback_data: 'precious:add_type:silver' },
              { text: '💱 Ngoại tệ', callback_data: 'precious:add_type:fx' },
            ],
            [
              { text: '⬅️ Quay lại', callback_data: 'precious:view:portfolio' },
              { text: '❌ Đóng', callback_data: 'ui:close' },
            ],
          ],
        },
      });
      return;
    }

    const preciousAddTypeMatch = data.match(/^precious:add_type:(gold|silver|fx)$/);
    if (preciousAddTypeMatch) {
      const aType = preciousAddTypeMatch[1] as 'gold' | 'silver' | 'fx';
      const overview = await listPreciousOverview(env.DB, env);
      const quotes = overview.quotes.filter((q) => q.asset_type === aType).slice(0, 10);
      const rows = quotes.map((q, idx) => [
        {
          text: `${q.name} (${Math.round(q.sell_price || q.buy_price).toLocaleString('vi-VN')}đ/${q.unit})`,
          callback_data: `precious:add_q:${aType}:${idx}`,
        },
      ]);
      rows.push([
        { text: '⬅️ Chọn lại loại', callback_data: 'precious:add' },
        { text: '❌ Đóng', callback_data: 'ui:close' },
      ]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: '➕ <b>CHỌN MÃ / THƯƠNG HIỆU TÀI SẢN</b>\n\nChọn loại giá tham chiếu để ghi vào sổ:',
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: rows },
      });
      return;
    }

    const preciousAddQuoteMatch = data.match(/^precious:add_q:(gold|silver|fx):(\d+)$/);
    if (preciousAddQuoteMatch) {
      const aType = preciousAddQuoteMatch[1] as 'gold' | 'silver' | 'fx';
      const quoteIdx = Number(preciousAddQuoteMatch[2]);
      const overview = await listPreciousOverview(env.DB, env);
      const quote = overview.quotes.filter((q) => q.asset_type === aType)[quoteIdx];
      if (!quote) {
        await sendTelegramMessage(token, chatId, '⚠️ Không tìm thấy mã giá đã chọn.');
        return;
      }
      const refPrice = Math.round(quote.sell_price || quote.buy_price || 0);
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          `➕ <b>Ghi mua/bán: ${escapeHtml(quote.name)}</b> (đơn vị: <b>${escapeHtml(quote.unit)}</b>)`,
          `Giá thị trường hiện tại: <code>${refPrice.toLocaleString('vi-VN')}đ/${escapeHtml(quote.unit)}</code>`,
          '',
          'Nhập theo mẫu:',
          '<code>mua/ban | Số lượng | Đơn giá (để trống = giá TT) | Ghi chú</code>',
          '• Ví dụ: <code>mua | 2 | 9200000 | Tiết kiệm T12</code>',
          '• Hoặc gõ nhanh: <code>mua | 1.5</code> (tự lấy giá thị trường)',
          '• Gõ /cancel để huỷ',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'precious_add',
        precious_asset_type: aType,
        precious_quote_code: quote.code,
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    if (data === 'precious:toggle') {
      const cur = await getSettings(env.DB, env);
      await updateSettings(env.DB, { precious_telegram_enabled: !cur.precious_telegram_enabled }, env);
      const msg = await buildPreciousBotMessage(env.DB, env, origin, 'schedule');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const preciousModeMatch = data.match(/^precious:mode:(interval|hourly|daily|weekly|monthly)$/);
    if (preciousModeMatch) {
      const mode = preciousModeMatch[1] as AppSettings['precious_telegram_schedule_mode'];
      await updateSettings(
        env.DB,
        {
          precious_telegram_enabled: true,
          precious_telegram_schedule_mode: mode,
        },
        env,
      );
      const msg = await buildPreciousBotMessage(env.DB, env, origin, 'schedule');
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    if (data === 'precious:test') {
      const res = await sendPreciousTelegramAlertIfDue(env.DB, env, Date.now(), true);
      await sendTelegramMessage(
        token,
        chatId,
        res.sent
          ? `✅ Đã gửi bản tin biến động giá tới ${res.chats ?? 1} chat.`
          : `⚠️ Chưa gửi được: ${escapeHtml(res.reason || 'Không rõ lý do')}`,
      );
      return;
    }

    if (data === 'cc:list') {
      const msg = await buildCreditCardsListMessage(env.DB, origin);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: msg.text,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const ccViewMatch = data.match(/^cc:view:(\d+)$/);
    if (ccViewMatch) {
      const cardId = Number(ccViewMatch[1]);
      const msg = await buildCreditCardDetailMessage(env.DB, cardId);
      if (msg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: msg.text,
          parse_mode: 'HTML',
          reply_markup: msg.reply_markup,
        });
      }
      return;
    }

    if (data === 'cc:new') {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          '💳 <b>Thêm thẻ tín dụng mới theo mẫu:</b>',
          '<code>MãNH | 4 số cuối/Số thẻ | Tên hiển thị | Hạn mức | Ngày chốt | Ngày hạn | % hoàn tiền</code>',
          'Ví dụ: <code>HSBC | X9999 | HSBC Cashback | 50000000 | 20 | 5 | 1.5</code>',
          '• Có thể nhập ngắn gọn: <code>HSBC | X9999 | HSBC | 50000000</code>',
          '• Gõ /cancel để huỷ',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'cc_create',
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const ccDelMatch = data.match(/^cc:del:(\d+)$/);
    if (ccDelMatch) {
      const cardId = Number(ccDelMatch[1]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: '⚠️ <b>Xác nhận xoá thẻ tín dụng này?</b>\nBạn có thể chọn giữ lại hoặc xoá toàn bộ giao dịch liên quan.',
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🗑️ Chỉ xoá thẻ (giữ giao dịch)', callback_data: `cc:del_ok:${cardId}:0` }],
            [{ text: '💥 Xoá thẻ + toàn bộ giao dịch', callback_data: `cc:del_ok:${cardId}:1` }],
            [{ text: '⬅️ Quay lại', callback_data: `cc:view:${cardId}` }],
          ],
        },
      });
      return;
    }

    const ccDelOkMatch = data.match(/^cc:del_ok:(\d+)(?::(0|1))?$/);
    if (ccDelOkMatch) {
      const cardId = Number(ccDelOkMatch[1]);
      const delTx = ccDelOkMatch[2] === '1';
      const out = await deleteBankAccountWithOptions(env.DB, cardId, { deleteTransactions: delTx });
      const msg = await buildCreditCardsListMessage(env.DB, origin);
      const notice = delTx
        ? `🗑️ Đã xoá thẻ tín dụng và ${out.deleted_transactions} giao dịch liên quan.`
        : '🗑️ Đã xoá thẻ tín dụng (giữ nguyên giao dịch).';
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: `${notice}\n\n${msg.text}`,
        parse_mode: 'HTML',
        reply_markup: msg.reply_markup,
      });
      return;
    }

    const ccRepayBilledMatch = data.match(/^cc:repay_billed:(\d+)$/);
    if (ccRepayBilledMatch) {
      const cardId = Number(ccRepayBilledMatch[1]);
      const { cards, payment_accounts } = await listCreditCardSummaries(env.DB);
      const card = cards.find((c) => c.card.id === cardId);
      if (card && card.billed_amount > 0) {
        await repayCreditCard(env.DB, {
          cardId,
          amount: card.billed_amount,
          fromAccountId: payment_accounts.find((a) => a.is_default)?.id ?? payment_accounts[0]?.id ?? null,
          note: 'Trả hết sao kê qua Telegram',
        });
      }
      const msg = await buildCreditCardDetailMessage(env.DB, cardId);
      if (msg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: msg.text,
          parse_mode: 'HTML',
          reply_markup: msg.reply_markup,
        });
      }
      return;
    }

    const ccRepayCustomMatch = data.match(/^cc:repay_custom:(\d+)$/);
    if (ccRepayCustomMatch) {
      const cardId = Number(ccRepayCustomMatch[1]);
      const sent = await sendTelegramMessage(
        token,
        chatId,
        '💵 <b>Nhập số tiền thanh toán thẻ</b> (VD: <code>5000000</code> hoặc <code>5tr | Trả nợ tháng 12</code>):\n• Gõ /cancel để huỷ',
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'cc_repay',
        card_id: cardId,
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const ccNewInstMatch = data.match(/^cc:newinst:(\d+)$/);
    if (ccNewInstMatch) {
      const cardId = Number(ccNewInstMatch[1]);
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          '📦 <b>TẠO KHOẢN TRẢ GÓP MỚI</b>',
          'Nhập theo mẫu:',
          '<code>Tên khoản | Tổng tiền | Số kỳ (tháng) | Đã trả (tuỳ chọn)</code>',
          '• Ví dụ: <code>iPhone 16 | 24tr | 12</code> hoặc <code>Laptop | 18000000 | 6 | 1</code>',
          '• Gõ /cancel để huỷ',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'cc_new_inst',
        card_id: cardId,
        prompt_msg_id: sent.message_id,
        source_msg_id: msgId,
        created_at: Date.now(),
      });
      return;
    }

    const ccInstMatch = data.match(/^cc:inst:(\d+):(\d+)$/);
    if (ccInstMatch) {
      const planId = Number(ccInstMatch[1]);
      const cardId = Number(ccInstMatch[2]);
      await advanceCreditCardInstallment(env.DB, planId, false);
      const msg = await buildCreditCardDetailMessage(env.DB, cardId);
      if (msg) {
        await telegramApiCall(token, 'editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: msg.text,
          parse_mode: 'HTML',
          reply_markup: msg.reply_markup,
        });
      }
      return;
    }

    const ccFromTxMatch = data.match(/^cc:from_tx:(\d+)$/);
    if (ccFromTxMatch) {
      const cardId = Number(ccFromTxMatch[1]);
      const { cards } = await listCreditCardSummaries(env.DB);
      const card = cards.find((c) => c.card.id === cardId);
      const creditCardNums = new Set(cards.map((c) => `${c.card.bank_code}:${c.card.account_number}`));
      const recentDebits = await listTransactions(env.DB, { page: 1, limit: 20, type: 'debit' });
      const candidates = recentDebits.data
        .filter((t) => !creditCardNums.has(`${t.bank_code}:${t.account_number || ''}`))
        .slice(0, 6);

      const rows = candidates.map((t) => [
        {
          text: `🔻 ${formatVND(t.amount)} · ${(t.description || t.bank_name || '').slice(0, 28)}`,
          callback_data: `tx:mkcc:${t.id}:${cardId}`,
        },
      ]);
      rows.push([{ text: '⬅️ Quay lại thẻ', callback_data: `cc:view:${cardId}` }]);

      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: [
          `🔗 <b>Chọn giao dịch chuyển đi để gán thanh toán cho thẻ ${escapeHtml(card?.card.bank_name || '')}</b>`,
          candidates.length === 0
            ? 'Không tìm thấy giao dịch chi/chuyển đi nào gần đây từ tài khoản thanh toán.'
            : 'Giao dịch được chọn sẽ tự động ẩn khỏi báo cáo thu chi và trừ thẳng vào dư nợ thẻ:',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: rows },
      });
      return;
    }

    const txToCcMatch = data.match(/^tx:tocc:(\d+)$/);
    if (txToCcMatch) {
      const txId = Number(txToCcMatch[1]);
      const tx = await getTransactionDetail(env.DB, txId);
      if (!tx) return;
      const { cards } = await listCreditCardSummaries(env.DB);
      const rows = cards.map((c) => [
        {
          text: `💳 ${c.card.bank_name} ••••${c.card.account_number.slice(-4)} (Nợ ${formatVND(c.total_debt)})`,
          callback_data: `tx:mkcc:${tx.id}:${c.card.id}`,
        },
      ]);
      rows.push([{ text: '⬅️ Quay lại chi tiết GD', callback_data: `tx:view:${tx.id}` }]);
      await telegramApiCall(token, 'editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: [
          `💳 <b>Chuyển GD #${tx.id} (${formatVND(tx.amount)}) thành Thanh toán thẻ</b>`,
          `Nội dung: <i>${escapeHtml(tx.description || '—')}</i>`,
          cards.length === 0 ? '\nChưa có thẻ tín dụng nào. Vào /the để thêm thẻ trước.' : '\nChọn thẻ tín dụng cần thanh toán:',
        ].join('\n'),
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: rows },
      });
      return;
    }

    const txMkCcMatch = data.match(/^tx:mkcc:(\d+):(\d+)$/);
    if (txMkCcMatch) {
      const txId = Number(txMkCcMatch[1]);
      const cardId = Number(txMkCcMatch[2]);
      try {
        await convertTransactionToCreditCardRepayment(env.DB, { transactionId: txId, cardId });
        const detail = await buildCreditCardDetailMessage(env.DB, cardId);
        if (detail) {
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: msgId,
            text: `✅ <b>Đã chuyển GD #${txId} thành thanh toán thẻ và ẩn khỏi báo cáo!</b>\n\n${detail.text}`,
            parse_mode: 'HTML',
            reply_markup: detail.reply_markup,
          });
        }
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không thể chuyển giao dịch thành thanh toán thẻ')}`,
        );
      }
      return;
    }
    return;
  }

  // 2. Handle Regular Messages & Commands
  const message = update.message as
    | {
        message_id?: number;
        text?: string;
        caption?: string;
        photo?: TelegramPhotoSize[];
        document?: TelegramDocumentInfo;
        from?: TelegramUserInfo;
        chat?: { id?: number; type?: string };
        reply_to_message?: {
          text?: string;
          caption?: string;
          photo?: TelegramPhotoSize[];
          document?: TelegramDocumentInfo;
          from?: TelegramUserInfo;
        };
        new_chat_members?: TelegramUserInfo[];
        left_chat_member?: TelegramUserInfo;
        migrate_to_chat_id?: number;
        migrate_from_chat_id?: number;
      }
    | undefined;

  if (!message?.chat?.id) return;
  const chatId = String(message.chat.id);
  const chatType = message.chat.type || 'private';
  const fromId = String(message.from?.id ?? chatId);

  if (chatType === 'group' || chatType === 'supergroup') {
    await recordGroupMembersSeen(
      env.DB,
      chatId,
      [message.from, message.reply_to_message?.from, ...(message.new_chat_members || [])],
      message.left_chat_member?.id ? String(message.left_chat_member.id) : undefined,
    );
  }

  if (message.migrate_to_chat_id) {
    const newChatId = String(message.migrate_to_chat_id);
    const existingIds = parseTelegramChatIds(settings.telegram_chat_id);
    if (existingIds.includes(chatId)) {
      const nextIds = Array.from(new Set(existingIds.map((id) => (id === chatId ? newChatId : id))));
      await updateSettings(env.DB, { telegram_chat_id: nextIds.join(', ') }, env);
      await sendTelegramMessage(
        token,
        newChatId,
        `🔄 Nhóm vừa nâng cấp lên Supergroup — đã tự động cập nhật Chat ID từ <code>${escapeHtml(chatId)}</code> sang <code>${escapeHtml(newChatId)}</code>.`,
      );
    }
    return;
  }

  const rawText = (message.text || message.caption || '').trim();
  const hasMedia = Boolean((message.photo && message.photo.length > 0) || message.document);
  if (!rawText && !hasMedia) return;

  if (!isAuthorizedTelegramActor(settings, fromId, chatId)) {
    // Chỉ user đã được cấu hình mới được thao tác — bỏ qua im lặng để tránh rác chat
    return;
  }

  const cmd = rawText ? rawText.split(/\s+/)[0].toLowerCase().replace(/@[a-z0-9_]+$/i, '') : '';
  const senderLabel = message.from?.first_name || message.from?.username || `TG#${fromId}`;

  // Handle incoming photo or image document (Zero-token gatekeeping)
  if (hasMedia) {
    const captionCmd = message.caption
      ? message.caption.trim().split(/\s+/)[0].toLowerCase().replace(/@[a-z0-9_]+$/i, '')
      : '';
    const explicitScan = isTelegramScanCommand(captionCmd);
    const hint = explicitScan
      ? (message.caption || '').trim().replace(/^\/[a-z0-9_]+(?:@[a-z0-9_]+)?\s*/i, '')
      : message.caption || '';
    await handleIncomingReceiptImage({
      db: env.DB,
      env,
      settings,
      token,
      chatId,
      chatType,
      fromId,
      senderLabel,
      source: { photo: message.photo, document: message.document, caption: message.caption },
      explicitScan,
      forcedType: explicitScan ? getForcedTypeFromScanCommand(captionCmd) : null,
      hint,
    });
    return;
  }

  if (!rawText) return;

  // Handle /scan, /hoadon, /bill command or quick menu tap (optionally replying to a photo)
  if (isTelegramScanCommand(cmd) || rawText === '📷 Quét hoá đơn') {
    const replySource = message.reply_to_message;
    const replyMedia = replySource ? pickBestTelegramReceiptImage(replySource) : null;
    if (replySource && replyMedia) {
      const hint = rawText.replace(/^\/[a-z0-9_]+(?:@[a-z0-9_]+)?\s*/i, '');
      await handleIncomingReceiptImage({
        db: env.DB,
        env,
        settings,
        token,
        chatId,
        chatType,
        fromId,
        senderLabel,
        source: replySource,
        explicitScan: true,
        forcedType: getForcedTypeFromScanCommand(cmd),
        hint,
      });
      return;
    }
    await sendTelegramMessage(
      token,
      chatId,
      '📷 Gửi ảnh hoá đơn kèm chú thích <code>/scan</code> (hoặc reply ảnh bằng <code>/scan</code>, <code>/chi</code>, <code>/thu</code>) để AI đọc và nhập giao dịch.',
    );
    return;
  }

  if (cmd === '/id') {
    const repliedUser = message.reply_to_message?.from;
    const lines = [
      `🆔 User ID của bạn: <code>${escapeHtml(fromId)}</code>`,
      repliedUser?.id
        ? `👤 User ID của <b>${escapeHtml(formatTelegramUserName(repliedUser))}</b>: <code>${escapeHtml(String(repliedUser.id))}</code>`
        : null,
      `💬 Chat ID hiện tại: <code>${escapeHtml(chatId)}</code>`,
    ].filter(Boolean);
    await sendTelegramMessage(token, chatId, lines.join('\n'));
    return;
  }

  const pending = await getPendingAction(env.DB, chatId, fromId);
  const replyText = message.reply_to_message?.text || '';

  if (cmd === '/cancel' || cmd === '/huy') {
    await clearPendingAction(env.DB, chatId, fromId, token, pending?.prompt_msg_id);
    if (message.message_id) {
      await telegramApiCall(token, 'deleteMessage', {
        chat_id: chatId,
        message_id: message.message_id,
      }).catch(() => {});
    }
    return;
  }

  const isQuickMenuTap = QUICK_MENU_LABELS.has(rawText);
  if (isQuickMenuTap && message.message_id) {
    await telegramApiCall(token, 'deleteMessage', {
      chat_id: chatId,
      message_id: message.message_id,
    }).catch(() => {});
  }

  // If user invokes another command or taps a quick menu button, clear stale pending state first
  if (pending && (rawText.startsWith('/') && cmd !== '/empty' || isQuickMenuTap)) {
    await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
  } else {
    const isEmptyCmd = cmd === '/empty';
    const editNoteTxId =
      pending?.action === 'edit_note' && pending.tx_id
        ? pending.tx_id
        : replyText.match(/Nhập ghi chú cho GD #(\d+)/i)?.[1]
          ? Number(replyText.match(/Nhập ghi chú cho GD #(\d+)/i)![1])
          : null;

    if (editNoteTxId && (!rawText.startsWith('/') || isEmptyCmd)) {
      const nextNoteVal = isEmptyCmd || rawText.trim() === '-' ? null : rawText.trim().slice(0, 500);
      await clearPendingAction(env.DB, chatId, fromId, token, pending?.prompt_msg_id);
      try {
        const updated = await updateTransaction(env.DB, editNoteTxId, { note: nextNoteVal });
        if (!updated) {
          await sendTelegramMessage(token, chatId, `Không tìm thấy giao dịch <code>#${editNoteTxId}</code>.`);
          return;
        }
        const [allTags, channelCtx] = await Promise.all([
          listTransactionTags(env.DB),
          resolveTransactionChannelContext(env.DB),
        ]);
        if (pending?.source_msg_id) {
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: pending.source_msg_id,
            text: formatTransactionAlertHtml(updated.transaction, channelCtx),
            parse_mode: 'HTML',
            reply_markup: buildTransactionInlineKeyboard(updated.transaction, allTags),
          });
        } else {
          await sendTelegramMessage(token, chatId, formatTransactionAlertHtml(updated.transaction, channelCtx), {
            reply_markup: buildTransactionInlineKeyboard(updated.transaction, allTags),
          });
        }
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không lưu được ghi chú')}`,
        );
      }
      return;
    }

    const editTxId =
      pending?.action === 'edit_tx' && pending.tx_id
        ? pending.tx_id
        : replyText.match(/Nhập nội dung mới cho GD #(\d+)/i)?.[1]
          ? Number(replyText.match(/Nhập nội dung mới cho GD #(\d+)/i)![1])
          : null;

    if (editTxId && (!rawText.startsWith('/') || isEmptyCmd)) {
      const patch: Record<string, unknown> = {};
      if (isEmptyCmd) {
        patch.description = null;
      } else {
        const parts = rawText.split('|').map((s) => s.trim());
        if (parts.length >= 2) {
          const amt = parseShorthandAmount(parts[0]);
          if (amt > 0) patch.amount = amt;
          patch.description = parts[1] === '/empty' ? null : parts[1];
        } else {
          patch.description = rawText;
        }
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending?.prompt_msg_id);
      try {
        const updated = await updateTransaction(env.DB, editTxId, patch);
        if (!updated) {
          await sendTelegramMessage(token, chatId, `Không tìm thấy giao dịch <code>#${editTxId}</code>.`);
          return;
        }
        const [allTags, channelCtx] = await Promise.all([
          listTransactionTags(env.DB),
          resolveTransactionChannelContext(env.DB),
        ]);
        if (pending?.source_msg_id) {
          await telegramApiCall(token, 'editMessageText', {
            chat_id: chatId,
            message_id: pending.source_msg_id,
            text: formatTransactionAlertHtml(updated.transaction, channelCtx),
            parse_mode: 'HTML',
            reply_markup: buildTransactionInlineKeyboard(updated.transaction, allTags),
          }).catch(() => {});
          await sendTelegramMessage(token, chatId, `✅ Đã cập nhật nội dung GD <code>#${editTxId}</code>.`);
        } else {
          await sendTelegramMessage(
            token,
            chatId,
            `✅ <b>Đã cập nhật GD #${editTxId}</b>\n\n${formatTransactionAlertHtml(updated.transaction, channelCtx)}`,
            { reply_markup: buildTransactionInlineKeyboard(updated.transaction, allTags) },
          );
        }
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không sửa được giao dịch')}`,
        );
      }
      return;
    }

    const addTagTxId =
      pending?.action === 'add_tag' && pending.tx_id
        ? pending.tx_id
        : replyText.match(/Nhập tên thẻ mới để tạo & gắn cho GD #(\d+)/i)?.[1]
          ? Number(replyText.match(/Nhập tên thẻ mới để tạo & gắn cho GD #(\d+)/i)![1])
          : null;

    if (addTagTxId && !rawText.startsWith('/')) {
      await clearPendingAction(env.DB, chatId, fromId, token, pending?.prompt_msg_id);
      try {
        const tag = await createTransactionTag(env.DB, { name: rawText });
        const tx = await getTransactionDetail(env.DB, addTagTxId);
        if (tx) {
          const nextIds = Array.from(new Set([...(tx.tags || []).map((t) => t.id), tag.id]));
          tx.tags = await setTransactionTags(env.DB, addTagTxId, nextIds);
          const [allTags, channelCtx] = await Promise.all([
            listTransactionTags(env.DB),
            resolveTransactionChannelContext(env.DB),
          ]);
          if (pending?.source_msg_id) {
            await telegramApiCall(token, 'editMessageText', {
              chat_id: chatId,
              message_id: pending.source_msg_id,
              text: formatTransactionAlertHtml(tx, channelCtx),
              parse_mode: 'HTML',
              reply_markup: buildTransactionInlineKeyboard(tx, allTags),
            }).catch(() => {});
            await sendTelegramMessage(
              token,
              chatId,
              `🏷️ Đã tạo & gắn thẻ <b>${escapeHtml(tag.name)}</b> cho GD <code>#${addTagTxId}</code>.`,
            );
          } else {
            await sendTelegramMessage(
              token,
              chatId,
              `🏷️ <b>Đã tạo & gắn thẻ "${escapeHtml(tag.name)}" cho GD #${addTagTxId}</b>\n\n${formatTransactionAlertHtml(tx, channelCtx)}`,
              { reply_markup: buildTransactionInlineKeyboard(tx, allTags) },
            );
          }
        }
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không tạo được thẻ')}`,
        );
      }
      return;
    }

    const isAddBank =
      pending?.action === 'add_bank' || /Nhập thông tin tài khoản mới theo mẫu/i.test(replyText);
    if (isAddBank && !rawText.startsWith('/')) {
      const parts = rawText.split('|').map((s) => s.trim());
      if (parts.length < 2 || !parts[0] || !parts[1]) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Sai định dạng. Nhập: <code>VCB | 1012345678 | NGUYEN VAN A</code> (hoặc gõ /cancel để hủy).',
        );
        return;
      }
      const rawCode = (parts[0] || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const bank = findBank(parts[0]) || (rawCode ? { code: rawCode, bin: '', shortName: parts[0].trim() } : null);
      if (!bank) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Vui lòng nhập mã ngân hàng / ví hợp lệ (VD: VCB, MOMO, FE_CREDIT). Gõ /cancel để hủy.',
        );
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending?.prompt_msg_id);
      const accNum = parts[1].replace(/\s+/g, '');
      const rawHolder = parts[2] || '';
      const holder = !rawHolder || rawHolder === '/empty' ? 'CHU TAI KHOAN' : rawHolder.toUpperCase();
      const existingBanks = await listBankAccounts(env.DB);
      const isDef = existingBanks.length === 0 ? 1 : 0;
      await env.DB
        .prepare(
          'INSERT INTO bank_accounts (bank_code, bank_bin, bank_name, account_number, account_holder, default_prefix, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(bank.code, bank.bin, bank.shortName, accNum, holder, 'DH', isDef)
        .run();
      const msg = await buildQuickSettingsMessage(env.DB, env);
      await sendMenuAndReplaceOld(
        env.DB,
        token,
        chatId,
        'settings',
        `✅ Đã thêm tài khoản <b>${escapeHtml(bank.shortName)}</b> (${escapeHtml(accNum)})!\n\n${msg.text}`,
        { reply_markup: msg.reply_markup },
      );
      return;
    }

    if (pending?.action === 'lookup_user' && !rawText.startsWith('/')) {
      const targetId = rawText.trim();
      if (!/^-?\d{4,20}$/.test(targetId)) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ User ID không hợp lệ (phải là dãy số, VD: <code>123456789</code>). Gõ /cancel để hủy.',
          { reply_markup: getQuickReplyKeyboard(settings) },
        );
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      const msg = await buildUserLookupMessage(token, chatId, targetId, settings);
      await sendMenuAndReplaceOld(env.DB, token, chatId, 'members', msg.text, { reply_markup: msg.reply_markup });
      return;
    }

    const isChartScale =
      pending?.action === 'chart_scale' || /Nhập chất lượng ảnh biểu đồ báo cáo tuỳ chỉnh/i.test(replyText);
    if (isChartScale && !rawText.startsWith('/')) {
      const parsedScale = parseChartImageQualityInput(rawText);
      if (parsedScale === null) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Giá trị không hợp lệ. Nhập hệ số <code>1</code>–<code>4</code> (VD: <code>1.5</code>, <code>2.5</code>) hoặc chiều rộng <code>640</code>–<code>2560</code> (VD: <code>1280</code>, <code>1920</code>). Gõ /cancel để huỷ.',
        );
        return;
      }
      await updateSettings(env.DB, { chart_image_scale: parsedScale }, env);
      await clearPendingAction(env.DB, chatId, fromId, token, pending?.prompt_msg_id);
      const dim = getChartImageDimensions(parsedScale);
      const msg = await buildQuickSettingsMessage(env.DB, env, 'prefs');
      await sendMenuAndReplaceOld(
        env.DB,
        token,
        chatId,
        'settings',
        `✅ Đã đặt chất lượng ảnh biểu đồ: <b>${dim.scale}× (${dim.width}×${dim.height} px)</b>\n\n${msg.text}`,
        { reply_markup: msg.reply_markup },
      );
      return;
    }

    const isAddUser =
      pending?.action === 'add_user' || /Nhập Telegram User ID muốn cấp quyền điều khiển Bot/i.test(replyText);
    if (isAddUser && !rawText.startsWith('/')) {
      const newId = rawText.trim();
      if (!/^-?\d{4,20}$/.test(newId)) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ User ID không hợp lệ (phải là dãy số, VD: 123456789). Gõ /cancel để hủy.',
        );
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending?.prompt_msg_id);
      const nextAllowed = Array.from(new Set([...(settings.telegram_allowed_users || []), newId]));
      await updateSettings(env.DB, { telegram_allowed_users: nextAllowed }, env);
      const msg = await buildQuickSettingsMessage(env.DB, env);
      await sendMenuAndReplaceOld(
        env.DB,
        token,
        chatId,
        'settings',
        `✅ Đã cấp quyền điều khiển Bot cho User ID <code>${escapeHtml(newId)}</code>!\n\n${msg.text}`,
        { reply_markup: msg.reply_markup },
      );
      return;
    }

    if (pending?.action === 'create_qr' && (!rawText.startsWith('/') || isEmptyCmd)) {
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      await sendTelegramVietQr(env, settings, token, chatId, isEmptyCmd ? '' : rawText);
      return;
    }

    if (pending?.action === 'search_tx' && !rawText.startsWith('/')) {
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      const msg = await buildSearchTxMessage(env.DB, rawText, 1);
      await sendMenuAndReplaceOld(env.DB, token, chatId, 'search', msg.text, { reply_markup: msg.reply_markup });
      return;
    }

    if (pending?.action === 'create_tag' && !rawText.startsWith('/')) {
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      try {
        const tag = await createTransactionTag(env.DB, { name: rawText });
        await sendTelegramMessage(token, chatId, `🏷️ Đã tạo thẻ: <b>${escapeHtml(tag.name)}</b>`);
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không tạo được thẻ')}`,
        );
      }
      return;
    }

    if (pending?.action === 'create_debt' && !rawText.startsWith('/')) {
      const parts = rawText.split('|').map((x) => x.trim()).filter(Boolean);
      if (parts.length < 3) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Nhập đúng mẫu: <code>cho_vay | Tên người | Số tiền | Nội dung</code> (gõ /cancel để hủy).',
        );
        return;
      }
      const firstLower = parts[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const hasDir = firstLower.includes('cho') || firstLower.includes('lend') || firstLower.includes('di') || firstLower.includes('vay') || firstLower.includes('borrow');
      const dir = firstLower.includes('di') || firstLower.includes('borrow') ? 'borrow' : 'lend';
      const counterparty = hasDir ? parts[1] : parts[0];
      const amountRaw = hasDir ? parts[2] : parts[1];
      const title = (hasDir ? parts[3] : parts[2]) || `Khoản ${dir === 'lend' ? 'cho vay' : 'đi vay'}`;
      const amount = parseShorthandAmount(amountRaw);
      if (!counterparty || amount <= 0) {
        await sendTelegramMessage(token, chatId, '⚠️ Tên đối tác hoặc số tiền không hợp lệ. Gõ /cancel để hủy.');
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      const created = await createDebt(env.DB, {
        direction: dir,
        counterparty_name: counterparty,
        title,
        principal_amount: amount,
        create_transaction: false,
      });
      const detail = await buildDebtDetailMessage(env.DB, created.id);
      if (detail) await sendTelegramMessage(token, chatId, detail.text, { reply_markup: detail.reply_markup });
      return;
    }

    if (pending?.action === 'create_tx' && !rawText.startsWith('/')) {
      const parts = rawText.split('|').map((x) => x.trim());
      let amount = parseShorthandAmount(parts[0] || '');
      let description = parts.slice(1).join(' | ').trim();
      if (amount <= 0 && parts.length === 1) {
        const quick = parseQuickNaturalExpense(rawText);
        if (quick) {
          amount = quick.amount;
          description = quick.description || '';
        }
      }
      if (amount <= 0) {
        await sendTelegramMessage(token, chatId, '⚠️ Số tiền không hợp lệ (VD: <code>150k | Ăn trưa</code>). Gõ /cancel để hủy.');
        return;
      }
      const created = await createManualTransaction(env.DB, {
        transaction_type: pending.tx_type === 'credit' ? 'credit' : 'debit',
        amount,
        bank_code: pending.bank_code || 'CASH',
        bank_name: pending.bank_name,
        account_number: pending.account_number ?? null,
        description: description || (pending.tx_type === 'credit' ? 'Thu tiền thủ công' : 'Chi tiền thủ công'),
        sender_name: message.from?.first_name || message.from?.username || null,
      });
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      const detail = await buildTxDetailMessage(env.DB, created.id);
      if (detail) {
        await sendTelegramMessage(token, chatId, detail.text, { reply_markup: detail.reply_markup });
      }
      return;
    }

    if (pending?.action === 'cc_create' && !rawText.startsWith('/')) {
      const parts = rawText.split('|').map((x) => x.trim());
      const rawCcCode = (parts[0] || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const bank = findBank(parts[0] || '') || (rawCcCode ? { code: rawCcCode, bin: '', shortName: (parts[0] || '').trim() } : null);
      const accNum = normalizeAccountNumber(parts[1] || '');
      const holder = (parts[2] || '').toUpperCase();
      if (!bank || !accNum || !holder) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Thiếu ngân hàng, số thẻ hoặc tên chủ thẻ. Mẫu: <code>HSBC | X9999 | NGUYEN VAN A | 50tr | 25 | 10</code> (hoặc /cancel)',
        );
        return;
      }
      const limit = parts[3] ? parseShorthandAmount(parts[3]) : 0;
      const stmtDay = Math.max(1, Math.min(31, Math.trunc(Number(parts[4] || 25) || 25)));
      const dueDay = Math.max(1, Math.min(31, Math.trunc(Number(parts[5] || 10) || 10)));
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      await env.DB
        .prepare(
          `INSERT INTO bank_accounts (
            bank_code, bank_bin, bank_name, account_number, account_holder, default_prefix,
            aliases_json, account_type, credit_limit, statement_day, payment_due_day, is_default, created_at
          ) VALUES (?, ?, ?, ?, ?, 'DH', '[]', 'credit_card', ?, ?, ?, 0, ?)`,
        )
        .bind(bank.code, bank.bin, bank.shortName, accNum, holder, Math.max(0, limit), stmtDay, dueDay, new Date().toISOString())
        .run();
      invalidateBankAccountsCache(env.DB);
      const listMsg = await buildCreditCardsListMessage(env.DB, origin);
      await sendTelegramMessage(token, chatId, `✅ Đã thêm thẻ <b>${escapeHtml(bank.shortName)} *${escapeHtml(accNum.slice(-4))}</b>\n\n${listMsg.text}`, {
        reply_markup: listMsg.reply_markup,
      });
      return;
    }

    if (pending?.action === 'cc_repay' && pending.card_id && !rawText.startsWith('/')) {
      const parts = rawText.split('|').map((x) => x.trim());
      const amount = parseShorthandAmount(parts[0] || '');
      const note = parts[1] || 'Thanh toán thẻ qua Telegram';
      if (amount <= 0) {
        await sendTelegramMessage(token, chatId, '⚠️ Số tiền không hợp lệ (VD: 1.5tr | Tra the). Gõ /cancel để hủy.');
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      const { payment_accounts } = await listCreditCardSummaries(env.DB);
      const defPayAcc = payment_accounts.find((a) => a.is_default) || payment_accounts[0];
      await repayCreditCard(env.DB, {
        cardId: pending.card_id,
        amount,
        fromAccountId: defPayAcc?.id ?? null,
        note,
      });
      const detail = await buildCreditCardDetailMessage(env.DB, pending.card_id);
      if (detail) {
        await sendTelegramMessage(token, chatId, detail.text, { reply_markup: detail.reply_markup });
      }
      return;
    }

    if (pending?.action === 'cc_new_inst' && pending.card_id && !rawText.startsWith('/')) {
      const parts = rawText.split('|').map((x) => x.trim());
      const title = (parts[0] || '').trim();
      const totalAmount = parseShorthandAmount(parts[1] || '');
      const totalMonths = Math.trunc(Number(parts[2] || 0));
      const paidMonths = parts[3] ? Math.max(0, Math.trunc(Number(parts[3]) || 0)) : 0;
      if (!title || totalAmount <= 0 || !Number.isFinite(totalMonths) || totalMonths < 1 || totalMonths > 60) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Dữ liệu chưa đúng. Nhập: <code>Tên khoản | Tổng tiền | Số kỳ (1-60) | Đã trả</code> (VD: <code>iPhone 16 | 24tr | 12</code>). Gõ /cancel để huỷ.',
        );
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      await createCreditCardInstallment(env.DB, {
        cardId: pending.card_id,
        title,
        totalAmount,
        totalMonths,
        paidMonths: Math.min(paidMonths, totalMonths),
      });
      const detail = await buildCreditCardDetailMessage(env.DB, pending.card_id);
      if (detail) {
        await sendTelegramMessage(token, chatId, `✅ Đã tạo khoản trả góp <b>${escapeHtml(title)}</b>!\n\n${detail.text}`, {
          reply_markup: detail.reply_markup,
        });
      }
      return;
    }

    if (pending?.action === 'precious_add' && pending.precious_asset_type && pending.precious_quote_code && !rawText.startsWith('/')) {
      const parts = rawText.split('|').map((x) => x.trim());
      const firstNorm = normalizeViSearchText(parts[0] || '');
      let tradeAction: 'buy' | 'sell' = 'buy';
      let qtyIdx = 1;
      if (firstNorm === 'ban' || firstNorm === 'sell') {
        tradeAction = 'sell';
      } else if (firstNorm === 'mua' || firstNorm === 'buy') {
        tradeAction = 'buy';
      } else {
        qtyIdx = 0;
      }
      const qty = Number(String(parts[qtyIdx] || '').replace(',', '.'));
      if (!Number.isFinite(qty) || qty <= 0) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Số lượng chưa hợp lệ. Nhập: <code>mua/ban | Số lượng | Đơn giá | Ghi chú</code> (VD: <code>mua | 2 | 9.2tr | Tiết kiệm</code>). Gõ /cancel để huỷ.',
        );
        return;
      }
      const overview = await listPreciousOverview(env.DB, env);
      const quote = overview.quotes.find((q) => q.code === pending.precious_quote_code);
      const fallbackPrice = quote ? Math.round(tradeAction === 'sell' ? (quote.buy_price || quote.sell_price) : (quote.sell_price || quote.buy_price)) : 0;
      const customPrice = parts[qtyIdx + 1] ? parseShorthandAmount(parts[qtyIdx + 1]) : 0;
      const unitPrice = customPrice > 0 ? customPrice : fallbackPrice;
      const note = parts[qtyIdx + 2] || null;
      if (unitPrice <= 0) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Chưa có giá thị trường, vui lòng nhập rõ đơn giá (VD: <code>mua | 2 | 9200000</code>). Gõ /cancel để huỷ.',
        );
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      const created = await createPreciousHolding(env.DB, {
        asset_type: pending.precious_asset_type,
        action: tradeAction,
        quote_code: pending.precious_quote_code,
        brand_name: quote?.name || pending.precious_quote_code,
        quantity: qty,
        unit: quote?.unit || (pending.precious_asset_type === 'gold' ? 'chỉ' : pending.precious_asset_type === 'silver' ? 'lượng' : 'USD'),
        unit_price: unitPrice,
        trade_date: vnDateStr(),
        note,
      });
      const msg = await buildPreciousBotMessage(env.DB, env, origin, 'holdings');
      await sendTelegramMessage(
        token,
        chatId,
        `✅ Đã ghi <b>${tradeAction === 'sell' ? 'Bán' : 'Mua'} ${created.quantity} ${escapeHtml(created.unit)} ${escapeHtml(created.brand_name)}</b> (${formatVND(created.total_amount)})!\n\n${msg.text}`,
        { reply_markup: msg.reply_markup },
      );
      return;
    }

    if (pending?.action === 'pay_debt' && pending.debt_id && !rawText.startsWith('/')) {
      const parts = rawText.split('|').map((x) => x.trim());
      const amount = parseShorthandAmount(parts[0] || '');
      const note = parts[1] || 'Thanh toán qua Telegram';
      if (amount <= 0) {
        await sendTelegramMessage(token, chatId, '⚠️ Số tiền không hợp lệ (VD: 500k | CK VCB). Gõ /cancel để hủy.');
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      await addDebtPayment(env.DB, pending.debt_id, {
        amount,
        note,
        create_transaction: true,
      });
      const detail = await buildDebtDetailMessage(env.DB, pending.debt_id);
      if (detail) await sendTelegramMessage(token, chatId, detail.text, { reply_markup: detail.reply_markup });
      return;
    }

    if (pending?.action === 'view_tx' && !rawText.startsWith('/')) {
      const txId = Number(rawText.replace(/^#/, '').trim());
      if (!Number.isInteger(txId) || txId <= 0) {
        await sendTelegramMessage(token, chatId, '⚠️ ID giao dịch không hợp lệ (VD: 12). Gõ /cancel để hủy.');
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      const msg = await buildTxDetailMessage(env.DB, txId);
      if (!msg) {
        await sendTelegramMessage(token, chatId, `Không tìm thấy giao dịch <code>#${txId}</code>.`);
        return;
      }
      await sendTelegramMessage(token, chatId, msg.text, { reply_markup: msg.reply_markup });
      return;
    }

    if (pending?.action === 'edit_tx_cmd' && !rawText.startsWith('/')) {
      const match = rawText.match(/^#?(\d+)\s+(.+)$/);
      if (!match) {
        await sendTelegramMessage(
          token,
          chatId,
          '⚠️ Sai định dạng. Nhập: <code>ID số_tiền | nội_dung</code> (VD: 12 250k | Nội dung mới) hoặc gõ /cancel để hủy.',
        );
        return;
      }
      await clearPendingAction(env.DB, chatId, fromId, token, pending.prompt_msg_id);
      const txId = Number(match[1]);
      const bodyArg = match[2].trim();
      const parts = bodyArg.split('|').map((x) => x.trim());
      const patch: Record<string, unknown> = {};
      if (parts.length >= 2) {
        const amt = parseShorthandAmount(parts[0]);
        if (amt > 0) patch.amount = amt;
        if (parts[1]) patch.description = parts[1];
      } else {
        const amt = parseShorthandAmount(bodyArg);
        if (amt > 0) patch.amount = amt;
        else patch.description = bodyArg;
      }
      try {
        const updated = await updateTransaction(env.DB, txId, patch);
        if (!updated) {
          await sendTelegramMessage(token, chatId, `Không tìm thấy giao dịch <code>#${txId}</code>.`);
          return;
        }
        const msg = await buildTxDetailMessage(env.DB, txId);
        await sendTelegramMessage(
          token,
          chatId,
          `✅ Đã cập nhật GD <code>#${txId}</code>!\n\n${msg?.text || ''}`,
          msg ? { reply_markup: msg.reply_markup } : undefined,
        );
      } catch (err) {
        await sendTelegramMessage(
          token,
          chatId,
          `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không sửa được giao dịch')}`,
        );
      }
      return;
    }
  }

  if (cmd === '/help' || rawText === '❓ Hướng dẫn') {
    await sendTelegramMessage(token, chatId, buildDetailedHelpText(), {
      reply_markup: getQuickReplyKeyboard(settings),
    });
    return;
  }

  if (cmd === '/start' || cmd === '/menu') {
    await sendTelegramMessage(token, chatId, buildMainMenuText(), {
      reply_markup: getQuickReplyKeyboard(settings),
    });
    if (origin) {
      await sendTelegramMessage(token, chatId, '🌐 <b>Truy cập nhanh giao diện Web quản trị:</b>', {
        reply_markup: {
          inline_keyboard: [
            [
              message.chat.type === 'private'
                ? { text: '🌐 Mở Web App quản trị', web_app: { url: origin } }
                : { text: '🌐 Mở trang quản trị Web', url: origin },
            ],
          ],
        },
      });
    }
    return;
  }

  if (
    cmd === '/taisan' ||
    cmd === '/sodu' ||
    cmd === '/assets' ||
    cmd === '/balance' ||
    cmd === '/networth' ||
    (rawText === '💼 Tài sản' || rawText === '💼 Tài sản ròng')
  ) {
    const msg = await buildPortfolioOverviewMessage(env.DB, origin);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'portfolio', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/tk' || cmd === '/taikhoan' || cmd === '/banks' || cmd === '/accounts' || rawText === '🏦 Tài khoản NH') {
    const msg = await buildQuickSettingsMessage(env.DB, env, 'banks');
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'settings', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/vi' || cmd === '/wallet' || cmd === '/wallets' || rawText === '👛 Ví tiền') {
    const msg = await buildWalletsOverviewMessage(env.DB, origin);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'wallets', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/tietkiem' || cmd === '/savings' || cmd === '/saving' || rawText === '🐷 Sổ tiết kiệm') {
    const msg = await buildSavingsOverviewMessage(env.DB, origin);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'savings', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/ghinhanh' || cmd === '/ghitay' || cmd === '/add' || cmd === '/log' || rawText === '➕ Ghi thu / chi') {
    await sendMenuAndReplaceOld(
      env.DB,
      token,
      chatId,
      'quick_tx',
      '➕ <b>Ghi thu / chi thủ công</b>\nChọn loại giao dịch bạn muốn ghi:',
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '💸 Chi tiền (-)', callback_data: 'tx:new:debit' },
              { text: '💰 Thu tiền (+)', callback_data: 'tx:new:credit' },
            ],
            [{ text: '❌ Đóng', callback_data: 'ui:close' }],
          ],
        },
      },
    );
    return;
  }

  if (cmd === '/vang' || cmd === '/giavang' || cmd === '/sovang' || cmd === '/gold' || cmd === '/precious' || rawText === '🪙 Vàng & Bạc') {
    const searchArg = rawText === '🪙 Vàng & Bạc' ? '' : rawText.replace(/^\/[a-z0-9_]+(?:@[a-z0-9_]+)?\s*/i, '').trim();
    const msg = await buildPreciousBotMessage(env.DB, env, origin, 'portfolio', searchArg || undefined);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'precious', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/the' || cmd === '/thetd' || cmd === '/cards' || cmd === '/card' || cmd === '/credit' || rawText === '💳 Thẻ tín dụng') {
    const msg = await buildCreditCardsListMessage(env.DB, origin);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'credit_cards', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/no' || cmd === '/vayno' || cmd === '/debts' || cmd === '/debt' || rawText === '📒 Vay / Nợ') {
    const msg = await buildDebtListMessage(env.DB, 'active', origin);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'debts', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/homnay' || cmd === '/baocao' || cmd === '/today' || cmd === '/report' || (rawText === '📊 Báo cáo' || rawText === '📊 Báo cáo hôm nay')) {
    const msg = await buildReportMessage(env.DB, 'today');
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'report', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/baocaodaydu' || cmd === '/tonghop' || cmd === '/fullreport' || cmd === '/bcdaydu') {
    const arg = rawText.split(/\s+/)[1]?.toLowerCase() || '';
    const period: ReportChartPeriod = arg.includes('homnay') || arg === 'today' ? 'today' : arg.includes('7') ? '7d' : arg.includes('nam') || arg === 'year' ? 'year' : 'month';
    const msg = await buildFullFinancialReportMessage(env.DB, period, env, origin);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'report', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/bieudo' || cmd === '/chart' || cmd === '/charts') {
    const arg = rawText.split(/\s+/)[1]?.toLowerCase() || '';
    const period: ReportChartPeriod = arg.includes('homnay') || arg === 'today' ? 'today' : arg.includes('7') ? '7d' : arg.includes('nam') || arg === 'year' ? 'year' : 'month';
    const mode: ReportChartMode =
      arg.includes('taisan') || arg === 'ts' || arg === 'assets'
        ? 'pie_assets'
        : arg.includes('no') || arg === 'debt' || arg === 'liabilities'
          ? 'pie_liabilities'
          : arg.includes('rong') || arg === 'networth'
            ? 'pie_networth'
            : arg.includes('cot') || arg === 'bar'
              ? 'bar'
              : 'pie_debit_tag';
    const chart = await buildReportChartPayload(env.DB, period, mode, env);
    await sendTelegramPhoto(token, chatId, chart.png, chart.caption, {
      reply_markup: chart.reply_markup,
    });
    return;
  }

  if (cmd === '/thang' || cmd === '/month' || rawText === '📅 Báo cáo tháng') {
    const msg = await buildReportMessage(env.DB, 'month');
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'report', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/nam' || cmd === '/year' || rawText === '📅 Báo cáo năm') {
    const msg = await buildReportMessage(env.DB, 'year');
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'report', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/ganday' || cmd === '/recent' || cmd === '/txs' || (rawText === '🧾 DS giao dịch' || rawText === '🧾 Danh sách giao dịch' || rawText === '🧾 GD gần nhất')) {
    const msg = await buildRecentTxMessage(env.DB, 'all', 1);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'txlist', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/gd' || cmd === '/tx') {
    const arg = rawText.replace(/^\/\S+/, '').trim();
    if (!arg) {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        ['🧾 <b>Nhập ID giao dịch cần xem</b> (VD: 12):', '• Gõ /cancel để hủy'].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'view_tx',
        prompt_msg_id: sent.message_id,
        created_at: Date.now(),
      });
      return;
    }
    const txId = Number(arg.replace(/^#/, ''));
    if (!Number.isInteger(txId) || txId <= 0) {
      await sendTelegramMessage(token, chatId, '⚠️ ID giao dịch không hợp lệ (VD: <code>/gd 12</code>).');
      return;
    }
    const msg = await buildTxDetailMessage(env.DB, txId);
    if (!msg) {
      await sendTelegramMessage(token, chatId, `Không tìm thấy giao dịch <code>#${txId}</code>.`);
      return;
    }
    await sendTelegramMessage(token, chatId, msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/ghichu' || cmd === '/note') {
    const rest = rawText.replace(/^\/\S+/, '').trim();
    const match = rest.match(/^#?(\d+)\s+(.+)$/);
    if (!match) {
      await sendTelegramMessage(
        token,
        chatId,
        '🗒️ Cú pháp: <code>/ghichu ID nội_dung_ghi_chú</code> (VD: <code>/ghichu 12 Mua đồ gia dụng</code> hoặc <code>/ghichu 12 /empty</code> để xóa ghi chú).',
      );
      return;
    }
    const txId = Number(match[1]);
    const noteBody = match[2].trim();
    const nextNoteVal = noteBody === '/empty' || noteBody === '-' ? null : noteBody.slice(0, 500);
    try {
      const updated = await updateTransaction(env.DB, txId, { note: nextNoteVal });
      if (!updated) {
        await sendTelegramMessage(token, chatId, `Không tìm thấy giao dịch <code>#${txId}</code>.`);
        return;
      }
      const [allTags, channelCtx] = await Promise.all([
        listTransactionTags(env.DB),
        resolveTransactionChannelContext(env.DB),
      ]);
      await sendTelegramMessage(token, chatId, formatTransactionAlertHtml(updated.transaction, channelCtx), {
        reply_markup: buildTransactionInlineKeyboard(updated.transaction, allTags),
      });
    } catch (err) {
      await sendTelegramMessage(
        token,
        chatId,
        `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không lưu được ghi chú')}`,
      );
    }
    return;
  }

  if (cmd === '/sua' || cmd === '/edit') {
    const rest = rawText.replace(/^\/\S+/, '').trim();
    const match = rest.match(/^#?(\d+)\s+(.+)$/);
    if (!rest) {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          '✏️ <b>Nhập ID & nội dung sửa giao dịch</b> (<code>ID số_tiền | nội_dung</code>, VD: <code>12 250k | Nội dung mới</code>):',
          '• Gõ /cancel để hủy',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'edit_tx_cmd',
        prompt_msg_id: sent.message_id,
        created_at: Date.now(),
      });
      return;
    }
    if (!match) {
      await sendTelegramMessage(
        token,
        chatId,
        '⚠️ Sai cú pháp. Nhập: <code>/sua 12 250k | Nội dung mới</code>',
      );
      return;
    }
    const txId = Number(match[1]);
    const bodyArg = match[2].trim();
    const parts = bodyArg.split('|').map((s) => s.trim());
    const patch: Record<string, unknown> = {};
    if (parts.length >= 2) {
      const amt = parseShorthandAmount(parts[0]);
      if (amt > 0) patch.amount = amt;
      if (parts[1]) patch.description = parts[1];
    } else {
      const amt = parseShorthandAmount(bodyArg);
      if (amt > 0) patch.amount = amt;
      else patch.description = bodyArg;
    }
    try {
      const updated = await updateTransaction(env.DB, txId, patch);
      if (!updated) {
        await sendTelegramMessage(token, chatId, `Không tìm thấy giao dịch <code>#${txId}</code>.`);
        return;
      }
      const msg = await buildTxDetailMessage(env.DB, txId);
      await sendTelegramMessage(
        token,
        chatId,
        `✅ Đã cập nhật GD <code>#${txId}</code>!\n\n${msg?.text || ''}`,
        msg ? { reply_markup: msg.reply_markup } : undefined,
      );
    } catch (err) {
      await sendTelegramMessage(
        token,
        chatId,
        `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không sửa được giao dịch')}`,
      );
    }
    return;
  }

  if (cmd === '/taothe' || cmd === '/newtag' || cmd === '/addtag') {
    const tagName = rawText.replace(/^\/\S+/, '').trim();
    if (!tagName) {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        ['🏷️ <b>Nhập tên thẻ mới cần tạo</b> (VD: Ăn uống):', '• Gõ /cancel để hủy'].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'create_tag',
        prompt_msg_id: sent.message_id,
        created_at: Date.now(),
      });
      return;
    }
    try {
      const tag = await createTransactionTag(env.DB, { name: tagName });
      await sendTelegramMessage(token, chatId, `🏷️ Đã tạo thẻ: <b>${escapeHtml(tag.name)}</b>`);
    } catch (err) {
      await sendTelegramMessage(
        token,
        chatId,
        `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không tạo được thẻ')}`,
      );
    }
    return;
  }

  if (cmd === '/tag' || cmd === '/tags' || rawText === '🏷️ Lọc theo thẻ') {
    const arg = cmd.startsWith('/') ? rawText.replace(/^\/\S+/, '').trim() : '';
    if (arg) {
      const tags = await listTransactionTags(env.DB);
      const matched = tags.find((t) => t.name.toLowerCase() === arg.toLowerCase());
      if (matched) {
        const msg = await buildTagFilteredTxMessage(env.DB, matched.id, 1);
        await sendTelegramMessage(token, chatId, msg.text, { reply_markup: msg.reply_markup });
        return;
      }
    }
    const msg = await buildTagsMenuMessage(env.DB, 1);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'tags', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (rawText === '🔍 Tìm giao dịch' || cmd === '/tim' || cmd === '/search' || cmd === '/find') {
    const q = cmd.startsWith('/') ? rawText.replace(/^\/\S+/, '').trim() : '';
    if (!q) {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        ['🔍 <b>Nhập từ khóa cần tìm giao dịch</b> (VD: Cafe hoặc DH1024):', '• Gõ /cancel để hủy'].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'search_tx',
        prompt_msg_id: sent.message_id,
        created_at: Date.now(),
      });
      return;
    }
    const msg = await buildSearchTxMessage(env.DB, q, 1);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'search', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/qr' || cmd === '/vietqr' || rawText === '📱 Tạo VietQR') {
    const arg = cmd.startsWith('/') ? rawText.replace(/^\/\S+/, '').trim() : '';
    if (!arg) {
      const sent = await sendTelegramMessage(
        token,
        chatId,
        [
          '📱 <b>Nhập số tiền & nội dung tạo VietQR</b> (VD: <code>150k Thanh toan don DH101</code> hoặc <code>500000</code>):',
          '• Gõ /empty để tạo QR không cố định số tiền',
          '• Gõ /cancel để hủy',
        ].join('\n'),
        { reply_markup: getQuickReplyKeyboard(settings) },
      );
      await setPendingAction(env.DB, chatId, fromId, token, {
        action: 'create_qr',
        prompt_msg_id: sent.message_id,
        created_at: Date.now(),
      });
      return;
    }
    await sendTelegramVietQr(env, settings, token, chatId, arg);
    return;
  }

  if (cmd === '/link' || cmd === '/paylink') {
    const arg = rawText.replace(/^\/\S+/, '').trim();
    if (!arg) {
      const links = await listPaymentLinks(env.DB, { limit: 6 });
      if (links.length === 0) {
        await sendTelegramMessage(
          token,
          chatId,
          '🔗 Chưa có link thanh toán nào.\nTạo nhanh bằng lệnh: <code>/link 250k Đơn hàng A</code>',
        );
        return;
      }
      const lines = ['🔗 <b>LINK THANH TOÁN GẦN ĐÂY</b>', ''];
      const cancelRows: Array<Array<{ text: string; callback_data: string }>> = [];
      for (const lk of links) {
        const payUrl = origin ? `${origin}/#/pay/${lk.slug}` : `/#/pay/${lk.slug}`;
        lines.push(
          `• <b>${escapeHtml(lk.title)}</b> — ${formatVND(lk.expected_amount)} (${lk.status})\n  <code>${escapeHtml(lk.order_code)}</code> · ${escapeHtml(payUrl)}`,
        );
        if (lk.status === 'pending' && cancelRows.length < 3) {
          cancelRows.push([{ text: `❌ Hủy ${lk.order_code}`, callback_data: `pl:cancel:${lk.id}` }]);
        }
      }
      await sendTelegramMessage(token, chatId, lines.join('\n'), {
        reply_markup: { inline_keyboard: [...cancelRows, [{ text: '❌ Đóng', callback_data: 'ui:close' }]] },
      });
      return;
    }

    const tokens = arg.split(/\s+/);
    const amt = parseShorthandAmount(tokens[0]);
    if (amt <= 0) {
      await sendTelegramMessage(token, chatId, 'Cú pháp: <code>/link 250k Đơn hàng A</code>');
      return;
    }
    const title = tokens.slice(1).join(' ').trim() || `Thanh toán ${formatVND(amt)}`;
    try {
      const banks = await listBankAccounts(env.DB);
      const defaultBank = banks.find((b) => b.is_default) || banks[0];
      if (!defaultBank) {
        await sendTelegramMessage(token, chatId, '⚠️ Chưa có tài khoản ngân hàng mặc định để tạo link.');
        return;
      }
      const created = await createPaymentLink(env.DB, {
        title,
        expected_amount: amt,
        bank_code: defaultBank.bank_code,
        account_number: defaultBank.account_number,
        account_holder: defaultBank.account_holder,
      });
      const payUrl = origin ? `${origin}/#/pay/${created.slug}` : `/#/pay/${created.slug}`;
      await sendTelegramMessage(
        token,
        chatId,
        [
          '✅ <b>Đã tạo Link thanh toán mới</b>',
          `🧾 Tiêu đề: ${escapeHtml(created.title)}`,
          `💰 Số tiền: <b>${formatVND(created.expected_amount)}</b>`,
          `📦 Mã đơn: <code>${escapeHtml(created.order_code)}</code>`,
          `🔗 Link: ${escapeHtml(payUrl)}`,
        ].join('\n'),
        {
          reply_markup: {
            inline_keyboard: [[{ text: `❌ Hủy ${created.order_code}`, callback_data: `pl:cancel:${created.id}` }, { text: '❌ Đóng', callback_data: 'ui:close' }]],
          },
        },
      );
    } catch (err) {
      await sendTelegramMessage(
        token,
        chatId,
        `⚠️ ${escapeHtml(err instanceof Error ? err.message : 'Không tạo được link thanh toán')}`,
      );
    }
    return;
  }

  if (cmd === '/hopthu' || cmd === '/spam' || cmd === '/inbox' || cmd === '/mail' || rawText === '📥 Hộp thư & Spam') {
    const msg = await buildInboundBoxMessage(env.DB, cmd === '/spam' ? 'spam' : 'inbox', 1);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'box', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/xuat' || cmd === '/export' || cmd === '/csv' || rawText === '📤 Xuất CSV' || rawText === '📤 Xuất Excel') {
    const arg = cmd.startsWith('/') ? rawText.replace(/^\/\S+/, '').trim().toLowerCase() : 'month';
    const initialPeriod: 'today' | '7d' | 'month' | 'all' =
      arg === 'homnay' || arg === 'today'
        ? 'today'
        : arg === '7d' || arg === '7ngay'
          ? '7d'
          : arg === 'all' || arg === 'tatca'
            ? 'all'
            : 'month';
    const menu = buildExportCsvMenu(initialPeriod, false);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'report', menu.text, {
      reply_markup: menu.reply_markup,
    });
    return;
  }

  if (cmd === '/members' || cmd === '/thanhvien' || cmd === '/user') {
    const arg = rawText.replace(/^\/(?:members|thanhvien|user)(?:@[a-z0-9_]+)?\s*/i, '').trim();
    const repliedUserId = message.reply_to_message?.from?.id ? String(message.reply_to_message.from.id) : '';
    const targetId = /^-?\d{4,20}$/.test(arg) ? arg : repliedUserId;
    if (targetId) {
      const msg = await buildUserLookupMessage(token, chatId, targetId, settings);
      await sendMenuAndReplaceOld(env.DB, token, chatId, 'members', msg.text, { reply_markup: msg.reply_markup });
      return;
    }
    const msg = await buildGroupMembersMessage(env.DB, token, chatId, chatType, settings);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'members', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (cmd === '/caidat' || cmd === '/settings' || rawText === '⚙️ Cài đặt') {
    const msg = await buildQuickSettingsMessage(env.DB, env);
    await sendMenuAndReplaceOld(env.DB, token, chatId, 'settings', msg.text, { reply_markup: msg.reply_markup });
    return;
  }

  if (rawText.startsWith('/')) {
    await sendTelegramMessage(
      token,
      chatId,
      'Lệnh không hợp lệ. Bấm /menu hoặc /help để xem danh sách lệnh.',
    );
    return;
  }

  // 3. Natural language / Forwarded bank notification -> Record Transaction
  const outcome = await createTransactionFromTelegramText({
    db: env.DB,
    env,
    settings,
    chatId,
    messageId: message.message_id || 0,
    senderLabel,
    text: rawText,
  });

  if (!outcome.tx) {
    if (message.chat.type === 'private') {
      await sendTelegramMessage(token, chatId, outcome.note || 'Không ghi nhận được giao dịch.');
    }
    return;
  }

  const tx = outcome.tx;
  const [tags, channelCtx] = await Promise.all([
    listTransactionTags(env.DB),
    resolveTransactionChannelContext(env.DB),
  ]);
  await sendTelegramMessage(token, chatId, formatTransactionAlertHtml(tx, channelCtx), {
    reply_markup: buildTransactionInlineKeyboard(tx, tags),
  });
}

export async function setupTelegramBotWebhook(params: {
  db: D1Database;
  env: Env;
  origin: string;
}): Promise<{
  ok: boolean;
  webhook_url: string;
  description?: string;
  info?: TelegramWebhookStatusInfo | null;
}> {
  const { db, env, origin } = params;
  await ensureSchema(db);
  let settings = await getSettings(db, env ?? ({} as Env));
  const token = settings.telegram_bot_token.trim();
  if (!token) {
    throw new Error('Vui lòng nhập và lưu Telegram Bot Token trước');
  }

  let secret = (settings.telegram_webhook_secret || '').trim();
  if (!secret) {
    secret = generateRandomSecret('tgwh_', 20).replace(/[^A-Za-z0-9_-]/g, '');
    settings = await updateSettings(db, { telegram_webhook_secret: secret }, env);
  }

  const webhookUrl = `${origin}/api/telegram/webhook`;
  const whRes = await telegramApiCall(token, 'setWebhook', {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query', 'my_chat_member'],
  });
  if (!whRes.ok) {
    return { ok: false, webhook_url: webhookUrl, description: whRes.description };
  }

  await Promise.all([
    telegramApiCall(token, 'setMyCommands', {
      commands: TELEGRAM_BOT_COMMANDS,
    }),
    telegramApiCall(token, 'setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: 'Mở Web',
        web_app: { url: origin },
      },
    }),
  ]);

  const info = await getTelegramWebhookInfo(db, env);
  return { ok: true, webhook_url: webhookUrl, info };
}

export interface TelegramWebhookStatusInfo {
  url: string;
  pending_update_count: number;
  last_error_date?: number;
  last_error_message?: string;
  max_connections?: number;
}

export async function getTelegramWebhookInfo(
  db: D1Database,
  env: Env,
): Promise<TelegramWebhookStatusInfo | null> {
  await ensureSchema(db);
  const settings = await getSettings(db, env ?? ({} as Env));
  const token = settings.telegram_bot_token.trim();
  if (!token) return null;
  const res = await telegramApiCall<TelegramWebhookStatusInfo>(token, 'getWebhookInfo', {});
  return res.ok && res.result ? res.result : null;
}

async function sendTelegramVietQr(
  env: Env,
  settings: AppSettings,
  token: string,
  chatId: string,
  arg: string,
): Promise<void> {
  const banks = await listBankAccounts(env.DB);
  const defaultBank = banks.find((b) => b.is_default) || banks[0];
  if (!defaultBank) {
    await sendTelegramMessage(
      token,
      chatId,
      '⚠️ Chưa có tài khoản ngân hàng nào. Vui lòng thêm ít nhất 1 tài khoản trong Cài đặt trên Web hoặc /caidat.',
    );
    return;
  }
  const cleanArg = arg === '/empty' ? '' : arg.trim();
  const tokens = cleanArg ? cleanArg.split(/\s+/) : [];
  const parsedAmt = tokens.length > 0 ? parseShorthandAmount(tokens[0]) : 0;
  const amount = parsedAmt > 0 ? parsedAmt : 0;
  const userNote = (parsedAmt > 0 ? tokens.slice(1).join(' ') : cleanArg).trim();
  const ttlMinutes = Math.min(1440, Math.max(1, settings.telegram_qr_ttl_minutes || 10));

  let paymentLinkId: number | null = null;
  let orderCode = `QR${Date.now().toString(36).toUpperCase().slice(-6)}`;
  if (amount > 0) {
    const link = await createPaymentLink(env.DB, {
      title: userNote || `VietQR Telegram ${formatVND(amount)}`,
      expected_amount: amount,
      bank_code: defaultBank.bank_code,
      account_number: defaultBank.account_number,
      account_holder: defaultBank.account_holder,
      expires_in_minutes: ttlMinutes,
    });
    paymentLinkId = link.id;
    orderCode = link.order_code;
  }

  const resolvedBank = findBank(defaultBank.bank_code);
  const resolvedBin = resolvedBank?.bin || defaultBank.bank_bin;
  const addInfo = userNote ? `${orderCode} ${userNote}`.slice(0, 60) : orderCode;
  const payload = generateVietQRPayload({
    bin: resolvedBin,
    accountNumber: defaultBank.account_number,
    amount: amount > 0 ? amount : undefined,
    addInfo,
  });
  // Use clean standard QR ('qronly', no center badge, 4-module quiet zone) identical to Web payment QR
  // so Telegram JPEG compression never breaks strict banking app scanners (CAKE, VCB, TCB, MB, etc.).
  const png = renderVietQrPng({
    payload,
    template: 'qronly',
    badge: 'none',
    bankCode: resolvedBank?.code || defaultBank.bank_code,
    bankShortName: resolvedBank?.shortName || defaultBank.bank_name,
    accountNumber: defaultBank.account_number,
    accountHolder: defaultBank.account_holder,
    amount: amount > 0 ? amount : undefined,
    addInfo,
  });
  const captionLines = [
    `📱 <b>MÃ VIETQR · ${escapeHtml(defaultBank.bank_name)}</b>`,
    `🏦 STK: <code>${escapeHtml(defaultBank.account_number)}</code> (${escapeHtml(defaultBank.account_holder)})`,
    amount > 0 ? `💰 Số tiền: <b>${formatVND(amount)}</b>` : '💰 Số tiền: <i>Khách tự nhập</i>',
    `📦 Mã đơn: <code>${escapeHtml(orderCode)}</code>`,
    `📝 Nội dung CK: <code>${escapeHtml(addInfo)}</code>`,
    `⏳ <i>Tự động xóa & báo khi nhận tiền hoặc hết hạn sau ${ttlMinutes} phút.</i>`,
  ].filter(Boolean);
  const sent = await sendTelegramPhoto(token, chatId, png, captionLines.join('\n'), {
    reply_markup: {
      inline_keyboard: [[{ text: '❌ Hủy QR này', callback_data: `qr:cancel:${orderCode}` }]],
    },
  });
  if (sent.ok && sent.message_id) {
    const nowMs = Date.now();
    const expiresIso = new Date(nowMs + ttlMinutes * 60_000).toISOString();
    await env.DB
      .prepare(
        `INSERT INTO telegram_qr_sessions (
          chat_id, message_id, payment_link_id, order_code, expected_amount, ttl_minutes, status, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .bind(
        chatId,
        sent.message_id,
        paymentLinkId,
        orderCode,
        amount,
        ttlMinutes,
        expiresIso,
        new Date(nowMs).toISOString(),
      )
      .run();
  }
}

export async function handlePaidTelegramQrSessions(
  db: D1Database,
  env: Env,
  tx: TransactionRecord,
  matchedLink: PaymentLinkRecord | null,
): Promise<number> {
  if (tx.transaction_type !== 'credit') return 0;
  await ensureSchema(db);
  const settings = await getSettings(db, env ?? ({} as Env));
  const token = settings.telegram_bot_token.trim();
  if (!token) return 0;

  const { results } = await db
    .prepare("SELECT * FROM telegram_qr_sessions WHERE status = 'pending' ORDER BY id DESC LIMIT 50")
    .all<{
      id: number;
      chat_id: string;
      message_id: number;
      payment_link_id: number | null;
      order_code: string;
      expected_amount: number;
      ttl_minutes: number;
    }>();

  if (!results || results.length === 0) return 0;

  const txOrder = (tx.order_id || '').trim().toUpperCase();
  const txDesc = (tx.description || '').toUpperCase();
  let handled = 0;

  for (const sess of results) {
    const codeUpper = (sess.order_code || '').trim().toUpperCase();
    const matchedByLink = Boolean(matchedLink && sess.payment_link_id && sess.payment_link_id === matchedLink.id);
    const matchedByCode =
      Boolean(codeUpper) &&
      (txOrder === codeUpper || txDesc.includes(codeUpper)) &&
      (sess.expected_amount <= 0 || tx.amount >= sess.expected_amount);

    if (!matchedByLink && !matchedByCode) continue;

    const upd = await db
      .prepare("UPDATE telegram_qr_sessions SET status = 'paid' WHERE id = ? AND status = 'pending'")
      .bind(sess.id)
      .run();
    if (Number(upd.meta.changes || 0) === 0) continue;

    await telegramApiCall(token, 'deleteMessage', {
      chat_id: sess.chat_id,
      message_id: sess.message_id,
    }).catch(() => {});

    await sendTelegramMessage(
      token,
      sess.chat_id,
      [
        '✅ <b>THANH TOÁN VIETQR THÀNH CÔNG!</b>',
        `💰 Đã nhận: <b>+${formatVND(tx.amount)}</b> · ${escapeHtml(tx.bank_name)}`,
        `📦 Mã đơn: <code>${escapeHtml(sess.order_code)}</code>`,
        `🧾 Giao dịch: <code>#${tx.id}</code>`,
      ].join('\n'),
      { reply_markup: { inline_keyboard: [[{ text: '❌ Đóng', callback_data: 'ui:close' }]] } },
    ).catch(() => {});
    handled++;
  }
  return handled;
}

export async function expireDueTelegramQrSessions(db: D1Database, env: Env): Promise<number> {
  await ensureSchema(db);
  const settings = await getSettings(db, env ?? ({} as Env));
  const token = settings.telegram_bot_token.trim();
  const nowIso = new Date().toISOString();

  const { results } = await db
    .prepare("SELECT * FROM telegram_qr_sessions WHERE status = 'pending' AND expires_at <= ? LIMIT 50")
    .bind(nowIso)
    .all<{
      id: number;
      chat_id: string;
      message_id: number;
      payment_link_id: number | null;
      order_code: string;
      ttl_minutes: number;
    }>();

  if (!results || results.length === 0) return 0;

  let expiredCount = 0;
  for (const sess of results) {
    const upd = await db
      .prepare("UPDATE telegram_qr_sessions SET status = 'expired' WHERE id = ? AND status = 'pending'")
      .bind(sess.id)
      .run();
    if (Number(upd.meta.changes || 0) === 0) continue;

    if (sess.payment_link_id) {
      await db
        .prepare("UPDATE payment_links SET status = 'expired' WHERE id = ? AND status = 'pending'")
        .bind(sess.payment_link_id)
        .run()
        .catch(() => {});
    }

    if (token) {
      await telegramApiCall(token, 'deleteMessage', {
        chat_id: sess.chat_id,
        message_id: sess.message_id,
      }).catch(() => {});

      await sendTelegramMessage(
        token,
        sess.chat_id,
        `⌛ Mã VietQR (<code>${escapeHtml(sess.order_code)}</code>) đã hết thời gian chờ (${sess.ttl_minutes} phút) và đã được tự động xóa.`,
        { reply_markup: { inline_keyboard: [[{ text: '❌ Đóng', callback_data: 'ui:close' }]] } },
      ).catch(() => {});
    }
    expiredCount++;
  }
  return expiredCount;
}
