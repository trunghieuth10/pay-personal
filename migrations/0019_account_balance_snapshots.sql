-- Materialized per-account latest transaction & balance snapshot for O(accounts) dashboard reads
-- and removal of redundant single-column bank_code index.

DROP INDEX IF EXISTS idx_transactions_bank_code;

CREATE TABLE IF NOT EXISTS account_balance_snapshots (
  bank_code TEXT NOT NULL,
  account_number TEXT NOT NULL,
  bank_name TEXT,
  last_tx_at TEXT,
  latest_balance REAL,
  latest_balance_at TEXT,
  latest_balance_tx_id INTEGER,
  PRIMARY KEY (bank_code, account_number)
);
