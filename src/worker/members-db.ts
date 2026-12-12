import {
  type CreateLedgerMemberInput,
  type LedgerMemberActivitySummary,
  type LedgerMemberRecord,
  type UpdateLedgerMemberInput,
  normalizeLedgerVisibility,
  normalizeMemberRole,
  normalizeTelegramUserId,
} from '../shared/members';
import { generateRandomSecret } from './crypto';
import { ensureSchema } from './db';

function parseBanks(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((b) => String(b).trim().toUpperCase()).filter(Boolean);
  } catch {
    return [];
  }
}

function mapMemberRow(row: Record<string, unknown>): LedgerMemberRecord {
  return {
    id: Number(row.id),
    display_name: String(row.display_name || ''),
    role: normalizeMemberRole(row.role),
    telegram_user_id: row.telegram_user_id ? String(row.telegram_user_id) : null,
    telegram_username: row.telegram_username ? String(row.telegram_username) : null,
    staff_token: row.staff_token ? String(row.staff_token) : null,
    allowed_banks: parseBanks(row.allowed_banks_json),
    default_wallet_id:
      row.default_wallet_id !== null && row.default_wallet_id !== undefined
        ? Number(row.default_wallet_id)
        : null,
    default_visibility: normalizeLedgerVisibility(row.default_visibility, 'private'),
    can_record_cash: Boolean(row.can_record_cash),
    is_active: Boolean(row.is_active),
    note: String(row.note || ''),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export async function listLedgerMembers(db: D1Database): Promise<LedgerMemberRecord[]> {
  await ensureSchema(db);
  const res = await db
    .prepare(
      `SELECT id, display_name, role, telegram_user_id, telegram_username, staff_token,
              allowed_banks_json, default_wallet_id, default_visibility, can_record_cash,
              is_active, note, created_at, updated_at
       FROM ledger_members
       ORDER BY is_active DESC, role ASC, id ASC`,
    )
    .all();
  return (res.results || []).map((r) => mapMemberRow(r as Record<string, unknown>));
}

export async function getLedgerMemberById(
  db: D1Database,
  id: number,
): Promise<LedgerMemberRecord | null> {
  await ensureSchema(db);
  const row = await db
    .prepare(
      `SELECT id, display_name, role, telegram_user_id, telegram_username, staff_token,
              allowed_banks_json, default_wallet_id, default_visibility, can_record_cash,
              is_active, note, created_at, updated_at
       FROM ledger_members WHERE id = ? LIMIT 1`,
    )
    .bind(id)
    .first();
  return row ? mapMemberRow(row as Record<string, unknown>) : null;
}

export async function findLedgerMemberByTelegramUserId(
  db: D1Database,
  telegramUserId: string,
): Promise<LedgerMemberRecord | null> {
  const cleanId = normalizeTelegramUserId(telegramUserId);
  if (!cleanId) return null;
  await ensureSchema(db);
  const row = await db
    .prepare(
      `SELECT id, display_name, role, telegram_user_id, telegram_username, staff_token,
              allowed_banks_json, default_wallet_id, default_visibility, can_record_cash,
              is_active, note, created_at, updated_at
       FROM ledger_members
       WHERE telegram_user_id = ? AND is_active = 1
       LIMIT 1`,
    )
    .bind(cleanId)
    .first();
  return row ? mapMemberRow(row as Record<string, unknown>) : null;
}

export async function findLedgerMemberByStaffToken(
  db: D1Database,
  token: string,
): Promise<LedgerMemberRecord | null> {
  const clean = String(token || '').trim();
  if (clean.length < 16) return null;
  await ensureSchema(db);
  const row = await db
    .prepare(
      `SELECT id, display_name, role, telegram_user_id, telegram_username, staff_token,
              allowed_banks_json, default_wallet_id, default_visibility, can_record_cash,
              is_active, note, created_at, updated_at
       FROM ledger_members
       WHERE staff_token = ? AND is_active = 1
       LIMIT 1`,
    )
    .bind(clean)
    .first();
  return row ? mapMemberRow(row as Record<string, unknown>) : null;
}

export async function createLedgerMember(
  db: D1Database,
  input: CreateLedgerMemberInput,
): Promise<LedgerMemberRecord> {
  await ensureSchema(db);
  const displayName = String(input.display_name || '').trim().slice(0, 80);
  if (!displayName) {
    throw new Error('Tên thành viên / nhân viên không được để trống');
  }

  const role = normalizeMemberRole(input.role);
  const tgId = normalizeTelegramUserId(input.telegram_user_id);
  const tgUser = input.telegram_username
    ? String(input.telegram_username).trim().replace(/^@+/, '').slice(0, 64)
    : null;
  const banks = Array.isArray(input.allowed_banks)
    ? input.allowed_banks.map((b) => String(b).trim().toUpperCase()).filter(Boolean)
    : [];
  const defaultWalletId =
    input.default_wallet_id !== undefined && input.default_wallet_id !== null && Number.isFinite(Number(input.default_wallet_id))
      ? Number(input.default_wallet_id)
      : null;
  const defaultVisibility = normalizeLedgerVisibility(
    input.default_visibility,
    role === 'cashier' ? 'shared' : 'private',
  );
  const canRecordCash = input.can_record_cash !== undefined ? Boolean(input.can_record_cash) : role === 'cashier';
  const shouldGenerateToken =
    input.generate_staff_token !== undefined ? Boolean(input.generate_staff_token) : role === 'cashier';
  const staffToken = shouldGenerateToken ? generateRandomSecret('stf_', 16) : null;
  const isActive = input.is_active !== undefined ? Boolean(input.is_active) : true;
  const note = String(input.note || '').trim().slice(0, 300);

  if (tgId) {
    const dup = await db
      .prepare('SELECT id FROM ledger_members WHERE telegram_user_id = ? LIMIT 1')
      .bind(tgId)
      .first();
    if (dup) {
      throw new Error('Telegram User ID này đã được gán cho một thành viên khác');
    }
  }

  const nowIso = new Date().toISOString();
  const inserted = await db
    .prepare(
      `INSERT INTO ledger_members
        (display_name, role, telegram_user_id, telegram_username, staff_token,
         allowed_banks_json, default_wallet_id, default_visibility, can_record_cash,
         is_active, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      displayName,
      role,
      tgId,
      tgUser,
      staffToken,
      JSON.stringify(banks),
      defaultWalletId,
      defaultVisibility,
      canRecordCash ? 1 : 0,
      isActive ? 1 : 0,
      note,
      nowIso,
      nowIso,
    )
    .run();

  const newId = Number(inserted.meta.last_row_id);
  const created = await getLedgerMemberById(db, newId);
  if (!created) throw new Error('Không thể đọc lại thành viên vừa tạo');
  return created;
}

export async function updateLedgerMember(
  db: D1Database,
  id: number,
  patch: UpdateLedgerMemberInput,
): Promise<LedgerMemberRecord | null> {
  await ensureSchema(db);
  const existing = await getLedgerMemberById(db, id);
  if (!existing) return null;

  const displayName =
    patch.display_name !== undefined
      ? String(patch.display_name).trim().slice(0, 80)
      : existing.display_name;
  if (!displayName) {
    throw new Error('Tên thành viên / nhân viên không được để trống');
  }

  const role = patch.role !== undefined ? normalizeMemberRole(patch.role) : existing.role;
  const tgId =
    patch.telegram_user_id !== undefined
      ? normalizeTelegramUserId(patch.telegram_user_id)
      : existing.telegram_user_id;
  const tgUser =
    patch.telegram_username !== undefined
      ? patch.telegram_username
        ? String(patch.telegram_username).trim().replace(/^@+/, '').slice(0, 64)
        : null
      : existing.telegram_username;
  const banks =
    patch.allowed_banks !== undefined
      ? patch.allowed_banks.map((b) => String(b).trim().toUpperCase()).filter(Boolean)
      : existing.allowed_banks;
  const defaultWalletId =
    patch.default_wallet_id !== undefined
      ? patch.default_wallet_id !== null && Number.isFinite(Number(patch.default_wallet_id))
        ? Number(patch.default_wallet_id)
        : null
      : existing.default_wallet_id;
  const defaultVisibility =
    patch.default_visibility !== undefined
      ? normalizeLedgerVisibility(patch.default_visibility, existing.default_visibility)
      : existing.default_visibility;
  const canRecordCash =
    patch.can_record_cash !== undefined ? Boolean(patch.can_record_cash) : existing.can_record_cash;
  const isActive = patch.is_active !== undefined ? Boolean(patch.is_active) : existing.is_active;
  const note = patch.note !== undefined ? String(patch.note).trim().slice(0, 300) : existing.note;

  if (tgId && tgId !== existing.telegram_user_id) {
    const dup = await db
      .prepare('SELECT id FROM ledger_members WHERE telegram_user_id = ? AND id != ? LIMIT 1')
      .bind(tgId, id)
      .first();
    if (dup) {
      throw new Error('Telegram User ID này đã được gán cho một thành viên khác');
    }
  }

  // Auto-issue a staff token if upgraded to cashier and none existed yet
  const staffToken = existing.staff_token || (role === 'cashier' ? generateRandomSecret('stf_', 16) : null);

  await db
    .prepare(
      `UPDATE ledger_members
       SET display_name = ?, role = ?, telegram_user_id = ?, telegram_username = ?, staff_token = ?,
           allowed_banks_json = ?, default_wallet_id = ?, default_visibility = ?, can_record_cash = ?,
           is_active = ?, note = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      displayName,
      role,
      tgId,
      tgUser,
      staffToken,
      JSON.stringify(banks),
      defaultWalletId,
      defaultVisibility,
      canRecordCash ? 1 : 0,
      isActive ? 1 : 0,
      note,
      new Date().toISOString(),
      id,
    )
    .run();

  return getLedgerMemberById(db, id);
}

export async function rotateLedgerMemberStaffToken(
  db: D1Database,
  id: number,
): Promise<LedgerMemberRecord | null> {
  await ensureSchema(db);
  const existing = await getLedgerMemberById(db, id);
  if (!existing) return null;
  const nextToken = generateRandomSecret('stf_', 16);
  await db
    .prepare('UPDATE ledger_members SET staff_token = ?, updated_at = ? WHERE id = ?')
    .bind(nextToken, new Date().toISOString(), id)
    .run();
  return getLedgerMemberById(db, id);
}

export async function deleteLedgerMember(db: D1Database, id: number): Promise<boolean> {
  await ensureSchema(db);
  const res = await db.prepare('DELETE FROM ledger_members WHERE id = ?').bind(id).run();
  return Number(res.meta.changes || 0) > 0;
}

export async function listMemberActivitySummary(
  db: D1Database,
): Promise<LedgerMemberActivitySummary[]> {
  await ensureSchema(db);
  const res = await db
    .prepare(
      `SELECT m.id AS member_id,
              m.display_name,
              m.role,
              COUNT(t.id) AS tx_count,
              COALESCE(SUM(CASE WHEN COALESCE(t.visibility, 'shared') = 'shared' THEN 1 ELSE 0 END), 0) AS shared_count,
              COALESCE(SUM(CASE WHEN t.visibility = 'private' THEN 1 ELSE 0 END), 0) AS private_count,
              COALESCE(SUM(CASE WHEN t.transaction_type = 'credit' THEN t.amount ELSE 0 END), 0) AS total_in,
              COALESCE(SUM(CASE WHEN t.transaction_type = 'debit' THEN t.amount ELSE 0 END), 0) AS total_out
       FROM ledger_members m
       LEFT JOIN transactions t ON t.recorded_by_member_id = m.id
       GROUP BY m.id, m.display_name, m.role
       ORDER BY tx_count DESC, m.id ASC`,
    )
    .all();

  return (res.results || []).map((row) => {
    const r = row as Record<string, unknown>;
    return {
      member_id: Number(r.member_id),
      display_name: String(r.display_name || ''),
      role: normalizeMemberRole(r.role),
      tx_count: Number(r.tx_count || 0),
      shared_count: Number(r.shared_count || 0),
      private_count: Number(r.private_count || 0),
      total_in: Number(r.total_in || 0),
      total_out: Number(r.total_out || 0),
    };
  });
}
