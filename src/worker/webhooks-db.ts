import type { WebhookDeliveryRecord, WebhookRule } from '../shared/types';
import { ensureSchema } from './db';
import { mapDeliveryRow, mapWebhookRow } from './db-mappers';
import { assertAllowedWebhookUrl } from './dispatcher';
import { isMaskedSecretPlaceholder } from './openai-compat';

export async function listWebhooks(db: D1Database, onlyActive = false): Promise<WebhookRule[]> {
  await ensureSchema(db);
  const sql = onlyActive
    ? 'SELECT * FROM webhooks WHERE is_active = 1 ORDER BY id ASC'
    : 'SELECT * FROM webhooks ORDER BY id DESC';
  const { results } = await db.prepare(sql).all<Record<string, unknown>>();
  return results.map(mapWebhookRow);
}

export async function getWebhookById(db: D1Database, id: number): Promise<WebhookRule | null> {
  await ensureSchema(db);
  const row = await db.prepare('SELECT * FROM webhooks WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return row ? mapWebhookRow(row) : null;
}

const VALID_PAYLOAD_FORMATS = new Set(['sepay', 'standard', 'custom']);
const VALID_AUTH_TYPES = new Set(['hmac', 'api_key', 'bearer', 'none']);
const VALID_FILTER_TYPES = new Set(['credit', 'debit', 'both']);

function sanitizeStringArray(val: unknown, fieldName: string): string[] {
  if (val === undefined || val === null) return [];
  if (!Array.isArray(val)) throw new Error(`Trường ${fieldName} phải là một mảng chuỗi`);
  return val.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
}

export async function createWebhook(db: D1Database, input: Partial<WebhookRule>): Promise<WebhookRule> {
  await ensureSchema(db);
  const now = new Date().toISOString();
  const payloadFormat = input.payload_format || 'sepay';
  const authType = input.auth_type || 'hmac';
  const filterType = input.filter_type || 'credit';
  if (!VALID_PAYLOAD_FORMATS.has(payloadFormat)) throw new Error('Định dạng payload_format không hợp lệ');
  if (!VALID_AUTH_TYPES.has(authType)) throw new Error('Loại xác thực auth_type không hợp lệ');
  if (!VALID_FILTER_TYPES.has(filterType)) throw new Error('Loại lọc filter_type không hợp lệ');
  const filterBanks = sanitizeStringArray(input.filter_banks, 'filter_banks');
  const codePrefixes = sanitizeStringArray(input.code_prefixes, 'code_prefixes');
  const rawMinAmt = Number(input.min_amount || 0);
  const minAmount = Number.isFinite(rawMinAmt) ? Math.max(0, rawMinAmt) : 0;

  const res = await db
    .prepare(
      `INSERT INTO webhooks (
        name, url, http_method, payload_format, auth_type, secret_key, api_key,
        extra_headers, custom_template, filter_type, filter_banks, filter_account,
        code_prefixes, only_with_code, min_amount, require_sepay_ack, is_active,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      String(input.name || 'Webhook').trim(),
      String(input.url || '').trim(),
      String(input.http_method || 'POST').toUpperCase(),
      payloadFormat,
      authType,
      input.secret_key ?? null,
      input.api_key ?? null,
      input.extra_headers ?? null,
      input.custom_template ?? null,
      filterType,
      JSON.stringify(filterBanks),
      typeof input.filter_account === 'string' ? input.filter_account.trim() || null : null,
      JSON.stringify(codePrefixes),
      input.only_with_code ? 1 : 0,
      minAmount,
      input.require_sepay_ack ? 1 : 0,
      input.is_active === undefined ? 1 : input.is_active ? 1 : 0,
      now,
      now,
    )
    .run();
  const created = await getWebhookById(db, Number(res.meta.last_row_id));
  if (!created) throw new Error('Không thể tạo webhook');
  return created;
}

export async function updateWebhook(
  db: D1Database,
  id: number,
  patch: Partial<WebhookRule>,
  allowLocal = false,
): Promise<WebhookRule | null> {
  const existing = await getWebhookById(db, id);
  if (!existing) return null;

  const cleanPatchSecret =
    patch.secret_key !== undefined &&
    (patch.secret_key === null || !isMaskedSecretPlaceholder(String(patch.secret_key)))
      ? patch.secret_key
      : undefined;
  const cleanPatchApiKey =
    patch.api_key !== undefined &&
    (patch.api_key === null || !isMaskedSecretPlaceholder(String(patch.api_key)))
      ? patch.api_key
      : undefined;

  const merged = {
    ...existing,
    ...patch,
    secret_key: cleanPatchSecret !== undefined ? cleanPatchSecret : existing.secret_key,
    api_key: cleanPatchApiKey !== undefined ? cleanPatchApiKey : existing.api_key,
  };
  if (!VALID_PAYLOAD_FORMATS.has(merged.payload_format)) throw new Error('Định dạng payload_format không hợp lệ');
  if (!VALID_AUTH_TYPES.has(merged.auth_type)) throw new Error('Loại xác thực auth_type không hợp lệ');
  if (!VALID_FILTER_TYPES.has(merged.filter_type)) throw new Error('Loại lọc filter_type không hợp lệ');
  const filterBanks = sanitizeStringArray(merged.filter_banks, 'filter_banks');
  const codePrefixes = sanitizeStringArray(merged.code_prefixes, 'code_prefixes');
  const rawMinAmt = Number(merged.min_amount || 0);
  const minAmount = Number.isFinite(rawMinAmt) ? Math.max(0, rawMinAmt) : 0;

  if (patch.url !== undefined) {
    const newOrigin = assertAllowedWebhookUrl(String(merged.url || '').trim(), allowLocal).origin.toLowerCase();
    let oldOrigin: string | null = null;
    try {
      oldOrigin = assertAllowedWebhookUrl(String(existing.url || '').trim(), allowLocal).origin.toLowerCase();
    } catch {
      oldOrigin = null;
    }
    if (oldOrigin !== newOrigin) {
      const carriesApiKey =
        Boolean(existing.api_key && existing.api_key.trim()) &&
        cleanPatchApiKey === undefined &&
        (merged.auth_type === 'api_key' || merged.auth_type === 'bearer');
      const carriesSecretKey =
        Boolean(existing.secret_key && existing.secret_key.trim()) &&
        cleanPatchSecret === undefined &&
        merged.auth_type === 'hmac';
      const carriesExtraHeaders =
        Boolean(existing.extra_headers && existing.extra_headers.trim()) && patch.extra_headers === undefined;
      if (carriesApiKey || carriesSecretKey || carriesExtraHeaders) {
        throw new Error(
          'Khi đổi tên miền URL đích của Webhook, vui lòng nhập lại khoá xác thực / extra_headers tương ứng (hoặc chuyển sang auth_type = none) để bảo vệ thông tin bí mật',
        );
      }
      if (cleanPatchApiKey === undefined) merged.api_key = null;
      if (cleanPatchSecret === undefined) merged.secret_key = null;
      if (patch.extra_headers === undefined) merged.extra_headers = null;
    }
  }

  const now = new Date().toISOString();

  await db
    .prepare(
      `UPDATE webhooks SET
        name = ?, url = ?, http_method = ?, payload_format = ?, auth_type = ?,
        secret_key = ?, api_key = ?, extra_headers = ?, custom_template = ?,
        filter_type = ?, filter_banks = ?, filter_account = ?, code_prefixes = ?,
        only_with_code = ?, min_amount = ?, require_sepay_ack = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      String(merged.name).trim(),
      String(merged.url).trim(),
      String(merged.http_method || 'POST').toUpperCase(),
      merged.payload_format,
      merged.auth_type,
      merged.secret_key ?? null,
      merged.api_key ?? null,
      merged.extra_headers ?? null,
      merged.custom_template ?? null,
      merged.filter_type,
      JSON.stringify(filterBanks),
      typeof merged.filter_account === 'string' ? merged.filter_account.trim() || null : null,
      JSON.stringify(codePrefixes),
      merged.only_with_code ? 1 : 0,
      minAmount,
      merged.require_sepay_ack ? 1 : 0,
      merged.is_active ? 1 : 0,
      now,
      id,
    )
    .run();

  return getWebhookById(db, id);
}

export async function listDeliveries(
  db: D1Database,
  limit = 50,
  status?: string,
): Promise<WebhookDeliveryRecord[]> {
  await ensureSchema(db);
  const capped = Math.min(200, Math.max(1, limit));
  if (status) {
    const { results } = await db
      .prepare('SELECT * FROM webhook_deliveries WHERE status = ? ORDER BY id DESC LIMIT ?')
      .bind(status, capped)
      .all<Record<string, unknown>>();
    return results.map(mapDeliveryRow);
  }
  const { results } = await db
    .prepare('SELECT * FROM webhook_deliveries ORDER BY id DESC LIMIT ?')
    .bind(capped)
    .all<Record<string, unknown>>();
  return results.map(mapDeliveryRow);
}
