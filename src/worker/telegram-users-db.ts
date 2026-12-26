export type TelegramUserRole = 'admin' | 'operator' | 'viewer' | 'blocked';

export interface TelegramUserPermissions {
  can_view?: boolean;
  can_create_tx?: boolean;
  can_manage_qr?: boolean;
  can_manage_settings?: boolean;
  can_use_miniapp?: boolean;
}

export interface TelegramUserRecord {
  id: number;
  telegram_user_id: string;
  username: string;
  first_name: string;
  last_name: string;
  last_chat_id: string;
  last_chat_type: string;
  interaction_count: number;
  first_seen_at: string;
  last_seen_at: string;
  role: TelegramUserRole;
  is_blocked_bot: boolean;
  is_blocked_web: boolean;
  linked_user_id: number | null;
  note: string;
  permissions: TelegramUserPermissions;
  updated_at: string;
}

export interface TelegramUserProfileInput {
  id?: number | string;
  username?: string;
  first_name?: string;
  last_name?: string;
  is_bot?: boolean;
}

export const TELEGRAM_USERS_SCHEMA_STATEMENTS = [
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
];

export const DEFAULT_PERMISSIONS_BY_ROLE: Record<TelegramUserRole, Required<TelegramUserPermissions>> = {
  admin: {
    can_view: true,
    can_create_tx: true,
    can_manage_qr: true,
    can_manage_settings: true,
    can_use_miniapp: true,
  },
  operator: {
    can_view: true,
    can_create_tx: true,
    can_manage_qr: true,
    can_manage_settings: false,
    can_use_miniapp: true,
  },
  viewer: {
    can_view: true,
    can_create_tx: false,
    can_manage_qr: false,
    can_manage_settings: false,
    can_use_miniapp: true,
  },
  blocked: {
    can_view: false,
    can_create_tx: false,
    can_manage_qr: false,
    can_manage_settings: false,
    can_use_miniapp: false,
  },
};

export function normalizeTelegramUserRole(raw: unknown): TelegramUserRole {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'admin' || s === 'operator' || s === 'viewer' || s === 'blocked') return s;
  return 'viewer';
}

function parsePermissionsJson(raw: unknown): TelegramUserPermissions {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: TelegramUserPermissions = {};
    if (typeof parsed.can_view === 'boolean') out.can_view = parsed.can_view;
    if (typeof parsed.can_create_tx === 'boolean') out.can_create_tx = parsed.can_create_tx;
    if (typeof parsed.can_manage_qr === 'boolean') out.can_manage_qr = parsed.can_manage_qr;
    if (typeof parsed.can_manage_settings === 'boolean') out.can_manage_settings = parsed.can_manage_settings;
    if (typeof parsed.can_use_miniapp === 'boolean') out.can_use_miniapp = parsed.can_use_miniapp;
    return out;
  } catch {
    return {};
  }
}

export function resolveEffectiveTelegramPermissions(
  user: Pick<TelegramUserRecord, 'role' | 'is_blocked_bot' | 'permissions'>,
): Required<TelegramUserPermissions> {
  if (user.is_blocked_bot || user.role === 'blocked') {
    return { ...DEFAULT_PERMISSIONS_BY_ROLE.blocked };
  }
  const base = DEFAULT_PERMISSIONS_BY_ROLE[user.role] || DEFAULT_PERMISSIONS_BY_ROLE.viewer;
  return {
    can_view: user.permissions.can_view ?? base.can_view,
    can_create_tx: user.permissions.can_create_tx ?? base.can_create_tx,
    can_manage_qr: user.permissions.can_manage_qr ?? base.can_manage_qr,
    can_manage_settings: user.permissions.can_manage_settings ?? base.can_manage_settings,
    can_use_miniapp: user.permissions.can_use_miniapp ?? base.can_use_miniapp,
  };
}

function mapTelegramUserRow(row: Record<string, unknown>): TelegramUserRecord {
  return {
    id: Number(row.id),
    telegram_user_id: String(row.telegram_user_id || ''),
    username: String(row.username || ''),
    first_name: String(row.first_name || ''),
    last_name: String(row.last_name || ''),
    last_chat_id: String(row.last_chat_id || ''),
    last_chat_type: String(row.last_chat_type || 'private'),
    interaction_count: Math.max(0, Number(row.interaction_count || 0)),
    first_seen_at: String(row.first_seen_at || ''),
    last_seen_at: String(row.last_seen_at || ''),
    role: normalizeTelegramUserRole(row.role),
    is_blocked_bot: Number(row.is_blocked_bot || 0) === 1,
    is_blocked_web: Number(row.is_blocked_web || 0) === 1,
    linked_user_id:
      row.linked_user_id != null && Number(row.linked_user_id) > 0 ? Number(row.linked_user_id) : null,
    note: String(row.note || ''),
    permissions: parsePermissionsJson(row.permissions_json),
    updated_at: String(row.updated_at || ''),
  };
}

