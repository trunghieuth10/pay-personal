export type TelegramMenuButtonId =
  | 'portfolio'
  | 'report'
  | 'transactions'
  | 'vietqr'
  | 'mailbox'
  | 'settings'
  | 'bank_accounts'
  | 'wallets'
  | 'savings'
  | 'credit_cards'
  | 'debts'
  | 'precious'
  | 'events'
  | 'report_month'
  | 'tags'
  | 'export_csv'
  | 'scan_receipt';

export interface TelegramMenuItemDef {
  id: TelegramMenuButtonId;
  label: string;
  shortLabel: string;
  description: string;
  legacyLabels?: string[];
}

export const TELEGRAM_MENU_ITEMS: readonly TelegramMenuItemDef[] = [
  {
    id: 'portfolio',
    label: '💼 Tài sản',
    shortLabel: 'Tài sản',
    description: 'Tổng quan tài sản ròng, ví, tiết kiệm, thẻ TD, vay nợ, vàng bạc',
    legacyLabels: ['💼 Tài sản ròng'],
  },
  {
    id: 'report',
    label: '📊 Báo cáo',
    shortLabel: 'Báo cáo',
    description: 'Báo cáo hôm nay / tháng / năm, biểu đồ và lọc theo thẻ',
    legacyLabels: ['📊 Báo cáo hôm nay'],
  },
  {
    id: 'transactions',
    label: '🧾 DS giao dịch',
    shortLabel: 'DS giao dịch',
    description: 'Xem, tìm và chỉnh sửa danh sách giao dịch gần nhất',
    legacyLabels: ['🧾 Danh sách giao dịch', '🧾 GD gần nhất'],
  },
  {
    id: 'vietqr',
    label: '📱 Tạo VietQR',
    shortLabel: 'Tạo VietQR',
    description: 'Tạo mã VietQR thu tiền nhanh kèm theo dõi tự động',
  },
  {
    id: 'mailbox',
    label: '📥 Hộp thư & Spam',
    shortLabel: 'Hộp thư & Spam',
    description: 'Kiểm tra email/thông báo đầu vào và mục bị lọc spam',
  },
  {
    id: 'settings',
    label: '⚙️ Cài đặt',
    shortLabel: 'Cài đặt',
    description: 'Cấu hình bot, thành viên và tùy chỉnh menu nhanh',
  },
  {
    id: 'bank_accounts',
    label: '🏦 Tài khoản NH',
    shortLabel: 'Tài khoản NH',
    description: 'Quản lý tài khoản ngân hàng, chọn TK mặc định VietQR và nhắc hạn thẻ TD',
  },
  {
    id: 'wallets',
    label: '👛 Ví tiền',
    shortLabel: 'Ví tiền',
    description: 'Danh sách ví tiền mặt, ví điện tử và quỹ riêng',
  },
  {
    id: 'savings',
    label: '🐷 Sổ tiết kiệm',
    shortLabel: 'Sổ tiết kiệm',
    description: 'Theo dõi sổ tiết kiệm, gốc, lãi dự kiến và đáo hạn',
  },
  {
    id: 'credit_cards',
    label: '💳 Thẻ tín dụng',
    shortLabel: 'Thẻ tín dụng',
    description: 'Dư nợ thẻ tín dụng, sao kê và kỳ hạn thanh toán',
  },
  {
    id: 'debts',
    label: '📒 Vay / Nợ',
    shortLabel: 'Vay / Nợ',
    description: 'Quản lý các khoản cho vay và đi vay đang mở',
  },
  {
    id: 'precious',
    label: '🪙 Vàng & Bạc',
    shortLabel: 'Vàng & Bạc',
    description: 'Danh mục vàng, bạc, ngoại tệ và bảng giá tự động',
  },
  {
    id: 'events',
    label: '📅 Lịch & Hiếu Hỉ',
    shortLabel: 'Lịch & Hiếu Hỉ',
    description: 'Lịch Âm Dương, sự kiện giỗ Tết sắp tới và tổng quan sổ Hiếu Hỉ',
  },
  {
    id: 'report_month',
    label: '📅 Báo cáo tháng',
    shortLabel: 'Báo cáo tháng',
    description: 'Mở thẳng tổng hợp thu chi tháng hiện tại',
  },
  {
    id: 'tags',
    label: '🏷️ Lọc theo thẻ',
    shortLabel: 'Lọc theo thẻ',
    description: 'Mở trực tiếp danh sách thẻ phân loại (cũng có trong Báo cáo)',
  },
  {
    id: 'export_csv',
    label: '📤 Xuất CSV',
    shortLabel: 'Xuất CSV',
    description: 'Xuất file CSV giao dịch gửi ngay vào đoạn chat',
    legacyLabels: ['📤 Xuất Excel'],
  },
  {
    id: 'scan_receipt',
    label: '📷 Quét hoá đơn',
    shortLabel: 'Quét hoá đơn',
    description: 'Quét ảnh hoá đơn / biên lai bằng AI để nhập nhanh giao dịch',
  },
] as const;

