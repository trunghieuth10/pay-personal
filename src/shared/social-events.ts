import { formatLunarShort, formatSolarVi, solarIsoToLunar } from './lunar-calendar';
import {
  convertPreciousUnitPrice,
  findMatchingPreciousQuote,
  isManualPreciousCode,
  isUnbrandedGoldCode,
  resolveUnbrandedGoldUnitPrice,
  UNBRANDED_GOLD_PRESETS,
} from './precious-assets';
import type {
  ContactReciprocityStatus,
  EventContactRecord,
  EventContactSummary,
  EventRecurrenceKind,
  EventRelationGroup,
  GiftAttendanceMode,
  GiftDirection,
  GiftFormKind,
  GiftReciprocityType,
  PersonalEventRecord,
  PersonalEventSummary,
  PreciousQuoteRecord,
  SocialEventType,
  SocialGiftRecord,
  SocialGiftViewRecord,
} from './types';

export { UNBRANDED_GOLD_PRESETS };

export const RELATION_GROUP_LABELS: Record<EventRelationGroup, string> = {
  family_paternal: 'Bên nội',
  family_maternal: 'Bên ngoại',
  relative: 'Họ hàng',
  friend: 'Bạn bè',
  colleague: 'Đồng nghiệp',
  neighbor: 'Hàng xóm',
  partner: 'Đối tác',
  other: 'Khác',
};

export const RELATION_GROUP_OPTIONS = (Object.keys(RELATION_GROUP_LABELS) as EventRelationGroup[]).map(
  (value) => ({ value, label: RELATION_GROUP_LABELS[value] }),
);

export const SOCIAL_EVENT_TYPE_LABELS: Record<SocialEventType, string> = {
  wedding: 'Hỉ sự / Cưới hỏi',
  funeral: 'Hiếu sự / Phúng viếng',
  death_anniversary: 'Giỗ chạp',
  tet: 'Lễ Tết / Lì xì',
  birthday: 'Sinh nhật',
  baby: 'Đầy tháng / Thôi nôi',
  housewarming: 'Tân gia / Khai trương',
  longevity: 'Mừng thọ',
  sickness: 'Thăm ốm',
  anniversary: 'Kỷ niệm',
  personal: 'Cá nhân / Gia đình',
  other: 'Khác',
};

export const SOCIAL_EVENT_TYPE_COLORS: Record<SocialEventType, string> = {
  wedding: '#e11d48',
  funeral: '#475569',
  death_anniversary: '#7c3aed',
  tet: '#dc2626',
  birthday: '#0284c7',
  baby: '#ec4899',
  housewarming: '#0d9488',
  longevity: '#d97706',
  sickness: '#0ea5e9',
  anniversary: '#6366f1',
  personal: '#059669',
  other: '#64748b',
};

export const SOCIAL_EVENT_TYPE_OPTIONS = (Object.keys(SOCIAL_EVENT_TYPE_LABELS) as SocialEventType[]).map(
  (value) => ({ value, label: SOCIAL_EVENT_TYPE_LABELS[value], color: SOCIAL_EVENT_TYPE_COLORS[value] }),
);

export const EVENT_RECURRENCE_LABELS: Record<EventRecurrenceKind, string> = {
  none: 'Một lần',
  yearly_lunar: 'Hàng năm (Âm lịch)',
  yearly_solar: 'Hàng năm (Dương lịch)',
  monthly_lunar: 'Hàng tháng (Âm lịch)',
};

export const GIFT_DIRECTION_LABELS: Record<GiftDirection, string> = {
  given: 'Mình đi',
  received: 'Mình nhận',
};

export const GIFT_RECIPROCITY_LABELS: Record<GiftReciprocityType, string> = {
  initial: 'Đi trước',
  return: 'Đi lại (Đáp lễ)',
  extra: 'Đi thêm',
  one_way: 'Một chiều / Tình cảm',
};