export async function ensureTelegramUsersSchema(db: D1Database): Promise<void> {
  await db.batch(TELEGRAM_USERS_SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
}

function isMissingTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such table:\s*telegram_users/i.test(msg);
}

export async function recordTelegramUserInteraction(
  db: D1Database,
  user: TelegramUserProfileInput | undefined | null,
  chatId: string,
  chatType: string,
  defaultRoleIfAuthorized?: TelegramUserRole,
): Promise<void> {
  if (!user || user.id == null || user.is_bot) return;
  const tgId = String(user.id).trim();
  if (!tgId || !/^-?\d+$/.test(tgId)) return;

  const username = String(user.username || '').trim().slice(0, 64);
  const firstName = String(user.first_name || '').trim().slice(0, 100);
  const lastName = String(user.last_name || '').trim().slice(0, 100);
  const cleanChatId = String(chatId || '').trim().slice(0, 64);
  const cleanChatType = String(chatType || 'private').trim().slice(0, 24);
  const initialRole: TelegramUserRole = defaultRoleIfAuthorized || 'viewer';
  const nowIso = new Date().toISOString();

  const runUpsert = () =>
    db
      .prepare(
        `INSERT INTO telegram_users (
          telegram_user_id, username, first_name, last_name,
          last_chat_id, last_chat_type, interaction_count,
          first_seen_at, last_seen_at, role,
          is_blocked_bot, is_blocked_web, linked_user_id, note, permissions_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0, 0, NULL, '', '{}', ?)
        ON CONFLICT(telegram_user_id) DO UPDATE SET
          username = CASE WHEN excluded.username != '' THEN excluded.username ELSE telegram_users.username END,
          first_name = CASE WHEN excluded.first_name != '' THEN excluded.first_name ELSE telegram_users.first_name END,
          last_name = CASE WHEN excluded.last_name != '' THEN excluded.last_name ELSE telegram_users.last_name END,
          last_chat_id = excluded.last_chat_id,
          last_chat_type = excluded.last_chat_type,
          interaction_count = telegram_users.interaction_count + 1,
          last_seen_at = excluded.last_seen_at,
          updated_at = excluded.updated_at`,
      )
      .bind(tgId, username, firstName, lastName, cleanChatId, cleanChatType, nowIso, nowIso, initialRole, nowIso)
      .run();

  try {
    await runUpsert();
  } catch (err) {
    if (isMissingTableError(err)) {
      await ensureTelegramUsersSchema(db);
      await runUpsert();
    } else {
      console.warn('[telegram-users] Failed to record interaction:', err instanceof Error ? err.message : String(err));
    }
  }
}

export async function getTelegramUserByTelegramId(
  db: D1Database,
  telegramUserId: string,
): Promise<TelegramUserRecord | null> {
  const tgId = String(telegramUserId || '').trim();
  if (!tgId) return null;
  const query = () =>
    db
      .prepare('SELECT * FROM telegram_users WHERE telegram_user_id = ? LIMIT 1')
      .bind(tgId)
      .first<Record<string, unknown>>();
  try {
    const row = await query();
    return row ? mapTelegramUserRow(row) : null;
  } catch (err) {
    if (isMissingTableError(err)) {
      await ensureTelegramUsersSchema(db);
      return null;
    }
    throw err;
  }
}

export async function getTelegramUserById(db: D1Database, id: number): Promise<TelegramUserRecord | null> {
  const query = () =>
    db.prepare('SELECT * FROM telegram_users WHERE id = ? LIMIT 1').bind(id).first<Record<string, unknown>>();
  try {
    const row = await query();
    return row ? mapTelegramUserRow(row) : null;
  } catch (err) {
    if (isMissingTableError(err)) {
      await ensureTelegramUsersSchema(db);
      return null;
    }
    throw err;
  }
}

export async function listTelegramUsers(db: D1Database, limit = 200): Promise<TelegramUserRecord[]> {
  const safeLimit = Math.min(500, Math.max(1, Math.trunc(limit)));
  const query = () =>
    db
      .prepare('SELECT * FROM telegram_users ORDER BY last_seen_at DESC, id DESC LIMIT ?')
      .bind(safeLimit)
      .all<Record<string, unknown>>();
  try {
    const { results } = await query();
    return (results || []).map(mapTelegramUserRow);
  } catch (err) {
    if (isMissingTableError(err)) {
      await ensureTelegramUsersSchema(db);
      const { results } = await query();
      return (results || []).map(mapTelegramUserRow);
    }
    throw err;
  }
}

