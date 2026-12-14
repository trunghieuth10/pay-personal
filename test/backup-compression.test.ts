import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index';
import type { Env } from '../src/worker/env';
import { gzipCompress, gzipDecompressText, isGzipBytes } from '../src/shared/backup-compression';
import { decryptBackupPayload, encryptBackupPayload } from '../src/shared/backup-crypto';
import { parseSqlBackupToPayload, serializeBackupToSql } from '../src/shared/sql-backup';
import type { FullBackupPayload } from '../src/shared/types';
import { createMemoryD1 } from './helpers/d1-sqlite';

function makeSampleBackup(): FullBackupPayload {
  const transactions = Array.from({ length: 40 }, (_, i) => ({
    id: i + 1,
    tx_code: `TX_${String(i + 1).padStart(4, '0')}`,
    amount: 150_000 + i * 1000,
    bank_code: 'VCB',
    bank_name: 'Vietcombank',
    account_number: '0000123456',
    sender_name: `Khach hang ${i + 1}`,
    transaction_type: 'credit',
    transaction_date: '2026-12-14T02:00:00Z',
    description: `Thanh toan don hang DH${1000 + i} qua chuyen khoan ngan hang`,
    created_at: '2026-12-14T02:00:00Z',
  }));
  return {
    format: 'pay-personal-backup',
    version: 1,
    exported_at: '2026-12-14T02:00:00Z',
    include_secrets: false,
    counts: { transactions: transactions.length },
    tables: {
      transactions,
      settings: [{ key: 'shop_name', value: 'Demo Shop', updated_at: '2026-12-14T02:00:00Z' }],
    },
  };
}

function createR2Mock() {
  const store = new Map<string, { body: Uint8Array; contentType: string; uploaded: Date }>();
  return {
    store,
    bucket: {
      async put(key: string, value: string | Uint8Array | ArrayBuffer, opts?: { httpMetadata?: { contentType?: string } }) {
        const bytes =
          typeof value === 'string'
            ? new TextEncoder().encode(value)
            : value instanceof Uint8Array
              ? value
              : new Uint8Array(value);
        store.set(key, {
          body: bytes,
          contentType: opts?.httpMetadata?.contentType || 'application/octet-stream',
          uploaded: new Date(),
        });
      },
      async get(key: string) {
        const item = store.get(key);
        if (!item) return null;
        return {
          key,
          size: item.body.byteLength,
          async text() {
            return new TextDecoder().decode(item.body);
          },
          async arrayBuffer() {
            return item.body.buffer.slice(item.body.byteOffset, item.body.byteOffset + item.body.byteLength);
          },
        };
      },
      async list(opts?: { prefix?: string }) {
        const objects = Array.from(store.entries())
          .filter(([k]) => !opts?.prefix || k.startsWith(opts.prefix))
          .map(([key, v]) => ({ key, size: v.body.byteLength, uploaded: v.uploaded }));
        return { objects };
      },
      async delete(keys: string | string[]) {
        const arr = Array.isArray(keys) ? keys : [keys];
        for (const k of arr) store.delete(k);
      },
    },
  };
}

async function loginCookie(env: Env): Promise<string> {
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
  const setCookie = res.headers.get('set-cookie') || '';
  const m = setCookie.match(/pp_session=([^;]+)/);
  if (!m) throw new Error('Missing pp_session');
  return `pp_session=${decodeURIComponent(m[1])}`;
}

describe('SQL & Gzip Backup Compression', () => {
  it('compresses SQL backup with Gzip (reducing size significantly) and restores identically', async () => {
    const sample = makeSampleBackup();
    const sqlText = serializeBackupToSql(sample);
    const rawBytes = new TextEncoder().encode(sqlText);
    const gzBytes = await gzipCompress(sqlText);

    expect(isGzipBytes(gzBytes)).toBe(true);
    expect(gzBytes.byteLength).toBeLessThan(rawBytes.byteLength * 0.45);

    const decodedSql = await gzipDecompressText(gzBytes);
    expect(decodedSql).toBe(sqlText);
    const restored = parseSqlBackupToPayload(decodedSql);
    expect(restored.tables.transactions).toHaveLength(40);
  });

  it('compresses payload before AES-256-GCM encryption and decrypts cleanly', async () => {
    const sample = makeSampleBackup();
    const encryptedCompressed = await encryptBackupPayload(sample, 'StrongPass_2026!', { compress: true });
    const encryptedUncompressed = await encryptBackupPayload(sample, 'StrongPass_2026!', { compress: false });

    expect(encryptedCompressed.ciphertext.length).toBeLessThan(encryptedUncompressed.ciphertext.length * 0.5);
    const decrypted = await decryptBackupPayload(encryptedCompressed, 'StrongPass_2026!');
    expect(decrypted.tables.transactions).toHaveLength(40);
  });

  it('exports .sql.gz via GET /api/backup?format=sql&compress=1 and supports R2 .sql.gz upload & restore', async () => {
    const r2 = createR2Mock();
    const env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'TestAdminPassword_2026!',
      SESSION_SECRET: 'test-session-secret-0123456789abcdef',
      BACKUP_BUCKET: r2.bucket,
    } as unknown as Env;

    const cookie = await loginCookie(env);

    // 1. Export .sql.gz
    const exportRes = await worker.fetch(
      new Request('https://pay.example.com/api/backup?format=sql&compress=1', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('content-type')).toBe('application/gzip');
    expect(exportRes.headers.get('content-disposition')).toContain('.sql.gz');

    const gzBuf = new Uint8Array(await exportRes.arrayBuffer());
    expect(isGzipBytes(gzBuf)).toBe(true);
    const sqlText = await gzipDecompressText(gzBuf);
    expect(sqlText).toContain('pay-personal SQL Backup');

    // 2. Upload .sql.gz to R2
    const upRes = await worker.fetch(
      new Request('https://pay.example.com/api/backup/r2/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ format: 'sql', compress: true, include_secrets: false }),
      }),
      env,
    );
    expect(upRes.status).toBe(200);
    const upBody = (await upRes.json()) as { ok: boolean; data: { key: string; size: number } };
    expect(upBody.ok).toBe(true);
    expect(upBody.data.key.endsWith('.sql.gz')).toBe(true);

    // 3. Restore from .sql.gz on R2
    const restoreRes = await worker.fetch(
      new Request('https://pay.example.com/api/backup/r2/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: 'https://pay.example.com',
        },
        body: JSON.stringify({ key: upBody.data.key }),
      }),
      env,
    );
    expect(restoreRes.status).toBe(200);
    const restoreBody = (await restoreRes.json()) as { ok: boolean };
    expect(restoreBody.ok).toBe(true);
  });
});
