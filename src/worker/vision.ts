import { findBank } from '../shared/banks';
import { resolveAiPrompt, resolveReceiptScanPrompt } from '../shared/ai-prompts';
import { bytesToBase64 } from '../shared/halftone';
import type {
  AppSettings,
  BankAccountRecord,
  ReceiptVerificationExtracted,
  ReceiptVerificationResult,
  ReceiptVerificationVerdict,
  SavingsBookVisionExtraction,
  SavingsInterestPaymentMode,
  SavingsRolloverMode,
  ScannedMenuResult,
} from '../shared/types';
import { computeMaturityDate, parseYmdUtc } from '../shared/savings';
import { formatVND, normalizeAccountNumber } from '../shared/vietqr';
import { listBankAccounts } from './db';
import { callOpenAiCompatibleChat, extractOpenAiTextAndJson } from './openai-compat';
import { extractOrderId } from './parser';

export const MAX_VISION_IMAGE_BYTES = Math.floor(1.5 * 1024 * 1024);
const VISION_TIMEOUT_MS = 15_000;

export const VISION_MODELS = [
  '@cf/google/gemma-3-12b-it',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/meta/llama-3.2-11b-vision-instruct',
] as const;

export class VisionInputError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface AiRunner {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  let binary: string;
  try {
    binary = atob(clean);
  } catch {
    throw new VisionInputError(400, 'Chuỗi base64 của ảnh không hợp lệ');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function matchesImageMagicBytes(mime: string, bytes: Uint8Array): boolean {
  if (mime === 'image/png') {
    if (bytes.length < 8) return false;
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'image/webp') {
    if (bytes.length < 12) return false;
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    return riff === 'RIFF' && webp === 'WEBP';
  }
  if (mime === 'image/gif') {
    return (
      bytes.length >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    );
  }
  return false;
}

export function parseAndValidateImageDataUrl(rawUrl: unknown): {
  dataUrl: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  bytes: Uint8Array;
} {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new VisionInputError(400, 'Thiếu dữ liệu ảnh (image_data_url)');
  }
  const match = rawUrl.trim().match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new VisionInputError(400, 'Chỉ hỗ trợ ảnh base64 định dạng PNG, JPEG hoặc WebP');
  }

  const rawMime = match[1].toLowerCase();
  const mime: 'image/png' | 'image/jpeg' | 'image/webp' =
    rawMime === 'image/jpg' ? 'image/jpeg' : (rawMime as 'image/png' | 'image/jpeg' | 'image/webp');
  const bytes = decodeBase64Bytes(match[2]);

  if (bytes.byteLength === 0) {
    throw new VisionInputError(400, 'Dữ liệu ảnh trống');
  }
  if (bytes.byteLength > MAX_VISION_IMAGE_BYTES) {
    throw new VisionInputError(413, 'Ảnh tải lên vượt quá giới hạn 1.5 MB');
  }
  if (!matchesImageMagicBytes(mime, bytes)) {
    throw new VisionInputError(400, 'Định dạng file ảnh không hợp lệ hoặc không khớp chữ ký nhị phân');
  }

  return {
    mime,
    bytes,
    dataUrl: `data:${mime};base64,${bytesToBase64(bytes)}`,
  };
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`Vision timeout after ${timeoutMs}ms`)), timeoutMs);
    }),
  ]);
}