export const TELEGRAM_MENU_ITEM_MAP: Record<TelegramMenuButtonId, TelegramMenuItemDef> =
  Object.fromEntries(TELEGRAM_MENU_ITEMS.map((item) => [item.id, item])) as Record<
    TelegramMenuButtonId,
    TelegramMenuItemDef
  >;

export const DEFAULT_TELEGRAM_MENU_BUTTONS: TelegramMenuButtonId[] = [
  'portfolio',
  'report',
  'transactions',
  'vietqr',
  'mailbox',
  'settings',
];

export const TELEGRAM_MENU_PRESETS: Record<
  'compact' | 'cashier' | 'full',
  { label: string; buttons: TelegramMenuButtonId[]; columns: 2 | 3 }
> = {
  compact: {
    label: 'Gọn (6 nút)',
    buttons: [...DEFAULT_TELEGRAM_MENU_BUTTONS],
    columns: 3,
  },
  cashier: {
    label: 'Thu ngân (6 nút)',
    buttons: ['vietqr', 'transactions', 'report', 'mailbox', 'export_csv', 'settings'],
    columns: 3,
  },
  full: {
    label: 'Đầy đủ (17 nút)',
    buttons: TELEGRAM_MENU_ITEMS.map((item) => item.id),
    columns: 3,
  },
};

const VALID_IDS = new Set<string>(TELEGRAM_MENU_ITEMS.map((item) => item.id));

/**
 * Normalizes a saved `telegram_menu_buttons` array while preserving user drag-and-drop order.
 * Passing `null`/`undefined` returns the default compact 6-button layout; passing `[]` hides the keyboard.
 */
export function normalizeTelegramMenuButtons(raw: unknown): TelegramMenuButtonId[] {
  if (raw === null || raw === undefined) {
    return [...DEFAULT_TELEGRAM_MENU_BUTTONS];
  }
  let arr: unknown[] | null = null;
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = null;
    }
  }
  if (!arr) return [...DEFAULT_TELEGRAM_MENU_BUTTONS];
  const seen = new Set<TelegramMenuButtonId>();
  const out: TelegramMenuButtonId[] = [];
  for (const item of arr) {
    const id = String(item || '').trim() as TelegramMenuButtonId;
    if (VALID_IDS.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function normalizeTelegramMenuColumns(raw: unknown): 2 | 3 {
  return Number(raw) === 2 ? 2 : 3;
}

export function buildTelegramQuickReplyMarkup(
  buttonIds: readonly TelegramMenuButtonId[] | null | undefined,
  columns: 2 | 3 = 3,
):
  | { keyboard: Array<Array<{ text: string }>>; resize_keyboard: true; is_persistent: true }
  | { remove_keyboard: true } {
  const ids = buttonIds === undefined || buttonIds === null ? DEFAULT_TELEGRAM_MENU_BUTTONS : buttonIds;
  if (ids.length === 0) {
    return { remove_keyboard: true };
  }
  const colCount = columns === 2 ? 2 : 3;
  const rows: Array<Array<{ text: string }>> = [];
  for (let i = 0; i < ids.length; i += colCount) {
    const row = ids
      .slice(i, i + colCount)
      .map((id) => TELEGRAM_MENU_ITEM_MAP[id])
      .filter(Boolean)
      .map((item) => ({ text: item.label }));
    if (row.length > 0) rows.push(row);
  }
  if (rows.length === 0) {
    return { remove_keyboard: true };
  }
  return {
    keyboard: rows,
    resize_keyboard: true,
    is_persistent: true,
  };
}

export const ALL_TELEGRAM_MENU_LABELS = new Set<string>([
  ...TELEGRAM_MENU_ITEMS.flatMap((item) => [item.label, ...(item.legacyLabels || [])]),
  '➕ Ghi thu / chi',
  '🔍 Tìm giao dịch',
  '❓ Hướng dẫn',
]);
