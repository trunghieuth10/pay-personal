import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index';
import type { Env } from '../src/worker/env';
import {
  buildOtpAuthUri,
  decodeBase32,
  encodeBase32,
  generateRecoveryCodes,
  generateTotpCode,
  hashRecoveryCodes,
  signMfaToken,
  verifyAndConsumeRecoveryCode,
  verifyMfaToken,
  verifyTotpCode,
} from '../src/worker/totp';
import { createMemoryD1 } from './helpers/d1-sqlite';

function createEnv(): Env {
  return {
    DB: createMemoryD1(),
    ADMIN_PASSWORD: 'TestAdminPassword_2026!',
    SESSION_SECRET: 'test-session-secret-0123456789abcdef',
  } as unknown as Env;
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/pp_session=([^;]+)/);
  if (!match) throw new Error('Missing pp_session cookie');
  return `pp_session=${decodeURIComponent(match[1])}`;
}

async function loginDirect(env: Env): Promise<string> {
  const res = await worker.fetch(
    new Request('https://pay.example.com/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://pay.example.com',
      },
      body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
    }),
    env,
  );
  expect(res.status).toBe(200);
  return extractSessionCookie(res);
}

describe('TOTP & MFA unit helpers', () => {
  it('encodes and decodes Base32 round-trip', () => {
    const raw = new TextEncoder().encode('12345678901234567890');
    const b32 = encodeBase32(raw);
    expect(b32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(new TextDecoder().decode(decodeBase32(b32))).toBe('12345678901234567890');
  });

  it('matches RFC 6238 SHA-1 TOTP test vectors', async () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    // RFC 6238 Table 1 (6 digits, mod 10^6 of 8-digit SHA-1 test vectors):
    // T = 59s -> 94287082 -> 287082
    expect(await generateTotpCode(secret, 59_000)).toBe('287082');
    // T = 1111111109s -> 07081804 -> 081804
    expect(await generateTotpCode(secret, 1_111_111_109_000)).toBe('081804');
  });

  it('verifies TOTP within +-1 step window and rejects stale codes', async () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const nowMs = 1_700_000_000_000;
    const prevCode = await generateTotpCode(secret, nowMs - 30_000);
    const oldCode = await generateTotpCode(secret, nowMs - 90_000);

    expect(await verifyTotpCode(secret, prevCode, { timestampMs: nowMs })).toBe(true);
    expect(await verifyTotpCode(secret, oldCode, { timestampMs: nowMs })).toBe(false);
    expect(await verifyTotpCode(secret, 'abcdef', { timestampMs: nowMs })).toBe(false);
  });

  it('builds otpauth URI and enforces single-use recovery codes', async () => {
    const uri = buildOtpAuthUri({ secret: 'JBSWY3DPEHPK3PXP', issuer: 'Pay Test', accountName: 'admin' });
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(uri).toContain('algorithm=SHA1');

    const codes = generateRecoveryCodes(4);
    expect(codes).toHaveLength(4);
    const hashes = await hashRecoveryCodes(codes);

    const first = await verifyAndConsumeRecoveryCode(codes[1], hashes);
    expect(first.matched).toBe(true);
    expect(first.remainingHashes).toHaveLength(3);

    const replay = await verifyAndConsumeRecoveryCode(codes[1], first.remainingHashes);
    expect(replay.matched).toBe(false);
  });

  it('signs and verifies MFA challenge tokens with expiration check', async () => {
    const secret = 'signing-secret-123456';
    const token = await signMfaToken({ purpose: 'mfa_login', exp: Date.now() + 60_000 }, secret);
    const valid = await verifyMfaToken(token, 'mfa_login', secret);
    expect(valid?.purpose).toBe('mfa_login');

    expect(await verifyMfaToken(token, 'mfa_setup', secret)).toBeNull();
    expect(await verifyMfaToken(`${token}tampered`, 'mfa_login', secret)).toBeNull();
    expect(await verifyMfaToken(token, 'mfa_login', secret, Date.now() + 120_000)).toBeNull();
  });
});

