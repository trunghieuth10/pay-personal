-- Add missing indexes on declared foreign keys for faster ON DELETE CASCADE & joins.
CREATE INDEX IF NOT EXISTS idx_category_rules_category
  ON category_rules(category_id);

CREATE INDEX IF NOT EXISTS idx_deliveries_webhook
  ON webhook_deliveries(webhook_id, id DESC);

-- Note: savings_books.linked_interest_tx_id is added idempotently at runtime by ensureSchema()
-- in src/worker/db.ts because SQLite does not support ALTER TABLE ... ADD COLUMN IF NOT EXISTS.
