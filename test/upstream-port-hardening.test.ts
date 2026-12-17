import { describe, expect, it } from 'vitest';
import { classifyDatabaseError, ensureSchema, formatErrorForLog } from '../src/worker/db';
import worker from '../src/worker/index';
import type { Env } from '../src/worker/env';
import { createMemoryD1 } from './helpers/d1-sqlite';

describe('Upstream port hardening (68f3dcb9 + 9de1272c)', () => {
  it('formats nested Error causes and classifies D1/SQLite errors accurately', () => {
    const root = new Error('SQLITE_BUSY: database is locked');
    const wrapped = new Error('D1 query failed', { cause: root });
    const formatted = formatErrorForLog(wrapped);

    expect(formatted.name).toBe('Error');
    expect(formatted.message).toBe('D1 query failed');
    expect(formatted.cause).toBe('SQLITE_BUSY: database is locked');
    expect(formatted.category).toBe('unavailable');
    expect(typeof formatted.stack).toBe('string');

    expect(classifyDatabaseError(new Error('no such column: foo'))).toBe('missing_column');
    expect(classifyDatabaseError(new Error('Cannot perform I/O on behalf of a different request (IoContext)'))).toBe('io_context');
    expect(formatErrorForLog('plain error').category).toBe('unknown');
  });

  it('allows Cloudflare Web Analytics in CSP and handles concurrent ensureSchema safely', async () => {
    const db = createMemoryD1();
    await ensureSchema(db);
    await ensureSchema(db);

    const env: Env = {
      DB: db,
      ADMIN_PASSWORD: 'test-csp-password-2026',
      SESSION_SECRET: 'test-csp-secret-2026',
    };
    const res = await worker.fetch(new Request('https://finmark.example.com/api/auth/me'), env);
    expect(res.status).toBe(200);
    const csp = res.headers.get('Content-Security-Policy') || '';
    expect(csp).toContain('https://static.cloudflareinsights.com');
    expect(csp).toContain('https://cloudflareinsights.com');
  });
});
