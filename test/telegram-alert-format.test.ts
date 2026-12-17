import { describe, expect, it } from 'vitest';
import type { BankAccountRecord, TransactionRecord } from '../src/shared/types';
import { formatTransactionAlertHtml, type TransactionChannelContext } from '../src/worker/dispatcher';
import { buildTransactionInlineKeyboard, sanitizeTelegramReplyMarkupForChat } from '../src/worker/dispatcher';

function makeTx(partial: Partial<TransactionRecord>): TransactionRecord {
  return {
    id: 101,
    order_id: null,
    reference_code: null,
    amount: 250_000,
    bank_code: 'BANK_A',
    bank_name: 'Demo Bank',
    account_number: '0000123456',
    sender_name: null,
    transaction_type: 'debit',
    transaction_date: '2026-12-12T10:00:00.000Z',
    description: 'Thanh toan don hang',
    balance_after: null,
    source: 'email',
    webhook_status: 'no_endpoint',
    exclude_from_report: false,
    created_at: '2026-12-12T10:00:00.000Z',
    ...partial,
  };
}

const sampleCtx: TransactionChannelContext = {
  accounts: [
    {
      id: 1,
      bank_code: 'BANK_A',
      bank_name: 'Demo Bank',
      account_number: '0000123456',
      account_holder: 'NGUYEN VAN A',
      default_prefix: 'DH',
      aliases: [],
      account_type: 'bank',
      is_default: true,
      created_at: '2026-12-01T00:00:00.000Z',
    } as BankAccountRecord,
    {
      id: 2,
      bank_code: 'BANK_B',
      bank_name: 'Credit Bank',
      account_number: '9999',
      account_holder: 'NGUYEN VAN A',
      default_prefix: 'DH',
      aliases: [],
      account_type: 'credit_card',
      is_default: false,
      created_at: '2026-12-01T00:00:00.000Z',
    } as BankAccountRecord,
  ],
  wallets: [
    { id: 10, name: 'Vi dien tu A', wallet_type: 'ewallet', provider_code: 'EWALLET_A' },
    { id: 11, name: 'Tien mat ca nhan', wallet_type: 'cash', provider_code: 'CASH' },
  ],
};

describe('formatTransactionAlertHtml channel labels', () => {
  it('labels credit card transactions distinctly from bank accounts', () => {
    const html = formatTransactionAlertHtml(
      makeTx({
        bank_code: 'BANK_B',
        bank_name: 'Credit Bank',
        account_number: '9999',
        description: 'Chi tieu cua hang',
      }),
      sampleCtx,
    );
    expect(html).toContain('💳 Thẻ tín dụng');
    expect(html).toContain('💳 Thẻ tín dụng: <code>*9999</code>');
    expect(html).not.toContain('🏦 Tài khoản NH');
  });

  it('labels regular bank accounts clearly', () => {
    const html = formatTransactionAlertHtml(makeTx({}), sampleCtx);
    expect(html).toContain('🏦 Tài khoản NH');
    expect(html).toContain('🏦 Tài khoản NH: <code>0000123456</code>');
  });

  it('labels e-wallets and cash wallets clearly when wallet_id is linked', () => {
    const ewalletHtml = formatTransactionAlertHtml(
      makeTx({ wallet_id: 10, bank_code: 'EWALLET_A', bank_name: 'Vi dien tu A', account_number: null }),
      sampleCtx,
    );
    expect(ewalletHtml).toContain('📱 Ví điện tử');
    expect(ewalletHtml).toContain('📱 Ví điện tử: <b>Vi dien tu A</b>');

    const cashHtml = formatTransactionAlertHtml(
      makeTx({ wallet_id: 11, bank_code: 'CASH', bank_name: 'Tien mat', account_number: null }),
      sampleCtx,
    );
    expect(cashHtml).toContain('👛 Ví tiền mặt');
    expect(cashHtml).toContain('👛 Ví: <b>Tien mat ca nhan</b>');
  });

  it('labels debt and savings transactions distinctly', () => {
    const debtHtml = formatTransactionAlertHtml(
      makeTx({ source: 'debt', bank_code: 'CASH', bank_name: 'Sổ Vay/Nợ', account_number: null }),
      sampleCtx,
    );
    expect(debtHtml).toContain('📒 Vay / Nợ');

    const savingsHtml = formatTransactionAlertHtml(
      makeTx({ bank_code: 'SAVINGS', bank_name: 'Sổ tiết kiệm', account_number: 'STK01' }),
      sampleCtx,
    );
    expect(savingsHtml).toContain('🐷 Sổ tiết kiệm');
  });
});

describe('sanitizeTelegramReplyMarkupForChat', () => {
  it('converts web_app inline buttons to url buttons in group/supergroup chats while keeping web_app in private DMs', () => {
    const markup = {
      inline_keyboard: [
        [
          { text: '🔄 Làm mới', callback_data: 'fin:portfolio' },
          { text: '🌐 Mở Web', web_app: { url: 'https://example.com/#dashboard' } },
        ],
      ],
    };

    const groupMarkup = sanitizeTelegramReplyMarkupForChat('-100999888777', markup) as {
      inline_keyboard: Array<Array<Record<string, unknown>>>;
    };
    expect(groupMarkup.inline_keyboard[0][0]).toEqual({ text: '🔄 Làm mới', callback_data: 'fin:portfolio' });
    expect(groupMarkup.inline_keyboard[0][1]).toEqual({ text: '🌐 Mở Web', url: 'https://example.com/#dashboard' });
    expect(groupMarkup.inline_keyboard[0][1]).not.toHaveProperty('web_app');

    const dmMarkup = sanitizeTelegramReplyMarkupForChat('123456789', markup) as {
      inline_keyboard: Array<Array<Record<string, unknown>>>;
    };
    expect(dmMarkup.inline_keyboard[0][1]).toEqual({
      text: '🌐 Mở Web',
      web_app: { url: 'https://example.com/#dashboard' },
    });
  });
});

describe('transaction note display and inline keyboard', () => {
  it('renders separate note while keeping original payment description intact', () => {
    const tx = makeTx({
      id: 88,
      description: 'BANK_A thanh toan don hang #1001',
      note: 'Mua do gia dung thang 12',
    });
    const html = formatTransactionAlertHtml(tx);
    expect(html).toContain('📝 Nội dung: BANK_A thanh toan don hang #1001');
    expect(html).toContain('🗒️ Ghi chú: Mua do gia dung thang 12');

    const kbd = buildTransactionInlineKeyboard(tx, []);
    const flatButtons = kbd.inline_keyboard.flat();
    expect(flatButtons.some((b) => b.callback_data === 'tx:noteprompt:88' && b.text === '🗒️ Sửa ghi chú')).toBe(true);
  });
});
