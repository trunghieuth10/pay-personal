import { webcrypto } from 'node:crypto';
if (typeof globalThis.crypto === 'undefined') {
  (globalThis as unknown as { crypto: Crypto }).crypto = webcrypto as unknown as Crypto;
}
import { describe, expect, it } from 'vitest';
import { formatTransactionCode, formatVietnamDdMmYy, generateDisplayCode } from '../src/shared/display-code';
import { formatBillCode } from '../src/shared/catalog';
import { computeEventKey } from '../src/worker/pipeline';
import type { ParsedTransactionResult } from '../src/shared/types';

describe('DDMMYY display codes', () => {
  it('formats date as DDMMYY in Vietnam timezone', () => {
    // 2026-12-12T17:30:00Z = 2026-12-13 00:30:00 +07:00
    expect(formatVietnamDdMmYy('2026-12-12T17:30:00.000Z')).toBe('131226');
    expect(formatVietnamDdMmYy('2026-01-05T08:00:00.000Z')).toBe('050126');
  });

  it('generates gap-free DDMMYY-prefixed transaction codes', () => {
    const code = generateDisplayCode('GD', '2026-12-13T01:00:00.000Z');
    expect(code).toMatch(/^GD131226-[23456789A-HJ-NP-Z]{4}$/);
  });

  it('preserves stored tx_code and derives stable DDMMYY fallback for legacy records', () => {
    expect(formatTransactionCode({ id: 26, tx_code: 'GD131226-K7M4' })).toBe('GD131226-K7M4');
    const fallbackA = formatTransactionCode({ id: 26, transaction_date: '2026-12-13T01:00:00.000Z' });
    const fallbackB = formatTransactionCode({ id: 26, transaction_date: '2026-12-13T01:00:00.000Z' });
    expect(fallbackA).toBe(fallbackB);
    expect(fallbackA).toMatch(/^GD131226-[23456789A-HJ-NP-Z]{4}$/);
  });

  it('uses DDMMYY in formatBillCode date_random mode', () => {
    const code = formatBillCode('HD', 'date_random', 1, new Date('2026-12-13T01:00:00.000Z'));
    expect(code).toMatch(/^HD131226\d{3}$/);
  });
});

describe('computeEventKey dedupe precision', () => {
  const baseParsed: ParsedTransactionResult = {
    is_transaction: true,
    bank_code: 'VCB',
    bank_name: 'Vietcombank',
    account_number: '1234567890',
    transaction_type: 'debit',
    amount: 50000,
    order_id: null,
    reference_code: null,
    sender_name: null,
    transaction_date: '2026-12-13T01:10:00.000Z',
    balance_after: null,
    description: 'Thanh toan cafe',
    raw_fields: {},
  };

  it('produces distinct keys for different post-transaction balances in the same minute', async () => {
    const k1 = await computeEventKey('webhook', '', { ...baseParsed, balance_after: 1000000 });
    const k2 = await computeEventKey('webhook', '', { ...baseParsed, balance_after: 950000 });
    expect(k1).not.toBe(k2);
  });

  it('produces distinct keys for different descriptions when no ref or balance exists', async () => {
    const k1 = await computeEventKey('webhook', '', { ...baseParsed, description: 'Thanh toan don A' });
    const k2 = await computeEventKey('webhook', '', { ...baseParsed, description: 'Thanh toan don B' });
    expect(k1).not.toBe(k2);
  });
});
