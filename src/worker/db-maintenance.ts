import type { BackupValidationResult, FullBackupPayload, RestoreBackupResult } from '../shared/types';
import { sha256Hex } from './crypto';
import {
  RESET_SCOPE_DEFINITIONS,
  resolveResetScopesWithDependencies,
  type ResetScopeId,
} from '../shared/reset-data';
import { ensureSchema, invalidateSettingsCache, invalidateTransactionCaches } from './db';

export const BACKUP_TABLES_RESTORE_ORDER = [
  'settings',
  'users',
  'telegram_users',
  'bank_accounts',
  'credit_card_installments',
  'credit_card_installment_payments',
  'wallets',
  'transaction_tags',
  'categories',
  'category_rules',
  'category_budgets',
  'transactions',
  'transaction_tag_links',
  'wallet_transfers',
  'savings_books',
  'debts',
  'debt_payments',
  'payment_links',
  'precious_price_sources',
  'precious_quotes',
  'precious_holdings',
  'event_contacts',
  'personal_events',
  'social_gifts',
  'webhooks',
  'webhook_deliveries',
  'api_keys',
  'inbound_events',
] as const;

const SECRET_SETTING_KEYS = new Set([
  'admin_password_hash',
  'internal_session_secret',
  'generated_admin_password',
  'vapid_private_jwk',
  'ingest_api_key',
  'ingest_hmac_secret',
  'telegram_bot_token',
  'telegram_webhook_secret',
  'ai_custom_api_key',
  'catalog_api_key',
  'staff_viewer_token',
  'mcp_api_key',
  'backup_s3_secret_key',
  'backup_auto_password',
  'mfa_totp_enabled',
  'mfa_totp_secret',
  'mfa_recovery_hashes',
  'events_ical_token',
  'events_external_ical_url',
]);

export async function exportFullBackup(
  db: D1Database,
  options?: { includeSecrets?: boolean },
): Promise<FullBackupPayload> {
  await ensureSchema(db);
  const includeSecrets = Boolean(options?.includeSecrets);
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  const counts: Record<string, number> = {};

  for (const table of BACKUP_TABLES_RESTORE_ORDER) {
    if (!includeSecrets && (table === 'api_keys' || table === 'users')) {
      tables[table] = [];
      counts[table] = 0;
      continue;
    }
    const res = await db.prepare(`SELECT * FROM ${table}`).all<Record<string, unknown>>();
    let rows = res.results || [];
    if (!includeSecrets && table === 'settings') {
      rows = rows.filter((r) => !SECRET_SETTING_KEYS.has(String(r.key || '')));
    } else if (!includeSecrets && table === 'webhooks') {
      rows = rows.map((r) => ({ ...r, secret_key: '', api_key: '' }));
    }
    tables[table] = rows;
    counts[table] = rows.length;
  }

  const checksum = await sha256Hex(JSON.stringify(tables));
  return {
    format: 'finmark-backup',
    version: 1,
    exported_at: new Date().toISOString(),
    include_secrets: includeSecrets,
    checksum,
    counts,
    tables,
  };
}

