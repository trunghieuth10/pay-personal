import { validateCronExpression } from '../shared/backup-schedule';
import { BUILD_BOOTSTRAP_ADMIN_PASSWORD_HASH } from './generated-bootstrap';
import { sanitizeAiPromptByKey, sanitizeReceiptScanPrompt } from '../shared/ai-prompts';
import { extractFilterRuleIdFromMessage, parseInboundFilterConfig, serializeInboundFilterConfig } from '../shared/inbound-filter';
import { normalizeTelegramMenuButtons, normalizeTelegramMenuColumns } from '../shared/telegram-menu';
import { findInvalidDomainTokens, parseAllowedDomains } from '../shared/allowed-domains';
import { normalizeFloatingQuickNav, normalizeFloatingQuickNavLayout, normalizeMobileQuickNav } from '../shared/mobile-quick-nav';
import { normalizeDashboardLayout } from '../shared/dashboard-layout';
import { parseCsvNumber, parseCsvTable } from '../shared/csv';
import { computeCreditCardSummary, isCreditCardRepaymentText } from '../shared/credit-cards';
import { normalizeReportExcludeRules, shouldAutoExcludeFromReport } from '../shared/report-exclude';
import { matchWalletForTransaction } from '../shared/wallets';
import { listActiveWallets } from './wallets-db';
import { DEFAULT_CHART_IMAGE_SCALE, normalizeChartImageScale } from '../shared/report-charts';
import { generateDisplayCode } from '../shared/display-code';
import { NEWLY_TOGGLEABLE_MODULE_IDS, normalizeEnabledModules } from '../shared/modules';
import { normalizeSidebarLayout } from '../shared/sidebar-layout';
import { autoMapStatementHeaders, parseStatementDate, parseStatementMoney } from '../shared/statement';
import type {
  AccountBalanceSummary,
  AdminAuthMethod,
  AdminPasswordSource,
  AdminSessionRecord,
  AiProviderMode,
  AppSettings,
  ReportExcludeRule,
  BankAccountRecord,
  KnownAccountOption,
  BillSeqMode,
  CatalogItem,
  CreateDebtInput,
  CreateDebtPaymentInput,
  CreditCardInstallmentPaymentRecord,
  CreditCardInstallmentRecord,
  DashboardSummary,
  DebtDirection,
  DebtPaymentRecord,
  DebtRecord,
  DebtStatus,
  DebtSummary,
  FullBackupPayload,
  RestoreBackupResult,
  UpdateDebtInput,
  HalftonePreset,
  InboundEventRecord,
  McpOauthClientRecord,
  McpToolGroupId,
  OrderLineItem,
  ParseMethod,
  PaymentLinkRecord,
  PaymentLinkStatus,
  PublicPaymentCheckout,
  TransactionDirection,
  TransactionRecord,
  TransactionTagRecord,
  UniversalParserConfig,
  WebhookDeliveryRecord,
  WebhookRule,
} from '../shared/types';
import {
  DEFAULT_UNIVERSAL_PARSER_CONFIG,
  parseUniversalParserConfigJson,
} from '../shared/universal-parser';
import { DEFAULT_AUTHORIZED_EMAIL_SENDERS, findBank } from '../shared/banks';
import { matchSavedBankAccount, normalizeAccountNumber, parseAccountAliases } from '../shared/vietqr';
import { sanitizeHalftonePreset } from '../shared/halftone';
import {
  DEFAULT_CATALOG_MAPPING,
  DEFAULT_RECEIPT_STYLE,
  normalizeCatalogPayload,
  sanitizeBillPrefix,
  sanitizeCatalogMapping,
  sanitizeReceiptLogoDataUrl,
  sanitizeReceiptStyle,
} from '../shared/catalog';
import {
  generateRandomSecret,
  hashPasswordPbkdf2,
  sha256Hex,
  timingSafeEqualStr,
  verifyPasswordPbkdf2,
} from './crypto';
import { assertAllowedWebhookUrl } from './dispatcher';
import type { Env } from './env';
import {
  isMaskedSecretPlaceholder,
  maskSecretPreview,
  resolveOpenAiEndpoints,
  resolveOriginBoundSecret,
  resolveSubmittedAiApiKey,
} from './openai-compat';

export function redactSettingsForClient(settings: AppSettings): AppSettings {
  return {
    ...settings,
    ai_custom_has_key: Boolean(settings.ai_custom_api_key),
    ai_custom_api_key: maskSecretPreview(settings.ai_custom_api_key),
    catalog_api_key: maskSecretPreview(settings.catalog_api_key),
    telegram_bot_token: maskSecretPreview(settings.telegram_bot_token),
    telegram_webhook_has_secret: Boolean(settings.telegram_webhook_secret),
    telegram_webhook_secret: '',
    backup_s3_has_secret: Boolean(settings.backup_s3_secret_key),
    backup_s3_secret_key: maskSecretPreview(settings.backup_s3_secret_key),
    backup_auto_has_password: Boolean(settings.backup_auto_password),
    backup_auto_password: maskSecretPreview(settings.backup_auto_password),
  };
}

const initializedDbs = new WeakSet<object>();
const ftsAvailableDbs = new WeakSet<object>();

export const TX_SUMMARY_COLUMNS =
  'id, tx_code, order_id, reference_code, amount, bank_code, bank_name, account_number, sender_name, transaction_type, transaction_date, description, note, balance_after, parse_method, source, webhook_status, exclude_from_report, wallet_id, category_id, created_at';

const CACHE_TTL_MS = 5000;
const SETTINGS_CACHE_TTL_MS = 5_000;
const DOMAIN_LOCK_CACHE_TTL_MS = 30_000;
const KNOWN_ACCOUNTS_CACHE_TTL_MS = 30_000;
const settingsCache = new WeakMap<object, Map<string, { value: AppSettings; expiresAt: number }>>();
const domainLockCache = new WeakMap<object, { value: { domain_lock_enabled: boolean; allowed_domains: string[] }; expiresAt: number }>();
const publicBrandingCache = new WeakMap<object, { value: { appTitle: string; logoUrl: string }; expiresAt: number }>();
const secretsCache = new WeakMap<object, Map<string, { value: RuntimeSecrets; expiresAt: number }>>();
const universalParserCache = new WeakMap<object, { value: UniversalParserConfig; expiresAt: number }>();
const bankAccountsCache = new WeakMap<object, { value: BankAccountRecord[]; expiresAt: number }>();
const knownAccountsCache = new WeakMap<object, { value: KnownAccountOption[]; expiresAt: number }>();
const dashboardCache = new WeakMap<object, { value: DashboardSummary; expiresAt: number }>();

function getEnvSignature(env: Env): string {
  return `${env.ADMIN_PASSWORD || ''}|${env.SESSION_SECRET || ''}|${env.INGEST_SECRET || ''}`;
}

/** Invalidate cached bank accounts list for a D1 instance after mutation. */
export function invalidateBankAccountsCache(db: D1Database): void {
  const dbKey = db as unknown as object;
  bankAccountsCache.delete(dbKey);
  knownAccountsCache.delete(dbKey);
  dashboardCache.delete(dbKey);
}

/** Invalidate short-lived dashboard and known-account caches after transaction mutations. */
export function invalidateTransactionCaches(db: D1Database): void {
  const dbKey = db as unknown as object;
  knownAccountsCache.delete(dbKey);
  dashboardCache.delete(dbKey);
}

/** Invalidate in-isolate micro-caches for settings and runtime secrets on a D1 instance. */
export function invalidateSettingsCache(db: D1Database): void {
  const dbKey = db as unknown as object;
  settingsCache.delete(dbKey);
  domainLockCache.delete(dbKey);
  publicBrandingCache.delete(dbKey);
  secretsCache.delete(dbKey);
  universalParserCache.delete(dbKey);
  bankAccountsCache.delete(dbKey);
  knownAccountsCache.delete(dbKey);
  dashboardCache.delete(dbKey);
}

/** Whether FTS5 full-text search is active on the given D1 instance. */
export function isFtsAvailable(db: D1Database): boolean {
  return ftsAvailableDbs.has(db as unknown as object);
}

