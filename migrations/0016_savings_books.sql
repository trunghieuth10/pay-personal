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
