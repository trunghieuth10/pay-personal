-- Migration 0022: Multi-user RBAC table and admin_sessions user scoping
-- Aligned with src/worker/db-schema.ts and src/worker/db.ts
CREATE TABLE IF NOT EXISTS users (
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
);

CREATE INDEX IF NOT EXISTS idx_users_active_role ON users(is_active, role);

ALTER TABLE admin_sessions ADD COLUMN user_id INTEGER;
ALTER TABLE admin_sessions ADD COLUMN role TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_admin_sessions_user ON admin_sessions(user_id, revoked_at, expires_at);
