import { validateSafeRegex } from './universal-parser';

export type InboundFilterField = 'sender' | 'subject' | 'body' | 'channel' | 'raw';
export type InboundFilterOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'regex'
  | 'not_regex'
  | 'contains_any'
  | 'not_contains_any'
  | 'starts_with'
  | 'ends_with'
  | 'not_starts_with'
  | 'not_ends_with'
  | 'exists'
  | 'not_exists';
export type InboundFilterAction = 'skip' | 'skip_ai' | 'allow' | 'log';
export type InboundFilterMatchMode = 'all' | 'any';
export type InboundFilterRuleMode = 'builder' | 'expression';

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
  mode?: InboundFilterRuleMode;
  expression?: string;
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
export const MAX_INBOUND_FILTER_VALUE_LEN = 2000;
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

export function splitKeywordList(raw: string): string[] {
  return String(raw || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 6 nhóm quy tắc lọc mặc định theo LOẠI spam (không gắn cứng tên ngân hàng).
 * Dùng toán tử `contains_any` (ngăn cách dòng/dấu phẩy) để người dùng đọc và sửa dễ dàng, không cần nhớ cú pháp `()|`.
 */
export const DEFAULT_INBOUND_FILTER_RULES: InboundFilterRule[] = [
  {
    id: 'default_otp_security',
    name: 'OTP & Cảnh báo bảo mật',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    mode: 'builder',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_otp_1',
        'raw',
        'contains_any',
        [
          'otp',
          'mã xác thực',
          'verification code',
          'security code',
          'one-time password',
          'không chia sẻ',
          'do not share',
          'never share',
          'login alert',
          'new sign-in',
        ].join('\n'),
      ),
    ],
  },
  {
    id: 'default_balance_share',
    name: 'Chia sẻ biến động số dư',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    mode: 'builder',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_share_1',
        'raw',
        'contains_any',
        ['chia sẻ biến động số dư', 'chia se bien dong so du', 'chia sẻ giao dịch'].join('\n'),
      ),
    ],
  },
  {
    id: 'default_promos_ads',
    name: 'Khuyến mãi, ưu đãi & quảng cáo',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    mode: 'builder',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_promo_1',
        'raw',
        'contains_any',
        [
          'khám phá ngay',
          'xem ngay',
          'explore now',
          'learn more',
          'apply now',
          'quay số',
          'lucky draw',
          'tặng đến',
          'tặng tới',
          'tặng phí',
          'giảm đến',
          'giảm tới',
          'flash sale',
          'săn vé',
          'rinh vé',
          'viezone',
          'nhận ngay 01 vé',
          'cashback up to',
          'hoàn tới',
          'hoàn đến',
          'hoàn tiền đến',
          'hoàn tiền tới',
          'hoàn tiền lên đến',
          'ưu đãi',
          'khuyến mãi',
          'voucher',
          'mã giảm',
          'đặt phòng',
          'kiếm tiền',
          'tiền triệu',
          'giới thiệu bạn bè',
          'đừng bỏ lỡ',
          'thẻ áp dụng',
          'thời gian chương trình',
          'thời gian ưu đãi',
          'thêm data',
          'gói cước',
          'thần số học',
          'mở khóa vận mệnh',
          'không phải giao dịch',
        ].join('\n'),
      ),
    ],
  },
  {
    id: 'default_loans_cards_loyalty',
    name: 'Mời vay, trả góp, mở thẻ & tích điểm',
    enabled: true,
    action: 'skip',
    drop_event: false,
    match_mode: 'any',
    mode: 'builder',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_loan_1',
        'raw',
        'contains_any',
        [
          'vốn sẵn có',
          'chi tiêu linh hoạt',
          'lãi chỉ từ',
          'phê duyệt tự động',
          'nhận tư vấn ngay',
          'cần tiền trước ngày lương',
          'rút tiền mặt 0 phí',
          'trả góp dư nợ',
          'cơ hội trả góp',
          'mở thẻ',
          'dùng thẻ',
          'tiền lẻ sinh lời',
          'tiền của bạn vẫn đang',
          'sinh lời nhàn tênh',
          'tích điểm',
          'starpoint',
          'thưởng ngay',
          'nhận quà',
          'mở tài khoản chứng khoán',
          'vào app',
          'chuyển khoản ngay',
          'mở app ngay',
        ].join('\n'),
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
    mode: 'builder',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_due_1',
        'raw',
        'contains_any',
        [
          'đến kỳ thanh toán',
          'bill due',
          'payment due',
          'declined',
          'unsuccessful',
          'giao dịch không thể thực hiện',
          'tóm tắt sao kê thẻ tín dụng',
          'chưa xem báo cáo',
          'điều chỉnh chi tiêu',
          'monthly report',
          'spending report',
        ].join('\n'),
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
    mode: 'builder',
    case_insensitive: true,
    fold_vi: true,
    is_default: true,
    conditions: [
      makeCond(
        'c_maint_1',
        'raw',
        'contains_any',
        ['nâng cấp hệ thống', 'bảo trì', 'gián đoạn'].join('\n'),
      ),
    ],
  },
];