export async function validateBackupPayload(rawPayload: unknown): Promise<BackupValidationResult> {
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('Dữ liệu sao lưu không hợp lệ');
  }
  const payload = rawPayload as Partial<FullBackupPayload>;
  if (
    payload.format !== 'finmark-backup' ||
    payload.version !== 1 ||
    !payload.tables ||
    typeof payload.tables !== 'object'
  ) {
    throw new Error('File sao lưu không đúng định dạng finmark-backup v1');
  }
  const incomingTables = payload.tables as Record<string, unknown>;
  const counts: Record<string, number> = {};
  let totalRows = 0;
  let txCreditTotal = 0;
  let txDebitTotal = 0;
  const warnings: string[] = [];

  for (const table of BACKUP_TABLES_RESTORE_ORDER) {
    const rows = Array.isArray(incomingTables[table]) ? incomingTables[table] : [];
    counts[table] = rows.length;
    totalRows += rows.length;
    if (table === 'transactions') {
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const amt = Math.abs(Number(r.amount || 0));
        if (!Number.isFinite(amt)) continue;
        if (r.transaction_type === 'debit') txDebitTotal += amt;
        else txCreditTotal += amt;
      }
    }
  }

  let checksumStatus: 'verified' | 'mismatch' | 'missing' = 'missing';
  if (typeof payload.checksum === 'string' && payload.checksum.trim()) {
    const expected = await sha256Hex(JSON.stringify(payload.tables));
    checksumStatus = expected.toLowerCase() === payload.checksum.trim().toLowerCase() ? 'verified' : 'mismatch';
    if (checksumStatus === 'mismatch') {
      warnings.push('Mã kiểm tra toàn vẹn SHA-256 không khớp — file có thể đã bị chỉnh sửa hoặc hỏng.');
    }
  } else {
    warnings.push('Bản sao lưu cũ chưa có mã kiểm tra SHA-256 (vẫn có thể khôi phục bình thường).');
  }

  return {
    valid: checksumStatus !== 'mismatch',
    checksum_status: checksumStatus,
    exported_at: typeof payload.exported_at === 'string' ? payload.exported_at : null,
    total_rows: totalRows,
    tx_credit_total: Math.round(txCreditTotal),
    tx_debit_total: Math.round(txDebitTotal),
    counts,
    warnings,
  };
}

