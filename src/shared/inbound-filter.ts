import { validateSafeRegex } from './universal-parser';

export type InboundFilterField = 'sender' | 'subject' | 'body' | 'channel' | 'raw';
export type InboundFilterOperator = 'contains' | 'not_contains' | 'equals' | 'starts_with' | 'regex';
export type InboundFilterAction = 'skip' | 'skip_ai' | 'allow' | 'log';
export type InboundFilterMatchMode = 'all' | 'any';

export interface InboundFilterCondition {
  id: string;
  field: InboundFilterField;
  operator: InboundFilterOperator;
  value: string;
}

export interface InboundFilterRule {
  id: string;
  name: string;
  enabled: boolean;
  action: InboundFilterAction;
  /** Chỉ áp dụng khi action === 'skip': nếu true thì bỏ hẳn, không ghi dòng skipped vào inbound_events (0 D1 write). */
  drop_event?: boolean;
  match_mode: InboundFilterMatchMode;
  case_insensitive: boolean;
  fold_vi: boolean;
  conditions: InboundFilterCondition[];
  is_default?: boolean;
}

export interface InboundFilterConfig {
  enabled: boolean;
  rules: InboundFilterRule[];
}

export interface InboundFilterInput {
  sender?: string | null;
  subject?: string | null;
  body?: string | null;
  channel?: string | null;
  raw?: string | null;
}

export interface InboundFilterEvalResult {
  matched: boolean;
  rule: InboundFilterRule | null;
  action: InboundFilterAction | 'none';
  matched_condition_id: string | null;
  reason: string | null;
  log_rules: Array<{ id: string; name: string }>;
}

export const MAX_INBOUND_FILTER_RULES = 50;
export const MAX_INBOUND_FILTER_CONDITIONS = 10;
export const MAX_INBOUND_FILTER_VALUE_LEN = 1024;
export const MAX_INBOUND_FILTER_JSON_LEN = 64_000;

export function foldViForFilter(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function makeCond(
  id: string,
  field: InboundFilterField,
  operator: InboundFilterOperator,
  value: string,
): InboundFilterCondition {
  return { id, field, operator, value };
}

export const DEFAULT_INBOUND_FILTER_RULES: InboundFilterRule[] = [
  {
    id: 'default_otp_security',
    name: 'OTP & Cảnh báo bảo mật',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_otp_1',
        'raw',
        'regex',
        '(otp|ma xac thuc|verification code|security code|one-time password|khong chia se|do not share|never share|login alert|new sign-in)',
      ),
    ],
  },
  {
    id: 'default_tpbank_share',
    name: 'TPBank chia sẻ biến động số dư',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'all',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond('c_tpb_1', 'sender', 'contains', 'tpbank'),
      makeCond('c_tpb_2', 'raw', 'contains', 'chia se bien dong so du'),
    ],
  },
  {
    id: 'default_promos_ads',
    name: 'Khuyến mãi, ưu đãi & quảng cáo',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_promo_1',
        'raw',
        'regex',
        '(kham pha ngay|xem ngay|explore now|learn more|apply now|quay so|lucky draw|tang den|tang toi|tang phi|giam den|giam toi|flash sale|san ve|rinh ve|viezone|cashback up to|hoan toi|hoan den|hoan tien den|hoan tien toi|hoan tien len den|uu dai|khuyen mai|voucher|ma giam|dat phong|kiem tien|tien trieu|gioi thieu ban be|dung bo lo)',
      ),
      makeCond(
        'c_promo_2',
        'raw',
        'regex',
        '(the ap dung|thoi gian chuong trinh|thoi gian uu dai|them data|goi cuoc|than so hoc|mo khoa van menh|khong phai giao dich)',
      ),
    ],
  },
  {
    id: 'default_loans_cards_loyalty',
    name: 'Mời vay, mở thẻ & tích điểm',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_loan_1',
        'raw',
        'regex',
        '(von san co|lai chi tu|phe duyet tu dong|can tien truoc ngay luong|rut tien mat 0 phi|mo the|dung the|tien le sinh loi|tien cua ban van dang|sinh loi nhan tenh|tich diem|starpoint|thuong ngay|nhan qua|mo tai khoan chung khoan)',
      ),
      makeCond(
        'c_loan_2',
        'raw',
        'regex',
        '(vao app|chuyen khoan ngay|mo app ngay)',
      ),
    ],
  },
  {
    id: 'default_due_failed_reports',
    name: 'Nhắc sao kê, giao dịch lỗi & báo cáo',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_due_1',
        'raw',
        'regex',
        '(den ky thanh toan|bill due|payment due|declined|unsuccessful|giao dich khong the thuc hien|tom tat sao ke the tin dung|chua xem bao cao|dieu chinh chi tieu|monthly report|spending report)',
      ),
    ],
  },
  {
    id: 'default_maintenance',
    name: 'Bảo trì & nâng cấp hệ thống',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond('c_maint_1', 'raw', 'regex', '(nang cap he thong|bao tri|gian doan)'),
    ],
  },
];

