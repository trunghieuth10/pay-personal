-- Pay Personal D1 Schema (SQLite)

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS inbound_events (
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
);

CREATE INDEX IF NOT EXISTS idx_inbound_events_received_at ON inbound_events(received_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbound_events_status ON inbound_events(status, received_at DESC);

CREATE TABLE IF NOT EXISTS transactions (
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
  raw_data TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_order_id ON transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_transactions_bank_code ON transactions(bank_code);
CREATE INDEX IF NOT EXISTS idx_transactions_dedupe ON transactions(bank_code, amount, order_id, transaction_date DESC);

CREATE TABLE IF NOT EXISTS webhooks (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
  FOREIGN KEY (webhook_id) REFERENCES webhooks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_deliveries_tx ON webhook_deliveries(transaction_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_deliveries_retry ON webhook_deliveries(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_deliveries_created ON webhook_deliveries(created_at DESC);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bank_code TEXT NOT NULL,
  bank_bin TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_holder TEXT NOT NULL,
  default_prefix TEXT NOT NULL DEFAULT 'DH',
  aliases_json TEXT NOT NULL DEFAULT '[]',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Savings Books (Term Deposits & Demand Savings)
CREATE TABLE IF NOT EXISTS savings_books (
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
  status TEXT NOT NULL DEFAULT 'active',
  settled_at TEXT,
  settled_amount INTEGER,
  early_withdrawal_rate_pct REAL NOT NULL DEFAULT 0.1,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  reminder_days_before INTEGER NOT NULL DEFAULT 3,
  last_maturity_notified_date TEXT,
  linked_open_tx_id INTEGER,
  linked_settle_tx_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_savings_books_status_maturity
  ON savings_books (status, maturity_date);

-- Multi-Wallet Management (Cash, E-Wallets, Custom Funds) & Internal Transfers
CREATE TABLE IF NOT EXISTS wallets (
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
);

CREATE INDEX IF NOT EXISTS idx_wallets_type_archived
  ON wallets (is_archived, wallet_type);

CREATE TABLE IF NOT EXISTS wallet_transfers (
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
);

CREATE INDEX IF NOT EXISTS idx_wallet_transfers_date
  ON wallet_transfers (transfer_date DESC, id DESC);
