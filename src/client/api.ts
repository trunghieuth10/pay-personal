import { fetchWithRetry } from './fetch-with-retry';
import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import type { StoredMail } from '../shared/mail';
import type { ToggleableModuleId } from '../shared/modules';
import type { SidebarGroupConfig } from '../shared/sidebar-layout';
import type {
  AdminAuthMethod,
  AdminPasskey,
  AdminPasswordSource,
  AdminSessionRecord,
  AiGeneratedRuleOutcome,
  AiProviderMode,
  AiTestMode,
  NotificationPipelineStages,
  ParserAiStatus,
  PreciousAssetType,
  PreciousHoldingRecord,
  PreciousOverviewResponse,
  PreciousPriceSourceConfig,
  PreciousPriceSourceRecord,
  PreciousQuoteRecord,
  PreciousTradeAction,
  UniversalParsedTransaction,
  AppSettings,
  BankAccountRecord,
  BankAccountType,
  CreditCardInstallmentRecord,
  CreateSavingsBookInput,
  CreditCardSummary,
  SavingsBookSummary,
  SavingsBookVisionExtraction,
  SavingsInterestPaymentMode,
  SavingsOverviewResponse,
  UpdateSavingsBookInput,
  CreateWalletInput,
  CreateWalletTransferInput,
  UpdateWalletInput,
  WalletSummary,
  WalletTransferRecord,
  WalletsOverviewResponse,
  BatchSocialGiftsInput,
  CreateEventContactInput,
  CreatePersonalEventInput,
  CreateSocialGiftInput,
  EventContactRecord,
  EventRelationGroup,
  EventsOverviewResponse,
  GiftAttendanceMode,
  GiftReciprocityType,
  PersonalEventRecord,
  SocialEventType,
  GiftDirection,
  GiftFormKind,
  SocialGiftAutoMatchItem,
  SocialGiftRecord,
  SocialGiftTxMatchCandidate,
  KnownAccountOption,
  CatalogFieldMapping,
  CatalogItem,
  CreateDebtInput,
  CreateDebtPaymentInput,
  DashboardSummary,
  DebtRecord,
  DebtSummary,
  BackupValidationResult,
  FullBackupPayload,
  RestoreBackupResult,
  S3BackupItem,
  UpdateDebtInput,
  EdgeCapabilities,
  HalftonePreset,
  InboundEventRecord,
  McpOauthClientRecord,
  McpOauthSessionRecord,
  McpToolGroupId,
  OrderLineItem,
  ParsedTransactionResult,
  PaymentLinkRecord,
  PublicLegalInfo,
  PublicPaymentCheckout,
  ReceiptVerificationResult,
  ReportExcludeRule,
  ScannedMenuResult,
  SystemDiagnosticsSnapshot,
  SystemVersionStatus,
  TransactionRecord,
  CategoryBudgetSummary,
  CategoryDirection,
  CategoryRecord,
  CategoryReportResult,
  CategoryRuleMatchMode,
  CategoryRuleRecord,
  TransactionTagRecord,
  UpdateTransactionInput,
  UniversalParserConfig,
  UniversalParserEngineResult,
  UniversalParserRule,
  UniversalParserSample,
  WebhookDeliveryRecord,
  WebhookRule,
} from '../shared/types';

import type { OpenApiKeyRecord, OpenApiKeysMeta, OpenApiScope } from '../shared/open-api';
import type { AuthUserProfile, PermissionKey, UserRecord, UserRole } from '../shared/rbac';

export type {
  AdminAuthMethod,
  AdminPasswordSource,
  AdminSessionRecord,
  AuthUserProfile,
  McpOauthClientRecord,
  McpToolGroupId,
  OpenApiKeyRecord,
  OpenApiKeysMeta,
  OpenApiScope,
  PermissionKey,
  UserRecord,
  UserRole,
};

export type AppSettingsWithOtter = AppSettings;

export class UnauthorizedError extends Error {
  constructor(message = 'Phiên đăng nhập hết hạn') {
    super(message);
  }
}

let onUnauthorizedCallback: ((path: string) => void) | null = null;

export function setOnUnauthorized(cb: ((path: string) => void) | null) {
  onUnauthorizedCallback = cb;
}

