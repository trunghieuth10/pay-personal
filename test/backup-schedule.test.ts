import { describe, expect, it, vi } from 'vitest';
import { autoSetupCloudflareR2 } from '../src/worker/r2-auto';
import {
  describeBackupSchedule,
  matchesCronExpression,
  selectBackupsToPrune,
  shouldRunAutoBackup,
  validateCronExpression,
} from '../src/shared/backup-schedule';

describe('Auto-backup schedule & cron evaluator (UTC+7 VN time)', () => {
  it('validates 5-field cron expressions and rejects malformed ones', () => {
    expect(validateCronExpression('0 2 * * *').valid).toBe(true);
    expect(validateCronExpression('*/5 * * * *').valid).toBe(true);
    expect(validateCronExpression('30 23 * * 0,7').valid).toBe(true);
    expect(validateCronExpression('0 9-18/3 1-15 * 1-5').valid).toBe(true);

    expect(validateCronExpression('* * *').valid).toBe(false);
    expect(validateCronExpression('65 2 * * *').valid).toBe(false);
    expect(validateCronExpression('0 25 * * *').valid).toBe(false);
    expect(validateCronExpression('0 2 32 * *').valid).toBe(false);
  });

  it('evaluates every_minute and prevents duplicate runs within the same minute', () => {
    const t0 = Date.parse('2026-12-13T15:00:00Z'); // 22:00 VN
    expect(
      shouldRunAutoBackup(
        {
          enabled: true,
          target: 's3',
          mode: 'every_minute',
          interval: 1,
          timeHm: '02:00',
          dayOfWeek: 1,
          dayOfMonth: 1,
          cronExpr: '* * * * *',
          lastRunAt: null,
        },
        t0,
      ),
    ).toBe(true);

    // Same minute -> false
    expect(
      shouldRunAutoBackup(
        {
          enabled: true,
          target: 's3',
          mode: 'every_minute',
          interval: 1,
          timeHm: '02:00',
          dayOfWeek: 1,
          dayOfMonth: 1,
          cronExpr: '* * * * *',
          lastRunAt: '2026-12-13T15:00:10Z',
        },
        t0 + 40_000,
      ),
    ).toBe(false);

    // 5-minute interval
    expect(
      shouldRunAutoBackup(
        {
          enabled: true,
          target: 'r2',
          mode: 'every_minute',
          interval: 5,
          timeHm: '02:00',
          dayOfWeek: 1,
          dayOfMonth: 1,
          cronExpr: '*/5 * * * *',
          lastRunAt: '2026-12-13T15:00:00Z',
        },
        t0 + 3 * 60_000,
      ),
    ).toBe(false);

    expect(
      shouldRunAutoBackup(
        {
          enabled: true,
          target: 'r2',
          mode: 'every_minute',
          interval: 5,
          timeHm: '02:00',
          dayOfWeek: 1,
          dayOfMonth: 1,
          cronExpr: '*/5 * * * *',
          lastRunAt: '2026-12-13T15:00:00Z',
        },
        t0 + 5 * 60_000,
      ),
    ).toBe(true);
  });

  it('evaluates daily, weekly, monthly (clamped to month end), and cron in VN timezone', () => {
    // 2026-12-13 22:30 VN = 2026-12-13 15:30 UTC (Sunday = 0)
    const vnSun2230 = Date.parse('2026-12-13T15:30:00Z');
    expect(matchesCronExpression('30 22 * * 0', vnSun2230)).toBe(true);
    expect(matchesCronExpression('30 22 * * 7', vnSun2230)).toBe(true);
    expect(matchesCronExpression('30 22 * * 1', vnSun2230)).toBe(false);

    // Daily at 22:30 VN, not run today
    expect(
      shouldRunAutoBackup(
        {
          enabled: true,
          target: 'both',
          mode: 'daily',
          interval: 1,
          timeHm: '22:30',
          dayOfWeek: 0,
          dayOfMonth: 13,
          cronExpr: '30 22 * * *',
          lastRunAt: '2026-12-12T15:30:00Z',
        },
        vnSun2230,
      ),
    ).toBe(true);

    // Already ran earlier today VN -> false
    expect(
      shouldRunAutoBackup(
        {
          enabled: true,
          target: 'both',
          mode: 'daily',
          interval: 1,
          timeHm: '22:30',
          dayOfWeek: 0,
          dayOfMonth: 13,
          cronExpr: '30 22 * * *',
          lastRunAt: '2026-12-13T15:30:00Z',
        },
        vnSun2230 + 60_000,
      ),
    ).toBe(false);

    // Monthly day 31 in Feb (2026-02-28 02:00 VN = 2026-02-27T19:00:00Z)
    const feb28Vn0200 = Date.parse('2026-02-27T19:00:00Z');
    expect(
      shouldRunAutoBackup(
        {
          enabled: true,
          target: 's3',
          mode: 'monthly',
          interval: 1,
          timeHm: '02:00',
          dayOfWeek: 0,
          dayOfMonth: 31,
          cronExpr: '0 2 31 * *',
          lastRunAt: null,
        },
        feb28Vn0200,
      ),
    ).toBe(true);

    expect(
      describeBackupSchedule({
        enabled: true,
        target: 'both',
        mode: 'cron',
        interval: 1,
        timeHm: '02:00',
        dayOfWeek: 1,
        dayOfMonth: 1,
        cronExpr: '*/5 * * * *',
      }),
    ).toContain('*/5 * * * *');
  });
});