const BOOTSTRAP_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS inbound_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL,
    external_event_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    sender TEXT,
    recipient TEXT,
    subject TEXT,
    preview TEXT,
    payload_json TEXT,
    error_message TEXT,
    transaction_id INTEGER,
    received_at TEXT NOT NULL,
    processed_at TEXT,
    UNIQUE(channel, external_event_id)
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT,
    reference_code TEXT,
    amount INTEGER NOT NULL,
    bank_code TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_number TEXT,
    sender_name TEXT,
    transaction_type TEXT NOT NULL DEFAULT 'credit',
    transaction_date TEXT NOT NULL,
    description TEXT,
    balance_after INTEGER,
    source TEXT NOT NULL DEFAULT 'email',
    webhook_status TEXT NOT NULL DEFAULT 'pending',
    exclude_from_report INTEGER NOT NULL DEFAULT 0,
    image_data_url TEXT,
    raw_data TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS webhooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    http_method TEXT NOT NULL DEFAULT 'POST',
    payload_format TEXT NOT NULL DEFAULT 'sepay',
    auth_type TEXT NOT NULL DEFAULT 'hmac',
    secret_key TEXT,
    api_key TEXT,
    extra_headers TEXT,
    custom_template TEXT,
    filter_type TEXT NOT NULL DEFAULT 'credit',
    filter_banks TEXT NOT NULL DEFAULT '[]',
    filter_account TEXT,
    code_prefixes TEXT NOT NULL DEFAULT '[]',
    only_with_code INTEGER NOT NULL DEFAULT 0,
    min_amount INTEGER NOT NULL DEFAULT 0,
    require_sepay_ack INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER,
    webhook_id INTEGER NOT NULL,
    webhook_name TEXT NOT NULL,
    url TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    request_headers_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    response_code INTEGER,
    response_body TEXT,
    response_time_ms INTEGER,
    error_code TEXT,
    error_message TEXT,
    attempt_number INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT NOT NULL,
    last_attempt_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bank_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bank_code TEXT NOT NULL,
    bank_bin TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    account_holder TEXT NOT NULL,
    default_prefix TEXT NOT NULL DEFAULT 'DH',
    aliases_json TEXT NOT NULL DEFAULT '[]',
    account_type TEXT NOT NULL DEFAULT 'bank',
    credit_limit INTEGER NOT NULL DEFAULT 0,
    statement_day INTEGER,
    payment_due_day INTEGER,
    last_due_notified_cycle TEXT,
    cashback_rate_pct REAL NOT NULL DEFAULT 0,
    cashback_cap_monthly INTEGER NOT NULL DEFAULT 0,
    due_reminder_enabled INTEGER NOT NULL DEFAULT 0,
    due_reminder_days_before INTEGER NOT NULL DEFAULT 3,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS auth_rate_limits (
    ip TEXT PRIMARY KEY,
    fail_count INTEGER NOT NULL DEFAULT 0,
    window_start INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS payment_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    order_code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    customer_name TEXT,
    expected_amount INTEGER NOT NULL DEFAULT 0,
    paid_amount INTEGER NOT NULL DEFAULT 0,
    discount INTEGER NOT NULL DEFAULT 0,
    items_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending',
    bank_code TEXT NOT NULL,
    bank_bin TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    account_number TEXT NOT NULL,
    account_holder TEXT NOT NULL,
    matched_tx_id INTEGER,
    expires_at TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payment_links_order_code ON payment_links(order_code)`,
  `CREATE INDEX IF NOT EXISTS idx_payment_links_status ON payment_links(status)`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
    client_id TEXT PRIMARY KEY,
    client_secret_hash TEXT,
    client_name TEXT NOT NULL,
    redirect_uris_json TEXT NOT NULL,
    token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
    code_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    client_name TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    scope TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    resource TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    access_token_hash TEXT NOT NULL UNIQUE,
    refresh_token_hash TEXT UNIQUE,
    previous_refresh_token_hash TEXT,
    client_id TEXT NOT NULL,
    client_name TEXT NOT NULL,
    scope TEXT NOT NULL,
    resource TEXT,
    expires_at TEXT NOT NULL,
    refresh_expires_at TEXT,
    last_used_at TEXT,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_oauth_codes_expires ON mcp_oauth_codes(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_active ON mcp_oauth_tokens(revoked_at, expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_client_active ON mcp_oauth_tokens(client_id, revoked_at, expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_prev_rt ON mcp_oauth_tokens(previous_refresh_token_hash) WHERE previous_refresh_token_hash IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS admin_passkeys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rp_id TEXT NOT NULL,
  name TEXT NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
)`,
  `CREATE TABLE IF NOT EXISTS passkey_challenges (
  challenge TEXT PRIMARY KEY,
  origin TEXT NOT NULL,
  purpose TEXT NOT NULL,
  session_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS idx_passkey_challenges_expiry ON passkey_challenges(expires_at)`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL UNIQUE,
    session_token_hash TEXT NOT NULL UNIQUE,
    auth_method TEXT NOT NULL DEFAULT 'password',
    user_email TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_admin_sessions_active ON admin_sessions(revoked_at, expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_admin_sessions_lookup ON admin_sessions(revoked_at, expires_at, last_used_at DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_order_id ON transactions(order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_type_date_id ON transactions(transaction_type, transaction_date DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_bank_type_date ON transactions(bank_code, transaction_type, transaction_date DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_acc_date ON transactions(bank_code, account_number, transaction_date DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_acc_bal_date ON transactions(bank_code, account_number, transaction_date DESC, id DESC) WHERE balance_after IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_date_cover ON transactions(transaction_date, transaction_type, bank_code, account_number, amount)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_wh_status ON transactions(webhook_status)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_dedupe_v2 ON transactions(bank_code, transaction_type, amount, order_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_ref ON transactions(reference_code) WHERE reference_code IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_inbound_events_tx ON inbound_events(transaction_id) WHERE transaction_id IS NOT NULL`,
  `CREATE TRIGGER IF NOT EXISTS trg_inbound_unlink_tx AFTER DELETE ON transactions BEGIN
    UPDATE inbound_events SET transaction_id = NULL, status = 'skipped',
      error_message = 'Giao dịch liên kết đã bị xóa', processed_at = NULL
    WHERE transaction_id = OLD.id;
  END`,
  `CREATE INDEX IF NOT EXISTS idx_inbound_events_received_at ON inbound_events(received_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_inbound_events_status_id ON inbound_events(status, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_inbound_events_channel_status_id ON inbound_events(channel, status, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_deliveries_tx ON webhook_deliveries(transaction_id, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_deliveries_retry ON webhook_deliveries(status, next_attempt_at)`,
  `CREATE INDEX IF NOT EXISTS idx_deliveries_created ON webhook_deliveries(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_payment_links_pending_expires ON payment_links(expires_at) WHERE status = 'pending' AND expires_at IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_window ON auth_rate_limits(window_start)`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    session_id TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    last_used_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_push_subs_role ON push_subscriptions(role)`,
  `CREATE INDEX IF NOT EXISTS idx_push_subs_session ON push_subscriptions(session_id) WHERE session_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    key_prefix TEXT NOT NULL,
    scopes_json TEXT NOT NULL DEFAULT '[]',
    allowed_banks_json TEXT NOT NULL DEFAULT '[]',
    order_prefixes_json TEXT NOT NULL DEFAULT '[]',
    allowed_origins_json TEXT NOT NULL DEFAULT '[]',
    allow_sensitive INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    last_used_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_api_keys_active ON api_keys(is_active, id DESC)`,
  `CREATE TABLE IF NOT EXISTS transaction_tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    color TEXT NOT NULL DEFAULT '#2563eb',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS transaction_tag_links (
    transaction_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (transaction_id, tag_id),
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES transaction_tags(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tag_links_tag ON transaction_tag_links(tag_id, transaction_id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_tag_links_tx ON transaction_tag_links(transaction_id)`,
  `CREATE TABLE IF NOT EXISTS telegram_qr_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL,
    message_id INTEGER NOT NULL,
    payment_link_id INTEGER,
    order_code TEXT NOT NULL,
    expected_amount INTEGER NOT NULL DEFAULT 0,
    ttl_minutes INTEGER NOT NULL DEFAULT 10,
    status TEXT NOT NULL DEFAULT 'pending',
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tg_qr_pending ON telegram_qr_sessions(status, expires_at)`,
  `CREATE TABLE IF NOT EXISTS debts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    direction TEXT NOT NULL CHECK (direction IN ('lend', 'borrow')),
    counterparty_name TEXT NOT NULL,
    counterparty_phone TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    principal_amount REAL NOT NULL CHECK (principal_amount > 0),
    paid_amount REAL NOT NULL DEFAULT 0,
    interest_rate REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partial', 'settled', 'cancelled')),
    started_at TEXT NOT NULL,
    due_date TEXT,
    settled_at TEXT,
    linked_transaction_id INTEGER,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_debts_dir_status ON debts(direction, status, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_debts_due ON debts(due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_debts_counterparty ON debts(counterparty_name)`,
  `CREATE TABLE IF NOT EXISTS debt_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    debt_id INTEGER NOT NULL,
    amount REAL NOT NULL CHECK (amount > 0),
    paid_at TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    linked_transaction_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (debt_id) REFERENCES debts(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_debt_payments_debt ON debt_payments(debt_id, paid_at DESC, id DESC)`,
  `CREATE TABLE IF NOT EXISTS tx_global_stats (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    total_count INTEGER NOT NULL DEFAULT 0,
    wh_success_count INTEGER NOT NULL DEFAULT 0,
    wh_failed_count INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TRIGGER IF NOT EXISTS trg_tx_stats_ai AFTER INSERT ON transactions BEGIN
    INSERT OR IGNORE INTO tx_global_stats (id, total_count, wh_success_count, wh_failed_count) VALUES (1, 0, 0, 0);
    UPDATE tx_global_stats
    SET total_count = total_count + 1,
        wh_success_count = wh_success_count + CASE WHEN NEW.webhook_status = 'success' THEN 1 ELSE 0 END,
        wh_failed_count = wh_failed_count + CASE WHEN NEW.webhook_status IN ('failed', 'dead', 'partial') THEN 1 ELSE 0 END
    WHERE id = 1;
  END`,
  `CREATE TRIGGER IF NOT EXISTS trg_tx_stats_ad AFTER DELETE ON transactions BEGIN
    UPDATE tx_global_stats
    SET total_count = MAX(0, total_count - 1),
        wh_success_count = MAX(0, wh_success_count - CASE WHEN OLD.webhook_status = 'success' THEN 1 ELSE 0 END),
        wh_failed_count = MAX(0, wh_failed_count - CASE WHEN OLD.webhook_status IN ('failed', 'dead', 'partial') THEN 1 ELSE 0 END)
    WHERE id = 1;
  END`,
  `CREATE TRIGGER IF NOT EXISTS trg_tx_stats_au_wh AFTER UPDATE OF webhook_status ON transactions
  WHEN OLD.webhook_status IS NOT NEW.webhook_status BEGIN
    UPDATE tx_global_stats
    SET wh_success_count = MAX(0, wh_success_count
          - CASE WHEN OLD.webhook_status = 'success' THEN 1 ELSE 0 END
          + CASE WHEN NEW.webhook_status = 'success' THEN 1 ELSE 0 END),
        wh_failed_count = MAX(0, wh_failed_count
          - CASE WHEN OLD.webhook_status IN ('failed', 'dead', 'partial') THEN 1 ELSE 0 END
          + CASE WHEN NEW.webhook_status IN ('failed', 'dead', 'partial') THEN 1 ELSE 0 END)
    WHERE id = 1;
  END`,
  `CREATE TABLE IF NOT EXISTS account_balance_snapshots (
    bank_code TEXT NOT NULL,
    account_number TEXT NOT NULL,
    bank_name TEXT,
    last_tx_at TEXT,
    latest_balance REAL,
    latest_balance_at TEXT,
    latest_balance_tx_id INTEGER,
    PRIMARY KEY (bank_code, account_number)
  )`,
  `CREATE TRIGGER IF NOT EXISTS trg_acc_bal_snap_ai AFTER INSERT ON transactions BEGIN
    INSERT INTO account_balance_snapshots (
      bank_code, account_number, bank_name, last_tx_at, latest_balance, latest_balance_at, latest_balance_tx_id
    ) VALUES (
      COALESCE(NEW.bank_code, ''),
      COALESCE(NEW.account_number, ''),
      NEW.bank_name,
      NEW.transaction_date,
      NEW.balance_after,
      CASE WHEN NEW.balance_after IS NOT NULL THEN NEW.transaction_date ELSE NULL END,
      CASE WHEN NEW.balance_after IS NOT NULL THEN NEW.id ELSE NULL END
    )
    ON CONFLICT(bank_code, account_number) DO UPDATE SET
      bank_name = COALESCE(excluded.bank_name, account_balance_snapshots.bank_name),
      last_tx_at = CASE
        WHEN account_balance_snapshots.last_tx_at IS NULL OR excluded.last_tx_at > account_balance_snapshots.last_tx_at
        THEN excluded.last_tx_at
        ELSE account_balance_snapshots.last_tx_at
      END,
      latest_balance = CASE
        WHEN excluded.latest_balance IS NOT NULL AND (
          account_balance_snapshots.latest_balance_at IS NULL
          OR excluded.latest_balance_at > account_balance_snapshots.latest_balance_at
          OR (excluded.latest_balance_at = account_balance_snapshots.latest_balance_at AND excluded.latest_balance_tx_id >= COALESCE(account_balance_snapshots.latest_balance_tx_id, 0))
        )
        THEN excluded.latest_balance
        ELSE account_balance_snapshots.latest_balance
      END,
      latest_balance_at = CASE
        WHEN excluded.latest_balance IS NOT NULL AND (
          account_balance_snapshots.latest_balance_at IS NULL
          OR excluded.latest_balance_at > account_balance_snapshots.latest_balance_at
          OR (excluded.latest_balance_at = account_balance_snapshots.latest_balance_at AND excluded.latest_balance_tx_id >= COALESCE(account_balance_snapshots.latest_balance_tx_id, 0))
        )
        THEN excluded.latest_balance_at
        ELSE account_balance_snapshots.latest_balance_at
      END,
      latest_balance_tx_id = CASE
        WHEN excluded.latest_balance IS NOT NULL AND (
          account_balance_snapshots.latest_balance_at IS NULL
          OR excluded.latest_balance_at > account_balance_snapshots.latest_balance_at
          OR (excluded.latest_balance_at = account_balance_snapshots.latest_balance_at AND excluded.latest_balance_tx_id >= COALESCE(account_balance_snapshots.latest_balance_tx_id, 0))
        )
        THEN excluded.latest_balance_tx_id
        ELSE account_balance_snapshots.latest_balance_tx_id
      END;
  END`,
  `CREATE TRIGGER IF NOT EXISTS trg_acc_bal_snap_ad AFTER DELETE ON transactions BEGIN
    DELETE FROM account_balance_snapshots
    WHERE bank_code = COALESCE(OLD.bank_code, '') AND account_number = COALESCE(OLD.account_number, '');
    INSERT INTO account_balance_snapshots (
      bank_code, account_number, bank_name, last_tx_at, latest_balance, latest_balance_at, latest_balance_tx_id
    )
    SELECT
      COALESCE(t.bank_code, ''),
      COALESCE(t.account_number, ''),
      COALESCE(
        (SELECT b.bank_name FROM transactions b WHERE b.bank_code = OLD.bank_code AND b.account_number IS OLD.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
        t.bank_name
      ),
      t.transaction_date,
      (SELECT b.balance_after FROM transactions b WHERE b.bank_code = OLD.bank_code AND b.account_number IS OLD.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
      (SELECT b.transaction_date FROM transactions b WHERE b.bank_code = OLD.bank_code AND b.account_number IS OLD.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
      (SELECT b.id FROM transactions b WHERE b.bank_code = OLD.bank_code AND b.account_number IS OLD.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1)
    FROM transactions t
    WHERE t.bank_code = OLD.bank_code AND t.account_number IS OLD.account_number
    ORDER BY t.transaction_date DESC, t.id DESC
    LIMIT 1;
  END`,
  `CREATE TRIGGER IF NOT EXISTS trg_acc_bal_snap_au AFTER UPDATE OF bank_code, account_number, bank_name, balance_after, transaction_date ON transactions BEGIN
    DELETE FROM account_balance_snapshots
    WHERE bank_code = COALESCE(OLD.bank_code, '') AND account_number = COALESCE(OLD.account_number, '');
    DELETE FROM account_balance_snapshots
    WHERE bank_code = COALESCE(NEW.bank_code, '') AND account_number = COALESCE(NEW.account_number, '');
    INSERT OR REPLACE INTO account_balance_snapshots (
      bank_code, account_number, bank_name, last_tx_at, latest_balance, latest_balance_at, latest_balance_tx_id
    )
    SELECT
      COALESCE(t.bank_code, ''),
      COALESCE(t.account_number, ''),
      COALESCE(
        (SELECT b.bank_name FROM transactions b WHERE b.bank_code = OLD.bank_code AND b.account_number IS OLD.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
        t.bank_name
      ),
      t.transaction_date,
      (SELECT b.balance_after FROM transactions b WHERE b.bank_code = OLD.bank_code AND b.account_number IS OLD.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
      (SELECT b.transaction_date FROM transactions b WHERE b.bank_code = OLD.bank_code AND b.account_number IS OLD.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
      (SELECT b.id FROM transactions b WHERE b.bank_code = OLD.bank_code AND b.account_number IS OLD.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1)
    FROM transactions t
    WHERE t.bank_code = OLD.bank_code AND t.account_number IS OLD.account_number
    ORDER BY t.transaction_date DESC, t.id DESC
    LIMIT 1;
    INSERT OR REPLACE INTO account_balance_snapshots (
      bank_code, account_number, bank_name, last_tx_at, latest_balance, latest_balance_at, latest_balance_tx_id
    )
    SELECT
      COALESCE(t.bank_code, ''),
      COALESCE(t.account_number, ''),
      COALESCE(
        (SELECT b.bank_name FROM transactions b WHERE b.bank_code = NEW.bank_code AND b.account_number IS NEW.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
        t.bank_name
      ),
      t.transaction_date,
      (SELECT b.balance_after FROM transactions b WHERE b.bank_code = NEW.bank_code AND b.account_number IS NEW.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
      (SELECT b.transaction_date FROM transactions b WHERE b.bank_code = NEW.bank_code AND b.account_number IS NEW.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1),
      (SELECT b.id FROM transactions b WHERE b.bank_code = NEW.bank_code AND b.account_number IS NEW.account_number AND b.balance_after IS NOT NULL ORDER BY b.transaction_date DESC, b.id DESC LIMIT 1)
    FROM transactions t
    WHERE t.bank_code = NEW.bank_code AND t.account_number IS NEW.account_number
    ORDER BY t.transaction_date DESC, t.id DESC
    LIMIT 1;
  END`,
];

const FTS_BOOTSTRAP_STATEMENTS = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS transactions_fts USING fts5(
    order_id,
    reference_code,
    account_number,
    sender_name,
    description,
    content='transactions',
    content_rowid='id',
    tokenize='unicode61 remove_diacritics 2'
  )`,
  `CREATE TRIGGER IF NOT EXISTS trg_transactions_fts_ai AFTER INSERT ON transactions BEGIN
    INSERT INTO transactions_fts(rowid, order_id, reference_code, account_number, sender_name, description)
    VALUES (NEW.id, NEW.order_id, NEW.reference_code, NEW.account_number, NEW.sender_name, NEW.description);
  END`,
  `CREATE TRIGGER IF NOT EXISTS trg_transactions_fts_ad AFTER DELETE ON transactions BEGIN
    INSERT INTO transactions_fts(transactions_fts, rowid, order_id, reference_code, account_number, sender_name, description)
    VALUES ('delete', OLD.id, OLD.order_id, OLD.reference_code, OLD.account_number, OLD.sender_name, OLD.description);
  END`,
  `CREATE TRIGGER IF NOT EXISTS trg_transactions_fts_au AFTER UPDATE OF order_id, reference_code, account_number, sender_name, description ON transactions BEGIN
    INSERT INTO transactions_fts(transactions_fts, rowid, order_id, reference_code, account_number, sender_name, description)
    VALUES ('delete', OLD.id, OLD.order_id, OLD.reference_code, OLD.account_number, OLD.sender_name, OLD.description);
    INSERT INTO transactions_fts(rowid, order_id, reference_code, account_number, sender_name, description)
    VALUES (NEW.id, NEW.order_id, NEW.reference_code, NEW.account_number, NEW.sender_name, NEW.description);
  END`,
];

const LOGIN_WINDOW_SEC = 15 * 60;
const LOGIN_MAX_FAILS = 8;

export async function checkLoginRateLimit(
  db: D1Database,
  ip: string,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  await ensureSchema(db);
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare('SELECT fail_count, window_start FROM auth_rate_limits WHERE ip = ?')
    .bind(ip)
    .first<{ fail_count: number; window_start: number }>();
  if (!row) return { allowed: true, retryAfterSec: 0 };
  const elapsed = nowSec - Number(row.window_start || 0);
  if (elapsed >= LOGIN_WINDOW_SEC) return { allowed: true, retryAfterSec: 0 };
  if (Number(row.fail_count || 0) >= LOGIN_MAX_FAILS) {
    return { allowed: false, retryAfterSec: Math.max(1, LOGIN_WINDOW_SEC - elapsed) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export async function recordLoginFailure(db: D1Database, ip: string): Promise<void> {
  await ensureSchema(db);
  const nowSec = Math.floor(Date.now() / 1000);
  await db
    .prepare(
      `INSERT INTO auth_rate_limits (ip, fail_count, window_start)
       VALUES (?, 1, ?)
       ON CONFLICT(ip) DO UPDATE SET
         fail_count = CASE
           WHEN excluded.window_start - auth_rate_limits.window_start >= ? THEN 1
           ELSE auth_rate_limits.fail_count + 1
         END,
         window_start = CASE
           WHEN excluded.window_start - auth_rate_limits.window_start >= ? THEN excluded.window_start
           ELSE auth_rate_limits.window_start
         END`,
    )
    .bind(ip, nowSec, LOGIN_WINDOW_SEC, LOGIN_WINDOW_SEC)
    .run();

  await db
    .prepare('DELETE FROM auth_rate_limits WHERE window_start < ?')
    .bind(nowSec - LOGIN_WINDOW_SEC * 2)
    .run();
}

export async function consumeLoginAttempt(
  db: D1Database,
  ip: string,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  return consumeActionRateLimit(db, ip, LOGIN_MAX_FAILS, LOGIN_WINDOW_SEC);
}

export async function clearLoginFailures(db: D1Database, ip: string): Promise<void> {
  await ensureSchema(db);
  await db.prepare('DELETE FROM auth_rate_limits WHERE ip = ?').bind(ip).run();
}

export async function consumeSingleUseGuard(
  db: D1Database,
  key: string,
  purpose: string,
  ttlMs: number,
): Promise<boolean> {
  await ensureSchema(db);
  const now = Date.now();
  await db.prepare('DELETE FROM passkey_challenges WHERE expires_at <= ?').bind(now).run();
  const res = await db
    .prepare(
      `INSERT INTO passkey_challenges (challenge, origin, purpose, session_id, expires_at)
       VALUES (?, 'mfa', ?, '', ?)
       ON CONFLICT(challenge) DO NOTHING`,
    )
    .bind(key, purpose, now + Math.max(1000, ttlMs))
    .run();
  return res.meta.changes === 1;
}

/**
 * Atomic fixed-window request counter using `auth_rate_limits` for non-login sensitive endpoints
 * (e.g., AI Vision quota or push subscription churn protection).
 */
export async function consumeActionRateLimit(
  db: D1Database,
  bucketKey: string,
  maxCount: number,
  windowSec: number,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  await ensureSchema(db);
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare(
      `INSERT INTO auth_rate_limits (ip, fail_count, window_start)
       VALUES (?, 1, ?)
       ON CONFLICT(ip) DO UPDATE SET
         fail_count = CASE
           WHEN excluded.window_start - auth_rate_limits.window_start >= ? THEN 1
           ELSE auth_rate_limits.fail_count + 1
         END,
         window_start = CASE
           WHEN excluded.window_start - auth_rate_limits.window_start >= ? THEN excluded.window_start
           ELSE auth_rate_limits.window_start
         END
       RETURNING fail_count, window_start`,
    )
    .bind(bucketKey, nowSec, windowSec, windowSec)
    .first<{ fail_count: number; window_start: number }>();

  const count = Number(row?.fail_count || 1);
  const windowStart = Number(row?.window_start || nowSec);
  if (count > maxCount) {
    const elapsed = Math.max(0, nowSec - windowStart);
    return { allowed: false, retryAfterSec: Math.max(1, windowSec - elapsed) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function extractErrorChain(error: unknown): { name?: string; message: string; cause?: string; stack?: string } {
  if (error instanceof Error) {
    const causes: string[] = [];
    let current: unknown = error.cause;
    for (let depth = 0; depth < 3 && current != null; depth++) {
      if (typeof current === 'string') {
        if (current) causes.push(current);
        break;
      }
      if (current instanceof Error) {
        if (current.message) causes.push(current.message);
        current = current.cause;
      } else {
        causes.push(String(current));
        break;
      }
    }
    return {
      name: error.name || 'Error',
      message: (error.message || '').slice(0, 500),
      ...(causes.length > 0 ? { cause: causes.join(' <- ').slice(0, 500) } : {}),
      ...(error.stack ? { stack: error.stack.slice(0, 2000) } : {}),
    };
  }
  return { message: String(error ?? 'Unknown error').slice(0, 500) };
}

export function classifyDatabaseError(error: unknown): string {
  const { message, cause } = extractErrorChain(error);
  const combined = cause ? `${message} ${cause}` : message;
  if (/no such column|has no column named/i.test(combined)) return 'missing_column';
  if (/no such table/i.test(combined)) return 'missing_table';
  if (/duplicate column/i.test(combined)) return 'duplicate_column';
  if (/read.only|SQLITE_READONLY/i.test(combined)) return 'read_only';
  if (/timed?\s*out|deadline|duration limit/i.test(combined)) return 'timeout';
  if (/overloaded|SQLITE_BUSY|database is locked|temporarily unavailable/i.test(combined)) return 'unavailable';
  if (/quota|limit exceeded|too many/i.test(combined)) return 'limit';
  if (/different request|IoContext|canceled|cancelled/i.test(combined)) return 'io_context';
  if (/D1_[A-Z_]*ERROR|SQLITE_/i.test(combined)) return 'd1_error';
  return 'unknown';
}

export function formatErrorForLog(error: unknown): Record<string, unknown> {
  const chain = extractErrorChain(error);
  const tagged = error && typeof error === 'object' ? (error as Record<string, unknown>) : undefined;
  return {
    ...chain,
    ...(typeof tagged?.bootstrapStage === 'string' ? { stage: tagged.bootstrapStage } : {}),
    category: typeof tagged?.bootstrapCategory === 'string' ? tagged.bootstrapCategory : classifyDatabaseError(error),
  };
}

export async function ensureSchema(db: D1Database): Promise<void> {
  const dbKey = db as unknown as object;
  if (initializedDbs.has(dbKey)) return;
  await runEnsureSchema(db, dbKey);
}

const SCHEMA_BOOTSTRAP_VERSION = '2026-12-20-v4';

async function runEnsureSchema(db: D1Database, dbKey: object): Promise<void> {
  if (initializedDbs.has(dbKey)) return;

  // Fast-path on cold start: if this D1 database already ran the current schema bootstrap,
  // complete initialization in a single query instead of ~40 sequential DDL/PRAGMA round-trips.
  try {
    const fastCheck = await db
      .prepare("SELECT key, value FROM settings WHERE key IN ('db_schema_version', 'fts_v1_ready')")
      .all<{ key: string; value: string }>();
    const meta = new Map((fastCheck.results || []).map((r) => [String(r.key), String(r.value || '')]));
    if (meta.get('db_schema_version') === SCHEMA_BOOTSTRAP_VERSION) {
      if (meta.get('fts_v1_ready') === '1') {
        ftsAvailableDbs.add(dbKey);
      }
      initializedDbs.add(dbKey);
      return;
    }
  } catch {
    // Fresh DB where settings table does not exist yet — proceed with full bootstrap.
  }

  // Ensure older mcp_oauth_tokens tables have previous_refresh_token_hash before creating idx_mcp_oauth_tokens_prev_rt
  const oauthInfo = await db.prepare('PRAGMA table_info(mcp_oauth_tokens)').all<{ name: string }>();
  if (oauthInfo.results.length > 0 && !oauthInfo.results.some((r) => String(r.name) === 'previous_refresh_token_hash')) {
    await db.prepare('ALTER TABLE mcp_oauth_tokens ADD COLUMN previous_refresh_token_hash TEXT').run();
  }

  await db.batch(BOOTSTRAP_STATEMENTS.map((sql) => db.prepare(sql)));

  let ftsOk = false;
  try {
    await db.batch(FTS_BOOTSTRAP_STATEMENTS.map((sql) => db.prepare(sql)));
    ftsOk = true;
    ftsAvailableDbs.add(dbKey);
  } catch {
    // Exotic SQLite shim lacking FTS5: fall back to escaped LIKE transparently
    ftsOk = false;
  }

  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS credit_card_installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      total_amount INTEGER NOT NULL,
      total_months INTEGER NOT NULL,
      monthly_amount INTEGER NOT NULL,
      paid_months INTEGER NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      interest_rate_pct REAL NOT NULL DEFAULT 0,
      fee_amount INTEGER NOT NULL DEFAULT 0,
      total_payable INTEGER NOT NULL DEFAULT 0,
      purchase_date TEXT NOT NULL DEFAULT '',
      converted_date TEXT NOT NULL DEFAULT '',
      origin_transaction_id INTEGER,
      refund_transaction_id INTEGER,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_cc_installments_card ON credit_card_installments(card_id, status)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      direction TEXT NOT NULL DEFAULT 'debit' CHECK (direction IN ('debit', 'credit', 'both')),
      icon TEXT NOT NULL DEFAULT 'folder',
      color TEXT NOT NULL DEFAULT '#16a34a',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_categories_parent_sort ON categories(parent_id, sort_order, id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS category_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      keyword TEXT NOT NULL,
      direction TEXT NOT NULL DEFAULT 'both' CHECK (direction IN ('debit', 'credit', 'both')),
      match_mode TEXT NOT NULL DEFAULT 'priority' CHECK (match_mode IN ('priority', 'fallback')),
      priority INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_category_rules_active ON category_rules(is_active, match_mode, priority DESC, id ASC)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS category_budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month_key TEXT NOT NULL,
      category_id INTEGER NOT NULL DEFAULT 0,
      amount INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE(month_key, category_id)
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_category_budgets_month ON category_budgets(month_key)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS credit_card_installment_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL,
      installment_no INTEGER NOT NULL,
      due_date TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL,
      transaction_id INTEGER,
      status TEXT NOT NULL DEFAULT 'paid',
      paid_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      UNIQUE(plan_id, installment_no)
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_cc_inst_payments_plan ON credit_card_installment_payments(plan_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_cc_inst_payments_tx ON credit_card_installment_payments(transaction_id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS savings_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_code TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      book_name TEXT NOT NULL,
      account_number TEXT NOT NULL DEFAULT '',
      principal INTEGER NOT NULL,
      interest_rate_pct REAL NOT NULL DEFAULT 0,
      term_months INTEGER NOT NULL DEFAULT 6,
      open_date TEXT NOT NULL,
      maturity_date TEXT,
      rollover_mode TEXT NOT NULL DEFAULT 'principal_and_interest',
      interest_payment_mode TEXT NOT NULL DEFAULT 'end_of_term',
      status TEXT NOT NULL DEFAULT 'active',
      settled_at TEXT,
      settled_amount INTEGER,
      early_withdrawal_rate_pct REAL NOT NULL DEFAULT 0.1,
      reminder_enabled INTEGER NOT NULL DEFAULT 1,
      reminder_days_before INTEGER NOT NULL DEFAULT 3,
      last_maturity_notified_date TEXT,
      linked_open_tx_id INTEGER,
      linked_interest_tx_id INTEGER,
      linked_settle_tx_id INTEGER,
      note TEXT NOT NULL DEFAULT '',
      image_data_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_savings_books_status_maturity ON savings_books (status, maturity_date)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      wallet_type TEXT NOT NULL DEFAULT 'cash',
      provider_code TEXT NOT NULL DEFAULT 'CASH',
      account_ref TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'VND',
      initial_balance INTEGER NOT NULL DEFAULT 0,
      color TEXT NOT NULL DEFAULT '#10b981',
      is_default INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_wallets_type_archived ON wallets (is_archived, wallet_type)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS wallet_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_kind TEXT NOT NULL,
      from_id INTEGER NOT NULL,
      from_label TEXT NOT NULL,
      to_kind TEXT NOT NULL,
      to_id INTEGER NOT NULL,
      to_label TEXT NOT NULL,
      amount INTEGER NOT NULL,
      fee INTEGER NOT NULL DEFAULT 0,
      transfer_date TEXT NOT NULL,
      debit_tx_id INTEGER,
      credit_tx_id INTEGER,
      fee_tx_id INTEGER,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_wallet_transfers_date ON wallet_transfers (transfer_date DESC, id DESC)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS precious_price_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      asset_type TEXT NOT NULL DEFAULT 'gold',
      source_kind TEXT NOT NULL DEFAULT 'builtin',
      url TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      config_json TEXT NOT NULL DEFAULT '{}',
      last_status TEXT,
      last_error TEXT,
      last_fetched_at TEXT,
      created_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS precious_quotes (
      code TEXT PRIMARY KEY,
      asset_type TEXT NOT NULL,
      name TEXT NOT NULL,
      unit TEXT NOT NULL,
      buy_price REAL NOT NULL DEFAULT 0,
      sell_price REAL NOT NULL DEFAULT 0,
      change_buy REAL NOT NULL DEFAULT 0,
      change_sell REAL NOT NULL DEFAULT 0,
      source_name TEXT NOT NULL,
      source_code TEXT,
      sync_status TEXT NOT NULL DEFAULT 'ok',
      sync_error TEXT,
      is_manual INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS precious_holdings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_type TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'buy',
      quote_code TEXT NOT NULL,
      brand_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      unit_price REAL NOT NULL,
      total_amount REAL NOT NULL,
      trade_date TEXT NOT NULL,
      note TEXT,
      image_data_url TEXT,
      linked_transaction_id INTEGER,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_precious_holdings_type_date ON precious_holdings (asset_type, trade_date DESC, id DESC)'),
  ]);

  // Batch all column-inspection PRAGMAs in a single D1 round-trip
  const [bankAccInfo, txInfo, sbInfo, pqInfo, phInfo, inboundInfo, paymentLinksInfo, ccInstInfo, ftsFlagRes, statsRowRes, modulesMigRes] =
    await db.batch([
      db.prepare('PRAGMA table_info(bank_accounts)'),
      db.prepare('PRAGMA table_info(transactions)'),
      db.prepare('PRAGMA table_info(savings_books)'),
      db.prepare('PRAGMA table_info(precious_quotes)'),
      db.prepare('PRAGMA table_info(precious_holdings)'),
      db.prepare('PRAGMA table_info(inbound_events)'),
      db.prepare('PRAGMA table_info(payment_links)'),
      db.prepare('PRAGMA table_info(credit_card_installments)'),
      db.prepare("SELECT value FROM settings WHERE key = 'fts_v1_ready'"),
      db.prepare('SELECT id FROM tx_global_stats WHERE id = 1'),
      db.prepare("SELECT key, value FROM settings WHERE key IN ('enabled_modules', 'modules_v2_migrated')"),
    ]);

  const alterStmts: D1PreparedStatement[] = [];
  const colSet = (res: D1Result<unknown>) =>
    new Set(((res.results || []) as Array<{ name?: unknown }>).map((r) => String(r.name || '')));

  if ((bankAccInfo.results || []).length > 0) {
    const baCols = colSet(bankAccInfo);
    if (!baCols.has('aliases_json')) alterStmts.push(db.prepare("ALTER TABLE bank_accounts ADD COLUMN aliases_json TEXT NOT NULL DEFAULT '[]'"));
    if (!baCols.has('account_type')) alterStmts.push(db.prepare("ALTER TABLE bank_accounts ADD COLUMN account_type TEXT NOT NULL DEFAULT 'bank'"));
    if (!baCols.has('credit_limit')) alterStmts.push(db.prepare('ALTER TABLE bank_accounts ADD COLUMN credit_limit INTEGER NOT NULL DEFAULT 0'));
    if (!baCols.has('statement_day')) alterStmts.push(db.prepare('ALTER TABLE bank_accounts ADD COLUMN statement_day INTEGER'));
    if (!baCols.has('payment_due_day')) alterStmts.push(db.prepare('ALTER TABLE bank_accounts ADD COLUMN payment_due_day INTEGER'));
    if (!baCols.has('last_due_notified_cycle')) alterStmts.push(db.prepare('ALTER TABLE bank_accounts ADD COLUMN last_due_notified_cycle TEXT'));
    if (!baCols.has('cashback_rate_pct')) alterStmts.push(db.prepare('ALTER TABLE bank_accounts ADD COLUMN cashback_rate_pct REAL NOT NULL DEFAULT 0'));
    if (!baCols.has('cashback_cap_monthly')) alterStmts.push(db.prepare('ALTER TABLE bank_accounts ADD COLUMN cashback_cap_monthly INTEGER NOT NULL DEFAULT 0'));
    if (!baCols.has('due_reminder_enabled')) alterStmts.push(db.prepare('ALTER TABLE bank_accounts ADD COLUMN due_reminder_enabled INTEGER NOT NULL DEFAULT 0'));
    if (!baCols.has('due_reminder_days_before')) alterStmts.push(db.prepare('ALTER TABLE bank_accounts ADD COLUMN due_reminder_days_before INTEGER NOT NULL DEFAULT 3'));
  }

  if ((txInfo.results || []).length > 0) {
    const txCols = colSet(txInfo);
    if (!txCols.has('wallet_id')) alterStmts.push(db.prepare('ALTER TABLE transactions ADD COLUMN wallet_id INTEGER'));
    if (!txCols.has('category_id')) alterStmts.push(db.prepare('ALTER TABLE transactions ADD COLUMN category_id INTEGER'));
    if (!txCols.has('exclude_from_report')) alterStmts.push(db.prepare('ALTER TABLE transactions ADD COLUMN exclude_from_report INTEGER NOT NULL DEFAULT 0'));
    if (!txCols.has('note')) alterStmts.push(db.prepare('ALTER TABLE transactions ADD COLUMN note TEXT'));
    if (!txCols.has('parse_method')) alterStmts.push(db.prepare('ALTER TABLE transactions ADD COLUMN parse_method TEXT'));
    if (!txCols.has('tx_code')) alterStmts.push(db.prepare('ALTER TABLE transactions ADD COLUMN tx_code TEXT'));
    if (!txCols.has('image_data_url')) alterStmts.push(db.prepare('ALTER TABLE transactions ADD COLUMN image_data_url TEXT'));
  }

  if ((sbInfo.results || []).length > 0) {
    const sbCols = colSet(sbInfo);
    if (!sbCols.has('interest_payment_mode')) alterStmts.push(db.prepare("ALTER TABLE savings_books ADD COLUMN interest_payment_mode TEXT NOT NULL DEFAULT 'end_of_term'"));
    if (!sbCols.has('linked_open_tx_id')) alterStmts.push(db.prepare('ALTER TABLE savings_books ADD COLUMN linked_open_tx_id INTEGER'));
    if (!sbCols.has('linked_interest_tx_id')) alterStmts.push(db.prepare('ALTER TABLE savings_books ADD COLUMN linked_interest_tx_id INTEGER'));
    if (!sbCols.has('linked_settle_tx_id')) alterStmts.push(db.prepare('ALTER TABLE savings_books ADD COLUMN linked_settle_tx_id INTEGER'));
    if (!sbCols.has('image_data_url')) alterStmts.push(db.prepare('ALTER TABLE savings_books ADD COLUMN image_data_url TEXT'));
  }

  if ((pqInfo.results || []).length > 0) {
    const pqCols = colSet(pqInfo);
    if (!pqCols.has('source_code')) alterStmts.push(db.prepare('ALTER TABLE precious_quotes ADD COLUMN source_code TEXT'));
    if (!pqCols.has('sync_status')) alterStmts.push(db.prepare("ALTER TABLE precious_quotes ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'ok'"));
    if (!pqCols.has('sync_error')) alterStmts.push(db.prepare('ALTER TABLE precious_quotes ADD COLUMN sync_error TEXT'));
  }

  if ((ccInstInfo.results || []).length > 0) {
    const ccCols = colSet(ccInstInfo);
    if (!ccCols.has('interest_rate_pct')) alterStmts.push(db.prepare('ALTER TABLE credit_card_installments ADD COLUMN interest_rate_pct REAL NOT NULL DEFAULT 0'));
    if (!ccCols.has('fee_amount')) alterStmts.push(db.prepare('ALTER TABLE credit_card_installments ADD COLUMN fee_amount INTEGER NOT NULL DEFAULT 0'));
    if (!ccCols.has('total_payable')) alterStmts.push(db.prepare('ALTER TABLE credit_card_installments ADD COLUMN total_payable INTEGER NOT NULL DEFAULT 0'));
    if (!ccCols.has('purchase_date')) alterStmts.push(db.prepare("ALTER TABLE credit_card_installments ADD COLUMN purchase_date TEXT NOT NULL DEFAULT ''"));
    if (!ccCols.has('converted_date')) alterStmts.push(db.prepare("ALTER TABLE credit_card_installments ADD COLUMN converted_date TEXT NOT NULL DEFAULT ''"));
    if (!ccCols.has('origin_transaction_id')) alterStmts.push(db.prepare('ALTER TABLE credit_card_installments ADD COLUMN origin_transaction_id INTEGER'));
    if (!ccCols.has('refund_transaction_id')) alterStmts.push(db.prepare('ALTER TABLE credit_card_installments ADD COLUMN refund_transaction_id INTEGER'));
  }

  if ((phInfo.results || []).length > 0) {
    const phCols = colSet(phInfo);
    if (!phCols.has('image_data_url')) alterStmts.push(db.prepare('ALTER TABLE precious_holdings ADD COLUMN image_data_url TEXT'));
    if (!phCols.has('linked_transaction_id')) alterStmts.push(db.prepare('ALTER TABLE precious_holdings ADD COLUMN linked_transaction_id INTEGER'));
    if (!phCols.has('is_hidden')) alterStmts.push(db.prepare('ALTER TABLE precious_holdings ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0'));
  }

  if ((inboundInfo.results || []).length > 0) {
    const inbCols = colSet(inboundInfo);
    if (!inbCols.has('parse_method')) alterStmts.push(db.prepare('ALTER TABLE inbound_events ADD COLUMN parse_method TEXT'));
  }

  if ((paymentLinksInfo.results || []).length > 0) {
    const plCols = colSet(paymentLinksInfo);
    if (!plCols.has('discount')) alterStmts.push(db.prepare('ALTER TABLE payment_links ADD COLUMN discount INTEGER NOT NULL DEFAULT 0'));
    if (!plCols.has('items_json')) alterStmts.push(db.prepare("ALTER TABLE payment_links ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]'"));
  }

  alterStmts.push(
    db.prepare('CREATE INDEX IF NOT EXISTS idx_transactions_wallet_id ON transactions (wallet_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_transactions_category_id ON transactions (category_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_transactions_tx_code ON transactions (tx_code)'),
    db.prepare('DROP INDEX IF EXISTS idx_transactions_bank_code'),
    db.prepare('DELETE FROM account_balance_snapshots'),
    db.prepare(
      `INSERT OR REPLACE INTO account_balance_snapshots (
         bank_code, account_number, bank_name, last_tx_at, latest_balance, latest_balance_at, latest_balance_tx_id
       )
       WITH latest_tx AS (
         SELECT COALESCE(bank_code, '') AS bank_code, COALESCE(account_number, '') AS account_number,
           bank_name, transaction_date AS last_tx_at,
           ROW_NUMBER() OVER (PARTITION BY COALESCE(bank_code, ''), COALESCE(account_number, '') ORDER BY transaction_date DESC, id DESC) AS rn
         FROM transactions
       ),
       latest_bal AS (
         SELECT COALESCE(bank_code, '') AS bank_code, COALESCE(account_number, '') AS account_number,
           bank_name, balance_after, transaction_date AS latest_balance_at, id AS latest_balance_tx_id,
           ROW_NUMBER() OVER (PARTITION BY COALESCE(bank_code, ''), COALESCE(account_number, '') ORDER BY transaction_date DESC, id DESC) AS rn
         FROM transactions
         WHERE balance_after IS NOT NULL
       )
       SELECT
         t.bank_code,
         t.account_number,
         COALESCE(b.bank_name, t.bank_name),
         t.last_tx_at,
         b.balance_after,
         b.latest_balance_at,
         b.latest_balance_tx_id
       FROM latest_tx t
       LEFT JOIN latest_bal b ON b.bank_code = t.bank_code AND b.account_number = t.account_number AND b.rn = 1
       WHERE t.rn = 1`,
    ),
  );

  const ftsReady = String((ftsFlagRes.results[0] as { value?: string } | undefined)?.value || '') === '1';
  const hasStatsRow = statsRowRes.results.length > 0;
  const nowIso = new Date().toISOString();

  if (!hasStatsRow) {
    alterStmts.push(
      db.prepare(
        `INSERT OR IGNORE INTO tx_global_stats (id, total_count, wh_success_count, wh_failed_count)
         SELECT 1, COUNT(*),
           COALESCE(SUM(CASE WHEN webhook_status = 'success' THEN 1 ELSE 0 END), 0),
           COALESCE(SUM(CASE WHEN webhook_status IN ('failed', 'dead', 'partial') THEN 1 ELSE 0 END), 0)
         FROM transactions`,
      ),
    );
  }
  if (ftsOk && !ftsReady) {
    alterStmts.push(
      db.prepare("INSERT INTO transactions_fts(transactions_fts) VALUES('rebuild')"),
      db
        .prepare(
          `INSERT INTO settings (key, value, updated_at) VALUES ('fts_v1_ready', '1', ?)
           ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`,
        )
        .bind(nowIso),
    );
  }
  // One-time migration for existing DBs upgrading from 8 toggleable modules -> 14:
  // preserve user's existing off-toggles while enabling the 6 newly-toggleable core tabs.
  const modRows = new Map(
    ((modulesMigRes.results || []) as Array<{ key?: unknown; value?: unknown }>).map((r) => [
      String(r.key || ''),
      String(r.value || ''),
    ]),
  );
  if (modRows.get('modules_v2_migrated') !== '1') {
    const rawEnabled = modRows.get('enabled_modules');
    if (rawEnabled && rawEnabled.trim()) {
      const merged = normalizeEnabledModules([
        ...normalizeEnabledModules(rawEnabled),
        ...NEWLY_TOGGLEABLE_MODULE_IDS,
      ]);
      alterStmts.push(
        db
          .prepare(
            `INSERT INTO settings (key, value, updated_at) VALUES ('enabled_modules', ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          )
          .bind(JSON.stringify(merged), nowIso),
      );
      invalidateSettingsCache(db);
    }
    alterStmts.push(
      db
        .prepare(
          `INSERT INTO settings (key, value, updated_at) VALUES ('modules_v2_migrated', '1', ?)
           ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`,
        )
        .bind(nowIso),
    );
  }

  alterStmts.push(
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES ('db_schema_version', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .bind(SCHEMA_BOOTSTRAP_VERSION, nowIso),
  );

  await db.batch(alterStmts);

  initializedDbs.add(dbKey);
}

function parseOrderItems(raw: unknown): OrderLineItem[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  }
  return list
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const name = String(obj.name || '').trim().slice(0, 120);
      const qty = Math.max(1, Math.min(9999, Math.floor(Number(obj.qty) || 1)));
      const price = Math.max(0, Math.round(Number(obj.price) || 0));
      if (!name) return null;
      return { name, qty, price };
    })
    .filter((v): v is OrderLineItem => v !== null)
    .slice(0, 100);
}

function parseHalftonePresets(raw: unknown): HalftonePreset[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  }
  return list
    .map((p) => sanitizeHalftonePreset(p))
    .filter((p): p is HalftonePreset => p !== null)
    .slice(0, 20);
}

function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObjectArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapWebhookRow(row: Record<string, unknown>): WebhookRule {
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    url: String(row.url || ''),
    http_method: String(row.http_method || 'POST'),
    payload_format: (row.payload_format as WebhookRule['payload_format']) || 'sepay',
    auth_type: (row.auth_type as WebhookRule['auth_type']) || 'hmac',
    secret_key: row.secret_key ? String(row.secret_key) : null,
    api_key: row.api_key ? String(row.api_key) : null,
    extra_headers: row.extra_headers ? String(row.extra_headers) : null,
    custom_template: row.custom_template ? String(row.custom_template) : null,
    filter_type: (row.filter_type as WebhookRule['filter_type']) || 'credit',
    filter_banks: parseJsonArray(row.filter_banks),
    filter_account: row.filter_account ? String(row.filter_account) : null,
    code_prefixes: parseJsonArray(row.code_prefixes),
    only_with_code: Boolean(Number(row.only_with_code)),
    min_amount: Number(row.min_amount || 0),
    require_sepay_ack: Boolean(Number(row.require_sepay_ack)),
    is_active: Boolean(Number(row.is_active)),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

function mapTransactionRow(row: Record<string, unknown>): TransactionRecord {
  return {
    id: Number(row.id),
    tx_code: row.tx_code ? String(row.tx_code) : null,
    order_id: row.order_id ? String(row.order_id) : null,
    reference_code: row.reference_code ? String(row.reference_code) : null,
    amount: Number(row.amount || 0),
    bank_code: String(row.bank_code || 'OTHER'),
    bank_name: String(row.bank_name || 'Ngân hàng'),
    account_number: row.account_number ? String(row.account_number) : null,
    sender_name: row.sender_name ? String(row.sender_name) : null,
    transaction_type: row.transaction_type === 'debit' ? 'debit' : 'credit',
    transaction_date: String(row.transaction_date || ''),
    description: row.description ? String(row.description) : null,
    note: row.note ? String(row.note) : null,
    balance_after: row.balance_after !== null && row.balance_after !== undefined ? Number(row.balance_after) : null,
    parse_method: row.parse_method ? (String(row.parse_method) as ParseMethod) : null,
    source: String(row.source || 'email'),
    webhook_status: String(row.webhook_status || 'pending'),
    exclude_from_report: Boolean(Number(row.exclude_from_report || 0)),
    wallet_id: row.wallet_id !== null && row.wallet_id !== undefined ? Number(row.wallet_id) : null,
    category_id: row.category_id !== null && row.category_id !== undefined ? Number(row.category_id) : null,
    image_data_url: row.image_data_url ? String(row.image_data_url) : null,
    raw_data: row.raw_data ? String(row.raw_data) : null,
    created_at: String(row.created_at || ''),
  };
}

function mapDeliveryRow(row: Record<string, unknown>): WebhookDeliveryRecord {
  return {
    id: Number(row.id),
    transaction_id: row.transaction_id !== null && row.transaction_id !== undefined ? Number(row.transaction_id) : null,
    webhook_id: Number(row.webhook_id),
    webhook_name: String(row.webhook_name || ''),
    url: String(row.url || ''),
    payload_json: String(row.payload_json || '{}'),
    request_headers_json: row.request_headers_json ? String(row.request_headers_json) : null,
    status: (row.status as WebhookDeliveryRecord['status']) || 'pending',
    response_code: row.response_code !== null && row.response_code !== undefined ? Number(row.response_code) : null,
    response_body: row.response_body ? String(row.response_body) : null,
    response_time_ms: row.response_time_ms !== null && row.response_time_ms !== undefined ? Number(row.response_time_ms) : null,
    error_code: row.error_code ? String(row.error_code) : null,
    error_message: row.error_message ? String(row.error_message) : null,
    attempt_number: Number(row.attempt_number || 0),
    next_attempt_at: String(row.next_attempt_at || ''),
    last_attempt_at: row.last_attempt_at ? String(row.last_attempt_at) : null,
    created_at: String(row.created_at || ''),
  };
}

export async function getOrCreateInternalSessionSecret(db: D1Database): Promise<string> {
  await ensureSchema(db);
  const existing = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind('internal_session_secret')
    .first<string>('value');
  if (existing && existing.trim()) return existing.trim();

  const generated = generateRandomSecret('sess_', 32);
  const now = new Date().toISOString();
  await db
    .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('internal_session_secret', generated, now)
    .run();
  const stored = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind('internal_session_secret')
    .first<string>('value');
  return stored?.trim() || generated;
}

export interface RuntimeSecrets {
  adminPassword: string;
  adminPasswordHash: string | null;
  passwordSource: AdminPasswordSource;
  sessionSecret: string;
  adminPasswordGenerated: boolean;
  adminPasswordClaimed: boolean;
}

const VALID_MCP_TOOL_GROUPS = new Set<McpToolGroupId>(['ledger', 'pos_qr', 'studio', 'ops']);
const ADMIN_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmailItems(raw: unknown): { valid: string[]; invalid: string[] } {
  const list = Array.isArray(raw)
    ? raw.map((item) => String(item))
    : typeof raw === 'string'
      ? raw.split(/[\s,;]+/)
      : [];
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const item of list) {
    const clean = item.trim().toLowerCase();
    if (!clean) continue;
    if (!ADMIN_EMAIL_REGEX.test(clean)) {
      invalid.push(clean);
      continue;
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      valid.push(clean);
    }
  }
  return { valid, invalid };
}

async function readOrCreateSetting(db: D1Database, key: string, create: () => string): Promise<string> {
  const existing = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<string>('value');
  if (existing && existing.trim()) return existing.trim();
  const created = create();
  const now = new Date().toISOString();
  await db
    .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
    .bind(key, created, now)
    .run();
  const stored = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<string>('value');
  return stored?.trim() || created;
}

export async function markGeneratedAdminPasswordClaimed(db: D1Database): Promise<void> {
  await ensureSchema(db);
  await db
    .prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
    .bind('generated_admin_password_claimed', 'true', new Date().toISOString())
    .run();
  invalidateSettingsCache(db);
}

/** Admin password and session key: env -> custom PBKDF2 hash -> generated once in D1. */
export async function resolveRuntimeSecrets(db: D1Database, env: Env): Promise<RuntimeSecrets> {
  await ensureSchema(db);
  const dbKey = db as unknown as object;
  const envSig = getEnvSignature(env);
  const nowMs = Date.now();
  const cachedByEnv = secretsCache.get(dbKey);
  const cachedEntry = cachedByEnv?.get(envSig);
  if (cachedEntry && nowMs < cachedEntry.expiresAt) {
    return cachedEntry.value;
  }

  const envAdmin = env.ADMIN_PASSWORD?.trim() || '';
  const envSession = env.SESSION_SECRET?.trim() || '';

  const { results } = await db
    .prepare(
      `SELECT key, value FROM settings WHERE key IN (
        'internal_session_secret',
        'admin_password_hash',
        'generated_admin_password',
        'generated_admin_password_claimed'
      )`,
    )
    .all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const r of results) map.set(r.key, r.value);

  let baseSecret = envSession || map.get('internal_session_secret')?.trim() || '';
  if (!baseSecret) {
    baseSecret = await getOrCreateInternalSessionSecret(db);
  }

  let resolved: RuntimeSecrets;
  if (envAdmin) {
    const passDigest = await sha256Hex(`admin-pass-bind:${envAdmin}`);
    resolved = {
      adminPassword: envAdmin,
      adminPasswordHash: null,
      passwordSource: 'env',
      sessionSecret: `${baseSecret}:${passDigest}`,
      adminPasswordGenerated: false,
      adminPasswordClaimed: false,
    };
  } else {
    const customHash = map.get('admin_password_hash')?.trim() || '';
    if (customHash) {
      const passDigest = await sha256Hex(`admin-pass-bind:${customHash}`);
      resolved = {
        adminPassword: '__custom_hash__',
        adminPasswordHash: customHash,
        passwordSource: 'custom',
        sessionSecret: `${baseSecret}:${passDigest}`,
        adminPasswordGenerated: false,
        adminPasswordClaimed: true,
      };
    } else {
      let adminPassword = map.get('generated_admin_password')?.trim() || '';
      const existedBefore = Boolean(adminPassword);
      if (!adminPassword && BUILD_BOOTSTRAP_ADMIN_PASSWORD_HASH) {
        const nowIso = new Date().toISOString();
        await db.batch([
          db
            .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
            .bind('admin_password_hash', BUILD_BOOTSTRAP_ADMIN_PASSWORD_HASH, nowIso),
          db
            .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
            .bind('generated_admin_password_claimed', 'true', nowIso),
        ]);
        const seededRow = await db
          .prepare("SELECT value FROM settings WHERE key = 'admin_password_hash'")
          .first<{ value: string }>();
        const seededHash = seededRow?.value?.trim() || BUILD_BOOTSTRAP_ADMIN_PASSWORD_HASH;
        const passDigest = await sha256Hex(`admin-pass-bind:${seededHash}`);
        resolved = {
          adminPassword: '__custom_hash__',
          adminPasswordHash: seededHash,
          passwordSource: 'custom',
          sessionSecret: `${baseSecret}:${passDigest}`,
          adminPasswordGenerated: false,
          adminPasswordClaimed: true,
        };
        let mapForDb = cachedByEnv;
        if (!mapForDb) {
          mapForDb = new Map();
          secretsCache.set(dbKey, mapForDb);
        }
        mapForDb.set(envSig, { value: resolved, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
        return resolved;
      }
      if (!adminPassword) {
        adminPassword = await readOrCreateSetting(db, 'generated_admin_password', () =>
          generateRandomSecret('pp_', 12),
        );
        console.warn(
          '[Finmark] Generated bootstrap admin password in D1 settings (key: generated_admin_password). View via Cloudflare Workers Logs / wrangler tail or D1 Console, or set ADMIN_PASSWORD secret.',
        );
      }
      let isClaimed = map.get('generated_admin_password_claimed') === 'true';
      if (existedBefore && !isClaimed) {
        const priorActivity = await db
          .prepare(
            `SELECT (
              EXISTS(SELECT 1 FROM admin_sessions LIMIT 1) OR
              EXISTS(SELECT 1 FROM bank_accounts LIMIT 1) OR
              EXISTS(SELECT 1 FROM transactions LIMIT 1) OR
              EXISTS(SELECT 1 FROM payment_links LIMIT 1) OR
              EXISTS(SELECT 1 FROM webhooks LIMIT 1) OR
              EXISTS(SELECT 1 FROM inbound_events LIMIT 1) OR
              EXISTS(SELECT 1 FROM mcp_oauth_tokens LIMIT 1) OR
              EXISTS(SELECT 1 FROM settings WHERE (key = 'shop_name' AND value != '') OR (key = 'google_auth_enabled' AND value = 'true') LIMIT 1)
            ) AS active`,
          )
          .first<{ active: number }>();
        if (Number(priorActivity?.active || 0) === 1) {
          await db
            .prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
            .bind('generated_admin_password_claimed', 'true', new Date().toISOString())
            .run();
          isClaimed = true;
        }
      }
      const passDigest = await sha256Hex(`admin-pass-bind:${adminPassword}`);
      resolved = {
        adminPassword,
        adminPasswordHash: null,
        passwordSource: 'generated',
        sessionSecret: `${baseSecret}:${passDigest}`,
        adminPasswordGenerated: true,
        adminPasswordClaimed: isClaimed,
      };
    }
  }

  let mapForDb = cachedByEnv;
  if (!mapForDb) {
    mapForDb = new Map();
    secretsCache.set(dbKey, mapForDb);
  }
  mapForDb.set(envSig, { value: resolved, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
  return resolved;
}

export async function verifyAdminPasswordInput(
  supplied: string,
  secrets: RuntimeSecrets,
): Promise<boolean> {
  if (typeof supplied !== 'string' || !supplied) return false;
  if (secrets.passwordSource === 'custom' && secrets.adminPasswordHash) {
    return verifyPasswordPbkdf2(supplied, secrets.adminPasswordHash);
  }
  if (!secrets.adminPassword || secrets.adminPassword === '__custom_hash__') {
    return false;
  }
  return timingSafeEqualStr(supplied, secrets.adminPassword);
}

export async function updateCustomAdminPassword(
  db: D1Database,
  env: Env,
  newPassword: string,
): Promise<void> {
  await ensureSchema(db);
  if (env.ADMIN_PASSWORD?.trim()) {
    throw new Error('Mật khẩu quản trị đang được khoá bởi biến môi trường ADMIN_PASSWORD');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
    throw new Error('Mật khẩu mới phải có độ dài từ 8 đến 128 ký tự');
  }
  const hash = await hashPasswordPbkdf2(newPassword);
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
      .bind('admin_password_hash', hash, now),
    db
      .prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
      .bind('generated_admin_password_claimed', 'true', now),
    db.prepare('DELETE FROM settings WHERE key = ?').bind('generated_admin_password'),
  ]);
  invalidateSettingsCache(db);
}

export function resolveAllowedAdminEmails(settings: AppSettings, env: Env): string[] {
  const fromSettings = normalizeEmailItems(settings.admin_allowed_emails).valid;
  const fromEnv = normalizeEmailItems(env.ADMIN_ALLOWED_EMAILS || '').valid;
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const email of [...fromSettings, ...fromEnv]) {
    if (!seen.has(email)) {
      seen.add(email);
      merged.push(email);
    }
  }
  return merged;
}

export function resolveGoogleClientId(settings: AppSettings, env: Env): string {
  return settings.google_client_id.trim() || env.GOOGLE_CLIENT_ID?.trim() || '';
}

export async function getDomainLockSettings(
  db: D1Database,
): Promise<{ domain_lock_enabled: boolean; allowed_domains: string[] }> {
  const dbKey = db as unknown as object;
  const nowMs = Date.now();
  const cached = domainLockCache.get(dbKey);
  if (cached && nowMs < cached.expiresAt) {
    return cached.value;
  }
  const warmSettingsMap = settingsCache.get(dbKey);
  if (warmSettingsMap) {
    for (const entry of warmSettingsMap.values()) {
      if (nowMs < entry.expiresAt) {
        const val = {
          domain_lock_enabled: entry.value.domain_lock_enabled,
          allowed_domains: entry.value.allowed_domains,
        };
        domainLockCache.set(dbKey, { value: val, expiresAt: nowMs + DOMAIN_LOCK_CACHE_TTL_MS });
        return val;
      }
    }
  }
  await ensureSchema(db);
  const { results } = await db
    .prepare("SELECT key, value FROM settings WHERE key IN ('domain_lock_enabled', 'allowed_domains')")
    .all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const r of results || []) map.set(r.key, r.value);
  const val = {
    domain_lock_enabled: map.get('domain_lock_enabled') === 'true',
    allowed_domains: parseAllowedDomains(map.get('allowed_domains') ?? ''),
  };
  domainLockCache.set(dbKey, { value: val, expiresAt: nowMs + DOMAIN_LOCK_CACHE_TTL_MS });
  return val;
}

export async function getPublicBranding(
  db: D1Database,
  env?: Pick<Env, 'APP_TITLE'>,
): Promise<{ appTitle: string; logoUrl: string }> {
  const fallbackTitle = (env?.APP_TITLE || '').trim() || 'Finmark';
  const dbKey = db as unknown as object;
  const nowMs = Date.now();
  const cached = publicBrandingCache.get(dbKey);
  if (cached && nowMs < cached.expiresAt) {
    return cached.value;
  }
  const warmSettingsMap = settingsCache.get(dbKey);
  if (warmSettingsMap) {
    for (const entry of warmSettingsMap.values()) {
      if (nowMs < entry.expiresAt) {
        const val = {
          appTitle: (entry.value.app_title || '').trim() || (entry.value.shop_name || '').trim() || fallbackTitle,
          logoUrl: (entry.value.receipt_logo || '').trim(),
        };
        publicBrandingCache.set(dbKey, { value: val, expiresAt: nowMs + DOMAIN_LOCK_CACHE_TTL_MS });
        return val;
      }
    }
  }
  await ensureSchema(db);
  const { results } = await db
    .prepare("SELECT key, value FROM settings WHERE key IN ('app_title', 'shop_name', 'receipt_logo')")
    .all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const r of results || []) map.set(r.key, r.value);
  const val = {
    appTitle: (map.get('app_title') || '').trim() || (map.get('shop_name') || '').trim() || fallbackTitle,
    logoUrl: (map.get('receipt_logo') || '').trim(),
  };
  publicBrandingCache.set(dbKey, { value: val, expiresAt: nowMs + DOMAIN_LOCK_CACHE_TTL_MS });
  return val;
}

export async function getSettings(
  db: D1Database,
  env: Env,
  options?: { bypassCache?: boolean },
): Promise<AppSettings> {
  await ensureSchema(db);
  const dbKey = db as unknown as object;
  const envSig = getEnvSignature(env);
  const nowMs = Date.now();
  const cachedByEnv = settingsCache.get(dbKey);
  const cachedEntry = cachedByEnv?.get(envSig);
  if (!options?.bypassCache && cachedEntry && nowMs < cachedEntry.expiresAt) {
    return cachedEntry.value;
  }

  const { results } = await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const r of results) map.set(r.key, r.value);

  const now = new Date().toISOString();
  let apiKey = map.get('ingest_api_key');
  let hmacSecret = map.get('ingest_hmac_secret');
  let staffToken = map.get('staff_viewer_token');
  let mcpApiKey = map.get('mcp_api_key');

  const missingDefaults: Array<[string, string]> = [];
  if (!apiKey) {
    apiKey = env.INGEST_SECRET?.trim() || generateRandomSecret('pp_live_', 16);
    missingDefaults.push(['ingest_api_key', apiKey]);
  }
  if (!hmacSecret) {
    hmacSecret = generateRandomSecret('whsec_', 16);
    missingDefaults.push(['ingest_hmac_secret', hmacSecret]);
  }
  if (!staffToken) {
    staffToken = generateRandomSecret('stf_', 16);
    missingDefaults.push(['staff_viewer_token', staffToken]);
  }
  if (!mcpApiKey) {
    mcpApiKey = generateRandomSecret('mcp_live_', 16);
    missingDefaults.push(['mcp_api_key', mcpApiKey]);
  }

  if (missingDefaults.length > 0) {
    await db.batch(
      missingDefaults.map(([k, v]) =>
        db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').bind(k, v, now),
      ),
    );
    const keyList = missingDefaults.map(() => '?').join(', ');
    const reread = await db
      .prepare(`SELECT key, value FROM settings WHERE key IN (${keyList})`)
      .bind(...missingDefaults.map(([k]) => k))
      .all<{ key: string; value: string }>();
    for (const r of reread.results) {
      if (r.key === 'ingest_api_key' && r.value) apiKey = r.value;
      if (r.key === 'ingest_hmac_secret' && r.value) hmacSecret = r.value;
      if (r.key === 'staff_viewer_token' && r.value) staffToken = r.value;
      if (r.key === 'mcp_api_key' && r.value) mcpApiKey = r.value;
    }
  }

  const prefixes = map.has('order_prefixes')
    ? parseJsonArray(map.get('order_prefixes'))
    : ['DH', 'HD', 'ORD', 'PAY', 'TT'];

  const allowedSenders = map.has('allowed_email_senders')
    ? parseJsonArray(map.get('allowed_email_senders'))
    : [...DEFAULT_AUTHORIZED_EMAIL_SENDERS];

  const staffAllowedBanks = map.has('staff_allowed_banks')
    ? parseJsonArray(map.get('staff_allowed_banks')).map((s) => s.toUpperCase())
    : [];

  const billPrefix = sanitizeBillPrefix(map.get('bill_prefix'), 'HD');
  const rawBillMode = map.get('bill_seq_mode');
  const billSeqMode: BillSeqMode =
    rawBillMode === 'counter' || rawBillMode === 'random' || rawBillMode === 'date_random'
      ? rawBillMode
      : 'date_random';
  const rawNextSeq = Number(map.get('bill_next_seq') || 1);
  const billNextSeq = Number.isFinite(rawNextSeq) ? Math.max(1, Math.floor(rawNextSeq)) : 1;

  let catalogPresetItems: CatalogItem[] = [];
  if (map.has('catalog_preset_items')) {
    try {
      catalogPresetItems = normalizeCatalogPayload(JSON.parse(map.get('catalog_preset_items') || '[]'));
    } catch {
      catalogPresetItems = [];
    }
  }

  let catalogMapping = DEFAULT_CATALOG_MAPPING;
  if (map.has('catalog_mapping')) {
    try {
      catalogMapping = sanitizeCatalogMapping(JSON.parse(map.get('catalog_mapping') || '{}'));
    } catch {
      catalogMapping = DEFAULT_CATALOG_MAPPING;
    }
  }

  let receiptStyle = DEFAULT_RECEIPT_STYLE;
  if (map.has('receipt_style')) {
    try {
      receiptStyle = sanitizeReceiptStyle(JSON.parse(map.get('receipt_style') || '{}'));
    } catch {
      receiptStyle = DEFAULT_RECEIPT_STYLE;
    }
  }
  const receiptLogo = sanitizeReceiptLogoDataUrl(map.get('receipt_logo'));
  const halftonePresets = map.has('halftone_presets')
    ? parseHalftonePresets(map.get('halftone_presets'))
    : [];
  const mcpDisabledGroups = map.has('mcp_disabled_groups')
    ? Array.from(
        new Set(
          parseJsonArray(map.get('mcp_disabled_groups')).filter((g): g is McpToolGroupId =>
            VALID_MCP_TOOL_GROUPS.has(g as McpToolGroupId),
          ),
        ),
      )
    : [];
  const adminAllowedEmails = map.has('admin_allowed_emails')
    ? normalizeEmailItems(parseJsonArray(map.get('admin_allowed_emails'))).valid
    : [];

  const resolvedSettings: AppSettings = {
    ingest_api_key: apiKey,
    ingest_hmac_secret: hmacSecret,
    order_prefixes: prefixes.length > 0 ? prefixes : ['DH', billPrefix],
    strict_email_whitelist: map.has('strict_email_whitelist')
      ? map.get('strict_email_whitelist') === 'true'
      : true,
    require_trusted_notification_source: map.get('require_trusted_notification_source') === 'true',
    trusted_notification_sources: parseJsonArray(map.get('trusted_notification_sources'))
      .map((s) => String(s || '').trim())
      .filter(Boolean),
    allowed_email_senders: allowedSenders,
    telegram_bot_token: map.get('telegram_bot_token') || '',
    telegram_chat_id: map.get('telegram_chat_id') || '',
    telegram_enabled: map.get('telegram_enabled') === 'true',
    telegram_allowed_users: parseJsonArray(map.get('telegram_allowed_users')),
    telegram_menu_buttons: normalizeTelegramMenuButtons(map.has('telegram_menu_buttons') ? map.get('telegram_menu_buttons') : null),
    telegram_menu_columns: normalizeTelegramMenuColumns(map.get('telegram_menu_columns')),
    telegram_webhook_secret: map.get('telegram_webhook_secret') || '',
    telegram_webhook_has_secret: Boolean(map.get('telegram_webhook_secret')),
    telegram_qr_ttl_minutes: Math.min(1440, Math.max(1, Number(map.get('telegram_qr_ttl_minutes') || 10) || 10)),
    telegram_hidden_chat_id: map.get('telegram_hidden_chat_id') || '',
    telegram_hidden_mode:
      map.get('telegram_hidden_mode') === 'parallel' || map.get('telegram_hidden_mode') === 'only_hidden'
        ? (map.get('telegram_hidden_mode') as 'parallel' | 'only_hidden')
        : 'same',
    report_exclude_rules: map.has('report_exclude_rules')
      ? normalizeReportExcludeRules(parseJsonObjectArray(map.get('report_exclude_rules')))
      : [],
    ai_fallback_enabled: map.has('ai_fallback_enabled')
      ? map.get('ai_fallback_enabled') === 'true'
      : true,
    ai_model:
      !map.get('ai_model')?.trim() || ['@cf/meta/llama-3.1-8b-instruct-fp8', '@cf/qwen/qwen3-30b-a3b-fp8', '@cf/google/gemma-3-12b-it'].includes(map.get('ai_model')!.trim())
        ? '@cf/meta/llama-3.2-3b-instruct'
        : map.get('ai_model')!.trim(),
    ai_provider: map.get('ai_provider') === 'openai_compatible' ? 'openai_compatible' : 'workers_ai',
    ai_custom_base_url: map.get('ai_custom_base_url') ?? '',
    ai_custom_api_key: map.get('ai_custom_api_key') ?? '',
    ai_custom_has_key: Boolean(map.get('ai_custom_api_key')),
    ai_custom_text_model: map.get('ai_custom_text_model')?.trim() || '',
    ai_custom_vision_model: map.get('ai_custom_vision_model')?.trim() || '',
    ai_workers_fallback: map.has('ai_workers_fallback')
      ? map.get('ai_workers_fallback') === 'true'
      : true,
    ai_fallback_telegram_notify: map.get('ai_fallback_telegram_notify') === 'true',
    ai_receipt_prompt: sanitizeReceiptScanPrompt(map.get('ai_receipt_prompt')),
    ai_classifier_prompt: sanitizeAiPromptByKey('classifier', map.get('ai_classifier_prompt')),
    inbound_filter_rules_json: map.get('inbound_filter_rules_json') ?? '',
    ai_rule_generator_prompt: sanitizeAiPromptByKey('rule_generator', map.get('ai_rule_generator_prompt')),
    ai_verify_receipt_prompt: sanitizeAiPromptByKey('verify_receipt', map.get('ai_verify_receipt_prompt')),
    ai_scan_menu_prompt: sanitizeAiPromptByKey('scan_menu', map.get('ai_scan_menu_prompt')),
    ai_savings_book_prompt: sanitizeAiPromptByKey('savings_book', map.get('ai_savings_book_prompt')),
    credit_card_reminder_time: map.get('credit_card_reminder_time') || '08:00',
    auto_create_credit_cards: map.get('auto_create_credit_cards') === 'true',
    search_debounce_ms: (() => {
      const raw = map.has('search_debounce_ms') ? Number(map.get('search_debounce_ms')) : 250;
      return Number.isFinite(raw) ? Math.min(5000, Math.max(0, Math.round(raw))) : 250;
    })(),
    dedupe_window_seconds: (() => {
      const raw = map.has('dedupe_window_seconds') ? Number(map.get('dedupe_window_seconds')) : 600;
      return Number.isFinite(raw) ? Math.min(86400, Math.max(0, Math.round(raw))) : 600;
    })(),
    precious_cron_minutes: (() => {
      const raw = map.has('precious_cron_minutes') ? Number(map.get('precious_cron_minutes')) : 30;
      return Number.isFinite(raw) ? Math.min(1440, Math.max(0, Math.round(raw))) : 30;
    })(),
    precious_last_sync_at: map.get('precious_last_sync_at') || '',
    precious_telegram_enabled: map.get('precious_telegram_enabled') === 'true',
    precious_telegram_start_hour: (() => {
      const raw = map.has('precious_telegram_start_hour') ? Number(map.get('precious_telegram_start_hour')) : 8;
      return Number.isFinite(raw) ? Math.min(23, Math.max(0, Math.trunc(raw))) : 8;
    })(),
    precious_telegram_end_hour: (() => {
      const raw = map.has('precious_telegram_end_hour') ? Number(map.get('precious_telegram_end_hour')) : 21;
      return Number.isFinite(raw) ? Math.min(23, Math.max(0, Math.trunc(raw))) : 21;
    })(),
    precious_telegram_interval_minutes: (() => {
      const raw = map.has('precious_telegram_interval_minutes') ? Number(map.get('precious_telegram_interval_minutes')) : 60;
      return Number.isFinite(raw) ? Math.min(1440, Math.max(5, Math.round(raw))) : 60;
    })(),
    precious_telegram_min_change_pct: (() => {
      const raw = map.has('precious_telegram_min_change_pct') ? Number(map.get('precious_telegram_min_change_pct')) : 0;
      return Number.isFinite(raw) ? Math.min(50, Math.max(0, raw)) : 0;
    })(),
    precious_telegram_last_sent_at: map.get('precious_telegram_last_sent_at') || '',
    precious_telegram_last_snapshot: map.get('precious_telegram_last_snapshot') || '',
    precious_telegram_quote_codes: (() => {
      const raw = map.get('precious_telegram_quote_codes');
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return Array.from(new Set(parsed.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 60);
      } catch {
        return [];
      }
    })(),
    precious_pinned_quote_codes: (() => {
      const raw = map.get('precious_pinned_quote_codes');
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return Array.from(new Set(parsed.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 5);
      } catch {
        return [];
      }
    })(),
    dashboard_layout: (() => {
      const raw = map.get('dashboard_layout');
      if (!raw) return normalizeDashboardLayout();
      try {
        return normalizeDashboardLayout(JSON.parse(raw));
      } catch {
        return normalizeDashboardLayout();
      }
    })(),
    mobile_quick_nav_hidden: map.get('mobile_quick_nav_hidden') === 'true',
    floating_quick_nav_hidden: map.get('floating_quick_nav_hidden') === 'true',
    floating_quick_nav_layout: normalizeFloatingQuickNavLayout(map.get('floating_quick_nav_layout')),
    floating_quick_nav_show_customize: map.get('floating_quick_nav_show_customize') === 'true',
    floating_quick_nav: (() => {
      const raw = map.get('floating_quick_nav');
      if (!raw) return normalizeFloatingQuickNav();
      try {
        return normalizeFloatingQuickNav(JSON.parse(raw));
      } catch {
        return normalizeFloatingQuickNav();
      }
    })(),
    mobile_quick_nav: (() => {
      const raw = map.get('mobile_quick_nav');
      if (!raw) return normalizeMobileQuickNav();
      try {
        return normalizeMobileQuickNav(JSON.parse(raw));
      } catch {
        return normalizeMobileQuickNav();
      }
    })(),
    precious_telegram_schedule_mode: (() => {
      const m = map.get('precious_telegram_schedule_mode');
      return m === 'hourly' || m === 'daily' || m === 'weekly' || m === 'monthly' ? m : 'interval';
    })(),
    precious_telegram_minute: (() => {
      const raw = map.has('precious_telegram_minute') ? Number(map.get('precious_telegram_minute')) : 0;
      return Number.isFinite(raw) ? Math.min(59, Math.max(0, Math.trunc(raw))) : 0;
    })(),
    precious_telegram_hour: (() => {
      const raw = map.has('precious_telegram_hour') ? Number(map.get('precious_telegram_hour')) : 8;
      return Number.isFinite(raw) ? Math.min(23, Math.max(0, Math.trunc(raw))) : 8;
    })(),
    precious_telegram_weekday: (() => {
      const raw = map.has('precious_telegram_weekday') ? Number(map.get('precious_telegram_weekday')) : 1;
      return Number.isFinite(raw) ? Math.min(6, Math.max(0, Math.trunc(raw))) : 1;
    })(),
    precious_telegram_monthday: (() => {
      const raw = map.has('precious_telegram_monthday') ? Number(map.get('precious_telegram_monthday')) : 1;
      return Number.isFinite(raw) ? Math.min(31, Math.max(1, Math.trunc(raw))) : 1;
    })(),
    chart_image_scale: (() => {
      const raw = map.has('chart_image_scale') ? map.get('chart_image_scale') : DEFAULT_CHART_IMAGE_SCALE;
      return normalizeChartImageScale(raw, DEFAULT_CHART_IMAGE_SCALE);
    })(),
    backup_s3_endpoint: map.get('backup_s3_endpoint') ?? '',
    backup_s3_region: map.get('backup_s3_region') || 'auto',
    backup_s3_bucket: map.get('backup_s3_bucket') ?? '',
    backup_s3_prefix: map.get('backup_s3_prefix') ?? '',
    backup_s3_access_key: map.get('backup_s3_access_key') ?? '',
    backup_s3_secret_key: map.get('backup_s3_secret_key') ?? '',
    backup_s3_has_secret: Boolean(map.get('backup_s3_secret_key')),
    backup_auto_enabled: map.get('backup_auto_enabled') === 'true',
    backup_auto_target: (map.get('backup_auto_target') === 'r2' || map.get('backup_auto_target') === 'both' ? map.get('backup_auto_target') : 's3') as 's3' | 'r2' | 'both',
    backup_auto_mode: (['every_minute', 'hourly', 'daily', 'weekly', 'monthly', 'cron'].includes(String(map.get('backup_auto_mode') || ''))
      ? map.get('backup_auto_mode')
      : 'daily') as 'every_minute' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'cron',
    backup_auto_interval: Math.max(1, Math.min(1440, Number(map.get('backup_auto_interval') || '1') || 1)),
    backup_auto_time: map.get('backup_auto_time') || '02:00',
    backup_auto_dow: Math.max(0, Math.min(6, Number(map.get('backup_auto_dow') ?? '1') || 0)),
    backup_auto_dom: Math.max(1, Math.min(31, Number(map.get('backup_auto_dom') || '1') || 1)),
    backup_auto_cron: map.get('backup_auto_cron') || '0 2 * * *',
    backup_auto_include_secrets: map.get('backup_auto_include_secrets') === 'true',
    backup_auto_last_run_at: map.get('backup_auto_last_run_at') || '',
    backup_auto_last_status: map.get('backup_auto_last_status') || '',
    backup_retention_count: map.has('backup_retention_count')
      ? Math.max(0, Math.min(500, Math.round(Number(map.get('backup_retention_count') || '0') || 0)))
      : 7,
    backup_retention_days: map.has('backup_retention_days')
      ? Math.max(0, Math.min(3650, Math.round(Number(map.get('backup_retention_days') || '0') || 0)))
      : 7,
    backup_auto_password: map.get('backup_auto_password') ?? '',
    backup_auto_has_password: Boolean(map.get('backup_auto_password')),
    backup_auto_format: map.get('backup_auto_format') === 'sql' ? 'sql' : 'json',
    backup_auto_compress: map.get('backup_auto_compress') !== 'false',
    mfa_totp_enabled: map.get('mfa_totp_enabled') === 'true' && Boolean(map.get('mfa_totp_secret')),
    mfa_recovery_remaining: parseJsonArray(map.get('mfa_recovery_hashes')).length,
    staff_viewer_enabled: map.get('staff_viewer_enabled') === 'true',
    staff_viewer_token: staffToken,
    staff_allowed_banks: staffAllowedBanks,
    app_title: (map.get('app_title') ?? '').trim(),
    shop_name: map.get('shop_name') ?? '',
    shop_phone: map.get('shop_phone') ?? '',
    shop_address: map.get('shop_address') ?? '',
    shop_email: map.get('shop_email') ?? '',
    shop_tax_id: map.get('shop_tax_id') ?? '',
    shop_refund_policy: map.get('shop_refund_policy') ?? '',
    checkout_tax_note: map.get('checkout_tax_note') ?? '',
    public_mask_customer_name: map.get('public_mask_customer_name') !== 'false',
    receipt_footer: map.get('receipt_footer') ?? 'Cảm ơn Quý khách và hẹn gặp lại!',
    qr_subtitle: map.get('qr_subtitle') ?? 'Quét mã VietQR để thanh toán',
    qr_preset_tags: map.has('qr_preset_tags')
      ? parseJsonArray(map.get('qr_preset_tags'))
      : ['THANH TOAN', 'BAN 01', 'BAN 02', 'MANG VE'],
    bill_prefix: billPrefix,
    bill_seq_mode: billSeqMode,
    bill_next_seq: billNextSeq,
    catalog_api_url: map.get('catalog_api_url') ?? '',
    catalog_api_key: map.get('catalog_api_key') ?? '',
    catalog_mapping: catalogMapping,
    catalog_preset_items: catalogPresetItems,
    receipt_logo: receiptLogo,
    receipt_style: receiptStyle,
    halftone_presets: halftonePresets,
    mcp_enabled: map.has('mcp_enabled') ? map.get('mcp_enabled') === 'true' : true,
    mcp_allow_write: map.has('mcp_allow_write') ? map.get('mcp_allow_write') === 'true' : false,
    mcp_allow_money_routing: map.has('mcp_allow_money_routing') ? map.get('mcp_allow_money_routing') === 'true' : false,
    mcp_api_key: mcpApiKey,
    mcp_disabled_groups: mcpDisabledGroups,
    google_auth_enabled: map.get('google_auth_enabled') === 'true',
    google_client_id: (map.get('google_client_id') ?? '').trim(),
    admin_allowed_emails: adminAllowedEmails,
    inbound_email_address: map.get('inbound_email_address') ?? '',
    email_backup_forward_to: map.get('email_backup_forward_to') ?? '',
    domain_lock_enabled: map.get('domain_lock_enabled') === 'true',
    allowed_domains: parseAllowedDomains(map.get('allowed_domains') ?? ''),
    enabled_modules: normalizeEnabledModules(map.get('enabled_modules')),
    sidebar_layout: normalizeSidebarLayout(map.get('sidebar_layout')),
    settings_revision: (map.get('settings_revision') ?? '').trim(),
  };

  let mapForDb = cachedByEnv;
  if (!mapForDb) {
    mapForDb = new Map();
    settingsCache.set(dbKey, mapForDb);
  }
  mapForDb.set(envSig, { value: resolvedSettings, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
  return resolvedSettings;
}

export async function updateSettings(
  db: D1Database,
  patch: Partial<AppSettings>,
  env: Env,
): Promise<AppSettings> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const entries: Array<[string, string]> = [];

  if (patch.ingest_api_key !== undefined) {
    if (typeof patch.ingest_api_key !== 'string') {
      throw new Error('Khoá X-Api-Key không hợp lệ');
    }
    const cleanKey = patch.ingest_api_key.trim();
    if (cleanKey.length < 12) {
      throw new Error('Khoá X-Api-Key phải có ít nhất 12 ký tự để đảm bảo an toàn');
    }
    entries.push(['ingest_api_key', cleanKey]);
  }
  if (patch.ingest_hmac_secret !== undefined) {
    if (typeof patch.ingest_hmac_secret !== 'string') {
      throw new Error('Khoá HMAC Secret không hợp lệ');
    }
    const cleanSecret = patch.ingest_hmac_secret.trim();
    if (cleanSecret.length < 12) {
      throw new Error('Khoá HMAC Secret phải có ít nhất 12 ký tự để đảm bảo an toàn');
    }
    entries.push(['ingest_hmac_secret', cleanSecret]);
  }
  if (patch.order_prefixes !== undefined) {
    if (!Array.isArray(patch.order_prefixes)) {
      throw new Error('Danh sách tiền tố mã đơn phải là một mảng');
    }
    const clean = patch.order_prefixes.map((p) => String(p).trim().toUpperCase()).filter(Boolean);
    entries.push(['order_prefixes', JSON.stringify(clean)]);
  }
  if (patch.strict_email_whitelist !== undefined) {
    entries.push(['strict_email_whitelist', patch.strict_email_whitelist ? 'true' : 'false']);
  }
  if (patch.require_trusted_notification_source !== undefined) {
    entries.push([
      'require_trusted_notification_source',
      patch.require_trusted_notification_source ? 'true' : 'false',
    ]);
  }
  if (patch.trusted_notification_sources !== undefined) {
    const cleanedSources = Array.from(
      new Set(
        patch.trusted_notification_sources
          .map((s) => String(s || '').trim())
          .filter(Boolean),
      ),
    );
    entries.push(['trusted_notification_sources', JSON.stringify(cleanedSources)]);
  }
  if (patch.allowed_email_senders !== undefined) {
    if (!Array.isArray(patch.allowed_email_senders)) {
      throw new Error('Danh sách email cho phép phải là một mảng');
    }
    const clean = patch.allowed_email_senders.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
    entries.push(['allowed_email_senders', JSON.stringify(clean)]);
  }
  if (patch.telegram_bot_token !== undefined) {
    if (typeof patch.telegram_bot_token !== 'string') {
      throw new Error('Telegram Bot Token không hợp lệ');
    }
    const cleanToken = patch.telegram_bot_token.trim();
    if (!isMaskedSecretPlaceholder(cleanToken)) {
      if (cleanToken && !/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(cleanToken)) {
        throw new Error('Telegram Bot Token không đúng định dạng từ @BotFather');
      }
      entries.push(['telegram_bot_token', cleanToken]);
    }
  }
  if (patch.telegram_chat_id !== undefined) {
    if (typeof patch.telegram_chat_id !== 'string') {
      throw new Error('Telegram Chat ID không hợp lệ');
    }
    entries.push(['telegram_chat_id', patch.telegram_chat_id.trim()]);
  }
  if (patch.telegram_enabled !== undefined) {
    entries.push(['telegram_enabled', patch.telegram_enabled ? 'true' : 'false']);
  }
  if (patch.telegram_allowed_users !== undefined) {
    const rawList = Array.isArray(patch.telegram_allowed_users)
      ? patch.telegram_allowed_users
      : String(patch.telegram_allowed_users || '').split(/[\s,;]+/);
    const cleanUsers = Array.from(
      new Set(rawList.map((u) => String(u).trim()).filter((u) => /^-?\d{4,20}$/.test(u))),
    );
    entries.push(['telegram_allowed_users', JSON.stringify(cleanUsers)]);
  }
  if (patch.telegram_menu_buttons !== undefined) {
    const cleanBtns = normalizeTelegramMenuButtons(patch.telegram_menu_buttons);
    entries.push(['telegram_menu_buttons', JSON.stringify(cleanBtns)]);
  }
  if (patch.telegram_menu_columns !== undefined) {
    entries.push(['telegram_menu_columns', String(normalizeTelegramMenuColumns(patch.telegram_menu_columns))]);
  }
  if (patch.telegram_webhook_secret !== undefined) {
    const cleanSec = String(patch.telegram_webhook_secret || '').trim();
    if (cleanSec) entries.push(['telegram_webhook_secret', cleanSec]);
  }
  if (patch.telegram_qr_ttl_minutes !== undefined) {
    const ttl = Math.min(1440, Math.max(1, Math.round(Number(patch.telegram_qr_ttl_minutes) || 10)));
    entries.push(['telegram_qr_ttl_minutes', String(ttl)]);
  }
  if (patch.telegram_hidden_chat_id !== undefined) {
    entries.push(['telegram_hidden_chat_id', String(patch.telegram_hidden_chat_id || '').trim()]);
  }
  if (patch.telegram_hidden_mode !== undefined) {
    const rawMode = String(patch.telegram_hidden_mode || '').trim();
    const cleanMode = rawMode === 'parallel' || rawMode === 'only_hidden' ? rawMode : 'same';
    entries.push(['telegram_hidden_mode', cleanMode]);
  }
  if (patch.report_exclude_rules !== undefined) {
    const cleanRules = normalizeReportExcludeRules(patch.report_exclude_rules);
    entries.push(['report_exclude_rules', JSON.stringify(cleanRules)]);
  }
  if (patch.ai_fallback_enabled !== undefined) {
    entries.push(['ai_fallback_enabled', patch.ai_fallback_enabled ? 'true' : 'false']);
  }
  if (patch.ai_model !== undefined) {
    if (typeof patch.ai_model !== 'string') {
      throw new Error('Tên model Workers AI không hợp lệ');
    }
    const cleanModel = patch.ai_model.trim();
    if (!cleanModel || cleanModel.length > 120 || !/^@(?:cf|hf)\/[a-zA-Z0-9._/-]+$/.test(cleanModel)) {
      throw new Error('Model Workers AI phải bắt đầu bằng @cf/ hoặc @hf/');
    }
    entries.push(['ai_model', cleanModel]);
  }
  const hasCustomAiPatch =
    patch.ai_provider !== undefined ||
    patch.ai_custom_base_url !== undefined ||
    patch.ai_custom_api_key !== undefined ||
    patch.ai_custom_text_model !== undefined ||
    patch.ai_custom_vision_model !== undefined ||
    patch.ai_workers_fallback !== undefined ||
    patch.ai_fallback_telegram_notify !== undefined;
  if (hasCustomAiPatch) {
    const allowLocal = env.ALLOW_LOCAL_WEBHOOKS === 'true';
    const currentAiSettings = await getSettings(db, env);

    let nextProvider: AiProviderMode = currentAiSettings.ai_provider;
    if (patch.ai_provider !== undefined) {
      if (patch.ai_provider !== 'workers_ai' && patch.ai_provider !== 'openai_compatible') {
        throw new Error('Nguồn AI không hợp lệ');
      }
      nextProvider = patch.ai_provider;
      entries.push(['ai_provider', nextProvider]);
    }

    let nextBaseUrl = currentAiSettings.ai_custom_base_url;
    if (patch.ai_custom_base_url !== undefined) {
      if (typeof patch.ai_custom_base_url !== 'string') {
        throw new Error('Base URL API AI không hợp lệ');
      }
      nextBaseUrl = patch.ai_custom_base_url.trim().slice(0, 400);
      if (nextBaseUrl) {
        resolveOpenAiEndpoints(nextBaseUrl, allowLocal);
      }
      entries.push(['ai_custom_base_url', nextBaseUrl]);
    }

    if (patch.ai_custom_api_key !== undefined && typeof patch.ai_custom_api_key !== 'string') {
      throw new Error('API Key AI không hợp lệ');
    }
    const keyResolution = resolveSubmittedAiApiKey({
      storedBaseUrl: currentAiSettings.ai_custom_base_url,
      storedApiKey: currentAiSettings.ai_custom_api_key,
      targetBaseUrl: nextBaseUrl,
      submittedApiKey: patch.ai_custom_api_key,
      allowLocal,
    });
    if (keyResolution.shouldUpdate) {
      entries.push(['ai_custom_api_key', keyResolution.apiKey]);
    }

    let nextTextModel = currentAiSettings.ai_custom_text_model;
    if (patch.ai_custom_text_model !== undefined) {
      if (typeof patch.ai_custom_text_model !== 'string') {
        throw new Error('Tên Text Model không hợp lệ');
      }
      nextTextModel = patch.ai_custom_text_model.trim();
      if (nextTextModel.length > 160 || /[\s\u0000-\u001f\u007f]/.test(nextTextModel)) {
        throw new Error('Tên Text Model không hợp lệ (tối đa 160 ký tự, không chứa khoảng trắng)');
      }
      entries.push(['ai_custom_text_model', nextTextModel]);
    }

    if (patch.ai_custom_vision_model !== undefined) {
      if (typeof patch.ai_custom_vision_model !== 'string') {
        throw new Error('Tên Vision Model không hợp lệ');
      }
      const nextVisionModel = patch.ai_custom_vision_model.trim();
      if (nextVisionModel.length > 160 || /[\s\u0000-\u001f\u007f]/.test(nextVisionModel)) {
        throw new Error('Tên Vision Model không hợp lệ (tối đa 160 ký tự, không chứa khoảng trắng)');
      }
      entries.push(['ai_custom_vision_model', nextVisionModel]);
    }

    if (patch.ai_workers_fallback !== undefined) {
      entries.push(['ai_workers_fallback', patch.ai_workers_fallback ? 'true' : 'false']);
    }
    if (patch.ai_fallback_telegram_notify !== undefined) {
      entries.push(['ai_fallback_telegram_notify', patch.ai_fallback_telegram_notify ? 'true' : 'false']);
    }
    if (
      nextProvider === 'openai_compatible' &&
      (patch.ai_provider !== undefined || patch.ai_custom_base_url !== undefined || patch.ai_custom_text_model !== undefined) &&
      (!nextBaseUrl || !nextTextModel)
    ) {
      throw new Error('Vui lòng nhập Base URL và Tên Model trước khi lưu chế độ API AI riêng');
    }
  }
  if (patch.ai_receipt_prompt !== undefined) {
    if (typeof patch.ai_receipt_prompt !== 'string') {
      throw new Error('Prompt quét bill AI không hợp lệ');
    }
    entries.push(['ai_receipt_prompt', sanitizeReceiptScanPrompt(patch.ai_receipt_prompt)]);
  }
  if (patch.ai_classifier_prompt !== undefined) {
    if (typeof patch.ai_classifier_prompt !== 'string') {
      throw new Error('Prompt phân loại giao dịch AI không hợp lệ');
    }
    entries.push(['ai_classifier_prompt', sanitizeAiPromptByKey('classifier', patch.ai_classifier_prompt)]);
  }
  if (patch.inbound_filter_rules_json !== undefined) {
    if (typeof patch.inbound_filter_rules_json !== 'string') {
      throw new Error('Cấu hình quy tắc lọc tin không hợp lệ');
    }
    const cleanCfg = parseInboundFilterConfig(patch.inbound_filter_rules_json);
    entries.push(['inbound_filter_rules_json', serializeInboundFilterConfig(cleanCfg)]);
  }
  if (patch.ai_rule_generator_prompt !== undefined) {
    if (typeof patch.ai_rule_generator_prompt !== 'string') {
      throw new Error('Prompt sinh quy tắc Regex AI không hợp lệ');
    }
    entries.push(['ai_rule_generator_prompt', sanitizeAiPromptByKey('rule_generator', patch.ai_rule_generator_prompt)]);
  }
  if (patch.ai_verify_receipt_prompt !== undefined) {
    if (typeof patch.ai_verify_receipt_prompt !== 'string') {
      throw new Error('Prompt đối soát biên lai AI không hợp lệ');
    }
    entries.push(['ai_verify_receipt_prompt', sanitizeAiPromptByKey('verify_receipt', patch.ai_verify_receipt_prompt)]);
  }
  if (patch.ai_scan_menu_prompt !== undefined) {
    if (typeof patch.ai_scan_menu_prompt !== 'string') {
      throw new Error('Prompt quét thực đơn AI không hợp lệ');
    }
    entries.push(['ai_scan_menu_prompt', sanitizeAiPromptByKey('scan_menu', patch.ai_scan_menu_prompt)]);
  }
  if (patch.ai_savings_book_prompt !== undefined) {
    if (typeof patch.ai_savings_book_prompt !== 'string') {
      throw new Error('Prompt quét sổ tiết kiệm AI không hợp lệ');
    }
    entries.push(['ai_savings_book_prompt', sanitizeAiPromptByKey('savings_book', patch.ai_savings_book_prompt)]);
  }
  if (patch.credit_card_reminder_time !== undefined) {
    const m = String(patch.credit_card_reminder_time || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    const hh = m ? Math.min(23, Math.max(0, Number(m[1]))) : 8;
    const mm = m ? Math.min(59, Math.max(0, Number(m[2]))) : 0;
    entries.push(['credit_card_reminder_time', `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`]);
  }
  if (patch.auto_create_credit_cards !== undefined) {
    entries.push(['auto_create_credit_cards', patch.auto_create_credit_cards ? 'true' : 'false']);
  }
  if (patch.search_debounce_ms !== undefined) {
    const n = Number(patch.search_debounce_ms);
    if (!Number.isFinite(n) || n < 0 || n > 5000) {
      throw new Error('Độ trễ tìm kiếm tự động phải từ 0 đến 5000 ms');
    }
    entries.push(['search_debounce_ms', String(Math.round(n))]);
  }
  if (patch.dedupe_window_seconds !== undefined) {
    const n = Number(patch.dedupe_window_seconds);
    if (!Number.isFinite(n) || n < 0 || n > 86400) {
      throw new Error('Thời gian cửa sổ chống trùng phải từ 0 giây đến 24 giờ (86400 giây)');
    }
    entries.push(['dedupe_window_seconds', String(Math.round(n))]);
  }
  if (patch.precious_cron_minutes !== undefined) {
    const n = Number(patch.precious_cron_minutes);
    if (!Number.isFinite(n) || n < 0 || n > 1440) {
      throw new Error('Tần suất cập nhật giá vàng/bạc/ngoại tệ phải từ 0 đến 1440 phút');
    }
    entries.push(['precious_cron_minutes', String(Math.round(n))]);
  }
  if (patch.precious_last_sync_at !== undefined) {
    entries.push(['precious_last_sync_at', String(patch.precious_last_sync_at || '').slice(0, 64)]);
  }
  if (patch.precious_telegram_enabled !== undefined) {
    entries.push(['precious_telegram_enabled', patch.precious_telegram_enabled ? 'true' : 'false']);
  }
  if (patch.precious_telegram_start_hour !== undefined) {
    const h = Math.min(23, Math.max(0, Math.trunc(Number(patch.precious_telegram_start_hour) || 0)));
    entries.push(['precious_telegram_start_hour', String(h)]);
  }
  if (patch.precious_telegram_end_hour !== undefined) {
    const h = Math.min(23, Math.max(0, Math.trunc(Number(patch.precious_telegram_end_hour) || 0)));
    entries.push(['precious_telegram_end_hour', String(h)]);
  }
  if (patch.precious_telegram_interval_minutes !== undefined) {
    const m = Math.min(1440, Math.max(5, Math.round(Number(patch.precious_telegram_interval_minutes) || 60)));
    entries.push(['precious_telegram_interval_minutes', String(m)]);
  }
  if (patch.precious_telegram_min_change_pct !== undefined) {
    const pct = Math.min(50, Math.max(0, Number(patch.precious_telegram_min_change_pct) || 0));
    entries.push(['precious_telegram_min_change_pct', String(pct)]);
  }
  if (patch.precious_telegram_last_sent_at !== undefined) {
    entries.push(['precious_telegram_last_sent_at', String(patch.precious_telegram_last_sent_at || '').slice(0, 64)]);
  }
  if (patch.precious_telegram_last_snapshot !== undefined) {
    entries.push(['precious_telegram_last_snapshot', String(patch.precious_telegram_last_snapshot || '').slice(0, 16000)]);
  }
  if (patch.precious_telegram_quote_codes !== undefined) {
    const clean = Array.isArray(patch.precious_telegram_quote_codes)
      ? Array.from(new Set(patch.precious_telegram_quote_codes.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 60)
      : [];
    entries.push(['precious_telegram_quote_codes', JSON.stringify(clean)]);
  }
  if (patch.precious_pinned_quote_codes !== undefined) {
    const clean = Array.isArray(patch.precious_pinned_quote_codes)
      ? Array.from(new Set(patch.precious_pinned_quote_codes.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 5)
      : [];
    entries.push(['precious_pinned_quote_codes', JSON.stringify(clean)]);
  }
  if (patch.dashboard_layout !== undefined) {
    entries.push(['dashboard_layout', JSON.stringify(normalizeDashboardLayout(patch.dashboard_layout))]);
  }
  if (patch.mobile_quick_nav !== undefined) {
    entries.push(['mobile_quick_nav', JSON.stringify(normalizeMobileQuickNav(patch.mobile_quick_nav))]);
  }
  if (patch.mobile_quick_nav_hidden !== undefined) {
    entries.push(['mobile_quick_nav_hidden', patch.mobile_quick_nav_hidden ? 'true' : 'false']);
  }
  if (patch.floating_quick_nav !== undefined) {
    entries.push(['floating_quick_nav', JSON.stringify(normalizeFloatingQuickNav(patch.floating_quick_nav))]);
  }
  if (patch.floating_quick_nav_hidden !== undefined) {
    entries.push(['floating_quick_nav_hidden', patch.floating_quick_nav_hidden ? 'true' : 'false']);
  }
  if (patch.floating_quick_nav_layout !== undefined) {
    entries.push(['floating_quick_nav_layout', normalizeFloatingQuickNavLayout(patch.floating_quick_nav_layout)]);
  }
  if (patch.floating_quick_nav_show_customize !== undefined) {
    entries.push(['floating_quick_nav_show_customize', patch.floating_quick_nav_show_customize ? 'true' : 'false']);
  }
  if (patch.precious_telegram_schedule_mode !== undefined) {
    const m = patch.precious_telegram_schedule_mode;
    const valid = m === 'hourly' || m === 'daily' || m === 'weekly' || m === 'monthly' ? m : 'interval';
    entries.push(['precious_telegram_schedule_mode', valid]);
  }
  if (patch.precious_telegram_minute !== undefined) {
    const m = Math.min(59, Math.max(0, Math.trunc(Number(patch.precious_telegram_minute) || 0)));
    entries.push(['precious_telegram_minute', String(m)]);
  }
  if (patch.precious_telegram_hour !== undefined) {
    const h = Math.min(23, Math.max(0, Math.trunc(Number(patch.precious_telegram_hour) || 0)));
    entries.push(['precious_telegram_hour', String(h)]);
  }
  if (patch.precious_telegram_weekday !== undefined) {
    const w = Math.min(6, Math.max(0, Math.trunc(Number(patch.precious_telegram_weekday) || 0)));
    entries.push(['precious_telegram_weekday', String(w)]);
  }
  if (patch.precious_telegram_monthday !== undefined) {
    const md = Math.min(31, Math.max(1, Math.trunc(Number(patch.precious_telegram_monthday) || 1)));
    entries.push(['precious_telegram_monthday', String(md)]);
  }
  if (patch.chart_image_scale !== undefined) {
    const n = Number(patch.chart_image_scale);
    if (!Number.isFinite(n) || n < 1 || n > 4) {
      throw new Error('Chất lượng ảnh biểu đồ phải từ 1x (640px) đến 4x (2560px)');
    }
    entries.push(['chart_image_scale', String(normalizeChartImageScale(n))]);
  }
  if (patch.backup_s3_endpoint !== undefined) {
    const ep = String(patch.backup_s3_endpoint || '').trim().replace(/\/+$/, '').slice(0, 300);
    if (ep && !/^https?:\/\//i.test(ep)) {
      throw new Error('Endpoint S3 / R2 phải bắt đầu bằng https://');
    }
    entries.push(['backup_s3_endpoint', ep]);
  }
  if (patch.backup_s3_region !== undefined) {
    entries.push(['backup_s3_region', (String(patch.backup_s3_region || '').trim() || 'auto').slice(0, 60)]);
  }
  if (patch.backup_s3_bucket !== undefined) {
    entries.push(['backup_s3_bucket', String(patch.backup_s3_bucket || '').trim().slice(0, 120)]);
  }
  if (patch.backup_s3_prefix !== undefined) {
    entries.push(['backup_s3_prefix', String(patch.backup_s3_prefix || '').trim().replace(/^\/+/, '').slice(0, 120)]);
  }
  if (patch.backup_s3_access_key !== undefined) {
    entries.push(['backup_s3_access_key', String(patch.backup_s3_access_key || '').trim().slice(0, 200)]);
  }
  if (patch.backup_s3_secret_key !== undefined) {
    const rawSecret = String(patch.backup_s3_secret_key || '').trim();
    if (rawSecret && !isMaskedSecretPlaceholder(rawSecret)) {
      entries.push(['backup_s3_secret_key', rawSecret.slice(0, 300)]);
    } else if (rawSecret === '') {
      entries.push(['backup_s3_secret_key', '']);
    }
  }
  if (patch.backup_auto_enabled !== undefined) {
    entries.push(['backup_auto_enabled', patch.backup_auto_enabled ? 'true' : 'false']);
  }
  if (patch.backup_auto_target !== undefined) {
    const t = patch.backup_auto_target === 'r2' || patch.backup_auto_target === 'both' ? patch.backup_auto_target : 's3';
    entries.push(['backup_auto_target', t]);
  }
  if (patch.backup_auto_mode !== undefined) {
    const m = ['every_minute', 'hourly', 'daily', 'weekly', 'monthly', 'cron'].includes(patch.backup_auto_mode)
      ? patch.backup_auto_mode
      : 'daily';
    entries.push(['backup_auto_mode', m]);
  }
  if (patch.backup_auto_interval !== undefined) {
    const iv = Math.max(1, Math.min(1440, Math.round(Number(patch.backup_auto_interval) || 1)));
    entries.push(['backup_auto_interval', String(iv)]);
  }
  if (patch.backup_auto_time !== undefined) {
    const tm = String(patch.backup_auto_time || '').trim();
    if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(tm)) {
      throw new Error('Giờ sao lưu phải có định dạng HH:mm (VD: 02:00)');
    }
    const [hh, mm] = tm.split(':');
    entries.push(['backup_auto_time', `${hh.padStart(2, '0')}:${mm}`]);
  }
  if (patch.backup_auto_dow !== undefined) {
    entries.push(['backup_auto_dow', String(Math.max(0, Math.min(6, Math.round(Number(patch.backup_auto_dow) || 0))))]);
  }
  if (patch.backup_auto_dom !== undefined) {
    entries.push(['backup_auto_dom', String(Math.max(1, Math.min(31, Math.round(Number(patch.backup_auto_dom) || 1))))]);
  }
  if (patch.backup_auto_cron !== undefined) {
    const expr = String(patch.backup_auto_cron || '').trim();
    const check = validateCronExpression(expr);
    if (!check.valid) {
      throw new Error(check.error || 'Biểu thức Cron sao lưu không hợp lệ');
    }
    entries.push(['backup_auto_cron', expr]);
  }
  if (patch.backup_auto_include_secrets !== undefined) {
    entries.push(['backup_auto_include_secrets', patch.backup_auto_include_secrets ? 'true' : 'false']);
  }
  if (patch.backup_auto_last_run_at !== undefined) {
    entries.push(['backup_auto_last_run_at', String(patch.backup_auto_last_run_at || '').slice(0, 64)]);
  }
  if (patch.backup_auto_last_status !== undefined) {
    entries.push(['backup_auto_last_status', String(patch.backup_auto_last_status || '').slice(0, 300)]);
  }
  if (patch.backup_retention_count !== undefined) {
    const rc = Math.max(0, Math.min(500, Math.round(Number(patch.backup_retention_count) || 0)));
    entries.push(['backup_retention_count', String(rc)]);
  }
  if (patch.backup_retention_days !== undefined) {
    const rd = Math.max(0, Math.min(3650, Math.round(Number(patch.backup_retention_days) || 0)));
    entries.push(['backup_retention_days', String(rd)]);
  }
  if (patch.backup_auto_password !== undefined) {
    const rawPass = String(patch.backup_auto_password || '').trim();
    if (rawPass && !isMaskedSecretPlaceholder(rawPass)) {
      entries.push(['backup_auto_password', rawPass.slice(0, 200)]);
    } else if (rawPass === '') {
      entries.push(['backup_auto_password', '']);
    }
  }
  if (patch.backup_auto_format !== undefined) {
    entries.push(['backup_auto_format', patch.backup_auto_format === 'sql' ? 'sql' : 'json']);
  }
  if (patch.backup_auto_compress !== undefined) {
    entries.push(['backup_auto_compress', patch.backup_auto_compress ? 'true' : 'false']);
  }
  if (patch.staff_viewer_enabled !== undefined) {
    entries.push(['staff_viewer_enabled', patch.staff_viewer_enabled ? 'true' : 'false']);
  }
  if (patch.staff_viewer_token !== undefined) {
    if (typeof patch.staff_viewer_token !== 'string' || patch.staff_viewer_token.trim().length < 16) {
      throw new Error('Mã chia sẻ thu ngân phải có ít nhất 16 ký tự');
    }
    entries.push(['staff_viewer_token', patch.staff_viewer_token.trim()]);
  }
  if (patch.staff_allowed_banks !== undefined) {
    if (!Array.isArray(patch.staff_allowed_banks)) {
      throw new Error('Danh sách ngân hàng thu ngân phải là một mảng');
    }
    const cleanBanks = patch.staff_allowed_banks.map((b) => String(b).trim().toUpperCase()).filter(Boolean);
    entries.push(['staff_allowed_banks', JSON.stringify(cleanBanks)]);
  }
  if (patch.app_title !== undefined) {
    entries.push(['app_title', String(patch.app_title).trim().slice(0, 80)]);
  }
  if (patch.shop_name !== undefined) {
    entries.push(['shop_name', String(patch.shop_name).trim().slice(0, 80)]);
  }
  if (patch.shop_phone !== undefined) {
    entries.push(['shop_phone', String(patch.shop_phone).trim().slice(0, 40)]);
  }
  if (patch.shop_address !== undefined) {
    entries.push(['shop_address', String(patch.shop_address).trim().slice(0, 160)]);
  }
  if (patch.shop_email !== undefined) {
    entries.push(['shop_email', String(patch.shop_email).trim().slice(0, 120)]);
  }
  if (patch.shop_tax_id !== undefined) {
    entries.push(['shop_tax_id', String(patch.shop_tax_id).trim().slice(0, 40)]);
  }
  if (patch.shop_refund_policy !== undefined) {
    entries.push(['shop_refund_policy', String(patch.shop_refund_policy).trim().slice(0, 500)]);
  }
  if (patch.checkout_tax_note !== undefined) {
    entries.push(['checkout_tax_note', String(patch.checkout_tax_note).trim().slice(0, 160)]);
  }
  if (patch.public_mask_customer_name !== undefined) {
    entries.push(['public_mask_customer_name', Boolean(patch.public_mask_customer_name) ? 'true' : 'false']);
  }
  if (patch.receipt_footer !== undefined) {
    entries.push(['receipt_footer', String(patch.receipt_footer).trim().slice(0, 160)]);
  }
  if (patch.qr_subtitle !== undefined) {
    entries.push(['qr_subtitle', String(patch.qr_subtitle).trim().slice(0, 120)]);
  }
  if (patch.qr_preset_tags !== undefined) {
    if (!Array.isArray(patch.qr_preset_tags)) {
      throw new Error('Danh sách mẫu nội dung QR phải là một mảng');
    }
    const cleanTags = Array.from(
      new Set(
        patch.qr_preset_tags
          .map((t) => String(t).trim().toUpperCase().slice(0, 32))
          .filter(Boolean),
      ),
    ).slice(0, 20);
    entries.push(['qr_preset_tags', JSON.stringify(cleanTags)]);
  }
  if (patch.bill_prefix !== undefined) {
    const cleanBillPrefix = sanitizeBillPrefix(patch.bill_prefix, '');
    if (!cleanBillPrefix) {
      throw new Error('Tiền tố số hoá đơn chỉ gồm chữ cái không dấu hoặc số (tối đa 10 ký tự)');
    }
    entries.push(['bill_prefix', cleanBillPrefix]);
    if (patch.order_prefixes === undefined) {
      const current = await getSettings(db, env);
      if (!current.order_prefixes.includes(cleanBillPrefix)) {
        entries.push(['order_prefixes', JSON.stringify([...current.order_prefixes, cleanBillPrefix])]);
      }
    }
  }
  if (patch.bill_seq_mode !== undefined) {
    if (patch.bill_seq_mode !== 'date_random' && patch.bill_seq_mode !== 'counter' && patch.bill_seq_mode !== 'random') {
      throw new Error('Kiểu tạo số hoá đơn không hợp lệ');
    }
    entries.push(['bill_seq_mode', patch.bill_seq_mode]);
  }
  if (patch.bill_next_seq !== undefined) {
    const seq = Math.floor(Number(patch.bill_next_seq));
    if (!Number.isFinite(seq) || seq < 1 || seq > 9_999_999) {
      throw new Error('Số thứ tự hoá đơn tiếp theo phải nằm trong khoảng 1 đến 9.999.999');
    }
    entries.push(['bill_next_seq', String(seq)]);
  }
  if (patch.catalog_api_url !== undefined || patch.catalog_api_key !== undefined) {
    const allowLocal = env.ALLOW_LOCAL_WEBHOOKS === 'true';
    const currentCatalogSettings = await getSettings(db, env);
    let nextCatalogUrl = currentCatalogSettings.catalog_api_url;

    if (patch.catalog_api_url !== undefined) {
      const cleanCatalogUrl = String(patch.catalog_api_url || '').trim().slice(0, 500);
      if (cleanCatalogUrl) {
        assertAllowedWebhookUrl(cleanCatalogUrl, allowLocal);
      }
      nextCatalogUrl = cleanCatalogUrl;
      entries.push(['catalog_api_url', cleanCatalogUrl]);
    }

    if (patch.catalog_api_key !== undefined && typeof patch.catalog_api_key !== 'string') {
      throw new Error('API Key nguồn sản phẩm không hợp lệ');
    }

    const catalogKeyRes = resolveOriginBoundSecret({
      storedUrl: currentCatalogSettings.catalog_api_url,
      storedSecret: currentCatalogSettings.catalog_api_key,
      targetUrl: nextCatalogUrl,
      submittedSecret: patch.catalog_api_key,
      allowLocal,
      secretLabel: 'API Key nguồn sản phẩm',
    });
    if (catalogKeyRes.shouldUpdate) {
      entries.push(['catalog_api_key', catalogKeyRes.secret]);
    }
  }
  if (patch.catalog_mapping !== undefined) {
    entries.push(['catalog_mapping', JSON.stringify(sanitizeCatalogMapping(patch.catalog_mapping))]);
  }
  if (patch.catalog_preset_items !== undefined) {
    if (!Array.isArray(patch.catalog_preset_items)) {
      throw new Error('Danh sách món / dịch vụ phải là một mảng');
    }
    const cleanItems = normalizeCatalogPayload(patch.catalog_preset_items).slice(0, 300);
    entries.push(['catalog_preset_items', JSON.stringify(cleanItems)]);
  }
  if (patch.receipt_logo !== undefined) {
    if (typeof patch.receipt_logo !== 'string') {
      throw new Error('Dữ liệu logo hoá đơn không hợp lệ');
    }
    const trimmedLogo = patch.receipt_logo.trim();
    if (!trimmedLogo) {
      entries.push(['receipt_logo', '']);
    } else {
      const cleanLogo = sanitizeReceiptLogoDataUrl(trimmedLogo);
      if (!cleanLogo) {
        throw new Error('Ảnh logo không hợp lệ hoặc vượt quá dung lượng cho phép (tối đa ~100KB PNG/JPG/WebP)');
      }
      entries.push(['receipt_logo', cleanLogo]);
    }
  }
  if (patch.receipt_style !== undefined) {
    const cleanStyle = sanitizeReceiptStyle(patch.receipt_style);
    entries.push(['receipt_style', JSON.stringify(cleanStyle)]);
  }
  if (patch.halftone_presets !== undefined) {
    const cleanPresets = parseHalftonePresets(patch.halftone_presets);
    entries.push(['halftone_presets', JSON.stringify(cleanPresets)]);
  }
  if (patch.mcp_enabled !== undefined) {
    entries.push(['mcp_enabled', patch.mcp_enabled ? 'true' : 'false']);
  }
  if (patch.mcp_allow_write !== undefined) {
    entries.push(['mcp_allow_write', patch.mcp_allow_write ? 'true' : 'false']);
  }
  if (patch.mcp_allow_money_routing !== undefined) {
    entries.push(['mcp_allow_money_routing', patch.mcp_allow_money_routing ? 'true' : 'false']);
  }
  if (patch.mcp_api_key !== undefined) {
    if (typeof patch.mcp_api_key !== 'string' || patch.mcp_api_key.trim().length < 16) {
      throw new Error('Khoá MCP API Key phải có ít nhất 16 ký tự');
    }
    entries.push(['mcp_api_key', patch.mcp_api_key.trim()]);
  }
  if (patch.mcp_disabled_groups !== undefined) {
    if (!Array.isArray(patch.mcp_disabled_groups)) {
      throw new Error('Danh sách nhóm công cụ MCP bị tắt phải là một mảng');
    }
    const cleanGroups: McpToolGroupId[] = [];
    const seenGroups = new Set<McpToolGroupId>();
    for (const rawGroup of patch.mcp_disabled_groups) {
      const group = String(rawGroup).trim() as McpToolGroupId;
      if (!VALID_MCP_TOOL_GROUPS.has(group)) {
        throw new Error(`Nhóm công cụ MCP không hợp lệ: ${group}`);
      }
      if (!seenGroups.has(group)) {
        seenGroups.add(group);
        cleanGroups.push(group);
      }
    }
    entries.push(['mcp_disabled_groups', JSON.stringify(cleanGroups)]);
  }
  if (patch.google_auth_enabled !== undefined) {
    entries.push(['google_auth_enabled', patch.google_auth_enabled ? 'true' : 'false']);
  }
  if (patch.google_client_id !== undefined) {
    if (typeof patch.google_client_id !== 'string') {
      throw new Error('Google Client ID không hợp lệ');
    }
    const cleanClientId = patch.google_client_id.trim();
    if (cleanClientId && (cleanClientId.length > 256 || /[\s\u0000-\u001f\u007f]/.test(cleanClientId))) {
      throw new Error('Google Client ID không hợp lệ');
    }
    entries.push(['google_client_id', cleanClientId]);
  }
  if (patch.admin_allowed_emails !== undefined) {
    if (!Array.isArray(patch.admin_allowed_emails)) {
      throw new Error('Danh sách email quản trị được phép phải là một mảng');
    }
    const { valid, invalid } = normalizeEmailItems(patch.admin_allowed_emails);
    if (invalid.length > 0) {
      throw new Error(`Email quản trị không hợp lệ: ${invalid[0]}`);
    }
    entries.push(['admin_allowed_emails', JSON.stringify(valid.slice(0, 50))]);
  }
  let nextInboundEmail: string | undefined;
  let nextBackupForward: string | undefined;
  if (patch.inbound_email_address !== undefined) {
    const cleanAddr = String(patch.inbound_email_address).trim().toLowerCase().slice(0, 120);
    if (cleanAddr && !/^(?:\*|[^\s@]+)@[^\s@]+\.[a-z0-9-]{2,}$/i.test(cleanAddr)) {
      throw new Error('Địa chỉ email nhận biến động cố định không hợp lệ');
    }
    nextInboundEmail = cleanAddr;
    entries.push(['inbound_email_address', cleanAddr]);
  }
  if (patch.email_backup_forward_to !== undefined) {
    const cleanFwd = String(patch.email_backup_forward_to).trim().toLowerCase().slice(0, 120);
    if (cleanFwd && !/^[^\s@]+@[^\s@]+\.[a-z0-9-]{2,}$/i.test(cleanFwd)) {
      throw new Error('Địa chỉ email nhận bản sao dự phòng không hợp lệ');
    }
    nextBackupForward = cleanFwd;
    entries.push(['email_backup_forward_to', cleanFwd]);
  }

  if (nextInboundEmail !== undefined || nextBackupForward !== undefined) {
    const currentSettings = await getSettings(db, env);
    const effectiveInbound = (nextInboundEmail ?? currentSettings.inbound_email_address).trim().toLowerCase();
    const effectiveBackup = (nextBackupForward ?? currentSettings.email_backup_forward_to).trim().toLowerCase();
    if (effectiveInbound && effectiveBackup) {
      if (effectiveInbound === effectiveBackup) {
        throw new Error('Email dự phòng không được trùng với địa chỉ nhận biến động cố định (tránh lặp mail)');
      }
      if (effectiveInbound.startsWith('*@')) {
        const catchAllDomain = effectiveInbound.slice(2);
        if (catchAllDomain && effectiveBackup.endsWith(`@${catchAllDomain}`)) {
          throw new Error('Email dự phòng không được thuộc tên miền đang bật Catch-all (tránh lặp mail)');
        }
      }
    }
  }

  if (patch.allowed_domains !== undefined) {
    const invalidDomains = findInvalidDomainTokens(patch.allowed_domains);
    if (invalidDomains.length > 0) {
      throw new Error(`Tên miền không hợp lệ: ${invalidDomains.slice(0, 3).join(', ')}`);
    }
    const cleanDomains = parseAllowedDomains(patch.allowed_domains);
    entries.push(['allowed_domains', JSON.stringify(cleanDomains)]);
  }
  if (patch.domain_lock_enabled !== undefined) {
    entries.push(['domain_lock_enabled', patch.domain_lock_enabled ? 'true' : 'false']);
  }
  if (patch.enabled_modules !== undefined) {
    entries.push(['enabled_modules', JSON.stringify(normalizeEnabledModules(patch.enabled_modules))]);
  }
  if (patch.sidebar_layout !== undefined) {
    entries.push(['sidebar_layout', JSON.stringify(normalizeSidebarLayout(patch.sidebar_layout))]);
  }
  if (entries.length > 0) {
    entries.push(['settings_revision', `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`]);
  }

  if (entries.length > 0) {
    await db.batch(
      entries.map(([k, v]) =>
        db
          .prepare(
            'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          )
          .bind(k, v, now),
      ),
    );
    invalidateSettingsCache(db);
  }

  return getSettings(db, env);
}

/** Load Universal Notification Parser JSON config from settings (with 5s isolate cache). */
export async function getUniversalParserConfig(db: D1Database): Promise<UniversalParserConfig> {
  await ensureSchema(db);
  const dbKey = db as unknown as object;
  const cached = universalParserCache.get(dbKey);
  const nowMs = Date.now();
  if (cached && cached.expiresAt > nowMs) {
    return cached.value;
  }
  const row = await db
    .prepare("SELECT value FROM settings WHERE key = 'universal_parser_config' LIMIT 1")
    .first<{ value?: string }>();
  const config = row?.value ? parseUniversalParserConfigJson(row.value) : { ...DEFAULT_UNIVERSAL_PARSER_CONFIG };
  universalParserCache.set(dbKey, { value: config, expiresAt: nowMs + SETTINGS_CACHE_TTL_MS });
  return config;
}

/** Persist Universal Notification Parser JSON config into settings and refresh isolate cache. */
export async function saveUniversalParserConfig(
  db: D1Database,
  config: UniversalParserConfig,
): Promise<UniversalParserConfig> {
  await ensureSchema(db);
  const normalized = parseUniversalParserConfigJson(JSON.stringify(config));
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    )
    .bind('universal_parser_config', JSON.stringify(normalized), nowIso)
    .run();
  universalParserCache.set(db as unknown as object, {
    value: normalized,
    expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
  });
  return normalized;
}

export interface TransactionQueryFilters {
  page?: number;
  limit?: number;
  search?: string;
  bank_code?: string;
  type?: string;
  source?: string;
  webhook_status?: string;
  date_from?: string;
  date_to?: string;
  tag_id?: number;
  tag_ids?: number[];
  exclude_hidden?: boolean;
  report_visibility?: 'all' | 'visible' | 'hidden';
  wallet_id?: number;
  category_id?: number;
}

function vnDateStartUtcIso(ymd: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd.trim())) return null;
  const d = new Date(`${ymd.trim()}T00:00:00.000+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function vnDateEndUtcIso(ymd: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd.trim())) return null;
  const d = new Date(`${ymd.trim()}T23:59:59.999+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Extract safe FTS5 prefix-AND query tokens (length >= 2) or return null to fall back to LIKE. */
export function buildFtsMatchQuery(rawSearch: string): string | null {
  const trimmed = rawSearch.trim();
  if (trimmed.length <= 1) return null;
  // Short masked suffixes (e.g. ***1234, xxx8899, XX1234) need substring LIKE matching
  if (/^[xX*_-]+\d{2,6}$/.test(trimmed)) return null;
  const rawTokens = trimmed.match(/[\p{L}\p{N}_-]+/gu);
  if (!rawTokens || rawTokens.length === 0) return null;
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    const core = tok.replace(/[_-]+/g, '');
    if (core.length < 2) continue;
    const clean = tok.replace(/"/g, '');
    if (clean) tokens.push(`"${clean}"*`);
    if (tokens.length >= 10) break;
  }
  return tokens.length > 0 ? tokens.join(' AND ') : null;
}

export function buildTransactionWhere(
  filters: TransactionQueryFilters,
  useFts = false,
): { whereSql: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.bank_code) {
    clauses.push('bank_code = ?');
    params.push(filters.bank_code.toUpperCase());
  }
  if (filters.wallet_id && Number.isInteger(Number(filters.wallet_id)) && Number(filters.wallet_id) > 0) {
    clauses.push('wallet_id = ?');
    params.push(Math.trunc(Number(filters.wallet_id)));
  }
  if (filters.category_id !== undefined && Number.isInteger(Number(filters.category_id))) {
    const cid = Math.trunc(Number(filters.category_id));
    if (cid === 0) {
      clauses.push('category_id IS NULL');
    } else if (cid > 0) {
      clauses.push('(category_id = ? OR category_id IN (SELECT id FROM categories WHERE parent_id = ?))');
      params.push(cid, cid);
    }
  }
  if (filters.type === 'credit' || filters.type === 'debit') {
    clauses.push('transaction_type = ?');
    params.push(filters.type);
  }
  if (filters.source) {
    clauses.push('source = ?');
    params.push(filters.source);
  }
  if (filters.webhook_status) {
    clauses.push('webhook_status = ?');
    params.push(filters.webhook_status);
  }
  if (filters.date_from) {
    const startIso = vnDateStartUtcIso(filters.date_from) || `${filters.date_from}T00:00:00.000Z`;
    clauses.push('transaction_date >= ?');
    params.push(startIso);
  }
  if (filters.date_to) {
    const endIso = vnDateEndUtcIso(filters.date_to) || `${filters.date_to}T23:59:59.999Z`;
    clauses.push('transaction_date <= ?');
    params.push(endIso);
  }
  const rawTagIds = [
    ...(filters.tag_id ? [filters.tag_id] : []),
    ...(Array.isArray(filters.tag_ids) ? filters.tag_ids : []),
  ]
    .map((v) => Math.floor(Number(v)))
    .filter((v) => Number.isInteger(v) && v > 0);
  const uniqueTagIds = Array.from(new Set(rawTagIds));
  if (uniqueTagIds.length === 1) {
    clauses.push('id IN (SELECT transaction_id FROM transaction_tag_links WHERE tag_id = ?)');
    params.push(uniqueTagIds[0]);
  } else if (uniqueTagIds.length > 1) {
    const ph = uniqueTagIds.map(() => '?').join(', ');
    clauses.push(`id IN (SELECT transaction_id FROM transaction_tag_links WHERE tag_id IN (${ph}))`);
    params.push(...uniqueTagIds);
  }
  if (filters.report_visibility === 'hidden') {
    clauses.push('COALESCE(exclude_from_report, 0) = 1');
  } else if (filters.report_visibility === 'visible' || filters.exclude_hidden) {
    clauses.push('COALESCE(exclude_from_report, 0) = 0');
  }
  if (filters.search?.trim()) {
    const rawSearch = filters.search.trim();
    const ftsQuery = useFts ? buildFtsMatchQuery(rawSearch) : null;
    if (/^GD\d{6}(?:-[A-Z0-9]{1,4})?$/i.test(rawSearch)) {
      const upper = rawSearch.toUpperCase();
      clauses.push('tx_code >= ? AND tx_code < ?');
      params.push(upper, `${upper}\uffff`);
    } else if (ftsQuery) {
      clauses.push('id IN (SELECT rowid FROM transactions_fts WHERE transactions_fts MATCH ?)');
      params.push(ftsQuery);
    } else {
      const escaped = rawSearch.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const like = `%${escaped}%`;
      clauses.push(
        "(tx_code LIKE ? ESCAPE '\\' OR order_id LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\' OR account_number LIKE ? ESCAPE '\\' OR reference_code LIKE ? ESCAPE '\\' OR sender_name LIKE ? ESCAPE '\\')",
      );
      params.push(like, like, like, like, like, like, like);
    }
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

export async function listTransactions(
  db: D1Database,
  filters: TransactionQueryFilters,
): Promise<{ data: TransactionRecord[]; total: number; page: number; limit: number }> {
  await ensureSchema(db);
  const page = Math.max(1, Number(filters.page || 1));
  const limit = Math.min(500, Math.max(1, Number(filters.limit || 30)));
  const offset = (page - 1) * limit;
  const { whereSql, params } = buildTransactionWhere(filters, ftsAvailableDbs.has(db as unknown as object));

  const countStmt =
    whereSql === ''
      ? db.prepare('SELECT total_count AS cnt FROM tx_global_stats WHERE id = 1')
      : db.prepare(`SELECT COUNT(*) AS cnt FROM transactions ${whereSql}`).bind(...params);

  const dataStmt = db
    .prepare(
      `SELECT ${TX_SUMMARY_COLUMNS} FROM transactions ${whereSql} ORDER BY transaction_date DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...params, limit, offset);

  const [countRes, dataRes] = await db.batch([countStmt, dataStmt]);
  const countRow = countRes.results[0] as { cnt?: number } | undefined;
  const rows = (dataRes.results as Record<string, unknown>[]).map(mapTransactionRow);
  await attachTagsToTransactions(db, rows);

  return {
    data: rows,
    total: Number(countRow?.cnt || 0),
    page,
    limit,
  };
}

export interface TransactionReportSummary {
  credit: number;
  debit: number;
  creditCount: number;
  debitCount: number;
  excludedCount: number;
  byBank: Array<{ bank_name: string; credit: number; debit: number; count: number }>;
  topDebitTags: Array<{ tag_id: number; tag_name: string; amount: number; count: number }>;
}

export async function getTransactionReportSummary(
  db: D1Database,
  filters: { date_from?: string; date_to?: string },
): Promise<TransactionReportSummary> {
  await ensureSchema(db);
  const { whereSql, params } = buildTransactionWhere(filters, false);

  const bankAggStmt = db
    .prepare(
      `SELECT
        COALESCE(NULLIF(TRIM(bank_name), ''), bank_code, 'Khác') AS bank_name,
        transaction_type,
        COALESCE(exclude_from_report, 0) AS excluded,
        SUM(amount) AS total_amount,
        COUNT(*) AS tx_count
       FROM transactions
       ${whereSql}
       GROUP BY COALESCE(NULLIF(TRIM(bank_name), ''), bank_code, 'Khác'), transaction_type, COALESCE(exclude_from_report, 0)`,
    )
    .bind(...params);

  const tagWherePrefix = whereSql ? `${whereSql.replace(/^WHERE\s+/i, '')} AND ` : '';
  const tagAggStmt = db
    .prepare(
      `SELECT
        tg.id AS tag_id,
        tg.name AS tag_name,
        SUM(t.amount) AS total_amount,
        COUNT(*) AS tx_count
       FROM transactions t
       JOIN transaction_tag_links tl ON tl.transaction_id = t.id
       JOIN transaction_tags tg ON tg.id = tl.tag_id
       WHERE ${tagWherePrefix.replace(/transaction_date/g, 't.transaction_date')}COALESCE(t.exclude_from_report, 0) = 0
         AND t.transaction_type = 'debit'
       GROUP BY tg.id, tg.name
       ORDER BY total_amount DESC, tx_count DESC
       LIMIT 5`,
    )
    .bind(...params);

  const [bankAggRes, tagAggRes] = await db.batch([bankAggStmt, tagAggStmt]);

  let credit = 0;
  let debit = 0;
  let creditCount = 0;
  let debitCount = 0;
  let excludedCount = 0;
  const byBankMap = new Map<string, { credit: number; debit: number; count: number }>();

  for (const raw of (bankAggRes.results || []) as Array<Record<string, unknown>>) {
    const cnt = Number(raw.tx_count || 0);
    const amt = Number(raw.total_amount || 0);
    const excluded = Number(raw.excluded || 0) === 1;
    if (excluded) {
      excludedCount += cnt;
      continue;
    }
    const bankName = String(raw.bank_name || 'Khác');
    const isDebit = raw.transaction_type === 'debit';
    if (isDebit) {
      debit += amt;
      debitCount += cnt;
    } else {
      credit += amt;
      creditCount += cnt;
    }
    const entry = byBankMap.get(bankName) || { credit: 0, debit: 0, count: 0 };
    if (isDebit) entry.debit += amt;
    else entry.credit += amt;
    entry.count += cnt;
    byBankMap.set(bankName, entry);
  }

  const byBank = Array.from(byBankMap.entries())
    .map(([bank_name, stats]) => ({ bank_name, ...stats }))
    .sort((a, b) => b.count - a.count || (b.debit + b.credit) - (a.debit + a.credit));

  const topDebitTags = ((tagAggRes.results || []) as Array<Record<string, unknown>>)
    .map((r) => ({
      tag_id: Number(r.tag_id || 0),
      tag_name: String(r.tag_name || ''),
      amount: Number(r.total_amount || 0),
      count: Number(r.tx_count || 0),
    }))
    .filter((t) => t.tag_name && t.amount > 0);

  return {
    credit,
    debit,
    creditCount,
    debitCount,
    excludedCount,
    byBank,
    topDebitTags,
  };
}

export async function getTransactionDetail(db: D1Database, id: number): Promise<TransactionRecord | null> {
  await ensureSchema(db);
  const [txRes, delivRes] = await db.batch([
    db.prepare('SELECT * FROM transactions WHERE id = ?').bind(id),
    db.prepare('SELECT * FROM webhook_deliveries WHERE transaction_id = ? ORDER BY id DESC').bind(id),
  ]);
  const row = (txRes.results?.[0] as Record<string, unknown> | undefined) ?? null;
  if (!row) return null;
  const tx = mapTransactionRow(row);
  tx.deliveries = ((delivRes.results || []) as Record<string, unknown>[]).map(mapDeliveryRow);
  await attachTagsToTransactions(db, [tx]);
  const originDebt = await db
    .prepare(
      'SELECT id, direction, counterparty_name, title, status, principal_amount, paid_amount FROM debts WHERE linked_transaction_id = ? ORDER BY id DESC LIMIT 1',
    )
    .bind(id)
    .first<Record<string, unknown>>();
  if (originDebt) {
    tx.linked_debt = {
      id: Number(originDebt.id),
      direction: originDebt.direction === 'borrow' ? 'borrow' : 'lend',
      counterparty_name: String(originDebt.counterparty_name || ''),
      title: String(originDebt.title || ''),
      status: String(originDebt.status || 'open') as DebtStatus,
      remaining_amount: Math.max(0, Number(originDebt.principal_amount || 0) - Number(originDebt.paid_amount || 0)),
      link_role: 'origin',
    };
  } else {
    const payDebt = await db
      .prepare(
        `SELECT d.id, d.direction, d.counterparty_name, d.title, d.status, d.principal_amount, d.paid_amount
         FROM debt_payments p
         JOIN debts d ON d.id = p.debt_id
         WHERE p.linked_transaction_id = ?
         ORDER BY p.id DESC LIMIT 1`,
      )
      .bind(id)
      .first<Record<string, unknown>>();
    if (payDebt) {
      tx.linked_debt = {
        id: Number(payDebt.id),
        direction: payDebt.direction === 'borrow' ? 'borrow' : 'lend',
        counterparty_name: String(payDebt.counterparty_name || ''),
        title: String(payDebt.title || ''),
        status: String(payDebt.status || 'open') as DebtStatus,
        remaining_amount: Math.max(0, Number(payDebt.principal_amount || 0) - Number(payDebt.paid_amount || 0)),
        link_role: 'payment',
      };
    } else {
      tx.linked_debt = null;
    }
  }
  return tx;
}

const ALLOWED_TAG_COLORS = new Set([
  '#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#0891b2', '#475569',
]);

async function attachTagsToTransactions(db: D1Database, txs: TransactionRecord[]): Promise<void> {
  if (txs.length === 0) return;
  const ids = txs.map((t) => t.id);
  const map = new Map<number, TransactionTagRecord[]>();
  for (const t of txs) {
    t.tags = [];
    map.set(t.id, t.tags);
  }
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await db
      .prepare(
        `SELECT tl.transaction_id, tg.id, tg.name, tg.color, tg.created_at
         FROM transaction_tag_links tl
         JOIN transaction_tags tg ON tg.id = tl.tag_id
         WHERE tl.transaction_id IN (${placeholders})
         ORDER BY tg.name ASC`,
      )
      .bind(...chunk)
      .all<Record<string, unknown>>();
    for (const r of results) {
      const list = map.get(Number(r.transaction_id));
      if (list) {
        list.push({
          id: Number(r.id),
          name: String(r.name || ''),
          color: String(r.color || '#2563eb'),
          created_at: String(r.created_at || ''),
        });
      }
    }
  }
}

export async function listTransactionTags(db: D1Database): Promise<TransactionTagRecord[]> {
  await ensureSchema(db);
  const { results } = await db
    .prepare(
      `SELECT tg.id, tg.name, tg.color, tg.created_at, COUNT(tl.transaction_id) AS tx_count
       FROM transaction_tags tg
       LEFT JOIN transaction_tag_links tl ON tl.tag_id = tg.id
       GROUP BY tg.id
       ORDER BY tx_count DESC, LOWER(tg.name) ASC, tg.name ASC`,
    )
    .all<Record<string, unknown>>();
  return results.map((r) => ({
    id: Number(r.id),
    name: String(r.name || ''),
    color: String(r.color || '#2563eb'),
    count: Number(r.tx_count || 0),
    created_at: String(r.created_at || ''),
  }));
}

export async function createTransactionTag(
  db: D1Database,
  input: { name: string; color?: string },
): Promise<TransactionTagRecord> {
  await ensureSchema(db);
  const name = String(input.name || '').replace(/\s+/g, ' ').trim();
  if (!name) throw new TransactionValidationError('Tên thẻ không được để trống');
  if (name.length > 40) throw new TransactionValidationError('Tên thẻ tối đa 40 ký tự');
  const rawColor = String(input.color || '#2563eb').trim().toLowerCase();
  const color = /^#[0-9a-f]{6}$/.test(rawColor) ? rawColor : ALLOWED_TAG_COLORS.has(rawColor) ? rawColor : '#2563eb';
  const existing = await db
    .prepare('SELECT id, name, color, created_at FROM transaction_tags WHERE name = ? LIMIT 1')
    .bind(name)
    .first<Record<string, unknown>>();
  if (existing) {
    return {
      id: Number(existing.id),
      name: String(existing.name),
      color: String(existing.color),
      created_at: String(existing.created_at),
    };
  }
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare('INSERT INTO transaction_tags (name, color, created_at) VALUES (?, ?, ?)')
    .bind(name, color, nowIso)
    .run();
  return {
    id: Number(res.meta.last_row_id),
    name,
    color,
    count: 0,
    created_at: nowIso,
  };
}

export async function deleteTransactionTag(db: D1Database, tagId: number): Promise<boolean> {
  await ensureSchema(db);
  await db.prepare('DELETE FROM transaction_tag_links WHERE tag_id = ?').bind(tagId).run();
  const res = await db.prepare('DELETE FROM transaction_tags WHERE id = ?').bind(tagId).run();
  return Number(res.meta.changes || 0) > 0;
}

export async function setTransactionTags(db: D1Database, txId: number, tagIds: number[]): Promise<TransactionTagRecord[]> {
  await ensureSchema(db);
  const cleanTagIds = Array.from(
    new Set(tagIds.map((v) => Math.floor(Number(v))).filter((v) => Number.isInteger(v) && v > 0)),
  ).slice(0, 30);
  const statements: D1PreparedStatement[] = [
    db.prepare('DELETE FROM transaction_tag_links WHERE transaction_id = ?').bind(txId),
  ];
  const nowIso = new Date().toISOString();
  for (const tagId of cleanTagIds) {
    statements.push(
      db
        .prepare('INSERT OR IGNORE INTO transaction_tag_links (transaction_id, tag_id, created_at) VALUES (?, ?, ?)')
        .bind(txId, tagId, nowIso),
    );
  }
  await db.batch(statements);
  const detail = await getTransactionDetail(db, txId);
  return detail?.tags || [];
}

export async function bulkTagTransactions(
  db: D1Database,
  txIds: number[],
  tagId: number,
  action: 'add' | 'remove' = 'add',
): Promise<number> {
  await ensureSchema(db);
  const cleanTxIds = Array.from(
    new Set(txIds.map((v) => Math.floor(Number(v))).filter((v) => Number.isInteger(v) && v > 0)),
  ).slice(0, 200);
  if (cleanTxIds.length === 0 || !Number.isInteger(tagId) || tagId <= 0) return 0;
  const nowIso = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  if (action === 'remove') {
    for (let i = 0; i < cleanTxIds.length; i += 90) {
      const chunk = cleanTxIds.slice(i, i + 90);
      const placeholders = chunk.map(() => '?').join(', ');
      statements.push(
        db
          .prepare(`DELETE FROM transaction_tag_links WHERE tag_id = ? AND transaction_id IN (${placeholders})`)
          .bind(tagId, ...chunk),
      );
    }
  } else {
    for (const txId of cleanTxIds) {
      statements.push(
        db
          .prepare('INSERT OR IGNORE INTO transaction_tag_links (transaction_id, tag_id, created_at) VALUES (?, ?, ?)')
          .bind(txId, tagId, nowIso),
      );
    }
  }
  await db.batch(statements);
  return cleanTxIds.length;
}

export class TransactionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransactionValidationError';
  }
}

function normalizeNullableStringPatch(
  raw: unknown,
  existingVal: string | null,
  maxLen: number,
  uppercase = false,
): string | null {
  if (raw === undefined) return existingVal;
  if (raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const bounded = trimmed.slice(0, maxLen);
  return uppercase ? bounded.toUpperCase() : bounded;
}

function normalizeTransactionDatePatch(raw: unknown, existingIso: string): string {
  if (raw === undefined) return existingIso;
  const s = String(raw ?? '').trim();
  if (!s) throw new TransactionValidationError('Thời gian giao dịch không hợp lệ');
  let normalized = s;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) {
    normalized = `${s}:00+07:00`;
  } else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}$/.test(s)) {
    normalized = `${s.replace(' ', 'T')}+07:00`;
  }
  if (!Number.isFinite(Date.parse(normalized))) {
    throw new TransactionValidationError('Thời gian giao dịch không hợp lệ');
  }
  return normalized;
}

export interface CreateManualTransactionInput {
  transaction_type: 'credit' | 'debit';
  amount: number;
  bank_code?: string;
  bank_name?: string;
  account_number?: string | null;
  description?: string;
  note?: string | null;
  order_id?: string | null;
  reference_code?: string | null;
  balance_after?: number | null;
  transaction_date?: string;
  sender_name?: string | null;
  exclude_from_report?: boolean;
  wallet_id?: number | null;
  image_data_url?: string | null;
}

const STORED_IMAGE_DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeStoredImageDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 600000) return null;
  if (!STORED_IMAGE_DATA_URL_RE.test(trimmed)) return null;
  return trimmed;
}

export async function createManualTransaction(
  db: D1Database,
  input: CreateManualTransactionInput,
): Promise<TransactionRecord> {
  await ensureSchema(db);
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Số tiền phải là số dương lớn hơn 0');
  }
  const direction: 'credit' | 'debit' = input.transaction_type === 'credit' ? 'credit' : 'debit';
  const rawCode = String(input.bank_code || 'CASH').trim().toUpperCase() || 'CASH';
  const bankInfo = rawCode === 'CASH' ? null : findBank(rawCode);
  const bankCode = bankInfo?.code || rawCode;
  let bankName = String(input.bank_name || '').trim() || (bankCode === 'CASH' ? 'Tiền mặt / Ghi tay' : bankInfo?.shortName || bankCode);
  let accountNumber = input.account_number ? normalizeAccountNumber(input.account_number) : null;

  if (bankCode !== 'CASH') {
    const saved = await listBankAccounts(db);
    const matched = matchSavedBankAccount(bankCode, accountNumber, saved);
    if (matched) {
      accountNumber = normalizeAccountNumber(matched.account_number);
      if (!input.bank_name?.trim()) bankName = matched.bank_name;
    }
  }

  const nowIso = new Date().toISOString();
  const txDateIso = (() => {
    if (input.transaction_date?.trim()) {
      const parsedMs = Date.parse(input.transaction_date.trim());
      if (Number.isFinite(parsedMs)) return new Date(parsedMs).toISOString();
    }
    return nowIso;
  })();

  const description = String(input.description || '').trim().slice(0, 300) || (direction === 'credit' ? 'Thu tiền thủ công' : 'Chi tiền thủ công');
  const note = input.note ? String(input.note).trim().slice(0, 500) || null : null;
  const senderName = input.sender_name ? String(input.sender_name).trim().slice(0, 120) : null;
  const excludeFlag = input.exclude_from_report ? 1 : 0;
  let walletId =
    input.wallet_id !== null && input.wallet_id !== undefined && Number(input.wallet_id) > 0
      ? Math.trunc(Number(input.wallet_id))
      : null;
  if (input.wallet_id === undefined) {
    const activeWallets = await listActiveWallets(db);
    const autoWallet = matchWalletForTransaction(
      { bank_code: bankCode, bank_name: bankName, account_number: accountNumber, description },
      activeWallets,
    );
    if (autoWallet) walletId = autoWallet.id;
  }

  const orderId = input.order_id ? String(input.order_id).trim().slice(0, 80) || null : null;
  const referenceCode = input.reference_code ? String(input.reference_code).trim().slice(0, 120) || null : null;
  const balanceAfter =
    input.balance_after !== null && input.balance_after !== undefined && Number.isFinite(Number(input.balance_after))
      ? Math.round(Number(input.balance_after))
      : null;

  const imageDataUrl = sanitizeStoredImageDataUrl(input.image_data_url);
  const txCode = generateDisplayCode('GD', txDateIso);
  const ins = await db
    .prepare(
      `INSERT INTO transactions (
        tx_code, order_id, reference_code, amount, bank_code, bank_name, account_number,
        sender_name, transaction_type, transaction_date, description, note, balance_after,
        parse_method, source, webhook_status, exclude_from_report, wallet_id, image_data_url, raw_data, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'manual', 'no_endpoint', ?, ?, ?, ?, ?)`,
    )
    .bind(
      txCode,
      orderId,
      referenceCode,
      amount,
      bankCode,
      bankName,
      accountNumber,
      senderName,
      direction,
      txDateIso,
      description,
      note,
      balanceAfter,
      excludeFlag,
      walletId,
      imageDataUrl,
      JSON.stringify({ source: 'manual', bank_code: bankCode, account_number: accountNumber, wallet_id: walletId }),
      nowIso,
    )
    .run();

  const txId = Number(ins.meta.last_row_id);
  invalidateTransactionCaches(db);
  const detail = await getTransactionDetail(db, txId);
  if (!detail) throw new Error('Không thể đọc lại giao dịch vừa tạo');
  return detail;
}

export async function updateTransaction(
  db: D1Database,
  id: number,
  patch: Record<string, unknown>,
): Promise<{
  transaction: TransactionRecord;
  updated_payment_links: PaymentLinkRecord[];
  core_changed: boolean;
} | null> {
  await ensureSchema(db);
  const existing = await getTransactionDetail(db, id);
  if (!existing) return null;

  let nextAmount = existing.amount;
  if (patch.amount !== undefined) {
    const n = Number(patch.amount);
    const rounded = Math.round(n);
    if (!Number.isFinite(n) || rounded <= 0 || rounded > 1_000_000_000_000) {
      throw new TransactionValidationError('Số tiền giao dịch phải là số nguyên lớn hơn 0');
    }
    nextAmount = rounded;
  }

  let nextType: TransactionDirection = existing.transaction_type;
  if (patch.transaction_type !== undefined) {
    const rawType = String(patch.transaction_type ?? '').trim().toLowerCase();
    if (rawType !== 'credit' && rawType !== 'debit') {
      throw new TransactionValidationError('Loại giao dịch không hợp lệ');
    }
    nextType = rawType;
  }

  let nextBankCode = existing.bank_code;
  if (patch.bank_code !== undefined) {
    const code = String(patch.bank_code ?? '').trim().toUpperCase().slice(0, 24);
    if (!code) {
      throw new TransactionValidationError('Mã ngân hàng không được để trống');
    }
    nextBankCode = code;
  }

  let nextBankName = existing.bank_name;
  if (patch.bank_name !== undefined && String(patch.bank_name ?? '').trim()) {
    nextBankName = String(patch.bank_name).trim().slice(0, 80);
  } else if (nextBankCode !== existing.bank_code) {
    nextBankName = findBank(nextBankCode)?.shortName || nextBankCode;
  }

  const nextAccount = normalizeNullableStringPatch(patch.account_number, existing.account_number, 40);
  const nextOrderId = normalizeNullableStringPatch(patch.order_id, existing.order_id, 64, true);
  const nextRef = normalizeNullableStringPatch(patch.reference_code, existing.reference_code, 80);
  const nextSender = normalizeNullableStringPatch(patch.sender_name, existing.sender_name, 120);
  const nextDescription = normalizeNullableStringPatch(patch.description, existing.description, 500);
  const nextNote = normalizeNullableStringPatch(patch.note, existing.note ?? null, 500);
  const nextImageDataUrl =
    patch.image_data_url !== undefined
      ? sanitizeStoredImageDataUrl(patch.image_data_url)
      : existing.image_data_url ?? null;

  let nextBalance = existing.balance_after;
  if (patch.balance_after !== undefined) {
    if (patch.balance_after === null || patch.balance_after === '') {
      nextBalance = null;
    } else {
      const nb = Number(patch.balance_after);
      const roundedBal = Math.round(nb);
      if (!Number.isFinite(nb) || roundedBal < 0 || roundedBal > 10_000_000_000_000) {
        throw new TransactionValidationError('Số dư sau giao dịch không hợp lệ');
      }
      nextBalance = roundedBal;
    }
  }

  const nextDate = normalizeTransactionDatePatch(patch.transaction_date, existing.transaction_date);
  const nextExcludeFromReport =
    patch.exclude_from_report !== undefined
      ? Boolean(patch.exclude_from_report)
      : Boolean(existing.exclude_from_report);

  const coreChanged =
    nextAmount !== existing.amount ||
    nextType !== existing.transaction_type ||
    nextBankCode !== existing.bank_code ||
    nextBankName !== existing.bank_name ||
    nextAccount !== existing.account_number ||
    nextOrderId !== existing.order_id ||
    nextRef !== existing.reference_code ||
    nextSender !== existing.sender_name ||
    nextDescription !== existing.description ||
    nextBalance !== existing.balance_after ||
    nextDate !== existing.transaction_date;

  await db
    .prepare(
      `UPDATE transactions
       SET amount = ?, transaction_type = ?, bank_code = ?, bank_name = ?, account_number = ?,
           order_id = ?, reference_code = ?, sender_name = ?, description = ?, note = ?, balance_after = ?, transaction_date = ?,
           exclude_from_report = ?, image_data_url = ?
       WHERE id = ?`,
    )
    .bind(
      nextAmount,
      nextType,
      nextBankCode,
      nextBankName,
      nextAccount,
      nextOrderId,
      nextRef,
      nextSender,
      nextDescription,
      nextNote,
      nextBalance,
      nextDate,
      nextExcludeFromReport ? 1 : 0,
      nextImageDataUrl,
      id,
    )
    .run();

  const updatedLinks: PaymentLinkRecord[] = [];
  const nextTx: TransactionRecord = {
    ...existing,
    amount: nextAmount,
    transaction_type: nextType,
    bank_code: nextBankCode,
    bank_name: nextBankName,
    account_number: nextAccount,
    order_id: nextOrderId,
    reference_code: nextRef,
    sender_name: nextSender,
    description: nextDescription,
    note: nextNote,
    image_data_url: nextImageDataUrl,
    balance_after: nextBalance,
    transaction_date: nextDate,
    exclude_from_report: nextExcludeFromReport,
  };

  const prevLinkRow = await db
    .prepare("SELECT * FROM payment_links WHERE matched_tx_id = ? AND status != 'cancelled' LIMIT 1")
    .bind(id)
    .first<Record<string, unknown>>();
  const nowIso = new Date().toISOString();

  if (prevLinkRow) {
    const prevLink = mapPaymentLinkRow(prevLinkRow);
    const oldContrib = existing.transaction_type === 'credit' ? Math.max(0, existing.amount) : 0;
    const stillMatches =
      nextTx.transaction_type === 'credit' &&
      (!nextTx.order_id || nextTx.order_id.toUpperCase() === prevLink.order_code.toUpperCase());
    const nextPaid = Math.max(0, prevLink.paid_amount - oldContrib + (stillMatches ? nextTx.amount : 0));

    let nextStatus: PaymentLinkStatus;
    if (nextPaid <= 0) {
      nextStatus = prevLink.expires_at && prevLink.expires_at <= nowIso ? 'expired' : 'pending';
    } else if (prevLink.expected_amount <= 0) {
      nextStatus = 'paid';
    } else if (nextPaid < prevLink.expected_amount) {
      nextStatus = 'underpaid';
    } else if (nextPaid > prevLink.expected_amount) {
      nextStatus = 'overpaid';
    } else {
      nextStatus = 'paid';
    }

    const isFullyPaid =
      prevLink.expected_amount <= 0 ? nextPaid > 0 : nextPaid >= prevLink.expected_amount;
    const nextMatchedTxId =
      nextPaid <= 0
        ? null
        : stillMatches
          ? id
          : prevLink.matched_tx_id === id
            ? null
            : prevLink.matched_tx_id;
    const nextPaidAt = nextPaid <= 0 ? null : isFullyPaid ? prevLink.paid_at || nowIso : prevLink.paid_at;

    await db
      .prepare(
        `UPDATE payment_links
         SET paid_amount = ?, status = ?, matched_tx_id = ?, paid_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(nextPaid, nextStatus, nextMatchedTxId, nextPaidAt, nowIso, prevLink.id)
      .run();

    const refreshedPrevLink = await db
      .prepare('SELECT * FROM payment_links WHERE id = ?')
      .bind(prevLink.id)
      .first<Record<string, unknown>>();
    if (refreshedPrevLink) {
      updatedLinks.push(mapPaymentLinkRow(refreshedPrevLink));
    }

    if (!stillMatches && nextTx.transaction_type === 'credit') {
      const newlyMatched = await reconcilePaymentLinkForTransaction(db, nextTx);
      if (newlyMatched) updatedLinks.push(newlyMatched);
    }
  } else if (nextTx.transaction_type === 'credit') {
    const newlyMatched = await reconcilePaymentLinkForTransaction(db, nextTx);
    if (newlyMatched) updatedLinks.push(newlyMatched);
  }

  if (Array.isArray(patch.tag_ids)) {
    await setTransactionTags(db, id, patch.tag_ids as number[]);
  }
  invalidateTransactionCaches(db);
  const updatedDetail = await getTransactionDetail(db, id);
  return {
    transaction: updatedDetail ?? nextTx,
    updated_payment_links: updatedLinks,
    core_changed: coreChanged,
  };
}

export async function exportTransactionsCsv(db: D1Database, filters: TransactionQueryFilters): Promise<string> {
  await ensureSchema(db);
  const { whereSql, params } = buildTransactionWhere(filters, ftsAvailableDbs.has(db as unknown as object));
  const { results } = await db
    .prepare(`SELECT ${TX_SUMMARY_COLUMNS} FROM transactions ${whereSql} ORDER BY transaction_date DESC, id DESC LIMIT 5000`)
    .bind(...params)
    .all<Record<string, unknown>>();

  const escapeCsv = (val: unknown) => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    let str = String(val);
    // Neutralize spreadsheet formula execution (=, +, -, @, leading whitespace/tab/CR/LF) when opened in Excel / Calc
    if (/^[\t\r\n ]*[=+\-@]/.test(str) || /^[\t\r\n]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };

  const headers = [
    'ID',
    'Thời gian',
    'Ngân hàng',
    'Số tài khoản',
    'Loại',
    'Số tiền (VND)',
    'Mã đơn',
    'Mã tham chiếu',
    'Người gửi',
    'Nội dung',
    'Nguồn',
    'Trạng thái Webhook',
    'Ẩn báo cáo',
  ];

  const lines = [headers.join(',')];
  for (const r of results) {
    const tx = mapTransactionRow(r);
    lines.push(
      [
        tx.id,
        tx.transaction_date,
        tx.bank_code,
        tx.account_number || '',
        tx.transaction_type,
        tx.amount,
        tx.order_id || '',
        tx.reference_code || '',
        tx.sender_name || '',
        tx.description || '',
        tx.source,
        tx.webhook_status,
        tx.exclude_from_report ? 'Có' : 'Không',
      ]
        .map(escapeCsv)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

function getVietnamDateString(date: Date): string {
  const vn = new Date(date.getTime() + 7 * 3600 * 1000);
  return vn.toISOString().slice(0, 10);
}

function parseAliasesColumn(raw: unknown): string[] {
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const arr = JSON.parse(raw) as unknown;
      if (Array.isArray(arr)) return parseAccountAliases(arr.map((x) => String(x ?? '')));
    } catch {
      // fall through
    }
  }
  return parseAccountAliases(typeof raw === 'string' ? raw : '');
}

function mapBankAccountRow(r: Record<string, unknown>): BankAccountRecord {
  return {
    id: Number(r.id),
    bank_code: String(r.bank_code),
    bank_bin: String(r.bank_bin),
    bank_name: String(r.bank_name),
    account_number: normalizeAccountNumber(r.account_number as string | null | undefined),
    account_holder: String(r.account_holder),
    default_prefix: String(r.default_prefix || 'DH'),
    aliases: parseAliasesColumn(r.aliases_json),
    account_type: (r.account_type === 'credit_card' || r.account_type === 'ewallet' ? r.account_type : 'bank'),
    credit_limit: Math.max(0, Number(r.credit_limit || 0)),
    statement_day: r.statement_day !== null && r.statement_day !== undefined ? Number(r.statement_day) : null,
    payment_due_day: r.payment_due_day !== null && r.payment_due_day !== undefined ? Number(r.payment_due_day) : null,
    cashback_rate_pct: Math.max(0, Number(r.cashback_rate_pct || 0)),
    cashback_cap_monthly: Math.max(0, Number(r.cashback_cap_monthly || 0)),
    due_reminder_enabled: Boolean(Number(r.due_reminder_enabled || 0)),
    due_reminder_days_before: r.due_reminder_days_before !== null && r.due_reminder_days_before !== undefined
      ? Math.max(0, Math.min(30, Number(r.due_reminder_days_before)))
      : 3,
    is_default: Boolean(Number(r.is_default)),
    created_at: String(r.created_at || ''),
  };
}

function resolveAccountSummaryEntry(
  accSummaryMap: Map<string, AccountBalanceSummary>,
  rawBankCode: string,
  rawAccountNumber: string | null | undefined,
  fallbackBankName?: string | null,
  savedAccounts?: BankAccountRecord[],
): { key: string; entry: AccountBalanceSummary } {
  const code = String(rawBankCode || 'OTHER').toUpperCase();
  const rawAcc = normalizeAccountNumber(rawAccountNumber);

  let targetKey: string | undefined;
  if (savedAccounts && savedAccounts.length > 0) {
    const matched = matchSavedBankAccount(code, rawAcc, savedAccounts);
    if (matched) {
      const candidateKey = `${matched.bank_code.toUpperCase()}::${normalizeAccountNumber(matched.account_number)}`;
      if (accSummaryMap.has(candidateKey)) {
        targetKey = candidateKey;
      }
    }
  }

  if (!targetKey && rawAcc) {
    const exactKey = `${code}::${rawAcc}`;
    if (accSummaryMap.has(exactKey)) {
      targetKey = exactKey;
    } else {
      const maskedSuffix = rawAcc.match(/^[xX*]+(\d{2,})$/)?.[1];
      if (maskedSuffix) {
        for (const [k, item] of accSummaryMap.entries()) {
          if (item.bank_code.toUpperCase() === code && normalizeAccountNumber(item.account_number).endsWith(maskedSuffix)) {
            targetKey = k;
            break;
          }
        }
      }
    }
  }

  if (!targetKey) {
    targetKey = `${code}::${rawAcc || 'DEFAULT'}`;
    if (!accSummaryMap.has(targetKey)) {
      accSummaryMap.set(targetKey, {
        bank_code: code,
        bank_name: fallbackBankName?.trim() || findBank(code)?.shortName || code,
        account_number: rawAcc || 'Chưa rõ STK',
        account_holder: null,
        latest_balance: null,
        today_credit: 0,
        today_debit: 0,
        today_count: 0,
        last_tx_at: null,
      });
    }
  }

  return { key: targetKey, entry: accSummaryMap.get(targetKey)! };
}

export async function getDashboardSummary(db: D1Database): Promise<DashboardSummary> {
  await ensureSchema(db);
  const dbKey = db as unknown as object;
  const nowMs = Date.now();
  const cachedDash = dashboardCache.get(dbKey);
  if (cachedDash && cachedDash.expiresAt > nowMs) {
    return cachedDash.value;
  }
  const now = new Date(nowMs);
  const todayVn = getVietnamDateString(now);
  const sevenDaysAgo = new Date(now.getTime() - 6 * 24 * 3600 * 1000);
  const sevenDaysYmd = getVietnamDateString(sevenDaysAgo);
  const sevenDaysStartIso = vnDateStartUtcIso(sevenDaysYmd) || `${sevenDaysYmd}T00:00:00.000Z`;

  const [
    statsRes,
    activeWhRes,
    recentRes,
    weekAggRes,
    confirmationRes,
    savedAccountsRes,
    accSnapRes,
  ] = await db.batch([
    db.prepare('SELECT total_count, wh_success_count, wh_failed_count FROM tx_global_stats WHERE id = 1'),
    db.prepare('SELECT COUNT(*) AS cnt FROM webhooks WHERE is_active = 1'),
    db.prepare(`SELECT ${TX_SUMMARY_COLUMNS} FROM transactions ORDER BY transaction_date DESC, id DESC LIMIT 10`),
    db
      .prepare(
        `SELECT
          substr(datetime(transaction_date, '+7 hours'), 1, 10) AS vn_day,
          transaction_type,
          bank_code,
          COALESCE(account_number, '') AS acc_num,
          SUM(amount) AS total_amt,
          COUNT(*) AS tx_cnt
         FROM transactions
         WHERE transaction_date >= ?
           AND COALESCE(exclude_from_report, 0) = 0
         GROUP BY vn_day, transaction_type, bank_code, acc_num`,
      )
      .bind(sevenDaysStartIso),
    db.prepare(
      `SELECT id, channel, external_event_id, status, sender, recipient, subject, preview, payload_json, error_message, transaction_id, received_at, processed_at
       FROM inbound_events
       WHERE status = 'forward_confirmation'
       ORDER BY id DESC LIMIT 5`,
    ),
    db.prepare('SELECT * FROM bank_accounts ORDER BY is_default DESC, id ASC'),
    db.prepare(
      'SELECT bank_code, account_number, bank_name, last_tx_at, latest_balance, latest_balance_at FROM account_balance_snapshots',
    ),
  ]);

  const totalRow = statsRes.results[0] as
    | { total_count?: number; wh_success_count?: number; wh_failed_count?: number }
    | undefined;
  const activeWhRow = activeWhRes.results[0] as { cnt?: number } | undefined;
  const savedAccounts = (savedAccountsRes.results as Record<string, unknown>[]).map(mapBankAccountRow);
  const recentTxs = (recentRes.results as Record<string, unknown>[]).map(mapTransactionRow);

  const seriesMap = new Map<string, { date: string; credit: number; debit: number; count: number }>();
  for (let i = 6; i >= 0; i--) {
    const d = getVietnamDateString(new Date(now.getTime() - i * 24 * 3600 * 1000));
    seriesMap.set(d, { date: d, credit: 0, debit: 0, count: 0 });
  }

  const creditCardKeys = new Set<string>();
  const registerCreditCardKey = (bankCode?: string | null, accNum?: string | null) => {
    const b = String(bankCode || '').trim().toUpperCase();
    const n = normalizeAccountNumber(accNum || '');
    if (!n) return;
    creditCardKeys.add(`${b}::${n}`);
    if (n.length >= 4) creditCardKeys.add(`${b}::${n.slice(-4)}`);
  };
  for (const acc of savedAccounts) {
    if (acc.account_type === 'credit_card') {
      registerCreditCardKey(acc.bank_code, acc.account_number);
    }
  }
  const isCreditCardTxAccount = (bankCode?: string | null, accNum?: string | null): boolean => {
    const b = String(bankCode || '').trim().toUpperCase();
    const n = normalizeAccountNumber(accNum || '');
    if (!n) return false;
    return creditCardKeys.has(`${b}::${n}`) || (n.length >= 4 && creditCardKeys.has(`${b}::${n.slice(-4)}`));
  };

  const nonCardSavedAccounts = savedAccounts.filter((acc) => acc.account_type !== 'credit_card');
  const accSummaryMap = new Map<string, AccountBalanceSummary>();
  for (const acc of nonCardSavedAccounts) {
    const cleanAcc = normalizeAccountNumber(acc.account_number);
    const key = `${acc.bank_code.toUpperCase()}::${cleanAcc}`;
    accSummaryMap.set(key, {
      bank_code: acc.bank_code,
      bank_name: acc.bank_name,
      account_number: cleanAcc,
      account_holder: acc.account_holder,
      latest_balance: null,
      today_credit: 0,
      today_debit: 0,
      today_count: 0,
      last_tx_at: null,
    });
  }

  // Fallback bank_name lookup from recent transactions
  const recentBankNameByCode = new Map<string, string>();
  for (const tx of recentTxs) {
    const code = tx.bank_code.toUpperCase();
    if (!recentBankNameByCode.has(code) && tx.bank_name) {
      recentBankNameByCode.set(code, tx.bank_name);
    }
  }

  const latestBalanceDates = new Map<string, string>();
  for (const r of accSnapRes.results as Array<{
    bank_code: string;
    account_number: string | null;
    bank_name: string | null;
    last_tx_at: string | null;
    latest_balance: number | null;
    latest_balance_at: string | null;
  }>) {
    const code = String(r.bank_code || 'OTHER').toUpperCase();
    const accNum = r.account_number || null;
    if (isCreditCardTxAccount(code, accNum)) continue;
    const { key, entry } = resolveAccountSummaryEntry(
      accSummaryMap,
      code,
      accNum,
      r.bank_name || recentBankNameByCode.get(code),
      nonCardSavedAccounts,
    );
    if (!entry.last_tx_at || (r.last_tx_at && r.last_tx_at > entry.last_tx_at)) {
      entry.last_tx_at = r.last_tx_at;
    }
    if (r.latest_balance !== null && r.latest_balance !== undefined && r.latest_balance_at) {
      const prevBalDate = latestBalanceDates.get(key);
      if (!prevBalDate || r.latest_balance_at > prevBalDate) {
        latestBalanceDates.set(key, r.latest_balance_at);
        entry.latest_balance = Number(r.latest_balance);
      }
    }
  }

  let todayCredit = 0;
  let todayDebit = 0;
  let todayCount = 0;

  for (const r of weekAggRes.results as Array<{
    vn_day: string;
    transaction_type: string;
    bank_code: string;
    acc_num: string;
    total_amt: number;
    tx_cnt: number;
  }>) {
    const amt = Number(r.total_amt || 0);
    const cnt = Number(r.tx_cnt || 0);
    const bucket = seriesMap.get(r.vn_day);
    if (bucket) {
      if (r.transaction_type === 'debit') bucket.debit += amt;
      else bucket.credit += amt;
      bucket.count += cnt;
    }
    if (r.vn_day === todayVn) {
      if (r.transaction_type === 'debit') todayDebit += amt;
      else todayCredit += amt;
      todayCount += cnt;

      const code = String(r.bank_code || 'OTHER').toUpperCase();
      if (!isCreditCardTxAccount(code, r.acc_num)) {
        const { entry } = resolveAccountSummaryEntry(
          accSummaryMap,
          code,
          r.acc_num,
          recentBankNameByCode.get(code),
          nonCardSavedAccounts,
        );
        if (r.transaction_type === 'debit') entry.today_debit += amt;
        else entry.today_credit += amt;
        entry.today_count += cnt;
      }
    }
  }

  const whOk = Number(totalRow?.wh_success_count || 0);
  const whFail = Number(totalRow?.wh_failed_count || 0);
  const whDenom = whOk + whFail;
  const successRate = whDenom > 0 ? Math.round((whOk / whDenom) * 100) : 100;

  const summary: DashboardSummary = {
    today_credit: todayCredit,
    today_debit: todayDebit,
    today_count: todayCount,
    total_count: Number(totalRow?.total_count || 0),
    webhook_success_count: whOk,
    webhook_failed_count: whFail,
    webhook_success_rate: successRate,
    active_webhooks_count: Number(activeWhRow?.cnt || 0),
    daily_series: Array.from(seriesMap.values()),
    pending_confirmations: (confirmationRes.results as Record<string, unknown>[]).map((r) => mapInboundRow(r, true)),
    recent_transactions: recentTxs,
    account_summaries: Array.from(accSummaryMap.values()),
  };
  dashboardCache.set(dbKey, { value: summary, expiresAt: nowMs + CACHE_TTL_MS });
  return summary;
}

export async function listWebhooks(db: D1Database, onlyActive = false): Promise<WebhookRule[]> {
  await ensureSchema(db);
  const sql = onlyActive
    ? 'SELECT * FROM webhooks WHERE is_active = 1 ORDER BY id ASC'
    : 'SELECT * FROM webhooks ORDER BY id DESC';
  const { results } = await db.prepare(sql).all<Record<string, unknown>>();
  return results.map(mapWebhookRow);
}

export async function getWebhookById(db: D1Database, id: number): Promise<WebhookRule | null> {
  await ensureSchema(db);
  const row = await db.prepare('SELECT * FROM webhooks WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return row ? mapWebhookRow(row) : null;
}

const VALID_PAYLOAD_FORMATS = new Set(['sepay', 'standard', 'custom']);
const VALID_AUTH_TYPES = new Set(['hmac', 'api_key', 'bearer', 'none']);
const VALID_FILTER_TYPES = new Set(['credit', 'debit', 'both']);

function sanitizeStringArray(val: unknown, fieldName: string): string[] {
  if (val === undefined || val === null) return [];
  if (!Array.isArray(val)) throw new Error(`Trường ${fieldName} phải là một mảng chuỗi`);
  return val.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
}

export async function createWebhook(db: D1Database, input: Partial<WebhookRule>): Promise<WebhookRule> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const payloadFormat = input.payload_format || 'sepay';
  const authType = input.auth_type || 'hmac';
  const filterType = input.filter_type || 'credit';
  if (!VALID_PAYLOAD_FORMATS.has(payloadFormat)) throw new Error('Định dạng payload_format không hợp lệ');
  if (!VALID_AUTH_TYPES.has(authType)) throw new Error('Loại xác thực auth_type không hợp lệ');
  if (!VALID_FILTER_TYPES.has(filterType)) throw new Error('Loại lọc filter_type không hợp lệ');
  const filterBanks = sanitizeStringArray(input.filter_banks, 'filter_banks');
  const codePrefixes = sanitizeStringArray(input.code_prefixes, 'code_prefixes');
  const rawMinAmt = Number(input.min_amount || 0);
  const minAmount = Number.isFinite(rawMinAmt) ? Math.max(0, rawMinAmt) : 0;

  const res = await db
    .prepare(
      `INSERT INTO webhooks (
        name, url, http_method, payload_format, auth_type, secret_key, api_key,
        extra_headers, custom_template, filter_type, filter_banks, filter_account,
        code_prefixes, only_with_code, min_amount, require_sepay_ack, is_active,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      String(input.name || 'Webhook').trim(),
      String(input.url || '').trim(),
      String(input.http_method || 'POST').toUpperCase(),
      payloadFormat,
      authType,
      input.secret_key ?? null,
      input.api_key ?? null,
      input.extra_headers ?? null,
      input.custom_template ?? null,
      filterType,
      JSON.stringify(filterBanks),
      typeof input.filter_account === 'string' ? input.filter_account.trim() || null : null,
      JSON.stringify(codePrefixes),
      input.only_with_code ? 1 : 0,
      minAmount,
      input.require_sepay_ack ? 1 : 0,
      input.is_active === undefined ? 1 : input.is_active ? 1 : 0,
      now,
      now,
    )
    .run();
  const created = await getWebhookById(db, Number(res.meta.last_row_id));
  if (!created) throw new Error('Không thể tạo webhook');
  return created;
}

export async function updateWebhook(
  db: D1Database,
  id: number,
  patch: Partial<WebhookRule>,
  allowLocal = false,
): Promise<WebhookRule | null> {
  const existing = await getWebhookById(db, id);
  if (!existing) return null;

  const cleanPatchSecret =
    patch.secret_key !== undefined &&
    (patch.secret_key === null || !isMaskedSecretPlaceholder(String(patch.secret_key)))
      ? patch.secret_key
      : undefined;
  const cleanPatchApiKey =
    patch.api_key !== undefined &&
    (patch.api_key === null || !isMaskedSecretPlaceholder(String(patch.api_key)))
      ? patch.api_key
      : undefined;

  const merged = {
    ...existing,
    ...patch,
    secret_key: cleanPatchSecret !== undefined ? cleanPatchSecret : existing.secret_key,
    api_key: cleanPatchApiKey !== undefined ? cleanPatchApiKey : existing.api_key,
  };
  if (!VALID_PAYLOAD_FORMATS.has(merged.payload_format)) throw new Error('Định dạng payload_format không hợp lệ');
  if (!VALID_AUTH_TYPES.has(merged.auth_type)) throw new Error('Loại xác thực auth_type không hợp lệ');
  if (!VALID_FILTER_TYPES.has(merged.filter_type)) throw new Error('Loại lọc filter_type không hợp lệ');
  const filterBanks = sanitizeStringArray(merged.filter_banks, 'filter_banks');
  const codePrefixes = sanitizeStringArray(merged.code_prefixes, 'code_prefixes');
  const rawMinAmt = Number(merged.min_amount || 0);
  const minAmount = Number.isFinite(rawMinAmt) ? Math.max(0, rawMinAmt) : 0;

  if (patch.url !== undefined) {
    const newOrigin = assertAllowedWebhookUrl(String(merged.url || '').trim(), allowLocal).origin.toLowerCase();
    let oldOrigin: string | null = null;
    try {
      oldOrigin = assertAllowedWebhookUrl(String(existing.url || '').trim(), allowLocal).origin.toLowerCase();
    } catch {
      oldOrigin = null;
    }
    if (oldOrigin !== newOrigin) {
      const carriesApiKey =
        Boolean(existing.api_key && existing.api_key.trim()) &&
        cleanPatchApiKey === undefined &&
        (merged.auth_type === 'api_key' || merged.auth_type === 'bearer');
      const carriesSecretKey =
        Boolean(existing.secret_key && existing.secret_key.trim()) &&
        cleanPatchSecret === undefined &&
        merged.auth_type === 'hmac';
      const carriesExtraHeaders =
        Boolean(existing.extra_headers && existing.extra_headers.trim()) && patch.extra_headers === undefined;
      if (carriesApiKey || carriesSecretKey || carriesExtraHeaders) {
        throw new Error(
          'Khi đổi tên miền URL đích của Webhook, vui lòng nhập lại khoá xác thực / extra_headers tương ứng (hoặc chuyển sang auth_type = none) để bảo vệ thông tin bí mật',
        );
      }
      if (cleanPatchApiKey === undefined) merged.api_key = null;
      if (cleanPatchSecret === undefined) merged.secret_key = null;
      if (patch.extra_headers === undefined) merged.extra_headers = null;
    }
  }

  const now = new Date().toISOString();

  await db
    .prepare(
      `UPDATE webhooks SET
        name = ?, url = ?, http_method = ?, payload_format = ?, auth_type = ?,
        secret_key = ?, api_key = ?, extra_headers = ?, custom_template = ?,
        filter_type = ?, filter_banks = ?, filter_account = ?, code_prefixes = ?,
        only_with_code = ?, min_amount = ?, require_sepay_ack = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      String(merged.name).trim(),
      String(merged.url).trim(),
      String(merged.http_method || 'POST').toUpperCase(),
      merged.payload_format,
      merged.auth_type,
      merged.secret_key ?? null,
      merged.api_key ?? null,
      merged.extra_headers ?? null,
      merged.custom_template ?? null,
      merged.filter_type,
      JSON.stringify(filterBanks),
      typeof merged.filter_account === 'string' ? merged.filter_account.trim() || null : null,
      JSON.stringify(codePrefixes),
      merged.only_with_code ? 1 : 0,
      minAmount,
      merged.require_sepay_ack ? 1 : 0,
      merged.is_active ? 1 : 0,
      now,
      id,
    )
    .run();

  return getWebhookById(db, id);
}

export async function listDeliveries(
  db: D1Database,
  limit = 50,
  status?: string,
): Promise<WebhookDeliveryRecord[]> {
  await ensureSchema(db);
  const capped = Math.min(200, Math.max(1, limit));
  if (status) {
    const { results } = await db
      .prepare('SELECT * FROM webhook_deliveries WHERE status = ? ORDER BY id DESC LIMIT ?')
      .bind(status, capped)
      .all<Record<string, unknown>>();
    return results.map(mapDeliveryRow);
  }
  const { results } = await db
    .prepare('SELECT * FROM webhook_deliveries ORDER BY id DESC LIMIT ?')
    .bind(capped)
    .all<Record<string, unknown>>();
  return results.map(mapDeliveryRow);
}

function mapInboundRow(row: Record<string, unknown>, includePayload: boolean): InboundEventRecord {
  const payload = row.payload_json == null || row.payload_json === '' ? null : String(row.payload_json);
  const hasBodyFlag = row.has_body == null ? null : Number(row.has_body) === 1;
  const rawTxId = row.transaction_id == null ? null : Number(row.transaction_id);
  const txExists = row.tx_exists == null ? true : Number(row.tx_exists) === 1;
  const orphanedTx = rawTxId !== null && !txExists;
  const rawStatus = String(row.status || '');
  const resolvedStatus =
    orphanedTx && (rawStatus === 'processed' || rawStatus === 'duplicate') ? 'skipped' : rawStatus;
  return {
    id: Number(row.id),
    channel: String(row.channel || ''),
    external_event_id: String(row.external_event_id || ''),
    status: resolvedStatus,
    sender: row.sender == null ? null : String(row.sender),
    recipient: row.recipient == null ? null : String(row.recipient),
    subject: row.subject == null ? null : String(row.subject),
    preview: row.preview == null ? null : String(row.preview),
    payload_json: includePayload ? payload : null,
    has_body: hasBodyFlag ?? Boolean(payload && payload.length > 2),
    error_message:
      row.error_message != null
        ? String(row.error_message)
        : orphanedTx
          ? 'Giao dịch liên kết đã bị xóa'
          : null,
    transaction_id: orphanedTx ? null : rawTxId,
    transaction_code: orphanedTx ? null : row.transaction_code ? String(row.transaction_code) : null,
    parse_method: row.parse_method ? (String(row.parse_method) as ParseMethod) : null,
    received_at: String(row.received_at || ''),
    processed_at: orphanedTx ? null : row.processed_at == null ? null : String(row.processed_at),
  };
}

export async function listInboundEvents(
  db: D1Database,
  filters: {
    channel?: string;
    status?: string;
    box?: 'inbox' | 'spam';
    q?: string;
    limit?: number;
    offset?: number;
    includePayload?: boolean;
  } = {},
): Promise<InboundEventRecord[]> {
  await ensureSchema(db);
  const includePayload = filters.includePayload !== false;
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filters.channel) {
    clauses.push('e.channel = ?');
    params.push(filters.channel);
  }
  if (filters.box === 'inbox') {
    clauses.push(
      "(e.status NOT IN ('skipped', 'rejected_spoof') AND NOT (e.transaction_id IS NOT NULL AND t.id IS NULL AND e.status IN ('processed', 'duplicate')))",
    );
  } else if (filters.box === 'spam') {
    clauses.push(
      "(e.status IN ('skipped', 'rejected_spoof') OR (e.transaction_id IS NOT NULL AND t.id IS NULL AND e.status IN ('processed', 'duplicate')))",
    );
  }
  if (filters.status) {
    if (filters.status === 'skipped') {
      clauses.push("(e.status = 'skipped' OR (e.transaction_id IS NOT NULL AND t.id IS NULL AND e.status IN ('processed', 'duplicate')))");
    } else if (filters.status === 'processed' || filters.status === 'duplicate') {
      clauses.push('e.status = ? AND (e.transaction_id IS NULL OR t.id IS NOT NULL)');
      params.push(filters.status);
    } else {
      clauses.push('e.status = ?');
      params.push(filters.status);
    }
  }
  if (filters.q && filters.q.trim()) {
    const escaped = filters.q.trim().replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
    const like = `%${escaped}%`;
    clauses.push(
      "(COALESCE(e.sender, '') LIKE ? ESCAPE '\\' OR COALESCE(e.recipient, '') LIKE ? ESCAPE '\\' OR COALESCE(e.subject, '') LIKE ? ESCAPE '\\' OR COALESCE(e.preview, '') LIKE ? ESCAPE '\\' OR COALESCE(e.error_message, '') LIKE ? ESCAPE '\\')",
    );
    params.push(like, like, like, like, like);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, Number(filters.limit || 50)));
  const offset = Math.max(0, Math.floor(Number(filters.offset || 0)));
  const columns = includePayload
    ? 'e.*, t.tx_code AS transaction_code, CASE WHEN t.id IS NOT NULL THEN 1 ELSE 0 END AS tx_exists'
    : `e.id, e.channel, e.external_event_id, e.status, e.sender, e.recipient, e.subject, e.preview, e.error_message, e.transaction_id, t.tx_code AS transaction_code, e.parse_method, e.received_at, e.processed_at,
       CASE WHEN e.payload_json IS NOT NULL AND length(e.payload_json) > 2 THEN 1 ELSE 0 END AS has_body,
       CASE WHEN t.id IS NOT NULL THEN 1 ELSE 0 END AS tx_exists`;
  const { results } = await db
    .prepare(
      `SELECT ${columns} FROM inbound_events e LEFT JOIN transactions t ON t.id = e.transaction_id ${whereSql} ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...params, limit, offset)
    .all<Record<string, unknown>>();
  return results.map((row) => mapInboundRow(row, includePayload));
}

export async function getInboundEvent(db: D1Database, id: number): Promise<InboundEventRecord | null> {
  await ensureSchema(db);
  const row = await db
    .prepare(
      'SELECT e.*, t.tx_code AS transaction_code, CASE WHEN t.id IS NOT NULL THEN 1 ELSE 0 END AS tx_exists FROM inbound_events e LEFT JOIN transactions t ON t.id = e.transaction_id WHERE e.id = ?',
    )
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) return null;
  if (row.transaction_id != null && Number(row.tx_exists) === 0) {
    await db
      .prepare(
        "UPDATE inbound_events SET status = CASE WHEN status IN ('processed', 'duplicate') THEN 'skipped' ELSE status END, transaction_id = NULL, error_message = COALESCE(error_message, 'Giao dịch liên kết đã bị xóa'), processed_at = NULL WHERE id = ?",
      )
      .bind(id)
      .run();
  }
  return mapInboundRow(row, true);
}

export async function deleteTransactionsByIds(db: D1Database, txIds: number[]): Promise<number> {
  const cleanTxIds = Array.from(
    new Set(txIds.map((v) => Math.floor(Number(v))).filter((v) => Number.isInteger(v) && v > 0)),
  );
  if (cleanTxIds.length === 0) return 0;

  // Find payment links affected either by matched_tx_id or matching order_code before deleting
  const affectedLinkIds = new Set<number>();
  for (let i = 0; i < cleanTxIds.length; i += 90) {
    const chunk = cleanTxIds.slice(i, i + 90);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results: byMatched } = await db
      .prepare(`SELECT id FROM payment_links WHERE matched_tx_id IN (${placeholders})`)
      .bind(...chunk)
      .all<{ id: number }>();
    for (const r of byMatched || []) affectedLinkIds.add(Number(r.id));

    const { results: byOrder } = await db
      .prepare(
        `SELECT DISTINCT p.id FROM payment_links p
         JOIN transactions t ON UPPER(TRIM(COALESCE(t.order_id, ''))) = UPPER(TRIM(p.order_code))
         WHERE t.id IN (${placeholders}) AND t.transaction_type = 'credit' AND TRIM(COALESCE(t.order_id, '')) != ''`,
      )
      .bind(...chunk)
      .all<{ id: number }>();
    for (const r of byOrder || []) affectedLinkIds.add(Number(r.id));
  }

  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < cleanTxIds.length; i += 90) {
    const chunk = cleanTxIds.slice(i, i + 90);
    const placeholders = chunk.map(() => '?').join(', ');
    statements.push(
      db
        .prepare(
          `UPDATE inbound_events SET status = 'skipped', transaction_id = NULL, error_message = 'Giao dịch liên kết đã bị xóa', processed_at = NULL WHERE transaction_id IN (${placeholders})`,
        )
        .bind(...chunk),
      db.prepare(`UPDATE savings_books SET linked_open_tx_id = NULL WHERE linked_open_tx_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE savings_books SET linked_interest_tx_id = NULL WHERE linked_interest_tx_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE savings_books SET linked_settle_tx_id = NULL WHERE linked_settle_tx_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE wallet_transfers SET debit_tx_id = NULL WHERE debit_tx_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE wallet_transfers SET credit_tx_id = NULL WHERE credit_tx_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE wallet_transfers SET fee_tx_id = NULL WHERE fee_tx_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE debts SET linked_transaction_id = NULL WHERE linked_transaction_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE debt_payments SET linked_transaction_id = NULL WHERE linked_transaction_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE precious_holdings SET linked_transaction_id = NULL WHERE linked_transaction_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE credit_card_installments SET origin_transaction_id = NULL WHERE origin_transaction_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE credit_card_installments SET refund_transaction_id = NULL WHERE refund_transaction_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE credit_card_installment_payments SET transaction_id = NULL WHERE transaction_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`UPDATE payment_links SET matched_tx_id = NULL WHERE matched_tx_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`DELETE FROM transaction_tag_links WHERE transaction_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`DELETE FROM webhook_deliveries WHERE transaction_id IN (${placeholders})`).bind(...chunk),
      db.prepare(`DELETE FROM transactions WHERE id IN (${placeholders})`).bind(...chunk),
    );
  }
  await db.batch(statements);

  // Recalculate paid_amount, status, matched_tx_id, and paid_at for affected payment links
  if (affectedLinkIds.size > 0) {
    const nowIso = new Date().toISOString();
    const linkIds = Array.from(affectedLinkIds);
    const recalcStmts: D1PreparedStatement[] = [];
    for (const linkId of linkIds) {
      const link = await db
        .prepare('SELECT id, order_code, expected_amount, status, expires_at FROM payment_links WHERE id = ?')
        .bind(linkId)
        .first<{ id: number; order_code: string; expected_amount: number; status: string; expires_at: string | null }>();
      if (!link || link.status === 'cancelled') continue;
      const agg = await db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS total_paid, MAX(id) AS last_tx_id, MAX(COALESCE(transaction_date, created_at)) AS last_paid_at
           FROM transactions
           WHERE transaction_type = 'credit' AND UPPER(TRIM(COALESCE(order_id, ''))) = UPPER(TRIM(?))`,
        )
        .bind(link.order_code)
        .first<{ total_paid: number; last_tx_id: number | null; last_paid_at: string | null }>();
      const totalPaid = Math.max(0, Math.round(Number(agg?.total_paid || 0)));
      const expected = Math.max(0, Math.round(Number(link.expected_amount || 0)));
      let nextStatus = 'pending';
      if (totalPaid > 0) {
        if (expected <= 0) nextStatus = 'paid';
        else if (totalPaid < expected) nextStatus = 'underpaid';
        else if (totalPaid > expected) nextStatus = 'overpaid';
        else nextStatus = 'paid';
      } else if (link.expires_at && link.expires_at < nowIso) {
        nextStatus = 'expired';
      }
      const nextPaidAt = nextStatus === 'paid' || nextStatus === 'overpaid' ? (agg?.last_paid_at || nowIso) : null;
      recalcStmts.push(
        db
          .prepare(
            'UPDATE payment_links SET paid_amount = ?, status = ?, matched_tx_id = ?, paid_at = ?, updated_at = ? WHERE id = ?',
          )
          .bind(totalPaid, nextStatus, agg?.last_tx_id ?? null, nextPaidAt, nowIso, link.id),
      );
    }
    if (recalcStmts.length > 0) {
      await db.batch(recalcStmts);
    }
  }

  invalidateTransactionCaches(db);
  return cleanTxIds.length;
}

export async function deleteInboundEvent(
  db: D1Database,
  id: number,
  options: { deleteTransaction?: boolean } = {},
): Promise<{ deleted: boolean; deletedTransactions: number }> {
  await ensureSchema(db);
  let deletedTransactions = 0;
  if (options.deleteTransaction) {
    const row = await db
      .prepare('SELECT transaction_id FROM inbound_events WHERE id = ?')
      .bind(id)
      .first<{ transaction_id: number | null }>();
    if (row?.transaction_id) {
      deletedTransactions = await deleteTransactionsByIds(db, [Number(row.transaction_id)]);
    }
  }
  const res = await db.prepare('DELETE FROM inbound_events WHERE id = ?').bind(id).run();
  return { deleted: Number(res.meta.changes || 0) > 0, deletedTransactions };
}

export async function bulkDeleteInboundEvents(
  db: D1Database,
  options: { ids?: number[]; channel?: string; status?: string; all?: boolean; deleteTransaction?: boolean },
): Promise<{ deleted: number; deletedTransactions: number }> {
  await ensureSchema(db);
  if (Array.isArray(options.ids) && options.ids.length > 0) {
    const cleanIds = Array.from(
      new Set(options.ids.map((v) => Math.floor(Number(v))).filter((v) => Number.isInteger(v) && v > 0)),
    ).slice(0, 200);
    if (cleanIds.length === 0) return { deleted: 0, deletedTransactions: 0 };
    const placeholders = cleanIds.map(() => '?').join(', ');
    let deletedTransactions = 0;
    if (options.deleteTransaction) {
      const { results } = await db
        .prepare(`SELECT DISTINCT transaction_id FROM inbound_events WHERE id IN (${placeholders}) AND transaction_id IS NOT NULL`)
        .bind(...cleanIds)
        .all<{ transaction_id: number }>();
      deletedTransactions = await deleteTransactionsByIds(
        db,
        results.map((r) => Number(r.transaction_id)),
      );
    }
    const res = await db
      .prepare(`DELETE FROM inbound_events WHERE id IN (${placeholders})`)
      .bind(...cleanIds)
      .run();
    return { deleted: Number(res.meta.changes || 0), deletedTransactions };
  }

  const clauses: string[] = [];
  const params: unknown[] = [];
  if (options.channel) {
    clauses.push('channel = ?');
    params.push(options.channel);
  }
  if (options.status) {
    clauses.push('status = ?');
    params.push(options.status);
  }
  if (clauses.length === 0 && !options.all) {
    return { deleted: 0, deletedTransactions: 0 };
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  let deletedTransactions = 0;
  if (options.deleteTransaction) {
    const txWhere = clauses.length > 0 ? `${whereSql} AND transaction_id IS NOT NULL` : 'WHERE transaction_id IS NOT NULL';
    const { results } = await db
      .prepare(`SELECT DISTINCT transaction_id FROM inbound_events ${txWhere}`)
      .bind(...params)
      .all<{ transaction_id: number }>();
    deletedTransactions = await deleteTransactionsByIds(
      db,
      results.map((r) => Number(r.transaction_id)),
    );
  }
  const res = await db
    .prepare(`DELETE FROM inbound_events ${whereSql}`)
    .bind(...params)
    .run();
  return { deleted: Number(res.meta.changes || 0), deletedTransactions };
}

export async function listKnownAccounts(db: D1Database): Promise<KnownAccountOption[]> {
  await ensureSchema(db);
  const dbKey = db as unknown as object;
  const now = Date.now();
  const cached = knownAccountsCache.get(dbKey);
  if (cached && cached.expiresAt > now) {
    return cached.value.map((a) => ({ ...a }));
  }
  const saved = await listBankAccounts(db);
  const seen = new Set<string>();
  const out: KnownAccountOption[] = [];

  for (const acc of saved) {
    const code = acc.bank_code.trim().toUpperCase();
    const num = normalizeAccountNumber(acc.account_number);
    if (!code || !num) continue;
    const key = `${code}::${num.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: `saved:${acc.id}`,
      bank_code: code,
      bank_name: acc.bank_name,
      account_number: num,
      account_holder: acc.account_holder || null,
      aliases: acc.aliases || [],
      account_type: acc.account_type || 'bank',
      is_saved: true,
      is_default: acc.is_default,
    });
  }

  const { results } = await db
    .prepare(
      `SELECT bank_code, MAX(bank_name) AS bank_name, account_number
       FROM transactions
       WHERE account_number IS NOT NULL
         AND TRIM(account_number) != ''
         AND bank_code IS NOT NULL
         AND bank_code NOT IN ('', 'CASH', 'OTHER', 'cash', 'other')
       GROUP BY bank_code, account_number
       ORDER BY bank_code ASC, account_number ASC`,
    )
    .all<Record<string, unknown>>();

  for (const row of results) {
    const code = String(row.bank_code || '').trim().toUpperCase();
    const num = normalizeAccountNumber(row.account_number as string | null | undefined);
    if (!code || !num) continue;
    if (matchSavedBankAccount(code, num, saved)) continue;
    const key = `${code}::${num.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const bankName = String(row.bank_name || '').trim() || findBank(code)?.shortName || code;
    out.push({
      id: `tx:${code}:${num}`,
      bank_code: code,
      bank_name: bankName,
      account_number: num,
      account_holder: null,
      is_saved: false,
      is_default: false,
    });
  }

  knownAccountsCache.set(dbKey, { value: out.map((a) => ({ ...a })), expiresAt: now + KNOWN_ACCOUNTS_CACHE_TTL_MS });
  return out;
}

export async function listBankAccounts(db: D1Database): Promise<BankAccountRecord[]> {
  await ensureSchema(db);
  const dbKey = db as unknown as object;
  const now = Date.now();
  const cached = bankAccountsCache.get(dbKey);
  if (cached && cached.expiresAt > now) {
    return cached.value.map((a) => ({ ...a }));
  }
  const { results } = await db
    .prepare('SELECT * FROM bank_accounts ORDER BY is_default DESC, id ASC')
    .all<Record<string, unknown>>();
  const mapped = results.map(mapBankAccountRow);
  bankAccountsCache.set(dbKey, { value: mapped.map((a) => ({ ...a })), expiresAt: now + SETTINGS_CACHE_TTL_MS });
  return mapped;
}

export function mapPaymentLinkRow(row: Record<string, unknown>): PaymentLinkRecord {
  return {
    id: Number(row.id),
    slug: String(row.slug || ''),
    order_code: String(row.order_code || ''),
    title: String(row.title || ''),
    customer_name: row.customer_name ? String(row.customer_name) : null,
    expected_amount: Number(row.expected_amount || 0),
    paid_amount: Number(row.paid_amount || 0),
    discount: Math.max(0, Number(row.discount || 0)),
    items: parseOrderItems(row.items_json),
    status: (row.status as PaymentLinkStatus) || 'pending',
    bank_code: String(row.bank_code || ''),
    bank_bin: String(row.bank_bin || ''),
    bank_name: String(row.bank_name || ''),
    account_number: String(row.account_number || ''),
    account_holder: String(row.account_holder || ''),
    matched_tx_id: row.matched_tx_id !== null && row.matched_tx_id !== undefined ? Number(row.matched_tx_id) : null,
    expires_at: row.expires_at ? String(row.expires_at) : null,
    paid_at: row.paid_at ? String(row.paid_at) : null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

async function expireOverduePaymentLinks(db: D1Database): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      "UPDATE payment_links SET status = 'expired', updated_at = ? WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at < ?",
    )
    .bind(nowIso, nowIso)
    .run();
}

export async function createPaymentLink(
  db: D1Database,
  input: {
    title: string;
    order_code?: string;
    customer_name?: string | null;
    expected_amount?: number;
    discount?: number;
    items?: OrderLineItem[];
    bank_code: string;
    account_number: string;
    account_holder: string;
    expires_in_minutes?: number | null;
  },
): Promise<PaymentLinkRecord> {
  await ensureSchema(db);
  const bank = findBank(input.bank_code);
  if (!bank) throw new Error('Ngân hàng không hợp lệ');
  const accNum = normalizeAccountNumber(input.account_number);
  const accHolder = input.account_holder.trim().toUpperCase();
  if (!accNum || !accHolder) {
    throw new Error('Vui lòng nhập đầy đủ số tài khoản và tên chủ tài khoản');
  }

  const rawCode = (input.order_code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const orderCode = rawCode || `PAY${Math.floor(100000 + Math.random() * 900000)}`;
  const slug = generateRandomSecret('', 7)
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 12)
    .toLowerCase();
  const cleanItems = parseOrderItems(input.items || []);
  const discount = Math.max(0, Math.round(Number(input.discount || 0)));
  const itemsSubtotal = cleanItems.reduce((sum, it) => sum + it.qty * it.price, 0);
  const derivedAmount =
    input.expected_amount !== undefined && Number(input.expected_amount) > 0
      ? Math.round(Number(input.expected_amount))
      : Math.max(0, itemsSubtotal - discount);
  const expectedAmount = Math.max(0, derivedAmount);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresMinutes = Number(input.expires_in_minutes || 0);
  const expiresAt =
    Number.isFinite(expiresMinutes) && expiresMinutes > 0
      ? new Date(now.getTime() + expiresMinutes * 60 * 1000).toISOString()
      : null;

  try {
    const res = await db
      .prepare(
        `INSERT INTO payment_links (
          slug, order_code, title, customer_name, expected_amount, paid_amount, discount, items_json, status,
          bank_code, bank_bin, bank_name, account_number, account_holder,
          expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        slug,
        orderCode,
        input.title.trim() || `Thanh toán ${orderCode}`,
        input.customer_name?.trim() || null,
        expectedAmount,
        discount,
        JSON.stringify(cleanItems),
        bank.code,
        bank.bin,
        bank.shortName,
        accNum,
        accHolder,
        expiresAt,
        nowIso,
        nowIso,
      )
      .run();
    const row = await db
      .prepare('SELECT * FROM payment_links WHERE id = ?')
      .bind(Number(res.meta.last_row_id))
      .first<Record<string, unknown>>();
    if (!row) throw new Error('Không thể tạo link thanh toán');
    return mapPaymentLinkRow(row);
  } catch (err) {
    if (err instanceof Error && /unique/i.test(err.message)) {
      throw new Error(`Mã đơn ${orderCode} đã tồn tại. Vui lòng chọn mã khác.`);
    }
    throw err;
  }
}

export async function listPaymentLinks(
  db: D1Database,
  filters: { status?: string; limit?: number } = {},
): Promise<PaymentLinkRecord[]> {
  await ensureSchema(db);
  await expireOverduePaymentLinks(db);
  const limit = Math.min(200, Math.max(1, Number(filters.limit || 60)));
  if (filters.status) {
    const { results } = await db
      .prepare('SELECT * FROM payment_links WHERE status = ? ORDER BY id DESC LIMIT ?')
      .bind(filters.status, limit)
      .all<Record<string, unknown>>();
    return results.map(mapPaymentLinkRow);
  }
  const { results } = await db
    .prepare('SELECT * FROM payment_links ORDER BY id DESC LIMIT ?')
    .bind(limit)
    .all<Record<string, unknown>>();
  return results.map(mapPaymentLinkRow);
}

export function maskCustomerName(name: string | null): string | null {
  const trimmed = (name || '').trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    const word = parts[0];
    return word.length <= 2 ? `${word[0]}*` : `${word[0]}***`;
  }
  if (parts.length === 2) {
    return `${parts[0][0]}*** ${parts[1]}`;
  }
  return `${parts[0]} *** ${parts[parts.length - 1]}`;
}

export async function getPublicPaymentLinkBySlug(
  db: D1Database,
  slug: string,
  appTitle: string,
  settings?: AppSettings,
): Promise<PublicPaymentCheckout | null> {
  await ensureSchema(db);
  const row = await db
    .prepare('SELECT * FROM payment_links WHERE slug = ?')
    .bind(slug.trim().toLowerCase())
    .first<Record<string, unknown>>();
  if (!row) return null;
  const link = mapPaymentLinkRow(row);
  const nowIso = new Date().toISOString();
  if (link.status === 'pending' && link.expires_at && link.expires_at < nowIso) {
    await db
      .prepare("UPDATE payment_links SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'")
      .bind(nowIso, link.id)
      .run();
    link.status = 'expired';
    link.updated_at = nowIso;
  }
  const remaining =
    link.expected_amount > 0 ? Math.max(0, link.expected_amount - link.paid_amount) : 0;
  const maskedCustomerName =
    settings?.public_mask_customer_name === false
      ? link.customer_name
      : maskCustomerName(link.customer_name);
  return {
    slug: link.slug,
    order_code: link.order_code,
    title: link.title,
    customer_name: maskedCustomerName,
    expected_amount: link.expected_amount,
    paid_amount: link.paid_amount,
    remaining_amount: remaining,
    discount: link.discount,
    items: link.items,
    status: link.status,
    bank_code: link.bank_code,
    bank_bin: link.bank_bin,
    bank_name: link.bank_name,
    account_number: link.account_number,
    account_holder: link.account_holder,
    expires_at: link.expires_at,
    paid_at: link.paid_at,
    app_title: appTitle,
    ...(settings
      ? {
          shop_phone: settings.shop_phone,
          shop_address: settings.shop_address,
          shop_email: settings.shop_email,
          shop_tax_id: settings.shop_tax_id,
          shop_refund_policy: settings.shop_refund_policy,
          checkout_tax_note: settings.checkout_tax_note,
          receipt_footer: settings.receipt_footer,
          receipt_logo: settings.receipt_logo,
          receipt_style: settings.receipt_style,
        }
      : {}),
  };
}

export async function cancelPaymentLink(db: D1Database, id: number): Promise<PaymentLinkRecord | null> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  await db
    .prepare("UPDATE payment_links SET status = 'cancelled', updated_at = ? WHERE id = ? AND status IN ('pending', 'underpaid', 'expired')")
    .bind(nowIso, id)
    .run();
  const row = await db.prepare('SELECT * FROM payment_links WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return row ? mapPaymentLinkRow(row) : null;
}

export async function reconcilePaymentLinkForTransaction(
  db: D1Database,
  tx: TransactionRecord,
): Promise<PaymentLinkRecord | null> {
  if (tx.transaction_type !== 'credit' || tx.amount <= 0) return null;
  await ensureSchema(db);

  let matchedLinkId: number | null = null;
  if (tx.order_id?.trim()) {
    const row = await db
      .prepare(
        "SELECT id, order_code FROM payment_links WHERE order_code = ? AND status IN ('pending', 'underpaid', 'paid', 'expired') LIMIT 1",
      )
      .bind(tx.order_id.trim().toUpperCase())
      .first<{ id: number; order_code: string }>();
    if (row) matchedLinkId = Number(row.id);
  }

  if (matchedLinkId === null && tx.description?.trim()) {
    const upperDesc = tx.description.toUpperCase();
    const tokenSet = new Set<string>();
    for (const tok of upperDesc.match(/[A-Z0-9_-]+/g) || []) tokenSet.add(tok);
    for (const tok of upperDesc.match(/[A-Z0-9_]+/g) || []) tokenSet.add(tok);

    if (tokenSet.size > 0) {
      const { results } = await db
        .prepare("SELECT id, order_code FROM payment_links WHERE status IN ('pending', 'underpaid', 'paid', 'overpaid', 'expired') ORDER BY id DESC LIMIT 100")
        .all<{ id: number; order_code: string }>();
      for (const candidate of results) {
        const code = String(candidate.order_code || '').trim().toUpperCase();
        if (code && tokenSet.has(code)) {
          matchedLinkId = Number(candidate.id);
          break;
        }
      }
    }
  }

  if (matchedLinkId === null) return null;
  const linkId = matchedLinkId;
  const roundedAmount = Math.round(tx.amount);
  const nowIso = new Date().toISOString();

  const upd = await db
    .prepare(
      `UPDATE payment_links
       SET paid_amount = paid_amount + ?,
           status = CASE
             WHEN expected_amount <= 0 THEN 'paid'
             WHEN paid_amount + ? < expected_amount THEN 'underpaid'
             WHEN paid_amount + ? > expected_amount THEN 'overpaid'
             ELSE 'paid'
           END,
           matched_tx_id = ?,
           paid_at = CASE
             WHEN expected_amount <= 0 OR paid_amount + ? >= expected_amount THEN COALESCE(paid_at, ?)
             ELSE paid_at
           END,
           updated_at = ?
       WHERE id = ? AND status IN ('pending', 'underpaid', 'paid', 'overpaid', 'expired')`,
    )
    .bind(roundedAmount, roundedAmount, roundedAmount, tx.id, roundedAmount, nowIso, nowIso, linkId)
    .run();

  if (Number(upd.meta.changes || 0) === 0) {
    return null;
  }

  const updated = await db
    .prepare('SELECT * FROM payment_links WHERE id = ?')
    .bind(linkId)
    .first<Record<string, unknown>>();
  const mappedLink = updated ? mapPaymentLinkRow(updated) : null;
  if (mappedLink && !tx.order_id?.trim()) {
    await db
      .prepare("UPDATE transactions SET order_id = ? WHERE id = ? AND (order_id IS NULL OR order_id = '')")
      .bind(mappedLink.order_code, tx.id)
      .run()
      .catch(() => {});
    tx.order_id = mappedLink.order_code;
  }
  return mappedLink;
}

export async function listSepayApiTransactions(
  db: D1Database,
  params: {
    account_number?: string;
    transaction_date_min?: string;
    transaction_date_max?: string;
    since_id?: number;
    limit?: number;
    reference_number?: string;
    amount_in?: number;
    amount_out?: number;
  },
): Promise<TransactionRecord[]> {
  await ensureSchema(db);
  const clauses: string[] = [];
  const bindings: unknown[] = [];

  if (params.account_number?.trim()) {
    const acc = params.account_number.trim();
    const cleanAcc = normalizeAccountNumber(acc);
    const suffix = cleanAcc.slice(-6);
    if (suffix.length >= 4) {
      const escapedSuffix = suffix.replace(/[\\%_]/g, '\\$&');
      clauses.push("(account_number = ? OR account_number LIKE ? ESCAPE '\\')");
      bindings.push(acc, `%${escapedSuffix}`);
    } else {
      clauses.push('account_number = ?');
      bindings.push(acc);
    }
  }
  if (params.since_id && Number.isFinite(params.since_id)) {
    clauses.push('id > ?');
    bindings.push(Math.floor(params.since_id));
  }
  if (params.reference_number?.trim()) {
    clauses.push('reference_code = ?');
    bindings.push(params.reference_number.trim());
  }
  if (params.amount_in !== undefined && Number.isFinite(params.amount_in) && params.amount_in > 0) {
    clauses.push("transaction_type = 'credit' AND amount = ?");
    bindings.push(Math.round(params.amount_in));
  }
  if (params.amount_out !== undefined && Number.isFinite(params.amount_out) && params.amount_out > 0) {
    clauses.push("transaction_type = 'debit' AND amount = ?");
    bindings.push(Math.round(params.amount_out));
  }
  if (params.transaction_date_min?.trim()) {
    const dMin = new Date(params.transaction_date_min.trim().replace(' ', 'T') + (params.transaction_date_min.includes('T') || params.transaction_date_min.includes('+') ? '' : '+07:00'));
    if (!Number.isNaN(dMin.getTime())) {
      clauses.push('transaction_date >= ?');
      bindings.push(dMin.toISOString());
    }
  }
  if (params.transaction_date_max?.trim()) {
    const dMax = new Date(params.transaction_date_max.trim().replace(' ', 'T') + (params.transaction_date_max.includes('T') || params.transaction_date_max.includes('+') ? '' : '+07:00'));
    if (!Number.isNaN(dMax.getTime())) {
      clauses.push('transaction_date <= ?');
      bindings.push(dMax.toISOString());
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, Number(params.limit || 50)));
  const { results } = await db
    .prepare(`SELECT ${TX_SUMMARY_COLUMNS} FROM transactions ${whereSql} ORDER BY id DESC LIMIT ?`)
    .bind(...bindings, limit)
    .all<Record<string, unknown>>();
  return results.map(mapTransactionRow);
}

export async function listStaffCreditTransactions(
  db: D1Database,
  allowedBanks: string[],
  limit = 40,
): Promise<TransactionRecord[]> {
  await ensureSchema(db);
  const capped = Math.min(100, Math.max(1, limit));
  const normalizedBanks = allowedBanks.map((b) => b.trim().toUpperCase()).filter(Boolean);
  let sql = `SELECT ${TX_SUMMARY_COLUMNS} FROM transactions WHERE transaction_type = 'credit'`;
  const bindings: unknown[] = [];

  if (normalizedBanks.length > 0) {
    sql += ` AND bank_code IN (${normalizedBanks.map(() => '?').join(', ')})`;
    bindings.push(...normalizedBanks);
  }
  sql += ' ORDER BY transaction_date DESC, id DESC LIMIT ?';
  bindings.push(capped);

  const { results } = await db
    .prepare(sql)
    .bind(...bindings)
    .all<Record<string, unknown>>();
  return results.map((r) => ({
    ...mapTransactionRow(r),
    balance_after: null,
    raw_data: null,
  }));
}

export interface McpOauthSessionRow {
  id: number;
  client_id: string;
  client_name: string;
  scope: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
}

export async function listMcpOauthSessions(db: D1Database): Promise<McpOauthSessionRow[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      `SELECT id, client_id, client_name, scope, created_at, expires_at, last_used_at
       FROM mcp_oauth_tokens
       WHERE revoked_at IS NULL AND expires_at > ?
       ORDER BY id DESC`,
    )
    .bind(nowIso)
    .all<Record<string, unknown>>();
  return results.map((r) => ({
    id: Number(r.id),
    client_id: String(r.client_id || ''),
    client_name: String(r.client_name || ''),
    scope: String(r.scope || 'mcp:read'),
    created_at: String(r.created_at || ''),
    expires_at: String(r.expires_at || ''),
    last_used_at: r.last_used_at ? String(r.last_used_at) : null,
  }));
}

export async function revokeMcpOauthSession(db: D1Database, id: number): Promise<boolean> {
  await ensureSchema(db);
  if (!Number.isInteger(id) || id <= 0) return false;
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare('UPDATE mcp_oauth_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
    .bind(nowIso, id)
    .run();
  return Number(res.meta.changes || 0) > 0;
}

function mapAdminSessionRow(
  row: Record<string, unknown>,
  currentSessionId?: string | null,
): AdminSessionRecord {
  const sessionId = String(row.session_id || '');
  const rawMethod = String(row.auth_method || 'password');
  const authMethod: AdminAuthMethod =
    rawMethod === 'google' || rawMethod === 'passkey' || rawMethod === 'cf_access' ? rawMethod : 'password';
  return {
    id: Number(row.id),
    session_id: sessionId,
    auth_method: authMethod,
    user_email: row.user_email ? String(row.user_email) : null,
    ip_address: row.ip_address ? String(row.ip_address) : null,
    user_agent: row.user_agent ? String(row.user_agent) : null,
    created_at: String(row.created_at || ''),
    last_used_at: String(row.last_used_at || ''),
    expires_at: String(row.expires_at || ''),
    is_current: Boolean(currentSessionId && sessionId === currentSessionId),
  };
}

export async function createAdminSessionRecord(
  db: D1Database,
  input: {
    sessionId: string;
    rawToken: string;
    authMethod: AdminAuthMethod;
    userEmail?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    ttlSeconds?: number;
    expiresAt?: string;
  },
): Promise<AdminSessionRecord> {
  await ensureSchema(db);
  const sessionId = input.sessionId.trim();
  if (!sessionId || !input.rawToken) {
    throw new Error('sessionId và rawToken không được rỗng');
  }
  const tokenHash = await sha256Hex(input.rawToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const ttl = input.ttlSeconds ?? 7 * 24 * 3600;
  const expiresAt = input.expiresAt ?? new Date(now.getTime() + ttl * 1000).toISOString();
  const userEmail = input.userEmail ? input.userEmail.trim().toLowerCase().slice(0, 160) : null;
  const ipAddress = input.ipAddress ? input.ipAddress.trim().slice(0, 128) : null;
  const userAgent = input.userAgent ? input.userAgent.trim().slice(0, 512) : null;

  const res = await db
    .prepare(
      `INSERT INTO admin_sessions (
        session_id, session_token_hash, auth_method, user_email, ip_address, user_agent,
        created_at, last_used_at, expires_at, revoked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    )
    .bind(
      sessionId,
      tokenHash,
      input.authMethod,
      userEmail,
      ipAddress,
      userAgent,
      nowIso,
      nowIso,
      expiresAt,
    )
    .run();

  return {
    id: Number(res.meta.last_row_id || 0),
    session_id: sessionId,
    auth_method: input.authMethod,
    user_email: userEmail,
    ip_address: ipAddress,
    user_agent: userAgent,
    created_at: nowIso,
    last_used_at: nowIso,
    expires_at: expiresAt,
    is_current: true,
  };
}

export async function validateTrackedAdminSessionWithTouch(
  db: D1Database,
  sessionId: string,
  rawToken: string,
): Promise<{ active: boolean; needsTouch: boolean }> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId || !rawToken) return { active: false, needsTouch: false };
  const tokenHash = await sha256Hex(rawToken);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const row = await db
    .prepare(
      `SELECT id, last_used_at FROM admin_sessions
       WHERE session_id = ? AND session_token_hash = ? AND revoked_at IS NULL AND expires_at > ?
       LIMIT 1`,
    )
    .bind(cleanId, tokenHash, nowIso)
    .first<{ id: number; last_used_at: string | null }>();
  if (!row) return { active: false, needsTouch: false };
  const lastUsedMs = row.last_used_at ? Date.parse(row.last_used_at) : NaN;
  const needsTouch = !Number.isFinite(lastUsedMs) || nowMs - lastUsedMs >= 10 * 60_000;
  return { active: true, needsTouch };
}

export async function validateTrackedAdminSession(
  db: D1Database,
  sessionId: string,
  rawToken: string,
): Promise<boolean> {
  const { active } = await validateTrackedAdminSessionWithTouch(db, sessionId, rawToken);
  return active;
}

export async function touchAdminSession(db: D1Database, sessionId: string): Promise<void> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId) return;
  await db
    .prepare('UPDATE admin_sessions SET last_used_at = ? WHERE session_id = ? AND revoked_at IS NULL')
    .bind(new Date().toISOString(), cleanId)
    .run();
}

export async function listActiveAdminSessions(
  db: D1Database,
  currentSessionId?: string | null,
): Promise<AdminSessionRecord[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      `SELECT id, session_id, auth_method, user_email, ip_address, user_agent, created_at, last_used_at, expires_at
       FROM admin_sessions
       WHERE revoked_at IS NULL AND expires_at > ?
       ORDER BY last_used_at DESC, id DESC`,
    )
    .bind(nowIso)
    .all<Record<string, unknown>>();
  return results.map((row) => mapAdminSessionRow(row, currentSessionId));
}

export async function revokeAdminSessionByIdWithInfo(
  db: D1Database,
  id: number,
): Promise<{ revoked: boolean; sessionId: string | null }> {
  await ensureSchema(db);
  if (!Number.isInteger(id) || id <= 0) return { revoked: false, sessionId: null };
  const nowIso = new Date().toISOString();
  const [selectRes, updateRes] = await db.batch([
    db.prepare('SELECT session_id FROM admin_sessions WHERE id = ? AND revoked_at IS NULL').bind(id),
    db.prepare('UPDATE admin_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').bind(nowIso, id),
  ]);
  const revoked = Number(updateRes.meta.changes || 0) > 0;
  const firstRow = selectRes.results[0] as { session_id?: string } | undefined;
  const sessionId = revoked && firstRow?.session_id ? String(firstRow.session_id) : null;
  return { revoked, sessionId };
}

export async function revokeAdminSessionById(db: D1Database, id: number): Promise<boolean> {
  const { revoked } = await revokeAdminSessionByIdWithInfo(db, id);
  return revoked;
}

/** Revoke active Google admin sessions globally or outside allowedEmails, returning revoked session_ids. */
export async function revokeGoogleAdminSessions(
  db: D1Database,
  allowedEmails: string[] | null,
): Promise<string[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const cleanAllowed = Array.isArray(allowedEmails)
    ? Array.from(new Set(allowedEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)))
    : [];

  let selectSql = "SELECT session_id FROM admin_sessions WHERE auth_method = 'google' AND revoked_at IS NULL";
  let updateSql = "UPDATE admin_sessions SET revoked_at = ? WHERE auth_method = 'google' AND revoked_at IS NULL";
  const filterParams: unknown[] = [];

  if (cleanAllowed.length > 0) {
    const placeholders = cleanAllowed.map(() => '?').join(', ');
    const emailClause = ` AND (user_email IS NULL OR LOWER(user_email) NOT IN (${placeholders}))`;
    selectSql += emailClause;
    updateSql += emailClause;
    filterParams.push(...cleanAllowed);
  }

  const [selectRes, updateRes] = await db.batch([
    db.prepare(selectSql).bind(...filterParams),
    db.prepare(updateSql).bind(nowIso, ...filterParams),
  ]);
  if (Number(updateRes.meta.changes || 0) === 0) return [];
  return (selectRes.results as Array<{ session_id?: string }>)
    .map((r) => String(r.session_id || ''))
    .filter(Boolean);
}

export async function expireDuePaymentLinks(db: D1Database): Promise<PaymentLinkRecord[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      "SELECT * FROM payment_links WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ? ORDER BY expires_at ASC LIMIT 50",
    )
    .bind(nowIso)
    .all<Record<string, unknown>>();
  if (results.length === 0) return [];

  const expiredList: PaymentLinkRecord[] = [];
  const updates: D1PreparedStatement[] = [];
  for (const row of results) {
    const link = mapPaymentLinkRow(row);
    updates.push(
      db
        .prepare("UPDATE payment_links SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'")
        .bind(nowIso, link.id),
    );
    expiredList.push({ ...link, status: 'expired', updated_at: nowIso });
  }
  await db.batch(updates);
  return expiredList;
}

export async function getNextScheduledWorkEpochMs(db: D1Database): Promise<number | null> {
  await ensureSchema(db);
  const [delivRow, linkRow] = await db.batch([
    db.prepare("SELECT MIN(next_attempt_at) as next_at FROM webhook_deliveries WHERE status = 'pending'"),
    db.prepare(
      "SELECT MIN(expires_at) as next_at FROM payment_links WHERE status = 'pending' AND expires_at IS NOT NULL",
    ),
  ]);
  const candidates = [
    (delivRow.results[0] as { next_at?: string | null } | undefined)?.next_at,
    (linkRow.results[0] as { next_at?: string | null } | undefined)?.next_at,
  ]
    .map((iso) => (iso ? Date.parse(iso) : NaN))
    .filter((ms) => Number.isFinite(ms));
  if (candidates.length === 0) return null;
  return Math.min(...candidates);
}

/** Clean up expired OAuth codes, stale login rate limits, and expired/revoked tokens/sessions older than 7 days. */
export async function pruneExpiredAuthArtifacts(db: D1Database): Promise<void> {
  await ensureSchema(db);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nowSec = Math.floor(nowMs / 1000);
  const cutoff7dIso = new Date(nowMs - 7 * 24 * 3600 * 1000).toISOString();

  await db.batch([
    db.prepare('DELETE FROM mcp_oauth_codes WHERE expires_at < ?').bind(nowIso),
    db.prepare('DELETE FROM auth_rate_limits WHERE window_start < ?').bind(nowSec - LOGIN_WINDOW_SEC * 2),
    db
      .prepare(
        `DELETE FROM mcp_oauth_tokens
         WHERE (revoked_at IS NOT NULL AND revoked_at < ?)
            OR (expires_at < ? AND (refresh_expires_at IS NULL OR refresh_expires_at < ?))`,
      )
      .bind(cutoff7dIso, cutoff7dIso, cutoff7dIso),
    db
      .prepare(
        `DELETE FROM admin_sessions
         WHERE (revoked_at IS NOT NULL AND revoked_at < ?)
            OR expires_at < ?`,
      )
      .bind(cutoff7dIso, cutoff7dIso),
  ]);
}

export async function revokeAdminSessionBySessionId(db: D1Database, sessionId: string): Promise<boolean> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId) return false;
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE session_id = ? AND revoked_at IS NULL')
    .bind(nowIso, cleanId)
    .run();
  return Number(res.meta.changes || 0) > 0;
}

export async function revokeOtherAdminSessions(
  db: D1Database,
  keepSessionId?: string | null,
): Promise<number> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const keep = (keepSessionId || '').trim();
  const res = keep
    ? await db
        .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND session_id != ?')
        .bind(nowIso, keep)
        .run()
    : await db
        .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE revoked_at IS NULL')
        .bind(nowIso)
        .run();
  return Number(res.meta.changes || 0);
}

const VALID_OAUTH_CLIENT_AUTH_METHODS = new Set<McpOauthClientRecord['token_endpoint_auth_method']>([
  'none',
  'client_secret_post',
  'client_secret_basic',
]);

function normalizeManualOauthRedirectUri(rawUri: string): string {
  const trimmed = String(rawUri || '').trim();
  if (!trimmed || trimmed.length > 512 || trimmed.includes('#') || /[\s\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error('redirect_uri không hợp lệ');
  }
  if (trimmed === 'https://chatgpt.com/aip/*' || trimmed === 'https://chat.openai.com/aip/*') {
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('redirect_uri không đúng định dạng URL');
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error('redirect_uri không được chứa thông tin đăng nhập hoặc fragment');
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  if (parsed.protocol === 'https:') {
    assertAllowedWebhookUrl(trimmed, false);
    return parsed.toString();
  }
  if (parsed.protocol === 'http:' && isLoopback) {
    return parsed.toString();
  }
  throw new Error('redirect_uri chỉ hỗ trợ https:// công khai hoặc http://127.0.0.1 / http://localhost');
}

export async function listMcpOauthClients(db: D1Database): Promise<McpOauthClientRecord[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const { results } = await db
    .prepare(
      `SELECT
         c.client_id,
         c.client_name,
         c.redirect_uris_json,
         c.token_endpoint_auth_method,
         c.created_at,
         COUNT(t.id) AS active_tokens,
         MAX(t.last_used_at) AS last_used_at
       FROM mcp_oauth_clients c
       LEFT JOIN mcp_oauth_tokens t
         ON t.client_id = c.client_id AND t.revoked_at IS NULL AND t.expires_at > ?
       GROUP BY c.client_id, c.client_name, c.redirect_uris_json, c.token_endpoint_auth_method, c.created_at
       ORDER BY c.created_at DESC`,
    )
    .bind(nowIso)
    .all<Record<string, unknown>>();

  return results.map((r) => {
    const rawMethod = String(r.token_endpoint_auth_method || 'none');
    const authMethod: McpOauthClientRecord['token_endpoint_auth_method'] = VALID_OAUTH_CLIENT_AUTH_METHODS.has(
      rawMethod as McpOauthClientRecord['token_endpoint_auth_method'],
    )
      ? (rawMethod as McpOauthClientRecord['token_endpoint_auth_method'])
      : 'none';
    return {
      client_id: String(r.client_id || ''),
      client_name: String(r.client_name || ''),
      redirect_uris: parseJsonArray(r.redirect_uris_json),
      token_endpoint_auth_method: authMethod,
      active_tokens: Number(r.active_tokens || 0),
      last_used_at: r.last_used_at ? String(r.last_used_at) : null,
      created_at: String(r.created_at || ''),
    };
  });
}

export async function createManualMcpOauthClient(
  db: D1Database,
  input: {
    client_name: string;
    redirect_uris: string[];
    token_endpoint_auth_method?: McpOauthClientRecord['token_endpoint_auth_method'];
  },
): Promise<{ client: McpOauthClientRecord; clientSecret?: string }> {
  await ensureSchema(db);
  const clientName = String(input.client_name || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, 100);
  if (!clientName) {
    throw new Error('Tên OAuth Client không được để trống');
  }
  if (!Array.isArray(input.redirect_uris) || input.redirect_uris.length === 0 || input.redirect_uris.length > 20) {
    throw new Error('Danh sách redirect_uris phải có từ 1 đến 20 đường dẫn hợp lệ');
  }
  const cleanUris = Array.from(new Set(input.redirect_uris.map(normalizeManualOauthRedirectUri)));
  const authMethod = input.token_endpoint_auth_method ?? 'none';
  if (!VALID_OAUTH_CLIENT_AUTH_METHODS.has(authMethod)) {
    throw new Error('token_endpoint_auth_method không hợp lệ');
  }

  const clientId = generateRandomSecret('mcp_cli_', 12);
  const clientSecret = authMethod === 'none' ? undefined : generateRandomSecret('mcp_sec_', 24);
  const clientSecretHash = clientSecret ? await sha256Hex(clientSecret) : null;
  const createdAt = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO mcp_oauth_clients (
        client_id, client_secret_hash, client_name, redirect_uris_json, token_endpoint_auth_method, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(clientId, clientSecretHash, clientName, JSON.stringify(cleanUris), authMethod, createdAt)
    .run();

  return {
    client: {
      client_id: clientId,
      client_name: clientName,
      redirect_uris: cleanUris,
      token_endpoint_auth_method: authMethod,
      active_tokens: 0,
      last_used_at: null,
      created_at: createdAt,
    },
    ...(clientSecret ? { clientSecret } : {}),
  };
}

export async function deleteMcpOauthClient(db: D1Database, clientId: string): Promise<boolean> {
  await ensureSchema(db);
  const cleanId = (clientId || '').trim();
  if (!cleanId) return false;
  const nowIso = new Date().toISOString();
  const [delClient] = await db.batch([
    db.prepare('DELETE FROM mcp_oauth_clients WHERE client_id = ?').bind(cleanId),
    db
      .prepare('UPDATE mcp_oauth_tokens SET revoked_at = ? WHERE client_id = ? AND revoked_at IS NULL')
      .bind(nowIso, cleanId),
    db.prepare('DELETE FROM mcp_oauth_codes WHERE client_id = ?').bind(cleanId),
  ]);
  return Number(delClient.meta.changes || 0) > 0;
}


export async function applyReportExcludeRulesToExistingTransactions(
  db: D1Database,
  rules: ReportExcludeRule[],
): Promise<{ matched: number; updated: number }> {
  await ensureSchema(db);
  const enabledRules = normalizeReportExcludeRules(rules).filter((r) => r.enabled);
  if (enabledRules.length === 0) return { matched: 0, updated: 0 };

  const { results } = await db
    .prepare(
      `SELECT id, bank_code, bank_name, account_number, sender_name, order_id, description, transaction_type, exclude_from_report
       FROM transactions
       WHERE COALESCE(exclude_from_report, 0) = 0
       ORDER BY id DESC
       LIMIT 2000`,
    )
    .all<Record<string, unknown>>();

  const toExcludeIds: number[] = [];
  for (const row of results) {
    if (
      shouldAutoExcludeFromReport(
        {
          bank_code: row.bank_code ? String(row.bank_code) : null,
          bank_name: row.bank_name ? String(row.bank_name) : null,
          account_number: row.account_number ? String(row.account_number) : null,
          sender_name: row.sender_name ? String(row.sender_name) : null,
          order_id: row.order_id ? String(row.order_id) : null,
          description: row.description ? String(row.description) : null,
          transaction_type: row.transaction_type ? String(row.transaction_type) : null,
        },
        enabledRules,
      )
    ) {
      toExcludeIds.push(Number(row.id));
    }
  }

  let updated = 0;
  for (let i = 0; i < toExcludeIds.length; i += 80) {
    const chunk = toExcludeIds.slice(i, i + 80);
    const placeholders = chunk.map(() => '?').join(', ');
    const res = await db
      .prepare(`UPDATE transactions SET exclude_from_report = 1 WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .run();
    updated += Number(res.meta.changes || 0);
  }
  return { matched: toExcludeIds.length, updated };
}


// ── Quản lý Vay / Nợ (Debts & Loans) ─────────────────────────────────────────

function todayVnIsoDate(): string {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mapDebtPaymentRow(row: Record<string, unknown>): DebtPaymentRecord {
  return {
    id: Number(row.id),
    debt_id: Number(row.debt_id),
    amount: Number(row.amount || 0),
    paid_at: String(row.paid_at || ''),
    note: String(row.note || ''),
    linked_transaction_id: row.linked_transaction_id != null ? Number(row.linked_transaction_id) : null,
    created_at: String(row.created_at || ''),
  };
}

function mapDebtRow(row: Record<string, unknown>, todayIso = todayVnIsoDate()): DebtRecord {
  const principal = Math.max(0, Number(row.principal_amount || 0));
  const paid = Math.max(0, Number(row.paid_amount || 0));
  const interestRate = Math.max(0, Number(row.interest_rate || 0));
  const startedAtStr = String(row.started_at || '').slice(0, 10);
  let accruedInterest = 0;
  if (interestRate > 0 && /^\d{4}-\d{2}-\d{2}$/.test(startedAtStr)) {
    const startMs = Date.parse(`${startedAtStr}T00:00:00Z`);
    const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
    if (Number.isFinite(startMs) && Number.isFinite(todayMs) && todayMs > startMs) {
      const elapsedDays = Math.floor((todayMs - startMs) / 86_400_000);
      accruedInterest = Math.round(principal * (interestRate / 100) * (elapsedDays / 365));
    }
  }
  const totalDue = Math.max(0, principal + accruedInterest - paid);
  const remaining = Math.max(0, principal - paid);
  const status = (String(row.status || 'open') as DebtStatus);
  const dueDate = row.due_date ? String(row.due_date) : null;
  const active = status === 'open' || status === 'partial';
  const soonLimit = addDaysIso(todayIso, 7);
  const isOverdue = Boolean(active && dueDate && dueDate < todayIso);
  const isDueSoon = Boolean(active && dueDate && dueDate >= todayIso && dueDate <= soonLimit);

  return {
    id: Number(row.id),
    direction: (row.direction === 'borrow' ? 'borrow' : 'lend') as DebtDirection,
    counterparty_name: String(row.counterparty_name || ''),
    counterparty_phone: String(row.counterparty_phone || ''),
    title: String(row.title || ''),
    principal_amount: principal,
    paid_amount: paid,
    remaining_amount: remaining,
    interest_rate: interestRate,
    accrued_interest: accruedInterest,
    total_due: totalDue,
    status,
    started_at: String(row.started_at || todayIso),
    due_date: dueDate,
    settled_at: row.settled_at ? String(row.settled_at) : null,
    linked_transaction_id: row.linked_transaction_id != null ? Number(row.linked_transaction_id) : null,
    note: String(row.note || ''),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    is_overdue: isOverdue,
    is_due_soon: isDueSoon,
    payments_count: row.payments_count != null ? Number(row.payments_count) : undefined,
  };
}

async function insertDebtLinkedTransaction(
  db: D1Database,
  opts: {
    amount: number;
    transaction_type: 'credit' | 'debit';
    description: string;
    sender_name: string;
    tx_date_iso?: string;
  },
): Promise<number> {
  const nowIso = new Date().toISOString();
  const txDate = opts.tx_date_iso ? `${opts.tx_date_iso.slice(0, 10)}T12:00:00.000Z` : nowIso;
  const ref = `DEBT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const res = await db
    .prepare(
      `INSERT INTO transactions (
        order_id, reference_code, amount, bank_code, bank_name, account_number,
        sender_name, transaction_type, transaction_date, description, balance_after,
        source, webhook_status, exclude_from_report, raw_data, created_at
      ) VALUES (NULL, ?, ?, 'CASH', 'Sổ Vay/Nợ', NULL, ?, ?, ?, ?, NULL, 'debt', 'no_endpoint', 1, ?, ?)`,
    )
    .bind(
      ref,
      Math.round(opts.amount),
      opts.sender_name || null,
      opts.transaction_type,
      txDate,
      opts.description,
      opts.description,
      nowIso,
    )
    .run();
  return Number(res.meta.last_row_id);
}

export async function listDebts(
  db: D1Database,
  filters?: {
    direction?: string;
    status?: string;
    q?: string;
  },
): Promise<{ items: DebtRecord[]; summary: DebtSummary }> {
  await ensureSchema(db);
  const todayIso = todayVnIsoDate();
  const rowsRes = await db
    .prepare(
      `SELECT d.*,
        (SELECT COUNT(*) FROM debt_payments p WHERE p.debt_id = d.id) AS payments_count
       FROM debts d
       ORDER BY
         CASE WHEN d.status IN ('open', 'partial') THEN 0 ELSE 1 END ASC,
         CASE WHEN d.due_date IS NOT NULL AND d.due_date < ? AND d.status IN ('open', 'partial') THEN 0 ELSE 1 END ASC,
         COALESCE(d.due_date, '9999-12-31') ASC,
         d.id DESC`,
    )
    .bind(todayIso)
    .all();

  const allItems = (rowsRes.results || []).map((r) => mapDebtRow(r as Record<string, unknown>, todayIso));

  const summary: DebtSummary = {
    total_lend_principal: 0,
    total_lend_remaining: 0,
    total_borrow_principal: 0,
    total_borrow_remaining: 0,
    net_balance: 0,
    open_lend_count: 0,
    open_borrow_count: 0,
    overdue_count: 0,
    due_soon_count: 0,
    settled_count: 0,
  };

  for (const item of allItems) {
    if (item.status === 'settled') summary.settled_count += 1;
    if (item.status === 'cancelled') continue;
    if (item.direction === 'lend') {
      summary.total_lend_principal += item.principal_amount;
      summary.total_lend_remaining += item.remaining_amount;
      if (item.status === 'open' || item.status === 'partial') summary.open_lend_count += 1;
    } else {
      summary.total_borrow_principal += item.principal_amount;
      summary.total_borrow_remaining += item.remaining_amount;
      if (item.status === 'open' || item.status === 'partial') summary.open_borrow_count += 1;
    }
    if (item.is_overdue) summary.overdue_count += 1;
    if (item.is_due_soon) summary.due_soon_count += 1;
  }
  summary.net_balance = summary.total_lend_remaining - summary.total_borrow_remaining;

  const dir = filters?.direction?.trim();
  const st = filters?.status?.trim();
  const q = filters?.q?.trim().toLowerCase();

  const filtered = allItems.filter((item) => {
    if (dir === 'lend' || dir === 'borrow') {
      if (item.direction !== dir) return false;
    }
    if (st === 'active') {
      if (item.status !== 'open' && item.status !== 'partial') return false;
    } else if (st === 'overdue') {
      if (!item.is_overdue) return false;
    } else if (st === 'due_soon') {
      if (!item.is_due_soon) return false;
    } else if (st === 'open' || st === 'partial' || st === 'settled' || st === 'cancelled') {
      if (item.status !== st) return false;
    }
    if (q) {
      const hay = `${item.counterparty_name} ${item.counterparty_phone} ${item.title} ${item.note}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return { items: filtered, summary };
}

export async function getDebtById(db: D1Database, id: number): Promise<DebtRecord | null> {
  await ensureSchema(db);
  const row = await db.prepare('SELECT * FROM debts WHERE id = ?').bind(id).first();
  if (!row) return null;
  const paymentsRes = await db
    .prepare('SELECT * FROM debt_payments WHERE debt_id = ? ORDER BY paid_at DESC, id DESC')
    .bind(id)
    .all();
  const debt = mapDebtRow(row as Record<string, unknown>);
  debt.payments = (paymentsRes.results || []).map((r) => mapDebtPaymentRow(r as Record<string, unknown>));
  debt.payments_count = debt.payments.length;
  return debt;
}

export async function createDebt(db: D1Database, input: CreateDebtInput): Promise<DebtRecord> {
  await ensureSchema(db);
  const direction: DebtDirection = input.direction === 'borrow' ? 'borrow' : 'lend';
  const counterpartyName = String(input.counterparty_name || '').trim();
  const title = String(input.title || '').trim();
  const principal = Math.round(Number(input.principal_amount || 0));
  if (!counterpartyName) throw new Error('Vui lòng nhập tên người vay / cho vay');
  if (!title) throw new Error('Vui lòng nhập tiêu đề / nội dung khoản vay');
  if (!Number.isFinite(principal) || principal <= 0) throw new Error('Số tiền gốc phải lớn hơn 0');

  const counterpartyPhone = String(input.counterparty_phone || '').trim();
  const interestRate = Math.max(0, Number(input.interest_rate || 0));
  const startedAt = (input.started_at || todayVnIsoDate()).slice(0, 10);
  const dueDate = input.due_date ? String(input.due_date).slice(0, 10) : null;
  const note = String(input.note || '').trim();
  const nowIso = new Date().toISOString();

  let linkedTxId: number | null = input.linked_transaction_id ? Number(input.linked_transaction_id) : null;
  if (input.create_transaction && !linkedTxId) {
    const txType: 'credit' | 'debit' = direction === 'borrow' ? 'credit' : 'debit';
    const prefix = direction === 'lend' ? 'Cho vay' : 'Đi vay';
    linkedTxId = await insertDebtLinkedTransaction(db, {
      amount: principal,
      transaction_type: txType,
      description: `[${prefix}] ${counterpartyName} - ${title}`,
      sender_name: counterpartyName,
      tx_date_iso: startedAt,
    });
  }

  const ins = await db
    .prepare(
      `INSERT INTO debts (
        direction, counterparty_name, counterparty_phone, title,
        principal_amount, paid_amount, interest_rate, status,
        started_at, due_date, settled_at, linked_transaction_id, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 0, ?, 'open', ?, ?, NULL, ?, ?, ?, ?)`,
    )
    .bind(
      direction,
      counterpartyName,
      counterpartyPhone,
      title,
      principal,
      interestRate,
      startedAt,
      dueDate,
      linkedTxId,
      note,
      nowIso,
      nowIso,
    )
    .run();

  const created = await getDebtById(db, Number(ins.meta.last_row_id));
  if (!created) throw new Error('Không thể tạo khoản vay/nợ');
  return created;
}

export async function updateDebt(db: D1Database, id: number, patch: UpdateDebtInput): Promise<DebtRecord | null> {
  await ensureSchema(db);
  const existing = await getDebtById(db, id);
  if (!existing) return null;

  const direction: DebtDirection = patch.direction ? (patch.direction === 'borrow' ? 'borrow' : 'lend') : existing.direction;
  const counterpartyName = patch.counterparty_name !== undefined ? String(patch.counterparty_name).trim() : existing.counterparty_name;
  const counterpartyPhone = patch.counterparty_phone !== undefined ? String(patch.counterparty_phone).trim() : existing.counterparty_phone;
  const title = patch.title !== undefined ? String(patch.title).trim() : existing.title;
  const principal = patch.principal_amount !== undefined ? Math.round(Number(patch.principal_amount)) : existing.principal_amount;
  const interestRate = patch.interest_rate !== undefined ? Math.max(0, Number(patch.interest_rate || 0)) : existing.interest_rate;
  const startedAt = patch.started_at !== undefined ? String(patch.started_at).slice(0, 10) : existing.started_at;
  const dueDate = patch.due_date !== undefined ? (patch.due_date ? String(patch.due_date).slice(0, 10) : null) : existing.due_date;
  const note = patch.note !== undefined ? String(patch.note).trim() : existing.note;

  if (!counterpartyName) throw new Error('Tên đối tác không được để trống');
  if (!title) throw new Error('Tiêu đề khoản vay không được để trống');
  if (!Number.isFinite(principal) || principal <= 0) throw new Error('Số tiền gốc phải lớn hơn 0');

  let nextStatus: DebtStatus = existing.status;
  let settledAt: string | null = existing.settled_at;
  if (patch.status === 'cancelled') {
    nextStatus = 'cancelled';
  } else if (patch.status === 'settled') {
    nextStatus = 'settled';
    settledAt = settledAt || todayVnIsoDate();
  } else if (patch.status === 'open' || existing.status !== 'cancelled') {
    if (existing.paid_amount >= principal) {
      nextStatus = 'settled';
      settledAt = settledAt || todayVnIsoDate();
    } else if (existing.paid_amount > 0) {
      nextStatus = 'partial';
      settledAt = null;
    } else {
      nextStatus = 'open';
      settledAt = null;
    }
  }

  await db
    .prepare(
      `UPDATE debts
       SET direction = ?, counterparty_name = ?, counterparty_phone = ?, title = ?,
           principal_amount = ?, interest_rate = ?, status = ?, started_at = ?,
           due_date = ?, settled_at = ?, note = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      direction,
      counterpartyName,
      counterpartyPhone,
      title,
      principal,
      interestRate,
      nextStatus,
      startedAt,
      dueDate,
      settledAt,
      note,
      new Date().toISOString(),
      id,
    )
    .run();

  return getDebtById(db, id);
}

export async function deleteDebt(db: D1Database, id: number): Promise<boolean> {
  await ensureSchema(db);
  await db.prepare('DELETE FROM debt_payments WHERE debt_id = ?').bind(id).run();
  const res = await db.prepare('DELETE FROM debts WHERE id = ?').bind(id).run();
  return Number(res.meta.changes || 0) > 0;
}

async function recalculateDebtTotals(db: D1Database, debtId: number): Promise<DebtRecord | null> {
  const debtRow = await db.prepare('SELECT * FROM debts WHERE id = ?').bind(debtId).first();
  if (!debtRow) return null;
  const sumRow = await db
    .prepare('SELECT COALESCE(SUM(amount), 0) AS total_paid FROM debt_payments WHERE debt_id = ?')
    .bind(debtId)
    .first();
  const totalPaid = Math.max(0, Number((sumRow as Record<string, unknown> | null)?.total_paid || 0));
  const principal = Math.max(0, Number((debtRow as Record<string, unknown>).principal_amount || 0));
  const currentStatus = String((debtRow as Record<string, unknown>).status || 'open');

  let nextStatus: DebtStatus = currentStatus === 'cancelled' ? 'cancelled' : 'open';
  let settledAt: string | null = null;
  if (currentStatus !== 'cancelled') {
    if (totalPaid >= principal) {
      nextStatus = 'settled';
      settledAt = String((debtRow as Record<string, unknown>).settled_at || todayVnIsoDate());
    } else if (totalPaid > 0) {
      nextStatus = 'partial';
    } else {
      nextStatus = 'open';
    }
  }

  await db
    .prepare('UPDATE debts SET paid_amount = ?, status = ?, settled_at = ?, updated_at = ? WHERE id = ?')
    .bind(totalPaid, nextStatus, settledAt, new Date().toISOString(), debtId)
    .run();

  return getDebtById(db, debtId);
}

export async function addDebtPayment(
  db: D1Database,
  debtId: number,
  input: CreateDebtPaymentInput,
): Promise<DebtRecord | null> {
  await ensureSchema(db);
  const debt = await getDebtById(db, debtId);
  if (!debt) return null;
  if (debt.status === 'cancelled') {
    throw new Error('Không thể ghi nhận thanh toán cho khoản nợ đã hủy');
  }

  const amount = Math.round(Number(input.amount || 0));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Số tiền trả/thu phải lớn hơn 0');

  const paidAt = (input.paid_at || todayVnIsoDate()).slice(0, 10);
  const note = String(input.note || '').trim();
  const nowIso = new Date().toISOString();

  let linkedTxId: number | null = input.linked_transaction_id ? Number(input.linked_transaction_id) : null;
  if (input.create_transaction && !linkedTxId) {
    // Cho vay (lend) -> thu nợ về = credit; Đi vay (borrow) -> trả nợ = debit
    const txType: 'credit' | 'debit' = debt.direction === 'lend' ? 'credit' : 'debit';
    const prefix = debt.direction === 'lend' ? 'Thu nợ' : 'Trả nợ';
    linkedTxId = await insertDebtLinkedTransaction(db, {
      amount,
      transaction_type: txType,
      description: `[${prefix}] ${debt.counterparty_name} - ${debt.title}${note ? ` (${note})` : ''}`,
      sender_name: debt.counterparty_name,
      tx_date_iso: paidAt,
    });
  }

  await db
    .prepare(
      `INSERT INTO debt_payments (debt_id, amount, paid_at, note, linked_transaction_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(debtId, amount, paidAt, note, linkedTxId, nowIso)
    .run();

  return recalculateDebtTotals(db, debtId);
}

export async function deleteDebtPayment(
  db: D1Database,
  debtId: number,
  paymentId: number,
): Promise<DebtRecord | null> {
  await ensureSchema(db);
  const res = await db
    .prepare('DELETE FROM debt_payments WHERE id = ? AND debt_id = ?')
    .bind(paymentId, debtId)
    .run();
  if (Number(res.meta.changes || 0) === 0) return getDebtById(db, debtId);
  return recalculateDebtTotals(db, debtId);
}

export async function exportDebtsCsv(
  db: D1Database,
  filters?: { direction?: string; status?: string; q?: string },
): Promise<string> {
  const { items } = await listDebts(db, filters);
  const esc = (v: unknown): string => {
    const s = String(v ?? '').replace(/\r?\n/g, ' ');
    return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const statusLabel: Record<DebtStatus, string> = {
    open: 'Chưa trả',
    partial: 'Trả một phần',
    settled: 'Đã tất toán',
    cancelled: 'Đã huỷ',
  };
  const header = [
    'ID',
    'Loại',
    'Đối tác',
    'SĐT / Liên hệ',
    'Khoản vay',
    'Tiền gốc',
    'Đã trả/thu',
    'Còn lại',
    'Lãi suất (%/năm)',
    'Trạng thái',
    'Ngày bắt đầu',
    'Hạn trả',
    'Ngày tất toán',
    'Ghi chú',
  ].join(',');
  const lines = items.map((d) =>
    [
      d.id,
      d.direction === 'lend' ? 'Cho vay (Phải thu)' : 'Đi vay (Phải trả)',
      esc(d.counterparty_name),
      esc(d.counterparty_phone),
      esc(d.title),
      d.principal_amount,
      d.paid_amount,
      d.remaining_amount,
      d.interest_rate,
      esc(d.is_overdue ? `${statusLabel[d.status]} (Quá hạn)` : statusLabel[d.status]),
      d.started_at,
      d.due_date || '',
      d.settled_at || '',
      esc(d.note),
    ].join(','),
  );
  return `\uFEFF${[header, ...lines].join('\n')}`;
}

export { mapDeliveryRow, mapTransactionRow, mapWebhookRow };

export async function deleteBankAccountWithOptions(
  db: D1Database,
  id: number,
  options?: { deleteTransactions?: boolean },
): Promise<{ ok: boolean; deleted_transactions: number }> {
  await ensureSchema(db);
  const accounts = await listBankAccounts(db);
  const target = accounts.find((a) => a.id === id);
  let deletedTransactions = 0;

  if (target && options?.deleteTransactions) {
    const allTx = await db
      .prepare('SELECT id, bank_code, account_number FROM transactions')
      .all<{ id: number; bank_code: string; account_number: string | null }>();
    const matchingIds = (allTx.results || [])
      .filter((tx) => Boolean(matchSavedBankAccount(tx.bank_code, tx.account_number, [target])))
      .map((tx) => tx.id);

    if (matchingIds.length > 0) {
      deletedTransactions = await deleteTransactionsByIds(db, matchingIds);
    }
  }

  await db.batch([
    db
      .prepare(
        'DELETE FROM credit_card_installment_payments WHERE plan_id IN (SELECT id FROM credit_card_installments WHERE card_id = ?)',
      )
      .bind(id),
    db.prepare('DELETE FROM credit_card_installments WHERE card_id = ?').bind(id),
    db.prepare('DELETE FROM bank_accounts WHERE id = ?').bind(id),
  ]);
  invalidateBankAccountsCache(db);
  if (deletedTransactions > 0) {
    invalidateTransactionCaches(db);
  }
  return { ok: true, deleted_transactions: deletedTransactions };
}

export async function listCreditCardSummaries(db: D1Database, now: Date = new Date()) {
  await ensureSchema(db);
  const accounts = await listBankAccounts(db);
  const cards = accounts.filter((a) => a.account_type === 'credit_card');
  if (cards.length === 0) {
    return { cards: [], payment_accounts: accounts.filter((a) => a.account_type !== 'credit_card') };
  }
  const cardTails = Array.from(
    new Set(
      cards
        .map((c) => c.account_number.replace(/\D+/g, '').slice(-4))
        .filter((t) => t.length === 4),
    ),
  );
  let txRows: Record<string, unknown>[] = [];
  if (cardTails.length > 0) {
    const tailConds = cardTails.map(() => `REPLACE(REPLACE(COALESCE(account_number, ''), ' ', ''), '*', '') LIKE ?`).join(' OR ');
    const tailBinds = cardTails.map((t) => `%${t}`);
    const res = await db
      .prepare(
        `SELECT ${TX_SUMMARY_COLUMNS} FROM transactions WHERE (${tailConds}) OR LOWER(COALESCE(description, '')) LIKE '%the%' OR LOWER(COALESCE(description, '')) LIKE '%thẻ%' OR LOWER(COALESCE(description, '')) LIKE '%card%' ORDER BY COALESCE(transaction_date, created_at) DESC, id DESC LIMIT 5000`,
      )
      .bind(...tailBinds)
      .all<Record<string, unknown>>();
    txRows = res.results || [];
  } else {
    const res = await db
      .prepare(
        `SELECT ${TX_SUMMARY_COLUMNS} FROM transactions ORDER BY COALESCE(transaction_date, created_at) DESC, id DESC LIMIT 5000`,
      )
      .all<Record<string, unknown>>();
    txRows = res.results || [];
  }
  const txs = txRows.map(mapTransactionRow);
  const [{ results: instRows }, { results: instPayRows }] = await Promise.all([
    db.prepare('SELECT * FROM credit_card_installments ORDER BY status ASC, id DESC').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM credit_card_installment_payments ORDER BY plan_id ASC, installment_no ASC').all<Record<string, unknown>>(),
  ]);
  const paymentsByPlan = new Map<number, CreditCardInstallmentPaymentRecord[]>();
  for (const pr of instPayRows) {
    const pay: CreditCardInstallmentPaymentRecord = {
      id: Number(pr.id),
      plan_id: Number(pr.plan_id),
      installment_no: Math.max(1, Number(pr.installment_no || 1)),
      due_date: String(pr.due_date || ''),
      amount: Math.max(0, Number(pr.amount || 0)),
      transaction_id: pr.transaction_id != null && Number(pr.transaction_id) > 0 ? Number(pr.transaction_id) : null,
      status: 'paid',
      paid_at: String(pr.paid_at || ''),
      note: String(pr.note || ''),
    };
    const list = paymentsByPlan.get(pay.plan_id) || [];
    list.push(pay);
    paymentsByPlan.set(pay.plan_id, list);
  }
  const instByCard = new Map<number, CreditCardInstallmentRecord[]>();
  for (const r of instRows) {
    const totalAmt = Math.max(0, Number(r.total_amount || 0));
    const totalPay = Math.max(totalAmt, Number(r.total_payable || 0));
    const startDate = String(r.start_date || '');
    const id = Number(r.id);
    const item: CreditCardInstallmentRecord = {
      id,
      card_id: Number(r.card_id),
      title: String(r.title || ''),
      total_amount: totalAmt,
      total_months: Math.max(1, Number(r.total_months || 1)),
      monthly_amount: Math.max(0, Number(r.monthly_amount || 0)),
      paid_months: Math.max(0, Number(r.paid_months || 0)),
      start_date: startDate,
      interest_rate_pct: Math.max(0, Number(r.interest_rate_pct || 0)),
      fee_amount: Math.max(0, Number(r.fee_amount || 0)),
      total_payable: totalPay,
      purchase_date: String(r.purchase_date || ''),
      converted_date: String(r.converted_date || startDate),
      origin_transaction_id: r.origin_transaction_id != null && Number(r.origin_transaction_id) > 0 ? Number(r.origin_transaction_id) : null,
      refund_transaction_id: r.refund_transaction_id != null && Number(r.refund_transaction_id) > 0 ? Number(r.refund_transaction_id) : null,
      payments: paymentsByPlan.get(id) || [],
      note: String(r.note || ''),
      status: r.status === 'completed' ? 'completed' : 'active',
      created_at: String(r.created_at || ''),
    };
    const arr = instByCard.get(item.card_id) || [];
    arr.push(item);
    instByCard.set(item.card_id, arr);
  }
  return {
    cards: cards.map((card) => computeCreditCardSummary(card, txs, now, instByCard.get(card.id) || [])),
    payment_accounts: accounts.filter((a) => a.account_type !== 'credit_card'),
  };
}

export async function repayCreditCard(
  db: D1Database,
  params: {
    cardId: number;
    amount: number;
    fromAccountId?: number | null;
    note?: string;
    paidAt?: string;
  },
): Promise<{ ok: boolean; card_id: number; amount: number }> {
  await ensureSchema(db);
  const amount = Math.round(Number(params.amount || 0));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Số tiền thanh toán thẻ phải lớn hơn 0');
  }
  const accounts = await listBankAccounts(db);
  const card = accounts.find((a) => a.id === params.cardId && a.account_type === 'credit_card');
  if (!card) {
    throw new Error('Không tìm thấy thẻ tín dụng');
  }
  const paidIso = (() => {
    if (params.paidAt) {
      const d = new Date(params.paidAt);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    return new Date().toISOString();
  })();
  const nowIso = new Date().toISOString();
  const noteSuffix = params.note?.trim() ? ` - ${params.note.trim()}` : '';
  const tail = card.account_number.slice(-4);

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO transactions (
          order_id, reference_code, amount, bank_code, bank_name, account_number,
          sender_name, transaction_type, transaction_date, description, balance_after,
          source, webhook_status, exclude_from_report, raw_data, created_at
        ) VALUES (NULL, NULL, ?, ?, ?, ?, NULL, 'credit', ?, ?, NULL, 'manual', 'no_endpoint', 1, '', ?)`,
      )
      .bind(
        amount,
        card.bank_code,
        card.bank_name,
        card.account_number,
        paidIso,
        `Thanh toán dư nợ thẻ ${card.bank_name} (${tail})${noteSuffix}`,
        nowIso,
      ),
  ];

  if (params.fromAccountId) {
    const srcAcc = accounts.find((a) => a.id === params.fromAccountId && a.account_type !== 'credit_card');
    if (srcAcc) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO transactions (
              order_id, reference_code, amount, bank_code, bank_name, account_number,
              sender_name, transaction_type, transaction_date, description, balance_after,
              source, webhook_status, exclude_from_report, raw_data, created_at
            ) VALUES (NULL, NULL, ?, ?, ?, ?, NULL, 'debit', ?, ?, NULL, 'manual', 'no_endpoint', 1, '', ?)`,
          )
          .bind(
            amount,
            srcAcc.bank_code,
            srcAcc.bank_name,
            srcAcc.account_number,
            paidIso,
            `Trả nợ thẻ tín dụng ${card.bank_name} (${tail})${noteSuffix}`,
            nowIso,
          ),
      );
    }
  }

  await db.batch(stmts);
  invalidateTransactionCaches(db);
  return { ok: true, card_id: card.id, amount };
}

export async function convertTransactionToCreditCardRepayment(
  db: D1Database,
  params: {
    transactionId: number;
    cardId: number;
    note?: string;
  },
): Promise<{ ok: boolean; card_id: number; source_transaction_id: number; amount: number }> {
  await ensureSchema(db);
  const tx = await db
    .prepare(
      `SELECT id, amount, bank_code, bank_name, account_number, reference_code,
              transaction_type, transaction_date, description, created_at
       FROM transactions WHERE id = ? LIMIT 1`,
    )
    .bind(params.transactionId)
    .first<{
      id: number;
      amount: number;
      bank_code: string;
      bank_name: string;
      account_number: string | null;
      reference_code: string | null;
      transaction_type: 'credit' | 'debit';
      transaction_date: string;
      description: string | null;
      created_at: string;
    }>();

  if (!tx) {
    throw new Error('Không tìm thấy giao dịch nguồn');
  }
  const amount = Math.round(Number(tx.amount || 0));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Số tiền giao dịch không hợp lệ');
  }

  const accounts = await listBankAccounts(db);
  const card = accounts.find((a) => a.id === params.cardId && a.account_type === 'credit_card');
  if (!card) {
    throw new Error('Không tìm thấy thẻ tín dụng');
  }

  const existing = await db
    .prepare(`SELECT id FROM transactions WHERE description LIKE ? LIMIT 1`)
    .bind(`%(từ GD #${tx.id})%`)
    .first<{ id: number }>();
  if (existing) {
    throw new Error(`Giao dịch #${tx.id} đã được chuyển thành thanh toán thẻ trước đó`);
  }

  const nowIso = new Date().toISOString();
  const paidIso = tx.transaction_date || tx.created_at || nowIso;
  const tail = card.account_number.slice(-4);
  const noteSuffix = params.note?.trim() ? ` - ${params.note.trim()}` : '';

  await db.batch([
    db.prepare(`UPDATE transactions SET exclude_from_report = 1 WHERE id = ?`).bind(tx.id),
    db
      .prepare(
        `INSERT INTO transactions (
          order_id, reference_code, amount, bank_code, bank_name, account_number,
          sender_name, transaction_type, transaction_date, description, balance_after,
          source, webhook_status, exclude_from_report, raw_data, created_at
        ) VALUES (NULL, ?, ?, ?, ?, ?, NULL, 'credit', ?, ?, NULL, 'manual', 'no_endpoint', 1, '', ?)`,
      )
      .bind(
        tx.reference_code,
        amount,
        card.bank_code,
        card.bank_name,
        card.account_number,
        paidIso,
        `Thanh toán dư nợ thẻ ${card.bank_name} (${tail}) (từ GD #${tx.id})${noteSuffix}`,
        nowIso,
      ),
  ]);
  invalidateTransactionCaches(db);
  return { ok: true, card_id: card.id, source_transaction_id: tx.id, amount };
}

function computeInstallmentTotals(totalAmount: number, totalMonths: number, interestRatePct: number, feeAmount: number) {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    throw new Error('Tổng số tiền trả góp không hợp lệ');
  }
  const cleanPrincipal = Math.min(100_000_000_000, Math.max(0, Math.round(totalAmount)));
  const cleanMonths = Math.max(1, Math.min(60, Math.trunc(Number.isFinite(totalMonths) ? totalMonths : 1)));
  const cleanRate = Math.min(100, Math.max(0, Number.isFinite(interestRatePct) ? interestRatePct : 0));
  const cleanFee = Math.min(cleanPrincipal * 10, Math.max(0, Math.round(Number.isFinite(feeAmount) ? feeAmount : 0)));
  const totalInterest = Math.round((cleanPrincipal * cleanRate * cleanMonths) / 100);
  const totalPayable = cleanPrincipal + cleanFee + totalInterest;
  const monthlyAmount = Math.round(totalPayable / cleanMonths);
  return { cleanPrincipal, cleanMonths, cleanRate, cleanFee, totalPayable, monthlyAmount };
}

function normalizeInstallmentDate(input: string | undefined, fallback: string): string {
  const v = (input || '').trim();
  if (!v) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    throw new Error('Định dạng ngày phải là YYYY-MM-DD');
  }
  return v;
}

