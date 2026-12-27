import { toVnDateString } from '../shared/savings';
import {
  computeWalletSummary,
  computeWalletsOverviewTotals,
  findWalletProvider,
  type WalletTxAggregate,
} from '../shared/wallets';
import type {
  CreateWalletInput,
  CreateWalletTransferInput,
  TransactionRecord,
  UpdateWalletInput,
  WalletRecord,
  WalletSummary,
  WalletTransferEndpointKind,
  WalletTransferRecord,
  WalletType,
  WalletsOverviewResponse,
} from '../shared/types';
import {
  createManualTransaction,
  ensureSchema,
  invalidateTransactionCaches,
  listBankAccounts,
  mapTransactionRow,
} from './db';

function normalizeWalletType(raw: unknown): WalletType {
  if (raw === 'cash' || raw === 'ewallet' || raw === 'fund') return raw;
  return 'cash';
}

function normalizeColor(raw: unknown, fallback = '#10b981'): string {
  const s = String(raw || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fallback;
}

export function mapWalletRow(r: Record<string, unknown>): WalletRecord {
  return {
    id: Number(r.id),
    name: String(r.name || 'Ví tiền'),
    wallet_type: normalizeWalletType(r.wallet_type),
    provider_code: String(r.provider_code || 'CASH'),
    account_ref: String(r.account_ref || ''),
    currency: String(r.currency || 'VND'),
    initial_balance: Math.round(Number(r.initial_balance || 0)),
    color: normalizeColor(r.color),
    is_default: Boolean(Number(r.is_default ?? 0)),
    is_archived: Boolean(Number(r.is_archived ?? 0)),
    note: String(r.note || ''),
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
  };
}

export function mapWalletTransferRow(r: Record<string, unknown>): WalletTransferRecord {
  return {
    id: Number(r.id),
    from_kind: r.from_kind === 'bank_account' ? 'bank_account' : 'wallet',
    from_id: Number(r.from_id),
    from_label: String(r.from_label || ''),
    to_kind: r.to_kind === 'bank_account' ? 'bank_account' : 'wallet',
    to_id: Number(r.to_id),
    to_label: String(r.to_label || ''),
    amount: Math.max(0, Math.round(Number(r.amount || 0))),
    fee: Math.max(0, Math.round(Number(r.fee || 0))),
    transfer_date: String(r.transfer_date || ''),
    debit_tx_id: r.debit_tx_id !== null && r.debit_tx_id !== undefined ? Number(r.debit_tx_id) : null,
    credit_tx_id: r.credit_tx_id !== null && r.credit_tx_id !== undefined ? Number(r.credit_tx_id) : null,
    fee_tx_id: r.fee_tx_id !== null && r.fee_tx_id !== undefined ? Number(r.fee_tx_id) : null,
    note: String(r.note || ''),
    created_at: String(r.created_at || ''),
  };
}

const defaultCashWalletEnsuredDbs = new WeakSet<D1Database>();

export async function ensureDefaultCashWallet(db: D1Database): Promise<void> {
  if (defaultCashWalletEnsuredDbs.has(db)) return;
  try {
    const flag = await db
      .prepare("SELECT value FROM settings WHERE key = 'default_cash_wallet_seeded'")
      .first<{ value: string }>();
    if (flag?.value === '1') {
      defaultCashWalletEnsuredDbs.add(db);
      return;
    }

    const cntRow = await db
      .prepare('SELECT COUNT(*) AS cnt FROM wallets')
      .first<{ cnt: number }>();
    const existingCount = Number(cntRow?.cnt || 0);
    const nowIso = new Date().toISOString();

    if (existingCount === 0) {
      await db
        .prepare(
          `INSERT INTO wallets (
            name, wallet_type, provider_code, account_ref, currency,
            initial_balance, color, is_default, is_archived, note, created_at, updated_at
          ) VALUES (?, 'cash', 'CASH', '', 'VND', 0, '#10b981', 1, 0, ?, ?, ?)`,
        )
        .bind(
          'Ví tiền mặt',
          'Ví tiền mặt mặc định cho giao dịch ghi tay',
          nowIso,
          nowIso,
        )
        .run();
    }

    await db
      .prepare(
        "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('default_cash_wallet_seeded', '1', ?)",
      )
      .bind(nowIso)
      .run();
    defaultCashWalletEnsuredDbs.add(db);
  } catch {
    // Non-fatal: table may not exist in minimal unit-test stubs
  }
}

export async function listActiveWallets(db: D1Database): Promise<WalletRecord[]> {
  await ensureSchema(db);
  await ensureDefaultCashWallet(db);
  const { results } = await db
    .prepare('SELECT * FROM wallets WHERE is_archived = 0 ORDER BY is_default DESC, id ASC')
    .all<Record<string, unknown>>();
  return (results || []).map(mapWalletRow);
}

export async function listWalletsOverview(db: D1Database): Promise<WalletsOverviewResponse> {
  await ensureSchema(db);
  await ensureDefaultCashWallet(db);
  const [walletsRes, aggRes, transfersRes] = await db.batch([
    db.prepare(
      `SELECT * FROM wallets
       ORDER BY is_archived ASC, is_default DESC, wallet_type ASC, id ASC`,
    ),
    db.prepare(
      `SELECT wallet_id,
              SUM(CASE WHEN transaction_type = 'credit' THEN amount ELSE 0 END) AS total_in,
              SUM(CASE WHEN transaction_type = 'debit' THEN amount ELSE 0 END) AS total_out,
              COUNT(*) AS tx_count,
              MAX(transaction_date) AS last_tx_at
       FROM transactions
       WHERE wallet_id IS NOT NULL
       GROUP BY wallet_id`,
    ),
    db.prepare(
      `SELECT * FROM wallet_transfers
       ORDER BY transfer_date DESC, id DESC
       LIMIT 40`,
    ),
  ]);

  const aggMap = new Map<number, WalletTxAggregate>();
  for (const row of (aggRes.results || []) as Array<Record<string, unknown>>) {
    const wid = Number(row.wallet_id);
    if (wid > 0) {
      aggMap.set(wid, {
        total_in: Number(row.total_in || 0),
        total_out: Number(row.total_out || 0),
        tx_count: Number(row.tx_count || 0),
        last_tx_at: row.last_tx_at ? String(row.last_tx_at) : null,
      });
    }
  }

  const wallets: WalletSummary[] = ((walletsRes.results || []) as Array<Record<string, unknown>>).map((r) => {
    const w = mapWalletRow(r);
    return computeWalletSummary(w, aggMap.get(w.id));
  });

  const transfers: WalletTransferRecord[] = (
    (transfersRes.results || []) as Array<Record<string, unknown>>
  ).map(mapWalletTransferRow);

  const totals = computeWalletsOverviewTotals(wallets);
  return {
    wallets,
    transfers,
    summary: {
      ...totals,
      transfer_count: transfers.length,
    },
  };
}

async function getWalletSummaryById(db: D1Database, id: number): Promise<WalletSummary> {
  const [wRow, aggRow] = await db.batch([
    db.prepare('SELECT * FROM wallets WHERE id = ?').bind(id),
    db
      .prepare(
        `SELECT SUM(CASE WHEN transaction_type = 'credit' THEN amount ELSE 0 END) AS total_in,
                SUM(CASE WHEN transaction_type = 'debit' THEN amount ELSE 0 END) AS total_out,
                COUNT(*) AS tx_count,
                MAX(transaction_date) AS last_tx_at
         FROM transactions
         WHERE wallet_id = ?`,
      )
      .bind(id),
  ]);
  const r = (wRow.results || [])[0] as Record<string, unknown> | undefined;
  if (!r) throw new Error('Không tìm thấy ví');
  const agg = (aggRow.results || [])[0] as Record<string, unknown> | undefined;
  return computeWalletSummary(mapWalletRow(r), {
    total_in: Number(agg?.total_in || 0),
    total_out: Number(agg?.total_out || 0),
    tx_count: Number(agg?.tx_count || 0),
    last_tx_at: agg?.last_tx_at ? String(agg.last_tx_at) : null,
  });
}

function normalizeWalletNameKey(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeWalletRefKey(ref: string): string {
  return String(ref || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
}

async function assertNoDuplicateWallet(
  db: D1Database,
  params: {
    name: string;
    provider_code: string;
    account_ref: string;
    excludeId?: number;
  },
): Promise<void> {
  const normName = normalizeWalletNameKey(params.name);
  const normProvider = String(params.provider_code || '').trim().toUpperCase();
  const normRef = normalizeWalletRefKey(params.account_ref);

  const { results } = await db
    .prepare(
      'SELECT id, name, provider_code, account_ref FROM wallets WHERE is_archived = 0',
    )
    .all<{ id: number; name: string; provider_code: string; account_ref: string }>();

  for (const row of results || []) {
    if (params.excludeId && Number(row.id) === params.excludeId) continue;
    const rowProvider = String(row.provider_code || '').trim().toUpperCase();
    if (rowProvider !== normProvider) continue;

    if (normalizeWalletNameKey(row.name) === normName) {
      throw new Error(
        `Đã tồn tại ví "${row.name}" (${normProvider}). Vui lòng đặt tên khác hoặc chỉnh sửa ví hiện có.`,
      );
    }
    if (normRef && normalizeWalletRefKey(row.account_ref) === normRef) {
      throw new Error(
        `Đã tồn tại ví "${row.name}" (${normProvider}) có cùng số ví/SĐT "${params.account_ref}".`,
      );
    }
  }
}

export async function createWallet(
  db: D1Database,
  input: CreateWalletInput,
): Promise<WalletSummary> {
  await ensureSchema(db);
  const name = String(input.name || '').trim().slice(0, 100);
  if (!name) throw new Error('Vui lòng nhập tên ví');

  const rawProvider = String(input.provider_code || 'CASH')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  const preset = findWalletProvider(rawProvider);
  const providerCode = preset?.code || rawProvider || 'CASH';
  const walletType = input.wallet_type ? normalizeWalletType(input.wallet_type) : preset?.defaultType || 'cash';
  const color = normalizeColor(input.color, preset?.color || '#10b981');
  const initialBalance = Math.round(Number(input.initial_balance || 0));
  if (!Number.isFinite(initialBalance)) throw new Error('Số dư ban đầu không hợp lệ');
  const accountRef = String(input.account_ref || '').trim().slice(0, 64);
  const note = String(input.note || '').trim().slice(0, 400);
  const isDefault = input.is_default ? 1 : 0;
  const nowIso = new Date().toISOString();

  await assertNoDuplicateWallet(db, {
    name,
    provider_code: providerCode,
    account_ref: accountRef,
  });

  if (isDefault) {
    await db.prepare('UPDATE wallets SET is_default = 0 WHERE is_default = 1').run();
  }

  const res = await db
    .prepare(
      `INSERT INTO wallets (
        name, wallet_type, provider_code, account_ref, currency,
        initial_balance, color, is_default, is_archived, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'VND', ?, ?, ?, 0, ?, ?, ?)`,
    )
    .bind(name, walletType, providerCode, accountRef, initialBalance, color, isDefault, note, nowIso, nowIso)
    .run();

  const insertedId = Number(res.meta.last_row_id);
  return getWalletSummaryById(db, insertedId);
}

export async function updateWallet(
  db: D1Database,
  id: number,
  patch: UpdateWalletInput,
): Promise<WalletSummary> {
  await ensureSchema(db);
  const existing = await db
    .prepare('SELECT * FROM wallets WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) throw new Error('Không tìm thấy ví');
  const cur = mapWalletRow(existing);

  const nextName = patch.name !== undefined ? String(patch.name).trim().slice(0, 100) : cur.name;
  if (!nextName) throw new Error('Tên ví không được để trống');
  const nextProvider =
    patch.provider_code !== undefined
      ? String(patch.provider_code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || cur.provider_code
      : cur.provider_code;
  const nextType = patch.wallet_type !== undefined ? normalizeWalletType(patch.wallet_type) : cur.wallet_type;
  const nextAccountRef =
    patch.account_ref !== undefined ? String(patch.account_ref).trim().slice(0, 64) : cur.account_ref;
  const nextInitial =
    patch.initial_balance !== undefined ? Math.round(Number(patch.initial_balance)) : cur.initial_balance;
  if (!Number.isFinite(nextInitial)) throw new Error('Số dư ban đầu không hợp lệ');
  const nextColor = patch.color !== undefined ? normalizeColor(patch.color, cur.color) : cur.color;
  const nextDefault = patch.is_default !== undefined ? (patch.is_default ? 1 : 0) : cur.is_default ? 1 : 0;
  const nextArchived = patch.is_archived !== undefined ? (patch.is_archived ? 1 : 0) : cur.is_archived ? 1 : 0;
  const nextNote = patch.note !== undefined ? String(patch.note).trim().slice(0, 400) : cur.note;
  const nowIso = new Date().toISOString();

  if (!nextArchived) {
    await assertNoDuplicateWallet(db, {
      name: nextName,
      provider_code: nextProvider,
      account_ref: nextAccountRef,
      excludeId: id,
    });
  }

  const stmts: D1PreparedStatement[] = [];
  if (nextDefault) {
    stmts.push(db.prepare('UPDATE wallets SET is_default = 0 WHERE id != ? AND is_default = 1').bind(id));
  }
  stmts.push(
    db
      .prepare(
        `UPDATE wallets
         SET name = ?, wallet_type = ?, provider_code = ?, account_ref = ?,
             initial_balance = ?, color = ?, is_default = ?, is_archived = ?,
             note = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        nextName,
        nextType,
        nextProvider,
        nextAccountRef,
        nextInitial,
        nextColor,
        nextDefault,
        nextArchived,
        nextNote,
        nowIso,
        id,
      ),
  );
  await db.batch(stmts);
  return getWalletSummaryById(db, id);
}

export async function deleteWallet(db: D1Database, id: number): Promise<void> {
  await ensureSchema(db);
  await db.batch([
    db.prepare('UPDATE transactions SET wallet_id = NULL WHERE wallet_id = ?').bind(id),
    db.prepare('DELETE FROM wallets WHERE id = ?').bind(id),
  ]);
  invalidateTransactionCaches(db);
}

export async function listWalletTransactions(
  db: D1Database,
  walletId: number,
  limit = 40,
): Promise<TransactionRecord[]> {
  await ensureSchema(db);
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 40)));
  const { results } = await db
    .prepare(
      `SELECT * FROM transactions
       WHERE wallet_id = ?
       ORDER BY transaction_date DESC, id DESC
       LIMIT ?`,
    )
    .bind(walletId, safeLimit)
    .all<Record<string, unknown>>();
  return (results || []).map(mapTransactionRow);
}

export async function createWalletTransaction(
  db: D1Database,
  walletId: number,
  input: {
    transaction_type: 'credit' | 'debit';
    amount: number;
    description?: string;
    transaction_date?: string;
    exclude_from_report?: boolean;
  },
): Promise<{ transaction: TransactionRecord; wallet: WalletSummary }> {
  await ensureSchema(db);
  const wRow = await db
    .prepare('SELECT * FROM wallets WHERE id = ?')
    .bind(walletId)
    .first<Record<string, unknown>>();
  if (!wRow) throw new Error('Không tìm thấy ví');
  const wallet = mapWalletRow(wRow);

  const tx = await createManualTransaction(db, {
    transaction_type: input.transaction_type === 'credit' ? 'credit' : 'debit',
    amount: Math.round(Number(input.amount || 0)),
    bank_code: wallet.provider_code || 'CASH',
    bank_name: wallet.name,
    account_number: wallet.account_ref || null,
    description:
      String(input.description || '').trim() ||
      `${input.transaction_type === 'credit' ? 'Thu vào' : 'Chi từ'} ${wallet.name}`,
    transaction_date: input.transaction_date,
    exclude_from_report: Boolean(input.exclude_from_report),
    wallet_id: wallet.id,
  });
  invalidateTransactionCaches(db);
  const updatedWallet = await getWalletSummaryById(db, wallet.id);
  return { transaction: tx, wallet: updatedWallet };
}

export async function linkTransactionsToWallet(
  db: D1Database,
  walletId: number,
  txIds: number[],
  action: 'link' | 'unlink' = 'link',
): Promise<{ updated: number; wallet: WalletSummary }> {
  await ensureSchema(db);
  const wRow = await db
    .prepare('SELECT id FROM wallets WHERE id = ?')
    .bind(walletId)
    .first<{ id: number }>();
  if (!wRow) throw new Error('Không tìm thấy ví');

  const cleanIds = Array.from(
    new Set(txIds.map((v) => Math.trunc(Number(v))).filter((v) => Number.isInteger(v) && v > 0)),
  ).slice(0, 100);
  if (cleanIds.length === 0) {
    return { updated: 0, wallet: await getWalletSummaryById(db, walletId) };
  }

  const placeholders = cleanIds.map(() => '?').join(', ');
  if (action === 'unlink') {
    await db
      .prepare(`UPDATE transactions SET wallet_id = NULL WHERE wallet_id = ? AND id IN (${placeholders})`)
      .bind(walletId, ...cleanIds)
      .run();
  } else {
    await db
      .prepare(`UPDATE transactions SET wallet_id = ? WHERE id IN (${placeholders})`)
      .bind(walletId, ...cleanIds)
      .run();
  }

  invalidateTransactionCaches(db);
  return { updated: cleanIds.length, wallet: await getWalletSummaryById(db, walletId) };
}

interface ResolvedEndpoint {
  kind: WalletTransferEndpointKind;
  id: number;
  label: string;
  bank_code: string;
  bank_name: string;
  account_number: string | null;
  wallet_id: number | null;
}

async function resolveTransferEndpoint(
  db: D1Database,
  kind: WalletTransferEndpointKind,
  id: number,
): Promise<ResolvedEndpoint> {
  if (kind === 'wallet') {
    const row = await db
      .prepare('SELECT * FROM wallets WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) throw new Error(`Không tìm thấy ví #${id}`);
    const w = mapWalletRow(row);
    return {
      kind: 'wallet',
      id: w.id,
      label: `${w.name} (${w.provider_code})`,
      bank_code: w.provider_code || 'CASH',
      bank_name: w.name,
      account_number: w.account_ref || null,
      wallet_id: w.id,
    };
  }
  const accounts = await listBankAccounts(db);
  const acc = accounts.find((a) => a.id === id);
  if (!acc) throw new Error(`Không tìm thấy tài khoản ngân hàng #${id}`);
  return {
    kind: 'bank_account',
    id: acc.id,
    label: `${acc.bank_name} · ${acc.account_number}`,
    bank_code: acc.bank_code,
    bank_name: acc.bank_name,
    account_number: acc.account_number,
    wallet_id: null,
  };
}

export async function createWalletTransfer(
  db: D1Database,
  input: CreateWalletTransferInput,
): Promise<WalletTransferRecord> {
  await ensureSchema(db);
  const fromKind: WalletTransferEndpointKind =
    input.from_kind === 'bank_account' ? 'bank_account' : 'wallet';
  const toKind: WalletTransferEndpointKind =
    input.to_kind === 'bank_account' ? 'bank_account' : 'wallet';
  const fromId = Math.trunc(Number(input.from_id || 0));
  const toId = Math.trunc(Number(input.to_id || 0));
  if (fromId <= 0 || toId <= 0) {
    throw new Error('Vui lòng chọn đầy đủ nguồn tiền và đích nhận');
  }
  if (fromKind === toKind && fromId === toId) {
    throw new Error('Nguồn chuyển và đích nhận không được trùng nhau');
  }

  const amount = Math.round(Number(input.amount || 0));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Số tiền điều chuyển phải lớn hơn 0');
  }
  const fee = Math.max(0, Math.round(Number(input.fee || 0)));
  const note = String(input.note || '').trim().slice(0, 300);

  const [fromEp, toEp] = await Promise.all([
    resolveTransferEndpoint(db, fromKind, fromId),
    resolveTransferEndpoint(db, toKind, toId),
  ]);

  const dateStr = String(input.transfer_date || '').trim() || toVnDateString();
  const txDateIso = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T09:00:00+07:00` : dateStr;
  const noteSuffix = note ? ` — ${note}` : '';

  // Paired internal transfer transactions: both excluded from income/expense reports!
  const createdTxIds: number[] = [];
  let ins: D1Result<unknown>;
  try {
    const debitTx = await createManualTransaction(db, {
      transaction_type: 'debit',
      amount,
      bank_code: fromEp.bank_code,
      bank_name: fromEp.bank_name,
      account_number: fromEp.account_number,
      description: `Điều chuyển sang ${toEp.label}${noteSuffix}`,
      transaction_date: txDateIso,
      exclude_from_report: true,
      wallet_id: fromEp.wallet_id,
    });
    createdTxIds.push(debitTx.id);

    const creditTx = await createManualTransaction(db, {
      transaction_type: 'credit',
      amount,
      bank_code: toEp.bank_code,
      bank_name: toEp.bank_name,
      account_number: toEp.account_number,
      description: `Nhận điều chuyển từ ${fromEp.label}${noteSuffix}`,
      transaction_date: txDateIso,
      exclude_from_report: true,
      wallet_id: toEp.wallet_id,
    });
    createdTxIds.push(creditTx.id);

    let feeTxId: number | null = null;
    if (fee > 0) {
      const feeTx = await createManualTransaction(db, {
        transaction_type: 'debit',
        amount: fee,
        bank_code: fromEp.bank_code,
        bank_name: fromEp.bank_name,
        account_number: fromEp.account_number,
        description: `Phí điều chuyển (${fromEp.label} → ${toEp.label})${noteSuffix}`,
        transaction_date: txDateIso,
        exclude_from_report: false,
        wallet_id: fromEp.wallet_id,
      });
      createdTxIds.push(feeTx.id);
      feeTxId = feeTx.id;
    }

    const nowIso = new Date().toISOString();
    ins = await db
      .prepare(
        `INSERT INTO wallet_transfers (
          from_kind, from_id, from_label, to_kind, to_id, to_label,
          amount, fee, transfer_date, debit_tx_id, credit_tx_id, fee_tx_id,
          note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        fromEp.kind,
        fromEp.id,
        fromEp.label,
        toEp.kind,
        toEp.id,
        toEp.label,
        amount,
        fee,
        dateStr.slice(0, 10),
        debitTx.id,
        creditTx.id,
        feeTxId,
        note,
        nowIso,
      )
      .run();
  } catch (err) {
    if (createdTxIds.length > 0) {
      const ph = createdTxIds.map(() => '?').join(', ');
      await db.prepare(`DELETE FROM transactions WHERE id IN (${ph})`).bind(...createdTxIds).run().catch(() => {});
      invalidateTransactionCaches(db);
    }
    throw err;
  }

  invalidateTransactionCaches(db);
  const row = await db
    .prepare('SELECT * FROM wallet_transfers WHERE id = ?')
    .bind(Number(ins.meta.last_row_id))
    .first<Record<string, unknown>>();
  if (!row) throw new Error('Không thể lưu lịch sử điều chuyển');
  return mapWalletTransferRow(row);
}

export async function deleteWalletTransfer(
  db: D1Database,
  id: number,
  deleteTransactions = true,
): Promise<{ ok: boolean; deleted_tx_count: number }> {
  await ensureSchema(db);
  const row = await db
    .prepare('SELECT * FROM wallet_transfers WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) throw new Error('Không tìm thấy lệnh điều chuyển');
  const tr = mapWalletTransferRow(row);

  const txIds = [tr.debit_tx_id, tr.credit_tx_id, tr.fee_tx_id].filter(
    (v): v is number => typeof v === 'number' && v > 0,
  );
  const stmts: D1PreparedStatement[] = [
    db.prepare('DELETE FROM wallet_transfers WHERE id = ?').bind(id),
  ];

  if (deleteTransactions && txIds.length > 0) {
    const placeholders = txIds.map(() => '?').join(', ');
    stmts.push(
      db.prepare(`DELETE FROM transaction_tag_links WHERE transaction_id IN (${placeholders})`).bind(...txIds),
      db.prepare(`DELETE FROM webhook_deliveries WHERE transaction_id IN (${placeholders})`).bind(...txIds),
      db.prepare(`DELETE FROM transactions WHERE id IN (${placeholders})`).bind(...txIds),
    );
  }

  await db.batch(stmts);
  invalidateTransactionCaches(db);
  return { ok: true, deleted_tx_count: deleteTransactions ? txIds.length : 0 };
}