export async function isWebUserBlockedByTelegram(db: D1Database, userId: number): Promise<boolean> {
  if (!userId || userId <= 0) return false;
  try {
    const row = await db
      .prepare('SELECT id FROM telegram_users WHERE linked_user_id = ? AND is_blocked_web = 1 LIMIT 1')
      .bind(userId)
      .first<{ id: number }>();
    return Boolean(row);
  } catch (err) {
    if (isMissingTableError(err)) return false;
    return false;
  }
}

export async function updateTelegramUser(
  db: D1Database,
  id: number,
  patch: {
    role?: TelegramUserRole;
    is_blocked_bot?: boolean;
    is_blocked_web?: boolean;
    linked_user_id?: number | null;
    note?: string;
    permissions?: TelegramUserPermissions;
  },
): Promise<TelegramUserRecord | null> {
  const existing = await getTelegramUserById(db, id);
  if (!existing) return null;

  const nextRole = patch.role !== undefined ? normalizeTelegramUserRole(patch.role) : existing.role;
  const nextBlockedBot =
    patch.is_blocked_bot !== undefined
      ? patch.is_blocked_bot
      : nextRole === 'blocked'
        ? true
        : patch.role !== undefined && patch.role !== 'blocked'
          ? false
          : existing.is_blocked_bot;
  const nextBlockedWeb =
    patch.is_blocked_web !== undefined ? Boolean(patch.is_blocked_web) : existing.is_blocked_web;
  const nextLinkedUserId =
    patch.linked_user_id !== undefined
      ? patch.linked_user_id && Number(patch.linked_user_id) > 0
        ? Math.trunc(Number(patch.linked_user_id))
        : null
      : existing.linked_user_id;
  const nextNote = patch.note !== undefined ? String(patch.note).trim().slice(0, 300) : existing.note;

  const mergedPermissions: TelegramUserPermissions =
    patch.permissions !== undefined
      ? {
          ...(typeof patch.permissions.can_view === 'boolean' ? { can_view: patch.permissions.can_view } : {}),
          ...(typeof patch.permissions.can_create_tx === 'boolean'
            ? { can_create_tx: patch.permissions.can_create_tx }
            : {}),
          ...(typeof patch.permissions.can_manage_qr === 'boolean'
            ? { can_manage_qr: patch.permissions.can_manage_qr }
            : {}),
          ...(typeof patch.permissions.can_manage_settings === 'boolean'
            ? { can_manage_settings: patch.permissions.can_manage_settings }
            : {}),
          ...(typeof patch.permissions.can_use_miniapp === 'boolean'
            ? { can_use_miniapp: patch.permissions.can_use_miniapp }
            : {}),
        }
      : existing.permissions;

  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE telegram_users
       SET role = ?, is_blocked_bot = ?, is_blocked_web = ?,
           linked_user_id = ?, note = ?, permissions_json = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      nextRole,
      nextBlockedBot ? 1 : 0,
      nextBlockedWeb ? 1 : 0,
      nextLinkedUserId,
      nextNote,
      JSON.stringify(mergedPermissions),
      nowIso,
      id,
    )
    .run();

  return getTelegramUserById(db, id);
}

export async function deleteTelegramUser(db: D1Database, id: number): Promise<boolean> {
  try {
    const res = await db.prepare('DELETE FROM telegram_users WHERE id = ?').bind(id).run();
    return Number(res.meta.changes || 0) > 0;
  } catch (err) {
    if (isMissingTableError(err)) {
      await ensureTelegramUsersSchema(db);
      return false;
    }
    throw err;
  }
}

async function hmacSha256Raw(key: ArrayBuffer | Uint8Array, message: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
}

function bytesToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies Telegram Mini App `initData` HMAC-SHA256 signature per official Telegram spec
 * and returns the verified Telegram user ID (or null if invalid/tampered).
 */
export async function verifyTelegramMiniAppInitData(
  initData: string,
  botToken: string,
): Promise<{ userId: string; username?: string } | null> {
  const raw = String(initData || '').trim();
  const token = String(botToken || '').trim();
  if (!raw || !token) return null;

  const params = new URLSearchParams(raw);
  const hash = (params.get('hash') || '').trim().toLowerCase();
  if (!hash) return null;

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`);
    }
  });
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.join('\n');

  const secretKey = await hmacSha256Raw(new TextEncoder().encode('WebAppData'), token);
  const signature = await hmacSha256Raw(secretKey, dataCheckString);
  const expectedHex = bytesToHex(signature).toLowerCase();
  if (!timingSafeHexEqual(expectedHex, hash)) {
    return null;
  }

  const userJson = params.get('user');
  if (!userJson) return null;
  try {
    const userObj = JSON.parse(userJson) as { id?: number | string; username?: string };
    if (userObj?.id == null) return null;
    const userId = String(userObj.id).trim();
    if (!/^-?\d+$/.test(userId)) return null;
    return {
      userId,
      username: typeof userObj.username === 'string' ? userObj.username : undefined,
    };
  } catch {
    return null;
  }
}
