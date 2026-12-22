import { describe, expect, it } from 'vitest';
import {
  buildMacroDroidExcludeRegex,
  DEFAULT_INBOUND_FILTER_CONFIG,
  DEFAULT_INBOUND_FILTER_RULES,
  evaluateInboundFilter,
  extractFilterRuleIdFromMessage,
  parseInboundFilterConfig,
  serializeInboundFilterConfig,
  validateFilterConditionRegex,
} from '../src/shared/inbound-filter';

describe('inbound-filter', () => {
  it('all default regex conditions pass safe-regex validation', () => {
    for (const rule of DEFAULT_INBOUND_FILTER_RULES) {
      for (const c of rule.conditions) {
        if (c.operator === 'regex') {
          const check = validateFilterConditionRegex(c.value);
          expect(check.ok, `Rule ${rule.id} cond ${c.id}: ${check.error}`).toBe(true);
        }
      }
    }
  });

  it('blocks known spam/non-transaction samples from inbound inbox', () => {
    const spamSamples = [
      { sender: 'HSBC Vietnam', subject: 'Tóm tắt sao kê thẻ tín dụng', body: 'Dư nợ cuối kỳ: 1.000.000' },
      { sender: 'TPBank', subject: 'BAN NHAN DUOC CHIA SE BIEN DONG SO DU', body: 'BAN NHAN DUOC CHIA SE BIEN DONG SO DU' },
      { sender: 'TPBank Mobile', subject: 'Đừng bỏ lỡ cơ hội rinh Vé VIEZONE Say Hi 2027', body: 'Nhận tối đa 07 vé' },
      { sender: 'MB Bank', subject: 'Chi tiêu linh hoạt vốn sẵn có', body: 'Lãi chỉ từ 0.83%/tháng phê duyệt tự động' },
      { sender: 'Timo', subject: 'Cần tiền trước ngày lương về?', body: 'Timo Credit cứu cánh!' },
      { sender: 'Timo', subject: 'Thêm thẻ vật lý, rút tiền mặt 0 phí', body: 'Miễn phí tại 20.000+ ATM' },
      { sender: 'SHB SAHA', subject: 'POV: TIỀN CỦA BẠN VẪN ĐANG... NGỦ', body: 'Bật Sinh lời nhàn tênh ngay' },
      { sender: 'HSBC Vietnam', subject: 'Thẻ Tín Dụng: Giao dịch không thể thực hiện', body: 'contactless declined' },
      { sender: 'TPBank Mobile', subject: 'Mở tài khoản chứng khoán, nhận ngay 01 vé', body: 'Chỉ vài bước trên App TPBank' },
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

  it('supports allow bypass, skip_ai, and log actions in priority order', () => {
    const cfg = {
      enabled: true,
      rules: [
        {
          id: 'log_all_momo',
          name: 'Log MoMo',
          enabled: true,
          action: 'log' as const,
          match_mode: 'any' as const,
          case_insensitive: true,
          fold_vi: true,
          conditions: [{ id: 'c1', field: 'sender' as const, operator: 'contains' as const, value: 'momo' }],
        },
        {
          id: 'allow_vip',
          name: 'Allow VIP',
          enabled: true,
          action: 'allow' as const,
          match_mode: 'any' as const,
          case_insensitive: true,
          fold_vi: true,
          conditions: [{ id: 'c2', field: 'body' as const, operator: 'contains' as const, value: 'uu dai vip' }],
        },
        {
          id: 'skip_ai_tcb',
          name: 'Skip AI TCB',
          enabled: true,
          action: 'skip_ai' as const,
          match_mode: 'any' as const,
          case_insensitive: true,
          fold_vi: true,
          conditions: [{ id: 'c3', field: 'sender' as const, operator: 'equals' as const, value: 'techcombank' }],
        },
        ...DEFAULT_INBOUND_FILTER_RULES,
      ],
    };

    const allowed = evaluateInboundFilter(cfg, { sender: 'MoMo', subject: 'Khuyến mãi', body: 'Ưu đãi VIP 100k' });
    expect(allowed.action).toBe('allow');
    expect(allowed.log_rules).toHaveLength(1);

    const skipAi = evaluateInboundFilter(cfg, { sender: 'Techcombank', subject: 'Tin mới', body: 'Nội dung lạ' });
    expect(skipAi.action).toBe('skip_ai');
  });

  it('builds MacroDroid exclude regex and round-trips config JSON', () => {
    const json = serializeInboundFilterConfig(DEFAULT_INBOUND_FILTER_CONFIG);
    const parsed = parseInboundFilterConfig(json);
    expect(parsed.rules.length).toBe(DEFAULT_INBOUND_FILTER_RULES.length);
    const macro = buildMacroDroidExcludeRegex(parsed);
    expect(macro.startsWith('(?is).*(')).toBe(true);
    expect(macro.endsWith(').*')).toBe(true);
    expect(extractFilterRuleIdFromMessage('[FILTER:default_promos_ads] Khuyến mãi')).toBe('default_promos_ads');
    expect(extractFilterRuleIdFromMessage('normal error')).toBeNull();
  });
});
