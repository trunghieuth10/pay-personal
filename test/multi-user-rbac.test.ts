import { beforeEach, describe, expect, it } from 'vitest';
import {
  canAccessModule,
  canViewBankAccount,
  hasPermission,
  resolveRoutePermission,
  ROLE_PRESETS,
} from '../src/shared/rbac';
import { convertPreciousUnitPrice } from '../src/shared/precious-assets';
import { formatCreditCardReminderMessage } from '../src/shared/credit-cards';
import { SQL_BACKUP_TABLES_ORDER } from '../src/shared/sql-backup';
import { BACKUP_TABLES_RESTORE_ORDER, exportFullBackup, restoreFullBackup } from '../src/worker/db-maintenance';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { createMemoryD1 } from './helpers/d1-sqlite';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/pp_session=([^;]+)/);
  if (!match) throw new Error(`Missing pp_session cookie (status ${res.status})`);
  return `pp_session=${match[1]}`;
}

async function loginAs(env: Env, password: string, username?: string): Promise<{ res: Response; cookie: string }> {
  const res = await worker.fetch(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(username ? { username, password } : { password }),
    }),
    env,
  );
  return {
    res,
    cookie: res.ok ? extractSessionCookie(res) : '',
  };
}

describe('Multi-user Login & RBAC', () => {
  let env: Env;
  let ownerCookie: string;

  beforeEach(async () => {
    env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'owner-secret-password-2026',
      SESSION_SECRET: 'test-rbac-session-secret-2026',
      INGEST_SECRET: 'pp_live_test_ingest_key',
    } as Env;

    const ownerLogin = await loginAs(env, env.ADMIN_PASSWORD!);
    expect(ownerLogin.res.status).toBe(200);
    ownerCookie = ownerLogin.cookie;
  });

  it('keeps legacy password-only owner login intact and returns owner profile', async () => {
    const meRes = await worker.fetch(
      new Request('http://localhost/api/auth/me', {
        headers: { Cookie: ownerCookie },
      }),
      env,
    );
    expect(meRes.status).toBe(200);
    const body = (await meRes.json()) as {
      authenticated: boolean;
      user: { id: number | null; role: string; is_owner: boolean; permissions: string[] };
    };
    expect(body.authenticated).toBe(true);
    expect(body.user.id).toBeNull();
    expect(body.user.role).toBe('owner');
    expect(body.user.is_owner).toBe(true);
    expect(body.user.permissions).toContain('users.manage');
  });

  it('allows owner to create a scoped cashier user, enforces route permissions, allowed_banks, and hides balance_after', async () => {
    // Seed 2 transactions on different banks via owner API
    const createTx = async (payload: Record<string, unknown>) => {
      const r = await worker.fetch(
        new Request('http://localhost/api/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
          body: JSON.stringify(payload),
        }),
        env,
      );
      expect(r.status).toBe(201);
      const body = (await r.json()) as { ok: boolean; data: { id: number } };
      return { transaction: body.data };
    };
    const vcbTx = await createTx({
      bank_code: 'VCB',
      bank_name: 'Vietcombank',
      account_number: '123456789',
      type: 'credit',
      amount: 250000,
      balance_after: 9999000,
      description: 'DH1001 thanh toan VCB',
      transaction_date: '2026-12-23T08:00:00Z',
    });
    const acbTx = await createTx({
      bank_code: 'ACB',
      bank_name: 'ACB',
      account_number: '987654321',
      type: 'credit',
      amount: 500000,
      balance_after: 5000000,
      description: 'DH1002 thanh toan ACB',
      transaction_date: '2026-12-23T08:05:00Z',
    });

    // Owner creates cashier user restricted to VCB and without balance.view
    const createRes = await worker.fetch(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: ownerCookie,
        },
        body: JSON.stringify({
          username: 'thungan01',
          display_name: 'Thu Ngân Ca Sáng',
          password: 'cashier-password-123',
          role: 'cashier',
          permissions: ROLE_PRESETS.cashier.permissions,
          allowed_modules: ['dashboard', 'transactions', 'orders'],
          allowed_banks: ['VCB'],
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      ok: boolean;
      data: { id: number; username: string; role: string; allowed_banks: string[] };
    };
    expect(createdBody.ok).toBe(true);
    expect(createdBody.data.username).toBe('thungan01');
    expect(createdBody.data.allowed_banks).toEqual(['VCB']);
    const cashierId = createdBody.data.id;

    // Cashier logs in with username + password
    const cashierLogin = await loginAs(env, 'cashier-password-123', 'thungan01');
    expect(cashierLogin.res.status).toBe(200);
    const cashierCookie = cashierLogin.cookie;

    // /api/auth/me returns cashier RBAC profile
    const meRes = await worker.fetch(
      new Request('http://localhost/api/auth/me', {
        headers: { Cookie: cashierCookie },
      }),
      env,
    );
    const meBody = (await meRes.json()) as {
      authenticated: boolean;
      user: { id: number; username: string; role: string; is_owner: boolean; allowed_banks: string[] };
    };
    expect(meBody.authenticated).toBe(true);
    expect(meBody.user.id).toBe(cashierId);
    expect(meBody.user.username).toBe('thungan01');
    expect(meBody.user.role).toBe('cashier');
    expect(meBody.user.is_owner).toBe(false);
    expect(meBody.user.allowed_banks).toEqual(['VCB']);

    // Transactions list is scoped to VCB and masks balance_after
    const txRes = await worker.fetch(
      new Request('http://localhost/api/transactions?page=1&limit=20', {
        headers: { Cookie: cashierCookie },
      }),
      env,
    );
    expect(txRes.status).toBe(200);
    const txBody = (await txRes.json()) as {
      data: Array<{ id: number; bank_code: string; balance_after: number | null }>;
      total: number;
    };
    expect(txBody.total).toBe(1);
    expect(txBody.data[0].id).toBe(vcbTx.transaction.id);
    expect(txBody.data[0].bank_code).toBe('VCB');
    expect(txBody.data[0].balance_after).toBeNull();

    // Detail on allowed bank works (still masks balance_after)
    const vcbDetail = await worker.fetch(
      new Request(`http://localhost/api/transactions/${vcbTx.transaction.id}`, {
        headers: { Cookie: cashierCookie },
      }),
      env,
    );
    expect(vcbDetail.status).toBe(200);
    const vcbDetailBody = (await vcbDetail.json()) as { data: { balance_after: number | null } };
    expect(vcbDetailBody.data.balance_after).toBeNull();

    // Detail on disallowed bank returns 403
    const acbDetail = await worker.fetch(
      new Request(`http://localhost/api/transactions/${acbTx.transaction.id}`, {
        headers: { Cookie: cashierCookie },
      }),
      env,
    );
    expect(acbDetail.status).toBe(403);

    // Forbidden routes return 403
    const deleteTxRes = await worker.fetch(
      new Request(`http://localhost/api/transactions/${vcbTx.transaction.id}`, {
        method: 'DELETE',
        headers: { Cookie: cashierCookie },
      }),
      env,
    );
    expect(deleteTxRes.status).toBe(403);

    const settingsRes = await worker.fetch(
      new Request('http://localhost/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cashierCookie },
        body: JSON.stringify({ app_title: 'Hacked' }),
      }),
      env,
    );
    expect(settingsRes.status).toBe(403);

    const usersListRes = await worker.fetch(
      new Request('http://localhost/api/users', {
        headers: { Cookie: cashierCookie },
      }),
      env,
    );
    expect(usersListRes.status).toBe(403);

    // Dashboard is scoped to VCB and masks balances
    const dashRes = await worker.fetch(
      new Request('http://localhost/api/dashboard', {
        headers: { Cookie: cashierCookie },
      }),
      env,
    );
    expect(dashRes.status).toBe(200);
    const dashBody = (await dashRes.json()) as {
      data: {
        recent_transactions: Array<{ bank_code: string; balance_after: number | null }>;
        account_summaries: Array<{ bank_code: string; latest_balance: number | null }>;
      };
    };
    expect(dashBody.data.recent_transactions.every((t) => t.bank_code === 'VCB')).toBe(true);
    expect(dashBody.data.recent_transactions.every((t) => t.balance_after === null)).toBe(true);
    expect(dashBody.data.account_summaries.every((a) => a.bank_code === 'VCB')).toBe(true);
    expect(dashBody.data.account_summaries.every((a) => a.latest_balance === null)).toBe(true);

    // Resetting password invalidates existing session
    const resetRes = await worker.fetch(
      new Request(`http://localhost/api/users/${cashierId}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ password: 'new-cashier-password-456' }),
      }),
      env,
    );
    expect(resetRes.status).toBe(200);

    const staleMeRes = await worker.fetch(
      new Request('http://localhost/api/auth/me', {
        headers: { Cookie: cashierCookie },
      }),
      env,
    );
    const staleMeBody = (await staleMeRes.json()) as { authenticated: boolean };
    expect(staleMeBody.authenticated).toBe(false);

    // Login with new password succeeds
    const reLogin = await loginAs(env, 'new-cashier-password-456', 'thungan01');
    expect(reLogin.res.status).toBe(200);

    // Disabling user immediately invalidates session
    const disableRes = await worker.fetch(
      new Request(`http://localhost/api/users/${cashierId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ is_active: false }),
      }),
      env,
    );
    expect(disableRes.status).toBe(200);

    const disabledMeRes = await worker.fetch(
      new Request('http://localhost/api/auth/me', {
        headers: { Cookie: reLogin.cookie },
      }),
      env,
    );
    const disabledMeBody = (await disabledMeRes.json()) as { authenticated: boolean };
    expect(disabledMeBody.authenticated).toBe(false);
  });

  it('evaluates RBAC helper predicates accurately', () => {
    const viewer = {
      id: 7,
      username: 'ketoan',
      email: null,
      display_name: 'Kế toán',
      role: 'viewer' as const,
      is_owner: false,
      permissions: ['dashboard.view', 'transactions.view'] as const,
      allowed_modules: ['dashboard', 'transactions'] as const,
      allowed_banks: ['MB', '112233'],
    };
    const profile = {
      ...viewer,
      permissions: [...viewer.permissions],
      allowed_modules: [...viewer.allowed_modules],
    };

    expect(hasPermission(profile, 'transactions.view')).toBe(true);
    expect(hasPermission(profile, 'transactions.delete')).toBe(false);
    expect(canAccessModule(profile, ['dashboard', 'transactions', 'orders'], 'transactions')).toBe(true);
    expect(canAccessModule(profile, ['dashboard', 'transactions', 'orders'], 'orders')).toBe(false);
    expect(canViewBankAccount(profile, 'mb', null)).toBe(true);
    expect(canViewBankAccount(profile, 'VCB', '112233')).toBe(true);
    expect(canViewBankAccount(profile, 'VCB', '999999')).toBe(false);

    expect(resolveRoutePermission('GET', '/api/users')).toBe('users.manage');
    expect(resolveRoutePermission('POST', '/api/auth/password')).toBeNull();
    expect(resolveRoutePermission('DELETE', '/api/transactions/12')).toBe('transactions.delete');
  });

  it('includes users table in SQL and JSON backup/restore table orders', () => {
    expect(SQL_BACKUP_TABLES_ORDER).toContain('users');
    expect(BACKUP_TABLES_RESTORE_ORDER).toContain('users');
  });

  it('rate-limits repeated failed logins for unknown users and wrong passwords', async () => {
    // Unknown username attempts should accumulate failures in auth_rate_limits
    let saw429 = false;
    for (let i = 0; i < 12; i++) {
      const res = await worker.fetch(
        new Request('http://localhost/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.55',
          },
          body: JSON.stringify({ username: 'khongtontai', password: 'wrong-password' }),
        }),
        env,
      );
      if (res.status === 429) {
        saw429 = true;
        break;
      }
      expect(res.status).toBe(401);
    }
    expect(saw429).toBe(true);
  });

  it('omits users from non-secret backups and skips inserting crafted users on non-secret restore', async () => {
    const createRes = await worker.fetch(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          username: 'nhanvienbackup',
          display_name: 'NV Backup',
          password: 'backup-password-123',
          role: 'viewer',
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);

    const safeBackup = await exportFullBackup(env.DB, { includeSecrets: false });
    expect(safeBackup.tables.users).toEqual([]);
    expect(safeBackup.counts.users).toBe(0);

    const fullBackup = await exportFullBackup(env.DB, { includeSecrets: true });
    expect(fullBackup.tables.users.length).toBe(1);

    // Crafted non-secret backup with injected user must NOT insert or wipe existing users
    const crafted = {
      ...safeBackup,
      include_secrets: false,
      checksum: undefined,
      tables: {
        ...safeBackup.tables,
        users: [
          {
            id: 999,
            username: 'attacker',
            display_name: 'Attacker',
            password_hash: 'fake',
            role: 'admin',
            permissions_json: '[]',
            allowed_banks_json: '[]',
            is_active: 1,
            token_version: 1,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ],
      },
    };
    const res = await restoreFullBackup(env.DB, crafted);
    expect(res.counts.users).toBe(0);

    const usersRes = await worker.fetch(
      new Request('http://localhost/api/users', { headers: { Cookie: ownerCookie } }),
      env,
    );
    const usersBody = (await usersRes.json()) as { data: Array<{ username: string }> };
    expect(usersBody.data.map((u) => u.username)).toEqual(['nhanvienbackup']);
  });

  it('converts kg/chi/gram precious prices accurately and escapes HTML in CC reminders', () => {
    expect(convertPreciousUnitPrice(1000, 'kg', 'gram')).toBeCloseTo(1, 6);
    expect(convertPreciousUnitPrice(37_500_000, 'luong', 'chi')).toBeCloseTo(3_750_000, 2);
    expect(convertPreciousUnitPrice(1_000_000_000, 'kg', 'chi')).toBeCloseTo(3_750_000, 2);

    const msg = formatCreditCardReminderMessage([
      {
        card: {
          id: 1,
          bank_code: 'VCB',
          bank_bin: '970436',
          bank_name: '<script>VCB</script>',
          account_number: '1234567890',
          account_holder: 'Test',
          default_prefix: 'DH',
          is_default: false,
          created_at: '2026-01-01T00:00:00Z',
        },
        credit_limit: 50_000_000,
        statement_day: 25,
        payment_due_day: 10,
        cashback_rate_pct: 0,
        cashback_cap_monthly: 0,
        due_reminder_enabled: true,
        due_reminder_days_before: 3,
        cycle_start: '2026-11-26',
        cycle_end: '2026-12-25',
        prev_statement_date: '2026-11-25',
        due_date: '2026-12-26',
        days_until_due: 3,
        billed_amount: 1_000_000,
        unbilled_amount: 0,
        total_debt: 1_000_000,
        available_credit: 49_000_000,
        post_statement_credits: 0,
        estimated_cashback: 0,
        statement_tx_count: 1,
        unbilled_tx_count: 0,
        installment_remaining_total: 0,
        installment_plans: [],
        tx_count: 1,
      },
    ]);
    expect(msg).not.toContain('<script>');
    expect(msg).toContain('&lt;script&gt;VCB&lt;/script&gt;');
  });
});