export const DEFAULT_INBOUND_FILTER_CONFIG: InboundFilterConfig = {
  enabled: true,
  rules: DEFAULT_INBOUND_FILTER_RULES,
};

const VALID_FIELDS = new Set<InboundFilterField>(['sender', 'subject', 'body', 'channel', 'raw']);
const VALID_OPS = new Set<InboundFilterOperator>(['contains', 'not_contains', 'equals', 'starts_with', 'regex']);
const VALID_ACTIONS = new Set<InboundFilterAction>(['skip', 'skip_ai', 'allow', 'log']);

function sanitizeId(raw: unknown, fallback: string): string {
  const s = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  return s || fallback;
}

export function sanitizeInboundFilterConfig(raw: unknown): InboundFilterConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      enabled: DEFAULT_INBOUND_FILTER_CONFIG.enabled,
      rules: DEFAULT_INBOUND_FILTER_RULES.map((r) => ({
        ...r,
        conditions: r.conditions.map((c) => ({ ...c })),
      })),
    };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true;
  if (!Array.isArray(obj.rules)) {
    return {
      enabled,
      rules: DEFAULT_INBOUND_FILTER_RULES.map((r) => ({
        ...r,
        conditions: r.conditions.map((c) => ({ ...c })),
      })),
    };
  }

  const rules: InboundFilterRule[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < Math.min(obj.rules.length, MAX_INBOUND_FILTER_RULES); i++) {
    const r = obj.rules[i];
    if (!r || typeof r !== 'object') continue;
    const ro = r as Record<string, unknown>;
    let id = sanitizeId(ro.id, `rule_${i + 1}`);
    while (seenIds.has(id)) id = `${id}_${i + 1}`;
    seenIds.add(id);

    const name = String(ro.name ?? '').trim().slice(0, 80) || `Quy tắc ${i + 1}`;
    const action: InboundFilterAction = VALID_ACTIONS.has(ro.action as InboundFilterAction)
      ? (ro.action as InboundFilterAction)
      : 'skip';
    const match_mode: InboundFilterMatchMode = ro.match_mode === 'all' ? 'all' : 'any';
    const case_insensitive = typeof ro.case_insensitive === 'boolean' ? ro.case_insensitive : true;
    const fold_vi = typeof ro.fold_vi === 'boolean' ? ro.fold_vi : true;
    const ruleEnabled = typeof ro.enabled === 'boolean' ? ro.enabled : true;
    const drop_event = action === 'skip' ? Boolean(ro.drop_event) : false;
    const is_default = Boolean(ro.is_default);

    const rawConds = Array.isArray(ro.conditions) ? ro.conditions : [];
    const conditions: InboundFilterCondition[] = [];
    for (let j = 0; j < Math.min(rawConds.length, MAX_INBOUND_FILTER_CONDITIONS); j++) {
      const c = rawConds[j];
      if (!c || typeof c !== 'object') continue;
      const co = c as Record<string, unknown>;
      const field: InboundFilterField = VALID_FIELDS.has(co.field as InboundFilterField)
        ? (co.field as InboundFilterField)
        : 'raw';
      const operator: InboundFilterOperator = VALID_OPS.has(co.operator as InboundFilterOperator)
        ? (co.operator as InboundFilterOperator)
        : 'contains';
      const value = String(co.value ?? '').trim().slice(0, MAX_INBOUND_FILTER_VALUE_LEN);
      if (!value) continue;
      conditions.push({
        id: sanitizeId(co.id, `${id}_c${j + 1}`),
        field,
        operator,
        value,
      });
    }

    rules.push({
      id,
      name,
      enabled: ruleEnabled,
      action,
      drop_event,
      match_mode,
      case_insensitive,
      fold_vi,
      conditions,
      is_default,
    });
  }

  return { enabled, rules };
}

