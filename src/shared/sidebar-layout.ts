import type { ToggleableModuleId } from './modules';

export type SidebarItemId =
  | 'dashboard'
  | 'orders'
  | 'vietqr'
  | 'qrdisplay'
  | 'billing'
  | 'voice'
  | 'transactions'
  | 'finance'
  | 'precious'
  | 'events'
  | 'inbound'
  | 'parser'
  | 'mailbox'
  | 'webhooks'
  | 'mcp'
  | 'settings';

export interface SidebarItemMeta {
  id: SidebarItemId;
  label: string;
  defaultGroupId: string;
  toggleableModuleId?: ToggleableModuleId;
}

export interface SidebarGroupConfig {
  id: string;
  label: string;
  items: SidebarItemId[];
}

export const SIDEBAR_ITEMS: readonly SidebarItemMeta[] = [
  { id: 'dashboard', label: 'Tổng quan', defaultGroupId: 'sales', toggleableModuleId: 'dashboard' },
  { id: 'orders', label: 'Link thu tiền', defaultGroupId: 'sales', toggleableModuleId: 'orders' },
  { id: 'vietqr', label: 'Tạo mã QR', defaultGroupId: 'sales', toggleableModuleId: 'vietqr' },
  { id: 'qrdisplay', label: 'QR tại quầy', defaultGroupId: 'sales', toggleableModuleId: 'qrdisplay' },
  { id: 'billing', label: 'In hoá đơn', defaultGroupId: 'sales', toggleableModuleId: 'billing' },
  { id: 'voice', label: 'Loa đọc tiền về', defaultGroupId: 'sales', toggleableModuleId: 'voice' },
  { id: 'transactions', label: 'Lịch sử giao dịch', defaultGroupId: 'ledger', toggleableModuleId: 'transactions' },
  { id: 'finance', label: 'Tài chính & Ví', defaultGroupId: 'ledger', toggleableModuleId: 'finance' },
  { id: 'precious', label: 'Sổ Vàng & Bạc', defaultGroupId: 'ledger', toggleableModuleId: 'precious' },
  { id: 'events', label: 'Hiếu Hỉ & Lịch Âm', defaultGroupId: 'ledger', toggleableModuleId: 'events' },
  { id: 'inbound', label: 'Kết nối nhận tin', defaultGroupId: 'ledger', toggleableModuleId: 'inbound' },
  { id: 'parser', label: 'Universal Parser', defaultGroupId: 'ledger', toggleableModuleId: 'parser' },
  { id: 'mailbox', label: 'Hộp thư đến', defaultGroupId: 'ledger', toggleableModuleId: 'mailbox' },
  { id: 'webhooks', label: 'Webhook & API Mở', defaultGroupId: 'ledger', toggleableModuleId: 'webhooks' },
  { id: 'mcp', label: 'Trợ lý AI (MCP)', defaultGroupId: 'system', toggleableModuleId: 'mcp' },
  { id: 'settings', label: 'Cài đặt cửa hàng', defaultGroupId: 'system' },
];

export const SIDEBAR_ITEM_MAP: Readonly<Record<SidebarItemId, SidebarItemMeta>> = SIDEBAR_ITEMS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SidebarItemId, SidebarItemMeta>,
);

const VALID_ITEM_IDS = new Set<string>(SIDEBAR_ITEMS.map((i) => i.id));

export const DEFAULT_SIDEBAR_LAYOUT: readonly SidebarGroupConfig[] = [
  {
    id: 'sales',
    label: 'Bán hàng & Thu tiền',
    items: ['dashboard', 'orders', 'vietqr', 'qrdisplay', 'billing', 'voice'],
  },
  {
    id: 'ledger',
    label: 'Sổ giao dịch & Tự động',
    items: ['transactions', 'finance', 'precious', 'events', 'inbound', 'parser', 'mailbox', 'webhooks'],
  },
  {
    id: 'system',
    label: 'Hệ thống',
    items: ['mcp', 'settings'],
  },
];

export function cloneDefaultSidebarLayout(): SidebarGroupConfig[] {
  return DEFAULT_SIDEBAR_LAYOUT.map((g) => ({
    id: g.id,
    label: g.label,
    items: [...g.items],
  }));
}

export function normalizeSidebarLayout(raw: unknown): SidebarGroupConfig[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return cloneDefaultSidebarLayout();
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return cloneDefaultSidebarLayout();
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return cloneDefaultSidebarLayout();
  }

  const seenItems = new Set<SidebarItemId>();
  const seenGroupIds = new Set<string>();
  const groups: SidebarGroupConfig[] = [];

  for (let i = 0; i < parsed.length && groups.length < 12; i += 1) {
    const entry = parsed[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawId = String(rec.id || `group_${i + 1}`)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 32);
    const id = rawId && !seenGroupIds.has(rawId) ? rawId : `group_${groups.length + 1}`;
    seenGroupIds.add(id);

    const label = String(rec.label || '').trim().slice(0, 48) || `Nhóm ${groups.length + 1}`;
    const rawItems = Array.isArray(rec.items) ? rec.items : [];
    const items: SidebarItemId[] = [];
    for (const item of rawItems) {
      const itemId = String(item || '').trim() as SidebarItemId;
      if (VALID_ITEM_IDS.has(itemId) && !seenItems.has(itemId)) {
        seenItems.add(itemId);
        items.push(itemId);
      }
    }
    groups.push({ id, label, items });
  }

  if (groups.length === 0) {
    return cloneDefaultSidebarLayout();
  }

  for (const meta of SIDEBAR_ITEMS) {
    if (seenItems.has(meta.id)) continue;
    const target = groups.find((g) => g.id === meta.defaultGroupId) || groups[groups.length - 1];
    target.items.push(meta.id);
    seenItems.add(meta.id);
  }

  return groups;
}

export function reorderArray<T>(list: readonly T[], fromIdx: number, toIdx: number): T[] {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= list.length || toIdx >= list.length) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}
