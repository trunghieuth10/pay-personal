import type { FullBackupPayload } from './types';

export const SQL_BACKUP_TABLES_ORDER = [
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

const ALLOWED_SQL_TABLES = new Set<string>(SQL_BACKUP_TABLES_ORDER);

const SECRET_SETTING_KEYS_SQL =
  "'admin_password_hash','internal_session_secret','generated_admin_password','vapid_private_jwk','ingest_api_key','ingest_hmac_secret','telegram_bot_token','telegram_webhook_secret','ai_custom_api_key','catalog_api_key','staff_viewer_token','mcp_api_key','backup_s3_secret_key','backup_auto_password','mfa_totp_enabled','mfa_totp_secret','mfa_recovery_hashes','events_ical_token','events_external_ical_url'";

export function formatSqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (typeof val === 'boolean') {
    return val ? '1' : '0';
  }
  const s = String(val);
  return `'${s.replace(/'/g, "''")}'`;
}

/**
 * Serializes a FullBackupPayload into a standard SQLite / Cloudflare D1 compatible `.sql` script.
 * Can be executed directly with `wrangler d1 execute --file=...` or `sqlite3`, OR re-imported via the Web UI.
 */
export function serializeBackupToSql(backup: FullBackupPayload): string {
  const lines: string[] = [
    '-- ============================================================================',
    '-- finmark SQL Backup (SQLite / Cloudflare D1 compatible)',
    `-- format: ${backup.format} v${backup.version}`,
    `-- exported_at: ${backup.exported_at}`,
    `-- include_secrets: ${backup.include_secrets ? 'true' : 'false'}`,
    '-- ============================================================================',
    '',
  ];

  // 1. Delete existing rows in safe reverse dependency order
  lines.push('-- 1. Clear existing data in reverse dependency order');
  const deleteOrder = [...SQL_BACKUP_TABLES_ORDER].reverse();
  for (const table of deleteOrder) {
    if (table === 'api_keys' && backup.include_secrets === false) {
      continue;
    }
    if (
      table === 'users' &&
      (backup.include_secrets === false || !Array.isArray(backup.tables?.users) || backup.tables.users.length === 0)
    ) {
      continue;
    }
    if (table === 'settings') {
      const settingsRows = Array.isArray(backup.tables?.settings) ? backup.tables.settings : [];
      const hasAdminHash = settingsRows.some(
        (r) => r && typeof r === 'object' && String((r as Record<string, unknown>).key || '') === 'admin_password_hash',
      );
      if (hasAdminHash) {
        lines.push('DELETE FROM "settings";');
      } else {
        lines.push(`DELETE FROM "settings" WHERE "key" NOT IN (${SECRET_SETTING_KEYS_SQL});`);
      }
    } else {
      lines.push(`DELETE FROM "${table}";`);
    }
  }
  lines.push('');

  // 2. Insert rows in restore order
  lines.push('-- 2. Restore data in dependency order');
  for (const table of SQL_BACKUP_TABLES_ORDER) {
    if (backup.include_secrets === false && (table === 'api_keys' || table === 'users')) continue;
    const rows = backup.tables?.[table];
    if (!Array.isArray(rows) || rows.length === 0) continue;
    lines.push(`-- Table: ${table} (${rows.length} rows)`);
    for (const rawRow of rows) {
      if (!rawRow || typeof rawRow !== 'object') continue;
      const rec = rawRow as Record<string, unknown>;
      if (table === 'settings' && String(rec.key || '') === 'domain_lock_enabled') continue;
      const cols = Object.keys(rec).filter((c) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(c));
      if (cols.length === 0) continue;
      const colList = cols.map((c) => `"${c}"`).join(', ');
      const valList = cols.map((c) => formatSqlLiteral(rec[c])).join(', ');
      lines.push(`INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${valList});`);
    }
    lines.push('');
  }

  // 3. Recompute tx_global_stats so direct `wrangler d1 execute` stays 100% consistent
  lines.push('-- 3. Rebuild transaction global counters');
  lines.push('DELETE FROM "tx_global_stats";');
  lines.push(
    `INSERT INTO "tx_global_stats" ("id", "total_count", "wh_success_count", "wh_failed_count") ` +
      `SELECT 1, COUNT(*), ` +
      `COALESCE(SUM(CASE WHEN webhook_status = 'success' THEN 1 ELSE 0 END), 0), ` +
      `COALESCE(SUM(CASE WHEN webhook_status IN ('failed', 'dead', 'partial') THEN 1 ELSE 0 END), 0) ` +
      `FROM "transactions";`,
  );
  lines.push('');
  lines.push('-- 4. Rebuild account balance snapshots');
  lines.push('DELETE FROM "account_balance_snapshots";');
  lines.push(
    `INSERT OR REPLACE INTO "account_balance_snapshots" ` +
      `("bank_code", "account_number", "bank_name", "last_tx_at", "latest_balance", "latest_balance_at", "latest_balance_tx_id") ` +
      `WITH latest_tx AS (` +
      `SELECT COALESCE(bank_code, '') AS bank_code, COALESCE(account_number, '') AS account_number, ` +
      `bank_name, transaction_date AS last_tx_at, ` +
      `ROW_NUMBER() OVER (PARTITION BY COALESCE(bank_code, ''), COALESCE(account_number, '') ORDER BY transaction_date DESC, id DESC) AS rn ` +
      `FROM "transactions"), latest_bal AS (` +
      `SELECT COALESCE(bank_code, '') AS bank_code, COALESCE(account_number, '') AS account_number, ` +
      `bank_name, balance_after, transaction_date AS latest_balance_at, id AS latest_balance_tx_id, ` +
      `ROW_NUMBER() OVER (PARTITION BY COALESCE(bank_code, ''), COALESCE(account_number, '') ORDER BY transaction_date DESC, id DESC) AS rn ` +
      `FROM "transactions" WHERE balance_after IS NOT NULL) ` +
      `SELECT t.bank_code, t.account_number, COALESCE(b.bank_name, t.bank_name), ` +
      `t.last_tx_at, b.balance_after, b.latest_balance_at, b.latest_balance_tx_id ` +
      `FROM latest_tx t ` +
      `LEFT JOIN latest_bal b ON b.bank_code = t.bank_code AND b.account_number = t.account_number AND b.rn = 1 ` +
      `WHERE t.rn = 1;`,
  );
  lines.push('');

  return lines.join('\n');
}

