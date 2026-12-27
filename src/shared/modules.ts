export type ToggleableModuleId =
  | 'dashboard'
  | 'transactions'
  | 'finance'
  | 'precious'
  | 'events'
  | 'orders'
  | 'vietqr'
  | 'qrdisplay'
  | 'billing'
  | 'voice'
  | 'inbound'
  | 'parser'
  | 'mailbox'
  | 'webhooks'
  | 'mcp';

export interface ToggleableModuleMeta {
  id: ToggleableModuleId;
  label: string;
  description: string;
}

export const TOGGLEABLE_MODULES: ToggleableModuleMeta[] = [
  {
    id: 'dashboard',
    label: 'Tổng quan',
    description: 'Biểu đồ thu chi, số dư tổng hợp và các chỉ số hoạt động nhanh.',
  },
  {
    id: 'orders',
    label: 'Link thu tiền',
    description: 'Tạo liên kết thanh toán công khai và tự kiểm tra đủ, thiếu, dư tiền.',
  },
  {
    id: 'vietqr',
    label: 'Tạo mã QR nhận tiền',
    description: 'Tạo ảnh VietQR kèm số tiền và mã đơn hàng.',
  },
  {
    id: 'qrdisplay',
    label: 'Màn hình QR tại quầy',
    description: 'Hiển thị màn hình QR cỡ lớn cho khách quét tại quầy thu ngân.',
  },
  {
    id: 'billing',
    label: 'In hoá đơn',
    description: 'Ẩn trang in hoá đơn và nút in bill từ chi tiết giao dịch (vẫn giữ mẫu hoá đơn).',
  },
  {
    id: 'voice',
    label: 'Loa đọc tiền về',
    description: 'Chuông báo và giọng đọc số tiền tiếng Việt tự động trên trang quản trị.',
  },
  {
    id: 'transactions',
    label: 'Lịch sử giao dịch',
    description: 'Sổ giao dịch thu chi, lọc nâng cao, nhập/xuất sao kê và gắn nhãn.',
  },
  {
    id: 'finance',
    label: 'Tài chính & Ví',
    description: 'Quản lý tài khoản ngân hàng, ví, thẻ tín dụng, sổ tiết kiệm và vay nợ.',
  },
  {
    id: 'precious',
    label: 'Sổ Vàng, Bạc & Ngoại tệ',
    description: 'Theo dõi tích lũy vàng, bạc, ngoại tệ và tỷ giá thời gian thực.',
  },
  {
    id: 'events',
    label: 'Hiếu Hỉ & Lịch Âm',
    description: 'Sổ tiền mừng hiếu hỉ, quản lý sự kiện, lịch âm dương ngày/tháng/năm và nhắc giỗ Tết.',
  },
  {
    id: 'inbound',
    label: 'Kết nối nhận tin',
    description: 'Cấu hình nhận biến động số dư qua iPhone Shortcuts, MacroDroid và Email.',
  },
  {
    id: 'parser',
    label: 'Universal Parser',
    description: 'Tự định nghĩa quy tắc tách thông báo ngân hàng và kiểm thử mẫu.',
  },
  {
    id: 'mailbox',
    label: 'Hộp thư đến',
    description: 'Xem và giải cứu email ngân hàng gửi qua Cloudflare Email Routing.',
  },
  {
    id: 'webhooks',
    label: 'Báo đơn tự động',
    description: 'Đẩy giao dịch sang website bán hàng, bot hoặc nhóm chat bên thứ ba.',
  },
  {
    id: 'mcp',
    label: 'Trợ lý AI & MCP',
    description: 'Kết nối ChatGPT, Claude, Open API v1 và công cụ MCP.',
  },
];

export const NEWLY_TOGGLEABLE_MODULE_IDS: readonly ToggleableModuleId[] = [
  'dashboard',
  'transactions',
  'finance',
  'inbound',
  'parser',
  'mailbox',
];

export const ALL_MODULE_IDS: ToggleableModuleId[] = TOGGLEABLE_MODULES.map((m) => m.id);
const MODULE_ID_SET = new Set<string>(ALL_MODULE_IDS);

export function normalizeEnabledModules(raw: unknown): ToggleableModuleId[] {
  if (raw === undefined || raw === null || raw === '') {
    return [...ALL_MODULE_IDS];
  }
  let arr: unknown[] | null = null;
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [...ALL_MODULE_IDS];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = trimmed.split(/[\s,;]+/);
    }
  }
  if (!arr) return [...ALL_MODULE_IDS];
  const out: ToggleableModuleId[] = [];
  const seen = new Set<string>();
  for (const item of arr) {
    const id = String(item || '').trim();
    if (MODULE_ID_SET.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id as ToggleableModuleId);
    }
  }
  return out;
}

export function isModuleEnabled(
  enabledModules: readonly ToggleableModuleId[] | null | undefined,
  tabOrModuleId: string,
): boolean {
  // Only 'settings' is permanently locked on; all other sidebar items are toggleable
  if (tabOrModuleId === 'settings') return true;
  if (!MODULE_ID_SET.has(tabOrModuleId)) return true;
  if (!Array.isArray(enabledModules)) return true;
  return enabledModules.includes(tabOrModuleId as ToggleableModuleId);
}