export async function runVisionJsonPrompt(params: {
  ai?: unknown;
  settings?: AppSettings;
  allowLocal?: boolean;
  systemPrompt: string;
  userPrompt: string;
  normalizedDataUrl: string;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ parsed: Record<string, unknown>; modelUsed: string }> {
  const maxTokens = typeof params.maxTokens === 'number' && params.maxTokens > 0 ? Math.round(params.maxTokens) : 700;
  const temperature = typeof params.temperature === 'number' ? params.temperature : 0.1;
  const payload = {
    messages: [
      { role: 'system', content: params.systemPrompt },
      {
        role: 'user',
        content: [
          { type: 'text', text: params.userPrompt },
          { type: 'image_url', image_url: { url: params.normalizedDataUrl } },
        ],
      },
    ],
    max_tokens: maxTokens,
    temperature,
  };

  let customVisionError: string | null = null;
  const customSettings = params.settings;
  const customModel =
    customSettings?.ai_provider === 'openai_compatible'
      ? customSettings.ai_custom_vision_model?.trim() || customSettings.ai_custom_text_model?.trim() || ''
      : '';

  if (customSettings?.ai_provider === 'openai_compatible' && customSettings.ai_custom_base_url?.trim() && customModel) {
    try {
      const chatRes = await callOpenAiCompatibleChat({
        baseUrl: customSettings.ai_custom_base_url,
        apiKey: customSettings.ai_custom_api_key,
        model: customModel,
        messages: payload.messages,
        maxTokens,
        temperature,
        jsonMode: false,
        timeoutMs: 14_000,
        allowLocal: params.allowLocal,
      });
      const parsed = chatRes.parsedJson || extractOpenAiTextAndJson(chatRes.rawText).json;
      if (parsed) {
        return { parsed, modelUsed: chatRes.modelUsed };
      }
      customVisionError = `Model ${customModel} trả về kết quả không phải JSON hợp lệ`;
    } catch (err) {
      customVisionError = err instanceof Error ? err.message : String(err);
      console.warn('[finmark] OpenAI-compatible Vision failed:', customVisionError);
    }

    if (customSettings.ai_workers_fallback === false || !params.ai || typeof (params.ai as AiRunner).run !== 'function') {
      throw new VisionInputError(502, `API AI Vision lỗi: ${(customVisionError || 'Không phân tích được ảnh').slice(0, 180)}`);
    }
  }

  if (!params.ai || typeof (params.ai as AiRunner).run !== 'function') {
    throw new VisionInputError(
      503,
      customVisionError
        ? `API AI Vision lỗi (${customVisionError.slice(0, 140)}) và Workers AI (binding AI) chưa khả dụng`
        : 'Chưa cấu hình API AI riêng và Workers AI (binding AI) chưa sẵn sàng trên môi trường này',
    );
  }

  const runner = params.ai as AiRunner;
  const modelErrors: string[] = [];
  if (customVisionError) {
    modelErrors.push(customVisionError);
  }
  for (const model of VISION_MODELS) {
    const shortModel = model.split('/').pop() || model;
    try {
      const out = await runWithTimeout(runner.run(model, payload), VISION_TIMEOUT_MS);
      const extracted = extractOpenAiTextAndJson(out);
      if (extracted.json) {
        return { parsed: extracted.json, modelUsed: model };
      }
      const snippet = extracted.text.replace(/\s+/g, ' ').trim().slice(0, 60);
      modelErrors.push(`${shortModel}: không phải JSON${snippet ? ` ("${snippet}")` : ''}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/agree|license/i.test(msg)) {
        try {
          await runWithTimeout(runner.run(model, { prompt: 'agree' }), VISION_TIMEOUT_MS);
          const retryOut = await runWithTimeout(runner.run(model, payload), VISION_TIMEOUT_MS);
          const retryExtracted = extractOpenAiTextAndJson(retryOut);
          if (retryExtracted.json) {
            return { parsed: retryExtracted.json, modelUsed: model };
          }
          modelErrors.push(`${shortModel}: không phải JSON sau agree`);
          continue;
        } catch (retryErr) {
          const rMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          modelErrors.push(`${shortModel}: ${rMsg.slice(0, 60)}`);
          continue;
        }
      }
      modelErrors.push(`${shortModel}: ${msg.slice(0, 60)}`);
    }
  }

  const combinedErr = modelErrors.join(' | ') || 'Không phân tích được nội dung ảnh từ Workers AI';
  throw new VisionInputError(502, `Workers AI Vision lỗi: ${combinedErr.slice(0, 260)}`);
}

function parseVndAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return Math.round(raw);
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim().toLowerCase().replace(/đ|vnđ|vnd|\s+/gi, '');
  if (!text) return null;

  const kMatch = text.match(/^(\d+(?:[.,]\d+)?)k$/);
  if (kMatch) {
    const base = Number(kMatch[1].replace(',', '.'));
    return Number.isFinite(base) && base > 0 ? Math.round(base * 1000) : null;
  }

  const normalized = text.replace(/[.,]\d{1,2}$/, (m, offset, str) => {
    // Only strip trailing decimal cents (.00 / ,00) when preceded by a dot/comma thousand group or >= 4 chars
    const before = str.slice(0, offset);
    if (m.length === 3 && (/[.,]/.test(before) || /^\d{4,}$/.test(before))) return '';
    return m;
  });
  const digitsOnly = normalized.replace(/[^\d]/g, '');
  if (!digitsOnly) return null;
  const num = Number(digitsOnly);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
}

function matchShopAccount(
  accounts: BankAccountRecord[],
  extractedBankCode: string | null,
  extractedAcc: string | null,
): BankAccountRecord | null {
  if (accounts.length === 0) return null;
  const normBank = extractedBankCode ? (findBank(extractedBankCode)?.code || extractedBankCode).toUpperCase() : '';
  const normAcc = normalizeAccountNumber(extractedAcc || '');
  const digitsOnly = normAcc.replace(/\D/g, '');

  if (normAcc) {
    const exactMatches = accounts.filter((a) => normalizeAccountNumber(a.account_number) === normAcc);
    if (exactMatches.length === 1) return exactMatches[0];
    if (exactMatches.length > 1) {
      return (
        exactMatches.find(
          (a) => !normBank || (findBank(a.bank_code)?.code || a.bank_code).toUpperCase() === normBank,
        ) || exactMatches[0]
      );
    }

    // Support receipts with masked account numbers like ***6888 or XXXXX6888 when tail >= 4 digits
    if (digitsOnly.length >= 4) {
      const tailMatches = accounts.filter((a) => {
        const shopDigits = normalizeAccountNumber(a.account_number).replace(/\D/g, '');
        if (shopDigits.length < digitsOnly.length || !shopDigits.endsWith(digitsOnly)) {
          return false;
        }
        return !normBank || (findBank(a.bank_code)?.code || a.bank_code).toUpperCase() === normBank;
      });
      if (tailMatches.length === 1) return tailMatches[0];
    }
    return null;
  }

  if (normBank) {
    const bankMatches = accounts.filter(
      (a) => (findBank(a.bank_code)?.code || a.bank_code).toUpperCase() === normBank,
    );
    if (bankMatches.length === 1) return bankMatches[0];
  }

  return null;
}

interface LedgerCandidateRow {
  id: number;
  order_id: string | null;
  reference_code: string | null;
  amount: number;
  bank_code: string;
  account_number: string;
  description: string | null;
  transaction_date: string;
}

function containsExactOrderToken(text: string, code: string): boolean {
  const clean = code.trim().toUpperCase();
  if (!clean) return false;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Z0-9])${escaped}([^A-Z0-9]|$)`, 'i').test(text);
}

function isGenericTransferContent(text: string): boolean {
  const cleaned = text
    .toUpperCase()
    .replace(/\b(?:CHUYEN\s+TIEN|CHUYEN\s+KHOAN|THANH\s+TOAN|TRA\s+TIEN|CK|QR|VIETQR|NOI\s+DUNG|NGUYEN\s+VAN\s+[A-Z]|KHACH\s+HANG|DON\s+HANG|GIAO\s+DICH|IBFT|NAPAS)\b/g, ' ')
    .replace(/[^A-Z0-9]/g, '');
  return cleaned.length < 8;
}

function pickBestMatchingTransaction(
  rows: LedgerCandidateRow[],
  params: {
    account: BankAccountRecord;
    extractedAmount: number | null;
    expectedAmount?: number | null;
    extractedOrderId: string | null;
    expectedOrderId: string | null;
    referenceCode: string | null;
    transferContent: string | null;
  },
): LedgerCandidateRow | null {
  const roundedExpectedAmt =
    params.expectedAmount && params.expectedAmount > 0 ? Math.round(params.expectedAmount) : null;
  if (
    roundedExpectedAmt !== null &&
    params.extractedAmount !== null &&
    params.extractedAmount > 0 &&
    params.extractedAmount !== roundedExpectedAmt
  ) {
    return null;
  }
  if (
    params.expectedOrderId &&
    params.extractedOrderId &&
    params.extractedOrderId !== params.expectedOrderId
  ) {
    return null;
  }

  const targetAmount =
    params.extractedAmount && params.extractedAmount > 0
      ? params.extractedAmount
      : roundedExpectedAmt;
  const targetBank = (findBank(params.account.bank_code)?.code || params.account.bank_code).toUpperCase();
  const targetAcc = normalizeAccountNumber(params.account.account_number);
  const normRef = (params.referenceCode || '').trim().toUpperCase();
  const normContent = (params.transferContent || '').trim().toUpperCase();
  const nowMs = Date.now();

  let best: { row: LedgerCandidateRow; score: number } | null = null;
  for (const row of rows) {
    const rowBank = (findBank(row.bank_code)?.code || row.bank_code).toUpperCase();
    const rowAcc = normalizeAccountNumber(row.account_number);
    if (rowBank !== targetBank || rowAcc !== targetAcc) continue;
    if (targetAmount !== null && Math.round(row.amount) !== targetAmount) continue;

    const rowRef = (row.reference_code || '').trim().toUpperCase();
    const rowOrder = (row.order_id || '').trim().toUpperCase();
    const rowDesc = (row.description || '').trim().toUpperCase();

    if (
      params.expectedOrderId &&
      rowOrder !== params.expectedOrderId &&
      !containsExactOrderToken(rowDesc, params.expectedOrderId)
    ) {
      continue;
    }

    let score = targetAmount !== null ? 10 : 0;

    if (normRef.length >= 4 && rowRef && normRef === rowRef) {
      score += 40;
    }
    if (
      params.extractedOrderId &&
      (rowOrder === params.extractedOrderId || containsExactOrderToken(rowDesc, params.extractedOrderId))
    ) {
      score += 30;
    }
    if (
      params.expectedOrderId &&
      (rowOrder === params.expectedOrderId || containsExactOrderToken(rowDesc, params.expectedOrderId))
    ) {
      score += 30;
    }

    const rowTimeMs = Date.parse(row.transaction_date);
    const within30m = Number.isFinite(rowTimeMs) && Math.abs(nowMs - rowTimeMs) <= 30 * 60 * 1000;
    if (
      !isGenericTransferContent(normContent) &&
      normContent.length >= 10 &&
      rowDesc &&
      within30m &&
      (rowDesc.includes(normContent) || normContent.includes(rowDesc))
    ) {
      score += 25;
    }

    // Never match on bare amount alone; require exact amount (10) + >= 1 strong unique identifier (>= 25).
    if (score >= 35) {
      if (!best || score > best.score) {
        best = { row, score };
      }
    }
  }
  return best?.row || null;
}

export async function verifyTransferReceiptImage(params: {
  db: D1Database;
  ai?: unknown;
  settings: AppSettings;
  allowLocal?: boolean;
  imageDataUrl: unknown;
  expectedOrderCode?: string;
  expectedAmount?: number;
  allowedBanks?: string[];
}): Promise<ReceiptVerificationResult> {
  const { dataUrl } = parseAndValidateImageDataUrl(params.imageDataUrl);
  const { parsed, modelUsed } = await runVisionJsonPrompt({
    ai: params.ai,
    settings: params.settings,
    allowLocal: params.allowLocal,
    normalizedDataUrl: dataUrl,
    systemPrompt: resolveAiPrompt('verify_receipt', params.settings?.ai_verify_receipt_prompt),
    userPrompt: resolveAiPrompt('verify_receipt_user', params.settings?.ai_verify_receipt_user_prompt),
  });

  const amount = parseVndAmount(parsed.amount);
  const rawBank = typeof parsed.bank_code === 'string' ? parsed.bank_code.trim() : '';
  const bankObj = rawBank ? findBank(rawBank) : undefined;
  const bank_code = bankObj ? bankObj.code : rawBank ? rawBank.toUpperCase() : null;
  const rawAcc = typeof parsed.recipient_account === 'string' ? parsed.recipient_account.trim() : '';
  const recipient_account = rawAcc ? normalizeAccountNumber(rawAcc) : null;
  const transfer_content =
    typeof parsed.transfer_content === 'string' && parsed.transfer_content.trim()
      ? parsed.transfer_content.trim()
      : null;
  const reference_code =
    typeof parsed.reference_code === 'string' && parsed.reference_code.trim()
      ? parsed.reference_code.trim()
      : null;
  const transfer_time =
    typeof parsed.transfer_time === 'string' && parsed.transfer_time.trim()
      ? parsed.transfer_time.trim()
      : null;
  const confidenceRaw = Number(parsed.confidence);
  const confidence = Number.isFinite(confidenceRaw) ? Math.max(0, Math.min(1, confidenceRaw)) : 0.7;

  const extracted: ReceiptVerificationExtracted = {
    amount,
    bank_code,
    recipient_account,
    transfer_content,
    reference_code,
    transfer_time,
    confidence,
  };

  const allAccounts = await listBankAccounts(params.db);
  const normalizedAllowed = (params.allowedBanks || [])
    .map((b) => (findBank(b)?.code || b).trim().toUpperCase())
    .filter(Boolean);
  const scopedAccounts =
    normalizedAllowed.length > 0
      ? allAccounts.filter((a) => normalizedAllowed.includes((findBank(a.bank_code)?.code || a.bank_code).toUpperCase()))
      : allAccounts;

  const matchedAcc = matchShopAccount(scopedAccounts, bank_code, recipient_account);
  const warnings: string[] = [];

  const expectedAmt =
    typeof params.expectedAmount === 'number' && Number.isFinite(params.expectedAmount) && params.expectedAmount > 0
      ? Math.round(params.expectedAmount)
      : null;
  const expectedOrder = params.expectedOrderCode?.trim()
    ? extractOrderId(params.expectedOrderCode.trim(), params.settings.order_prefixes, params.expectedOrderCode.trim()) ||
      params.expectedOrderCode.trim().toUpperCase()
    : null;
  const extractedOrder = transfer_content
    ? extractOrderId(transfer_content, params.settings.order_prefixes)
    : null;

  if (expectedAmt !== null && amount !== null && expectedAmt !== amount) {
    warnings.push(`Số tiền trên ảnh (${formatVND(amount)}) khác số tiền kỳ vọng (${formatVND(expectedAmt)})`);
  }
  if (expectedOrder && extractedOrder && expectedOrder !== extractedOrder) {
    warnings.push(`Mã đơn trên ảnh (${extractedOrder}) khác mã đơn kỳ vọng (${expectedOrder})`);
  }

  let verdict: ReceiptVerificationVerdict = 'pending_unverified';
  let verdict_label = 'Chưa thấy biến động vào sổ — KHÔNG tự động cộng tiền';
  let matchedRow: LedgerCandidateRow | null = null;

  if (!matchedAcc) {
    verdict = 'account_mismatch';
    verdict_label = 'Sai tài khoản nhận hoặc ngân hàng ngoài phạm vi cho phép';
    warnings.push('Tài khoản nhận trên biên lai không khớp với tài khoản nhận tiền được phép của shop.');
  } else {
    const query = await params.db
      .prepare(
        "SELECT id, order_id, reference_code, amount, bank_code, account_number, description, transaction_date FROM transactions WHERE transaction_type = 'credit' AND UPPER(bank_code) = UPPER(?) ORDER BY id DESC LIMIT 50",
      )
      .bind(matchedAcc.bank_code)
      .all<LedgerCandidateRow>();
    matchedRow = pickBestMatchingTransaction(query.results || [], {
      account: matchedAcc,
      extractedAmount: amount,
      expectedAmount: expectedAmt,
      extractedOrderId: extractedOrder,
      expectedOrderId: expectedOrder,
      referenceCode: reference_code,
      transferContent: transfer_content,
    });

    if (matchedRow) {
      verdict = 'matched_ledger';
      verdict_label = 'Đã khớp biến động thật trong sổ giao dịch';
    } else {
      verdict = 'pending_unverified';
      verdict_label = 'Đúng STK shop nhưng chưa thấy tiền về sổ — chờ biến động thật';
      warnings.push(
        'Lưu ý bảo mật: Ảnh chụp biên lai chỉ để đối chiếu tham khảo và KHÔNG tự động ghi nhận giao dịch hay gạch nợ.',
      );
    }
  }

  return {
    verdict,
    verdict_label,
    advisory_only: true,
    auto_credited: false,
    model_used: modelUsed,
    extracted,
    matched_account: matchedAcc
      ? {
          id: matchedAcc.id,
          bank_code: matchedAcc.bank_code,
          bank_name: matchedAcc.bank_name,
          account_number: matchedAcc.account_number,
          account_holder: matchedAcc.account_holder,
        }
      : null,
    matched_transaction: matchedRow
      ? {
          id: String(matchedRow.id),
          bank_code: matchedRow.bank_code,
          account_number: matchedRow.account_number,
          amount: matchedRow.amount,
          order_id: matchedRow.order_id,
          content: matchedRow.description || '',
          transaction_date: matchedRow.transaction_date,
        }
      : null,
    warnings,
  };
}

function normalizeMenuItemPrice(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw < 1000 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim().toLowerCase().replace(/đ|vnđ|vnd|\s+/gi, '');
  if (!text) return null;

  const kMatch = text.match(/^(\d+(?:[.,]\d+)?)k$/);
  if (kMatch) {
    const base = Number(kMatch[1].replace(',', '.'));
    return Number.isFinite(base) && base > 0 ? Math.round(base * 1000) : null;
  }

  const parsedVnd = parseVndAmount(text);
  if (!parsedVnd) return null;
  return parsedVnd < 1000 ? parsedVnd * 1000 : parsedVnd;
}

export async function scanMenuImageWithVision(params: {
  ai?: unknown;
  settings?: AppSettings;
  allowLocal?: boolean;
  imageDataUrl: unknown;
}): Promise<ScannedMenuResult> {
  const { dataUrl } = parseAndValidateImageDataUrl(params.imageDataUrl);
  const { parsed, modelUsed } = await runVisionJsonPrompt({
    ai: params.ai,
    settings: params.settings,
    allowLocal: params.allowLocal,
    normalizedDataUrl: dataUrl,
    systemPrompt: resolveAiPrompt('scan_menu', params.settings?.ai_scan_menu_prompt),
    userPrompt: resolveAiPrompt('scan_menu_user', params.settings?.ai_scan_menu_user_prompt),
  });

  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const items: ScannedMenuResult['items'] = [];
  const warnings: string[] = [];

  for (const raw of rawItems.slice(0, 150)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    const price = normalizeMenuItemPrice(entry.price);
    const category =
      typeof entry.category === 'string' && entry.category.trim() ? entry.category.trim() : 'Thực đơn';
    if (!name || !price || price <= 0 || price > 500_000_000) continue;
    items.push({ name, price, category });
  }

  if (items.length === 0) {
    warnings.push('Không nhận diện được món và đơn giá rõ ràng từ ảnh menu này.');
  }

  const lines_text = items.map((item) => `${item.name} - ${item.price}`).join('\n');
  return {
    model_used: modelUsed,
    items,
    lines_text,
    warnings,
  };
}

export interface TelegramReceiptExtraction {
  is_receipt: boolean;
  amount: number | null;
  transaction_type: 'debit' | 'credit';
  description: string | null;
  bank_code: string | null;
  bank_name: string | null;
  reference_code: string | null;
  transaction_date: string | null;
  merchant_or_counterparty: string | null;
  model_used: string;
  confidence: number;
}

export async function extractReceiptTransactionWithVision(params: {
  ai?: unknown;
  settings?: AppSettings;
  allowLocal?: boolean;
  imageDataUrl: unknown;
  hint?: string;
}): Promise<TelegramReceiptExtraction> {
  const { dataUrl } = parseAndValidateImageDataUrl(params.imageDataUrl);
  const cleanHint = (params.hint || '').trim().slice(0, 120);
  const { parsed, modelUsed } = await runVisionJsonPrompt({
    ai: params.ai,
    settings: params.settings,
    allowLocal: params.allowLocal,
    normalizedDataUrl: dataUrl,
    maxTokens: 512,
    temperature: 0,
    systemPrompt: resolveReceiptScanPrompt(params.settings?.ai_receipt_prompt),
    userPrompt: cleanHint
      ? `Hint: ${cleanHint}. Reply with ONLY one complete raw JSON object starting with { and ending with }.`
      : resolveAiPrompt('receipt_scan_user', params.settings?.ai_receipt_user_prompt),
  });

  const amount = parseVndAmount(parsed.amount);
  const isReceipt =
    typeof parsed.is_receipt === 'boolean'
      ? parsed.is_receipt
      : Boolean(amount && amount > 0);
  const txType: 'debit' | 'credit' =
    parsed.transaction_type === 'credit' ? 'credit' : 'debit';
  const rawBankName =
    typeof parsed.bank_name === 'string' && parsed.bank_name.trim()
      ? parsed.bank_name.trim().slice(0, 80)
      : null;
  const matchedBank = rawBankName ? findBank(rawBankName) : undefined;
  const merchant =
    typeof parsed.merchant_or_counterparty === 'string' && parsed.merchant_or_counterparty.trim()
      ? parsed.merchant_or_counterparty.trim().slice(0, 100)
      : null;
  const GENERIC_RECEIPT_DESCS = new Set([
    'store bill',
    'receipt',
    'bill',
    'payment receipt',
    'bank transfer receipt',
    'hoa don',
    'hoá đơn',
    'hóa đơn',
    'phieu tam tinh',
    'phiếu tạm tính',
    'bien lai',
    'biên lai',
    'giao dich',
    'giao dịch',
  ]);
  const cleanedParsedDesc =
    typeof parsed.description === 'string' && parsed.description.trim()
      ? parsed.description.trim().slice(0, 160)
      : null;
  const isGenericDesc =
    cleanedParsedDesc !== null && GENERIC_RECEIPT_DESCS.has(cleanedParsedDesc.toLowerCase());
  const rawDesc =
    cleanedParsedDesc && !isGenericDesc
      ? cleanedParsedDesc
      : merchant && !GENERIC_RECEIPT_DESCS.has(merchant.toLowerCase())
        ? merchant
        : null;
  const refCode =
    typeof parsed.reference_code === 'string' && parsed.reference_code.trim()
      ? parsed.reference_code.trim().slice(0, 64)
      : null;

  let txDate: string | null = null;
  if (typeof parsed.transaction_date === 'string' && parsed.transaction_date.trim()) {
    const parsedTime = Date.parse(parsed.transaction_date.trim());
    if (!Number.isNaN(parsedTime)) {
      txDate = new Date(parsedTime).toISOString();
    }
  }

  const rawConf = typeof parsed.confidence === 'number' ? parsed.confidence : Number(parsed.confidence);
  const confidence = Number.isFinite(rawConf)
    ? Math.max(0, Math.min(1, rawConf))
    : isReceipt && amount
      ? 0.85
      : 0.2;

  return {
    is_receipt: isReceipt,
    amount,
    transaction_type: txType,
    description: rawDesc,
    bank_code: matchedBank?.code || null,
    bank_name: matchedBank?.shortName || rawBankName,
    reference_code: refCode,
    transaction_date: txDate,
    merchant_or_counterparty: merchant,
    model_used: modelUsed,
    confidence,
  };
}

function normalizeSavingsYmd(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  if (parseYmdUtc(text)) return text;
  const dmy = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) {
    const candidate = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    if (parseYmdUtc(candidate)) return candidate;
  }
  const compact = text.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (compact) {
    const candidate = `${compact[3]}-${compact[2]}-${compact[1]}`;
    if (parseYmdUtc(candidate)) return candidate;
  }
  return null;
}

function parseSavingsRatePct(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 && raw <= 100 ? Math.round(raw * 1000) / 1000 : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/%/g, '').replace(/\/năm|\/nam/gi, '').replace(',', '.').trim();
  const match = cleaned.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const val = Number(match[0]);
  return Number.isFinite(val) && val >= 0 && val <= 100 ? Math.round(val * 1000) / 1000 : null;
}

function parseSavingsTermMonths(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return Math.max(0, Math.min(120, Math.trunc(raw)));
  }
  if (typeof raw !== 'string') return null;
  const lower = raw.toLowerCase();
  if (lower.includes('không kỳ hạn') || lower.includes('demand')) return 0;
  const m = lower.match(/\d+/);
  if (!m) return null;
  const months = Math.trunc(Number(m[0]));
  return Number.isFinite(months) ? Math.max(0, Math.min(120, months)) : null;
}

