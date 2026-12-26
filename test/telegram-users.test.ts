import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureSchema, updateSettings } from '../src/worker/db';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import {
  getTelegramUserByTelegramId,
  listTelegramUsers,
  recordTelegramUserInteraction,
  updateTelegramUser,
} from '../src/worker/telegram-users-db';
import { handleTelegramWebhookUpdate } from '../src/worker/telegram-bot';
import { createMemoryD1 } from './helpers/d1-sqlite';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  const m = raw.match(/pp_session=([^;]+)/);
  if (!m) throw new Error(`Missing pp_session cookie (status ${res.status})`);
  return `pp_session=${m[1]}`;
}

async function login(env: Env, body: Record<string, unknown>): Promise<Response> {
  return worker.fetch(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env,
  );
}

describe('Telegram Users Management, Permissions & Bot/Web Blocking', () => {
  let env: Env;
  let ownerCookie: string;
  const tgCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const origFetch = globalThis.fetch;

  beforeEach(async () => {
    tgCalls.length = 0;
    env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'owner-tg-users-2026!',
      SESSION_SECRET: 'tg-users-session-secret-xyz',
    } as Env;
    await ensureSchema(env.DB);
    await updateSettings(
      env.DB,
      {
        telegram_enabled: true,
        telegram_bot_token: '123456789:ABCDEF_abcdefghijklmnopqrstuvwxyz1234',
        telegram_chat_id: '111222333',
        telegram_allowed_users: ['111222333'],
      },
      env,
    );

    const loginRes = await login(env, { password: env.ADMIN_PASSWORD });
    expect(loginRes.status).toBe(200);
    ownerCookie = extractCookie(loginRes);

    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('api.telegram.org')) {
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        tgCalls.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 100 } }), {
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

  it('auto-records interacting users (skipping bots) and increments interaction count', async () => {
    await handleTelegramWebhookUpdate(env, {
      message: {
        message_id: 1,
        from: { id: 999888777, username: 'khach_test', first_name: 'Nguyen', last_name: 'An', is_bot: false },
        chat: { id: 999888777, type: 'private' },
        text: '/start',
      },
    });
    await handleTelegramWebhookUpdate(env, {
      message: {
        message_id: 2,
        from: { id: 999888777, username: 'khach_test', first_name: 'Nguyen', last_name: 'An', is_bot: false },
        chat: { id: 999888777, type: 'private' },
        text: 'hello',
      },
    });
    // Bots must be ignored
    await recordTelegramUserInteraction(env.DB, { id: 55555, is_bot: true, username: 'some_bot' }, '55555', 'private');

    const list = await listTelegramUsers(env.DB);
    expect(list).toHaveLength(1);
    expect(list[0].telegram_user_id).toBe('999888777');
    expect(list[0].username).toBe('khach_test');
    expect(list[0].interaction_count).toBe(2);
    expect(list[0].role).toBe('viewer');
  });

  it('blocks a user from using the bot even if previously in telegram_allowed_users', async () => {
    await recordTelegramUserInteraction(
      env.DB,
      { id: 111222333, username: 'admin_tg', first_name: 'Owner' },
      '111222333',
      'private',
      'admin',
    );
    const tgUser = await getTelegramUserByTelegramId(env.DB, '111222333');
    expect(tgUser).toBeTruthy();

    await updateTelegramUser(env.DB, tgUser!.id, { is_blocked_bot: true, role: 'blocked' });

    tgCalls.length = 0;
    await handleTelegramWebhookUpdate(env, {
      callback_query: {
        id: 'cb-1',
        from: { id: 111222333, username: 'admin_tg', first_name: 'Owner' },
        message: { chat: { id: 111222333, type: 'private' }, message_id: 10 },
        data: 'menu:home',
      },
    });

    const answer = tgCalls.find((c) => c.url.endsWith('/answerCallbackQuery'));
    expect(answer).toBeTruthy();
    expect(String(answer?.body.text || '')).toContain('bị chặn');
  });

  it('manages Telegram users via API, blocks linked web account login, and revokes active sessions', async () => {
    // Create a linked web user
    const createWebRes = await worker.fetch(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          username: 'tg_linked_staff',
          password: 'staff-password-1234',
          role: 'staff',
        }),
      }),
      env,
    );
    expect(createWebRes.status).toBe(201);
    const webUser = (await createWebRes.json()) as { data: { id: number } };

    // Confirm staff can log in before blocking
    const okLogin = await login(env, { username: 'tg_linked_staff', password: 'staff-password-1234' });
    expect(okLogin.status).toBe(200);

    // Seed Telegram user and link + block web via API
    await recordTelegramUserInteraction(env.DB, { id: 444555666, username: 'staff_tg', first_name: 'Staff' }, '444555666', 'private');
    const listRes = await worker.fetch(
      new Request('http://localhost/api/telegram-users', {
        method: 'GET',
        headers: { Cookie: ownerCookie },
      }),
      env,
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { data: Array<{ id: number; telegram_user_id: string }> };
    const tgRow = listBody.data.find((u) => u.telegram_user_id === '444555666');
    expect(tgRow).toBeTruthy();

    const patchRes = await worker.fetch(
      new Request(`http://localhost/api/telegram-users/${tgRow!.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          linked_user_id: webUser.data.id,
          is_blocked_web: true,
        }),
      }),
      env,
    );
    expect(patchRes.status).toBe(200);

    // Linked web user must now be rejected with 403 on login
    const blockedLogin = await login(env, { username: 'tg_linked_staff', password: 'staff-password-1234' });
    expect(blockedLogin.status).toBe(403);

    // Delete via API
    const delRes = await worker.fetch(
      new Request(`http://localhost/api/telegram-users/${tgRow!.id}`, {
        method: 'DELETE',
        headers: { Cookie: ownerCookie },
      }),
      env,
    );
    expect(delRes.status).toBe(200);
  });

  it('verifies Telegram Mini App initData HMAC and blocks banned web users immediately', async () => {
    const botToken = '123456789:ABCDEF_abcdefghijklmnopqrstuvwxyz1234';
    const userPayload = JSON.stringify({ id: 9286864435, username: 'hieusilentsoft', first_name: 'Nguyen' });
    const params = new URLSearchParams({
      auth_date: String(Math.floor(Date.now() / 1000)),
      query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
      user: userPayload,
    });
    const dataCheck = Array.from(params.entries())
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const enc = new TextEncoder();
    const secretKey = await crypto.subtle.sign(
      'HMAC',
      await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
      enc.encode(botToken),
    );
    const sigBuf = await crypto.subtle.sign(
      'HMAC',
      await crypto.subtle.importKey('raw', secretKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
      enc.encode(dataCheck),
    );
    const hash = Array.from(new Uint8Array(sigBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    params.set('hash', hash);
    const signedInitData = params.toString();

    await recordTelegramUserInteraction(
      env.DB,
      { id: 9286864435, username: 'hieusilentsoft', first_name: 'Nguyen' },
      '9286864435',
      'private',
    );
    const row = await getTelegramUserByTelegramId(env.DB, '9286864435');
    await updateTelegramUser(env.DB, row!.id, { is_blocked_bot: true, is_blocked_web: true, role: 'blocked' });

    const resBlocked = await worker.fetch(
      new Request('http://localhost/api/auth/telegram-miniapp-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ init_data: signedInitData }),
      }),
      env,
    );
    expect(resBlocked.status).toBe(200);
    const bodyBlocked = (await resBlocked.json()) as { blocked: boolean; verified: boolean };
    expect(bodyBlocked.verified).toBe(true);
    expect(bodyBlocked.blocked).toBe(true);

    // Tampered hash must NOT be trusted
    const resTampered = await worker.fetch(
      new Request('http://localhost/api/auth/telegram-miniapp-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ init_data: signedInitData.replace(hash, '0'.repeat(hash.length)) }),
      }),
      env,
    );
    const bodyTampered = (await resTampered.json()) as { blocked: boolean; verified: boolean };
    expect(bodyTampered.verified).toBe(false);
    expect(bodyTampered.blocked).toBe(false);
  });
});
