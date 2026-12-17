import { describe, expect, it } from 'vitest';
import { parseWebhookPayload } from '../src/worker/pipeline';
import { formatTransactionAlertHtml } from '../src/worker/dispatcher';

describe('Cake shared-fund statement monitor webhook parser', () => {
  it('parses expense event with account_id, balance, tx_hash, counterparty and tx_timestamp', () => {
    const out = parseWebhookPayload(
      {
        event: 'new_transaction',
        timestamp: '2026-12-12T19:00:00.000Z',
        source: {
          id: 1,
          alias_name: 'Quy chung',
          encoded_id: 'sample_encoded_id_01',
          owner_name: 'NGUYEN VAN A',
          account_id: '99887766',
          balance: 15_250_000,
        },
        transaction: {
          tx_hash: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
          tx_type: 'expense',
          amount: -250_000,
          description: 'Tới TRAN THI B',
          detail: 'Chuyen khoan tu Cake',
          tx_time_str: '12/12/2026, 23:12',
          tx_timestamp: 1797091920,
        },
      },
      ['DH'],
    );

    expect(out.parsed.is_transaction).toBe(true);
    expect(out.parsed.bank_code).toBe('CAKE');
    expect(out.parsed.bank_name).toBe('CAKE');
    expect(out.parsed.transaction_type).toBe('debit');
    expect(out.parsed.amount).toBe(250_000);
    expect(out.parsed.account_number).toBe('99887766');
    expect(out.parsed.balance_after).toBe(15_250_000);
    expect(out.parsed.reference_code).toBe('abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890');
    expect(out.parsed.sender_name).toBe('TRAN THI B');
    expect(out.parsed.description).toBe('Chuyen khoan tu Cake · Tới TRAN THI B');
    expect(out.parsed.transaction_date).toBe('2026-12-12T16:12:00.000Z');
    expect(out.eventKey).toBe('cake:abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890');
    expect(out.sender).toBe('CAKE (Quy chung)');
  });

  it('parses income event, extracts order_id and falls back to tx_time_str when tx_timestamp is absent', () => {
    const out = parseWebhookPayload(
      {
        event: 'new_transaction',
        source: {
          id: 2,
          alias_name: 'Quy nhom',
          account_id: '11223344',
          balance: 20_000_000,
        },
        transaction: {
          tx_hash: 'hash_income_002',
          tx_type: 'income',
          amount: 500_000,
          description: 'Từ LE VAN C',
          detail: 'Thanh toan DH2048',
          tx_time_str: '13/12/2026, 08:30',
        },
      },
      ['DH'],
    );

    expect(out.parsed.is_transaction).toBe(true);
    expect(out.parsed.bank_code).toBe('CAKE');
    expect(out.parsed.transaction_type).toBe('credit');
    expect(out.parsed.amount).toBe(500_000);
    expect(out.parsed.order_id).toBe('DH2048');
    expect(out.parsed.sender_name).toBe('LE VAN C');
    expect(out.parsed.transaction_date).toBe('2026-12-13T08:30:00+07:00');
  });

  it('formats Telegram alert label as Người nhận for debit and Người gửi for credit', () => {
    const baseTx = {
      id: 2,
      bank_code: 'CAKE',
      bank_name: 'CAKE',
      amount: 15_000,
      order_id: null,
      reference_code: null,
      account_number: '84087775',
      sender_account: null,
      sender_bank: null,
      transaction_date: '2026-12-14T08:01:00+07:00',
      balance_after: null,
      description: 'Chuyen khoan tu Cake · Tới HKD BANH MY PHAP',
      raw_data: null,
      parse_method: 'json' as const,
      source_channel: 'webhook' as const,
      status: 'recorded' as const,
      created_at: '2026-12-14T08:02:45+07:00',
    };
    const debitHtml = formatTransactionAlertHtml({
      ...baseTx,
      transaction_type: 'debit',
      sender_name: 'HKD BANH MY PHAP',
    });
    expect(debitHtml).toContain('👤 Người nhận: HKD BANH MY PHAP');

    const creditHtml = formatTransactionAlertHtml({
      ...baseTx,
      transaction_type: 'credit',
      sender_name: 'LE VAN C',
    });
    expect(creditHtml).toContain('👤 Người gửi: LE VAN C');
  });
});
