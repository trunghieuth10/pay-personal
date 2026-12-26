import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureSchema, updateSettings } from '../src/worker/db';
import type { Env } from '../src/worker/env';
import { ingestWebhookJson } from '../src/worker/pipeline';
import { createMemoryD1 } from './helpers/d1-sqlite';

describe('Telegram VietQR auto-delete & paid confirmation on incoming credit', () => {
  let env: Env;
  const tgCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const origFetch = globalThis.fetch;

  beforeEach(async () => {
    tgCalls.length = 0;
    env = {
      DB: createMemoryD1(),
      SESSION_SECRET: 'test-qr-settle-secret',
    } as Env;
    await ensureSchema(env.DB);
    await updateSettings(
      env.DB,
      {
        telegram_enabled: true,
        telegram_bot_token: '123456789:ABCDEF_abcdefghijklmnopqrstuvwxyz1234',
        telegram_chat_id: '-100123456789',
        order_prefixes: ['PAY', 'DH'],
      },
      env,
    );

    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('api.telegram.org')) {
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        tgCalls.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 999 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return origFetch(input, init);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('deletes the pending QR message and posts paid confirmation when matching credit arrives', async () => {
    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 30 * 60_000).toISOString();

    await env.DB.prepare(
      `INSERT INTO telegram_qr_sessions (
        chat_id, message_id, payment_link_id, order_code, expected_amount, ttl_minutes, status, expires_at, created_at
      ) VALUES (?, ?, NULL, ?, ?, ?, 'pending', ?, ?)`,
    )
      .bind('-100123456789', 555, 'PAY715361', 40000, 30, expIso, nowIso)
      .run();

    const message = 'CAKE: TK 23844806 +40,000 VND ngay 26/12/2026 15:07:00. ND: PAY715361 re stu';
    const result = await ingestWebhookJson({
      db: env.DB,
      env,
      rawBody: JSON.stringify({ sender: 'CAKE', message }),
      body: { sender: 'CAKE', message },
    });

    expect(result.status).toBe('processed');

    const sess = await env.DB.prepare('SELECT status FROM telegram_qr_sessions WHERE order_code = ?')
      .bind('PAY715361')
      .first<{ status: string }>();
    expect(sess?.status).toBe('paid');

    const deleted = tgCalls.find((c) => c.url.endsWith('/deleteMessage'));
    expect(deleted).toBeTruthy();
    expect(deleted?.body.chat_id).toBe('-100123456789');
    expect(deleted?.body.message_id).toBe(555);

    const paidNotice = tgCalls.find(
      (c) =>
        c.url.endsWith('/sendMessage') &&
        String(c.body.text || '').includes('THANH TOÁN VIETQR THÀNH CÔNG'),
    );
    expect(paidNotice).toBeTruthy();
    expect(String(paidNotice?.body.text || '')).toContain('PAY715361');
  });
});
