-- Extend credit_card_installments with interest/fee, key dates, and linked origin/refund transactions
ALTER TABLE credit_card_installments ADD COLUMN interest_rate_pct REAL NOT NULL DEFAULT 0;
ALTER TABLE credit_card_installments ADD COLUMN fee_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE credit_card_installments ADD COLUMN total_payable INTEGER NOT NULL DEFAULT 0;
ALTER TABLE credit_card_installments ADD COLUMN purchase_date TEXT NOT NULL DEFAULT '';
ALTER TABLE credit_card_installments ADD COLUMN converted_date TEXT NOT NULL DEFAULT '';
ALTER TABLE credit_card_installments ADD COLUMN origin_transaction_id INTEGER;
ALTER TABLE credit_card_installments ADD COLUMN refund_transaction_id INTEGER;

UPDATE credit_card_installments
SET total_payable = total_amount
WHERE total_payable = 0 AND total_amount > 0;

UPDATE credit_card_installments
SET converted_date = start_date
WHERE converted_date = '' AND start_date != '';

-- Child table for tracking each monthly installment payment and its linked transaction
CREATE TABLE IF NOT EXISTS credit_card_installment_payments (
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
);

CREATE INDEX IF NOT EXISTS idx_cc_inst_payments_plan ON credit_card_installment_payments(plan_id);
CREATE INDEX IF NOT EXISTS idx_cc_inst_payments_tx ON credit_card_installment_payments(transaction_id);
