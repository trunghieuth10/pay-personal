import { isModuleEnabled, TOGGLEABLE_MODULES, type ToggleableModuleId } from './modules';

export type UserRole = 'owner' | 'admin' | 'manager' | 'cashier' | 'viewer';

export const USER_ROLES: readonly UserRole[] = ['owner', 'admin', 'manager', 'cashier', 'viewer'] as const;

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Chủ sở hữu',
  admin: 'Quản trị viên',
  manager: 'Quản lý',
  cashier: 'Thu ngân',
  viewer: 'Chỉ xem',
};

export type PermissionKey =
  | 'dashboard.view'
  | 'transactions.view'
  | 'transactions.create'
  | 'transactions.edit'
  | 'transactions.delete'
  | 'transactions.export'
  | 'balance.view'
  | 'finance.view'
  | 'finance.manage'
  | 'orders.view'
  | 'orders.manage'
  | 'inbound.view'
  | 'inbound.manage'
  | 'settings.view'
  | 'settings.manage'
  | 'users.manage';

export interface PermissionMeta {
  key: PermissionKey;
  label: string;
  group: string;
}

export const ALL_PERMISSIONS: readonly PermissionMeta[] = [
  { key: 'dashboard.view', label: 'Xem Tổng quan', group: 'Chung' },
  { key: 'balance.view', label: 'Xem số dư tài khoản / giao dịch', group: 'Chung' },
  { key: 'transactions.view', label: 'Xem sổ giao dịch', group: 'Giao dịch' },
  { key: 'transactions.create', label: 'Thêm / nhập giao dịch', group: 'Giao dịch' },
  { key: 'transactions.edit', label: 'Sửa / gắn thẻ / danh mục GD', group: 'Giao dịch' },
  { key: 'transactions.delete', label: 'Xoá giao dịch', group: 'Giao dịch' },
  { key: 'transactions.export', label: 'Xuất CSV giao dịch', group: 'Giao dịch' },
  { key: 'finance.view', label: 'Xem NH, Ví, Thẻ TD, Tiết kiệm, Nợ, Vàng bạc', group: 'Tài chính' },
  { key: 'finance.manage', label: 'Thêm / sửa / xoá tài chính & ví', group: 'Tài chính' },
  { key: 'orders.view', label: 'Xem đơn hàng / QR / Hoá đơn', group: 'Bán hàng' },
  { key: 'orders.manage', label: 'Tạo / huỷ link thu tiền & quét menu', group: 'Bán hàng' },
  { key: 'inbound.view', label: 'Xem hộp thư, parser & webhook', group: 'Kỹ thuật' },
  { key: 'inbound.manage', label: 'Quản lý luật parser & webhook', group: 'Kỹ thuật' },
  { key: 'settings.view', label: 'Xem cài đặt hệ thống', group: 'Hệ thống' },
  { key: 'settings.manage', label: 'Sửa cài đặt, backup, AI, MCP & Open API', group: 'Hệ thống' },
  { key: 'users.manage', label: 'Quản lý tài khoản & phân quyền', group: 'Hệ thống' },
] as const;

const ALL_PERMISSION_KEYS = new Set<string>(ALL_PERMISSIONS.map((p) => p.key));
const ALL_MODULE_IDS: ToggleableModuleId[] = TOGGLEABLE_MODULES.map((m) => m.id);
const ALL_MODULE_ID_SET = new Set<string>(ALL_MODULE_IDS);

export interface RolePreset {
  role: UserRole;
  label: string;
  description: string;
  permissions: PermissionKey[];
  allowed_modules: ToggleableModuleId[];
}

export const ROLE_PRESETS: Record<UserRole, RolePreset> = {
  owner: {
    role: 'owner',
    label: USER_ROLE_LABELS.owner,
    description: 'Toàn quyền hệ thống, không thể bị khoá hoặc xoá.',
    permissions: ALL_PERMISSIONS.map((p) => p.key),
    allowed_modules: [...ALL_MODULE_IDS],
  },
  admin: {
    role: 'admin',
    label: USER_ROLE_LABELS.admin,
    description: 'Toàn quyền vận hành, cài đặt và quản lý nhân viên.',
    permissions: ALL_PERMISSIONS.map((p) => p.key),
    allowed_modules: [...ALL_MODULE_IDS],
  },
  manager: {
    role: 'manager',
    label: USER_ROLE_LABELS.manager,
    description: 'Quản lý giao dịch, tài chính, đơn hàng và xem báo cáo.',
    permissions: [
      'dashboard.view',
      'balance.view',
      'transactions.view',
      'transactions.create',
      'transactions.edit',
      'transactions.export',
      'finance.view',
      'finance.manage',
      'orders.view',
      'orders.manage',
      'inbound.view',
    ],
    allowed_modules: [
      'dashboard',
      'transactions',
      'finance',
      'precious',
      'events',
      'orders',
      'vietqr',
      'qrdisplay',
      'billing',
      'voice',
      'inbound',
    ],
  },
  cashier: {
    role: 'cashier',
    label: USER_ROLE_LABELS.cashier,
    description: 'Thu ngân: tạo QR/đơn hàng, in hoá đơn, xem giao dịch tiền vào (ẩn số dư).',
    permissions: ['dashboard.view', 'transactions.view', 'orders.view', 'orders.manage'],
    allowed_modules: ['dashboard', 'transactions', 'orders', 'vietqr', 'qrdisplay', 'billing', 'voice'],
  },
  viewer: {
    role: 'viewer',
    label: USER_ROLE_LABELS.viewer,
    description: 'Chỉ xem tổng quan, sổ giao dịch và tài chính được phân quyền.',
    permissions: ['dashboard.view', 'balance.view', 'transactions.view', 'finance.view', 'orders.view'],
    allowed_modules: ['dashboard', 'transactions', 'finance', 'precious', 'events', 'orders'],
  },
};

