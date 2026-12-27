-- Sổ Hiếu Hỉ, Quản lý Sự kiện & Lịch Âm Dương

CREATE TABLE IF NOT EXISTS event_contacts (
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
);

CREATE TABLE IF NOT EXISTS personal_events (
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
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS social_gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER REFERENCES event_contacts(id) ON DELETE SET NULL,
  event_id INTEGER REFERENCES personal_events(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL DEFAULT 'wedding',
  event_title TEXT NOT NULL DEFAULT '',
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
);

CREATE INDEX IF NOT EXISTS idx_event_contacts_group ON event_contacts (relation_group, is_archived);
CREATE INDEX IF NOT EXISTS idx_personal_events_type ON personal_events (event_type, is_archived);
CREATE INDEX IF NOT EXISTS idx_personal_events_recurrence ON personal_events (recurrence, remind_enabled);
CREATE INDEX IF NOT EXISTS idx_social_gifts_contact ON social_gifts (contact_id, gift_date DESC);
CREATE INDEX IF NOT EXISTS idx_social_gifts_event ON social_gifts (event_id, gift_date DESC);
CREATE INDEX IF NOT EXISTS idx_social_gifts_reply ON social_gifts (reply_to_gift_id);
CREATE INDEX IF NOT EXISTS idx_social_gifts_tx ON social_gifts (linked_transaction_id);
CREATE INDEX IF NOT EXISTS idx_social_gifts_date ON social_gifts (gift_date DESC, id DESC);
