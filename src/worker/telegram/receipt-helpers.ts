import type { SavingsBookVisionExtraction } from '../../shared/types';
import { formatVND } from '../../shared/vietqr';
import { escapeHtml } from '../dispatcher';
import type { TelegramReceiptExtraction } from '../vision';

export interface TelegramPhotoSize {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  file_size?: number;
}

export interface TelegramDocumentInfo {
  file_id: string;
  file_unique_id: string;
  mime_type?: string;
  file_name?: string;
  file_size?: number;
}

export interface TelegramMessageMediaSource {
  photo?: TelegramPhotoSize[];
  document?: TelegramDocumentInfo;
  caption?: string;
}

export interface TelegramReceiptDraft {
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

export const TELEGRAM_RECEIPT_MAX_BYTES = 2 * 1024 * 1024;
export const TELEGRAM_RECEIPT_DRAFT_TTL_MS = 30 * 60 * 1000;
export const TELEGRAM_RECEIPT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const TELEGRAM_SCAN_COMMANDS = new Set(['/scan', '/quet', '/hoadon', '/bill', '/chi', '/thu']);

export function isTelegramScanCommand(cmd: string): boolean {
  return TELEGRAM_SCAN_COMMANDS.has(cmd.toLowerCase());
}

export function getForcedTypeFromScanCommand(cmd: string): 'debit' | 'credit' | null {
  const lower = cmd.toLowerCase();
  if (lower === '/chi') return 'debit';
  if (lower === '/thu') return 'credit';
  return null;
}

export function pickBestTelegramReceiptImage(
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

export function buildReceiptPreviewMessage(draft: TelegramReceiptDraft): {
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
