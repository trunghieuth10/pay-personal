// Extracted static D1 bootstrap & FTS5 schema DDL from src/worker/db.ts

export const BOOTSTRAP_STATEMENTS = [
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
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email TEXT COLLATE NOCASE UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'viewer',
    permissions_json TEXT NOT NULL DEFAULT '[]',
    allowed_modules_json TEXT,
    allowed_banks_json TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_active_role ON users(is_active, role)`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    actor_username TEXT NOT NULL DEFAULT 'owner',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT,
    detail_json TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id, id DESC)`,
  `CREATE TABLE IF NOT EXISTS telegram_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_user_id TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL DEFAULT '',
    first_name TEXT NOT NULL DEFAULT '',
    last_name TEXT NOT NULL DEFAULT '',
    last_chat_id TEXT NOT NULL DEFAULT '',
    last_chat_type TEXT NOT NULL DEFAULT 'private',
    interaction_count INTEGER NOT NULL DEFAULT 1,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'viewer',
    is_blocked_bot INTEGER NOT NULL DEFAULT 0,
    is_blocked_web INTEGER NOT NULL DEFAULT 0,
    linked_user_id INTEGER,
    note TEXT NOT NULL DEFAULT '',
    permissions_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tg_users_seen ON telegram_users(last_seen_at DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_tg_users_role ON telegram_users(role, is_blocked_bot, is_blocked_web)`,
  `CREATE INDEX IF NOT EXISTS idx_tg_users_linked ON telegram_users(linked_user_id) WHERE linked_user_id IS NOT NULL`,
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
  `CREATE INDEX IF NOT EXISTS idx_deliveries_webhook ON webhook_deliveries(webhook_id, id DESC)`,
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
  `CREATE TABLE IF NOT EXISTS event_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    relation_group TEXT NOT NULL DEFAULT 'friend',
    household_note TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS personal_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    event_type TEXT NOT NULL DEFAULT 'personal',
    calendar_type TEXT NOT NULL DEFAULT 'solar',
    solar_date TEXT,
    lunar_day INTEGER,
    lunar_month INTEGER,
    lunar_year INTEGER,
    lunar_is_leap INTEGER NOT NULL DEFAULT 0,
    recurrence TEXT NOT NULL DEFAULT 'none',
    remind_enabled INTEGER NOT NULL DEFAULT 1,
    remind_days_before_json TEXT NOT NULL DEFAULT '[3,1,0]',
    is_host_event INTEGER NOT NULL DEFAULT 0,
    event_cost_vnd INTEGER NOT NULL DEFAULT 0,
    default_exclude_report INTEGER NOT NULL DEFAULT 0,
    location TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    last_reminded_key TEXT,
    external_uid TEXT,
    external_source TEXT,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS social_gifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id INTEGER REFERENCES event_contacts(id) ON DELETE SET NULL,
    event_id INTEGER REFERENCES personal_events(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL DEFAULT 'wedding',
    event_title TEXT NOT NULL DEFAULT '',
    invited_by TEXT NOT NULL DEFAULT '',
    direction TEXT NOT NULL DEFAULT 'given',
    reciprocity_type TEXT NOT NULL DEFAULT 'initial',
    reply_to_gift_id INTEGER REFERENCES social_gifts(id) ON DELETE SET NULL,
    gift_form TEXT NOT NULL DEFAULT 'cash',
    amount_vnd INTEGER NOT NULL DEFAULT 0,
    asset_quantity REAL,
    asset_unit TEXT,
    asset_quote_code TEXT,
    asset_label TEXT,
    in_kind_description TEXT NOT NULL DEFAULT '',
    attendance_mode TEXT NOT NULL DEFAULT 'attended',
    proxy_person TEXT NOT NULL DEFAULT '',
    gift_date TEXT NOT NULL,
    lunar_date_label TEXT NOT NULL DEFAULT '',
    linked_transaction_id INTEGER,
    linked_precious_holding_id INTEGER,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_event_contacts_group ON event_contacts (relation_group, is_archived)',
  'CREATE INDEX IF NOT EXISTS idx_personal_events_type ON personal_events (event_type, is_archived)',
  'CREATE INDEX IF NOT EXISTS idx_personal_events_recurrence ON personal_events (recurrence, remind_enabled)',
  'CREATE INDEX IF NOT EXISTS idx_social_gifts_contact ON social_gifts (contact_id, gift_date DESC)',
  'CREATE INDEX IF NOT EXISTS idx_social_gifts_event ON social_gifts (event_id, gift_date DESC)',
  'CREATE INDEX IF NOT EXISTS idx_social_gifts_reply ON social_gifts (reply_to_gift_id)',
  'CREATE INDEX IF NOT EXISTS idx_social_gifts_tx ON social_gifts (linked_transaction_id)',
  'CREATE INDEX IF NOT EXISTS idx_social_gifts_date ON social_gifts (gift_date DESC, id DESC)',
];

export const FTS_BOOTSTRAP_STATEMENTS = [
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
