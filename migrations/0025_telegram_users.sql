-- Track Telegram users who have interacted with the bot, with RBAC roles and bot/web blocking
CREATE TABLE IF NOT EXISTS telegram_users (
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
);

CREATE INDEX IF NOT EXISTS idx_tg_users_seen
  ON telegram_users(last_seen_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_tg_users_role
  ON telegram_users(role, is_blocked_bot, is_blocked_web);

CREATE INDEX IF NOT EXISTS idx_tg_users_linked
  ON telegram_users(linked_user_id)
  WHERE linked_user_id IS NOT NULL;
