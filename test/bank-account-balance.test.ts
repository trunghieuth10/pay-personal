import { beforeEach, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/worker/db';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { createMemoryD1 } from './helpers/d1-sqlite';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  const m = raw.match(/pp_session=([^;]+)/);
  if (!m) throw new Error(`Missing pp_session cookie (status ${res.status})`);
  return `pp_session=${m[1]}`;
}

describe('Bank account initial & latest balance adjustment', () => {
  let env: Env;
  let cookie: string;

  beforeEach(async () => {
    env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'owner-balance-test-2026!',
      SESSION_SECRET: 'balance-test-session-secret',
    } as Env;
    await ensureSchema(env.DB);
    const loginRes = await worker.fetch(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      }),
      env,
    );
    expect(loginRes.status).toBe(200);
    cookie = extractCookie(loginRes);
  });

  it('sets initial_balance on creation and updates latest_balance via hidden reconciliation tx', async () => {
    const createRes = await worker.fetch(
      new Request('http://localhost/api/bank-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          bank_code: 'VIKKI',
          bank_name: 'Vikki',
          account_number: '880043888',
          account_holder: 'LE THI HUYEN TRANG',
          default_prefix: 'SAU',
          initial_balance: 5_000_000,
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { data: Array<{ id: number; account_number: string }> };
    const acc = created.data.find((a) => a.account_number === '880043888')!;
    expect(acc).toBeTruthy();

    let snap = await env.DB.prepare(
      'SELECT latest_balance FROM account_balance_snapshots WHERE bank_code = ? AND account_number = ?',
    )
      .bind('VIKKI', '880043888')
      .first<{ latest_balance: number }>();
    expect(snap?.latest_balance).toBe(5_000_000);

    // Adjust down to 3,200,000
    const updRes = await worker.fetch(
      new Request(`http://localhost/api/bank-accounts/${acc.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ latest_balance: 3_200_000 }),
      }),
      env,
    );
    expect(updRes.status).toBe(200);
    snap = await env.DB.prepare(
      'SELECT latest_balance FROM account_balance_snapshots WHERE bank_code = ? AND account_number = ?',
    )
      .bind('VIKKI', '880043888')
      .first<{ latest_balance: number }>();
    expect(snap?.latest_balance).toBe(3_200_000);

    // Reconciliation entries must be excluded from reports
    const txs = await env.DB.prepare(
      'SELECT amount, transaction_type, exclude_from_report, balance_after FROM transactions WHERE bank_code = ? ORDER BY id ASC',
    )
      .bind('VIKKI')
      .all<{ amount: number; transaction_type: string; exclude_from_report: number; balance_after: number }>();
    expect(txs.results).toHaveLength(2);
    expect(txs.results[0]).toMatchObject({ amount: 5_000_000, transaction_type: 'credit', exclude_from_report: 1, balance_after: 5_000_000 });
    expect(txs.results[1]).toMatchObject({ amount: 1_800_000, transaction_type: 'debit', exclude_from_report: 1, balance_after: 3_200_000 });

    // Adjust to 0 cleanly
    const zeroRes = await worker.fetch(
      new Request(`http://localhost/api/bank-accounts/${acc.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ latest_balance: 0 }),
      }),
      env,
    );
    expect(zeroRes.status).toBe(200);
    snap = await env.DB.prepare(
      'SELECT latest_balance FROM account_balance_snapshots WHERE bank_code = ? AND account_number = ?',
    )
      .bind('VIKKI', '880043888')
      .first<{ latest_balance: number }>();
    expect(snap?.latest_balance).toBe(0);
  });
});