export const DEFAULT_INBOUND_FILTER_CONFIG: InboundFilterConfig = {
  enabled: true,
  rules: DEFAULT_INBOUND_FILTER_RULES,
};

const VALID_FIELDS = new Set<InboundFilterField>(['sender', 'subject', 'body', 'channel', 'raw']);
const VALID_OPS = new Set<InboundFilterOperator>([
  'equals',
  'not_equals',
  'contains',
  'not_contains',
  'regex',
  'not_regex',
  'contains_any',
  'not_contains_any',
  'starts_with',
  'ends_with',
  'not_starts_with',
  'not_ends_with',
  'exists',
  'not_exists',
]);

export function operatorNeedsValue(op: InboundFilterOperator): boolean {
  return op !== 'exists' && op !== 'not_exists';
}

export function operatorUsesList(op: InboundFilterOperator): boolean {
  return op === 'contains_any' || op === 'not_contains_any';
}

export function operatorUsesRegex(op: InboundFilterOperator): boolean {
  return op === 'regex' || op === 'not_regex';
}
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
    const mode: InboundFilterRuleMode = ro.mode === 'expression' ? 'expression' : 'builder';
    const expression =
      typeof ro.expression === 'string' ? ro.expression.trim().slice(0, MAX_INBOUND_FILTER_VALUE_LEN) : undefined;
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
      if (!value && operatorNeedsValue(operator)) continue;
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
      mode,
      expression,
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
  if (!raw) return sanitizeInboundFilterConfig(null);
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
  if (rule.mode === 'expression') return false;
  if (rule.conditions.length !== 1) return false;
  const c = rule.conditions[0];
  if (c.field !== 'raw' && c.field !== 'body' && c.field !== 'subject') return false;
  if (c.operator === 'contains' && c.value.trim().length < 4) return true;
  if (c.operator === 'contains_any') {
    return splitKeywordList(c.value).some((kw) => kw.length < 3);
  }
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
  const rawVal = getFieldValue(input, cond.field);
  if (cond.operator === 'exists') return rawVal.trim().length > 0;
  if (cond.operator === 'not_exists') return rawVal.trim().length === 0;

  const haystack = normalizeForCompare(rawVal, caseInsensitive, foldVi);
  if (cond.operator === 'regex' || cond.operator === 'not_regex') {
    const pattern = foldVi ? foldViForFilter(cond.value) : cond.value;
    const re = getCompiledRegex(pattern, caseInsensitive);
    if (!re) return false;
    const ok = re.test(haystack);
    return cond.operator === 'regex' ? ok : !ok;
  }
  if (cond.operator === 'contains_any' || cond.operator === 'not_contains_any') {
    const keywords = splitKeywordList(cond.value);
    if (keywords.length === 0) return false;
    const anyHit = keywords.some((kw) => haystack.includes(normalizeForCompare(kw, caseInsensitive, foldVi)));
    return cond.operator === 'contains_any' ? anyHit : !anyHit;
  }
  const needle = normalizeForCompare(cond.value, caseInsensitive, foldVi);
  if (!needle) return false;
  if (cond.operator === 'equals') return haystack.trim() === needle.trim();
  if (cond.operator === 'not_equals') return haystack.trim() !== needle.trim();
  if (cond.operator === 'contains') return haystack.includes(needle);
  if (cond.operator === 'not_contains') return !haystack.includes(needle);
  if (cond.operator === 'starts_with') return haystack.trimStart().startsWith(needle);
  if (cond.operator === 'not_starts_with') return !haystack.trimStart().startsWith(needle);
  if (cond.operator === 'ends_with') return haystack.trimEnd().endsWith(needle);
  if (cond.operator === 'not_ends_with') return !haystack.trimEnd().endsWith(needle);
  return false;
}

