export type MemberRole = 'admin' | 'member' | 'cashier';
export type LedgerVisibility = 'shared' | 'private';

export interface LedgerMemberRecord {
  id: number;
  display_name: string;
  role: MemberRole;
  telegram_user_id: string | null;
  telegram_username: string | null;
  staff_token: string | null;
  allowed_banks: string[];
  default_wallet_id: number | null;
  default_visibility: LedgerVisibility;
  can_record_cash: boolean;
  is_active: boolean;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface LedgerMemberActivitySummary {
  member_id: number;
  display_name: string;
  role: MemberRole;
  tx_count: number;
  shared_count: number;
  private_count: number;
  total_in: number;
  total_out: number;
}

export interface CreateLedgerMemberInput {
  display_name: string;
  role?: MemberRole;
  telegram_user_id?: string | null;
  telegram_username?: string | null;
  allowed_banks?: string[];
  default_wallet_id?: number | null;
  default_visibility?: LedgerVisibility;
  can_record_cash?: boolean;
  generate_staff_token?: boolean;
  is_active?: boolean;
  note?: string;
}

export interface UpdateLedgerMemberInput {
  display_name?: string;
  role?: MemberRole;
  telegram_user_id?: string | null;
  telegram_username?: string | null;
  allowed_banks?: string[];
  default_wallet_id?: number | null;
  default_visibility?: LedgerVisibility;
  can_record_cash?: boolean;
  is_active?: boolean;
  note?: string;
}

export function normalizeMemberRole(raw: unknown): MemberRole {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'admin' || s === 'cashier' || s === 'member') return s;
  return 'member';
}

export function normalizeLedgerVisibility(raw: unknown, fallback: LedgerVisibility = 'shared'): LedgerVisibility {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'private' || s === 'rieng' || s === 'riêng') return 'private';
  if (s === 'shared' || s === 'chung' || s === 'group') return 'shared';
  return fallback;
}

export function normalizeTelegramUserId(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (!/^\d{5,20}$/.test(s)) return null;
  return s;
}

/**
 * Extracts an explicit scope override keyword (shared vs private) from a Telegram command body.
 * Supports leading keywords or inline hashtags:
 * - Shared: `chung`, `shared`, `group`, `#chung`, `#shared`
 * - Private: `rieng`, `riêng`, `private`, `canhan`, `#rieng`, `#private`
 */
export function extractScopeOverrideFromText(input: string): {
  scope: LedgerVisibility | null;
  cleanedText: string;
} {
  const trimmed = String(input || '').trim();
  if (!trimmed) return { scope: null, cleanedText: '' };

  // 1. Check leading token: e.g. "chung 150k tien dien" or "rieng 50k cafe"
  const leadMatch = trimmed.match(/^(#?(?:chung|shared|group|rieng|riêng|private|canhan))\b\s*(.*)$/i);
  if (leadMatch) {
    const token = leadMatch[1].replace(/^#/, '').toLowerCase();
    const rest = (leadMatch[2] || '').trim();
    const scope: LedgerVisibility =
      token === 'chung' || token === 'shared' || token === 'group' ? 'shared' : 'private';
    return { scope, cleanedText: rest };
  }

  // 2. Check trailing or inline hashtag: e.g. "150k tien dien #chung" or "50k cafe #rieng"
  const hashMatch = trimmed.match(/(?:^|\s)(#(chung|shared|rieng|riêng|private))(?:\s|$)/i);
  if (hashMatch) {
    const token = hashMatch[2].toLowerCase();
    const scope: LedgerVisibility = token === 'chung' || token === 'shared' ? 'shared' : 'private';
    const cleaned = trimmed.replace(hashMatch[0], ' ').replace(/\s+/g, ' ').trim();
    return { scope, cleanedText: cleaned };
  }

  return { scope: null, cleanedText: trimmed };
}

/**
 * Determines the visibility, owner_member_id, and recorded_by metadata for a Telegram transaction.
 * - Group / supergroup chats default to `shared` (owner_member_id = null), always attributing `recordedBy`.
 * - Private DMs default to the member's `default_visibility` (usually `private`) with `owner_member_id = member.id`.
 * - Explicit scope overrides (`chung` / `rieng`) always take precedence (note: `private` requires a known member).
 */
export function resolveTelegramTransactionScope(args: {
  chatType: string;
  member?: Pick<LedgerMemberRecord, 'id' | 'display_name' | 'default_visibility'> | null;
  fallbackActorName?: string | null;
  explicitScope?: LedgerVisibility | null;
}): {
  visibility: LedgerVisibility;
  ownerMemberId: number | null;
  recordedByMemberId: number | null;
  recordedByName: string | null;
} {
  const isGroup = args.chatType === 'group' || args.chatType === 'supergroup';
  const member = args.member ?? null;
  const recordedByMemberId = member ? member.id : null;
  const recordedByName = member?.display_name || (args.fallbackActorName || '').trim() || null;

  let visibility: LedgerVisibility;
  if (args.explicitScope) {
    visibility = args.explicitScope;
  } else if (isGroup) {
    visibility = 'shared';
  } else if (member) {
    visibility = member.default_visibility || 'private';
  } else {
    // Legacy single-user mode (no member profile registered yet)
    visibility = 'shared';
  }

  // A private transaction must have an owner_member_id if a member is known;
  // if no member exists, fall back to shared so it is not orphaned.
  if (visibility === 'private' && !member) {
    visibility = 'shared';
  }

  const ownerMemberId = visibility === 'private' && member ? member.id : null;
  return {
    visibility,
    ownerMemberId,
    recordedByMemberId,
    recordedByName,
  };
}

/**
 * Checks whether a viewer in a given chat context is allowed to see a transaction.
 * - In group chats: ONLY `shared` transactions are visible (never leak `private` records).
 * - In DM / member view: `shared` transactions OR `private` transactions owned by that member.
 */
export function canMemberViewTransaction(
  tx: { visibility?: LedgerVisibility | string | null; owner_member_id?: number | null },
  context: { isGroupChat?: boolean; viewerMemberId?: number | null; isAdmin?: boolean },
): boolean {
  const vis = normalizeLedgerVisibility(tx.visibility, 'shared');
  if (context.isGroupChat) {
    return vis === 'shared';
  }
  if (vis === 'shared') return true;
  if (context.viewerMemberId && tx.owner_member_id === context.viewerMemberId) {
    return true;
  }
  if (context.isAdmin && !context.viewerMemberId) {
    return true;
  }
  return false;
}

export function memberRoleLabel(role: MemberRole): string {
  switch (role) {
    case 'admin':
      return 'Quản trị';
    case 'cashier':
      return 'Thu ngân';
    default:
      return 'Thành viên';
  }
}

export function visibilityLabel(vis: LedgerVisibility): string {
  return vis === 'private' ? '🔒 Riêng tư' : '🌐 Sổ chung';
}