/**
 * Splits SQL text into individual statements while respecting single/double-quoted strings
 * and `--` / `/* ... *\/` comments.
 */
function splitSqlStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let i = 0;
  const n = sql.length;
  let inSingle = false;
  let inDouble = false;

  while (i < n) {
    const ch = sql[i];
    const next = i + 1 < n ? sql[i + 1] : '';

    if (inSingle) {
      cur += ch;
      if (ch === "'" && next === "'") {
        cur += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }

    if (inDouble) {
      cur += ch;
      if (ch === '"' && next === '"') {
        cur += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }

    // Line comment -- ...
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < n && sql[i] !== '\n') i += 1;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n - 1 && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      cur += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      cur += ch;
      i += 1;
      continue;
    }

    if (ch === ';') {
      const trimmed = cur.trim();
      if (trimmed) out.push(trimmed);
      cur = '';
      i += 1;
      continue;
    }

    cur += ch;
    i += 1;
  }

  const tail = cur.trim();
  if (tail) out.push(tail);
  return out;
}

function unquoteIdent(ident: string): string {
  const t = ident.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith('`') && t.endsWith('`'))) {
    return t.slice(1, -1).replace(/""/g, '"');
  }
  if (t.startsWith('[') && t.endsWith(']')) {
    return t.slice(1, -1);
  }
  return t;
}

function parseSqlValueToken(raw: string): unknown {
  const t = raw.trim();
  if (!t || /^NULL$/i.test(t)) return null;
  if (/^TRUE$/i.test(t)) return 1;
  if (/^FALSE$/i.test(t)) return 0;
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) {
    return t.slice(1, -1).replace(/''/g, "'");
  }
  if (/^[+-]?\d+(?:\.\d+)?$/.test(t)) {
    const num = Number(t);
    if (Number.isFinite(num)) return num;
  }
  return t;
}