export const GIFT_FORM_LABELS: Record<GiftFormKind, string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  gold: 'Vàng',
  silver: 'Bạc',
  fx: 'Ngoại tệ',
  in_kind: 'Quà hiện vật',
};

export const GIFT_ATTENDANCE_LABELS: Record<GiftAttendanceMode, string> = {
  attended: 'Dự trực tiếp',
  transfer: 'Chuyển khoản thẳng',
  proxy: 'Gửi qua người khác',
};

export const CONTACT_STATUS_LABELS: Record<ContactReciprocityStatus, string> = {
  waiting_us: 'Chờ mình đáp lễ',
  waiting_them: 'Mình đã đi trước',
  balanced: 'Đã đi lại',
  one_way: 'Một chiều',
  none: 'Chưa phát sinh',
};

export const CONTACT_STATUS_TONES: Record<ContactReciprocityStatus, 'warn' | 'info' | 'success' | 'muted'> = {
  waiting_us: 'warn',
  waiting_them: 'info',
  balanced: 'success',
  one_way: 'muted',
  none: 'muted',
};

export function getFuneralCulturalNote(eventType: SocialEventType): string | null {
  if (eventType !== 'funeral') return null;
  return 'Lưu ý phong tục Hiếu sự: nên ghi nhận theo nghĩa tình, không xem là vay/nợ; nhiều địa phương có tục đáp lễ ngang bằng khi nhà kia có việc hiếu.';
}

export function normalizeContactKey(name: string, relationGroup?: string, householdNote?: string): string {
  const norm = (s: string) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  return `${norm(name)}|${norm(relationGroup || '')}|${norm(householdNote || '')}`;
}

export function parseReminderDaysBefore(raw: unknown): number[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = raw.split(/[\s,;]+/);
    }
  } else {
    return [3, 1, 0];
  }
  const clean = Array.from(
    new Set(
      list
        .map((x) => Math.trunc(Number(x)))
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 60),
    ),
  ).sort((a, b) => b - a);
  return clean.length > 0 ? clean : [0];
}

export function estimateGiftCurrentVnd(
  gift: Pick<SocialGiftRecord, 'gift_form' | 'amount_vnd' | 'asset_quantity' | 'asset_unit' | 'asset_quote_code' | 'asset_label'>,
  quotes: PreciousQuoteRecord[],
): { estimatedVnd: number; revalued: boolean; benchmarkName: string | null } {
  const baseVnd = Math.max(0, Math.round(Number(gift.amount_vnd || 0)));
  if (gift.gift_form !== 'gold' && gift.gift_form !== 'silver' && gift.gift_form !== 'fx') {
    return { estimatedVnd: baseVnd, revalued: false, benchmarkName: null };
  }
  const qty = Number(gift.asset_quantity || 0);
  if (!Number.isFinite(qty) || qty <= 0) {
    return { estimatedVnd: baseVnd, revalued: false, benchmarkName: null };
  }
  const code = String(gift.asset_quote_code || '').trim();
  const unit = String(gift.asset_unit || (gift.gift_form === 'silver' ? 'lượng' : gift.gift_form === 'fx' ? 'USD' : 'chỉ')).trim();

  if (isManualPreciousCode(code)) {
    return { estimatedVnd: baseVnd, revalued: false, benchmarkName: 'Giá tự nhập' };
  }

  if (gift.gift_form === 'gold' && isUnbrandedGoldCode(code)) {
    const resolved = resolveUnbrandedGoldUnitPrice(code, unit, quotes);
    if (resolved && resolved.unitPrice > 0) {
      return {
        estimatedVnd: Math.round(qty * resolved.unitPrice),
        revalued: true,
        benchmarkName: resolved.benchmarkName,
      };
    }
    return { estimatedVnd: baseVnd, revalued: false, benchmarkName: null };
  }

  const quoteMap = new Map(quotes.map((q) => [q.code, q]));
  const quote = findMatchingPreciousQuote(code, gift.asset_label || '', gift.gift_form, quoteMap, quotes);
  if (!quote) {
    return { estimatedVnd: baseVnd, revalued: false, benchmarkName: null };
  }
  const rawPrice = quote.buy_price > 0 ? quote.buy_price : quote.sell_price;
  if (!rawPrice || rawPrice <= 0) {
    return { estimatedVnd: baseVnd, revalued: false, benchmarkName: null };
  }
  const unitPrice = convertPreciousUnitPrice(rawPrice, quote.unit, unit);
  return {
    estimatedVnd: Math.round(qty * unitPrice),
    revalued: true,
    benchmarkName: quote.name,
  };
}