export interface AuthUserProfile {
  id: number | null; // null = legacy bootstrap owner account
  username: string;
  email: string | null;
  display_name: string;
  role: UserRole;
  is_owner: boolean;
  permissions: PermissionKey[];
  allowed_modules: ToggleableModuleId[] | null; // null = all globally enabled modules
  allowed_banks: string[]; // empty = all bank accounts
}

export interface UserRecord extends AuthUserProfile {
  id: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export function normalizeUserRole(raw: unknown): UserRole {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (USER_ROLES as readonly string[]).includes(s) ? (s as UserRole) : 'viewer';
}

export function sanitizePermissions(raw: unknown, fallbackRole?: UserRole): PermissionKey[] {
  if (Array.isArray(raw)) {
    const clean = raw
      .map((x) => (typeof x === 'string' ? x.trim() : ''))
      .filter((x): x is PermissionKey => ALL_PERMISSION_KEYS.has(x));
    return Array.from(new Set(clean));
  }
  return fallbackRole ? [...ROLE_PRESETS[fallbackRole].permissions] : [];
}

export function sanitizeAllowedModules(raw: unknown): ToggleableModuleId[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) return null;
  const clean = raw
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .filter((x): x is ToggleableModuleId => ALL_MODULE_ID_SET.has(x));
  return Array.from(new Set(clean));
}

export function sanitizeAllowedBanks(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const clean = raw
    .map((x) => (typeof x === 'string' ? x.trim().toUpperCase() : ''))
    .filter(Boolean);
  return Array.from(new Set(clean));
}

export function buildOwnerProfile(email: string | null = null): AuthUserProfile {
  return {
    id: null,
    username: 'owner',
    email,
    display_name: email || 'Chủ sở hữu (Admin)',
    role: 'owner',
    is_owner: true,
    permissions: ALL_PERMISSIONS.map((p) => p.key),
    allowed_modules: null,
    allowed_banks: [],
  };
}

export function hasPermission(
  user: AuthUserProfile | null | undefined,
  permission: PermissionKey,
): boolean {
  if (!user) return true; // legacy callers without RBAC context default to owner
  if (user.is_owner || user.role === 'owner') return true;
  return user.permissions.includes(permission);
}

export function canAccessModule(
  user: AuthUserProfile | null | undefined,
  enabledModules: readonly ToggleableModuleId[] | null | undefined,
  moduleId: string,
): boolean {
  if (moduleId === 'settings') {
    if (!user || user.is_owner || user.role === 'owner') return true;
    return hasPermission(user, 'settings.view') || hasPermission(user, 'settings.manage') || hasPermission(user, 'users.manage');
  }
  if (!isModuleEnabled(enabledModules, moduleId)) return false;
  if (!user || user.is_owner || user.role === 'owner') return true;
  if (user.allowed_modules !== null && !user.allowed_modules.includes(moduleId as ToggleableModuleId)) {
    return false;
  }
  // Also tie module visibility to basic view permission so sidebar matches server API enforcement
  if (moduleId === 'dashboard') return hasPermission(user, 'dashboard.view');
  if (moduleId === 'transactions') return hasPermission(user, 'transactions.view');
  if (moduleId === 'finance' || moduleId === 'precious' || moduleId === 'events' || moduleId === 'debts' || moduleId === 'credit-cards' || moduleId === 'accounts' || moduleId === 'wallets' || moduleId === 'savings') {
    return hasPermission(user, 'finance.view') || hasPermission(user, 'finance.manage');
  }
  if (moduleId === 'orders' || moduleId === 'vietqr' || moduleId === 'qrdisplay' || moduleId === 'billing' || moduleId === 'voice') {
    return hasPermission(user, 'orders.view') || hasPermission(user, 'orders.manage');
  }
  if (moduleId === 'inbound' || moduleId === 'parser' || moduleId === 'mailbox' || moduleId === 'webhooks') {
    return hasPermission(user, 'inbound.view') || hasPermission(user, 'inbound.manage');
  }
  if (moduleId === 'mcp') {
    return hasPermission(user, 'settings.manage');
  }
  return true;
}

