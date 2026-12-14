export const DEFAULT_RECEIPT_SCAN_PROMPT =
  'Extract Vietnamese bank transfer receipt or store bill JSON only: {"is_receipt":boolean,"amount":number|null,"transaction_type":"debit"|"credit","description":string|null,"bank_name":string|null,"reference_code":string|null,"transaction_date":string|null,"merchant_or_counterparty":string|null,"confidence":0-1}. amount=integer VND. debit=expense/transfer out, credit=money received.';

export const MAX_RECEIPT_SCAN_PROMPT_LEN = 2000;

export function sanitizeReceiptScanPrompt(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_RECEIPT_SCAN_PROMPT_LEN);
  if (!cleaned || cleaned === DEFAULT_RECEIPT_SCAN_PROMPT) return '';
  return cleaned;
}

export function resolveReceiptScanPrompt(custom?: string | null): string {
  const sanitized = sanitizeReceiptScanPrompt(custom);
  return sanitized || DEFAULT_RECEIPT_SCAN_PROMPT;
}