export async function extractSavingsBookWithVision(params: {
  ai?: unknown;
  settings?: AppSettings;
  allowLocal?: boolean;
  imageDataUrl: unknown;
  hint?: string;
}): Promise<SavingsBookVisionExtraction> {
  const { dataUrl } = parseAndValidateImageDataUrl(params.imageDataUrl);
  const cleanHint = (params.hint || '').trim().slice(0, 120);
  const { parsed, modelUsed } = await runVisionJsonPrompt({
    ai: params.ai,
    settings: params.settings,
    allowLocal: params.allowLocal,
    normalizedDataUrl: dataUrl,
    maxTokens: 320,
    temperature: 0,
    systemPrompt: resolveAiPrompt('savings_book', params.settings?.ai_savings_book_prompt),
    userPrompt: cleanHint
      ? `Hint: ${cleanHint}`
      : resolveAiPrompt('savings_book_user', params.settings?.ai_savings_book_user_prompt),
  });

  const principal = parseVndAmount(parsed.principal);
  const interestRatePct = parseSavingsRatePct(parsed.interest_rate_pct);
  const termMonths = parseSavingsTermMonths(parsed.term_months);
  const openDate = normalizeSavingsYmd(parsed.open_date);
  const rawMaturity = normalizeSavingsYmd(parsed.maturity_date);
  const maturityDate =
    rawMaturity || (openDate && termMonths !== null && termMonths > 0 ? computeMaturityDate(openDate, termMonths) : null);

  const rawBankName =
    typeof parsed.bank_name === 'string' && parsed.bank_name.trim()
      ? parsed.bank_name.trim().slice(0, 80)
      : null;
  const matchedBank = rawBankName ? findBank(rawBankName) : undefined;
  const bankCode = matchedBank?.code || null;
  const bankName = matchedBank?.shortName || rawBankName;

  const accountNumber =
    typeof parsed.account_number === 'string' && parsed.account_number.trim()
      ? parsed.account_number.trim().slice(0, 64)
      : null;

  const rawBookName =
    typeof parsed.book_name === 'string' && parsed.book_name.trim()
      ? parsed.book_name.trim().slice(0, 120)
      : null;
  const fallbackNameParts = [
    bankName || 'Sổ tiết kiệm',
    termMonths !== null ? (termMonths > 0 ? `${termMonths}T` : 'KKH') : null,
    accountNumber ? `- ${accountNumber}` : null,
  ].filter(Boolean);
  const bookName = rawBookName || (fallbackNameParts.length > 0 ? fallbackNameParts.join(' ') : null);

  const rawPayMode = typeof parsed.interest_payment_mode === 'string' ? parsed.interest_payment_mode.trim().toLowerCase() : '';
  const interestPaymentMode: SavingsInterestPaymentMode =
    rawPayMode === 'upfront'
      ? 'upfront'
      : rawPayMode === 'monthly'
        ? 'monthly'
        : 'end_of_term';

  const rawRoll = typeof parsed.rollover_mode === 'string' ? parsed.rollover_mode.trim().toLowerCase() : '';
  const rolloverMode: SavingsRolloverMode =
    rawRoll === 'principal_only'
      ? 'principal_only'
      : rawRoll === 'none'
        ? 'none'
        : 'principal_and_interest';

  const note =
    typeof parsed.note === 'string' && parsed.note.trim()
      ? parsed.note.trim().slice(0, 200)
      : null;

  const isSavingsBook =
    typeof parsed.is_savings_book === 'boolean'
      ? parsed.is_savings_book
      : Boolean(principal && principal > 0);

  const rawConf = typeof parsed.confidence === 'number' ? parsed.confidence : Number(parsed.confidence);
  const confidence = Number.isFinite(rawConf)
    ? Math.max(0, Math.min(1, rawConf))
    : isSavingsBook && principal
      ? 0.85
      : 0.2;

  return {
    is_savings_book: isSavingsBook,
    bank_code: bankCode,
    bank_name: bankName,
    book_name: bookName,
    account_number: accountNumber,
    principal,
    interest_rate_pct: interestRatePct,
    term_months: termMonths,
    open_date: openDate,
    maturity_date: maturityDate,
    interest_payment_mode: interestPaymentMode,
    rollover_mode: rolloverMode,
    note,
    model_used: modelUsed,
    confidence,
  };
}