export async function restoreFullBackup(
  db: D1Database,
  rawPayload: unknown,
): Promise<RestoreBackupResult> {
  await ensureSchema(db);
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('Dữ liệu sao lưu không hợp lệ');
  }
  const payload = rawPayload as Partial<FullBackupPayload>;
  if (
    payload.format !== 'finmark-backup' ||
    payload.version !== 1 ||
    !payload.tables ||
    typeof payload.tables !== 'object'
  ) {
    throw new Error('File sao lưu không đúng định dạng finmark-backup v1');
  }

  if (typeof payload.checksum === 'string' && payload.checksum.trim()) {
    const expectedChecksum = await sha256Hex(JSON.stringify(payload.tables));
    if (expectedChecksum.toLowerCase() !== payload.checksum.trim().toLowerCase()) {
      throw new Error('Mã kiểm tra toàn vẹn (SHA-256 checksum) không khớp — file sao lưu có thể đã bị hỏng hoặc chỉnh sửa');
    }
  }

  const incomingTables = payload.tables as Record<string, unknown>;
  const deleteOrder = [...BACKUP_TABLES_RESTORE_ORDER].reverse();
  const deleteStmts: D1PreparedStatement[] = [];

  for (const table of deleteOrder) {
    if (table === 'settings') {
      const incomingSettings = Array.isArray(incomingTables.settings) ? incomingTables.settings : [];
      const hasAdminHash = incomingSettings.some(
        (r) => r && typeof r === 'object' && String((r as Record<string, unknown>).key || '') === 'admin_password_hash',
      );
      if (hasAdminHash) {
        deleteStmts.push(db.prepare('DELETE FROM settings'));
      } else {
        const preservedKeys = Array.from(SECRET_SETTING_KEYS);
        const placeholders = preservedKeys.map(() => '?').join(',');
        deleteStmts.push(
          db.prepare(`DELETE FROM settings WHERE key NOT IN (${placeholders})`).bind(...preservedKeys),
        );
      }
    } else if (table === 'api_keys' && payload.include_secrets === false) {
      continue;
    } else if (
      table === 'users' &&
      (payload.include_secrets === false || !Array.isArray(incomingTables.users) || incomingTables.users.length === 0)
    ) {
      continue;
    } else {
      deleteStmts.push(db.prepare(`DELETE FROM ${table}`));
    }
  }

  // CON-02: Validate and prepare ALL insert statements BEFORE executing any DELETE
  const restoredCounts: Record<string, number> = {};
  const allInsertStmts: D1PreparedStatement[] = [];
  for (const table of BACKUP_TABLES_RESTORE_ORDER) {
    if (payload.include_secrets === false && (table === 'api_keys' || table === 'users')) {
      restoredCounts[table] = 0;
      continue;
    }
    const rawRows = incomingTables[table];
    if (!Array.isArray(rawRows) || rawRows.length === 0) {
      restoredCounts[table] = 0;
      continue;
    }
    const info = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
    const validCols = new Set((info.results || []).map((c) => String(c.name)));
    let tableCount = 0;

    for (const row of rawRows) {
      if (!row || typeof row !== 'object') {
        throw new Error(`Dữ liệu sao lưu bảng "${table}" chứa bản ghi không hợp lệ`);
      }
      const rec = row as Record<string, unknown>;
      // Never lock out a freshly deployed target domain immediately after restoring a backup
      if (table === 'settings' && String(rec.key || '') === 'domain_lock_enabled') continue;
      const cols = Object.keys(rec).filter((k) => validCols.has(k));
      if (cols.length === 0) continue;
      const placeholders = cols.map(() => '?').join(', ');
      const colSql = cols.map((c) => `"${c}"`).join(', ');
      const vals = cols.map((c) => {
        const v = rec[c];
        if (v === undefined || v === null) return null;
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          return typeof v === 'boolean' ? (v ? 1 : 0) : v;
        }
        return JSON.stringify(v);
      });
      allInsertStmts.push(
        db.prepare(`INSERT OR REPLACE INTO ${table} (${colSql}) VALUES (${placeholders})`).bind(...vals),
      );
      tableCount += 1;
    }
    restoredCounts[table] = tableCount;
  }

  const rebuildStatsStmts: D1PreparedStatement[] = [
    ...(restoredCounts.users > 0
      ? [db.prepare("UPDATE admin_sessions SET revoked_at = ? WHERE user_id IS NOT NULL AND revoked_at IS NULL").bind(new Date().toISOString())]
      : []),
    db.prepare('DELETE FROM tx_global_stats'),
    db.prepare(
      `INSERT INTO tx_global_stats (id, total_count, wh_success_count, wh_failed_count)
       SELECT 1,
         COUNT(*),
         COALESCE(SUM(CASE WHEN webhook_status = 'success' THEN 1 ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN webhook_status IN ('failed', 'dead', 'partial') THEN 1 ELSE 0 END), 0)
       FROM transactions`,
    ),
    db.prepare('DELETE FROM account_balance_snapshots'),
    db.prepare(
      `INSERT OR REPLACE INTO account_balance_snapshots (
         bank_code, account_number, bank_name, last_tx_at, latest_balance, latest_balance_at, latest_balance_tx_id
       )
       WITH latest_tx AS (
         SELECT COALESCE(bank_code, '') AS bank_code, COALESCE(account_number, '') AS account_number,
           bank_name, transaction_date AS last_tx_at,
           ROW_NUMBER() OVER (PARTITION BY COALESCE(bank_code, ''), COALESCE(account_number, '') ORDER BY transaction_date DESC, id DESC) AS rn
         FROM transactions
       ),
       latest_bal AS (
         SELECT COALESCE(bank_code, '') AS bank_code, COALESCE(account_number, '') AS account_number,
           bank_name, balance_after, transaction_date AS latest_balance_at, id AS latest_balance_tx_id,
           ROW_NUMBER() OVER (PARTITION BY COALESCE(bank_code, ''), COALESCE(account_number, '') ORDER BY transaction_date DESC, id DESC) AS rn
         FROM transactions
         WHERE balance_after IS NOT NULL
       )
       SELECT
         t.bank_code,
         t.account_number,
         COALESCE(b.bank_name, t.bank_name),
         t.last_tx_at,
         b.balance_after,
         b.latest_balance_at,
         b.latest_balance_tx_id
       FROM latest_tx t
       LEFT JOIN latest_bal b ON b.bank_code = t.bank_code AND b.account_number = t.account_number AND b.rn = 1
       WHERE t.rn = 1`,
    ),
  ];

  // Execute DELETE + INSERT + stats rebuild in a single atomic D1 batch when <= 1,000 statements
  const combinedAtomicStmts = [...deleteStmts, ...allInsertStmts, ...rebuildStatsStmts];
  const nonAtomicChunked = combinedAtomicStmts.length > 1000;
  try {
    if (!nonAtomicChunked) {
      await db.batch(combinedAtomicStmts);
    } else {
      await db.batch(deleteStmts);
      for (let i = 0; i < allInsertStmts.length; i += 100) {
        await db.batch(allInsertStmts.slice(i, i + 100));
      }
      await db.batch(rebuildStatsStmts);
    }
  } finally {
    invalidateSettingsCache(db);
    invalidateTransactionCaches(db);
  }
  return {
    restored_at: new Date().toISOString(),
    counts: restoredCounts,
    non_atomic_chunked: nonAtomicChunked,
  };
}

