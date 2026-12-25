import type { AdminAuthMethod, AdminSessionRecord } from '../shared/types';
import { sha256Hex } from './crypto';
import { ensureSchema } from './db';
import { LOGIN_WINDOW_SEC } from './db-mappers';

function mapAdminSessionRow(
  row: Record<string, unknown>,
  currentSessionId?: string | null,
): AdminSessionRecord {
  const sessionId = String(row.session_id || '');
  const rawMethod = String(row.auth_method || 'password');
  const authMethod: AdminAuthMethod =
    rawMethod === 'google' || rawMethod === 'passkey' || rawMethod === 'cf_access' ? rawMethod : 'password';
  return {
    id: Number(row.id),
    session_id: sessionId,
    auth_method: authMethod,
    user_email: row.user_email ? String(row.user_email) : null,
    ip_address: row.ip_address ? String(row.ip_address) : null,
    user_agent: row.user_agent ? String(row.user_agent) : null,
    created_at: String(row.created_at || ''),
    last_used_at: String(row.last_used_at || ''),
    expires_at: String(row.expires_at || ''),
    is_current: Boolean(currentSessionId && sessionId === currentSessionId),
  };
}

export async function createAdminSessionRecord(
  db: D1Database,
  input: {
    sessionId: string;
    rawToken: string;
    authMethod: AdminAuthMethod;
    userEmail?: string | null;
    userId?: number | null;
    role?: string;
    ipAddress?: string | null;
    userAgent?: string | null;
    ttlSeconds?: number;
    expiresAt?: string;
  },
): Promise<AdminSessionRecord> {
  await ensureSchema(db);
  const sessionId = input.sessionId.trim();
  if (!sessionId || !input.rawToken) {
    throw new Error('sessionId và rawToken không được rỗng');
  }
  const tokenHash = await sha256Hex(input.rawToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const ttl = input.ttlSeconds ?? 7 * 24 * 3600;
  const expiresAt = input.expiresAt ?? new Date(now.getTime() + ttl * 1000).toISOString();
  const userEmail = input.userEmail ? input.userEmail.trim().toLowerCase().slice(0, 160) : null;
  const userId = typeof input.userId === 'number' && Number.isInteger(input.userId) && input.userId > 0 ? input.userId : null;
  const role = input.role ? input.role.trim().slice(0, 32) : 'owner';
  const ipAddress = input.ipAddress ? input.ipAddress.trim().slice(0, 128) : null;
  const userAgent = input.userAgent ? input.userAgent.trim().slice(0, 512) : null;

  const res = await db
    .prepare(
      `INSERT INTO admin_sessions (
        session_id, session_token_hash, auth_method, user_email, user_id, role, ip_address, user_agent,
        created_at, last_used_at, expires_at, revoked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    )
    .bind(
      sessionId,
      tokenHash,
      input.authMethod,
      userEmail,
      userId,
      role,
      ipAddress,
      userAgent,
      nowIso,
      nowIso,
      expiresAt,
    )
    .run();

  return {
    id: Number(res.meta.last_row_id || 0),
    session_id: sessionId,
    auth_method: input.authMethod,
    user_email: userEmail,
    ip_address: ipAddress,
    user_agent: userAgent,
    created_at: nowIso,
    last_used_at: nowIso,
    expires_at: expiresAt,
    is_current: true,
  };
}

export async function validateTrackedAdminSessionWithTouch(
  db: D1Database,
  sessionId: string,
  rawToken: string,
): Promise<{ active: boolean; needsTouch: boolean }> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId || !rawToken) return { active: false, needsTouch: false };
  const tokenHash = await sha256Hex(rawToken);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const row = await db
    .prepare(
      `SELECT id, last_used_at FROM admin_sessions
       WHERE session_id = ? AND session_token_hash = ? AND revoked_at IS NULL AND expires_at > ?
       LIMIT 1`,
    )
    .bind(cleanId, tokenHash, nowIso)
    .first<{ id: number; last_used_at: string | null }>();
  if (!row) return { active: false, needsTouch: false };
  const lastUsedMs = row.last_used_at ? Date.parse(row.last_used_at) : NaN;
  const needsTouch = !Number.isFinite(lastUsedMs) || nowMs - lastUsedMs >= 10 * 60_000;
  return { active: true, needsTouch };
}

export async function validateTrackedAdminSession(
  db: D1Database,
  sessionId: string,
  rawToken: string,
): Promise<boolean> {
  const { active } = await validateTrackedAdminSessionWithTouch(db, sessionId, rawToken);
  return active;
}

export async function touchAdminSession(db: D1Database, sessionId: string): Promise<void> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId) return;
  await db
    .prepare('UPDATE admin_sessions SET last_used_at = ? WHERE session_id = ? AND revoked_at IS NULL')
    .bind(new Date().toISOString(), cleanId)
    .run();
}

export async function listActiveAdminSessions(
  db: D1Database,
  currentSessionId?: string | null,
  scopeUserId?: number | null,
): Promise<AdminSessionRecord[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const hasScope = typeof scopeUserId === 'number' && scopeUserId > 0;
  const { results } = hasScope
    ? await db
        .prepare(
          `SELECT id, session_id, auth_method, user_email, ip_address, user_agent, created_at, last_used_at, expires_at
           FROM admin_sessions
           WHERE revoked_at IS NULL AND expires_at > ? AND user_id = ?
           ORDER BY last_used_at DESC, id DESC`,
        )
        .bind(nowIso, scopeUserId)
        .all<Record<string, unknown>>()
    : await db
        .prepare(
          `SELECT id, session_id, auth_method, user_email, ip_address, user_agent, created_at, last_used_at, expires_at
           FROM admin_sessions
           WHERE revoked_at IS NULL AND expires_at > ?
           ORDER BY last_used_at DESC, id DESC`,
        )
        .bind(nowIso)
        .all<Record<string, unknown>>();
  return results.map((row) => mapAdminSessionRow(row, currentSessionId));
}

export async function revokeAdminSessionByIdWithInfo(
  db: D1Database,
  id: number,
  scopeUserId?: number | null,
): Promise<{ revoked: boolean; sessionId: string | null }> {
  await ensureSchema(db);
  if (!Number.isInteger(id) || id <= 0) return { revoked: false, sessionId: null };
  const nowIso = new Date().toISOString();
  const hasScope = typeof scopeUserId === 'number' && scopeUserId > 0;
  const [selectRes, updateRes] = hasScope
    ? await db.batch([
        db.prepare('SELECT session_id FROM admin_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL').bind(id, scopeUserId),
        db.prepare('UPDATE admin_sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL').bind(nowIso, id, scopeUserId),
      ])
    : await db.batch([
        db.prepare('SELECT session_id FROM admin_sessions WHERE id = ? AND revoked_at IS NULL').bind(id),
        db.prepare('UPDATE admin_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').bind(nowIso, id),
      ]);
  const revoked = Number(updateRes.meta.changes || 0) > 0;
  const firstRow = selectRes.results[0] as { session_id?: string } | undefined;
  const sessionId = revoked && firstRow?.session_id ? String(firstRow.session_id) : null;
  return { revoked, sessionId };
}

export async function revokeAdminSessionById(db: D1Database, id: number): Promise<boolean> {
  const { revoked } = await revokeAdminSessionByIdWithInfo(db, id);
  return revoked;
}

/** Revoke active Google admin sessions globally or outside allowedEmails, returning revoked session_ids. */
export async function revokeGoogleAdminSessions(
  db: D1Database,
  allowedEmails: string[] | null,
): Promise<string[]> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const cleanAllowed = Array.isArray(allowedEmails)
    ? Array.from(new Set(allowedEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)))
    : [];

  let selectSql = "SELECT session_id FROM admin_sessions WHERE auth_method = 'google' AND revoked_at IS NULL";
  let updateSql = "UPDATE admin_sessions SET revoked_at = ? WHERE auth_method = 'google' AND revoked_at IS NULL";
  const filterParams: unknown[] = [];

  if (cleanAllowed.length > 0) {
    const placeholders = cleanAllowed.map(() => '?').join(', ');
    const emailClause = ` AND (user_email IS NULL OR LOWER(user_email) NOT IN (${placeholders}))`;
    selectSql += emailClause;
    updateSql += emailClause;
    filterParams.push(...cleanAllowed);
  }

  const [selectRes, updateRes] = await db.batch([
    db.prepare(selectSql).bind(...filterParams),
    db.prepare(updateSql).bind(nowIso, ...filterParams),
  ]);
  if (Number(updateRes.meta.changes || 0) === 0) return [];
  return (selectRes.results as Array<{ session_id?: string }>)
    .map((r) => String(r.session_id || ''))
    .filter(Boolean);
}


export async function pruneExpiredAuthArtifacts(db: D1Database): Promise<void> {
  await ensureSchema(db);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nowSec = Math.floor(nowMs / 1000);
  const cutoff7dIso = new Date(nowMs - 7 * 24 * 3600 * 1000).toISOString();

  await db.batch([
    db.prepare('DELETE FROM mcp_oauth_codes WHERE expires_at < ?').bind(nowIso),
    db.prepare('DELETE FROM auth_rate_limits WHERE window_start < ?').bind(nowSec - LOGIN_WINDOW_SEC * 2),
    db
      .prepare(
        `DELETE FROM mcp_oauth_tokens
         WHERE (revoked_at IS NOT NULL AND revoked_at < ?)
            OR (expires_at < ? AND (refresh_expires_at IS NULL OR refresh_expires_at < ?))`,
      )
      .bind(cutoff7dIso, cutoff7dIso, cutoff7dIso),
    db
      .prepare(
        `DELETE FROM admin_sessions
         WHERE (revoked_at IS NOT NULL AND revoked_at < ?)
            OR expires_at < ?`,
      )
      .bind(cutoff7dIso, cutoff7dIso),
  ]);
}

export async function revokeAdminSessionBySessionId(db: D1Database, sessionId: string): Promise<boolean> {
  await ensureSchema(db);
  const cleanId = (sessionId || '').trim();
  if (!cleanId) return false;
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE session_id = ? AND revoked_at IS NULL')
    .bind(nowIso, cleanId)
    .run();
  return Number(res.meta.changes || 0) > 0;
}

export async function revokeOtherAdminSessions(
  db: D1Database,
  keepSessionId?: string | null,
  scopeUserId?: number | null,
): Promise<number> {
  await ensureSchema(db);
  const nowIso = new Date().toISOString();
  const keep = (keepSessionId || '').trim();
  const hasScope = typeof scopeUserId === 'number' && scopeUserId > 0;
  const res = hasScope
    ? keep
      ? await db
          .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND user_id = ? AND session_id != ?')
          .bind(nowIso, scopeUserId, keep)
          .run()
      : await db
          .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND user_id = ?')
          .bind(nowIso, scopeUserId)
          .run()
    : keep
      ? await db
          .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND session_id != ?')
          .bind(nowIso, keep)
          .run()
      : await db
          .prepare('UPDATE admin_sessions SET revoked_at = ? WHERE revoked_at IS NULL')
          .bind(nowIso)
          .run();
  return Number(res.meta.changes || 0);
}