export function formatGiftValueShort(
  gift: Pick<SocialGiftRecord, 'gift_form' | 'amount_vnd' | 'asset_quantity' | 'asset_unit' | 'in_kind_description'>,
): string {
  if ((gift.gift_form === 'gold' || gift.gift_form === 'silver' || gift.gift_form === 'fx') && gift.asset_quantity) {
    return `${gift.asset_quantity} ${gift.asset_unit || (gift.gift_form === 'silver' ? 'lượng' : gift.gift_form === 'fx' ? 'USD' : 'chỉ')}`;
  }
  if (gift.gift_form === 'in_kind') {
    const desc = gift.in_kind_description?.trim();
    if (desc && gift.amount_vnd > 0) return `${desc} (~${Math.round(gift.amount_vnd).toLocaleString('vi-VN')}đ)`;
    return desc || `${Math.round(gift.amount_vnd).toLocaleString('vi-VN')}đ`;
  }
  return `${Math.round(gift.amount_vnd).toLocaleString('vi-VN')}đ`;
}

export function enrichContactsAndGifts(
  contacts: EventContactRecord[],
  gifts: SocialGiftRecord[],
  quotes: PreciousQuoteRecord[],
): {
  giftViews: SocialGiftViewRecord[];
  contactSummaries: EventContactSummary[];
  stats: {
    waiting_us_count: number;
    waiting_them_count: number;
    balanced_count: number;
    total_given_vnd: number;
    total_received_vnd: number;
    total_given_estimated_vnd: number;
    total_received_estimated_vnd: number;
  };
} {
  const contactMap = new Map<number, EventContactRecord>(contacts.map((c) => [c.id, c]));
  const giftMap = new Map<number, SocialGiftRecord>(gifts.map((g) => [g.id, g]));

  const valMap = new Map<number, { estimatedVnd: number; revalued: boolean; benchmarkName: string | null }>();
  for (const g of gifts) {
    valMap.set(g.id, estimateGiftCurrentVnd(g, quotes));
  }

  const returnedByMap = new Map<number, number[]>();
  for (const g of gifts) {
    if (g.reply_to_gift_id && giftMap.has(g.reply_to_gift_id)) {
      const list = returnedByMap.get(g.reply_to_gift_id) || [];
      list.push(g.id);
      returnedByMap.set(g.reply_to_gift_id, list);
    }
  }

  const giftViews: SocialGiftViewRecord[] = gifts.map((g) => {
    const c = g.contact_id ? contactMap.get(g.contact_id) : undefined;
    const est = valMap.get(g.id) || { estimatedVnd: g.amount_vnd, revalued: false, benchmarkName: null };
    const parent = g.reply_to_gift_id ? giftMap.get(g.reply_to_gift_id) : undefined;
    const parentEst = parent ? valMap.get(parent.id)?.estimatedVnd ?? parent.amount_vnd : null;

    let baseReturnVnd: number | null = null;
    let extraTopupVnd: number | null = null;
    let replyToSummary: string | null = null;

    if (parent && parentEst !== null) {
      baseReturnVnd = Math.min(est.estimatedVnd, parentEst);
      extraTopupVnd = Math.max(0, est.estimatedVnd - parentEst);
      const pTitle = parent.event_title || SOCIAL_EVENT_TYPE_LABELS[parent.event_type];
      replyToSummary = `${GIFT_DIRECTION_LABELS[parent.direction]} · ${pTitle} (${formatGiftValueShort(parent)} · ${formatSolarVi(parent.gift_date)})`;
    }

    const lunar = g.lunar_date_label
      ? g.lunar_date_label
      : (() => {
          const l = solarIsoToLunar(g.gift_date);
          return l ? formatLunarShort(l, true) : '';
        })();

    return {
      ...g,
      lunar_date_label: lunar,
      contact_name: c?.name || 'Khách lẻ',
      contact_relation_group: c?.relation_group || null,
      contact_household_note: c?.household_note || '',
      current_estimated_vnd: est.estimatedVnd,
      asset_revalued: est.revalued,
      asset_benchmark_name: est.benchmarkName,
      base_return_vnd: baseReturnVnd,
      extra_topup_vnd: extraTopupVnd,
      reply_to_summary: replyToSummary,
      returned_by_count: (returnedByMap.get(g.id) || []).length,
    };
  });

  const giftsByContact = new Map<number, SocialGiftViewRecord[]>();
  let totalGivenVnd = 0;
  let totalReceivedVnd = 0;
  let totalGivenEstVnd = 0;
  let totalReceivedEstVnd = 0;

  for (const gv of giftViews) {
    if (gv.direction === 'given') {
      totalGivenVnd += gv.amount_vnd;
      totalGivenEstVnd += gv.current_estimated_vnd;
    } else {
      totalReceivedVnd += gv.amount_vnd;
      totalReceivedEstVnd += gv.current_estimated_vnd;
    }
    if (gv.contact_id) {
      const list = giftsByContact.get(gv.contact_id) || [];
      list.push(gv);
      giftsByContact.set(gv.contact_id, list);
    }
  }

  let waitingUsCount = 0;
  let waitingThemCount = 0;
  let balancedCount = 0;

  const contactSummaries: EventContactSummary[] = contacts.map((contact) => {
    const cg = (giftsByContact.get(contact.id) || []).slice().sort((a, b) => {
      const cmp = b.gift_date.localeCompare(a.gift_date);
      return cmp !== 0 ? cmp : b.id - a.id;
    });
    let givenCount = 0;
    let receivedCount = 0;
    let givenTotalVnd = 0;
    let receivedTotalVnd = 0;
    let givenEstVnd = 0;
    let receivedEstVnd = 0;

    for (const g of cg) {
      if (g.direction === 'given') {
        givenCount += 1;
        givenTotalVnd += g.amount_vnd;
        givenEstVnd += g.current_estimated_vnd;
      } else {
        receivedCount += 1;
        receivedTotalVnd += g.amount_vnd;
        receivedEstVnd += g.current_estimated_vnd;
      }
    }

    const openReceivedInitial = cg.filter(
      (g) =>
        g.direction === 'received' &&
        g.reciprocity_type === 'initial' &&
        g.returned_by_count === 0,
    );
    const openGivenInitial = cg.filter(
      (g) =>
        g.direction === 'given' &&
        g.reciprocity_type === 'initial' &&
        g.returned_by_count === 0,
    );

    const hasReciprocalHistory = cg.some((g) => g.reciprocity_type !== 'one_way');
    let status: ContactReciprocityStatus = 'none';
    if (cg.length === 0) {
      status = 'none';
    } else if (!hasReciprocalHistory) {
      status = 'one_way';
    } else if (openReceivedInitial.length > 0 && openGivenInitial.length === 0) {
      status = 'waiting_us';
    } else if (openGivenInitial.length > 0 && openReceivedInitial.length === 0) {
      status = 'waiting_them';
    } else if (openReceivedInitial.length > 0 && openGivenInitial.length > 0) {
      // Both sides have open initial events; prioritize the side waiting us
      status = 'waiting_us';
    } else {
      status = 'balanced';
    }

    if (status === 'waiting_us') waitingUsCount += 1;
    else if (status === 'waiting_them') waitingThemCount += 1;
    else if (status === 'balanced') balancedCount += 1;

    return {
      contact,
      status,
      given_count: givenCount,
      received_count: receivedCount,
      given_total_vnd: givenTotalVnd,
      received_total_vnd: receivedTotalVnd,
      given_estimated_vnd: givenEstVnd,
      received_estimated_vnd: receivedEstVnd,
      open_received_initial_count: openReceivedInitial.length,
      open_given_initial_count: openGivenInitial.length,
      open_received_initial_gifts: openReceivedInitial,
      open_given_initial_gifts: openGivenInitial,
      last_gift_date: cg[0]?.gift_date || null,
    };
  });

  return {
    giftViews,
    contactSummaries,
    stats: {
      waiting_us_count: waitingUsCount,
      waiting_them_count: waitingThemCount,
      balanced_count: balancedCount,
      total_given_vnd: totalGivenVnd,
      total_received_vnd: totalReceivedVnd,
      total_given_estimated_vnd: totalGivenEstVnd,
      total_received_estimated_vnd: totalReceivedEstVnd,
    },
  };
}

