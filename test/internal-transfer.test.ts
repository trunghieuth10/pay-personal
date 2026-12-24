import { beforeEach, describe, expect, it } from 'vitest';
import { createManualTransaction, getTransactionDetail } from '../src/worker/db';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { createMemoryD1 } from './helpers/d1-sqlite';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  const m = raw.match(/pp_session=([^;]+)/);
  if (!m) throw new Error(`Missing pp_session cookie (status ${res.status})`);
  return `pp_session=${m[1]}`;
}

async function login(env: Env, password: string, username?: string): Promise<string> {
  const res = await worker.fetch(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(username ? { username, password } : { password }),
    }),
    env,
  );
  expect(res.status).toBe(200);
  return extractCookie(res);
}

describe('Internal Transfer Pairing & Candidates API', () => {
  let env: Env;
  let ownerCookie: string;

  beforeEach(async () => {
    env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'owner-internal-transfer-2026!',
      SESSION_SECRET: 'internal-transfer-session-secret',
    } as Env;
    ownerCookie = await login(env, env.ADMIN_PASSWORD!);
  });

  it('finds opposite-direction candidate within 24h and pairs both in 1 click', async () => {
    const outTx = await createManualTransaction(env.DB, {
      amount: 1_500_000,
      bank_code: 'VCB',
      bank_name: 'Vietcombank',
      account_number: '0011223344',
      transaction_type: 'debit',
      transaction_date: '2026-12-24T10:00:00+07:00',
      description: 'CK sang ACB cua minh',
    });

    const inTx = await createManualTransaction(env.DB, {
      amount: 1_500_000,
      bank_code: 'ACB',
      bank_name: 'ACB',
      account_number: '99887766',
      transaction_type: 'credit',
      transaction_date: '2026-12-24T10:04:00+07:00',
      description: 'Nhan tien tu VCB',
    });

    // Unrelated same-direction tx should NOT appear as candidate
    await createManualTransaction(env.DB, {
      amount: 1_500_000,
      bank_code: 'MB',
      bank_name: 'MBBank',
      transaction_type: 'debit',
      transaction_date: '2026-12-24T10:05:00+07:00',
      description: 'Chi cung chieu',
    });

    const candRes = await worker.fetch(
      new Request(`http://localhost/api/transactions/${outTx.id}/internal-transfer-candidates`, {
        headers: { Cookie: ownerCookie },
      }),
      env,
    );
    expect(candRes.status).toBe(200);
    const candBody = (await candRes.json()) as { ok: boolean; data: Array<{ id: number; diff_minutes: number }> };
    expect(candBody.data).toHaveLength(1);
    expect(candBody.data[0].id).toBe(inTx.id);
    expect(candBody.data[0].diff_minutes).toBe(4);

    const pairRes = await worker.fetch(
      new Request('http://localhost/api/transactions/mark-internal-transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ ids: [outTx.id, inTx.id] }),
      }),
      env,
    );
    expect(pairRes.status).toBe(200);
    const pairBody = (await pairRes.json()) as {
      ok: boolean;
      updated: number;
      paired: boolean;
      amount_match: boolean;
      tag: { name: string };
    };
    expect(pairBody.ok).toBe(true);
    expect(pairBody.updated).toBe(2);
    expect(pairBody.paired).toBe(true);
    expect(pairBody.amount_match).toBe(true);
    expect(pairBody.tag.name).toBe('Chuyển nội bộ');

    const dOut = await getTransactionDetail(env.DB, outTx.id);
    const dIn = await getTransactionDetail(env.DB, inTx.id);
    expect(dOut?.exclude_from_report).toBe(true);
    expect(dIn?.exclude_from_report).toBe(true);
    expect(dOut?.note).toContain(`#${inTx.id}`);
    expect(dIn?.note).toContain(`#${outTx.id}`);
    expect(dOut?.tags?.some((t) => t.name === 'Chuyển nội bộ')).toBe(true);
    expect(dIn?.tags?.some((t) => t.name === 'Chuyển nội bộ')).toBe(true);
  });

  it('blocks bank-scoped user from pairing transactions outside allowed_banks', async () => {
    const vcbTx = await createManualTransaction(env.DB, {
      amount: 500_000,
      bank_code: 'VCB',
      transaction_type: 'debit',
      description: 'VCB out',
    });
    const acbTx = await createManualTransaction(env.DB, {
      amount: 500_000,
      bank_code: 'ACB',
      transaction_type: 'credit',
      description: 'ACB in',
    });

    await worker.fetch(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          username: 'vcb_only',
          password: 'vcb-password-123',
          role: 'staff',
          permissions: ['transactions.view', 'transactions.edit'],
          allowed_modules: ['transactions'],
          allowed_banks: ['VCB'],
        }),
      }),
      env,
    );
    const staffCookie = await login(env, 'vcb-password-123', 'vcb_only');

    const res = await worker.fetch(
      new Request('http://localhost/api/transactions/mark-internal-transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
        body: JSON.stringify({ ids: [vcbTx.id, acbTx.id] }),
      }),
      env,
    );
    expect(res.status).toBe(403);
  });

  it('rejects pairing 2 same-direction transactions or mismatched amounts with 400', async () => {
    const debit1 = await createManualTransaction(env.DB, {
      amount: 300_000,
      bank_code: 'VCB',
      transaction_type: 'debit',
      description: 'Debit 1',
    });
    const debit2 = await createManualTransaction(env.DB, {
      amount: 300_000,
      bank_code: 'ACB',
      transaction_type: 'debit',
      description: 'Debit 2',
    });
    const creditDiffAmt = await createManualTransaction(env.DB, {
      amount: 350_000,
      bank_code: 'ACB',
      transaction_type: 'credit',
      description: 'Credit diff amt',
    });

    const sameDirRes = await worker.fetch(
      new Request('http://localhost/api/transactions/mark-internal-transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ ids: [debit1.id, debit2.id] }),
      }),
      env,
    );
    expect(sameDirRes.status).toBe(400);

    const diffAmtRes = await worker.fetch(
      new Request('http://localhost/api/transactions/mark-internal-transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ ids: [debit1.id, creditDiffAmt.id] }),
      }),
      env,
    );
    expect(diffAmtRes.status).toBe(400);

    // Ensure neither rejected call accidentally hid or tagged debit1
    const stillVisible = await getTransactionDetail(env.DB, debit1.id);
    expect(stillVisible?.exclude_from_report).toBe(false);
  });
});
