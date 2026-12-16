#!/usr/bin/env node
/**
 * Build-time bootstrap admin password generator (SEC-01).
 *
 * Only generates a one-time initial password when running inside Cloudflare
 * Workers Builds (WORKERS_CI=1 / CF_PAGES=1) or when explicitly opted in via
 * GENERATE_BOOTSTRAP_PASSWORD=1, and NEVER inside public GitHub Actions CI.
 *
 * Security properties:
 * - Only the PBKDF2-SHA256 hash (`pbkdf2$100000$<saltHex>$<hashHex>`) is written
 *   into `src/worker/generated-bootstrap.ts` — the plaintext password is never
 *   stored in the Worker bundle or exposed via HTTP APIs.
 * - The plaintext password is printed once to the private Cloudflare Build Log.
 * - At runtime, the hash is only seeded into D1 if D1 has no existing password
 *   and `env.ADMIN_PASSWORD` is unset (so redeployments never overwrite an
 *   active password).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(__dirname, '../src/worker/generated-bootstrap.ts');

const isPublicCi = process.env.GITHUB_ACTIONS === 'true';
const isCloudflareBuild = process.env.WORKERS_CI === '1' || process.env.CF_PAGES === '1';
const explicitOptIn = process.env.GENERATE_BOOTSTRAP_PASSWORD === '1';
const hasEnvPassword = Boolean((process.env.ADMIN_PASSWORD || '').trim());

function writeModule(hashValue) {
  const literal = hashValue ? JSON.stringify(hashValue) : 'null';
  const content =
    '// Auto-updated at build time on Cloudflare Workers Builds (WORKERS_CI=1).\n' +
    '// Never commit a real password or hash here.\n' +
    `export const BUILD_BOOTSTRAP_ADMIN_PASSWORD_HASH: string | null = ${literal};\n`;
  fs.writeFileSync(outPath, content, 'utf8');
}

if (isPublicCi || hasEnvPassword || (!isCloudflareBuild && !explicitOptIn)) {
  if (!fs.existsSync(outPath)) {
    writeModule(null);
  }
  process.exit(0);
}

const password = `pp_init_${crypto.randomBytes(12).toString('hex')}`;
const iterations = 100_000;
const salt = crypto.randomBytes(16);
const derived = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');
const hash = `pbkdf2$${iterations}$${salt.toString('hex')}$${derived.toString('hex')}`;

writeModule(hash);

console.log('');
console.log('======================================================================');
console.log('[Pay Personal] MAT KHAU QUAN TRI KHOI TAO (chi dung cho lan deploy dau):');
console.log(`  ADMIN_PASSWORD = ${password}`);
console.log('Luu y: Neu D1 da co mat khau hoac ban da dat secret ADMIN_PASSWORD,');
console.log('mat khau nay se tu dong duoc bo qua. Hay doi mat khau sau khi dang nhap.');
console.log('======================================================================');
console.log('');