export function selectDuePersonalEventReminders(events: PersonalEventSummary[]): Array<{
  event: PersonalEventSummary;
  remindedKey: string;
}> {
  const due: Array<{ event: PersonalEventSummary; remindedKey: string }> = [];
  for (const ev of events) {
    if (ev.is_archived || !ev.remind_enabled) continue;
    if (!ev.next_solar_date || ev.days_until === null || ev.days_until < 0) continue;
    const daysList = Array.isArray(ev.remind_days_before) ? ev.remind_days_before : [3, 1, 0];
    if (!daysList.includes(ev.days_until)) continue;
    const key = `${ev.next_solar_date}:${ev.days_until}`;
    if (ev.last_reminded_key === key) continue;
    due.push({ event: ev, remindedKey: key });
  }
  due.sort((a, b) => (a.event.days_until ?? 0) - (b.event.days_until ?? 0));
  return due;
}

function escHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatPersonalEventReminderTelegramMessage(
  dueItems: Array<{ event: PersonalEventSummary; remindedKey: string }>,
  todayIso: string,
): string {
  if (dueItems.length === 0) return '';
  const todayLunar = solarIsoToLunar(todayIso);
  const headerLunar = todayLunar ? ` (${formatLunarShort(todayLunar, true)})` : '';
  const lines: string[] = [
    `🗓 <b>Nhắc lịch sự kiện &amp; Giỗ Tết</b>`,
    `<i>Hôm nay: ${formatSolarVi(todayIso)}${headerLunar}</i>`,
    '',
  ];
  for (const { event } of dueItems) {
    const countdown =
      event.days_until === 0
        ? '<b>HÔM NAY</b>'
        : event.days_until === 1
          ? '<b>Ngày mai</b>'
          : `Còn <b>${event.days_until} ngày</b>`;
    const typeLabel = SOCIAL_EVENT_TYPE_LABELS[event.event_type] || 'Sự kiện';
    const solarStr = event.next_solar_date ? formatSolarVi(event.next_solar_date) : '';
    const lunarStr = event.next_lunar_label ? ` (${escHtml(event.next_lunar_label)})` : '';
    const yearsNote =
      event.years_elapsed && event.years_elapsed > 0 ? ` · Lần thứ ${event.years_elapsed}` : '';
    const loc = event.location ? `\n   📍 ${escHtml(event.location)}` : '';
    const clamp = event.clamped_note ? `\n   ℹ️ <i>${escHtml(event.clamped_note)}</i>` : '';
    lines.push(
      `• ${countdown}: <b>${escHtml(event.title)}</b>\n   🏷 ${escHtml(typeLabel)}${yearsNote}\n   📅 ${solarStr}${lunarStr}${loc}${clamp}`,
    );
  }
  return lines.join('\n');
}

export function buildEventRecordPlaceholder(_e: PersonalEventRecord): string {
  return _e.title;
}