// --- Safe Cloudflare-style Expression Parser ---
// Supports: sender|subject|title|body|channel|raw, operators: contains, not contains, equals, starts_with, matches (regex),
// logical: and, or, parentheses (...), quoted strings "..." or '...'
type ExprToken =
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'and' }
  | { type: 'or' }
  | { type: 'not' }
  | { type: 'word'; value: string }
  | { type: 'string'; value: string };

type ExprNode =
  | { kind: 'cond'; cond: InboundFilterCondition }
  | { kind: 'and'; left: ExprNode; right: ExprNode }
  | { kind: 'or'; left: ExprNode; right: ExprNode };

function tokenizeExpression(expr: string): { ok: true; tokens: ExprToken[] } | { ok: false; error: string } {
  const tokens: ExprToken[] = [];
  let i = 0;
  const s = String(expr || '');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let val = '';
      let closed = false;
      while (i < s.length) {
        if (s[i] === '\\' && i + 1 < s.length) {
          val += s[i + 1];
          i += 2;
          continue;
        }
        if (s[i] === quote) {
          closed = true;
          i++;
          break;
        }
        val += s[i];
        i++;
      }
      if (!closed) return { ok: false, error: 'Thiếu dấu ngoặc kép đóng chuỗi.' };
      tokens.push({ type: 'string', value: val });
      continue;
    }
    let word = '';
    while (i < s.length && !/[\s()"']/.test(s[i])) {
      word += s[i];
      i++;
    }
    const lower = word.toLowerCase();
    if (lower === 'and' || lower === '&&') tokens.push({ type: 'and' });
    else if (lower === 'or' || lower === '||') tokens.push({ type: 'or' });
    else if (lower === 'not') tokens.push({ type: 'not' });
    else tokens.push({ type: 'word', value: word });
  }
  return { ok: true, tokens };
}

function mapExprField(raw: string): InboundFilterField | null {
  const f = raw.toLowerCase();
  if (f === 'sender' || f === 'app') return 'sender';
  if (f === 'subject' || f === 'title') return 'subject';
  if (f === 'body' || f === 'text' || f === 'message') return 'body';
  if (f === 'channel') return 'channel';
  if (f === 'raw' || f === 'all') return 'raw';
  return null;
}

