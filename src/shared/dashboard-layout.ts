export type DashboardWidgetId =
  | 'portfolio'
  | 'metrics'
  | 'pie_breakdown'
  | 'cashflow_7d'
  | 'accounts'
  | 'wallets'
  | 'credit_cards'
  | 'savings'
  | 'precious'
  | 'events'
  | 'recent_tx';

export interface DashboardWidgetDefinition {
  id: DashboardWidgetId;
  label: string;
  description: string;
}

export interface DashboardLayoutConfig {
  order: DashboardWidgetId[];
  hidden: DashboardWidgetId[];
}

export const DASHBOARD_WIDGET_DEFINITIONS: readonly DashboardWidgetDefinition[] = [
  {
    id: 'portfolio',
    label: 'Tổng quan tài sản & Hạng mục tài chính',
    description: 'Tổng hợp nhanh số dư Tài khoản, Ví tiền, Sổ tiết kiệm, Thẻ tín dụng, Vay/Nợ và Vàng/Bạc.',
  },
  {
    id: 'metrics',
    label: 'Tổng hợp thu chi hôm nay',
    description: 'Các thẻ chỉ số tiền vào, tiền ra, dòng tiền ròng và số giao dịch trong ngày.',
  },
  {
    id: 'pie_breakdown',
    label: 'Biểu đồ cơ cấu thu chi (Pie / Donut)',
    description: 'Phân bổ thu/chi theo thẻ phân loại, ngân hàng hoặc tỉ lệ thu vs chi.',
  },
  {
    id: 'cashflow_7d',
    label: 'Biểu đồ thu chi 7 ngày qua',
    description: 'Biểu đồ cột so sánh thu – chi từng ngày trong tuần gần nhất.',
  },
  {
    id: 'accounts',
    label: 'Số dư theo tài khoản ngân hàng',
    description: 'Thẻ tóm tắt số dư và biến động từng tài khoản ngân hàng đang theo dõi.',
  },
  {
    id: 'wallets',
    label: 'Chi tiết Ví tiền & Ví điện tử',
    description: 'Thẻ số dư theo thời gian thực của từng ví tiền mặt, MoMo, ZaloPay và quỹ riêng.',
  },
  {
    id: 'credit_cards',
    label: 'Chi tiết Thẻ tín dụng',
    description: 'Thẻ theo dõi dư nợ, hạn mức sử dụng, sao kê đã chốt và ngày hạn thanh toán.',
  },
  {
    id: 'savings',
    label: 'Chi tiết Sổ tiết kiệm',
    description: 'Thẻ theo dõi tiền gốc, lãi suất, lãi dự kiến và ngày đáo hạn từng sổ tiết kiệm.',
  },
  {
    id: 'precious',
    label: 'Sổ Vàng, Bạc & Ngoại tệ',
    description: 'Tóm tắt tài sản tích luỹ, lời/lỗ và các mã giá đã ghim theo dõi nhanh.',
  },
  {
    id: 'events',
    label: 'Hiếu Hỉ & Sự kiện sắp tới',
    description: 'Theo dõi các ngày Giỗ, Tết, sinh nhật sắp tới và số hộ chờ đáp lễ.',
  },
  {
    id: 'recent_tx',
    label: 'Giao dịch gần đây',
    description: 'Danh sách các giao dịch tiền vào / tiền ra mới nhất trong sổ.',
  },
] as const;

const VALID_WIDGET_IDS = new Set<DashboardWidgetId>(DASHBOARD_WIDGET_DEFINITIONS.map((d) => d.id));

export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayoutConfig = {
  order: DASHBOARD_WIDGET_DEFINITIONS.map((d) => d.id),
  hidden: [],
};

export function normalizeDashboardLayout(raw?: unknown): DashboardLayoutConfig {
  const defaultOrder = DASHBOARD_WIDGET_DEFINITIONS.map((d) => d.id);
  if (!raw || typeof raw !== 'object') {
    return { order: [...defaultOrder], hidden: [] };
  }
  const obj = raw as { order?: unknown; hidden?: unknown };
  const rawOrder = Array.isArray(obj.order) ? obj.order : [];
  const rawHidden = Array.isArray(obj.hidden) ? obj.hidden : [];

  const seenOrder = new Set<DashboardWidgetId>();
  const order: DashboardWidgetId[] = [];
  for (const item of rawOrder) {
    const id = String(item || '').trim() as DashboardWidgetId;
    if (VALID_WIDGET_IDS.has(id) && !seenOrder.has(id)) {
      seenOrder.add(id);
      order.push(id);
    }
  }
  for (const id of defaultOrder) {
    if (!seenOrder.has(id)) {
      order.push(id);
    }
  }

  const seenHidden = new Set<DashboardWidgetId>();
  const hidden: DashboardWidgetId[] = [];
  for (const item of rawHidden) {
    const id = String(item || '').trim() as DashboardWidgetId;
    if (VALID_WIDGET_IDS.has(id) && !seenHidden.has(id)) {
      seenHidden.add(id);
      hidden.push(id);
    }
  }

  return { order, hidden };
}

export function moveDashboardWidget(
  order: readonly DashboardWidgetId[],
  fromIndex: number,
  toIndex: number,
): DashboardWidgetId[] {
  const next = [...order];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= next.length ||
    toIndex >= next.length ||
    fromIndex === toIndex
  ) {
    return next;
  }
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function toggleDashboardWidgetHidden(
  hidden: readonly DashboardWidgetId[],
  id: DashboardWidgetId,
): DashboardWidgetId[] {
  const set = new Set<DashboardWidgetId>(hidden);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  return Array.from(set);
}