describe('Cloudflare R2 1-token auto setup', () => {
  it('discovers account, creates bucket if missing, derives S3 credentials, and verifies listing', async () => {
    const origFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(`${init?.method || 'GET'} ${url}`);
      if (url.endsWith('/accounts?per_page=20')) {
        return new Response(
          JSON.stringify({ success: true, result: [{ id: 'acc_demo_123456', name: 'Demo Account' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/accounts/acc_demo_123456/r2/buckets') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({ success: true, result: { buckets: [] } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/accounts/acc_demo_123456/r2/buckets') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ success: true, result: { name: 'my-backups' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/user/tokens/verify')) {
        return new Response(
          JSON.stringify({ success: true, result: { id: 'tok_id_abcdef', status: 'active' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.startsWith('https://acc_demo_123456.r2.cloudflarestorage.com/my-backups')) {
        return new Response(
          '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult></ListBucketResult>',
          { status: 200, headers: { 'content-type': 'application/xml' } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    try {
      const res = await autoSetupCloudflareR2({
        apiToken: 'cf_dummy_user_token_value_1234567890',
        bucketName: 'My Backups!',
        prefix: '/pay-personal/',
      });
      expect(res.account_id).toBe('acc_demo_123456');
      expect(res.endpoint).toBe('https://acc_demo_123456.r2.cloudflarestorage.com');
      expect(res.region).toBe('auto');
      expect(res.bucket).toBe('my-backups');
      expect(res.prefix).toBe('pay-personal/');
      expect(res.bucket_created).toBe(true);
      expect(res.access_key_id).toBe('tok_id_abcdef');
      expect(res.secret_access_key).toMatch(/^[a-f0-9]{64}$/);
      expect(res.verified).toBe(true);
      expect(res.warning).toBeUndefined();
      expect(calls.length).toBe(5);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('skips accounts without R2 enabled and selects the account where R2 is active', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/accounts?per_page=20')) {
        return new Response(
          JSON.stringify({
            success: true,
            result: [
              { id: 'acc_no_r2_111', name: 'Secondary Account' },
              { id: 'acc_with_r2_222', name: 'Primary R2 Account' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/accounts/acc_no_r2_111/r2/buckets')) {
        return new Response(
          JSON.stringify({
            success: false,
            errors: [{ code: 10042, message: 'Please enable R2 through the Cloudflare Dashboard.' }],
          }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/accounts/acc_with_r2_222/r2/buckets') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({ success: true, result: { buckets: [{ name: 'pay-personal-backups' }] } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/user/tokens/verify')) {
        return new Response(
          JSON.stringify({ success: true, result: { id: 'tok_id_multi', status: 'active' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.startsWith('https://acc_with_r2_222.r2.cloudflarestorage.com/pay-personal-backups')) {
        return new Response(
          '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult></ListBucketResult>',
          { status: 200, headers: { 'content-type': 'application/xml' } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    try {
      const res = await autoSetupCloudflareR2({
        apiToken: 'cf_dummy_multi_account_token_1234567890',
      });
      expect(res.account_id).toBe('acc_with_r2_222');
      expect(res.endpoint).toBe('https://acc_with_r2_222.r2.cloudflarestorage.com');
      expect(res.bucket_created).toBe(false);
      expect(res.verified).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('Backup retention pruning (by count and by days)', () => {
  const nowMs = Date.parse('2026-12-13T12:00:00Z');
  const items = [
    { key: 'b1.json', lastModified: '2026-12-13T11:00:00Z' }, // 1h old (newest)
    { key: 'b2.json', lastModified: '2026-12-12T11:00:00Z' }, // 1d old
    { key: 'b3.json', lastModified: '2026-12-08T11:00:00Z' }, // 5d old
    { key: 'b4.json', lastModified: '2026-11-20T11:00:00Z' }, // 23d old
  ];

  it('prunes backups exceeding maxCount while keeping newest', () => {
    expect(selectBackupsToPrune(items, { maxCount: 2, maxDays: 0, nowMs })).toEqual(['b3.json', 'b4.json']);
  });

  it('prunes backups older than maxDays while always keeping at least 1 newest backup', () => {
    expect(selectBackupsToPrune(items, { maxCount: 0, maxDays: 3, nowMs })).toEqual(['b3.json', 'b4.json']);
    // Even if all backups are older than maxDays, newest is preserved
    const allOld = [
      { key: 'old1.json', lastModified: '2026-10-01T00:00:00Z' },
      { key: 'old2.json', lastModified: '2026-09-01T00:00:00Z' },
    ];
    expect(selectBackupsToPrune(allOld, { maxCount: 0, maxDays: 7, nowMs })).toEqual(['old2.json']);
  });

  it('combines maxCount and maxDays and returns empty when disabled', () => {
    expect(selectBackupsToPrune(items, { maxCount: 3, maxDays: 10, nowMs })).toEqual(['b4.json']);
    expect(selectBackupsToPrune(items, { maxCount: 0, maxDays: 0, nowMs })).toEqual([]);
  });
});