export interface ResetSelectedDataResult {
  cleared_scopes: ResetScopeId[];
  cleared_tables: string[];
  reset_sequence: boolean;
}

export async function resetSelectedData(
  db: D1Database,
  params: { scopes: readonly string[]; resetSequence?: boolean },
): Promise<ResetSelectedDataResult> {
  await ensureSchema(db);
  const resolved = resolveResetScopesWithDependencies(params.scopes);
  if (resolved.length === 0) {
    throw new Error('Vui lòng chọn ít nhất một mục dữ liệu cần reset');
  }
  const set = new Set<ResetScopeId>(resolved);
  const stmts: D1PreparedStatement[] = [];
  const clearedTables: string[] = [];

  if (set.has('transactions') || set.has('transaction_tags')) {
    stmts.push(db.prepare('DELETE FROM transaction_tag_links'));
    clearedTables.push('transaction_tag_links');
  }
  if (set.has('webhook_deliveries')) {
    stmts.push(db.prepare('DELETE FROM webhook_deliveries'));
    clearedTables.push('webhook_deliveries');
  }
  if (set.has('inbound_events')) {
    stmts.push(db.prepare('DELETE FROM inbound_events'));
    clearedTables.push('inbound_events');
  }
  if (set.has('debt_payments')) {
    stmts.push(db.prepare('DELETE FROM debt_payments'));
    clearedTables.push('debt_payments');
  }
  if (set.has('debts')) {
    stmts.push(db.prepare('DELETE FROM debts'));
    clearedTables.push('debts');
  }
  if (set.has('credit_card_installments')) {
    stmts.push(db.prepare('DELETE FROM credit_card_installment_payments'));
    clearedTables.push('credit_card_installment_payments');
    stmts.push(db.prepare('DELETE FROM credit_card_installments'));
    clearedTables.push('credit_card_installments');
  }
  if (set.has('payment_links')) {
    stmts.push(db.prepare('DELETE FROM payment_links'));
    clearedTables.push('payment_links');
  }
  if (set.has('precious_holdings')) {
    if (!set.has('social_events')) {
      stmts.push(
        db.prepare('UPDATE social_gifts SET linked_precious_holding_id = NULL WHERE linked_precious_holding_id IS NOT NULL'),
      );
    }
    stmts.push(db.prepare('DELETE FROM precious_holdings'));
    clearedTables.push('precious_holdings');
  }
  if (set.has('social_events')) {
    stmts.push(db.prepare('DELETE FROM social_gifts'));
    stmts.push(db.prepare('DELETE FROM personal_events'));
    stmts.push(db.prepare('DELETE FROM event_contacts'));
    clearedTables.push('social_gifts', 'personal_events', 'event_contacts');
  }
  if (set.has('savings_books')) {
    stmts.push(db.prepare('DELETE FROM savings_books'));
    clearedTables.push('savings_books');
  }
  if (set.has('wallets')) {
    if (!set.has('transactions')) {
      stmts.push(db.prepare('UPDATE transactions SET wallet_id = NULL WHERE wallet_id IS NOT NULL'));
    }
    stmts.push(db.prepare('DELETE FROM wallet_transfers'));
    stmts.push(db.prepare('DELETE FROM wallets'));
    clearedTables.push('wallet_transfers', 'wallets');
  }
  if (set.has('transactions')) {
    if (!set.has('debts')) {
      stmts.push(db.prepare('UPDATE debts SET linked_transaction_id = NULL WHERE linked_transaction_id IS NOT NULL'));
    }
    if (!set.has('debt_payments')) {
      stmts.push(
        db.prepare('UPDATE debt_payments SET linked_transaction_id = NULL WHERE linked_transaction_id IS NOT NULL'),
      );
    }
    if (!set.has('precious_holdings')) {
      stmts.push(
        db.prepare('UPDATE precious_holdings SET linked_transaction_id = NULL WHERE linked_transaction_id IS NOT NULL'),
      );
    }
    if (!set.has('social_events')) {
      stmts.push(
        db.prepare('UPDATE social_gifts SET linked_transaction_id = NULL WHERE linked_transaction_id IS NOT NULL'),
      );
    }
    if (!set.has('savings_books')) {
      stmts.push(
        db.prepare(
          'UPDATE savings_books SET linked_open_tx_id = NULL, linked_interest_tx_id = NULL, linked_settle_tx_id = NULL WHERE linked_open_tx_id IS NOT NULL OR linked_interest_tx_id IS NOT NULL OR linked_settle_tx_id IS NOT NULL',
        ),
      );
    }
    if (!set.has('wallets')) {
      stmts.push(
        db.prepare(
          'UPDATE wallet_transfers SET debit_tx_id = NULL, credit_tx_id = NULL, fee_tx_id = NULL WHERE debit_tx_id IS NOT NULL OR credit_tx_id IS NOT NULL OR fee_tx_id IS NOT NULL',
        ),
      );
    }
    if (!set.has('credit_card_installments')) {
      stmts.push(
        db.prepare(
          'UPDATE credit_card_installments SET origin_transaction_id = NULL WHERE origin_transaction_id IS NOT NULL',
        ),
        db.prepare(
          'UPDATE credit_card_installments SET refund_transaction_id = NULL WHERE refund_transaction_id IS NOT NULL',
        ),
        db.prepare(
          'UPDATE credit_card_installment_payments SET transaction_id = NULL WHERE transaction_id IS NOT NULL',
        ),
      );
    }
    if (!set.has('payment_links')) {
      stmts.push(
        db.prepare(
          "UPDATE payment_links SET matched_tx_id = NULL, paid_amount = 0, paid_at = NULL, status = CASE WHEN status = 'cancelled' THEN 'cancelled' ELSE 'pending' END WHERE matched_tx_id IS NOT NULL OR paid_amount > 0 OR status IN ('paid', 'underpaid', 'overpaid')",
        ),
      );
    }
    stmts.push(db.prepare('DELETE FROM transactions'));
    stmts.push(db.prepare('DELETE FROM account_balance_snapshots'));
    stmts.push(db.prepare('DELETE FROM tx_global_stats'));
    stmts.push(
      db.prepare('INSERT INTO tx_global_stats (id, total_count, wh_success_count, wh_failed_count) VALUES (1, 0, 0, 0)'),
    );
    clearedTables.push('transactions', 'tx_global_stats');
  }
  if (set.has('transaction_tags')) {
    stmts.push(db.prepare('DELETE FROM transaction_tags'));
    clearedTables.push('transaction_tags');
  }
  if (set.has('precious_quotes')) {
    stmts.push(db.prepare('DELETE FROM precious_quotes'));
    clearedTables.push('precious_quotes');
  }
  if (set.has('bank_accounts')) {
    stmts.push(db.prepare('DELETE FROM bank_accounts'));
    clearedTables.push('bank_accounts');
  }
  if (set.has('categories')) {
    if (!set.has('transactions')) {
      stmts.push(db.prepare('UPDATE transactions SET category_id = NULL WHERE category_id IS NOT NULL'));
    }
    stmts.push(db.prepare('DELETE FROM category_rules'));
    stmts.push(db.prepare('DELETE FROM category_budgets'));
    stmts.push(db.prepare('DELETE FROM categories'));
    clearedTables.push('category_rules', 'category_budgets', 'categories');
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }

  const resetSeq = params.resetSequence !== false;
  if (resetSeq) {
    const seqTables = Array.from(
      new Set(
        RESET_SCOPE_DEFINITIONS.filter((d) => set.has(d.id)).flatMap((d) => [...d.autoSequenceTables]),
      ),
    );
    if (seqTables.length > 0) {
      const hasSeqTable = await db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
        .first<{ name: string }>();
      if (hasSeqTable) {
        const placeholders = seqTables.map(() => '?').join(', ');
        await db
          .prepare(`DELETE FROM sqlite_sequence WHERE name IN (${placeholders})`)
          .bind(...seqTables)
          .run();
      }
    }
  }

  invalidateSettingsCache(db);
  invalidateTransactionCaches(db);
  return {
    cleared_scopes: resolved,
    cleared_tables: clearedTables,
    reset_sequence: resetSeq,
  };
}