export function parseInboundFilterConfig(json: string | null | undefined): InboundFilterConfig {
  const raw = typeof json === 'string' ? json.trim() : '';
  if (!raw) {
    return sanitizeInboundFilterConfig(null);
  }
  try {
    return sanitizeInboundFilterConfig(JSON.parse(raw));
  } catch {
    return sanitizeInboundFilterConfig(null);
  }
}

export function serializeInboundFilterConfig(config: InboundFilterConfig): string {
  const clean = sanitizeInboundFilterConfig(config);
  const str = JSON.stringify(clean);
  if (str.length > MAX_INBOUND_FILTER_JSON_LEN) {
    throw new Error(`Cấu hình quy tắc lọc quá lớn (tối đa ${MAX_INBOUND_FILTER_JSON_LEN} ký tự)`);
  }
  return str;
}

export function validateFilterConditionRegex(value: string): { ok: boolean; error?: string } {
  const trimmed = String(value || '').trim();
  if (!trimmed) return { ok: false, error: 'Biểu thức regex không được để trống' };
  const safe = validateSafeRegex(trimmed);
  if (!safe.safe) return { ok: false, error: safe.error || 'Regex không an toàn' };
  return { ok: true };
}

export function isBroadFilterRule(rule: InboundFilterRule): boolean {
  if (rule.action !== 'skip') return false;
  if (rule.conditions.length !== 1) return false;
  const c = rule.conditions[0];
  if (c.field !== 'raw' && c.field !== 'body' && c.field !== 'subject') return false;
  if (c.operator === 'contains' && c.value.trim().length < 4) return true;
  if (c.operator === 'regex') {
    const folded = foldViForFilter(c.value).toLowerCase();
    return /\b(giao dich|thanh toan|chuyen khoan|vnd|so du)\b/.test(folded) && !/khong|thieu|bo lo|den ky/.test(folded);
  }
  return false;
}

const regexCompileCache = new Map<string, RegExp | null>();
const MAX_REGEX_CACHE = 300;

function getCompiledRegex(pattern: string, caseInsensitive: boolean): RegExp | null {
  const key = `${caseInsensitive ? 'i' : ''}:${pattern}`;
  if (regexCompileCache.has(key)) return regexCompileCache.get(key) ?? null;
  const safe = validateSafeRegex(pattern);
  if (!safe.safe) {
    if (regexCompileCache.size >= MAX_REGEX_CACHE) regexCompileCache.clear();
    regexCompileCache.set(key, null);
    return null;
  }
  try {
    const re = new RegExp(pattern, caseInsensitive ? 'i' : '');
    if (regexCompileCache.size >= MAX_REGEX_CACHE) regexCompileCache.clear();
    regexCompileCache.set(key, re);
    return re;
  } catch {
    if (regexCompileCache.size >= MAX_REGEX_CACHE) regexCompileCache.clear();
    regexCompileCache.set(key, null);
    return null;
  }
}

function getFieldValue(input: InboundFilterInput, field: InboundFilterField): string {
  if (field === 'sender') return String(input.sender ?? '');
  if (field === 'subject') return String(input.subject ?? '');
  if (field === 'body') return String(input.body ?? '');
  if (field === 'channel') return String(input.channel ?? '');
  if (input.raw) return String(input.raw);
  return [input.sender, input.subject, input.body].filter(Boolean).join('\n');
}

function normalizeForCompare(text: string, caseInsensitive: boolean, foldVi: boolean): string {
  let out = text;
  if (foldVi) out = foldViForFilter(out);
  if (caseInsensitive) out = out.toLowerCase();
  return out;
}

