import { beforeEach, describe, expect, it } from 'vitest';
import { listAuditLogs, recordAuditLog } from '../src/worker/audit-log';
import { createManualTransaction, ensureSchema } from '../src/worker/db';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { createMemoryD1 } from './helpers/d1-sqlite';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  const m = raw.match(/pp_session=([^;]+)/);
  if (!m) throw new Error(`Missing pp_session cookie (status ${res.status})`);
  return `pp_session=${m[1]}`;
}

async function login(env: Env, password: string): Promise<string> {
  const res = await worker.fetch(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }),
    env,
  );
  expect(res.status).toBe(200);
  return extractCookie(res);
}

describe('P0 Governance — Audit Logs & Integrity', () => {
  let env: Env;
  let ownerCookie: string;

  beforeEach(async () => {
    env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'owner-p0-governance-2026!',
      SESSION_SECRET: 'p0-governance-session-secret-xyz',
    } as Env;
    await ensureSchema(env.DB);
    ownerCookie = await login(env, env.ADMIN_PASSWORD!);
  });

  it('writes and lists audit_logs entries safely without circular dependencies', async () => {
    await recordAuditLog({
      db: env.DB,
      actor: null,
      action: 'system.check',
      targetType: 'db',
      targetId: 'finmark',
      detail: { ok: true },
      ipAddress: '127.0.0.1',
    });

    const rows = await listAuditLogs(env.DB, { action: 'system.check' });
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_username).toBe('owner');
    expect(rows[0].target_type).toBe('db');
    expect(rows[0].target_id).toBe('finmark');
    expect(JSON.parse(rows[0].detail_json || '{}')).toEqual({ ok: true });
  });

  it('records audit log entries for internal transfer pairing and user password reset', async () => {
    const debit = await createManualTransaction(env.DB, {
      amount: 750_000,
      bank_code: 'VCB',
      transaction_type: 'debit',
      description: 'Internal out',
    });
    const credit = await createManualTransaction(env.DB, {
      amount: 750_000,
      bank_code: 'ACB',
      transaction_type: 'credit',
      description: 'Internal in',
    });

    const pairRes = await worker.fetch(
      new Request('http://localhost/api/transactions/mark-internal-transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ ids: [debit.id, credit.id] }),
      }),
      env,
    );
    expect(pairRes.status).toBe(200);

    const userRes = await worker.fetch(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          username: 'audit_staff',
          password: 'staff-password-123',
          role: 'staff',
        }),
      }),
      env,
    );
    expect(userRes.status).toBe(201);
    const createdUser = (await userRes.json()) as { data: { id: number } };

    const resetRes = await worker.fetch(
      new Request(`http://localhost/api/users/${createdUser.data.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ password: 'new-staff-password-456' }),
      }),
      env,
    );
    expect(resetRes.status).toBe(200);

    const logs = await listAuditLogs(env.DB, { limit: 20 });
    expect(logs.some((l) => l.action === 'transaction.internal_transfer_pair')).toBe(true);
    expect(logs.some((l) => l.action === 'user.reset_password' && l.target_id === String(createdUser.data.id))).toBe(true);
  });

  it('serves GET /api/audit-logs to owner and denies staff without settings.view', async () => {
    await recordAuditLog({
      db: env.DB,
      actor: null,
      action: 'system.check',
      targetType: 'db',
      targetId: 'finmark',
      detail: { source: 'test' },
      ipAddress: '127.0.0.1',
    });

    const ownerRes = await worker.fetch(
      new Request('http://localhost/api/audit-logs?limit=10', {
        method: 'GET',
        headers: { Cookie: ownerCookie },
      }),
      env,
    );
    expect(ownerRes.status).toBe(200);
    const ownerBody = (await ownerRes.json()) as { data: Array<{ action: string }> };
    expect(Array.isArray(ownerBody.data)).toBe(true);
    expect(ownerBody.data.some((row) => row.action === 'system.check')).toBe(true);

    // Create a staff user without settings.view
    const createRes = await worker.fetch(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          username: 'viewer_no_audit',
          password: 'staff-password-789',
          role: 'staff',
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);

    const staffLoginRes = await worker.fetch(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'viewer_no_audit', password: 'staff-password-789' }),
      }),
      env,
    );
    expect(staffLoginRes.status).toBe(200);
    const staffCookie = extractCookie(staffLoginRes);

    const staffRes = await worker.fetch(
      new Request('http://localhost/api/audit-logs?limit=10', {
        method: 'GET',
        headers: { Cookie: staffCookie },
      }),
      env,
    );
    expect(staffRes.status).toBe(403);
  });

  it('self-heals when audit_logs table is missing on an older database', async () => {
    await env.DB.prepare('DROP TABLE IF EXISTS audit_logs').run();

    // Read on missing table should auto-create and return empty array instead of throwing 500
    const empty = await listAuditLogs(env.DB, { limit: 10 });
    expect(empty).toEqual([]);

    // Drop again and verify write also self-heals
    await env.DB.prepare('DROP TABLE IF EXISTS audit_logs').run();
    await recordAuditLog({
      db: env.DB,
      actor: null,
      action: 'system.heal_test',
      targetType: 'db',
      targetId: 'prod',
      detail: { healed: true },
      ipAddress: '127.0.0.1',
    });

    const rows = await listAuditLogs(env.DB, { action: 'system.heal_test' });
    expect(rows).toHaveLength(1);
    expect(rows[0].target_id).toBe('prod');
  });
});
