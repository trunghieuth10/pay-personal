import type { AuthUserProfile } from '../shared/rbac';

export interface AuditLogRecord {
  id: number;
  actor_user_id: number | null;
  actor_username: string;
  action: string;
  target_type: string;
  target_id: string | null;
  detail_json: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface RecordAuditLogInput {
  db: D1Database;
  actor: AuthUserProfile | null;
  action: string;
  targetType?: string;
  targetId?: string | number | null;
  detail?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

export const AUDIT_LOGS_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    actor_username TEXT NOT NULL DEFAULT 'owner',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT,
    detail_json TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id, id DESC)`,
];

function serializeSafeDetail(detail: Record<string, unknown> | null | undefined): string | null {
  if (!detail) return null;
  try {
    const raw = JSON.stringify(detail);
    return raw.length > 4000 ? raw.slice(0, 4000) : raw;
  } catch {
    return null;
  }
}

/**
 * Append-only audit trail writer. Zero circular dependency on db.ts.
 * Intentionally swallows write errors so audit logging never aborts a financial mutation.
 */
export async function recordAuditLog(input: RecordAuditLogInput): Promise<void> {
  try {
    const actorUserId = input.actor?.id != null && input.actor.id > 0 ? input.actor.id : null;
    const actorUsername = input.actor?.username || (input.actor?.is_owner === false ? 'unknown' : 'owner');
    const targetId =
      input.targetId === null || input.targetId === undefined ? null : String(input.targetId).slice(0, 128);
    const runInsert = () =>
      input.db
        .prepare(
          `INSERT INTO audit_logs (
            actor_user_id, actor_username, action, target_type, target_id, detail_json, ip_address, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          actorUserId,
          actorUsername.slice(0, 80),
          input.action.slice(0, 80),
          (input.targetType || '').slice(0, 64),
          targetId,
          serializeSafeDetail(input.detail),
          input.ipAddress ? input.ipAddress.slice(0, 64) : null,
          new Date().toISOString(),
        )
        .run();
    try {
      await runInsert();
    } catch (innerErr) {
      const msg = innerErr instanceof Error ? innerErr.message : String(innerErr);
      if (/no such table:\s*audit_logs/i.test(msg)) {
        await ensureAuditLogsSchema(input.db);
        await runInsert();
      } else {
        throw innerErr;
      }
    }
  } catch (err) {
    console.warn('[audit-log] Failed to record audit entry:', err instanceof Error ? err.message : String(err));
  }
}

export async function ensureAuditLogsSchema(db: D1Database): Promise<void> {
  await db.batch(AUDIT_LOGS_SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
}

export async function listAuditLogs(
  db: D1Database,
  options: { limit?: number; action?: string } = {},
): Promise<AuditLogRecord[]> {
  const limit = Math.min(200, Math.max(1, Math.trunc(options.limit || 50)));
  const action = (options.action || '').trim();
  const query = () =>
    action
      ? db
          .prepare('SELECT * FROM audit_logs WHERE action = ? ORDER BY id DESC LIMIT ?')
          .bind(action, limit)
      : db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').bind(limit);

  let results: Record<string, unknown>[] | undefined;
  try {
    ({ results } = await query().all<Record<string, unknown>>());
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/no such table:\s*audit_logs/i.test(msg)) {
      await ensureAuditLogsSchema(db);
      ({ results } = await query().all<Record<string, unknown>>());
    } else {
      throw err;
    }
  }

  return (results || []).map((r) => ({
    id: Number(r.id),
    actor_user_id: r.actor_user_id == null ? null : Number(r.actor_user_id),
    actor_username: String(r.actor_username || 'owner'),
    action: String(r.action || ''),
    target_type: String(r.target_type || ''),
    target_id: r.target_id == null ? null : String(r.target_id),
    detail_json: r.detail_json == null ? null : String(r.detail_json),
    ip_address: r.ip_address == null ? null : String(r.ip_address),
    created_at: String(r.created_at || ''),
  }));
}
