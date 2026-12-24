import { ensureSchema, invalidateSettingsCache } from './db';

export interface MfaStoredConfig {
  enabled: boolean;
  secret: string;
  recoveryHashes: string[];
}

function parseHashArray(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function getMfaConfig(db: D1Database): Promise<MfaStoredConfig> {
  await ensureSchema(db);
  const rows = await db
    .prepare("SELECT key, value FROM settings WHERE key IN ('mfa_totp_enabled', 'mfa_totp_secret', 'mfa_recovery_hashes')")
    .all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const r of rows.results || []) {
    map.set(r.key, r.value);
  }
  const secret = (map.get('mfa_totp_secret') ?? '').trim();
  const enabled = map.get('mfa_totp_enabled') === 'true' && Boolean(secret);
  const recoveryHashes = parseHashArray(map.get('mfa_recovery_hashes'));
  return { enabled, secret, recoveryHashes };
}

export async function saveMfaConfig(
  db: D1Database,
  params: { secret: string; recoveryHashes: string[] },
): Promise<void> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind('mfa_totp_enabled', 'true', now),
    db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind('mfa_totp_secret', params.secret, now),
    db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind('mfa_recovery_hashes', JSON.stringify(params.recoveryHashes), now),
  ]);
  invalidateSettingsCache(db);
}

export async function updateMfaRecoveryHashes(db: D1Database, recoveryHashes: string[]): Promise<void> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  await db
    .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind('mfa_recovery_hashes', JSON.stringify(recoveryHashes), now)
    .run();
  invalidateSettingsCache(db);
}

export async function consumeMfaRecoveryCodeAtomic(
  db: D1Database,
  matchedHash: string,
  remainingHashes: string[],
): Promise<boolean> {
  await ensureSchema(db);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tenYearsMs = 10 * 365 * 24 * 3600_000;
  const [guardRes] = await db.batch([
    db
      .prepare(
        `INSERT INTO passkey_challenges (challenge, origin, purpose, session_id, expires_at)
         VALUES (?, 'mfa', 'mfa_recovery', '', ?)
         ON CONFLICT(challenge) DO NOTHING`,
      )
      .bind(`mfa_rec:${matchedHash}`, nowMs + tenYearsMs),
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         SELECT 'mfa_recovery_hashes', ?, ? WHERE changes() > 0
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .bind(JSON.stringify(remainingHashes), nowIso),
  ]);
  const consumed = Number(guardRes.meta.changes || 0) === 1;
  if (consumed) {
    invalidateSettingsCache(db);
  }
  return consumed;
}

export async function disableMfaConfig(db: D1Database): Promise<void> {
  await ensureSchema(db);
  await db
    .prepare("DELETE FROM settings WHERE key IN ('mfa_totp_enabled', 'mfa_totp_secret', 'mfa_recovery_hashes')")
    .run();
  invalidateSettingsCache(db);
}
