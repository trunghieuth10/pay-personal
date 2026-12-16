import { hmacSha256Hex, sha256Hex, timingSafeEqualStr } from './crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeBase32(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Uint8Array {
  const cleaned = input.replace(/[\s\-=]+/g, '').toUpperCase();
  if (!cleaned) return new Uint8Array(0);
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('Mã bí mật Base32 không hợp lệ');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function generateTotpSecret(byteLength = 20): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return encodeBase32(bytes);
}

export async function generateTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  stepSeconds = 30,
  digits = 6,
): Promise<string> {
  const keyBytes = decodeBase32(secretBase32);
  if (keyBytes.length === 0) {
    throw new Error('Secret TOTP trống');
  }
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBytes = new Uint8Array(8);
  let high = Math.floor(counter / 0x100000000);
  let low = counter >>> 0;
  for (let i = 7; i >= 4; i--) {
    counterBytes[i] = low & 0xff;
    low >>>= 8;
  }
  for (let i = 3; i >= 0; i--) {
    counterBytes[i] = high & 0xff;
    high >>>= 8;
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterBytes));
  const offset = signature[signature.length - 1] & 0x0f;
  const binary =
    ((signature[offset] & 0x7f) << 24) |
    ((signature[offset + 1] & 0xff) << 16) |
    ((signature[offset + 2] & 0xff) << 8) |
    (signature[offset + 3] & 0xff);
  const mod = Math.pow(10, digits);
  return String(binary % mod).padStart(digits, '0');
}

export async function verifyTotpCodeWithStep(
  secretBase32: string,
  code: string,
  options?: { timestampMs?: number; windowSteps?: number; stepSeconds?: number },
): Promise<{ valid: boolean; step: number | null }> {
  const normalized = String(code || '').replace(/[\s-]+/g, '');
  if (!/^\d{6}$/.test(normalized)) return { valid: false, step: null };

  const timestampMs = options?.timestampMs ?? Date.now();
  const windowSteps = options?.windowSteps ?? 1;
  const stepSeconds = options?.stepSeconds ?? 30;
  const baseStep = Math.floor(timestampMs / (stepSeconds * 1000));

  let matchedStep: number | null = null;
  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const candidate = await generateTotpCode(
      secretBase32,
      timestampMs + offset * stepSeconds * 1000,
      stepSeconds,
      6,
    );
    if (await timingSafeEqualStr(candidate, normalized)) {
      matchedStep = baseStep + offset;
    }
  }
  return { valid: matchedStep !== null, step: matchedStep };
}

export async function verifyTotpCode(
  secretBase32: string,
  code: string,
  options?: { timestampMs?: number; windowSteps?: number; stepSeconds?: number },
): Promise<boolean> {
  const res = await verifyTotpCodeWithStep(secretBase32, code, options);
  return res.valid;
}

export function buildOtpAuthUri(params: {
  secret: string;
  issuer: string;
  accountName: string;
}): string {
  const issuer = params.issuer.trim() || 'Pay Personal';
  const account = params.accountName.trim() || 'admin';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const query = new URLSearchParams({
    secret: params.secret.replace(/[\s-]+/g, '').toUpperCase(),
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  const buf = new Uint8Array(8);
  for (let i = 0; i < count; i++) {
    crypto.getRandomValues(buf);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_ALPHABET[buf[j] % RECOVERY_ALPHABET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return String(code || '').replace(/[\s-]+/g, '').toUpperCase();
}

export async function hashRecoveryCode(code: string): Promise<string> {
  const normalized = normalizeRecoveryCode(code);
  return sha256Hex(`mfa_recovery:${normalized}`);
}

export async function hashRecoveryCodes(codes: string[]): Promise<string[]> {
  return Promise.all(codes.map((c) => hashRecoveryCode(c)));
}

export async function verifyAndConsumeRecoveryCode(
  code: string,
  storedHashes: string[],
): Promise<{ matched: boolean; remainingHashes: string[]; matchedHash?: string }> {
  const normalized = normalizeRecoveryCode(code);
  if (!/^[A-Z0-9]{8}$/.test(normalized) || storedHashes.length === 0) {
    return { matched: false, remainingHashes: storedHashes };
  }
  const targetHash = await hashRecoveryCode(normalized);
  let matchedIndex = -1;
  for (let i = 0; i < storedHashes.length; i++) {
    if (await timingSafeEqualStr(storedHashes[i], targetHash)) {
      matchedIndex = i;
    }
  }
  if (matchedIndex === -1) {
    return { matched: false, remainingHashes: storedHashes };
  }
  const remainingHashes = storedHashes.filter((_, idx) => idx !== matchedIndex);
  return { matched: true, remainingHashes, matchedHash: storedHashes[matchedIndex] };
}

function toBase64UrlBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64UrlBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export interface SignedMfaTokenPayload {
  purpose: 'mfa_login' | 'mfa_setup';
  exp: number;
  secret?: string;
  email?: string;
  method?: 'password' | 'google';
  reauth_verified?: boolean;
  jti?: string;
}

export async function signMfaToken(
  payload: SignedMfaTokenPayload,
  sessionSecret: string,
): Promise<string> {
  const bodyB64 = toBase64UrlBytes(encoder.encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(sessionSecret, `mfa_token:${bodyB64}`);
  return `${bodyB64}.${sig}`;
}

export async function verifyMfaToken(
  token: string,
  expectedPurpose: 'mfa_login' | 'mfa_setup',
  sessionSecret: string,
  nowMs = Date.now(),
): Promise<SignedMfaTokenPayload | null> {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [bodyB64, sig] = parts;
  if (!bodyB64 || !sig) return null;
  const expectedSig = await hmacSha256Hex(sessionSecret, `mfa_token:${bodyB64}`);
  if (!(await timingSafeEqualStr(sig, expectedSig))) return null;
  try {
    const parsed = JSON.parse(decoder.decode(fromBase64UrlBytes(bodyB64))) as SignedMfaTokenPayload;
    if (!parsed || parsed.purpose !== expectedPurpose) return null;
    if (typeof parsed.exp !== 'number' || nowMs > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