export function compileFilterExpression(
  expression: string,
): { ok: true; ast: ExprNode } | { ok: false; error: string } {
  const trimmed = String(expression || '').trim();
  if (!trimmed) return { ok: false, error: 'Biểu thức không được để trống.' };
  const tokRes = tokenizeExpression(trimmed);
  if (!tokRes.ok) return tokRes;
  const tokens = tokRes.tokens;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parsePrimary(): { ok: true; node: ExprNode } | { ok: false; error: string } {
    const t = peek();
    if (!t) return { ok: false, error: 'Biểu thức bị kết thúc sớm.' };
    if (t.type === 'lparen') {
      consume();
      const inner = parseOr();
      if (!inner.ok) return inner;
      const close = peek();
      if (!close || close.type !== 'rparen') {
        return { ok: false, error: 'Thiếu dấu đóng ngoặc ")".' };
      }
      consume();
      return inner;
    }
    if (t.type !== 'word') {
      return { ok: false, error: 'Mong đợi tên trường (sender, title, body, channel, raw).' };
    }
    const field = mapExprField(t.value);
    if (!field) {
      return {
        ok: false,
        error: `Trường "${t.value}" không hợp lệ. Dùng: sender, title, body, channel hoặc raw.`,
      };
    }
    consume();

    let negated = false;
    if (peek()?.type === 'not') {
      negated = true;
      consume();
    }
    const opTok = consume();
    if (!opTok || opTok.type !== 'word') {
      return { ok: false, error: `Thiếu toán tử sau "${t.value}". Dùng: contains, equals, starts_with, matches.` };
    }
    const opRaw = opTok.value.toLowerCase();
    let operator: InboundFilterOperator | null = null;
    if (opRaw === 'equals' || opRaw === '==' || opRaw === 'eq') operator = negated ? 'not_equals' : 'equals';
    else if (opRaw === 'not_equals' || opRaw === '!=') operator = 'not_equals';
    else if (opRaw === 'contains') operator = negated ? 'not_contains' : 'contains';
    else if (opRaw === 'not_contains') operator = 'not_contains';
    else if (opRaw === 'contains_any' || opRaw === 'in') operator = negated ? 'not_contains_any' : 'contains_any';
    else if (opRaw === 'not_contains_any' || opRaw === 'not_in') operator = 'not_contains_any';
    else if (opRaw === 'starts_with') operator = negated ? 'not_starts_with' : 'starts_with';
    else if (opRaw === 'not_starts_with') operator = 'not_starts_with';
    else if (opRaw === 'ends_with') operator = negated ? 'not_ends_with' : 'ends_with';
    else if (opRaw === 'not_ends_with') operator = 'not_ends_with';
    else if (opRaw === 'matches' || opRaw === 'regex' || opRaw === '~') operator = negated ? 'not_regex' : 'regex';
    else if (opRaw === 'not_regex' || opRaw === 'not_matches') operator = 'not_regex';
    else if (opRaw === 'exists') operator = negated ? 'not_exists' : 'exists';
    else if (opRaw === 'not_exists') operator = 'not_exists';
    else {
      return { ok: false, error: `Toán tử "${opTok.value}" không hợp lệ.` };
    }

    let val = '';
    if (operatorNeedsValue(operator)) {
      const valTok = consume();
      if (!valTok || (valTok.type !== 'string' && valTok.type !== 'word')) {
        return { ok: false, error: `Thiếu giá trị sau toán tử "${opTok.value}".` };
      }
      val = valTok.value;
      if (operatorUsesRegex(operator)) {
        const check = validateFilterConditionRegex(val);
        if (!check.ok) return { ok: false, error: `Biểu thức chính quy không an toàn: ${check.error}` };
      }
    }
    return {
      ok: true,
      node: {
        kind: 'cond',
        cond: { id: `expr_${pos}`, field, operator, value: val },
      },
    };
  }

  function parseAnd(): { ok: true; node: ExprNode } | { ok: false; error: string } {
    let left = parsePrimary();
    if (!left.ok) return left;
    while (peek()?.type === 'and') {
      consume();
      const right = parsePrimary();
      if (!right.ok) return right;
      left = { ok: true, node: { kind: 'and', left: left.node, right: right.node } };
    }
    return left;
  }

  function parseOr(): { ok: true; node: ExprNode } | { ok: false; error: string } {
    let left = parseAnd();
    if (!left.ok) return left;
    while (peek()?.type === 'or') {
      consume();
      const right = parseAnd();
      if (!right.ok) return right;
      left = { ok: true, node: { kind: 'or', left: left.node, right: right.node } };
    }
    return left;
  }

  const parsed = parseOr();
  if (!parsed.ok) return parsed;
  if (pos < tokens.length) {
    return { ok: false, error: 'Có từ khóa thừa ở cuối biểu thức (thiếu and/or?).' };
  }
  return { ok: true, ast: parsed.node };
}

