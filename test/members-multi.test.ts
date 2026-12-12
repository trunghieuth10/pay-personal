import { describe, expect, it } from 'vitest';
import {
  canMemberViewTransaction,
  extractScopeOverrideFromText,
  resolveTelegramTransactionScope,
  type LedgerMemberRecord,
} from '../src/shared/members';
import {
  formatTransactionAlertHtml,
  resolveTelegramTargetChatIds,
} from '../src/worker/dispatcher';
import type { AppSettings, TransactionRecord } from '../src/shared/types';

function makeMember(overrides: Partial<LedgerMemberRecord> = {}): LedgerMemberRecord {
  return {
    id: 1,
    display_name: 'Member A',
    role: 'member',
    telegram_user_id: '111111111',
    telegram_username: 'member_a',
    staff_token: null,
    allowed_banks: [],
    default_wallet_id: null,
    default_visibility: 'private',
    can_record_cash: false,
    is_active: true,
    note: '',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeTx(overrides: Partial<TransactionRecord> = {}): TransactionRecord {
  return {
    id: 50,
    order_id: null,
    reference_code: null,
    amount: 150000,
    bank_code: 'CASH',
    bank_name: 'Tiền mặt',
    account_number: null,
    sender_name: null,
    transaction_type: 'debit',
    transaction_date: '2026-01-01T09:00:00.000Z',
    description: 'Chi tiêu mẫu',
    balance_after: null,
    source: 'telegram',
    webhook_status: 'no_endpoint',
    exclude_from_report: false,
    wallet_id: null,
    visibility: 'shared',
    owner_member_id: null,
    recorded_by_member_id: null,
    recorded_by_name: null,
    raw_data: null,
    created_at: '2026-01-01T09:00:00.000Z',
    ...overrides,
  };
}

describe('multi-user & multi-cashier shared/private scope', () => {
  it('extracts explicit shared/private overrides from leading keywords and hashtags', () => {
    expect(extractScopeOverrideFromText('chung 150k tien dien')).toEqual({
      scope: 'shared',
      cleanedText: '150k tien dien',
    });
    expect(extractScopeOverrideFromText('50k cafe #rieng')).toEqual({
      scope: 'private',
      cleanedText: '50k cafe',
    });
    expect(extractScopeOverrideFromText('#shared 200k mua do')).toEqual({
      scope: 'shared',
      cleanedText: '200k mua do',
    });
    expect(extractScopeOverrideFromText('an trua 45k')).toEqual({
      scope: null,
      cleanedText: 'an trua 45k',
    });
  });

  it('resolves Group chats to shared and DM chats to member default visibility with attribution', () => {
    const memberA = makeMember({ id: 7, display_name: 'Member A', default_visibility: 'private' });

    const groupScope = resolveTelegramTransactionScope({
      chatType: 'supergroup',
      member: memberA,
    });
    expect(groupScope).toEqual({
      visibility: 'shared',
      ownerMemberId: null,
      recordedByMemberId: 7,
      recordedByName: 'Member A',
    });

    const dmScope = resolveTelegramTransactionScope({
      chatType: 'private',
      member: memberA,
    });
    expect(dmScope).toEqual({
      visibility: 'private',
      ownerMemberId: 7,
      recordedByMemberId: 7,
      recordedByName: 'Member A',
    });

    const dmSharedOverride = resolveTelegramTransactionScope({
      chatType: 'private',
      member: memberA,
      explicitScope: 'shared',
    });
    expect(dmSharedOverride).toEqual({
      visibility: 'shared',
      ownerMemberId: null,
      recordedByMemberId: 7,
      recordedByName: 'Member A',
    });
  });

  it('enforces privacy boundaries between group chat and individual DMs', () => {
    const sharedTx = { visibility: 'shared' as const, owner_member_id: null };
    const privateATx = { visibility: 'private' as const, owner_member_id: 1 };
    const privateBTx = { visibility: 'private' as const, owner_member_id: 2 };

    // Group chat never sees private transactions
    expect(canMemberViewTransaction(sharedTx, { isGroupChat: true })).toBe(true);
    expect(canMemberViewTransaction(privateATx, { isGroupChat: true })).toBe(false);

    // Member A sees shared + own private, never Member B's private
    expect(canMemberViewTransaction(sharedTx, { viewerMemberId: 1 })).toBe(true);
    expect(canMemberViewTransaction(privateATx, { viewerMemberId: 1 })).toBe(true);
    expect(canMemberViewTransaction(privateBTx, { viewerMemberId: 1 })).toBe(false);
  });

  it('routes private transaction alerts ONLY to owner DM and never leaks to group chat', () => {
    const settings = {
      telegram_chat_id: '-100999888777',
      telegram_hidden_chat_id: '',
      telegram_hidden_mode: 'same',
    } as AppSettings;

    const memberA = makeMember({ id: 1, display_name: 'Member A', telegram_user_id: '111111111' });
    const memberNoTg = makeMember({ id: 2, display_name: 'Cashier B', telegram_user_id: null });

    const privateTx = makeTx({ visibility: 'private', owner_member_id: 1, recorded_by_name: 'Member A' });
    expect(resolveTelegramTargetChatIds(settings, privateTx, { members: [memberA, memberNoTg] })).toEqual([
      '111111111',
    ]);

    // Fail-safe: if private owner has no Telegram ID, return [] rather than leaking to group
    const orphanPrivateTx = makeTx({ visibility: 'private', owner_member_id: 2 });
    expect(resolveTelegramTargetChatIds(settings, orphanPrivateTx, { members: [memberA, memberNoTg] })).toEqual([]);

    // Shared tx routes to group as normal
    const sharedTx = makeTx({ visibility: 'shared', recorded_by_name: 'Cashier B' });
    expect(resolveTelegramTargetChatIds(settings, sharedTx, { members: [memberA, memberNoTg] })).toEqual([
      '-100999888777',
    ]);

    const html = formatTransactionAlertHtml(privateTx);
    expect(html).toContain('🧑‍💼 Người ghi: <b>Member A</b>');
    expect(html).toContain('🔒 Phạm vi: <b>Sổ riêng tư</b>');
  });
});