export function canViewBankAccount(
  user: AuthUserProfile | null | undefined,
  bankCode?: string | null,
  accountNumber?: string | null,
): boolean {
  if (!user || user.is_owner || user.role === 'owner') return true;
  if (!user.allowed_banks || user.allowed_banks.length === 0) return true;
  const code = (bankCode || '').trim().toUpperCase();
  const acc = (accountNumber || '').trim().toUpperCase();
  return user.allowed_banks.includes(code) || (Boolean(acc) && user.allowed_banks.includes(acc));
}

/**
 * Maps an authenticated /api/* route + HTTP method to its required PermissionKey.
 * Returns null for self-service endpoints (own password/sessions/version) that any logged-in user may call.
 */
export function resolveRoutePermission(method: string, path: string): PermissionKey | null {
  const m = method.toUpperCase();
  const isRead = m === 'GET' || m === 'HEAD';

  // Self-service profile/auth routes (handlers internally scope to current user vs owner)
  if (
    path === '/api/auth/password' ||
    path === '/api/auth/sessions' ||
    path.startsWith('/api/auth/sessions/') ||
    path === '/api/system/version'
  ) {
    return null;
  }
  // Global passkeys/MFA belong to owner/admin accounts until per-user MFA is added
  if (path.startsWith('/api/auth/passkeys') || path.startsWith('/api/auth/mfa/')) {
    return 'settings.manage';
  }
  if (
    path === '/api/users' ||
    path.startsWith('/api/users/') ||
    path === '/api/telegram-users' ||
    path.startsWith('/api/telegram-users/')
  ) {
    return 'users.manage';
  }
  if (path === '/api/system/diagnostics' || path === '/api/audit-logs') {
    return isRead ? 'settings.view' : 'settings.manage';
  }
  if (path === '/api/dashboard') {
    return 'dashboard.view';
  }
  if (path.startsWith('/api/transactions/export')) {
    return 'transactions.export';
  }
  if (path === '/api/transactions/import.csv') {
    return 'transactions.create';
  }
  if (path === '/api/transactions/bulk-delete' || (m === 'DELETE' && path.startsWith('/api/transactions/'))) {
    return 'transactions.delete';
  }
  if (path === '/api/transactions' || path.startsWith('/api/transactions/')) {
    if (isRead) return 'transactions.view';
    if (m === 'POST' && path === '/api/transactions') return 'transactions.create';
    return 'transactions.edit';
  }
  if (
    path.startsWith('/api/categories') ||
    path.startsWith('/api/category-rules') ||
    path.startsWith('/api/category-budgets') ||
    path.startsWith('/api/category-report') ||
    path.startsWith('/api/transaction-tags')
  ) {
    return isRead ? 'transactions.view' : 'transactions.edit';
  }
  if (
    path.startsWith('/api/bank-accounts') ||
    path === '/api/known-accounts' ||
    path.startsWith('/api/credit-cards') ||
    path.startsWith('/api/wallets') ||
    path.startsWith('/api/savings') ||
    path.startsWith('/api/debts') ||
    path.startsWith('/api/precious') ||
    path.startsWith('/api/events')
  ) {
    return isRead ? 'finance.view' : 'finance.manage';
  }
  if (
    path.startsWith('/api/payment-links') ||
    path.startsWith('/api/halftone') ||
    path.startsWith('/api/catalog') ||
    path.startsWith('/api/vision')
  ) {
    return isRead ? 'orders.view' : 'orders.manage';
  }
  if (
    path.startsWith('/api/inbound') ||
    path.startsWith('/api/webhooks') ||
    path.startsWith('/api/deliveries') ||
    path.startsWith('/api/parser') ||
    path.startsWith('/api/email-routing') ||
    path.startsWith('/api/telegram') ||
    path.startsWith('/api/sandbox')
  ) {
    return isRead ? 'inbound.view' : 'inbound.manage';
  }
  if (
    path.startsWith('/api/settings') ||
    path.startsWith('/api/backup') ||
    path.startsWith('/api/restore') ||
    path.startsWith('/api/mcp/oauth') ||
    path.startsWith('/api/open-api') ||
    path.startsWith('/api/push/test')
  ) {
    return isRead && path === '/api/settings' ? 'settings.view' : 'settings.manage';
  }
  // Safe default: require settings.manage for any unclassified admin endpoint
  return 'settings.manage';
}