function isTransientNetworkError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return false;
  if (!(err instanceof Error)) return true;
  const msg = err.message.toLowerCase();
  return (
    err.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('network request failed')
  );
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithRetry(path, {
      credentials: 'same-origin',
      ...init,
      headers: {
        ...(init?.body && !(init.body instanceof ArrayBuffer) && !(init.body instanceof Blob)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(init?.headers || {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new Error('Máy chủ phản hồi quá lâu (quá 15 giây), vui lòng kiểm tra mạng và thử lại');
    }
    const isCallerAbort = err instanceof DOMException && err.name === 'AbortError';
    if (!isCallerAbort && isTransientNetworkError(err)) {
      throw new Error('Mất kết nối mạng tạm thời, vui lòng thử lại');
    }
    throw err;
  }

  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    onUnauthorizedCallback?.(path);
    throw new UnauthorizedError();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (data as { error?: string }).error || `Lỗi HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  authMe: () =>
    requestJson<{
      authenticated: boolean;
      access_email?: string | null;
      auth_method?: AdminAuthMethod | null;
      user_email?: string | null;
      password_source?: AdminPasswordSource;
      google_auth_enabled?: boolean;
      mfa_totp_enabled?: boolean;
      google_client_id?: string | null;
      app_title: string;
      password_configured: boolean;
      generated_admin_password: string | null;
      turnstile_site_key?: string | null;
      edge_capabilities?: EdgeCapabilities;
      enabled_modules?: ToggleableModuleId[];
      sidebar_layout?: SidebarGroupConfig[];
      user?: AuthUserProfile | null;
    }>('/api/auth/me', { cache: 'no-store' }),

  claimBootstrapPassword: (password?: string) =>
    requestJson<{ ok: boolean; claimed: boolean }>('/api/auth/claim-bootstrap', {
      method: 'POST',
      body: JSON.stringify(password ? { password } : {}),
    }),

  login: (password: string, turnstileToken?: string, username?: string) =>
    requestJson<{ ok: boolean; requires_mfa?: boolean; mfa_token?: string; user?: AuthUserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        password,
        username: username?.trim() || undefined,
        turnstile_token: turnstileToken || undefined,
      }),
    }),

  verifyMfaLogin: (mfaToken: string, code: string) =>
    requestJson<{ ok: boolean; used_recovery_code?: boolean; recovery_remaining?: number }>('/api/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ mfa_token: mfaToken, code }),
    }),

  getMfaStatus: () =>
    requestJson<{ enabled: boolean; recovery_remaining: number }>('/api/auth/mfa/status', {
      cache: 'no-store',
    }),

  listTelegramUsers: () =>
    requestJson<{
      ok: boolean;
      data: Array<{
        id: number;
        telegram_user_id: string;
        username: string;
        first_name: string;
        last_name: string;
        last_chat_id: string;
        last_chat_type: string;
        interaction_count: number;
        first_seen_at: string;
        last_seen_at: string;
        role: 'admin' | 'operator' | 'viewer' | 'blocked';
        is_blocked_bot: boolean;
        is_blocked_web: boolean;
        linked_user_id: number | null;
        note: string;
        permissions: {
          can_view?: boolean;
          can_create_tx?: boolean;
          can_manage_qr?: boolean;
          can_manage_settings?: boolean;
          can_use_miniapp?: boolean;
        };
        updated_at: string;
      }>;
    }>('/api/telegram-users', { cache: 'no-store' }),

  updateTelegramUser: (
    id: number,
    patch: {
      role?: 'admin' | 'operator' | 'viewer' | 'blocked';
      is_blocked_bot?: boolean;
      is_blocked_web?: boolean;
      linked_user_id?: number | null;
      note?: string;
      permissions?: {
        can_view?: boolean;
        can_create_tx?: boolean;
        can_manage_qr?: boolean;
        can_manage_settings?: boolean;
        can_use_miniapp?: boolean;
      };
      sync_allowed_list?: boolean;
    },
  ) =>
    requestJson<{ ok: boolean; data: Record<string, unknown> }>(`/api/telegram-users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteTelegramUser: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/telegram-users/${id}`, {
      method: 'DELETE',
    }),

  listAuditLogs: (params?: { limit?: number; action?: string }) => {
    const qs = new URLSearchParams();
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.action) qs.set('action', params.action);
    const q = qs.toString();
    return requestJson<{
      ok: boolean;
      data: Array<{
        id: number;
        actor_user_id: number | null;
        actor_username: string;
        action: string;
        target_type: string;
        target_id: string | null;
        detail_json: string | null;
        ip_address: string | null;
        created_at: string;
      }>;
    }>(`/api/audit-logs${q ? `?${q}` : ''}`, { cache: 'no-store' });
  },

  setupMfaTotp: () =>
    requestJson<{ secret: string; otpauth_uri: string; qr_data_url: string; setup_token: string }>(
      '/api/auth/mfa/setup',
      { method: 'POST', body: '{}' },
    ),

  enableMfaTotp: (setupToken: string, code: string) =>
    requestJson<{ ok: boolean; enabled: boolean; recovery_codes: string[]; recovery_remaining: number }>(
      '/api/auth/mfa/enable',
      { method: 'POST', body: JSON.stringify({ setup_token: setupToken, code }) },
    ),

  regenerateMfaRecoveryCodes: (payload: { code?: string; password?: string }) =>
    requestJson<{ ok: boolean; recovery_codes: string[]; recovery_remaining: number }>(
      '/api/auth/mfa/recovery-codes',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  disableMfaTotp: (payload: { code?: string; password?: string }) =>
    requestJson<{ ok: boolean; enabled: boolean }>('/api/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginWithGoogle: (credential: string, turnstileToken?: string) =>
    requestJson<{ ok: boolean; requires_mfa?: boolean; mfa_token?: string; email?: string }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential, turnstile_token: turnstileToken || undefined }),
    }),

  authenticatePasskeyChallenge: async () => {
    const optionsJSON = await requestJson<PublicKeyCredentialRequestOptionsJSON>(
      '/api/auth/passkeys/login/options',
      { method: 'POST', body: '{}' },
    );
    const credential = await startAuthentication({ optionsJSON });
    return { challenge: optionsJSON.challenge, credential };
  },

  loginWithPasskey: async (turnstileToken?: string) => {
    const optionsJSON = await requestJson<PublicKeyCredentialRequestOptionsJSON>(
      '/api/auth/passkeys/login/options',
      { method: 'POST', body: '{}' },
    );
    const credential = await startAuthentication({ optionsJSON });
    return requestJson<{ ok: boolean }>('/api/auth/passkeys/login/verify', {
      method: 'POST',
      body: JSON.stringify({ challenge: optionsJSON.challenge, credential, turnstile_token: turnstileToken }),
    });
  },

  listPasskeys: () => requestJson<{ data: AdminPasskey[] }>('/api/auth/passkeys', { cache: 'no-store' }),

  addPasskey: async (name: string, currentPassword?: string) => {
    const optionsJSON = await requestJson<PublicKeyCredentialCreationOptionsJSON>(
      '/api/auth/passkeys/register/options',
      { method: 'POST', body: JSON.stringify(currentPassword ? { current_password: currentPassword } : {}) },
    );
    const credential = await startRegistration({ optionsJSON });
    return requestJson<{ data: AdminPasskey[] }>('/api/auth/passkeys/register/verify', {
      method: 'POST',
      body: JSON.stringify({ challenge: optionsJSON.challenge, credential, name }),
    });
  },

  deletePasskey: (id: number) =>
    requestJson<{ data: AdminPasskey[] }>(`/api/auth/passkeys/${id}`, { method: 'DELETE' }),

  changePassword: (currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    }),

  listAdminSessions: () =>
    requestJson<{ data: AdminSessionRecord[] }>('/api/auth/sessions'),

  revokeAdminSession: (id: number) =>
    requestJson<{ ok: boolean; data?: AdminSessionRecord[] }>(`/api/auth/sessions/${id}`, {
      method: 'DELETE',
    }),

  revokeOtherAdminSessions: () =>
    requestJson<{ ok: boolean; revoked?: number }>('/api/auth/sessions/revoke-others', {
      method: 'POST',
    }),

  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  dashboard: () => requestJson<{ data: DashboardSummary }>('/api/dashboard'),

  dashboardCashflow: (range: '7d' | '30d' | '90d' | 'month' | 'year' = '7d', init?: { signal?: AbortSignal }) =>
    requestJson<{
      data: {
        range: '7d' | '30d' | '90d' | 'month' | 'year';
        granularity: 'day' | 'month';
        date_from: string;
        date_to: string;
        prev_date_from: string;
        prev_date_to: string;
        series: Array<{ date: string; credit: number; debit: number; count: number }>;
        totals: { credit: number; debit: number; net: number; count: number };
        prev_totals: { credit: number; debit: number; net: number };
        deltas: { credit_pct: number | null; debit_pct: number | null; net_pct: number | null };
        top_counterparties: Array<{ name: string; credit: number; debit: number; total: number; count: number }>;
      };
    }>(`/api/dashboard/cashflow?range=${encodeURIComponent(range)}`, { signal: init?.signal }),

  dashboardPie: (
    params: { mode: string; period: 'today' | '7d' | 'month' | 'year'; direction: 'all' | 'debit' | 'credit' },
    init?: { signal?: AbortSignal },
  ) =>
    requestJson<{
      data: {
        mode: string;
        period: 'today' | '7d' | 'month' | 'year';
        date_from: string;
        date_to: string;
        flow_totals: { credit: number; debit: number; net: number };
        breakdown: {
          mode: string;
          total: number;
          count: number;
          excludedCount: number;
          slices: Array<{ label: string; value: number; percent: number; count: number; color: string; filterKey?: string }>;
        };
      };
    }>(
      `/api/dashboard/pie?mode=${encodeURIComponent(params.mode)}&period=${encodeURIComponent(params.period)}&direction=${encodeURIComponent(params.direction)}`,
      { signal: init?.signal },
    ),

  listTransactions: (
    params: Record<string, string | number | number[] | undefined>,
    init?: { signal?: AbortSignal },
  ) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) {
        if (v.length > 0) qs.set(k, v.join(','));
      } else if (v !== undefined && v !== '') {
        qs.set(k, String(v));
      }
    }
    return requestJson<{
      data: TransactionRecord[];
      total: number;
      page: number;
      limit: number;
      summary?: {
        total_credit: number;
        total_debit: number;
        net_amount: number;
        credit_count: number;
        debit_count: number;
      };
    }>(`/api/transactions?${qs.toString()}`, init);
  },

  createTransaction: (payload: {
    transaction_type: 'credit' | 'debit';
    amount: number;
    bank_code?: string;
    bank_name?: string;
    account_number?: string | null;
    description?: string;
    note?: string | null;
    transaction_date?: string;
    sender_name?: string | null;
    wallet_id?: number | null;
    exclude_from_report?: boolean;
    image_data_url?: string | null;
  }) =>
    requestJson<{ ok: boolean; data: TransactionRecord }>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTransaction: (id: number) =>
    requestJson<{ data: TransactionRecord }>(`/api/transactions/${id}`),

  updateTransaction: (id: number, payload: UpdateTransactionInput) =>
    requestJson<{ ok: boolean; data: TransactionRecord }>(`/api/transactions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  listCategories: (includeHidden = true) =>
    requestJson<{ ok: boolean; data: CategoryRecord[] }>(`/api/categories?include_hidden=${includeHidden ? '1' : '0'}`),

  seedDefaultCategories: () =>
    requestJson<{ ok: boolean; created: number; data: CategoryRecord[] }>('/api/categories/seed', {
      method: 'POST',
    }),

  createCategory: (payload: {
    parent_id?: number | null;
    name: string;
    direction?: CategoryDirection;
    icon?: string;
    color?: string;
    is_hidden?: boolean;
  }) =>
    requestJson<{ ok: boolean; data: CategoryRecord }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategory: (
    id: number,
    payload: {
      parent_id?: number | null;
      name?: string;
      direction?: CategoryDirection;
      icon?: string;
      color?: string;
      sort_order?: number;
      is_hidden?: boolean;
    },
  ) =>
    requestJson<{ ok: boolean; data: CategoryRecord }>(`/api/categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  reorderCategories: (items: Array<{ id: number; sort_order: number; parent_id?: number | null }>) =>
    requestJson<{ ok: boolean; data: CategoryRecord[] }>('/api/categories/reorder', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  deleteCategory: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/categories/${id}`, { method: 'DELETE' }),

  exportCategoriesUrl: (format: 'json' | 'csv' = 'json') =>
    `/api/categories/export?format=${format}`,

  importCategories: (payload: {
    format: 'json' | 'csv';
    content: string;
    mode: 'merge' | 'replace';
    include_rules?: boolean;
    include_budgets?: boolean;
  }) =>
    requestJson<{
      ok: boolean;
      data: {
        categories_created: number;
        categories_updated: number;
        rules_created: number;
        rules_skipped: number;
        budgets_upserted: number;
        total_categories: number;
      };
      categories: CategoryRecord[];
    }>('/api/categories/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listCategoryRules: () =>
    requestJson<{ ok: boolean; data: CategoryRuleRecord[] }>('/api/category-rules'),

  createCategoryRule: (payload: {
    category_id: number;
    keyword: string;
    direction?: CategoryDirection;
    match_mode?: CategoryRuleMatchMode;
    priority?: number;
    is_active?: boolean;
  }) =>
    requestJson<{ ok: boolean; data: CategoryRuleRecord }>('/api/category-rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategoryRule: (
    id: number,
    payload: {
      category_id?: number;
      keyword?: string;
      direction?: CategoryDirection;
      match_mode?: CategoryRuleMatchMode;
      priority?: number;
      is_active?: boolean;
    },
  ) =>
    requestJson<{ ok: boolean; data: CategoryRuleRecord }>(`/api/category-rules/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteCategoryRule: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/category-rules/${id}`, { method: 'DELETE' }),

  applyCategoryRules: () =>
    requestJson<{ ok: boolean; data: { scanned: number; updated: number } }>('/api/category-rules/apply', {
      method: 'POST',
    }),

  getCategoryBudgets: (month: string) =>
    requestJson<{ ok: boolean; data: CategoryBudgetSummary }>(`/api/category-budgets?month=${encodeURIComponent(month)}`),

  upsertCategoryBudget: (payload: { month_key: string; category_id?: number | null; amount: number }) =>
    requestJson<{ ok: boolean; data: CategoryBudgetSummary }>('/api/category-budgets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getCategoryReport: (month: string, direction: 'debit' | 'credit') =>
    requestJson<{ ok: boolean; data: CategoryReportResult }>(
      `/api/category-report?month=${encodeURIComponent(month)}&direction=${direction}`,
    ),

  setTransactionCategory: (txId: number, categoryId: number | null) =>
    requestJson<{ ok: boolean; data: { category_id: number | null } }>(`/api/transactions/${txId}/category`, {
      method: 'PUT',
      body: JSON.stringify({ category_id: categoryId }),
    }),

  listTransactionTags: () =>
    requestJson<{ data: TransactionTagRecord[] }>('/api/transaction-tags'),

  createTransactionTag: (payload: { name: string; color?: string }) =>
    requestJson<{ data: TransactionTagRecord }>('/api/transaction-tags', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteTransactionTag: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/transaction-tags/${id}`, { method: 'DELETE' }),

  setTransactionTags: (txId: number, tagIds: number[]) =>
    requestJson<{ ok: boolean; data: TransactionTagRecord[] }>(`/api/transactions/${txId}/tags`, {
      method: 'PUT',
      body: JSON.stringify({ tag_ids: tagIds }),
    }),

  bulkTagTransactions: (ids: number[], tagId: number, action: 'add' | 'remove' = 'add') =>
    requestJson<{ ok: boolean; updated: number }>('/api/transactions/bulk-tag', {
      method: 'POST',
      body: JSON.stringify({ ids, tag_id: tagId, action }),
    }),

  getInternalTransferCandidates: (id: number) =>
    requestJson<{
      ok: boolean;
      data: Array<{
        id: number;
        transaction_code: string | null;
        bank_code: string;
        bank_name: string;
        account_number: string | null;
        amount: number;
        transaction_type: 'credit' | 'debit';
        transaction_date: string | null;
        created_at: string;
        description: string | null;
        exclude_from_report: boolean;
        diff_minutes: number | null;
      }>;
    }>(`/api/transactions/${id}/internal-transfer-candidates`),

  markInternalTransfer: (ids: number[]) =>
    requestJson<{
      ok: boolean;
      updated: number;
      paired: boolean;
      amount_match: boolean;
      tag: TransactionTagRecord;
    }>('/api/transactions/mark-internal-transfer', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  deleteTransaction: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/transactions/${id}`, { method: 'DELETE' }),

  bulkDeleteTransactions: (ids: number[]) =>
    requestJson<{ ok: boolean; deleted: number }>('/api/transactions/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  retryTransactionWebhook: (id: number) =>
    requestJson<{
      ok: boolean;
      data: TransactionRecord;
      telegram?: { ok: boolean; skipped?: boolean; description?: string };
    }>(`/api/transactions/${id}/retry`, {
      method: 'POST',
    }),

  exportTransactionsCsv: async (params: Record<string, string | number[] | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) {
        if (v.length > 0) qs.set(k, v.join(','));
      } else if (v !== undefined && v !== '') {
        qs.set(k, v);
      }
    }
    const res = await fetchWithRetry(`/api/transactions/export.csv?${qs.toString()}`, {
      credentials: 'same-origin',
    });
    if (!res.ok) throw new Error('Không thể xuất CSV');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `giao-dich-${new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  listInboundEvents: (
    params: {
      channel?: string;
      status?: string;
      box?: 'inbox' | 'spam';
      q?: string;
      limit?: number;
      offset?: number;
      view?: 'summary' | 'full';
    } = {},
  ) => {
    const qs = new URLSearchParams();
    if (params.channel) qs.set('channel', params.channel);
    if (params.status) qs.set('status', params.status);
    if (params.box) qs.set('box', params.box);
    if (params.q) qs.set('q', params.q);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset) qs.set('offset', String(params.offset));
    if (params.view) qs.set('view', params.view);
    return requestJson<{ data: InboundEventRecord[] }>(`/api/inbound-events?${qs.toString()}`);
  },

  getInboundFilterStats: (days = 30) =>
    requestJson<{ days: number; total_filtered: number; counts: Record<string, number>; last_matched: Record<string, string> }>(
      `/api/inbound/filter-stats?days=${days}`,
    ),
  getInboundEvent: (id: number) =>
    requestJson<{ data: InboundEventRecord; mail: StoredMail | null; webhook_payload?: string | null }>(
      `/api/inbound-events/${id}`,
    ),

  deleteInboundEvent: (id: number, deleteTransaction = false) =>
    requestJson<{ ok: boolean; deleted_transactions?: number }>(
      `/api/inbound-events/${id}${deleteTransaction ? '?delete_transaction=1' : ''}`,
      { method: 'DELETE' },
    ),

  bulkDeleteInboundEvents: (payload: {
    ids?: number[];
    channel?: string;
    status?: string;
    all?: boolean;
    delete_transaction?: boolean;
  }) =>
    requestJson<{ ok: boolean; deleted: number; deleted_transactions?: number }>('/api/inbound-events/bulk-delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  bulkReparseInboundEvents: (ids: number[]) =>
    requestJson<{
      ok: boolean;
      total: number;
      processed: number;
      skipped: number;
      duplicate: number;
      already_linked: number;
      failed: number;
    }>('/api/inbound-events/bulk-reparse', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  markInboundEventSpam: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/inbound-events/${id}/mark-spam`, { method: 'POST' }),

  reparseInboundEvent: (id: number, options?: { force?: boolean }) =>
    requestJson<{
      ok: boolean;
      status: string;
      message: string;
      used_ai: boolean;
      transaction?: TransactionRecord | null;
    }>(`/api/inbound-events/${id}/reparse`, {
      method: 'POST',
      ...(options?.force ? { body: JSON.stringify({ force: true }) } : {}),
    }),

  dismissInboundEvent: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/inbound-events/${id}/dismiss`, { method: 'POST' }),

  listWebhooks: () => requestJson<{ data: WebhookRule[] }>('/api/webhooks'),

  createWebhook: (payload: Partial<WebhookRule>) =>
    requestJson<{ data: WebhookRule }>('/api/webhooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWebhook: (id: number, payload: Partial<WebhookRule>) =>
    requestJson<{ data: WebhookRule }>(`/api/webhooks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteWebhook: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/webhooks/${id}`, { method: 'DELETE' }),

  testWebhook: (id: number, overrides?: Record<string, unknown>) =>
    requestJson<{
      data: {
        ok: boolean;
        status: number | null;
        response_time_ms: number;
        response_body: string;
        request_headers: Record<string, string>;
        payload: unknown;
        error?: string;
      };
    }>(`/api/webhooks/${id}/test`, {
      method: 'POST',
      body: JSON.stringify(overrides || {}),
    }),

  listDeliveries: (status?: string) =>
    requestJson<{ data: WebhookDeliveryRecord[] }>(
      `/api/deliveries${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),

  retryDelivery: (id: number) =>
    requestJson<{ data: WebhookDeliveryRecord }>(`/api/deliveries/${id}/retry`, {
      method: 'POST',
    }),

  listOpenApiKeys: () =>
    requestJson<{ data: OpenApiKeyRecord[]; meta: OpenApiKeysMeta }>('/api/open-api/keys'),

  createOpenApiKey: (payload: {
    name: string;
    scopes: OpenApiScope[];
    allowed_banks?: string[];
    order_prefixes?: string[];
    allowed_origins?: string[];
    allow_sensitive?: boolean;
  }) =>
    requestJson<{ data: OpenApiKeyRecord; raw_key: string }>('/api/open-api/keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateOpenApiKey: (
    id: number,
    payload: Partial<{
      name: string;
      scopes: OpenApiScope[];
      allowed_banks: string[];
      order_prefixes: string[];
      allowed_origins: string[];
      allow_sensitive: boolean;
      is_active: boolean;
    }>,
  ) =>
    requestJson<{ data: OpenApiKeyRecord }>(`/api/open-api/keys/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteOpenApiKey: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/open-api/keys/${id}`, { method: 'DELETE' }),

  testOpenApiKeyEvent: (id: number, payload?: { amount?: number; order_code?: string }) =>
    requestJson<{ ok: boolean; delivered_sockets: number; event: Record<string, unknown> }>(
      `/api/open-api/keys/${id}/test-event`,
      {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      },
    ),

  listWallets: () =>
    requestJson<{ data: WalletsOverviewResponse }>('/api/wallets'),

  createWallet: (payload: CreateWalletInput) =>
    requestJson<{ data: WalletSummary }>('/api/wallets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWallet: (id: number, payload: UpdateWalletInput) =>
    requestJson<{ data: WalletSummary }>(`/api/wallets/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteWallet: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/wallets/${id}`, {
      method: 'DELETE',
    }),

  listWalletTransactions: (walletId: number, limit = 40) =>
    requestJson<{ data: TransactionRecord[] }>(`/api/wallets/${walletId}/transactions?limit=${limit}`),

  createWalletTransaction: (
    walletId: number,
    payload: {
      transaction_type: 'credit' | 'debit';
      amount: number;
      description?: string;
      transaction_date?: string;
      exclude_from_report?: boolean;
    },
  ) =>
    requestJson<{ data: { transaction: TransactionRecord; wallet: WalletSummary } }>(
      `/api/wallets/${walletId}/transactions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  linkTransactionsToWallet: (walletId: number, txIds: number[], action: 'link' | 'unlink' = 'link') =>
    requestJson<{ data: { updated: number; wallet: WalletSummary } }>(
      `/api/wallets/${walletId}/link-transactions`,
      {
        method: 'POST',
        body: JSON.stringify({ tx_ids: txIds, action }),
      },
    ),

  createWalletTransfer: (payload: CreateWalletTransferInput) =>
    requestJson<{ data: WalletTransferRecord }>('/api/wallets/transfers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteWalletTransfer: (id: number, deleteTransactions = true) =>
    requestJson<{ ok: boolean; deleted_tx_count: number }>(
      `/api/wallets/transfers/${id}?delete_transactions=${deleteTransactions ? '1' : '0'}`,
      { method: 'DELETE' },
    ),

  listSavingsBooks: () =>
    requestJson<{ data: SavingsOverviewResponse }>('/api/savings'),
  getSavingsBook: (id: number) =>
    requestJson<{ data: SavingsBookSummary }>(`/api/savings/${id}`),

  createSavingsBook: (payload: CreateSavingsBookInput) =>
    requestJson<{ data: SavingsBookSummary }>('/api/savings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSavingsBook: (id: number, payload: UpdateSavingsBookInput) =>
    requestJson<{ data: SavingsBookSummary }>(`/api/savings/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  settleSavingsBook: (
    id: number,
    payload: {
      settled_amount?: number;
      settled_date?: string;
      is_early?: boolean;
      create_transaction?: boolean;
      linked_settle_tx_id?: number | null;
      note?: string;
    },
  ) =>
    requestJson<{ data: SavingsBookSummary }>(`/api/savings/${id}/settle`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  rolloverSavingsBook: (
    id: number,
    payload: {
      mode?: 'principal_and_interest' | 'principal_only';
      new_interest_rate_pct?: number;
      new_term_months?: number;
      new_open_date?: string;
      new_interest_payment_mode?: SavingsInterestPaymentMode;
      create_interest_transaction?: boolean;
      linked_settle_tx_id?: number | null;
    },
  ) =>
    requestJson<{ data: { settled: SavingsBookSummary; created: SavingsBookSummary } }>(
      `/api/savings/${id}/rollover`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  deleteSavingsBook: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/savings/${id}`, {
      method: 'DELETE',
    }),

  listCreditCards: () =>
    requestJson<{ data: { cards: CreditCardSummary[]; payment_accounts: BankAccountRecord[] } }>('/api/credit-cards'),

  scanCreditCards: () =>
    requestJson<{
      ok: boolean;
      data: { scanned: number; matched_candidates: number; created: BankAccountRecord[] };
    }>('/api/credit-cards/scan', { method: 'POST' }),

  repayCreditCard: (
    cardId: number,
    payload: { amount: number; from_account_id?: number | null; note?: string; paid_at?: string },
  ) =>
    requestJson<{ data: { ok: boolean; card_id: number; amount: number } }>(
      `/api/credit-cards/${cardId}/repay`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  convertTransactionToCreditCardRepayment: (
    transactionId: number,
    payload: { card_id: number; note?: string },
  ) =>
    requestJson<{ data: { ok: boolean; card_id: number; source_transaction_id: number; amount: number } }>(
      `/api/transactions/${transactionId}/credit-card-repay`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  createCreditCardInstallment: (
    cardId: number,
    payload: {
      title: string;
      total_amount: number;
      total_months: number;
      paid_months?: number;
      start_date?: string;
      interest_rate_pct?: number;
      fee_amount?: number;
      purchase_date?: string;
      converted_date?: string;
      origin_transaction_id?: number | null;
      refund_transaction_id?: number | null;
      note?: string;
    },
  ) =>
    requestJson<{ data: CreditCardInstallmentRecord }>(`/api/credit-cards/${cardId}/installments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCreditCardInstallment: (
    planId: number,
    payload: {
      title?: string;
      interest_rate_pct?: number;
      fee_amount?: number;
      purchase_date?: string;
      converted_date?: string;
      origin_transaction_id?: number | null;
      refund_transaction_id?: number | null;
      note?: string;
    },
  ) =>
    requestJson<{ data: { ok: boolean } }>(`/api/credit-cards/installments/${planId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  advanceCreditCardInstallment: (
    planId: number,
    recordTransaction = false,
    options?: {
      transaction_id?: number | null;
      paid_at?: string;
      note?: string;
      amount?: number;
      exclude_from_report?: boolean;
    },
  ) =>
    requestJson<{
      data: { ok: boolean; paid_months: number; status: 'active' | 'completed'; transaction_id: number | null };
    }>(`/api/credit-cards/installments/${planId}/advance`, {
      method: 'POST',
      body: JSON.stringify({ record_transaction: recordTransaction, ...(options || {}) }),
    }),

  unlinkCreditCardInstallmentPayment: (paymentId: number) =>
    requestJson<{ data: { ok: boolean; paid_months: number; status: 'active' | 'completed' } }>(
      `/api/credit-cards/installments/payments/${paymentId}`,
      { method: 'DELETE' },
    ),

  deleteCreditCardInstallment: (planId: number) =>
    requestJson<{ ok: boolean }>(`/api/credit-cards/installments/${planId}`, {
      method: 'DELETE',
    }),

  getPreciousOverview: () => requestJson<{ data: PreciousOverviewResponse }>('/api/precious/overview'),

  testPreciousTelegramAlert: () =>
    requestJson<{ data: { sent: boolean; chats?: number; reason?: string } }>(
      '/api/precious/telegram-test',
      { method: 'POST' },
    ),

  syncPreciousPrices: () =>
    requestJson<{ data: PreciousOverviewResponse & { sync_result: { synced_quotes: number; errors: Array<{ source: string; error: string }> } } }>(
      '/api/precious/sync',
      { method: 'POST' },
    ),

  upsertPreciousQuote: (payload: {
    code?: string;
    asset_type: PreciousAssetType;
    name: string;
    unit: string;
    buy_price: number;
    sell_price: number;
  }) =>
    requestJson<{ data: PreciousQuoteRecord }>('/api/precious/quotes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deletePreciousQuote: (code: string) =>
    requestJson<{ data: { ok: boolean } }>(`/api/precious/quotes/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    }),

  createPreciousHolding: (payload: {
    asset_type: 'gold' | 'silver' | 'fx';
    action?: PreciousTradeAction;
    quote_code: string;
    brand_name: string;
    quantity: number;
    unit: string;
    unit_price: number;
    trade_date: string;
    note?: string | null;
    image_data_url?: string | null;
    is_hidden?: boolean;
  }) =>
    requestJson<{ data: PreciousHoldingRecord }>('/api/precious/holdings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePreciousHolding: (
    id: number,
    patch: Partial<{
      action: PreciousTradeAction;
      quote_code: string;
      brand_name: string;
      quantity: number;
      unit: string;
      unit_price: number;
      trade_date: string;
      note: string | null;
      image_data_url: string | null;
      is_hidden: boolean;
    }>,
  ) =>
    requestJson<{ data: PreciousHoldingRecord }>(`/api/precious/holdings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  bulkAssignPreciousBrand: (payload: {
    ids: number[];
    quote_code?: string;
    brand_name?: string;
    update_brand_name?: boolean;
  }) =>
    requestJson<{ data: { updated: number } }>('/api/precious/holdings/bulk-brand', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTransactionPreciousHolding: (txId: number) =>
    requestJson<{ data: PreciousHoldingRecord | null }>(`/api/transactions/${txId}/precious`),

  convertTransactionToPrecious: (
    txId: number,
    payload: {
      asset_type: 'gold' | 'silver' | 'fx';
      quote_code: string;
      brand_name: string;
      unit: string;
      quantity?: number;
      unit_price?: number;
      note?: string | null;
      exclude_from_report?: boolean;
    },
  ) =>
    requestJson<{ data: { holding: PreciousHoldingRecord; transaction_excluded: boolean } }>(
      `/api/transactions/${txId}/to-precious`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  importTransactionsCsv: (csv: string) =>
    requestJson<{ data: { imported: number; skipped: number; errors: string[] } }>('/api/transactions/import.csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),

  importDebtsCsv: (csv: string) =>
    requestJson<{ data: { imported: number; skipped: number; errors: string[] } }>('/api/debts/import.csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),

  exportBankAccountsCsvUrl: () => '/api/bank-accounts/export.csv',
  importBankAccountsCsv: (csv: string) =>
    requestJson<{ data: { imported: number; skipped: number; errors: string[] } }>('/api/bank-accounts/import.csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),

  exportCreditCardsCsvUrl: () => '/api/credit-cards/export.csv',
  importCreditCardsCsv: (csv: string) =>
    requestJson<{ data: { imported: number; skipped: number; errors: string[] } }>('/api/credit-cards/import.csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),

  exportWalletsCsvUrl: () => '/api/wallets/export.csv',
  importWalletsCsv: (csv: string) =>
    requestJson<{ data: { imported: number; skipped: number; errors: string[] } }>('/api/wallets/import.csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),

  exportSavingsBooksCsvUrl: () => '/api/savings-books/export.csv',
  importSavingsBooksCsv: (csv: string) =>
    requestJson<{ data: { imported: number; skipped: number; errors: string[] } }>('/api/savings-books/import.csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),

  importPreciousHoldingsCsv: (csv: string) =>
    requestJson<{ data: { imported: number; skipped: number; errors: string[] } }>('/api/precious/holdings/import.csv', {
      method: 'POST',
      body: JSON.stringify({ csv }),
    }),

  getEventsOverview: () =>
    requestJson<{ data: EventsOverviewResponse }>('/api/events/overview'),

  createEventContact: (payload: CreateEventContactInput) =>
    requestJson<{ data: EventContactRecord }>('/api/events/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateEventContact: (id: number, payload: Partial<CreateEventContactInput>) =>
    requestJson<{ data: EventContactRecord }>(`/api/events/contacts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteEventContact: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/events/contacts/${id}`, {
      method: 'DELETE',
    }),

  createPersonalEvent: (payload: CreatePersonalEventInput) =>
    requestJson<{ data: PersonalEventRecord }>('/api/events/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePersonalEvent: (id: number, payload: Partial<CreatePersonalEventInput>) =>
    requestJson<{ data: PersonalEventRecord }>(`/api/events/items/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deletePersonalEvent: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/events/items/${id}`, {
      method: 'DELETE',
    }),

  testEventReminderTelegram: () =>
    requestJson<{ data: { sent: boolean; chats: number } }>('/api/events/reminders/test', {
      method: 'POST',
      body: '{}',
    }),

  createSocialGift: (payload: CreateSocialGiftInput) =>
    requestJson<{ data: SocialGiftRecord }>('/api/events/gifts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSocialGift: (id: number, payload: Partial<CreateSocialGiftInput>) =>
    requestJson<{ data: SocialGiftRecord }>(`/api/events/gifts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteSocialGift: (id: number, deleteTransaction = false) =>
    requestJson<{ ok: boolean }>(`/api/events/gifts/${id}${deleteTransaction ? '?delete_transaction=1' : ''}`, {
      method: 'DELETE',
    }),

  suggestTransactionsForGift: (params: {
    direction?: GiftDirection;
    amount?: number;
    date?: string;
    contact?: string;
    q?: string;
    exclude_gift_id?: number;
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params.direction) sp.set('direction', params.direction);
    if (params.amount && params.amount > 0) sp.set('amount', String(Math.round(params.amount)));
    if (params.date) sp.set('date', params.date);
    if (params.contact) sp.set('contact', params.contact);
    if (params.q) sp.set('q', params.q);
    if (params.exclude_gift_id) sp.set('exclude_gift_id', String(params.exclude_gift_id));
    if (params.limit) sp.set('limit', String(params.limit));
    return requestJson<{ data: SocialGiftTxMatchCandidate[] }>(`/api/events/gifts/tx-candidates?${sp.toString()}`);
  },

  suggestAutoMatchSocialGifts: () =>
    requestJson<{ data: SocialGiftAutoMatchItem[] }>('/api/events/gifts/auto-match'),

  createBatchSocialGifts: (payload: BatchSocialGiftsInput) =>
    requestJson<{
      data: {
        created_count: number;
        total_amount_vnd: number;
        summary_transaction_id: number | null;
        gifts: SocialGiftRecord[];
      };
    }>('/api/events/gifts/batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportSocialGiftsCsvUrl: () => '/api/events/gifts/export.csv',

  exportEventContactsCsvUrl: () => '/api/events/contacts/export.csv',

  exportEventsBundleUrl: () => '/api/events/export?format=json',

  importEventsBundle: (payload: {
    format: 'json' | 'contacts_csv' | 'gifts_csv';
    content: string;
    mode: 'merge' | 'replace';
    include_contacts?: boolean;
    include_events?: boolean;
    include_gifts?: boolean;
    default_event_title?: string;
    default_event_date?: string;
    default_event_type?: string;
    default_direction?: 'given' | 'received';
  }) =>
    requestJson<{
      ok: boolean;
      data: {
        contacts_created: number;
        contacts_updated: number;
        events_created: number;
        events_updated: number;
        gifts_created: number;
        gifts_skipped: number;
      };
    }>('/api/events/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportEventsIcsUrl: (token?: string) =>
    token ? `/calendar/${encodeURIComponent(token)}.ics` : '/api/events/calendar.ics',

  rotateEventsIcalToken: () =>
    requestJson<{ data: { token: string } }>('/api/events/calendar-token/rotate', {
      method: 'POST',
      body: '{}',
    }),

  importEventsIcs: (payload: { ics_text: string; remind_enabled?: boolean }) =>
    requestJson<{
      data: {
        total_parsed: number;
        created: number;
        updated: number;
        skipped_finmark: number;
        skipped_duplicate: number;
        skipped_past: number;
      };
    }>('/api/events/import-ics', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncExternalEventsIcs: (url?: string) =>
    requestJson<{
      data: {
        total_parsed: number;
        created: number;
        updated: number;
        skipped_finmark: number;
        skipped_duplicate: number;
        skipped_past: number;
        synced_at: string;
        status_text: string;
        masked_url: string;
      };
    }>('/api/events/sync-ics', {
      method: 'POST',
      body: JSON.stringify(url ? { url } : {}),
    }),

  clearExternalEventsIcs: () =>
    requestJson<{ ok: boolean }>('/api/events/sync-ics', {
      method: 'DELETE',
    }),

  getTransactionSocialGift: (txId: number) =>
    requestJson<{ data: SocialGiftRecord | null }>(`/api/transactions/${txId}/social-gift`),

  convertTransactionToSocialGift: (
    txId: number,
    payload: {
      existing_gift_id?: number | null;
      contact_id?: number | null;
      new_contact_name?: string;
      new_contact_relation_group?: EventRelationGroup;
      new_contact_household_note?: string;
      event_id?: number | null;
      event_type?: SocialEventType;
      event_title?: string;
      invited_by?: string;
      reciprocity_type?: GiftReciprocityType;
      reply_to_gift_id?: number | null;
      gift_form?: GiftFormKind;
      asset_quantity?: number | null;
      asset_unit?: string | null;
      asset_quote_code?: string | null;
      asset_label?: string | null;
      in_kind_description?: string;
      sync_precious_holding?: boolean;
      attendance_mode?: GiftAttendanceMode;
      proxy_person?: string;
      note?: string;
      exclude_from_report?: boolean;
    },
  ) =>
    requestJson<{ data: { gift: SocialGiftRecord; transaction_excluded: boolean } }>(
      `/api/transactions/${txId}/to-social-gift`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  deletePreciousHolding: (id: number) =>
    requestJson<{ data: { ok: boolean } }>(`/api/precious/holdings/${id}`, {
      method: 'DELETE',
    }),

  createPreciousSource: (payload: {
    name: string;
    asset_type: PreciousAssetType;
    url: string;
    config?: PreciousPriceSourceConfig;
  }) =>
    requestJson<{ data: PreciousPriceSourceRecord }>('/api/precious/sources', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePreciousSource: (
    id: number,
    patch: { enabled?: boolean; name?: string; url?: string; config?: PreciousPriceSourceConfig },
  ) =>
    requestJson<{ data: PreciousPriceSourceRecord }>(`/api/precious/sources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deletePreciousSource: (id: number) =>
    requestJson<{ data: { ok: boolean } }>(`/api/precious/sources/${id}`, {
      method: 'DELETE',
    }),

  testPreciousSource: (id: number) =>
    requestJson<{ data: { quotes: PreciousQuoteRecord[] } }>(`/api/precious/sources/${id}/test`, {
      method: 'POST',
    }),

  listKnownAccounts: () => requestJson<{ data: KnownAccountOption[] }>('/api/known-accounts'),

  listBankAccounts: () => requestJson<{ data: BankAccountRecord[] }>('/api/bank-accounts'),

  createBankAccount: (payload: {
    bank_code: string;
    bank_name?: string;
    bank_bin?: string;
    account_number: string;
    account_holder: string;
    default_prefix?: string;
    aliases?: string[] | string;
    account_type?: BankAccountType;
    credit_limit?: number;
    statement_day?: number | null;
    payment_due_day?: number | null;
    cashback_rate_pct?: number;
    cashback_cap_monthly?: number;
    due_reminder_enabled?: boolean;
    due_reminder_days_before?: number;
    is_default?: boolean;
    initial_balance?: number | null;
  }) =>
    requestJson<{ data: BankAccountRecord[] }>('/api/bank-accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateBankAccount: (
    id: number,
    payload: {
      account_number?: string;
      migrate_transactions?: boolean;
      aliases?: string[] | string;
      account_holder?: string;
      default_prefix?: string;
      account_type?: BankAccountType;
      credit_limit?: number;
      statement_day?: number | null;
      payment_due_day?: number | null;
      cashback_rate_pct?: number;
      cashback_cap_monthly?: number;
      due_reminder_enabled?: boolean;
      due_reminder_days_before?: number;
      latest_balance?: number | null;
    },
  ) =>
    requestJson<{ data: BankAccountRecord[]; migrated_transactions?: number }>(`/api/bank-accounts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  setDefaultBankAccount: (id: number) =>
    requestJson<{ data: BankAccountRecord[] }>(`/api/bank-accounts/${id}/default`, { method: 'POST' }),
  deleteBankAccount: (id: number, deleteTransactions = false) =>
    requestJson<{ ok: boolean; data?: { ok: boolean; deleted_transactions: number } }>(
      `/api/bank-accounts/${id}${deleteTransactions ? '?delete_transactions=true' : ''}`,
      { method: 'DELETE' },
    ),

  getSettings: () => requestJson<{ data: AppSettingsWithOtter }>('/api/settings'),
  revealAiKey: () =>
    requestJson<{ ok: boolean; data: { ai_custom_api_key: string; catalog_api_key?: string } }>('/api/settings/reveal-ai-key'),
  revealTelegramWebhookSecret: () =>
    requestJson<{ ok: boolean; data: { telegram_webhook_secret: string } }>('/api/settings/reveal-telegram-webhook-secret'),
  resetSelectedData: (payload: {
    scopes: string[];
    reset_sequence: boolean;
    password?: string;
    passkey?: { challenge: string; credential: unknown };
  }) =>
    requestJson<{
      ok: boolean;
      data: { cleared_scopes: string[]; cleared_tables: string[]; reset_sequence: boolean };
    }>('/api/settings/reset-data', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSettings: (patch: Partial<AppSettingsWithOtter> & { expected_revision?: string }) =>
    requestJson<{ data: AppSettingsWithOtter }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  applyReportExcludeRules: (rules?: ReportExcludeRule[]) =>
    requestJson<{ ok: boolean; data: { matched: number; updated: number } }>(
      '/api/settings/report-exclude-apply',
      {
        method: 'POST',
        body: JSON.stringify(rules ? { rules } : {}),
      },
    ),

  rotateKeys: (target: 'api_key' | 'hmac' | 'both' | 'staff_token' | 'mcp_key') =>
    requestJson<{ data: AppSettingsWithOtter }>('/api/settings/rotate-keys', {
      method: 'POST',
      body: JSON.stringify({ target }),
    }),

  callMcpRpc: (rpcBody: Record<string, unknown>) =>
    requestJson<Record<string, unknown>>('/api/mcp', {
      method: 'POST',
      body: JSON.stringify(rpcBody),
    }),

  listMcpOauthSessions: () =>
    requestJson<{ data: McpOauthSessionRecord[] }>('/api/mcp/oauth/sessions'),

  revokeMcpOauthSession: (id: number) =>
    requestJson<{ ok: boolean; data: McpOauthSessionRecord[] }>(`/api/mcp/oauth/sessions/${id}`, {
      method: 'DELETE',
    }),

  listMcpOauthClients: () =>
    requestJson<{ data: McpOauthClientRecord[] }>('/api/mcp/oauth/clients'),

  createMcpOauthClient: (payload: {
    client_name: string;
    redirect_uris: string[];
    token_endpoint_auth_method: 'none' | 'client_secret_post' | 'client_secret_basic';
  }) =>
    requestJson<{ data: McpOauthClientRecord; client_secret?: string }>('/api/mcp/oauth/clients', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteMcpOauthClient: (clientId: string) =>
    requestJson<{ ok: boolean }>(`/api/mcp/oauth/clients/${encodeURIComponent(clientId)}`, {
      method: 'DELETE',
    }),

  autoBindEmailDomain: (payload: {
    domain: string;
    local_part?: string;
    catch_all?: boolean;
    worker_name?: string;
    api_token?: string;
    backup_forward_to?: string;
  }) =>
    requestJson<{
      data: {
        zone_id: string;
        zone_name: string;
        domain: string;
        email_address: string;
        worker_name: string;
        mode: 'catch_all' | 'created' | 'updated';
        dns_status: string;
        rule_id: string;
        settings: AppSettings;
      };
    }>('/api/email-routing/auto-bind', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listPaymentLinks: (status?: string) =>
    requestJson<{ data: PaymentLinkRecord[] }>(
      `/api/payment-links${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),

  createPaymentLink: (payload: {
    title: string;
    order_code?: string;
    customer_name?: string;
    expected_amount: number;
    discount?: number;
    items?: OrderLineItem[];
    bank_code: string;
    account_number: string;
    account_holder: string;
    expires_in_minutes?: number | null;
  }) =>
    requestJson<{ data: PaymentLinkRecord }>('/api/payment-links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelPaymentLink: (id: number) =>
    requestJson<{ data: PaymentLinkRecord }>(`/api/payment-links/${id}/cancel`, { method: 'POST' }),

  deletePaymentLink: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/payment-links/${id}`, { method: 'DELETE' }),

  saveHalftonePreset: (preset: HalftonePreset) =>
    requestJson<{ ok: boolean; preset: HalftonePreset; presets: HalftonePreset[] }>('/api/halftone/preset', {
      method: 'POST',
      body: JSON.stringify(preset),
    }),

  deleteHalftonePreset: (presetId: string) =>
    requestJson<{ ok: boolean; presets: HalftonePreset[] }>(`/api/halftone/preset/${encodeURIComponent(presetId)}`, {
      method: 'DELETE',
    }),

  getPublicPayLink: (slug: string) =>
    requestJson<{ data: PublicPaymentCheckout }>(`/api/public/pay/${encodeURIComponent(slug)}`),

  getPublicLegal: () =>
    requestJson<{ data: PublicLegalInfo }>('/api/public/legal'),

  getStaffFeed: (staffToken: string) =>
    requestJson<{
      data: {
        app_title: string;
        allowed_banks: string[];
        bank_accounts: BankAccountRecord[];
        transactions: TransactionRecord[];
      };
    }>('/api/staff/feed', {
      headers: { 'X-Staff-Token': staffToken },
    }),

  getCatalogItems: () =>
    requestJson<{
      data: {
        items: CatalogItem[];
        remote_count: number;
        preset_count: number;
        api_configured: boolean;
        catalog_mapping?: CatalogFieldMapping;
        source_error: string | null;
      };
    }>('/api/catalog/items'),

  testCatalogApi: (payload: {
    url?: string;
    api_key?: string;
    mapping?: Partial<CatalogFieldMapping>;
    raw_json?: string;
  }) =>
    requestJson<{
      data: {
        items: CatalogItem[];
        count: number;
        detected_array_paths: string[];
        sample_keys: string[];
        raw_sample: Record<string, unknown>[];
      };
    }>('/api/catalog/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  fetchLogoAsDataUrl: (url: string) =>
    requestJson<{
      data: {
        data_url: string;
      };
    }>('/api/settings/fetch-logo', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  testTelegram: () =>
    requestJson<{ data: { ok: boolean; description?: string } }>('/api/settings/test-telegram', {
      method: 'POST',
    }),

  getTelegramWebhookInfo: () =>
    requestJson<{
      data: {
        url: string;
        pending_update_count: number;
        last_error_date?: number;
        last_error_message?: string;
      } | null;
    }>('/api/telegram/webhook-info'),

  setupTelegramBot: () =>
    requestJson<{
      data: {
        ok: boolean;
        webhook_url: string;
        description?: string;
        info?: {
          url: string;
          pending_update_count: number;
          last_error_date?: number;
          last_error_message?: string;
        } | null;
      };
    }>('/api/telegram/setup-webhook', { method: 'POST' }),

  testAi: (payload?: {
    text?: string;
    sender?: string;
    subject?: string;
    draft_ai?: {
      ai_provider?: AiProviderMode;
      ai_model?: string;
      ai_custom_base_url?: string;
      ai_custom_api_key?: string;
      ai_custom_text_model?: string;
      ai_custom_vision_model?: string;
      ai_workers_fallback?: boolean;
      ai_fallback_telegram_notify?: boolean;
      ai_classifier_prompt?: string;
      ai_classifier_user_prompt?: string;
    };
  }) =>
    requestJson<{
      data: {
        ok: boolean;
        ai_bound: boolean;
        provider?: 'openai_compatible' | 'workers_ai' | 'workers_ai_fallback' | 'none';
        model: string;
        used_ai: boolean;
        ai_reason?: string;
        ai_error?: string;
        latency_ms?: number;
        endpoint_used?: string;
        parsed: ParsedTransactionResult;
      };
    }>('/api/settings/test-ai', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  fetchAiModels: (payload: { base_url: string; api_key?: string }) =>
    requestJson<{
      data: {
        models: string[];
        models_url: string;
      };
    }>('/api/settings/ai-models', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  simulateJson: (payload: {
    mode: 'email' | 'webhook';
    commit: boolean;
    from?: string;
    subject?: string;
    text?: string;
    html?: string;
    webhook_payload?: Record<string, unknown>;
  }) =>
    requestJson<{
      data: {
        status: string;
        message?: string;
        parsed?: ParsedTransactionResult;
        transaction?: TransactionRecord;
      };
    }>('/api/sandbox/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  simulateRawEml: (buffer: ArrayBuffer, commit: boolean) =>
    requestJson<{
      data: {
        status: string;
        message?: string;
        parsed?: ParsedTransactionResult;
        transaction?: TransactionRecord;
      };
    }>(`/api/sandbox/simulate?commit=${commit ? 'true' : 'false'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'message/rfc822' },
      body: buffer,
    }),

  getVapidPublicKey: () =>
    requestJson<{ data: { public_key: string } }>('/api/push/vapid-public-key'),

  subscribeWebPush: (subscription: PushSubscriptionJSON) =>
    requestJson<{ ok: boolean }>('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(subscription),
    }),

  unsubscribeWebPush: (endpoint: string) =>
    requestJson<{ ok: boolean; removed: boolean }>('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }),

  sendTestWebPush: () =>
    requestJson<{ data: { sent: number; failed: number; pruned: number } }>('/api/push/test', {
      method: 'POST',
    }),

  // ── Quản lý Vay / Nợ (Debts & Loans) ───────────────────────────────────────
  listDebts: (params?: { direction?: string; status?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.direction) qs.set('direction', params.direction);
    if (params?.status) qs.set('status', params.status);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<{ items: DebtRecord[]; summary: DebtSummary }>(`/api/debts${suffix}`);
  },

  exportDebtsCsvUrl: (params?: { direction?: string; status?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.direction) qs.set('direction', params.direction);
    if (params?.status) qs.set('status', params.status);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return `/api/debts/export.csv${suffix}`;
  },

  getDebt: (id: number) => requestJson<DebtRecord>(`/api/debts/${id}`),

  createDebt: (payload: CreateDebtInput) =>
    requestJson<DebtRecord>('/api/debts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDebt: (id: number, payload: UpdateDebtInput) =>
    requestJson<DebtRecord>(`/api/debts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteDebt: (id: number) =>
    requestJson<{ ok: boolean; id: number }>(`/api/debts/${id}`, {
      method: 'DELETE',
    }),

  addDebtPayment: (debtId: number, payload: CreateDebtPaymentInput) =>
    requestJson<DebtRecord>(`/api/debts/${debtId}/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteDebtPayment: (debtId: number, paymentId: number) =>
    requestJson<DebtRecord>(`/api/debts/${debtId}/payments/${paymentId}`, {
      method: 'DELETE',
    }),

  exportBackup: (includeSecrets = true) =>
    requestJson<{ data: FullBackupPayload }>(`/api/backup?include_secrets=${includeSecrets ? '1' : '0'}`),

  listS3Backups: () => requestJson<{ data: S3BackupItem[] }>('/api/backup/s3/list'),

  uploadS3Backup: (includeSecrets = true, password?: string) =>
    requestJson<{
      ok: boolean;
      data: { key: string; size: number; encrypted?: boolean; exported_at: string; counts: Record<string, number> };
    }>('/api/backup/s3/upload', {
      method: 'POST',
      body: JSON.stringify({ include_secrets: includeSecrets, password: password || undefined }),
    }),

  restoreS3Backup: (key: string, password?: string) =>
    requestJson<{ ok: boolean; data: RestoreBackupResult }>('/api/backup/s3/restore', {
      method: 'POST',
      body: JSON.stringify({ key, password: password || undefined }),
    }),

  restoreBackup: (backup: FullBackupPayload | Record<string, unknown>, password?: string) =>
    requestJson<{ ok: boolean; data: RestoreBackupResult }>('/api/restore', {
      method: 'POST',
      body: JSON.stringify({ backup, password: password || undefined }),
    }),

  validateBackup: (backup: FullBackupPayload | Record<string, unknown>) =>
    requestJson<{ ok: boolean; data: BackupValidationResult }>('/api/backup/validate', {
      method: 'POST',
      body: JSON.stringify({ backup }),
    }),

  listR2Backups: () => requestJson<{ data: S3BackupItem[] }>('/api/backup/r2/list'),

  uploadR2Backup: (includeSecrets = true, password?: string) =>
    requestJson<{
      ok: boolean;
      data: { key: string; size: number; encrypted?: boolean; exported_at: string; counts: Record<string, number> };
    }>('/api/backup/r2/upload', {
      method: 'POST',
      body: JSON.stringify({ include_secrets: includeSecrets, password: password || undefined }),
    }),

  restoreR2Backup: (key: string, password?: string) =>
    requestJson<{ ok: boolean; data: RestoreBackupResult }>('/api/backup/r2/restore', {
      method: 'POST',
      body: JSON.stringify({ key, password: password || undefined }),
    }),

  autoSetupR2Backup: (payload: { api_token: string; bucket?: string; prefix?: string }) =>
    requestJson<{
      ok: boolean;
      data: {
        account_id: string;
        account_name: string;
        endpoint: string;
        region: 'auto';
        bucket: string;
        prefix: string;
        access_key_id: string;
        has_secret: boolean;
        bucket_created: boolean;
        verified: boolean;
        warning?: string;
      };
    }>('/api/backup/r2/auto-setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyTransferReceipt: (payload: {
    image_data_url: string;
    expected_order_code?: string;
    expected_amount?: number;
  }) =>
    requestJson<{ data: ReceiptVerificationResult }>('/api/vision/verify-receipt', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  scanMenuImage: (image_data_url: string) =>
    requestJson<{ data: ScannedMenuResult }>('/api/vision/scan-menu', {
      method: 'POST',
      body: JSON.stringify({ image_data_url }),
    }),

  extractSavingsBook: (payload: { image_data_url: string; hint?: string }) =>
    requestJson<{ data: SavingsBookVisionExtraction }>('/api/vision/extract-savings-book', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  extractReceiptTransaction: (payload: { image_data_url: string; hint?: string }) =>
    requestJson<{
      data: {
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
      };
    }>('/api/vision/extract-receipt', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSystemVersion: (force = false) =>
    requestJson<{ data: SystemVersionStatus }>(
      force ? '/api/system/version?force=1' : '/api/system/version',
    ),

  getSystemDiagnostics: () =>
    requestJson<{ data: SystemDiagnosticsSnapshot }>('/api/system/diagnostics', {
      cache: 'no-store',
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(2500)
        : undefined,
    }),

  getParserConfig: () =>
    requestJson<{
      data: UniversalParserConfig;
      presets: Array<Partial<UniversalParserRule>>;
      owner_id: string;
      ai_status?: ParserAiStatus;
    }>('/api/parser/config'),

  saveParserConfig: (payload: Partial<UniversalParserConfig>) =>
    requestJson<{ data: UniversalParserConfig }>('/api/parser/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  createParserRule: (rule: Record<string, unknown>) =>
    requestJson<{ data: UniversalParserRule }>('/api/parser/rules', {
      method: 'POST',
      body: JSON.stringify(rule),
    }),

  updateParserRule: (id: string, rule: Record<string, unknown>) =>
    requestJson<{ data: UniversalParserRule }>(`/api/parser/rules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(rule),
    }),

  toggleParserRule: (id: string, enabled?: boolean) =>
    requestJson<{ data: UniversalParserRule }>(
      `/api/parser/rules/${encodeURIComponent(id)}/toggle`,
      {
        method: 'POST',
        body: JSON.stringify(enabled === undefined ? {} : { enabled }),
      },
    ),

  restoreParserRuleVersion: (id: string, version: number) =>
    requestJson<{ data: UniversalParserRule }>(
      `/api/parser/rules/${encodeURIComponent(id)}/restore-version`,
      {
        method: 'POST',
        body: JSON.stringify({ version }),
      },
    ),

  deleteParserRule: (id: string) =>
    requestJson<{ success: boolean }>(`/api/parser/rules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createParserSample: (sample: {
    name: string;
    source: string;
    sender?: string;
    rawMessage: string;
    expectedAmount?: number | null;
  }) =>
    requestJson<{ data: UniversalParserSample }>('/api/parser/samples', {
      method: 'POST',
      body: JSON.stringify(sample),
    }),

  deleteParserSample: (id: string) =>
    requestJson<{ success: boolean }>(`/api/parser/samples/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  testParser: (payload: {
    payload?: unknown;
    raw_message?: string;
    source?: string;
    sender?: string;
    subject?: string;
    ai_mode?: AiTestMode;
    use_ai?: boolean;
    draft_rule?: Record<string, unknown> | null;
    commit?: boolean;
  }) =>
    requestJson<{
      data: {
        status: string;
        message?: string;
        duplicate?: boolean;
        transaction?: TransactionRecord | null;
        engine: UniversalParserEngineResult;
        normalized?: UniversalParsedTransaction;
        legacy_parsed: ParsedTransactionResult;
        stages?: NotificationPipelineStages;
        ai_prompts?: {
          classifier_system: string;
          classifier_user: string;
          rule_generator: string;
        };
      };
    }>('/api/parser/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateParserRuleWithAi: (payload: {
    sample_text: string;
    source?: string;
    sender?: string;
    save?: boolean;
  }) =>
    requestJson<{ data: AiGeneratedRuleOutcome }>('/api/parser/ai-generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getParserLogs: (params?: { channel?: string; status?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.channel) qs.set('channel', params.channel);
    if (params?.status) qs.set('status', params.status);
    if (params?.limit) qs.set('limit', String(params.limit));
    const qStr = qs.toString();
    return requestJson<{ data: InboundEventRecord[] }>(
      qStr ? `/api/parser/logs?${qStr}` : '/api/parser/logs',
    );
  },

  listUsers: () =>
    requestJson<{ data: UserRecord[] }>('/api/users', { cache: 'no-store' }),

  createUser: (payload: {
    username: string;
    display_name?: string;
    email?: string | null;
    password: string;
    role: UserRole;
    permissions?: PermissionKey[];
    allowed_modules?: ToggleableModuleId[] | null;
    allowed_banks?: string[];
    is_active?: boolean;
  }) =>
    requestJson<{ ok: boolean; data: UserRecord }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (
    id: number,
    payload: {
      display_name?: string;
      email?: string | null;
      role?: UserRole;
      permissions?: PermissionKey[];
      allowed_modules?: ToggleableModuleId[] | null;
      allowed_banks?: string[];
      is_active?: boolean;
    },
  ) =>
    requestJson<{ ok: boolean; data: UserRecord }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteUser: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),

  resetUserPassword: (id: number, password: string) =>
    requestJson<{ ok: boolean }>(`/api/users/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  revokeUserSessions: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/users/${id}/revoke-sessions`, { method: 'POST' }),
};

async function staffRequestJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithRetry(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Staff-Token': token,
      ...(init?.headers || {}),
    },
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((payload as { error?: string }).error || `Lỗi ${res.status}`);
  }
  return payload as T;
}

export const staffApi = {
  getVapidPublicKey: (token: string) =>
    staffRequestJson<{ data: { public_key: string } }>('/api/push/vapid-public-key', token),

  subscribeWebPush: (token: string, subscription: PushSubscriptionJSON) =>
    staffRequestJson<{ ok: boolean }>('/api/push/subscribe', token, {
      method: 'POST',
      body: JSON.stringify(subscription),
    }),

  unsubscribeWebPush: (token: string, endpoint: string) =>
    staffRequestJson<{ ok: boolean; removed: boolean }>('/api/push/unsubscribe', token, {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }),

  verifyTransferReceipt: (
    token: string,
    payload: {
      image_data_url: string;
      expected_order_code?: string;
      expected_amount?: number;
    },
  ) =>
    staffRequestJson<{ data: ReceiptVerificationResult }>('/api/staff/verify-receipt', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