/**
 * Parses one or more `(v1, v2, ...), (v3, v4, ...)` tuples after VALUES.
 */
function parseValuesTuples(valuesPart: string): unknown[][] {
  const tuples: unknown[][] = [];
  let i = 0;
  const n = valuesPart.length;

  while (i < n) {
    while (i < n && /[\s,]/.test(valuesPart[i])) i += 1;
    if (i >= n) break;
    if (valuesPart[i] !== '(') break;
    i += 1; // skip '('

    const row: unknown[] = [];
    let token = '';
    let inSingle = false;
    let depth = 0;

    while (i < n) {
      const ch = valuesPart[i];
      const next = i + 1 < n ? valuesPart[i + 1] : '';

      if (inSingle) {
        token += ch;
        if (ch === "'" && next === "'") {
          token += next;
          i += 2;
          continue;
        }
        if (ch === "'") inSingle = false;
        i += 1;
        continue;
      }

      if (ch === "'") {
        inSingle = true;
        token += ch;
        i += 1;
        continue;
      }
      if (ch === '(') {
        depth += 1;
        token += ch;
        i += 1;
        continue;
      }
      if (ch === ')') {
        if (depth === 0) {
          row.push(parseSqlValueToken(token));
          i += 1;
          break;
        }
        depth -= 1;
        token += ch;
        i += 1;
        continue;
      }
      if (ch === ',' && depth === 0) {
        row.push(parseSqlValueToken(token));
        token = '';
        i += 1;
        continue;
      }

      token += ch;
      i += 1;
    }

    if (row.length > 0) tuples.push(row);
  }

  return tuples;
}

/**
 * Safely parses a `.sql` backup file into a structured `FullBackupPayload`
 * without executing arbitrary DDL/SQL statements directly on D1.
 */
export function parseSqlBackupToPayload(sqlText: string): FullBackupPayload {
  if (!sqlText || typeof sqlText !== 'string') {
    throw new Error('Nội dung tệp SQL không hợp lệ');
  }

  const exportedAtMatch = sqlText.match(/^--\s*exported_at:\s*(.+)$/m);
  const includeSecretsMatch = sqlText.match(/^--\s*include_secrets:\s*(true|false)/im);

  const tables: Record<string, Array<Record<string, unknown>>> = {};
  for (const t of SQL_BACKUP_TABLES_ORDER) {
    tables[t] = [];
  }

  const statements = splitSqlStatements(sqlText);
  let totalRows = 0;

  for (const stmt of statements) {
    const m = stmt.match(
      /^INSERT(?:\s+OR\s+(?:REPLACE|IGNORE))?\s+INTO\s+("[^"]+"|`[^`]+`|\[[^\]]+\]|[a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]+)\)\s*VALUES\s*([\s\S]+)$/i,
    );
    if (!m) continue;

    const tableName = unquoteIdent(m[1]).toLowerCase();
    if (!ALLOWED_SQL_TABLES.has(tableName)) continue;

    const cols = m[2].split(',').map((c) => unquoteIdent(c)).filter(Boolean);
    if (cols.length === 0) continue;

    const tuples = parseValuesTuples(m[3]);
    for (const tuple of tuples) {
      if (tuple.length !== cols.length) continue;
      const rec: Record<string, unknown> = {};
      for (let idx = 0; idx < cols.length; idx += 1) {
        rec[cols[idx]] = tuple[idx];
      }
      tables[tableName].push(rec);
      totalRows += 1;
    }
  }

  if (totalRows === 0) {
    throw new Error(
      'Không tìm thấy dữ liệu INSERT hợp lệ cho các bảng của finmark trong tệp .sql này',
    );
  }

  const counts: Record<string, number> = {};
  for (const t of SQL_BACKUP_TABLES_ORDER) {
    counts[t] = tables[t].length;
  }

  return {
    format: 'finmark-backup',
    version: 1,
    exported_at: exportedAtMatch ? exportedAtMatch[1].trim() : new Date().toISOString(),
    include_secrets: includeSecretsMatch ? includeSecretsMatch[1].toLowerCase() === 'true' : true,
    counts,
    tables,
  };
}
