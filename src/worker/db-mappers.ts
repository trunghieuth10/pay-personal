import type {
  ParseMethod,
  TransactionRecord,
  WebhookDeliveryRecord,
  WebhookRule,
} from '../shared/types';

export const LOGIN_WINDOW_SEC = 15 * 60;

export const TX_SUMMARY_COLUMNS =
  'id, tx_code, order_id, reference_code, amount, bank_code, bank_name, account_number, sender_name, transaction_type, transaction_date, description, note, balance_after, parse_method, source, webhook_status, exclude_from_report, wallet_id, category_id, created_at';

export function parseJsonArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v));
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function mapWebhookRow(row: Record<string, unknown>): WebhookRule {
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    url: String(row.url || ''),
    http_method: String(row.http_method || 'POST'),
    payload_format: (row.payload_format as WebhookRule['payload_format']) || 'sepay',
    auth_type: (row.auth_type as WebhookRule['auth_type']) || 'hmac',
    secret_key: row.secret_key ? String(row.secret_key) : null,
    api_key: row.api_key ? String(row.api_key) : null,
    extra_headers: row.extra_headers ? String(row.extra_headers) : null,
    custom_template: row.custom_template ? String(row.custom_template) : null,
    filter_type: (row.filter_type as WebhookRule['filter_type']) || 'credit',
    filter_banks: parseJsonArray(row.filter_banks),
    filter_account: row.filter_account ? String(row.filter_account) : null,
    code_prefixes: parseJsonArray(row.code_prefixes),
    only_with_code: Boolean(Number(row.only_with_code)),
    min_amount: Number(row.min_amount || 0),
    require_sepay_ack: Boolean(Number(row.require_sepay_ack)),
    is_active: Boolean(Number(row.is_active)),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export function mapTransactionRow(row: Record<string, unknown>): TransactionRecord {
  return {
    id: Number(row.id),
    tx_code: row.tx_code ? String(row.tx_code) : null,
    order_id: row.order_id ? String(row.order_id) : null,
    reference_code: row.reference_code ? String(row.reference_code) : null,
    amount: Number(row.amount || 0),
    bank_code: String(row.bank_code || 'OTHER'),
    bank_name: String(row.bank_name || 'Ngân hàng'),
    account_number: row.account_number ? String(row.account_number) : null,
    sender_name: row.sender_name ? String(row.sender_name) : null,
    transaction_type: row.transaction_type === 'debit' ? 'debit' : 'credit',
    transaction_date: String(row.transaction_date || ''),
    description: row.description ? String(row.description) : null,
    note: row.note ? String(row.note) : null,
    balance_after: row.balance_after !== null && row.balance_after !== undefined ? Number(row.balance_after) : null,
    parse_method: row.parse_method ? (String(row.parse_method) as ParseMethod) : null,
    source: String(row.source || 'email'),
    webhook_status: String(row.webhook_status || 'pending'),
    exclude_from_report: Boolean(Number(row.exclude_from_report || 0)),
    wallet_id: row.wallet_id !== null && row.wallet_id !== undefined ? Number(row.wallet_id) : null,
    category_id: row.category_id !== null && row.category_id !== undefined ? Number(row.category_id) : null,
    image_data_url: row.image_data_url ? String(row.image_data_url) : null,
    raw_data: row.raw_data ? String(row.raw_data) : null,
    created_at: String(row.created_at || ''),
  };
}

export function mapDeliveryRow(row: Record<string, unknown>): WebhookDeliveryRecord {
  return {
    id: Number(row.id),
    transaction_id: row.transaction_id !== null && row.transaction_id !== undefined ? Number(row.transaction_id) : null,
    webhook_id: Number(row.webhook_id),
    webhook_name: String(row.webhook_name || ''),
    url: String(row.url || ''),
    payload_json: String(row.payload_json || '{}'),
    request_headers_json: row.request_headers_json ? String(row.request_headers_json) : null,
    status: (row.status as WebhookDeliveryRecord['status']) || 'pending',
    response_code: row.response_code !== null && row.response_code !== undefined ? Number(row.response_code) : null,
    response_body: row.response_body ? String(row.response_body) : null,
    response_time_ms: row.response_time_ms !== null && row.response_time_ms !== undefined ? Number(row.response_time_ms) : null,
    error_code: row.error_code ? String(row.error_code) : null,
    error_message: row.error_message ? String(row.error_message) : null,
    attempt_number: Number(row.attempt_number || 0),
    next_attempt_at: String(row.next_attempt_at || ''),
    last_attempt_at: row.last_attempt_at ? String(row.last_attempt_at) : null,
    created_at: String(row.created_at || ''),
  };
}