describe('TOTP MFA HTTP lifecycle', () => {
  it('supports QR setup, activation, 2FA login challenge, recovery code single-use, and disable', async () => {
    const env = createEnv();
    const cookie = await loginDirect(env);

    // 1. Setup QR
    const setupRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/setup', {
        method: 'POST',
        headers: {
          Cookie: cookie,
          Origin: 'https://pay.example.com',
        },
        body: '{}',
      }),
      env,
    );
    expect(setupRes.status).toBe(200);
    const setupBody = (await setupRes.json()) as {
      secret: string;
      otpauth_uri: string;
      qr_data_url: string;
      setup_token: string;
    };
    expect(setupBody.secret.length).toBeGreaterThanOrEqual(16);
    expect(setupBody.qr_data_url.startsWith('data:image/svg+xml')).toBe(true);
    expect(setupBody.otpauth_uri).toContain(setupBody.secret);

    // 2. Enable with valid TOTP code
    const otp = await generateTotpCode(setupBody.secret);
    const enableRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/enable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ setup_token: setupBody.setup_token, code: otp }),
      }),
      env,
    );
    expect(enableRes.status).toBe(200);
    const enableBody = (await enableRes.json()) as {
      ok: boolean;
      enabled: boolean;
      recovery_codes: string[];
      recovery_remaining: number;
    };
    expect(enableBody.enabled).toBe(true);
    expect(enableBody.recovery_codes).toHaveLength(8);

    // 3. Settings endpoint must never leak mfa_totp_secret or hashes
    const settingsRes = await worker.fetch(
      new Request('https://pay.example.com/api/settings', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(settingsRes.status).toBe(200);
    const settingsText = await settingsRes.text();
    expect(settingsText).not.toContain(setupBody.secret);
    expect(settingsText).toContain('"mfa_totp_enabled":true');

    // 4. Password login now returns requires_mfa without setting session cookie
    const loginRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      }),
      env,
    );
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get('set-cookie')).toBeNull();
    const loginBody = (await loginRes.json()) as {
      ok: boolean;
      requires_mfa?: boolean;
      mfa_token?: string;
    };
    expect(loginBody.ok).toBe(false);
    expect(loginBody.requires_mfa).toBe(true);
    expect(loginBody.mfa_token).toBeTruthy();

    // 5. Wrong OTP rejected
    const badMfaRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ mfa_token: loginBody.mfa_token, code: '000000' }),
      }),
      env,
    );
    expect(badMfaRes.status).toBe(401);

    // 6. Valid OTP issues session cookie
    const freshOtp = await generateTotpCode(setupBody.secret);
    const okMfaRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ mfa_token: loginBody.mfa_token, code: freshOtp }),
      }),
      env,
    );
    expect(okMfaRes.status).toBe(200);
    const mfaCookie = extractSessionCookie(okMfaRes);
    const meRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/me', {
        headers: { Cookie: mfaCookie },
      }),
      env,
    );
    const meBody = (await meRes.json()) as { authenticated: boolean; mfa_totp_enabled?: boolean };
    expect(meBody.authenticated).toBe(true);
    expect(meBody.mfa_totp_enabled).toBe(true);

    // 7. mfa_token is single-use; recovery code works once with a fresh mfa_token, then is consumed
    const reusedTokenRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ mfa_token: loginBody.mfa_token, code: enableBody.recovery_codes[0] }),
      }),
      env,
    );
    expect(reusedTokenRes.status).toBe(401);

    const loginRec1 = await worker.fetch(
      new Request('https://pay.example.com/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      }),
      env,
    );
    const loginRec1Body = (await loginRec1.json()) as { mfa_token?: string };
    expect(loginRec1Body.mfa_token).toBeTruthy();

    const recRes1 = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ mfa_token: loginRec1Body.mfa_token, code: enableBody.recovery_codes[0] }),
      }),
      env,
    );
    expect(recRes1.status).toBe(200);
    const recBody1 = (await recRes1.json()) as { used_recovery_code: boolean; recovery_remaining: number };
    expect(recBody1.used_recovery_code).toBe(true);
    expect(recBody1.recovery_remaining).toBe(7);

    const loginRec2 = await worker.fetch(
      new Request('https://pay.example.com/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      }),
      env,
    );
    const loginRec2Body = (await loginRec2.json()) as { mfa_token?: string };
    expect(loginRec2Body.mfa_token).toBeTruthy();

    const recRes2 = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ mfa_token: loginRec2Body.mfa_token, code: enableBody.recovery_codes[0] }),
      }),
      env,
    );
    expect(recRes2.status).toBe(401);

    // 8. Password alone must NOT disable MFA; require valid OTP or recovery code
    const disableByPassRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/disable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mfaCookie,
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      }),
      env,
    );
    expect(disableByPassRes.status).toBe(401);

    const disableOtp = await generateTotpCode(setupBody.secret);
    const disableRes = await worker.fetch(
      new Request('https://pay.example.com/api/auth/mfa/disable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: mfaCookie,
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ code: disableOtp }),
      }),
      env,
    );
    expect(disableRes.status).toBe(200);

    // Password login now succeeds directly again
    const finalCookie = await loginDirect(env);
    expect(finalCookie).toContain('pp_session=');
  });
});