async function assertTxExists(db: D1Database, txId: number | null, label: string): Promise<void> {
  if (!txId) return;
  const found = await db.prepare('SELECT id FROM transactions WHERE id = ?').bind(txId).first();
  if (!found) {
    throw new Error(`Không tìm thấy ${label}`);
  }
}

function addMonthsToDateStr(baseDate: string, monthsToAdd: number): string {
  const m = (baseDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const base = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    : new Date();
  const targetYear = base.getUTCFullYear() + Math.floor((base.getUTCMonth() + monthsToAdd) / 12);
  const targetMonth = (base.getUTCMonth() + monthsToAdd) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(base.getUTCDate(), maxDay);
  return new Date(Date.UTC(targetYear, targetMonth, day)).toISOString().slice(0, 10);
}

export async function createCreditCardInstallment(
  db: D1Database,
  params: {
    cardId: number;
    title: string;
    totalAmount: number;
    totalMonths: number;
    paidMonths?: number;
    startDate?: string;
    interestRatePct?: number;
    feeAmount?: number;
    purchaseDate?: string;
    convertedDate?: string;
    originTransactionId?: number | null;
    refundTransactionId?: number | null;
    note?: string;
  },
): Promise<CreditCardInstallmentRecord> {
  await ensureSchema(db);
  const title = (params.title || '').trim();
  const { cleanPrincipal, cleanMonths, cleanRate, cleanFee, totalPayable, monthlyAmount } = computeInstallmentTotals(
    Number(params.totalAmount || 0),
    Number(params.totalMonths || 0),
    Number(params.interestRatePct || 0),
    Number(params.feeAmount || 0),
  );
  const paidMonths = Math.max(0, Math.min(cleanMonths, Math.trunc(Number(params.paidMonths || 0))));
  if (!title || cleanPrincipal <= 0) {
    throw new Error('Vui lòng nhập tên khoản trả góp và tổng số tiền hợp lệ');
  }
  const accounts = await listBankAccounts(db);
  const card = accounts.find((a) => a.id === params.cardId && a.account_type === 'credit_card');
  if (!card) {
    throw new Error('Không tìm thấy thẻ tín dụng');
  }
  const todayStr = new Date().toISOString().slice(0, 10);
  const convertedDate = normalizeInstallmentDate(params.convertedDate || params.startDate, todayStr);
  const purchaseDate = normalizeInstallmentDate(params.purchaseDate, convertedDate);
  const originTxId = params.originTransactionId && Number(params.originTransactionId) > 0 ? Math.trunc(Number(params.originTransactionId)) : null;
  const refundTxId = params.refundTransactionId && Number(params.refundTransactionId) > 0 ? Math.trunc(Number(params.refundTransactionId)) : null;
  await Promise.all([
    assertTxExists(db, originTxId, 'giao dịch quẹt gốc'),
    assertTxExists(db, refundTxId, 'giao dịch hoàn tiền'),
  ]);
  const status: 'active' | 'completed' = paidMonths >= cleanMonths ? 'completed' : 'active';
  const nowIso = new Date().toISOString();
  const note = (params.note || '').trim();
  const res = await db
    .prepare(
      `INSERT INTO credit_card_installments (
        card_id, title, total_amount, total_months, monthly_amount, paid_months, start_date,
        interest_rate_pct, fee_amount, total_payable, purchase_date, converted_date,
        origin_transaction_id, refund_transaction_id, note, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      card.id,
      title,
      cleanPrincipal,
      cleanMonths,
      monthlyAmount,
      paidMonths,
      convertedDate,
      cleanRate,
      cleanFee,
      totalPayable,
      purchaseDate,
      convertedDate,
      originTxId,
      refundTxId,
      note,
      status,
      nowIso,
    )
    .run();
  return {
    id: Number(res.meta.last_row_id),
    card_id: card.id,
    title,
    total_amount: cleanPrincipal,
    total_months: cleanMonths,
    monthly_amount: monthlyAmount,
    paid_months: paidMonths,
    start_date: convertedDate,
    interest_rate_pct: cleanRate,
    fee_amount: cleanFee,
    total_payable: totalPayable,
    purchase_date: purchaseDate,
    converted_date: convertedDate,
    origin_transaction_id: originTxId,
    refund_transaction_id: refundTxId,
    payments: [],
    note,
    status,
    created_at: nowIso,
  };
}

export async function updateCreditCardInstallment(
  db: D1Database,
  planId: number,
  patch: {
    title?: string;
    interestRatePct?: number;
    feeAmount?: number;
    purchaseDate?: string;
    convertedDate?: string;
    originTransactionId?: number | null;
    refundTransactionId?: number | null;
    note?: string;
  },
): Promise<{ ok: boolean }> {
  await ensureSchema(db);
  const row = await db
    .prepare('SELECT * FROM credit_card_installments WHERE id = ?')
    .bind(planId)
    .first<Record<string, unknown>>();
  if (!row) throw new Error('Không tìm thấy kế hoạch trả góp');

  const title = patch.title !== undefined ? patch.title.trim() || String(row.title || '') : String(row.title || '');
  const interestRatePct = patch.interestRatePct !== undefined ? patch.interestRatePct : Number(row.interest_rate_pct || 0);
  const feeAmount = patch.feeAmount !== undefined ? patch.feeAmount : Number(row.fee_amount || 0);
  const { totalPayable, monthlyAmount } = computeInstallmentTotals(
    Number(row.total_amount || 0),
    Number(row.total_months || 1),
    interestRatePct,
    feeAmount,
  );
  const purchaseDate =
    patch.purchaseDate !== undefined
      ? normalizeInstallmentDate(patch.purchaseDate, '')
      : String(row.purchase_date || '');
  const convertedDate =
    patch.convertedDate !== undefined
      ? normalizeInstallmentDate(patch.convertedDate, String(row.start_date || ''))
      : String(row.converted_date || row.start_date || '');
  const originTxId =
    patch.originTransactionId !== undefined
      ? patch.originTransactionId && Number(patch.originTransactionId) > 0
        ? Math.trunc(Number(patch.originTransactionId))
        : null
      : row.origin_transaction_id != null
        ? Number(row.origin_transaction_id)
        : null;
  const refundTxId =
    patch.refundTransactionId !== undefined
      ? patch.refundTransactionId && Number(patch.refundTransactionId) > 0
        ? Math.trunc(Number(patch.refundTransactionId))
        : null
      : row.refund_transaction_id != null
        ? Number(row.refund_transaction_id)
        : null;
  await Promise.all([
    patch.originTransactionId !== undefined ? assertTxExists(db, originTxId, 'giao dịch quẹt gốc') : Promise.resolve(),
    patch.refundTransactionId !== undefined ? assertTxExists(db, refundTxId, 'giao dịch hoàn tiền') : Promise.resolve(),
  ]);
  const note = patch.note !== undefined ? patch.note.trim() : String(row.note || '');

  await db
    .prepare(
      `UPDATE credit_card_installments
       SET title = ?, interest_rate_pct = ?, fee_amount = ?, total_payable = ?, monthly_amount = ?,
           purchase_date = ?, converted_date = ?, start_date = ?, origin_transaction_id = ?,
           refund_transaction_id = ?, note = ?
       WHERE id = ?`,
    )
    .bind(
      title,
      Math.max(0, interestRatePct),
      Math.max(0, Math.round(feeAmount)),
      totalPayable,
      monthlyAmount,
      purchaseDate,
      convertedDate,
      convertedDate || String(row.start_date || ''),
      originTxId,
      refundTxId,
      note,
      planId,
    )
    .run();
  return { ok: true };
}

export async function advanceCreditCardInstallment(
  db: D1Database,
  planId: number,
  recordTransaction: boolean = false,
  options?: {
    transactionId?: number | null;
    paidAt?: string;
    note?: string;
    amount?: number;
    excludeFromReport?: boolean;
  },
): Promise<{ ok: boolean; paid_months: number; status: 'active' | 'completed'; transaction_id: number | null }> {
  await ensureSchema(db);
  const row = await db
    .prepare('SELECT * FROM credit_card_installments WHERE id = ?')
    .bind(planId)
    .first<Record<string, unknown>>();
  if (!row) {
    throw new Error('Không tìm thấy kế hoạch trả góp');
  }
  const totalMonths = Math.max(1, Number(row.total_months || 1));
  const currentPaid = Math.max(0, Number(row.paid_months || 0));
  if (currentPaid >= totalMonths) {
    return { ok: true, paid_months: currentPaid, status: 'completed', transaction_id: null };
  }
  const nextPaid = currentPaid + 1;
  const nextStatus: 'active' | 'completed' = nextPaid >= totalMonths ? 'completed' : 'active';
  const paidIso = (() => {
    if (options?.paidAt) {
      const d = new Date(options.paidAt);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    return new Date().toISOString();
  })();
  const dueDate = addMonthsToDateStr(String(row.converted_date || row.start_date || ''), nextPaid);
  const payAmount =
    options?.amount !== undefined && Number(options.amount) > 0
      ? Math.round(Number(options.amount))
      : Math.max(0, Number(row.monthly_amount || 0));
  const hasRefund = row.refund_transaction_id != null && Number(row.refund_transaction_id) > 0;
  const excludeFromReport = options?.excludeFromReport !== undefined ? (options.excludeFromReport ? 1 : 0) : hasRefund ? 0 : 1;

  let linkedTxId: number | null =
    options?.transactionId && Number(options.transactionId) > 0 ? Math.trunc(Number(options.transactionId)) : null;
  await assertTxExists(db, linkedTxId, 'giao dịch liên kết kỳ trả góp');

  let cardForTx: BankAccountRecord | null = null;
  if (!linkedTxId && recordTransaction) {
    const accounts = await listBankAccounts(db);
    cardForTx = accounts.find((a) => a.id === Number(row.card_id)) || null;
    if (!cardForTx) {
      throw new Error('Không tìm thấy thẻ tín dụng liên kết để tạo giao dịch kỳ trả góp');
    }
  }

  let createdTxId: number | null = null;
  if (cardForTx) {
    const nowIso = new Date().toISOString();
    const txRes = await db
      .prepare(
        `INSERT INTO transactions (
          order_id, reference_code, amount, bank_code, bank_name, account_number,
          sender_name, transaction_type, transaction_date, description, balance_after,
          source, webhook_status, exclude_from_report, raw_data, created_at
        ) VALUES (NULL, NULL, ?, ?, ?, ?, NULL, 'debit', ?, ?, NULL, 'manual', 'no_endpoint', ?, '', ?)`,
      )
      .bind(
        payAmount,
        cardForTx.bank_code,
        cardForTx.bank_name,
        cardForTx.account_number,
        paidIso,
        `Trả góp kỳ ${nextPaid}/${totalMonths}: ${String(row.title || '')}`,
        excludeFromReport,
        nowIso,
      )
      .run();
    createdTxId = Number(txRes.meta.last_row_id) || null;
    if (!createdTxId) {
      throw new Error('Không tạo được giao dịch kỳ trả góp');
    }
    linkedTxId = createdTxId;
  }

  try {
    const [claimRes] = await db.batch([
      db
        .prepare('UPDATE credit_card_installments SET paid_months = ?, status = ? WHERE id = ? AND paid_months = ?')
        .bind(nextPaid, nextStatus, planId, currentPaid),
      db
        .prepare(
          `INSERT INTO credit_card_installment_payments (
            plan_id, installment_no, due_date, amount, transaction_id, status, paid_at, note
          ) SELECT ?, ?, ?, ?, ?, 'paid', ?, ? WHERE changes() > 0
          ON CONFLICT(plan_id, installment_no) DO UPDATE SET
            due_date = excluded.due_date,
            amount = excluded.amount,
            transaction_id = excluded.transaction_id,
            status = 'paid',
            paid_at = excluded.paid_at,
            note = excluded.note`,
        )
        .bind(planId, nextPaid, dueDate, payAmount, linkedTxId, paidIso, (options?.note || '').trim()),
    ]);
    if (!claimRes.meta.changes) {
      if (createdTxId) {
        await db.prepare('DELETE FROM transactions WHERE id = ?').bind(createdTxId).run().catch(() => {});
      }
      throw new Error('Kỳ trả góp vừa được cập nhật ở thao tác khác, vui lòng tải lại');
    }
  } catch (err) {
    if (createdTxId) {
      await db.prepare('DELETE FROM transactions WHERE id = ?').bind(createdTxId).run().catch(() => {});
    }
    throw err;
  }

  if (createdTxId) {
    invalidateTransactionCaches(db);
  }
  return { ok: true, paid_months: nextPaid, status: nextStatus, transaction_id: linkedTxId };
}

export async function unlinkCreditCardInstallmentPayment(
  db: D1Database,
  paymentId: number,
): Promise<{ ok: boolean; paid_months: number; status: 'active' | 'completed' }> {
  await ensureSchema(db);
  const pay = await db
    .prepare('SELECT * FROM credit_card_installment_payments WHERE id = ?')
    .bind(paymentId)
    .first<Record<string, unknown>>();
  if (!pay) throw new Error('Không tìm thấy bản ghi kỳ trả góp');
  const planId = Number(pay.plan_id);
  const plan = await db
    .prepare('SELECT * FROM credit_card_installments WHERE id = ?')
    .bind(planId)
    .first<Record<string, unknown>>();
  if (!plan) throw new Error('Không tìm thấy kế hoạch trả góp');
  const currentPaid = Math.max(0, Number(plan.paid_months || 0));
  const nextPaid = Math.max(0, currentPaid - 1);
  const nextStatus: 'active' | 'completed' = nextPaid >= Math.max(1, Number(plan.total_months || 1)) ? 'completed' : 'active';
  const batchRes = await db.batch([
    db.prepare('DELETE FROM credit_card_installment_payments WHERE id = ?').bind(paymentId),
    db
      .prepare(
        'UPDATE credit_card_installments SET paid_months = ?, status = ? WHERE id = ? AND paid_months = ? AND changes() > 0',
      )
      .bind(nextPaid, nextStatus, planId, currentPaid),
  ]);
  if (Number(batchRes[0]?.meta?.changes || 0) === 0 || Number(batchRes[1]?.meta?.changes || 0) === 0) {
    throw new Error('Kỳ trả góp vừa thay đổi đồng thời, vui lòng tải lại và thử lại');
  }
  return { ok: true, paid_months: nextPaid, status: nextStatus };
}

export async function deleteCreditCardInstallment(db: D1Database, planId: number): Promise<void> {
  await ensureSchema(db);
  await db.batch([
    db.prepare('DELETE FROM credit_card_installment_payments WHERE plan_id = ?').bind(planId),
    db.prepare('DELETE FROM credit_card_installments WHERE id = ?').bind(planId),
  ]);
}

export {
  BACKUP_TABLES_RESTORE_ORDER,
  exportFullBackup,
  restoreFullBackup,
  validateBackupPayload,
  resetSelectedData,
  type ResetSelectedDataResult,
} from './db-maintenance';

const CREDIT_CARD_TX_CUE_RE =
  /(?:th[eẻ]\s*(?:t[ií]n\s+d[uụ]ng|td|qt|qu[oố]c\s+t[eế])|credit\s*card|h[aạ]n\s+m[uứ]c\s+kh[aả]\s+d[uụ]ng|d[uư]\s+n[oợ]\s+(?:hi[eệ]n\s+t[aạ]i\s+tr[eê]n\s+)?th[eẻ]|th[eẻ]\s*[:#]?\s*(?:[0-9]{4}[\s.-]*[xX*]{2,}|[xX*]{1,12}[\s.-]*[0-9]{4}|(?:\.{2,}|…|[dđ]u[oô]i|s[oố]\s+cu[oố]i)\s*[0-9]{4}))/i;

function parseVndInline(raw: string | undefined): number {
  if (!raw) return 0;
  const digits = raw.replace(/[^0-9]/g, '');
  const val = Number(digits);
  return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
}

export interface CreditCardCandidate {
  bank_code: string;
  bank_name: string;
  account_number: string;
  inferred_limit: number;
}

export function detectCreditCardCandidate(params: {
  bank_code: string | null | undefined;
  bank_name?: string | null;
  account_number: string | null | undefined;
  subject?: string | null;
  rawData?: string | null;
  description?: string | null;
}): CreditCardCandidate | null {
  const bankCode = String(params.bank_code || '').trim().toUpperCase();
  if (!bankCode || bankCode === 'OTHER' || bankCode === 'CASH') return null;

  const combinedText = [params.subject || '', params.description || '', params.rawData || ''].join(' ');
  if (!CREDIT_CARD_TX_CUE_RE.test(combinedText)) return null;

  let cleanAcc = normalizeAccountNumber(params.account_number).toUpperCase();
  if (!cleanAcc || !/\d{4}$/.test(cleanAcc)) {
    const inlineCard = combinedText.match(
      /th[eẻ]\s*(?:t[ií]n\s+d[uụ]ng|td|qt|qu[oố]c\s+t[eế])?\s*[:#]?\s*(?:([0-9]{4}[\s.-]*[xX*]{2,}[\s.-]*[0-9]{4})|([xX*]{1,12}[\s.-]*[0-9]{4})|(?:(?:\.{2,}|…|[dđ]u[oô]i|s[oố]\s+cu[oố]i)\s*([0-9]{4})))/i,
    );
    const extracted = inlineCard?.[1] || inlineCard?.[2] || (inlineCard?.[3] ? `****${inlineCard[3]}` : '');
    cleanAcc = normalizeAccountNumber(extracted).toUpperCase();
  }
  if (!cleanAcc || !/\d{4}$/.test(cleanAcc)) return null;
  if (isCreditCardRepaymentText(combinedText)) return null;

  const debtMatch = combinedText.match(/d[uư]\s+n[oợ]\s+(?:hi[eệ]n\s+t[aạ]i\s+(?:tr[eê]n\s+th[eẻ]\s+)?)?(?:l[aà]\s*)?(?:VND|vn[dđ]|đ|₫)?\s*([0-9][0-9.,]{3,})/i);
  const availMatch = combinedText.match(/h[aạ]n\s+m[uứ]c\s+kh[aả]\s+d[uụ]ng\s*(?:l[aà]\s*)?(?:VND|vn[dđ]|đ|₫)?\s*([0-9][0-9.,]{3,})/i);
  const debtAmt = parseVndInline(debtMatch?.[1]);
  const availAmt = parseVndInline(availMatch?.[1]);
  const inferredLimit = debtAmt > 0 && availAmt > 0 ? debtAmt + availAmt : 0;

  return {
    bank_code: bankCode,
    bank_name: String(params.bank_name || '').trim() || bankCode,
    account_number: cleanAcc,
    inferred_limit: inferredLimit,
  };
}

export async function maybeAutoCreateCreditCard(
  db: D1Database,
  params: {
    bank_code: string;
    bank_name: string;
    account_number: string | null;
    subject?: string | null;
    rawData: string;
    description?: string | null;
  },
): Promise<BankAccountRecord | null> {
  const candidate = detectCreditCardCandidate(params);
  if (!candidate) return null;

  const existing = await listBankAccounts(db);
  const already = matchSavedBankAccount(candidate.bank_code, candidate.account_number, existing);
  if (already) return null;

  const exactDup = existing.find(
    (a) =>
      String(a.bank_code || '').toUpperCase() === candidate.bank_code &&
      normalizeAccountNumber(a.account_number).toUpperCase() === candidate.account_number,
  );
  if (exactDup) return null;

  const bankMeta = findBank(candidate.bank_code);
  const nowIso = new Date().toISOString();
  const ins = await db
    .prepare(
      `INSERT INTO bank_accounts (
        bank_code, bank_bin, bank_name, account_number, account_holder, default_prefix,
        aliases_json, account_type, credit_limit, statement_day, payment_due_day,
        cashback_rate_pct, cashback_cap_monthly, due_reminder_enabled, due_reminder_days_before,
        is_default, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, '[]', 'credit_card', ?, 25, 10, 0, 0, 0, 3, 0, ?)`,
    )
    .bind(
      bankMeta?.code || candidate.bank_code,
      bankMeta?.bin || '',
      candidate.bank_name || bankMeta?.shortName || candidate.bank_code,
      candidate.account_number,
      'CHU THE',
      'DH',
      candidate.inferred_limit,
      nowIso,
    )
    .run();
  invalidateBankAccountsCache(db);
  const row = await db
    .prepare('SELECT * FROM bank_accounts WHERE id = ? LIMIT 1')
    .bind(Number(ins.meta.last_row_id))
    .first<Record<string, unknown>>();
  return row ? mapBankAccountRow(row) : null;
}

export async function scanAndAutoCreateCreditCards(
  db: D1Database,
  limit = 1000,
): Promise<{ scanned: number; matched_candidates: number; created: BankAccountRecord[] }> {
  await ensureSchema(db);
  const safeLimit = Math.min(2000, Math.max(50, Math.round(limit || 1000)));
  const txRows = await db
    .prepare(
      `SELECT id, bank_code, bank_name, account_number, description, raw_data
       FROM transactions
       ORDER BY transaction_date DESC, id DESC
       LIMIT ?`,
    )
    .bind(safeLimit)
    .all<Record<string, unknown>>();

  const rows = txRows.results || [];
  const knownAccounts = [...(await listBankAccounts(db))];
  const created: BankAccountRecord[] = [];
  let matchedCandidates = 0;

  for (const r of rows) {
    const candidate = detectCreditCardCandidate({
      bank_code: String(r.bank_code || ''),
      bank_name: String(r.bank_name || ''),
      account_number: r.account_number ? String(r.account_number) : null,
      description: r.description ? String(r.description) : null,
      rawData: r.raw_data ? String(r.raw_data) : '',
    });
    if (!candidate) continue;
    matchedCandidates += 1;

    const already = matchSavedBankAccount(candidate.bank_code, candidate.account_number, knownAccounts);
    if (already) continue;

    const exactDup = knownAccounts.find(
      (a) =>
        String(a.bank_code || '').toUpperCase() === candidate.bank_code &&
        normalizeAccountNumber(a.account_number).toUpperCase() === candidate.account_number,
    );
    if (exactDup) continue;

    const bankMeta = findBank(candidate.bank_code);
    const nowIso = new Date().toISOString();
    const ins = await db
      .prepare(
        `INSERT INTO bank_accounts (
          bank_code, bank_bin, bank_name, account_number, account_holder, default_prefix,
          aliases_json, account_type, credit_limit, statement_day, payment_due_day,
          cashback_rate_pct, cashback_cap_monthly, due_reminder_enabled, due_reminder_days_before,
          is_default, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, '[]', 'credit_card', ?, 25, 10, 0, 0, 0, 3, 0, ?)`,
      )
      .bind(
        bankMeta?.code || candidate.bank_code,
        bankMeta?.bin || '',
        candidate.bank_name || bankMeta?.shortName || candidate.bank_code,
        candidate.account_number,
        'CHU THE',
        'DH',
        candidate.inferred_limit,
        nowIso,
      )
      .run();
    const createdRow = await db
      .prepare('SELECT * FROM bank_accounts WHERE id = ? LIMIT 1')
      .bind(Number(ins.meta.last_row_id))
      .first<Record<string, unknown>>();
    if (createdRow) {
      const mapped = mapBankAccountRow(createdRow);
      knownAccounts.push(mapped);
      created.push(mapped);
    }
  }

  if (created.length > 0) {
    invalidateBankAccountsCache(db);
  }
  return {
    scanned: rows.length,
    matched_candidates: matchedCandidates,
    created,
  };
}


export async function importTransactionsCsv(
  db: D1Database,
  csvText: string,
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  await ensureSchema(db);
  const { normalizedHeaders, rows } = parseCsvTable(csvText);
  if (normalizedHeaders.length === 0 || rows.length === 0) {
    throw new Error('File CSV trống hoặc không có dòng dữ liệu hợp lệ');
  }

  const mapped = autoMapStatementHeaders(normalizedHeaders);
  const colIdx = (...candidates: string[]): number =>
    normalizedHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idxDate = mapped.date >= 0 ? mapped.date : colIdx('thoi gian', 'ngay', 'transaction date', 'date');
  const idxBank = mapped.bank >= 0 ? mapped.bank : colIdx('ngan hang', 'bank code', 'bank');
  const idxAcc = mapped.account >= 0 ? mapped.account : colIdx('so tai khoan', 'account number', 'tai khoan');
  const idxType = mapped.type >= 0 ? mapped.type : colIdx('loai', 'transaction type', 'type');
  const idxAmount = mapped.amount >= 0 ? mapped.amount : colIdx('so tien', 'amount');
  const idxCredit = mapped.credit;
  const idxDebit = mapped.debit;
  const idxOrder = colIdx('ma don', 'order id');
  const idxRef = mapped.ref >= 0 ? mapped.ref : colIdx('ma tham chieu', 'reference code');
  const idxBalance = mapped.balance >= 0 ? mapped.balance : colIdx('so du', 'balance');
  const idxSender = mapped.sender >= 0 ? mapped.sender : colIdx('nguoi gui', 'sender');
  const idxDesc = mapped.memo >= 0 ? mapped.memo : colIdx('noi dung', 'description', 'ghi chu');
  const idxExclude = mapped.hidden >= 0 ? mapped.hidden : colIdx('an bao cao', 'exclude');

  if (idxAmount < 0 && idxCredit < 0 && idxDebit < 0) {
    throw new Error('Thiếu cột Số tiền (VND) hoặc cặp cột Tiền vào / Tiền ra trong file sao kê');
  }

  const [savedAccounts, activeWallets] = await Promise.all([listBankAccounts(db), listActiveWallets(db)]);
  const nowIso = new Date().toISOString();

  interface ParsedImportRow {
    lineNum: number;
    amount: number;
    txType: 'credit' | 'debit';
    rawDate: string;
    txDate: string;
    refCode: string;
    bankCode: string;
    bankName: string;
    accountNumber: string | null;
    senderName: string | null;
    description: string;
    orderId: string | null;
    balanceAfter: number | null;
    excludeFlag: number;
    walletId: number | null;
  }

  const candidates: ParsedImportRow[] = [];
  let skipped = 0;
  const errors: string[] = [];

  for (let i = 0; i < Math.min(rows.length, 500); i += 1) {
    const r = rows[i];
    let amt = 0;
    let txType: 'credit' | 'debit' = 'credit';

    if (idxCredit >= 0 || idxDebit >= 0) {
      const creditVal = idxCredit >= 0 ? Math.abs(parseStatementMoney(r[idxCredit])) : 0;
      const debitVal = idxDebit >= 0 ? Math.abs(parseStatementMoney(r[idxDebit])) : 0;
      if (creditVal > 0 && debitVal <= 0) {
        amt = creditVal;
        txType = 'credit';
      } else if (debitVal > 0 && creditVal <= 0) {
        amt = debitVal;
        txType = 'debit';
      } else if (idxAmount >= 0) {
        const signed = parseStatementMoney(r[idxAmount]);
        amt = Math.abs(signed || parseCsvNumber(r[idxAmount]));
        const rawType = idxType >= 0 ? (r[idxType] || '').toLowerCase() : '';
        txType =
          signed < 0 || rawType.includes('chi') || rawType.includes('debit') || rawType.includes('-')
            ? 'debit'
            : 'credit';
      }
    } else {
      const signed = parseStatementMoney(r[idxAmount]);
      amt = Math.abs(signed || parseCsvNumber(r[idxAmount]));
      const rawType = idxType >= 0 ? (r[idxType] || '').toLowerCase() : '';
      txType =
        signed < 0 || rawType.includes('chi') || rawType.includes('debit') || rawType.includes('-')
          ? 'debit'
          : 'credit';
    }

    const roundedAmt = Math.round(amt);
    if (!Number.isFinite(roundedAmt) || roundedAmt <= 0) {
      skipped += 1;
      continue;
    }

    const rawDate = idxDate >= 0 ? (r[idxDate] || '').trim() : '';
    const parsedDate = parseStatementDate(rawDate);
    const txDate = (() => {
      if (parsedDate) {
        const parsedMs = Date.parse(parsedDate);
        if (Number.isFinite(parsedMs)) return new Date(parsedMs).toISOString();
      }
      return nowIso;
    })();

    const rawBank = idxBank >= 0 ? (r[idxBank] || '').trim() : '';
    const rawCode = (rawBank || 'CASH').toUpperCase() || 'CASH';
    const bankInfo = rawCode === 'CASH' ? null : findBank(rawCode);
    const bankCode = bankInfo?.code || rawCode;
    let bankName = rawBank || (bankCode === 'CASH' ? 'Tiền mặt / Sao kê' : bankInfo?.shortName || bankCode);
    let accountNumber = idxAcc >= 0 && r[idxAcc] ? normalizeAccountNumber(r[idxAcc]) : null;

    if (bankCode !== 'CASH') {
      const matched = matchSavedBankAccount(bankCode, accountNumber, savedAccounts);
      if (matched) {
        accountNumber = normalizeAccountNumber(matched.account_number);
        if (!rawBank) bankName = matched.bank_name;
      }
    }

    const refCode = idxRef >= 0 ? (r[idxRef] || '').trim().slice(0, 120) : '';
    const description = ((idxDesc >= 0 ? r[idxDesc] : '') || 'Nhập từ sao kê').trim().slice(0, 300) || 'Nhập từ sao kê';
    const senderName = idxSender >= 0 && r[idxSender] ? r[idxSender].trim().slice(0, 120) || null : null;
    const orderId = idxOrder >= 0 && r[idxOrder] ? r[idxOrder].trim().slice(0, 80) || null : null;
    const rawBal = idxBalance >= 0 ? (r[idxBalance] || '').trim() : '';
    const parsedBal = rawBal ? parseStatementMoney(rawBal) : null;
    const balanceAfter =
      parsedBal !== null && Number.isFinite(parsedBal) ? Math.round(parsedBal) : null;
    const rawExcl = idxExclude >= 0 ? (r[idxExclude] || '').trim().toLowerCase() : '';
    const excludeFlag = rawExcl === 'có' || rawExcl === 'co' || rawExcl === '1' || rawExcl === 'true' ? 1 : 0;

    const autoWallet = matchWalletForTransaction(
      { bank_code: bankCode, bank_name: bankName, account_number: accountNumber, description },
      activeWallets,
    );

    candidates.push({
      lineNum: i + 2,
      amount: roundedAmt,
      txType,
      rawDate,
      txDate,
      refCode,
      bankCode,
      bankName,
      accountNumber,
      senderName,
      description,
      orderId,
      balanceAfter,
      excludeFlag,
      walletId: autoWallet ? autoWallet.id : null,
    });
  }

  // Pre-fetch existing records for O(1) in-memory deduplication (eliminates N+1 queries)
  const existingRefKeys = new Set<string>();
  const existingFallbackKeys = new Set<string>();

  const uniqueRefUpper = Array.from(
    new Set(candidates.filter((c) => c.refCode.length >= 4).map((c) => c.refCode.toUpperCase())),
  );
  if (uniqueRefUpper.length > 0) {
    const REF_CHUNK = 80;
    const refStmts: D1PreparedStatement[] = [];
    for (let i = 0; i < uniqueRefUpper.length; i += REF_CHUNK) {
      const slice = uniqueRefUpper.slice(i, i + REF_CHUNK);
      const placeholders = slice.map(() => '?').join(', ');
      refStmts.push(
        db
          .prepare(
            `SELECT transaction_type, amount, UPPER(TRIM(COALESCE(reference_code, ''))) AS ref_key
             FROM transactions
             WHERE UPPER(TRIM(COALESCE(reference_code, ''))) IN (${placeholders})`,
          )
          .bind(...slice),
      );
    }
    const refResults = await db.batch(refStmts);
    for (const res of refResults) {
      for (const row of (res.results || []) as Array<{ transaction_type?: string; amount?: number; ref_key?: string }>) {
        existingRefKeys.add(`${row.transaction_type}|${Math.round(Number(row.amount || 0))}|${String(row.ref_key || '')}`);
      }
    }
  }

  const fallbackDates = candidates
    .filter((c) => c.refCode.length < 4 && Boolean(c.rawDate))
    .map((c) => c.txDate)
    .sort();
  const normalizeIsoSecond = (iso: string): string => {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso.slice(0, 19);
    return new Date(Math.floor(ms / 1000) * 1000).toISOString().slice(0, 19);
  };
  const normalizeCsvDesc = (raw: string): string => raw.replace(/^'+/, '').trim().toUpperCase();

  if (fallbackDates.length > 0) {
    const minMs = Date.parse(fallbackDates[0]);
    const maxMs = Date.parse(fallbackDates[fallbackDates.length - 1]);
    const minDate = Number.isFinite(minMs) ? new Date(minMs - 2000).toISOString() : fallbackDates[0];
    const maxDate = Number.isFinite(maxMs) ? new Date(maxMs + 2000).toISOString() : fallbackDates[fallbackDates.length - 1];
    const fbRes = await db
      .prepare(
        `SELECT transaction_type, amount, transaction_date, COALESCE(description, '') AS desc_raw
         FROM transactions
         WHERE transaction_date >= ? AND transaction_date <= ?`,
      )
      .bind(minDate, maxDate)
      .all<{ transaction_type?: string; amount?: number; transaction_date?: string; desc_raw?: string }>();
    for (const row of fbRes.results || []) {
      existingFallbackKeys.add(
        `${row.transaction_type}|${Math.round(Number(row.amount || 0))}|${normalizeIsoSecond(String(row.transaction_date || ''))}|${normalizeCsvDesc(String(row.desc_raw || ''))}`,
      );
    }
  }

  const insertSql = `INSERT INTO transactions (
    tx_code, order_id, reference_code, amount, bank_code, bank_name, account_number,
    sender_name, transaction_type, transaction_date, description, note, balance_after,
    parse_method, source, webhook_status, exclude_from_report, wallet_id, raw_data, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'manual', 'manual', 'no_endpoint', ?, ?, ?, ?)`;

  const toInsert: { lineNum: number; stmt: D1PreparedStatement }[] = [];
  for (const c of candidates) {
    if (c.refCode.length >= 4) {
      const refKey = `${c.txType}|${c.amount}|${c.refCode.toUpperCase()}`;
      if (existingRefKeys.has(refKey)) {
        skipped += 1;
        continue;
      }
      existingRefKeys.add(refKey);
    } else if (c.rawDate) {
      const fbKey = `${c.txType}|${c.amount}|${normalizeIsoSecond(c.txDate)}|${normalizeCsvDesc(c.description)}`;
      if (existingFallbackKeys.has(fbKey)) {
        skipped += 1;
        continue;
      }
      existingFallbackKeys.add(fbKey);
    }

    const txCode = generateDisplayCode('GD', c.txDate);
    toInsert.push({
      lineNum: c.lineNum,
      stmt: db
        .prepare(insertSql)
        .bind(
          txCode,
          c.orderId,
          c.refCode || null,
          c.amount,
          c.bankCode,
          c.bankName,
          c.accountNumber,
          c.senderName,
          c.txType,
          c.txDate,
          c.description,
          c.balanceAfter,
          c.excludeFlag,
          c.walletId,
          JSON.stringify({ source: 'manual', bank_code: c.bankCode, account_number: c.accountNumber, wallet_id: c.walletId }),
          nowIso,
        ),
    });
  }

  let imported = 0;
  const BATCH_SIZE = 50;
  for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
    const chunk = toInsert.slice(i, i + BATCH_SIZE);
    try {
      await db.batch(chunk.map((item) => item.stmt));
      imported += chunk.length;
    } catch {
      // Fallback row-by-row only if a batch hits an unexpected constraint error
      for (const item of chunk) {
        try {
          await item.stmt.run();
          imported += 1;
        } catch (e) {
          skipped += 1;
          if (errors.length < 5) {
            errors.push(`Dòng ${item.lineNum}: ${e instanceof Error ? e.message : 'Lỗi không xác định'}`);
          }
        }
      }
    }
  }

  if (imported > 0) {
    invalidateTransactionCaches(db);
  }

  return { imported, skipped, errors };
}

export async function importDebtsCsv(
  db: D1Database,
  csvText: string,
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  await ensureSchema(db);
  const { normalizedHeaders, rows } = parseCsvTable(csvText);
  if (normalizedHeaders.length === 0 || rows.length === 0) {
    throw new Error('File CSV trống hoặc không có dòng dữ liệu hợp lệ');
  }

  const colIdx = (...candidates: string[]): number =>
    normalizedHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idxDir = colIdx('loai', 'direction', 'type');
  const idxParty = colIdx('doi tac', 'counterparty', 'nguoi');
  const idxPhone = colIdx('sdt', 'lien he', 'phone');
  const idxTitle = colIdx('khoan vay', 'title', 'tieu de');
  const idxPrincipal = colIdx('tien goc', 'principal', 'so tien');
  const idxPaid = colIdx('da tra', 'da thu', 'paid');
  const idxRate = colIdx('lai suat', 'interest');
  const idxStart = colIdx('ngay bat dau', 'start date');
  const idxDue = colIdx('han tra', 'due date');
  const idxNote = colIdx('ghi chu', 'note');

  if (idxParty < 0 || idxPrincipal < 0) {
    throw new Error('Thiếu cột Đối tác hoặc Tiền gốc trong file CSV');
  }

  const existingDebtsRes = await db
    .prepare(
      `SELECT direction, LOWER(TRIM(counterparty_name)) AS cp, LOWER(TRIM(title)) AS t, principal_amount, COALESCE(started_at, '') AS sa
       FROM debts`,
    )
    .all<{ direction?: string; cp?: string; t?: string; principal_amount?: number; sa?: string }>();
  const existingDebtKeys = new Set<string>(
    (existingDebtsRes.results || []).map(
      (d) => `${d.direction || 'lend'}|${d.cp || ''}|${d.t || ''}|${Math.round(Number(d.principal_amount || 0))}|${String(d.sa || '').slice(0, 10)}`,
    ),
  );

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (let i = 0; i < Math.min(rows.length, 300); i += 1) {
    const r = rows[i];
    const party = (r[idxParty] || '').trim();
    const principal = Math.abs(parseCsvNumber(r[idxPrincipal]));
    if (!party || !Number.isFinite(principal) || principal <= 0) {
      skipped += 1;
      continue;
    }

    const rawDir = idxDir >= 0 ? (r[idxDir] || '').toLowerCase() : '';
    const direction: DebtDirection = rawDir.includes('di vay') || rawDir.includes('borrow') || rawDir.includes('phai tra') ? 'borrow' : 'lend';
    const paid = idxPaid >= 0 ? Math.max(0, parseCsvNumber(r[idxPaid]) || 0) : 0;
    const rate = idxRate >= 0 ? Math.max(0, parseCsvNumber(r[idxRate]) || 0) : 0;
    const title = ((idxTitle >= 0 ? r[idxTitle] : '') || `Khoản ${direction === 'lend' ? 'cho vay' : 'đi vay'} (${party})`).trim();
    const roundedPrincipal = Math.round(principal);
    const startedAt =
      idxStart >= 0 && /^\d{4}-\d{2}-\d{2}$/.test((r[idxStart] || '').trim())
        ? (r[idxStart] || '').trim()
        : todayVnIsoDate();

    const debtKey = `${direction}|${party.toLowerCase()}|${title.toLowerCase()}|${roundedPrincipal}|${startedAt}`;
    if (existingDebtKeys.has(debtKey)) {
      skipped += 1;
      continue;
    }

    try {
      const created = await createDebt(db, {
        direction,
        counterparty_name: party,
        counterparty_phone: idxPhone >= 0 ? r[idxPhone] || undefined : undefined,
        title,
        principal_amount: roundedPrincipal,
        interest_rate: rate,
        started_at: startedAt,
        due_date: idxDue >= 0 && /^\d{4}-\d{2}-\d{2}$/.test((r[idxDue] || '').trim()) ? (r[idxDue] || '').trim() : undefined,
        note: idxNote >= 0 ? r[idxNote] || undefined : undefined,
      });
      existingDebtKeys.add(debtKey);
      if (paid > 0) {
        await addDebtPayment(db, created.id, {
          amount: Math.min(Math.round(paid), Math.round(principal)),
          note: 'Số đã trả/thu khi nhập CSV',
          create_transaction: false,
        });
      }
      imported += 1;
    } catch (e) {
      skipped += 1;
      if (errors.length < 5) {
        errors.push(`Dòng ${i + 2}: ${e instanceof Error ? e.message : 'Lỗi không xác định'}`);
      }
    }
  }

  return { imported, skipped, errors };
}


export interface MfaStoredConfig {
  enabled: boolean;
  secret: string;
  recoveryHashes: string[];
}

export async function getMfaConfig(db: D1Database): Promise<MfaStoredConfig> {
  await ensureSchema(db);
  const rows = await db
    .prepare("SELECT key, value FROM settings WHERE key IN ('mfa_totp_enabled', 'mfa_totp_secret', 'mfa_recovery_hashes')")
    .all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const r of rows.results || []) {
    map.set(r.key, r.value);
  }
  const secret = (map.get('mfa_totp_secret') ?? '').trim();
  const enabled = map.get('mfa_totp_enabled') === 'true' && Boolean(secret);
  const recoveryHashes = parseJsonArray(map.get('mfa_recovery_hashes'));
  return { enabled, secret, recoveryHashes };
}

export async function saveMfaConfig(
  db: D1Database,
  params: { secret: string; recoveryHashes: string[] },
): Promise<void> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind('mfa_totp_enabled', 'true', now),
    db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind('mfa_totp_secret', params.secret, now),
    db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind('mfa_recovery_hashes', JSON.stringify(params.recoveryHashes), now),
  ]);
  settingsCache.delete(db);
}

export async function updateMfaRecoveryHashes(db: D1Database, recoveryHashes: string[]): Promise<void> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  await db
    .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind('mfa_recovery_hashes', JSON.stringify(recoveryHashes), now)
    .run();
  settingsCache.delete(db);
}

export async function consumeMfaRecoveryCodeAtomic(
  db: D1Database,
  matchedHash: string,
  remainingHashes: string[],
): Promise<boolean> {
  await ensureSchema(db);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tenYearsMs = 10 * 365 * 24 * 3600_000;
  const [guardRes] = await db.batch([
    db
      .prepare(
        `INSERT INTO passkey_challenges (challenge, origin, purpose, session_id, expires_at)
         VALUES (?, 'mfa', 'mfa_recovery', '', ?)
         ON CONFLICT(challenge) DO NOTHING`,
      )
      .bind(`mfa_rec:${matchedHash}`, nowMs + tenYearsMs),
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         SELECT 'mfa_recovery_hashes', ?, ? WHERE changes() > 0
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .bind(JSON.stringify(remainingHashes), nowIso),
  ]);
  const consumed = Number(guardRes.meta.changes || 0) === 1;
  if (consumed) {
    settingsCache.delete(db);
  }
  return consumed;
}

export async function disableMfaConfig(db: D1Database): Promise<void> {
  await ensureSchema(db);
  await db
    .prepare("DELETE FROM settings WHERE key IN ('mfa_totp_enabled', 'mfa_totp_secret', 'mfa_recovery_hashes')")
    .run();
  settingsCache.delete(db);
}

export * from './savings-db';
export * from './wallets-db';

export async function getInboundFilterStats(
  db: D1Database,
  days = 30,
): Promise<{ days: number; total_filtered: number; counts: Record<string, number>; last_matched: Record<string, string> }> {
  await ensureSchema(db);
  const safeDays = Math.min(Math.max(Math.floor(days) || 30, 1), 365);
  const sinceIso = new Date(Date.now() - safeDays * 86_400_000).toISOString();
  const res = await db
    .prepare(
      `SELECT error_message, received_at
       FROM inbound_events
       WHERE parse_method = 'filter'
         AND received_at >= ?
         AND error_message LIKE '[FILTER:%'
       ORDER BY id DESC
       LIMIT 2000`,
    )
    .bind(sinceIso)
    .all<{ error_message: string | null; received_at: string }>();
  const counts: Record<string, number> = {};
  const last_matched: Record<string, string> = {};
  let total_filtered = 0;
  for (const row of res.results || []) {
    const ruleId = extractFilterRuleIdFromMessage(row.error_message);
    if (!ruleId) continue;
    counts[ruleId] = (counts[ruleId] || 0) + 1;
    total_filtered += 1;
    if (!last_matched[ruleId]) last_matched[ruleId] = row.received_at;
  }
  return { days: safeDays, total_filtered, counts, last_matched };
}
