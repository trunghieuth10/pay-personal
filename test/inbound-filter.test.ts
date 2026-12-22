import { describe, expect, it } from 'vitest';
import {
  buildMacroDroidExcludeRegex,
  compileFilterExpression,
  DEFAULT_INBOUND_FILTER_CONFIG,
  DEFAULT_INBOUND_FILTER_RULES,
  evaluateInboundFilter,
  extractFilterRuleIdFromMessage,
  parseInboundFilterConfig,
  serializeInboundFilterConfig,
  validateFilterConditionRegex,
} from '../src/shared/inbound-filter';

describe('inbound-filter', () => {
  it('all default regex conditions pass safe-regex validation and titles are bank-agnostic', () => {
    for (const rule of DEFAULT_INBOUND_FILTER_RULES) {
      expect(rule.name.toLowerCase()).not.toMatch(/tpbank|hsbc|mb bank|timo|shb|vietcombank|acb/);
      for (const c of rule.conditions) {
        if (c.operator === 'regex') {
          const check = validateFilterConditionRegex(c.value);
          expect(check.ok, `Rule ${rule.id} cond ${c.id}: ${check.error}`).toBe(true);
        }
      }
    }
  });

  it('blocks all 11 spam/non-transaction samples from the screenshot (bank-agnostic)', () => {
    const spamSamples = [
      { sender: 'HSBC Vietnam', subject: 'Tóm tắt sao kê thẻ tín dụng', body: 'Dư nợ cuối kỳ: 1.000.000' },
      { sender: 'AnyBank', subject: 'BAN NHAN DUOC CHIA SE BIEN DONG SO DU', body: 'BAN NHAN DUOC CHIA SE BIEN DONG SO DU' },
      { sender: 'TPBank Mobile', subject: 'Đừng bỏ lỡ cơ hội rinh Vé VIEZONE Say Hi 2027', body: 'Nhận tối đa 07 vé' },
      { sender: 'MB Bank', subject: 'Chi tiêu linh hoạt vốn sẵn có', body: 'Lãi chỉ từ 0.83%/tháng phê duyệt tự động Nhận tư vấn ngay' },
      { sender: 'Timo', subject: 'Cần tiền trước ngày lương về?', body: 'Timo Credit cứu cánh!' },
      { sender: 'Timo', subject: 'Thêm thẻ vật lý, rút tiền mặt 0 phí', body: 'Miễn phí tại 20.000+ ATM' },
      { sender: 'SHB SAHA', subject: 'POV: TIỀN CỦA BẠN VẪN ĐANG... NGỦ', body: 'Bật Sinh lời nhàn tênh ngay' },
      { sender: 'HSBC Vietnam', subject: 'Thẻ Tín Dụng: Giao dịch không thể thực hiện', body: 'contactless declined' },
      { sender: 'TPBank Mobile', subject: 'Rinh Vé VIEZONE Say Hi 2027 siêu dễ dàng', body: 'Nhận tối đa 07 vé' },
      { sender: 'TPBank Mobile', subject: 'Mở tài khoản chứng khoán, nhận ngay 01 vé', body: 'Chỉ vài bước trên App TPBank' },
      { sender: 'HSBC Vietnam', subject: 'CƠ HỘI trả góp dư nợ Thẻ Tín Dụng', body: 'Đăng ký chuyển đổi trả góp ngay' },
      { sender: 'Vietcombank', subject: 'OTP xác thực', body: 'Mã OTP của quý khách là 123456. Không chia sẻ mã này.' },
    ];
    for (const s of spamSamples) {
      const res = evaluateInboundFilter(DEFAULT_INBOUND_FILTER_CONFIG, { ...s, channel: 'webhook' });
      expect(res.matched, `Expected blocked: ${s.sender} | ${s.subject}`).toBe(true);
      expect(res.action).toBe('skip');
    }
  });

  it('does not block legitimate payment/transfer notifications', () => {
    const validSamples = [
      {
        sender: 'MoMo',
        subject: 'Thanh toán Google thành công',
        body: 'Bạn đã thực hiện thanh toán thành công cho Google với số tiền 135.556đ. Nhấn để kiểm tra giao dịch ngay bạn nhé.',
      },
      {
        sender: 'Vietcombank',
        subject: 'Biến động số dư',
        body: 'SD TK 0011001234567 +500,000VND luc 22-12-2026 15:00:00. SD 2,500,000VND. Ref 123456. NGUYEN VAN A chuyen tien',
      },
      {
        sender: 'ACB',
        subject: 'Thông báo giao dịch',
        body: 'ACB: TK 123456 - 250,000 VND luc 22/12/2026. ND: Thanh toan hoa don dien.',
      },
    ];
    for (const s of validSamples) {
      const res = evaluateInboundFilter(DEFAULT_INBOUND_FILTER_CONFIG, { ...s, channel: 'webhook' });
      expect(res.matched, `Should NOT block valid tx: ${s.sender} | ${s.subject}`).toBe(false);
    }
  });

  it('supports Cloudflare-style expression mode with and/or/not contains/parentheses', () => {
    const expr = '(title contains "tra gop" or body contains "uu dai") and body not contains "so du moi"';
    const compiled = compileFilterExpression(expr);
    expect(compiled.ok).toBe(true);

    const cfg = {
      enabled: true,
      rules: [
        {
          id: 'expr_1',
          name: 'Expression test',
          enabled: true,
          action: 'skip' as const,
          match_mode: 'any' as const,
          mode: 'expression' as const,
          expression: expr,
          case_insensitive: true,
          fold_vi: true,
          conditions: [],
        },
      ],
    };

    expect(
      evaluateInboundFilter(cfg, { subject: 'Cơ hội trả góp', body: 'Đăng ký ngay' }).matched,
    ).toBe(true);
    expect(
      evaluateInboundFilter(cfg, { subject: 'Thông báo', body: 'Ưu đãi hoàn tiền - số dư mới 500k' }).matched,
    ).toBe(false);
  });

  it('builds MacroDroid exclude regex from contains_any rules and round-trips JSON', () => {
    const json = serializeInboundFilterConfig(DEFAULT_INBOUND_FILTER_CONFIG);
    const parsed = parseInboundFilterConfig(json);
    expect(parsed.rules.length).toBe(DEFAULT_INBOUND_FILTER_RULES.length);
    const macro = buildMacroDroidExcludeRegex(parsed);
    expect(macro.startsWith('(?is).*(')).toBe(true);
    expect(macro.endsWith(').*')).toBe(true);
    expect(macro.toLowerCase()).toContain('trả góp dư nợ');
    expect(extractFilterRuleIdFromMessage('[FILTER:default_promos_ads] Khuyến mãi')).toBe('default_promos_ads');
    expect(extractFilterRuleIdFromMessage('normal error')).toBeNull();
  });

  it('evaluates all 14 operators accurately', () => {
    const evalOp = (op: any, value: string, body: string) =>
      evaluateInboundFilter(
        {
          enabled: true,
          rules: [
            {
              id: 'op_test',
              name: 'Op test',
              enabled: true,
              action: 'skip',
              match_mode: 'all',
              mode: 'builder',
              case_insensitive: true,
              fold_vi: true,
              conditions: [{ id: 'c1', field: 'body', operator: op, value }],
            },
          ],
        },
        { body },
      ).matched;

    expect(evalOp('equals', 'xin chao', 'Xin chào')).toBe(true);
    expect(evalOp('not_equals', 'xin chao', 'Tam biet')).toBe(true);
    expect(evalOp('contains', 'vay', 'Vay nhanh 24h')).toBe(true);
    expect(evalOp('not_contains', 'vay', 'Chuyen khoan')).toBe(true);
    expect(evalOp('regex', 'otp\\s+\\d{4}', 'Ma OTP 1234')).toBe(true);
    expect(evalOp('not_regex', 'otp\\s+\\d{4}', 'Thanh toan 50k')).toBe(true);
    expect(evalOp('contains_any', 'vay, uu dai', 'Nhận ưu đãi ngay')).toBe(true);
    expect(evalOp('not_contains_any', 'vay, uu dai', 'Chuyen khoan 100k')).toBe(true);
    expect(evalOp('starts_with', 'tb:', 'TB: Bao tri')).toBe(true);
    expect(evalOp('ends_with', 'ngay!', 'Dang ky ngay!')).toBe(true);
    expect(evalOp('not_starts_with', 'tb:', 'GD: +100k')).toBe(true);
    expect(evalOp('not_ends_with', 'ngay!', 'Hoan tat')).toBe(true);
    expect(evalOp('exists', '', 'Co noi dung')).toBe(true);
    expect(evalOp('exists', '', '   ')).toBe(false);
    expect(evalOp('not_exists', '', '')).toBe(true);
    expect(evalOp('not_exists', '', 'abc')).toBe(false);
  });
});