function evalExprNode(
  node: ExprNode,
  input: InboundFilterInput,
  caseInsensitive: boolean,
  foldVi: boolean,
): boolean {
  if (node.kind === 'cond') return matchCondition(node.cond, input, caseInsensitive, foldVi);
  if (node.kind === 'and') {
    return (
      evalExprNode(node.left, input, caseInsensitive, foldVi) &&
      evalExprNode(node.right, input, caseInsensitive, foldVi)
    );
  }
  return (
    evalExprNode(node.left, input, caseInsensitive, foldVi) ||
    evalExprNode(node.right, input, caseInsensitive, foldVi)
  );
}

const exprCache = new Map<string, ExprNode | null>();

function getCompiledExpr(expression: string): ExprNode | null {
  if (exprCache.has(expression)) return exprCache.get(expression) ?? null;
  const res = compileFilterExpression(expression);
  if (exprCache.size >= 100) exprCache.clear();
  exprCache.set(expression, res.ok ? res.ast : null);
  return res.ok ? res.ast : null;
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
    if (!rule.enabled) continue;

    let matched = false;
    let firstMatchedCondId: string | null = null;

    if (rule.mode === 'expression' && rule.expression?.trim()) {
      const ast = getCompiledExpr(rule.expression.trim());
      if (ast) {
        matched = evalExprNode(ast, input, rule.case_insensitive, rule.fold_vi);
        if (matched) firstMatchedCondId = 'expression';
      }
    } else if (rule.conditions.length > 0) {
      matched =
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
    }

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
  const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
    if (rule.mode === 'expression') continue;
    if (rule.match_mode === 'all' && rule.conditions.some((c) => c.field === 'sender')) continue;
    for (const c of rule.conditions) {
      if (c.field !== 'raw' && c.field !== 'subject' && c.field !== 'body') continue;
      if (c.operator === 'regex') {
        const inner = c.value.trim().replace(/^\(([^()]+)\)$/, '$1');
        if (inner) pushPart(inner);
      } else if (c.operator === 'contains') {
        pushPart(escapeRx(c.value.trim()));
      } else if (c.operator === 'contains_any') {
        for (const kw of splitKeywordList(c.value)) {
          pushPart(escapeRx(kw));
        }
      }
    }
  }

  if (parts.length === 0) return '';
  return `(?is).*(${parts.join('|')}).*`;
}

/**
 * Sinh chuỗi Expression Preview dễ đọc từ các thẻ điều kiện (giống giao diện Cloudflare).
 */
export function buildExpressionPreview(rule: InboundFilterRule): string {
  if (rule.mode === 'expression') return (rule.expression || '').trim();
  const parts: string[] = [];
  for (const c of rule.conditions) {
    const fieldName = c.field === 'subject' ? 'title' : c.field;
    if (!operatorNeedsValue(c.operator)) {
      parts.push(`${fieldName} ${c.operator}`);
    } else if (operatorUsesList(c.operator)) {
      const kws = splitKeywordList(c.value);
      if (kws.length === 0) continue;
      const quoted = kws.map((k) => `"${k.replace(/"/g, '\"')}"`).join(', ');
      parts.push(`${fieldName} ${c.operator} "${quoted.replace(/"/g, '')}"`);
    } else if (c.value.trim()) {
      const opWord =
        c.operator === 'not_contains'
          ? 'not contains'
          : c.operator === 'not_equals'
            ? 'not equals'
            : c.operator === 'not_starts_with'
              ? 'not starts_with'
              : c.operator === 'not_ends_with'
                ? 'not ends_with'
                : c.operator === 'regex'
                  ? 'matches'
                  : c.operator === 'not_regex'
                    ? 'not matches'
                    : c.operator;
      parts.push(`${fieldName} ${opWord} "${c.value.trim().replace(/"/g, '\"')}"`);
    }
  }
  if (parts.length === 0) return '';
  if (parts.length === 1) return `(${parts[0]})`;
  const joiner = rule.match_mode === 'all' ? ' and ' : ' or ';
  return `(${parts.join(joiner)})`;
}
