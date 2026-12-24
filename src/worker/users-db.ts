import {
  normalizeUserRole,
  sanitizeAllowedBanks,
  sanitizeAllowedModules,
  sanitizePermissions,
  type AuthUserProfile,
  type PermissionKey,
  type UserRecord,
  type UserRole,
} from '../shared/rbac';
import type { ToggleableModuleId } from '../shared/modules';
import { hashPasswordPbkdf2 } from './crypto';
import { ensureSchema } from './db';

interface RawUserRow {
  id: number;
  username: string;
  email: string | null;
  display_name: string;
  password_hash: string;
  role: string;
  permissions_json: string | null;
  allowed_modules_json: string | null;
  allowed_banks_json: string | null;
  is_active: number;
  token_version: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface InternalUserRow extends UserRecord {
  password_hash: string;
  token_version: number;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapUserRow(row: RawUserRow): InternalUserRow {
  const role = normalizeUserRole(row.role);
  const parsedPerms = parseJsonSafe<unknown>(row.permissions_json, null);
  const parsedModules =
    row.allowed_modules_json === null || row.allowed_modules_json === undefined
      ? null
      : parseJsonSafe<unknown>(row.allowed_modules_json, null);
  const parsedBanks = parseJsonSafe<unknown>(row.allowed_banks_json, []);
  return {
    id: Number(row.id),
    username: String(row.username),
    email: row.email ? String(row.email) : null,
    display_name: String(row.display_name || row.username),
    password_hash: String(row.password_hash),
    role,
    is_owner: role === 'owner',
    permissions: sanitizePermissions(parsedPerms, role),
    allowed_modules: sanitizeAllowedModules(parsedModules),
    allowed_banks: sanitizeAllowedBanks(parsedBanks),
    is_active: Boolean(row.is_active),
    token_version: Number(row.token_version || 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    last_login_at: row.last_login_at ? String(row.last_login_at) : null,
  };
}

export function toPublicUser(row: InternalUserRow): UserRecord {
  const { password_hash: _ph, token_version: _tv, ...pub } = row;
  return pub;
}

export function toAuthUserProfile(row: InternalUserRow): AuthUserProfile {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    display_name: row.display_name,
    role: row.role,
    is_owner: row.role === 'owner',
    permissions: row.permissions,
    allowed_modules: row.allowed_modules,
    allowed_banks: row.allowed_banks,
  };
}

export async function listUsers(db: D1Database): Promise<UserRecord[]> {
  await ensureSchema(db);
  const res = await db
    .prepare(
      `SELECT id, username, email, display_name, password_hash, role, permissions_json,
              allowed_modules_json, allowed_banks_json, is_active, token_version,
              created_at, updated_at, last_login_at
       FROM users
       ORDER BY id ASC`,
    )
    .all<RawUserRow>();
  return (res.results || []).map((r) => toPublicUser(mapUserRow(r)));
}

export async function getUserById(db: D1Database, id: number): Promise<InternalUserRow | null> {
  await ensureSchema(db);
  const row = await db
    .prepare(
      `SELECT id, username, email, display_name, password_hash, role, permissions_json,
              allowed_modules_json, allowed_banks_json, is_active, token_version,
              created_at, updated_at, last_login_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
    )
    .bind(id)
    .first<RawUserRow>();
  return row ? mapUserRow(row) : null;
}

export async function getUserByUsername(db: D1Database, username: string): Promise<InternalUserRow | null> {
  await ensureSchema(db);
  const clean = username.trim();
  if (!clean) return null;
  const row = await db
    .prepare(
      `SELECT id, username, email, display_name, password_hash, role, permissions_json,
              allowed_modules_json, allowed_banks_json, is_active, token_version,
              created_at, updated_at, last_login_at
       FROM users
       WHERE username = ? COLLATE NOCASE
       LIMIT 1`,
    )
    .bind(clean)
    .first<RawUserRow>();
  return row ? mapUserRow(row) : null;
}

export function validateUsername(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!/^[a-z0-9._-]{3,40}$/.test(s)) {
    throw new Error('Tên đăng nhập chỉ gồm chữ thường, số, dấu . _ - (3–40 ký tự)');
  }
  if (s === 'owner') {
    throw new Error('Tên đăng nhập "owner" được giữ cho tài khoản gốc hệ thống');
  }
  return s;
}

export interface CreateUserInput {
  username: string;
  email?: string | null;
  display_name?: string;
  password: string;
  role: UserRole;
  permissions?: PermissionKey[];
  allowed_modules?: ToggleableModuleId[] | null;
  allowed_banks?: string[];
  is_active?: boolean;
}

export async function createUser(db: D1Database, input: CreateUserInput): Promise<UserRecord> {
  await ensureSchema(db);
  const username = validateUsername(input.username);
  const email = input.email && input.email.trim() ? input.email.trim().toLowerCase() : null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Địa chỉ email không hợp lệ');
  }
  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 6) {
    throw new Error('Mật khẩu phải có ít nhất 6 ký tự');
  }
  const role = normalizeUserRole(input.role);
  const safeRole: UserRole = role === 'owner' ? 'admin' : role;
  const permissions = sanitizePermissions(input.permissions, safeRole);
  const allowedModules = sanitizeAllowedModules(input.allowed_modules);
  const allowedBanks = sanitizeAllowedBanks(input.allowed_banks);
  const displayName = (input.display_name || username).trim().slice(0, 80);
  const isActive = input.is_active === false ? 0 : 1;
  const passwordHash = await hashPasswordPbkdf2(password);
  const now = new Date().toISOString();

  const existing = await getUserByUsername(db, username);
  if (existing) {
    throw new Error(`Tên đăng nhập "${username}" đã tồn tại`);
  }

  const res = await db
    .prepare(
      `INSERT INTO users
         (username, email, display_name, password_hash, role, permissions_json,
          allowed_modules_json, allowed_banks_json, is_active, token_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(
      username,
      email,
      displayName,
      passwordHash,
      safeRole,
      JSON.stringify(permissions),
      allowedModules === null ? null : JSON.stringify(allowedModules),
      JSON.stringify(allowedBanks),
      isActive,
      now,
      now,
    )
    .run();
  const id = Number(res.meta?.last_row_id || 0);
  const created = id > 0 ? await getUserById(db, id) : await getUserByUsername(db, username);
  if (!created) throw new Error('Không thể tạo tài khoản người dùng');
  return toPublicUser(created);
}

export interface UpdateUserInput {
  display_name?: string;
  email?: string | null;
  role?: UserRole;
  permissions?: PermissionKey[];
  allowed_modules?: ToggleableModuleId[] | null;
  allowed_banks?: string[];
  is_active?: boolean;
}

export async function updateUser(
  db: D1Database,
  id: number,
  patch: UpdateUserInput,
): Promise<UserRecord> {
  const existing = await getUserById(db, id);
  if (!existing) throw new Error('Không tìm thấy tài khoản người dùng');

  const nextRole =
    patch.role !== undefined
      ? (normalizeUserRole(patch.role) === 'owner' ? 'admin' : normalizeUserRole(patch.role))
      : existing.role;
  const nextEmail =
    patch.email !== undefined
      ? patch.email && patch.email.trim()
        ? patch.email.trim().toLowerCase()
        : null
      : existing.email;
  if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
    throw new Error('Địa chỉ email không hợp lệ');
  }
  const nextDisplayName =
    patch.display_name !== undefined
      ? (patch.display_name.trim() || existing.username).slice(0, 80)
      : existing.display_name;
  const nextPermissions =
    patch.permissions !== undefined
      ? sanitizePermissions(patch.permissions, nextRole)
      : existing.permissions;
  const nextModules =
    patch.allowed_modules !== undefined
      ? sanitizeAllowedModules(patch.allowed_modules)
      : existing.allowed_modules;
  const nextBanks =
    patch.allowed_banks !== undefined
      ? sanitizeAllowedBanks(patch.allowed_banks)
      : existing.allowed_banks;
  const nextActive = patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : existing.is_active ? 1 : 0;
  const now = new Date().toISOString();

  await db
    .prepare(
      `UPDATE users
       SET email = ?, display_name = ?, role = ?, permissions_json = ?,
           allowed_modules_json = ?, allowed_banks_json = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      nextEmail,
      nextDisplayName,
      nextRole,
      JSON.stringify(nextPermissions),
      nextModules === null ? null : JSON.stringify(nextModules),
      JSON.stringify(nextBanks),
      nextActive,
      now,
      id,
    )
    .run();

  if (!nextActive) {
    await revokeAllSessionsForUser(db, id);
  }
  const updated = await getUserById(db, id);
  if (!updated) throw new Error('Không thể cập nhật tài khoản');
  return toPublicUser(updated);
}

export async function updateUserPassword(
  db: D1Database,
  id: number,
  newPassword: string,
  revokeSessions = true,
): Promise<number> {
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự');
  }
  const existing = await getUserById(db, id);
  if (!existing) throw new Error('Không tìm thấy tài khoản người dùng');
  const nextVersion = existing.token_version + 1;
  const hash = await hashPasswordPbkdf2(newPassword);
  const now = new Date().toISOString();
  await db
    .prepare('UPDATE users SET password_hash = ?, token_version = ?, updated_at = ? WHERE id = ?')
    .bind(hash, nextVersion, now, id)
    .run();
  if (revokeSessions) {
    await revokeAllSessionsForUser(db, id);
  }
  return nextVersion;
}

export async function deleteUser(db: D1Database, id: number): Promise<boolean> {
  await ensureSchema(db);
  await revokeAllSessionsForUser(db, id);
  const res = await db.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
  return Number(res.meta?.changes || 0) > 0;
}

export async function touchUserLastLogin(db: D1Database, id: number): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare('UPDATE users SET last_login_at = ? WHERE id = ?')
    .bind(now, id)
    .run()
    .catch(() => {});
}

export async function revokeAllSessionsForUser(db: D1Database, userId: number): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
    .bind(now, userId)
    .run();
}
