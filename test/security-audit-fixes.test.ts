import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAdminSession } from '../src/worker/crypto';
import { resolveRuntimeSecrets, updateSettings } from '../src/worker/db';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { createCustomPreciousSource, testPreciousSource } from '../src/worker/precious';
import { handleTelegramWebhookUpdate } from '../src/worker/telegram-bot';
import { generateTotpCode } from '../src/worker/totp';
import { createMemoryD1 } from './helpers/d1-sqlite';

async function pkceS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('Security Audit Remediation (2026-12-17)', () => {
  let db: D1Database;
  let env: Env;

  beforeEach(() => {
    db = createMemoryD1();
    env = {
      DB: db,
      ADMIN_PASSWORD: 'AuditPassword#2026',
      APP_TITLE: 'Finmark Audit',
      ALLOW_LOCAL_WEBHOOKS: 'false',
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects session tokens without jti (untracked / non-revocable tokens)', async () => {
    const secrets = await resolveRuntimeSecrets(env.DB, env);
    const untrackedToken = await signAdminSession(secrets.sessionSecret, 3600);
    const res = await worker.fetch(
      new Request('https://pay.example.com/api/settings', {
        headers: { Cookie: `pp_session=${untrackedToken}` },
      }),
      env,
    );
    expect(res.status).toBe(401);
  });

  it('enforces explicit same-origin header on Cloudflare edge (cf-ray) cookie mutations and login', async () => {
    // 1. Login without Origin/Sec-Fetch-Site/Referer on Cloudflare edge -> 403
    const blockedLogin = await worker.fetch(
      new Request('https://pay.example.com/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-ray': '8f1234567890abcd-SJC',
        },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      }),
      env,
    );
    expect(blockedLogin.status).toBe(403);

    // 2. Login WITH valid Origin -> 200 + session cookie
    const okLogin = await worker.fetch(
      new Request('https://pay.example.com/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
          'cf-ray': '8f1234567890abcd-SJC',
        },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      }),
      env,
    );
    expect(okLogin.status).toBe(200);
    const cookie = (okLogin.headers.get('set-cookie') || '').split(';')[0];
    expect(cookie).toContain('pp_session=');

    // 3. Cookie-authenticated mutation on Cloudflare edge without Origin/Sec-Fetch-Site/Referer -> 401
    const blockedMut = await worker.fetch(
      new Request('https://pay.example.com/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'cf-ray': '8f1234567890abce-SJC',
        },
        body: JSON.stringify({ shop_name: 'Blocked Shop' }),
      }),
      env,
    );
    expect(blockedMut.status).toBe(401);

    // 4. Same mutation WITH Sec-Fetch-Site: same-origin -> 200
    const allowedMut = await worker.fetch(
      new Request('https://pay.example.com/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'Sec-Fetch-Site': 'same-origin',
          'cf-ray': '8f1234567890abcf-SJC',
        },
        body: JSON.stringify({ shop_name: 'Allowed Shop' }),
      }),
      env,
    );
    expect(allowedMut.status).toBe(200);
  });

  it('prevents TOTP replay on POST /oauth/authorize and enforces CSRF token on Cloudflare edge', async () => {
    const regRes = await worker.fetch(
      new Request('https://pay.example.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.50' },
        body: JSON.stringify({
          client_name: 'TOTP Replay Client',
          redirect_uris: ['http://127.0.0.1:5123/callback'],
        }),
      }),
      env,
    );
    expect(regRes.status).toBe(201);
    const { client_id: clientId } = (await regRes.json()) as { client_id: string };
    const challenge = await pkceS256('verifier_totp_replay_guard_test_0123456789abcdef');

    // Enable TOTP MFA
    const totpSecret = 'JBSWY3DPEHPK3PXP';
    await db
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('mfa_totp_enabled', 'true'), ('mfa_totp_secret', ?)")
      .bind(totpSecret)
      .run();

    // GET /oauth/authorize to obtain csrf_token
    const getRes = await worker.fetch(
      new Request(
        `https://pay.example.com/oauth/authorize?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent('http://127.0.0.1:5123/callback')}&code_challenge=${challenge}&code_challenge_method=S256`,
      ),
      env,
    );
    expect(getRes.status).toBe(200);
    const html = await getRes.text();
    const csrfMatch = html.match(/name="csrf_token"\s+value="([^"]+)"/);
    expect(csrfMatch?.[1]).toBeTruthy();
    const csrfToken = csrfMatch![1];

    const otp = await generateTotpCode(totpSecret);

    // 1. Missing csrf_token on Cloudflare edge -> rejected (401)
    const missingCsrfRes = await worker.fetch(
      new Request('https://pay.example.com/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://pay.example.com',
          'cf-ray': '8f1234567890abd0-SJC',
        },
        body: new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: 'http://127.0.0.1:5123/callback',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          scope: 'mcp:read',
          password: env.ADMIN_PASSWORD!,
          totp_code: otp,
          decision: 'allow',
        }),
      }),
      env,
    );
    expect(missingCsrfRes.status).toBe(401);

    // 2. Valid csrf_token + fresh OTP -> 302 with code
    const firstOk = await worker.fetch(
      new Request('https://pay.example.com/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://pay.example.com',
          'cf-ray': '8f1234567890abd1-SJC',
        },
        body: new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: 'http://127.0.0.1:5123/callback',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          scope: 'mcp:read',
          csrf_token: csrfToken,
          password: env.ADMIN_PASSWORD!,
          totp_code: otp,
          decision: 'allow',
        }),
      }),
      env,
    );
    expect(firstOk.status).toBe(302);
    expect(new URL(firstOk.headers.get('location')!).searchParams.get('code')).toMatch(/^mcp_code_/);

    // 3. Replaying the exact same OTP -> rejected (401)
    const replayRes = await worker.fetch(
      new Request('https://pay.example.com/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://pay.example.com',
          'cf-ray': '8f1234567890abd2-SJC',
        },
        body: new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: 'http://127.0.0.1:5123/callback',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          scope: 'mcp:read',
          csrf_token: csrfToken,
          password: env.ADMIN_PASSWORD!,
          totp_code: otp,
          decision: 'allow',
        }),
      }),
      env,
    );
    expect(replayRes.status).toBe(401);
  });

  it('blocks unauthorized Telegram group members even when group chatId is in telegram_chat_id', async () => {
    await updateSettings(
      db,
      {
        telegram_bot_token: '123456789:TEST_TOKEN_0123456789abcdef',
        telegram_chat_id: '-100100200300, 100001001',
        telegram_allowed_users: [],
      },
      env,
    );

    const tgCalls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      tgCalls.push(String(input));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
    });

    // Random member (999999999) in the configured group (-100100200300) -> ignored
    await handleTelegramWebhookUpdate(env, {
      message: {
        message_id: 42,
        from: { id: 999999999, first_name: 'Stranger' },
        chat: { id: -100100200300, type: 'supergroup' },
        text: '/help',
      },
    });
    expect(tgCalls).toHaveLength(0);
  });

  it('rejects oversized chunked responses (>2MB) without Content-Length in precious price sources', async () => {
    const src = await createCustomPreciousSource(db, {
      name: 'Oversized Chunked Source',
      asset_type: 'gold',
      url: 'https://prices.example.com/feed.json',
      config: { items_path: 'data' },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const chunk = new Uint8Array(64 * 1024).fill(0x20);
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent >= 35) {
            controller.close();
            return;
          }
          sent += 1;
          controller.enqueue(chunk);
        },
      });
      // Intentionally omit Content-Length to simulate Transfer-Encoding: chunked
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    await expect(testPreciousSource(db, src.id)).rejects.toThrow(/vượt quá giới hạn/i);
  });
});
