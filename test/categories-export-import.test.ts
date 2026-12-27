import { beforeEach, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/worker/db';
import { BACKUP_TABLES_RESTORE_ORDER } from '../src/worker/db-maintenance';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { SQL_BACKUP_TABLES_ORDER } from '../src/shared/sql-backup';
import { createMemoryD1 } from './helpers/d1-sqlite';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  const m = raw.match(/pp_session=([^;]+)/);
  if (!m) throw new Error(`Missing pp_session cookie (status ${res.status})`);
  return `pp_session=${m[1]}`;
}

async function apiReq<T>(env: Env, cookie: string, path: string, init?: RequestInit): Promise<{ status: number; body: T; text: string; headers: Headers }> {
  const res = await worker.fetch(
    new Request(`http://localhost${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        ...(init?.headers || {}),
      },
    }),
    env,
  );
  const text = await res.text();
  let body = null as T;
  try {
    body = JSON.parse(text) as T;
  } catch {
    // non-json response (CSV)
  }
  return { status: res.status, body, text, headers: res.headers };
}

describe('Categories Export/Import & Backup Sync', () => {
  let env: Env;
  let cookie: string;

  beforeEach(async () => {
    env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'owner-cat-test-2026!',
      SESSION_SECRET: 'cat-test-session-secret',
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

  it('keeps categories, rules, and budgets registered in SQL and JSON backup table orders', () => {
    for (const tbl of ['categories', 'category_rules', 'category_budgets'] as const) {
      expect(SQL_BACKUP_TABLES_ORDER).toContain(tbl);
      expect(BACKUP_TABLES_RESTORE_ORDER).toContain(tbl);
    }
  });

  it('exports JSON & CSV and round-trips import in replace and merge modes', async () => {
    // Seed defaults and add a rule + total/category budget
    const seedRes = await apiReq<{ ok: boolean; data: Array<{ id: number; name: string; parent_id: number | null }> }>(
      env,
      cookie,
      '/api/categories/seed',
      { method: 'POST' },
    );
    expect(seedRes.status).toBe(200);
    const foodCat = seedRes.body.data.find((c) => c.name === 'Ăn uống')!;
    expect(foodCat).toBeTruthy();

    await apiReq(env, cookie, '/api/category-rules', {
      method: 'POST',
      body: JSON.stringify({ category_id: foodCat.id, keyword: 'grab food', direction: 'debit', match_mode: 'priority', priority: 5 }),
    });
    await apiReq(env, cookie, '/api/category-budgets', {
      method: 'POST',
      body: JSON.stringify({ month_key: '2026-12', category_id: null, amount: 20_000_000 }),
    });
    await apiReq(env, cookie, '/api/category-budgets', {
      method: 'POST',
      body: JSON.stringify({ month_key: '2026-12', category_id: foodCat.id, amount: 4_000_000 }),
    });

    // Export JSON
    const jsonExp = await apiReq<{ schema: string; categories: unknown[]; rules: unknown[]; budgets: unknown[] }>(
      env,
      cookie,
      '/api/categories/export?format=json',
    );
    expect(jsonExp.status).toBe(200);
    expect(jsonExp.body.schema).toBe('finmark-categories-v1');
    expect(jsonExp.body.categories.length).toBeGreaterThan(5);
    expect(jsonExp.body.rules.length).toBe(1);
    expect(jsonExp.body.budgets.length).toBe(2);

    // Export CSV
    const csvExp = await apiReq(env, cookie, '/api/categories/export?format=csv');
    expect(csvExp.status).toBe(200);
    expect(csvExp.headers.get('content-type')).toContain('text/csv');
    expect(csvExp.text).toContain('parent_name,name,direction,icon,color,sort_order,is_hidden');
    expect(csvExp.text).toContain('Ăn uống');

    // Import JSON with replace mode
    const repRes = await apiReq<{
      ok: boolean;
      data: { categories_created: number; rules_created: number; budgets_upserted: number };
    }>(env, cookie, '/api/categories/import', {
      method: 'POST',
      body: JSON.stringify({ format: 'json', content: jsonExp.text, mode: 'replace' }),
    });
    expect(repRes.status).toBe(200);
    expect(repRes.body.data.categories_created).toBe(jsonExp.body.categories.length);
    expect(repRes.body.data.rules_created).toBe(1);
    expect(repRes.body.data.budgets_upserted).toBe(2);

    // Import same JSON again in merge mode -> 0 new categories, 0 new rules
    const mergeRes = await apiReq<{
      ok: boolean;
      data: { categories_created: number; rules_created: number; rules_skipped: number };
    }>(env, cookie, '/api/categories/import', {
      method: 'POST',
      body: JSON.stringify({ format: 'json', content: jsonExp.text, mode: 'merge' }),
    });
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.data.categories_created).toBe(0);
    expect(mergeRes.body.data.rules_created).toBe(0);
    expect(mergeRes.body.data.rules_skipped).toBe(1);

    // Import CSV adding a new child under a brand-new parent
    const customCsv = [
      'parent_name,name,direction,icon,color,sort_order,is_hidden',
      'Thú cưng,Thức ăn chó mèo,debit,heart,#ec4899,1,0',
    ].join('\n');
    const csvImp = await apiReq<{
      ok: boolean;
      data: { categories_created: number };
      categories: Array<{ name: string }>;
    }>(env, cookie, '/api/categories/import', {
      method: 'POST',
      body: JSON.stringify({ format: 'csv', content: customCsv, mode: 'merge' }),
    });
    expect(csvImp.status).toBe(200);
    expect(csvImp.body.data.categories_created).toBe(2); // auto-created parent + child
    expect(csvImp.body.categories.some((c) => c.name === 'Thú cưng')).toBe(true);
    expect(csvImp.body.categories.some((c) => c.name === 'Thức ăn chó mèo')).toBe(true);
  });
});