function matchCondition(
  cond: InboundFilterCondition,
  input: InboundFilterInput,
  caseInsensitive: boolean,
  foldVi: boolean,
): boolean {
  const haystack = normalizeForCompare(getFieldValue(input, cond.field), caseInsensitive, foldVi);
  if (cond.operator === 'regex') {
    const pattern = foldVi ? foldViForFilter(cond.value) : cond.value;
    const re = getCompiledRegex(pattern, caseInsensitive);
    if (!re) return false;
    return re.test(haystack);
  }
  const needle = normalizeForCompare(cond.value, caseInsensitive, foldVi);
  if (!needle) return false;
  if (cond.operator === 'contains') return haystack.includes(needle);
  if (cond.operator === 'not_contains') return !haystack.includes(needle);
  if (cond.operator === 'equals') return haystack.trim() === needle.trim();
  if (cond.operator === 'starts_with') return haystack.trimStart().startsWith(needle);
  return false;
}

export function evaluateInboundFilter(
  config: InboundFilterConfig,
  input: InboundFilterInput,
): InboundFilterEvalResult {
  const log_rules: Array<{ id: string; name: string }> = [];
  if (!config || !config.enabled || !Array.isArray(config.rules) || config.rules.length === 0) {
    return { matched: false, rule: null, action: 'none', matched_condition_id: null, reason: null, log_rules };
  }

  for (const rule of config.rules) {
    if (!rule.enabled || rule.conditions.length === 0) continue;

    let firstMatchedCondId: string | null = null;
    const matched =
      rule.match_mode === 'all'
        ? rule.conditions.every((c) => {
            const ok = matchCondition(c, input, rule.case_insensitive, rule.fold_vi);
            if (ok && !firstMatchedCondId) firstMatchedCondId = c.id;
            return ok;
          })
        : rule.conditions.some((c) => {
            const ok = matchCondition(c, input, rule.case_insensitive, rule.fold_vi);
            if (ok) {
              firstMatchedCondId = c.id;
              return true;
            }
            return false;
          });

    if (!matched) continue;

    if (rule.action === 'log') {
      log_rules.push({ id: rule.id, name: rule.name });
      continue;
    }

    return {
      matched: true,
      rule,
      action: rule.action,
      matched_condition_id: firstMatchedCondId,
      reason: `[FILTER:${rule.id}] ${rule.name}`,
      log_rules,
    };
  }

  return {
    matched: false,
    rule: null,
    action: 'none',
    matched_condition_id: null,
    reason: null,
    log_rules,
  };
}

/**
 * Trích xuất nhãn rule ID từ error_message để thống kê số lần khớp mà không tốn D1 write.
 */
export function extractFilterRuleIdFromMessage(errorMessage: string | null | undefined): string | null {
  if (!errorMessage) return null;
  const m = errorMessage.match(/^\[FILTER:([a-zA-Z0-9_-]{1,64})\]/);
  return m ? m[1] : null;
}

/**
 * Tự sinh chuỗi regex loại trừ cho MacroDroid từ các quy tắc đang bật (action = 'skip').
 */
export function buildMacroDroidExcludeRegex(config: InboundFilterConfig): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const pushPart = (p: string) => {
    const clean = p.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    parts.push(clean);
  };

  for (const rule of config.rules || []) {
    if (!rule.enabled || rule.action !== 'skip') continue;
    // Bỏ qua rule AND nhiều điều kiện có sender để tránh chặn nhầm toàn hệ thống trên MacroDroid
    if (rule.match_mode === 'all' && rule.conditions.some((c) => c.field === 'sender')) continue;
    for (const c of rule.conditions) {
      if (c.field !== 'raw' && c.field !== 'subject' && c.field !== 'body') continue;
      if (c.operator === 'regex') {
        const inner = c.value.trim().replace(/^\(([^()]+)\)$/, '$1');
        if (inner) pushPart(inner);
      } else if (c.operator === 'contains') {
        const escaped = c.value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (escaped) pushPart(escaped);
      }
    }
  }

  if (parts.length === 0) return '';
  return `(?is).*(${parts.join('|')}).*`;
}
