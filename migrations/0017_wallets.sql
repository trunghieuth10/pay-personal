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

ALTER TABLE transactions ADD COLUMN wallet_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_transactions_wallet_id
  ON transactions (wallet_id);
