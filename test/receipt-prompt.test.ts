import { webcrypto } from 'node:crypto';
if (typeof globalThis.crypto === 'undefined') {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_RECEIPT_SCAN_PROMPT,
  MAX_RECEIPT_SCAN_PROMPT_LEN,
  resolveReceiptScanPrompt,
  sanitizeReceiptScanPrompt,
} from '../src/shared/receipt-prompt';
import { getSettings, invalidateSettingsCache, updateSettings } from '../src/worker/db';
import type { Env } from '../src/worker/env';
import { extractReceiptTransactionWithVision } from '../src/worker/vision';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function createSettingsMockD1(): D1Database {
  const store = new Map<string, string>();
  const makeStmt = (sql: string, bound: unknown[] = []) => {
    const stmt = {
      _isSelect: /^\s*SELECT\b/i.test(sql),
      bind: (...args: unknown[]) => makeStmt(sql, args),
      all: async () => {
        if (/SELECT\s+key,\s*value\s+FROM\s+settings/i.test(sql)) {
          return {
            results: Array.from(store.entries()).map(([key, value]) => ({ key, value })),
            success: true,
            meta: {},
          };
        }
        return { results: [], success: true, meta: {} };
      },
      first: async () => null,
      run: async () => {
        if (/INSERT\s+INTO\s+settings/i.test(sql) && bound.length >= 2) {
          store.set(String(bound[0]), String(bound[1]));
        }
        return { results: [], success: true, meta: {} };
      },
    };
    return stmt;
  };
  return {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: Array<{ all: () => Promise<unknown>; run: () => Promise<unknown>; _isSelect?: boolean }>) => Promise.all(stmts.map((s) => (s._isSelect ? s.all() : s.run()))),
  } as unknown as D1Database;
}

describe('Receipt scan AI prompt (Web & Telegram shared)', () => {
  it('sanitizes and resolves default vs custom prompt', () => {
    expect(sanitizeReceiptScanPrompt('')).toBe('');
    expect(sanitizeReceiptScanPrompt('   \n  ')).toBe('');
    expect(sanitizeReceiptScanPrompt(DEFAULT_RECEIPT_SCAN_PROMPT)).toBe('');
    expect(resolveReceiptScanPrompt('')).toBe(DEFAULT_RECEIPT_SCAN_PROMPT);
    expect(resolveReceiptScanPrompt(undefined)).toBe(DEFAULT_RECEIPT_SCAN_PROMPT);

    const custom = 'Extract receipt JSON.\r\nAlways set currency VND.\u0000';
    expect(sanitizeReceiptScanPrompt(custom)).toBe('Extract receipt JSON.\nAlways set currency VND.');
    expect(resolveReceiptScanPrompt(custom)).toBe('Extract receipt JSON.\nAlways set currency VND.');

    const oversized = 'A'.repeat(MAX_RECEIPT_SCAN_PROMPT_LEN + 250);
    expect(sanitizeReceiptScanPrompt(oversized).length).toBe(MAX_RECEIPT_SCAN_PROMPT_LEN);
  });

  it('persists custom ai_receipt_prompt in D1 settings and resets to default', async () => {
    const db = createSettingsMockD1();
    invalidateSettingsCache(db);
    const env = { DB: db } as unknown as Env;

    const initial = await getSettings(db, env);
    expect(initial.ai_receipt_prompt).toBe('');

    const customPrompt =
      'Extract Vietnamese receipt JSON only: {"is_receipt":boolean,"amount":number|null,"transaction_type":"debit"|"credit","description":string|null,"bank_name":string|null,"reference_code":string|null,"transaction_date":string|null,"merchant_or_counterparty":string|null,"confidence":0-1}. Prioritize Grab and ShopeePay receipts as debit.';
    const updated = await updateSettings(db, { ai_receipt_prompt: customPrompt }, env);
    expect(updated.ai_receipt_prompt).toBe(customPrompt);

    invalidateSettingsCache(db);
    const reloaded = await getSettings(db, env);
    expect(reloaded.ai_receipt_prompt).toBe(customPrompt);

    const reset = await updateSettings(db, { ai_receipt_prompt: DEFAULT_RECEIPT_SCAN_PROMPT }, env);
    expect(reset.ai_receipt_prompt).toBe('');

    await expect(
      updateSettings(db, { ai_receipt_prompt: 123 as unknown as string }, env),
    ).rejects.toThrow(/Prompt/i);
  });

  it('passes custom prompt to extractReceiptTransactionWithVision and falls back to default', async () => {
    const seenPrompts: string[] = [];
    const mockAi = {
      run: vi.fn(async (_model: string, input: { messages?: Array<{ role: string; content: unknown }> }) => {
        const sys = input.messages?.find((m) => m.role === 'system');
        seenPrompts.push(String(sys?.content || ''));
        return {
          response: JSON.stringify({
            is_receipt: true,
            amount: 55000,
            transaction_type: 'debit',
            description: 'Coffee shop bill',
            bank_name: 'Vietcombank',
            reference_code: 'FT123456',
            transaction_date: '2026-12-14T08:00:00Z',
            merchant_or_counterparty: 'Demo Coffee',
            confidence: 0.94,
          }),
        };
      }),
    };

    const customPrompt = 'Custom receipt extractor prompt JSON only.';
    const db = createSettingsMockD1();
    const env = { DB: db } as unknown as Env;

    const defaultSettings = await getSettings(db, env);
    const resDefault = await extractReceiptTransactionWithVision({
      ai: mockAi,
      settings: defaultSettings,
      imageDataUrl: TINY_PNG_DATA_URL,
    });
    expect(resDefault.is_receipt).toBe(true);
    expect(resDefault.amount).toBe(55000);
    expect(seenPrompts[0]).toBe(DEFAULT_RECEIPT_SCAN_PROMPT);

    const customSettings = await updateSettings(db, { ai_receipt_prompt: customPrompt }, env);
    const resCustom = await extractReceiptTransactionWithVision({
      ai: mockAi,
      settings: customSettings,
      imageDataUrl: TINY_PNG_DATA_URL,
    });
    expect(resCustom.is_receipt).toBe(true);
    expect(seenPrompts[1]).toBe(customPrompt);
  });

  it('replaces generic placeholder descriptions like "Store bill" with merchant_or_counterparty', async () => {
    const mockAi = {
      run: vi.fn(async () => ({
        response: JSON.stringify({
          is_receipt: true,
          amount: 280000,
          transaction_type: 'debit',
          description: 'Store bill',
          bank_name: 'BIDV',
          reference_code: '#345EV',
          transaction_date: '2026-12-14T01:26:00+07:00',
          merchant_or_counterparty: 'Mischief and Mayhem Burgers',
          confidence: 0.92,
        }),
      })),
    };
    const res = await extractReceiptTransactionWithVision({
      ai: mockAi,
      imageDataUrl: TINY_PNG_DATA_URL,
    });
    expect(res.description).toBe('Mischief and Mayhem Burgers');
    expect(res.merchant_or_counterparty).toBe('Mischief and Mayhem Burgers');
  });
});
