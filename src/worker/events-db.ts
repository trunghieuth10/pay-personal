import { parseCsvTable } from '../shared/csv';
import { isWithinReminderWindow } from '../shared/credit-cards';
import {
  computeNextEventOccurrence,
  formatLunarShort,
  formatSolarVi,
  getTodayVnIso,
  lunarToSolar,
  parseIsoDate,
  solarIsoToLunar,
} from '../shared/lunar-calendar';
import {
  enrichContactsAndGifts,
  formatPersonalEventReminderTelegramMessage,
  GIFT_DIRECTION_LABELS,
  GIFT_FORM_LABELS,
  GIFT_RECIPROCITY_LABELS,
  normalizeContactKey,
  parseReminderDaysBefore,
  RELATION_GROUP_LABELS,
  selectDuePersonalEventReminders,
  SOCIAL_EVENT_TYPE_LABELS,
} from '../shared/social-events';
import type {
  AppSettings,
  BatchSocialGiftsInput,
  CalendarKind,
  CreateEventContactInput,
  CreatePersonalEventInput,
  CreateSocialGiftInput,
  EventContactRecord,
  EventRecurrenceKind,
  EventRelationGroup,
  EventsOverviewResponse,
  GiftAttendanceMode,
  GiftDirection,
  GiftFormKind,
  GiftReciprocityType,
  PersonalEventRecord,
  PersonalEventSummary,
  SocialEventType,
  SocialGiftAutoMatchItem,
  SocialGiftRecord,
  SocialGiftTxMatchCandidate,
  SocialGiftViewRecord,
} from '../shared/types';
import {
  buildEventsIcsCalendar,
  maskExternalIcalUrl,
  parseIcsCalendar,
  validateExternalIcalUrl,
} from '../shared/ics-calendar';
import {
  createManualTransaction,
  deleteTransactionsByIds,
  ensureSchema,
  getSettings,
  invalidateTransactionCaches,
  listBankAccounts,
  updateSettings,
} from './db';
import { generateRandomSecret } from './crypto';
import { parseTelegramChatIds, sendTelegramMessage } from './dispatcher';
import type { Env } from './env';
import { createPreciousHolding, listPreciousOverview } from './precious';
import { listActiveWallets } from './wallets-db';

const VALID_RELATION_GROUPS = new Set<string>(Object.keys(RELATION_GROUP_LABELS));
const VALID_EVENT_TYPES = new Set<string>(Object.keys(SOCIAL_EVENT_TYPE_LABELS));
const VALID_RECURRENCES = new Set<string>(['none', 'yearly_lunar', 'yearly_solar', 'monthly_lunar']);
const VALID_GIFT_FORMS = new Set<string>(['cash', 'transfer', 'gold', 'silver', 'fx', 'in_kind']);
const VALID_RECIPROCITY = new Set<string>(['initial', 'return', 'extra', 'one_way']);
const VALID_ATTENDANCE = new Set<string>(['attended', 'transfer', 'proxy']);

function normRelationGroup(raw: unknown): EventRelationGroup {
  const s = String(raw || 'friend').trim();
  return VALID_RELATION_GROUPS.has(s) ? (s as EventRelationGroup) : 'friend';
}

function normEventType(raw: unknown, fallback: SocialEventType = 'personal'): SocialEventType {
  const s = String(raw || fallback).trim();
  return VALID_EVENT_TYPES.has(s) ? (s as SocialEventType) : fallback;
}

function normRecurrence(raw: unknown): EventRecurrenceKind {
  const s = String(raw || 'none').trim();
  return VALID_RECURRENCES.has(s) ? (s as EventRecurrenceKind) : 'none';
}

function normGiftForm(raw: unknown): GiftFormKind {
  const s = String(raw || 'cash').trim();
  return VALID_GIFT_FORMS.has(s) ? (s as GiftFormKind) : 'cash';
}

function normDirection(raw: unknown): GiftDirection {
  return raw === 'received' ? 'received' : 'given';
}

function normReciprocity(raw: unknown): GiftReciprocityType {
  const s = String(raw || 'initial').trim();
  return VALID_RECIPROCITY.has(s) ? (s as GiftReciprocityType) : 'initial';
}

function normAttendance(raw: unknown, giftForm: GiftFormKind): GiftAttendanceMode {
  const s = String(raw || '').trim();
  if (VALID_ATTENDANCE.has(s)) return s as GiftAttendanceMode;
  return giftForm === 'transfer' ? 'transfer' : 'attended';
}

function mapContactRow(r: Record<string, unknown>): EventContactRecord {
  return {
    id: Number(r.id),
    name: String(r.name || ''),
    relation_group: normRelationGroup(r.relation_group),
    household_note: String(r.household_note || ''),
    phone: String(r.phone || ''),
    address: String(r.address || ''),
    note: String(r.note || ''),
    is_archived: Boolean(Number(r.is_archived || 0)),
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
  };
}

function mapEventRow(r: Record<string, unknown>): PersonalEventRecord {
  return {
    id: Number(r.id),
    title: String(r.title || ''),
    event_type: normEventType(r.event_type, 'personal'),
    calendar_type: r.calendar_type === 'lunar' ? 'lunar' : 'solar',
    solar_date: r.solar_date ? String(r.solar_date) : null,
    lunar_day: r.lunar_day !== null && r.lunar_day !== undefined ? Number(r.lunar_day) : null,
    lunar_month: r.lunar_month !== null && r.lunar_month !== undefined ? Number(r.lunar_month) : null,
    lunar_year: r.lunar_year !== null && r.lunar_year !== undefined ? Number(r.lunar_year) : null,
    lunar_is_leap: Boolean(Number(r.lunar_is_leap || 0)),
    recurrence: normRecurrence(r.recurrence),
    remind_enabled: Boolean(Number(r.remind_enabled ?? 1)),
    remind_days_before: parseReminderDaysBefore(r.remind_days_before_json),
    is_host_event: Boolean(Number(r.is_host_event || 0)),
    event_cost_vnd: Math.max(0, Math.round(Number(r.event_cost_vnd || 0))),
    default_exclude_report: Boolean(Number(r.default_exclude_report || 0)),
    location: String(r.location || ''),
    note: String(r.note || ''),
    last_reminded_key: r.last_reminded_key ? String(r.last_reminded_key) : null,
    external_uid: r.external_uid ? String(r.external_uid) : null,
    external_source: r.external_source ? String(r.external_source) : null,
    is_archived: Boolean(Number(r.is_archived || 0)),
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
  };
}

function mapGiftRow(r: Record<string, unknown>): SocialGiftRecord {
  return {
    id: Number(r.id),
    contact_id: r.contact_id !== null && r.contact_id !== undefined ? Number(r.contact_id) : null,
    event_id: r.event_id !== null && r.event_id !== undefined ? Number(r.event_id) : null,
    event_type: normEventType(r.event_type, 'wedding'),
    event_title: String(r.event_title || ''),
    invited_by: String(r.invited_by || ''),
    direction: normDirection(r.direction),
    reciprocity_type: normReciprocity(r.reciprocity_type),
    reply_to_gift_id:
      r.reply_to_gift_id !== null && r.reply_to_gift_id !== undefined ? Number(r.reply_to_gift_id) : null,
    gift_form: normGiftForm(r.gift_form),
    amount_vnd: Math.max(0, Math.round(Number(r.amount_vnd || 0))),
    asset_quantity:
      r.asset_quantity !== null && r.asset_quantity !== undefined ? Number(r.asset_quantity) : null,
    asset_unit: r.asset_unit ? String(r.asset_unit) : null,
    asset_quote_code: r.asset_quote_code ? String(r.asset_quote_code) : null,
    asset_label: r.asset_label ? String(r.asset_label) : null,
    in_kind_description: String(r.in_kind_description || ''),
    attendance_mode: normAttendance(r.attendance_mode, normGiftForm(r.gift_form)),
    proxy_person: String(r.proxy_person || ''),
    gift_date: String(r.gift_date || ''),
    lunar_date_label: String(r.lunar_date_label || ''),
    linked_transaction_id:
      r.linked_transaction_id !== null && r.linked_transaction_id !== undefined
        ? Number(r.linked_transaction_id)
        : null,
    linked_precious_holding_id:
      r.linked_precious_holding_id !== null && r.linked_precious_holding_id !== undefined
        ? Number(r.linked_precious_holding_id)
        : null,
    note: String(r.note || ''),
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
  };
}

function buildEventSummaries(
  events: PersonalEventRecord[],
  giftViews: SocialGiftViewRecord[],
  todayIso: string,
): PersonalEventSummary[] {
  const giftsByEvent = new Map<number, SocialGiftViewRecord[]>();
  for (const g of giftViews) {
    if (g.event_id) {
      const arr = giftsByEvent.get(g.event_id) || [];
      arr.push(g);
      giftsByEvent.set(g.event_id, arr);
    }
  }

  return events
    .map((ev) => {
      const occ = computeNextEventOccurrence(
        {
          calendar_type: ev.calendar_type,
          recurrence: ev.recurrence,
          solar_date: ev.solar_date,
          lunar_day: ev.lunar_day,
          lunar_month: ev.lunar_month,
          lunar_year: ev.lunar_year,
          lunar_is_leap: ev.lunar_is_leap,
        },
        todayIso,
      );

      let clampedNote: string | null = null;
      if (occ?.clamped_from_30) {
        clampedNote = `Tháng âm lịch năm nay chỉ có 29 ngày (quy về ngày 29).`;
      } else if (occ?.clamped_from_leap) {
        clampedNote = `Năm nay không có tháng nhuận tương ứng (quy về tháng thường).`;
      } else if (occ?.clamped_from_feb29) {
        clampedNote = `Năm không nhuận (quy về ngày 28/02).`;
      }

      const evGifts = giftsByEvent.get(ev.id) || [];
      let receivedCount = 0;
      let givenCount = 0;
      let receivedCash = 0;
      let receivedTransfer = 0;
      let receivedPrecious = 0;
      let receivedInKind = 0;
      let givenTotal = 0;

      for (const g of evGifts) {
        const val = g.current_estimated_vnd;
        if (g.direction === 'received') {
          receivedCount += 1;
          if (g.gift_form === 'cash') receivedCash += val;
          else if (g.gift_form === 'transfer') receivedTransfer += val;
          else if (g.gift_form === 'in_kind') receivedInKind += val;
          else receivedPrecious += val;
        } else {
          givenCount += 1;
          givenTotal += val;
        }
      }
      const receivedTotal = receivedCash + receivedTransfer + receivedPrecious + receivedInKind;

      return {
        ...ev,
        next_solar_date: occ?.next_solar_date || ev.solar_date,
        next_lunar_label: occ ? formatLunarShort(occ.next_lunar, true) : null,
        days_until: occ ? occ.days_until : null,
        years_elapsed: occ?.years_elapsed ?? null,
        clamped_note: clampedNote,
        gift_count: evGifts.length,
        received_count: receivedCount,
        given_count: givenCount,
        received_total_vnd: receivedTotal,
        received_cash_vnd: receivedCash,
        received_transfer_vnd: receivedTransfer,
        received_precious_vnd: receivedPrecious,
        received_inkind_vnd: receivedInKind,
        given_total_vnd: givenTotal,
        net_after_cost_vnd: receivedTotal - ev.event_cost_vnd,
      };
    })
    .sort((a, b) => {
      if (a.is_archived !== b.is_archived) return a.is_archived ? 1 : -1;
      const ad = a.days_until === null ? 999999 : a.days_until < 0 ? 500000 - a.days_until : a.days_until;
      const bd = b.days_until === null ? 999999 : b.days_until < 0 ? 500000 - b.days_until : b.days_until;
      return ad - bd || a.id - b.id;
    });
}

export async function getEventsOverview(
  db: D1Database,
  env?: Env,
  now: Date = new Date(),
): Promise<EventsOverviewResponse> {
  await ensureSchema(db);
  const todayIso = getTodayVnIso(now);

  const [contactsRes, eventsRes, giftsRes, preciousRes, settings] = await Promise.all([
    db
      .prepare('SELECT * FROM event_contacts ORDER BY is_archived ASC, name COLLATE NOCASE ASC, id ASC')
      .all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM personal_events ORDER BY is_archived ASC, id DESC').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM social_gifts ORDER BY gift_date DESC, id DESC').all<Record<string, unknown>>(),
    listPreciousOverview(db, env).catch(() => null),
    getSettings(db, env ?? ({} as Env)),
  ]);

  const contacts = (contactsRes.results || []).map(mapContactRow);
  const events = (eventsRes.results || []).map(mapEventRow);
  const gifts = (giftsRes.results || []).map(mapGiftRow);
  const quotes = preciousRes?.quotes || [];

  const { giftViews, contactSummaries, stats } = enrichContactsAndGifts(contacts, gifts, quotes);
  const eventSummaries = buildEventSummaries(events, giftViews, todayIso);

  const upcoming30dCount = eventSummaries.filter(
    (e) => !e.is_archived && e.days_until !== null && e.days_until >= 0 && e.days_until <= 30,
  ).length;

  return {
    contacts: contactSummaries,
    events: eventSummaries,
    gifts: giftViews,
    quotes,
    reminder_settings: {
      enabled: settings.event_reminder_enabled !== false,
      time: settings.event_reminder_time || '07:30',
      ical_token: settings.events_ical_token || (await ensureEventsIcalToken(db, env)),
      ical_name:
        settings.events_ical_name?.trim() ||
        (settings.shop_name?.trim() ? `${settings.shop_name.trim()} · Giỗ Tết & Sự kiện` : 'Finmark · Giỗ Tết & Sự kiện'),
      ical_timezone: settings.events_ical_timezone || 'Asia/Ho_Chi_Minh',
      ical_years_ahead: settings.events_ical_years_ahead || 5,
      ical_include_imported: Boolean(settings.events_ical_include_imported),
      external_ical_configured: Boolean(settings.events_external_ical_url?.trim()),
      external_ical_url_masked: maskExternalIcalUrl(settings.events_external_ical_url || ''),
      external_ical_last_sync_at: settings.events_external_ical_last_sync_at || '',
      external_ical_last_sync_status: settings.events_external_ical_last_sync_status || '',
    },
    stats: {
      upcoming_30d_count: upcoming30dCount,
      waiting_us_count: stats.waiting_us_count,
      waiting_them_count: stats.waiting_them_count,
      balanced_count: stats.balanced_count,
      total_given_vnd: stats.total_given_vnd,
      total_received_vnd: stats.total_received_vnd,
      total_given_estimated_vnd: stats.total_given_estimated_vnd,
      total_received_estimated_vnd: stats.total_received_estimated_vnd,
      gift_count: giftViews.length,
    },
  };
}

// --- Contacts CRUD ---

async function assertNoDuplicateContact(
  db: D1Database,
  name: string,
  relationGroup: EventRelationGroup,
  householdNote: string,
  excludeId?: number,
): Promise<void> {
  const key = normalizeContactKey(name, relationGroup, householdNote);
  const { results } = await db
    .prepare('SELECT id, name, relation_group, household_note FROM event_contacts WHERE is_archived = 0')
    .all<{ id: number; name: string; relation_group: string; household_note: string }>();
  for (const r of results || []) {
    if (excludeId && Number(r.id) === excludeId) continue;
    if (normalizeContactKey(r.name, r.relation_group, r.household_note) === key) {
      throw new Error(
        `Đã có hồ sơ "${r.name}" trong nhóm ${RELATION_GROUP_LABELS[relationGroup]}. Hãy thêm ghi chú phân biệt hộ gia đình nếu trùng tên.`,
      );
    }
  }
}

export async function createEventContact(
  db: D1Database,
  input: CreateEventContactInput,
): Promise<EventContactRecord> {
  await ensureSchema(db);
  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) throw new Error('Vui lòng nhập tên người / hộ gia đình');
  const relationGroup = normRelationGroup(input.relation_group);
  const householdNote = String(input.household_note || '').trim().slice(0, 120);
  const phone = String(input.phone || '').trim().slice(0, 40);
  const address = String(input.address || '').trim().slice(0, 200);
  const note = String(input.note || '').trim().slice(0, 400);

  await assertNoDuplicateContact(db, name, relationGroup, householdNote);

  const nowIso = new Date().toISOString();
  const res = await db
    .prepare(
      `INSERT INTO event_contacts (
        name, relation_group, household_note, phone, address, note, is_archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .bind(name, relationGroup, householdNote, phone, address, note, nowIso, nowIso)
    .run();
  const row = await db
    .prepare('SELECT * FROM event_contacts WHERE id = ?')
    .bind(Number(res.meta.last_row_id))
    .first<Record<string, unknown>>();
  return mapContactRow(row!);
}

export async function updateEventContact(
  db: D1Database,
  id: number,
  patch: Partial<CreateEventContactInput>,
): Promise<EventContactRecord> {
  await ensureSchema(db);
  const existing = await db
    .prepare('SELECT * FROM event_contacts WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) throw new Error('Không tìm thấy hồ sơ liên hệ');
  const cur = mapContactRow(existing);

  const nextName = patch.name !== undefined ? String(patch.name).trim().slice(0, 120) : cur.name;
  if (!nextName) throw new Error('Tên không được để trống');
  const nextGroup = patch.relation_group !== undefined ? normRelationGroup(patch.relation_group) : cur.relation_group;
  const nextHouse =
    patch.household_note !== undefined ? String(patch.household_note).trim().slice(0, 120) : cur.household_note;
  const nextPhone = patch.phone !== undefined ? String(patch.phone).trim().slice(0, 40) : cur.phone;
  const nextAddr = patch.address !== undefined ? String(patch.address).trim().slice(0, 200) : cur.address;
  const nextNote = patch.note !== undefined ? String(patch.note).trim().slice(0, 400) : cur.note;
  const nextArchived = patch.is_archived !== undefined ? (patch.is_archived ? 1 : 0) : cur.is_archived ? 1 : 0;

  if (!nextArchived) {
    await assertNoDuplicateContact(db, nextName, nextGroup, nextHouse, id);
  }

  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE event_contacts
       SET name = ?, relation_group = ?, household_note = ?, phone = ?, address = ?, note = ?, is_archived = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(nextName, nextGroup, nextHouse, nextPhone, nextAddr, nextNote, nextArchived, nowIso, id)
    .run();

  const updated = await db
    .prepare('SELECT * FROM event_contacts WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  return mapContactRow(updated!);
}

export async function deleteEventContact(db: D1Database, id: number): Promise<void> {
  await ensureSchema(db);
  await db.batch([
    db.prepare('UPDATE social_gifts SET contact_id = NULL WHERE contact_id = ?').bind(id),
    db.prepare('DELETE FROM event_contacts WHERE id = ?').bind(id),
  ]);
}

// --- Personal Events CRUD ---

function resolveEventDates(input: {
  calendar_type: CalendarKind;
  solar_date?: string | null;
  lunar_day?: number | null;
  lunar_month?: number | null;
  lunar_year?: number | null;
  lunar_is_leap?: boolean;
}): {
  calendarType: CalendarKind;
  solarDate: string;
  lunarDay: number;
  lunarMonth: number;
  lunarYear: number;
  lunarIsLeap: number;
} {
  if (input.calendar_type === 'lunar') {
    const ld = Math.trunc(Number(input.lunar_day || 0));
    const lm = Math.trunc(Number(input.lunar_month || 0));
    const ly = Math.trunc(Number(input.lunar_year || 0)) || (solarIsoToLunar(getTodayVnIso())?.year ?? 2026);
    if (ld < 1 || ld > 30 || lm < 1 || lm > 12 || ly < 1900 || ly > 2100) {
      throw new Error('Ngày âm lịch không hợp lệ (ngày 1–30, tháng 1–12)');
    }
    const conv = lunarToSolar(ld, lm, ly, Boolean(input.lunar_is_leap), { clampDay: true });
    if (!conv) throw new Error('Không quy đổi được ngày âm lịch sang dương lịch');
    const actualLunar = solarIsoToLunar(conv.isoDate);
    return {
      calendarType: 'lunar',
      solarDate: conv.isoDate,
      lunarDay: ld,
      lunarMonth: lm,
      lunarYear: ly,
      lunarIsLeap: actualLunar?.isLeap ? 1 : input.lunar_is_leap ? 1 : 0,
    };
  }

  const rawSolar = String(input.solar_date || '').trim();
  const parsed = parseIsoDate(rawSolar);
  if (!parsed) throw new Error('Ngày dương lịch không hợp lệ (YYYY-MM-DD)');
  const iso = `${parsed.year}-${String(parsed.month).padStart(2, '0')}-${String(parsed.day).padStart(2, '0')}`;
  const lunar = solarIsoToLunar(iso);
  if (!lunar) throw new Error('Không quy đổi được ngày dương lịch sang âm lịch');
  return {
    calendarType: 'solar',
    solarDate: iso,
    lunarDay: lunar.day,
    lunarMonth: lunar.month,
    lunarYear: lunar.year,
    lunarIsLeap: lunar.isLeap ? 1 : 0,
  };
}

export async function createPersonalEvent(
  db: D1Database,
  input: CreatePersonalEventInput,
): Promise<PersonalEventRecord> {
  await ensureSchema(db);
  const title = String(input.title || '').trim().slice(0, 140);
  if (!title) throw new Error('Vui lòng nhập tên sự kiện');
  const eventType = normEventType(input.event_type, 'personal');
  const calendarType: CalendarKind = input.calendar_type === 'lunar' ? 'lunar' : 'solar';
  const dates = resolveEventDates({
    calendar_type: calendarType,
    solar_date: input.solar_date,
    lunar_day: input.lunar_day,
    lunar_month: input.lunar_month,
    lunar_year: input.lunar_year,
    lunar_is_leap: input.lunar_is_leap,
  });

  const recurrence = normRecurrence(input.recurrence);
  const remindEnabled = input.remind_enabled === false ? 0 : 1;
  const remindDays = parseReminderDaysBefore(input.remind_days_before);
  const isHostEvent = input.is_host_event ? 1 : 0;
  const costVnd = Math.max(0, Math.round(Number(input.event_cost_vnd || 0)));
  const defaultExclude =
    input.default_exclude_report !== undefined ? (input.default_exclude_report ? 1 : 0) : isHostEvent;
  const location = String(input.location || '').trim().slice(0, 200);
  const note = String(input.note || '').trim().slice(0, 500);
  const nowIso = new Date().toISOString();

  const res = await db
    .prepare(
      `INSERT INTO personal_events (
        title, event_type, calendar_type, solar_date,
        lunar_day, lunar_month, lunar_year, lunar_is_leap,
        recurrence, remind_enabled, remind_days_before_json,
        is_host_event, event_cost_vnd, default_exclude_report,
        location, note, last_reminded_key, is_archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
    )
    .bind(
      title,
      eventType,
      dates.calendarType,
      dates.solarDate,
      dates.lunarDay,
      dates.lunarMonth,
      dates.lunarYear,
      dates.lunarIsLeap,
      recurrence,
      remindEnabled,
      JSON.stringify(remindDays),
      isHostEvent,
      costVnd,
      defaultExclude,
      location,
      note,
      nowIso,
      nowIso,
    )
    .run();

  const row = await db
    .prepare('SELECT * FROM personal_events WHERE id = ?')
    .bind(Number(res.meta.last_row_id))
    .first<Record<string, unknown>>();
  return mapEventRow(row!);
}

export async function updatePersonalEvent(
  db: D1Database,
  id: number,
  patch: Partial<CreatePersonalEventInput>,
): Promise<PersonalEventRecord> {
  await ensureSchema(db);
  const existing = await db
    .prepare('SELECT * FROM personal_events WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) throw new Error('Không tìm thấy sự kiện');
  const cur = mapEventRow(existing);

  const nextTitle = patch.title !== undefined ? String(patch.title).trim().slice(0, 140) : cur.title;
  if (!nextTitle) throw new Error('Tên sự kiện không được để trống');
  const nextType = patch.event_type !== undefined ? normEventType(patch.event_type, cur.event_type) : cur.event_type;
  const nextCalType: CalendarKind =
    patch.calendar_type !== undefined ? (patch.calendar_type === 'lunar' ? 'lunar' : 'solar') : cur.calendar_type;
  const dates = resolveEventDates({
    calendar_type: nextCalType,
    solar_date: patch.solar_date !== undefined ? patch.solar_date : cur.solar_date,
    lunar_day: patch.lunar_day !== undefined ? patch.lunar_day : cur.lunar_day,
    lunar_month: patch.lunar_month !== undefined ? patch.lunar_month : cur.lunar_month,
    lunar_year: patch.lunar_year !== undefined ? patch.lunar_year : cur.lunar_year,
    lunar_is_leap: patch.lunar_is_leap !== undefined ? patch.lunar_is_leap : cur.lunar_is_leap,
  });

  const nextRecurrence = patch.recurrence !== undefined ? normRecurrence(patch.recurrence) : cur.recurrence;
  const nextRemindEnabled =
    patch.remind_enabled !== undefined ? (patch.remind_enabled ? 1 : 0) : cur.remind_enabled ? 1 : 0;
  const nextRemindDays =
    patch.remind_days_before !== undefined ? parseReminderDaysBefore(patch.remind_days_before) : cur.remind_days_before;
  const nextIsHost =
    patch.is_host_event !== undefined ? (patch.is_host_event ? 1 : 0) : cur.is_host_event ? 1 : 0;
  const nextCost =
    patch.event_cost_vnd !== undefined ? Math.max(0, Math.round(Number(patch.event_cost_vnd || 0))) : cur.event_cost_vnd;
  const nextExclude =
    patch.default_exclude_report !== undefined
      ? patch.default_exclude_report
        ? 1
        : 0
      : cur.default_exclude_report
        ? 1
        : 0;
  const nextLocation = patch.location !== undefined ? String(patch.location).trim().slice(0, 200) : cur.location;
  const nextNote = patch.note !== undefined ? String(patch.note).trim().slice(0, 500) : cur.note;
  const nextArchived = patch.is_archived !== undefined ? (patch.is_archived ? 1 : 0) : cur.is_archived ? 1 : 0;
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `UPDATE personal_events
       SET title = ?, event_type = ?, calendar_type = ?, solar_date = ?,
           lunar_day = ?, lunar_month = ?, lunar_year = ?, lunar_is_leap = ?,
           recurrence = ?, remind_enabled = ?, remind_days_before_json = ?,
           is_host_event = ?, event_cost_vnd = ?, default_exclude_report = ?,
           location = ?, note = ?, is_archived = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      nextTitle,
      nextType,
      dates.calendarType,
      dates.solarDate,
      dates.lunarDay,
      dates.lunarMonth,
      dates.lunarYear,
      dates.lunarIsLeap,
      nextRecurrence,
      nextRemindEnabled,
      JSON.stringify(nextRemindDays),
      nextIsHost,
      nextCost,
      nextExclude,
      nextLocation,
      nextNote,
      nextArchived,
      nowIso,
      id,
    )
    .run();

  const updated = await db
    .prepare('SELECT * FROM personal_events WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  return mapEventRow(updated!);
}

export async function deletePersonalEvent(db: D1Database, id: number): Promise<void> {
  await ensureSchema(db);
  await db.batch([
    db.prepare('UPDATE social_gifts SET event_id = NULL WHERE event_id = ?').bind(id),
    db.prepare('DELETE FROM personal_events WHERE id = ?').bind(id),
  ]);
}

// --- Social Gifts CRUD, Linking & Batch Entry ---

async function resolveTransactionEndpoint(
  db: D1Database,
  giftForm: GiftFormKind,
  walletId?: number | null,
  bankAccountId?: number | null,
): Promise<{
  bank_code: string;
  bank_name: string;
  account_number: string | null;
  wallet_id: number | null;
}> {
  if (walletId && Number(walletId) > 0) {
    const wallets = await listActiveWallets(db);
    const w = wallets.find((x) => x.id === Number(walletId));
    if (w) {
      return {
        bank_code: w.provider_code || 'CASH',
        bank_name: w.name,
        account_number: w.account_ref || null,
        wallet_id: w.id,
      };
    }
  }
  if (bankAccountId && Number(bankAccountId) > 0) {
    const accounts = await listBankAccounts(db);
    const acc = accounts.find((x) => x.id === Number(bankAccountId));
    if (acc) {
      return {
        bank_code: acc.bank_code,
        bank_name: acc.bank_name,
        account_number: acc.account_number,
        wallet_id: null,
      };
    }
  }
  if (giftForm === 'cash') {
    const wallets = await listActiveWallets(db);
    const defCash =
      wallets.find((w) => w.wallet_type === 'cash' && w.is_default) ||
      wallets.find((w) => w.provider_code.toUpperCase() === 'CASH');
    return {
      bank_code: 'CASH',
      bank_name: defCash?.name || 'Ví tiền mặt',
      account_number: null,
      wallet_id: defCash?.id ?? null,
    };
  }
  return {
    bank_code: 'CASH',
    bank_name: 'Tiền mặt / Ghi tay',
    account_number: null,
    wallet_id: null,
  };
}

function buildLunarLabelForDate(isoDate: string): string {
  const l = solarIsoToLunar(isoDate);
  return l ? formatLunarShort(l, true) : '';
}

async function resolveOrCreateContact(
  db: D1Database,
  opts: {
    contact_id?: number | null;
    name?: string;
    relation_group?: EventRelationGroup;
    household_note?: string;
  },
): Promise<{ id: number; name: string } | null> {
  if (opts.contact_id && Number(opts.contact_id) > 0) {
    const row = await db
      .prepare('SELECT id, name FROM event_contacts WHERE id = ?')
      .bind(Number(opts.contact_id))
      .first<{ id: number; name: string }>();
    if (!row) throw new Error('Không tìm thấy hồ sơ liên hệ đã chọn');
    return { id: Number(row.id), name: String(row.name) };
  }
  const cleanName = String(opts.name || '').trim().slice(0, 120);
  if (!cleanName) return null;

  const group = normRelationGroup(opts.relation_group);
  const house = String(opts.household_note || '').trim().slice(0, 120);
  const targetKey = normalizeContactKey(cleanName, group, house);

  const { results } = await db
    .prepare('SELECT id, name, relation_group, household_note FROM event_contacts WHERE is_archived = 0')
    .all<{ id: number; name: string; relation_group: string; household_note: string }>();
  const existing = (results || []).find(
    (r) => normalizeContactKey(r.name, r.relation_group, r.household_note) === targetKey,
  );
  if (existing) {
    return { id: Number(existing.id), name: String(existing.name) };
  }

  const nowIso = new Date().toISOString();
  const ins = await db
    .prepare(
      `INSERT INTO event_contacts (
        name, relation_group, household_note, phone, address, note, is_archived, created_at, updated_at
      ) VALUES (?, ?, ?, '', '', '', 0, ?, ?)`,
    )
    .bind(cleanName, group, house, nowIso, nowIso)
    .run();
  return { id: Number(ins.meta.last_row_id), name: cleanName };
}

export async function createSocialGift(
  db: D1Database,
  input: CreateSocialGiftInput,
): Promise<SocialGiftRecord> {
  await ensureSchema(db);
  const giftDate = parseIsoDate(input.gift_date) ? input.gift_date.slice(0, 10) : getTodayVnIso();
  const direction = normDirection(input.direction);
  const eventType = normEventType(input.event_type, 'wedding');
  const giftForm = normGiftForm(input.gift_form);
  const reciprocityType = normReciprocity(input.reciprocity_type);
  const attendanceMode = normAttendance(input.attendance_mode, giftForm);
  const amountVnd = Math.max(0, Math.round(Number(input.amount_vnd || 0)));
  const isPrecious = giftForm === 'gold' || giftForm === 'silver' || giftForm === 'fx';
  const assetQty =
    isPrecious && input.asset_quantity !== null && input.asset_quantity !== undefined
      ? Number(input.asset_quantity)
      : null;
  if (isPrecious && (!assetQty || !Number.isFinite(assetQty) || assetQty <= 0)) {
    throw new Error('Vui lòng nhập số lượng vàng / bạc / ngoại tệ lớn hơn 0');
  }
  if (amountVnd <= 0 && !isPrecious && giftForm !== 'in_kind') {
    throw new Error('Số tiền phải lớn hơn 0');
  }
  if (giftForm === 'in_kind' && !String(input.in_kind_description || '').trim() && amountVnd <= 0) {
    throw new Error('Vui lòng nhập mô tả quà hoặc giá trị quy đổi');
  }

  const contact = await resolveOrCreateContact(db, {
    contact_id: input.contact_id,
    name: input.new_contact_name,
    relation_group: input.new_contact_relation_group,
    household_note: input.new_contact_household_note,
  });

  const eventId = input.event_id && Number(input.event_id) > 0 ? Number(input.event_id) : null;
  let eventTitle = String(input.event_title || '').trim().slice(0, 140);
  if (!eventTitle && eventId) {
    const evRow = await db
      .prepare('SELECT title FROM personal_events WHERE id = ?')
      .bind(eventId)
      .first<{ title: string }>();
    if (evRow?.title) eventTitle = String(evRow.title);
  }
  if (!eventTitle) eventTitle = SOCIAL_EVENT_TYPE_LABELS[eventType];

  const replyToId =
    input.reply_to_gift_id && Number(input.reply_to_gift_id) > 0 ? Number(input.reply_to_gift_id) : null;
  const assetUnit = isPrecious
    ? String(input.asset_unit || (giftForm === 'silver' ? 'lượng' : giftForm === 'fx' ? 'USD' : 'chỉ')).trim()
    : null;
  const assetQuoteCode = isPrecious
    ? String(input.asset_quote_code || (giftForm === 'gold' ? 'UNBRANDED:GOLD_9999' : `MANUAL:${giftForm.toUpperCase()}`)).trim()
    : null;
  const assetLabel = isPrecious
    ? String(
        input.asset_label ||
          (giftForm === 'gold'
            ? 'Vàng nhẫn trơn 9999 (không thương hiệu)'
            : giftForm === 'silver'
              ? 'Bạc'
              : 'Ngoại tệ'),
      )
        .trim()
        .slice(0, 120)
    : null;
  const inKindDesc = String(input.in_kind_description || '').trim().slice(0, 240);
  const proxyPerson = attendanceMode === 'proxy' ? String(input.proxy_person || '').trim().slice(0, 120) : '';
  const note = String(input.note || '').trim().slice(0, 500);
  const lunarLabel = buildLunarLabelForDate(giftDate);

  let linkedTxId =
    input.linked_transaction_id && Number(input.linked_transaction_id) > 0
      ? Number(input.linked_transaction_id)
      : null;

  if (linkedTxId) {
    const txExists = await db
      .prepare('SELECT id FROM transactions WHERE id = ? LIMIT 1')
      .bind(linkedTxId)
      .first<{ id: number }>();
    if (!txExists) {
      throw new Error(`Không tìm thấy giao dịch #${linkedTxId} để liên kết`);
    }
  }

  const canCreateTxForForm =
    giftForm === 'cash' || giftForm === 'transfer' || direction === 'given';

  if (!linkedTxId && input.create_transaction && amountVnd > 0 && canCreateTxForForm) {
    const endpointForm: GiftFormKind =
      giftForm === 'cash' || giftForm === 'transfer'
        ? giftForm
        : input.bank_account_id
          ? 'transfer'
          : 'cash';
    const ep = await resolveTransactionEndpoint(db, endpointForm, input.wallet_id, input.bank_account_id);
    const excludeDefault = direction === 'received';
    const shouldExclude =
      input.exclude_from_report !== undefined ? Boolean(input.exclude_from_report) : excludeDefault;
    let actionLabel = direction === 'given' ? 'Mừng/Viếng' : 'Nhận mừng/viếng';
    if (direction === 'given') {
      if (isPrecious) {
        const assetShort = `${assetQty ?? ''} ${assetUnit || ''} ${assetLabel || GIFT_FORM_LABELS[giftForm]}`.replace(/\s+/g, ' ').trim();
        actionLabel = `Mua ${assetShort} mừng/viếng`;
      } else if (giftForm === 'in_kind') {
        actionLabel = inKindDesc ? `Mua quà (${inKindDesc}) mừng/viếng` : 'Mua quà mừng/viếng';
      }
    }
    const descParts = [
      actionLabel,
      eventTitle,
      contact ? `- ${contact.name}` : '',
      proxyPerson ? `(gửi qua ${proxyPerson})` : '',
    ].filter(Boolean);
    const tx = await createManualTransaction(db, {
      transaction_type: direction === 'received' ? 'credit' : 'debit',
      amount: amountVnd,
      bank_code: ep.bank_code,
      bank_name: ep.bank_name,
      account_number: ep.account_number,
      wallet_id: ep.wallet_id,
      description: descParts.join(' '),
      note: note || null,
      sender_name: contact?.name || null,
      transaction_date: `${giftDate}T12:00:00+07:00`,
      exclude_from_report: shouldExclude,
    });
    linkedTxId = tx.id;
  }

  let linkedHoldingId =
    input.linked_precious_holding_id && Number(input.linked_precious_holding_id) > 0
      ? Number(input.linked_precious_holding_id)
      : null;

  if (!linkedHoldingId && input.sync_precious_holding && isPrecious && assetQty && assetQty > 0) {
    const unitPrice = amountVnd > 0 ? Math.round(amountVnd / assetQty) : 1;
    const holding = await createPreciousHolding(db, {
      asset_type: giftForm,
      action: direction === 'received' ? 'buy' : 'sell',
      quote_code: assetQuoteCode || `MANUAL:${giftForm.toUpperCase()}`,
      brand_name: assetLabel || (giftForm === 'gold' ? 'Vàng không thương hiệu' : giftForm === 'silver' ? 'Bạc' : 'Ngoại tệ'),
      quantity: assetQty,
      unit: assetUnit || 'chỉ',
      unit_price: unitPrice,
      trade_date: giftDate,
      note: `Hiếu hỉ: ${eventTitle}${contact ? ` (${contact.name})` : ''}`,
      linked_transaction_id: linkedTxId,
    });
    linkedHoldingId = holding.id;
  }

  const nowIso = new Date().toISOString();
  const res = await db
    .prepare(
      `INSERT INTO social_gifts (
        contact_id, event_id, event_type, event_title, invited_by, direction, reciprocity_type,
        reply_to_gift_id, gift_form, amount_vnd, asset_quantity, asset_unit,
        asset_quote_code, asset_label, in_kind_description, attendance_mode,
        proxy_person, gift_date, lunar_date_label, linked_transaction_id,
        linked_precious_holding_id, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      contact?.id ?? null,
      eventId,
      eventType,
      eventTitle,
      String(input.invited_by || '').trim().slice(0, 80),
      direction,
      reciprocityType,
      replyToId,
      giftForm,
      amountVnd,
      assetQty,
      assetUnit,
      assetQuoteCode,
      assetLabel,
      inKindDesc,
      attendanceMode,
      proxyPerson,
      giftDate,
      lunarLabel,
      linkedTxId,
      linkedHoldingId,
      note,
      nowIso,
      nowIso,
    )
    .run();

  if (linkedTxId) invalidateTransactionCaches(db);
  const row = await db
    .prepare('SELECT * FROM social_gifts WHERE id = ?')
    .bind(Number(res.meta.last_row_id))
    .first<Record<string, unknown>>();
  return mapGiftRow(row!);
}

export async function updateSocialGift(
  db: D1Database,
  id: number,
  patch: Partial<CreateSocialGiftInput>,
): Promise<SocialGiftRecord> {
  await ensureSchema(db);
  const existing = await db
    .prepare('SELECT * FROM social_gifts WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) throw new Error('Không tìm thấy mục ghi sổ hiếu hỉ');
  const cur = mapGiftRow(existing);

  const nextContactId =
    patch.contact_id !== undefined
      ? patch.contact_id && Number(patch.contact_id) > 0
        ? Number(patch.contact_id)
        : null
      : cur.contact_id;
  const nextEventId =
    patch.event_id !== undefined
      ? patch.event_id && Number(patch.event_id) > 0
        ? Number(patch.event_id)
        : null
      : cur.event_id;
  const nextEventType =
    patch.event_type !== undefined ? normEventType(patch.event_type, cur.event_type) : cur.event_type;
  const nextEventTitle =
    patch.event_title !== undefined ? String(patch.event_title).trim().slice(0, 140) : cur.event_title;
  const nextDirection = patch.direction !== undefined ? normDirection(patch.direction) : cur.direction;
  const nextReciprocity =
    patch.reciprocity_type !== undefined ? normReciprocity(patch.reciprocity_type) : cur.reciprocity_type;
  const nextReplyId =
    patch.reply_to_gift_id !== undefined
      ? patch.reply_to_gift_id && Number(patch.reply_to_gift_id) > 0 && Number(patch.reply_to_gift_id) !== id
        ? Number(patch.reply_to_gift_id)
        : null
      : cur.reply_to_gift_id;
  const nextForm = patch.gift_form !== undefined ? normGiftForm(patch.gift_form) : cur.gift_form;
  const nextAmount =
    patch.amount_vnd !== undefined ? Math.max(0, Math.round(Number(patch.amount_vnd || 0))) : cur.amount_vnd;
  const nextQty = patch.asset_quantity !== undefined ? patch.asset_quantity : cur.asset_quantity;
  const nextUnit = patch.asset_unit !== undefined ? patch.asset_unit : cur.asset_unit;
  const nextQuoteCode = patch.asset_quote_code !== undefined ? patch.asset_quote_code : cur.asset_quote_code;
  const nextAssetLabel = patch.asset_label !== undefined ? patch.asset_label : cur.asset_label;
  const nextInKind =
    patch.in_kind_description !== undefined ? String(patch.in_kind_description).trim().slice(0, 240) : cur.in_kind_description;
  const nextAttendance =
    patch.attendance_mode !== undefined ? normAttendance(patch.attendance_mode, nextForm) : cur.attendance_mode;
  const nextProxy =
    nextAttendance === 'proxy'
      ? patch.proxy_person !== undefined
        ? String(patch.proxy_person).trim().slice(0, 120)
        : cur.proxy_person
      : '';
  const nextDate =
    patch.gift_date !== undefined && parseIsoDate(patch.gift_date) ? patch.gift_date.slice(0, 10) : cur.gift_date;
  const nextLunarLabel = buildLunarLabelForDate(nextDate);
  const nextNote = patch.note !== undefined ? String(patch.note).trim().slice(0, 500) : cur.note;
  const nextLinkedTx =
    patch.linked_transaction_id !== undefined
      ? patch.linked_transaction_id && Number(patch.linked_transaction_id) > 0
        ? Number(patch.linked_transaction_id)
        : null
      : cur.linked_transaction_id;
  if (nextLinkedTx && nextLinkedTx !== cur.linked_transaction_id) {
    const txExists = await db
      .prepare('SELECT id FROM transactions WHERE id = ? LIMIT 1')
      .bind(nextLinkedTx)
      .first<{ id: number }>();
    if (!txExists) {
      throw new Error(`Không tìm thấy giao dịch #${nextLinkedTx} để liên kết`);
    }
  }
  const nextLinkedHolding =
    patch.linked_precious_holding_id !== undefined
      ? patch.linked_precious_holding_id && Number(patch.linked_precious_holding_id) > 0
        ? Number(patch.linked_precious_holding_id)
        : null
      : cur.linked_precious_holding_id;
  const nowIso = new Date().toISOString();

  const nextInvitedBy =
    patch.invited_by !== undefined ? String(patch.invited_by || '').trim().slice(0, 80) : cur.invited_by;
  await db
    .prepare(
      `UPDATE social_gifts
       SET contact_id = ?, event_id = ?, event_type = ?, event_title = ?, invited_by = ?, direction = ?,
           reciprocity_type = ?, reply_to_gift_id = ?, gift_form = ?, amount_vnd = ?,
           asset_quantity = ?, asset_unit = ?, asset_quote_code = ?, asset_label = ?,
           in_kind_description = ?, attendance_mode = ?, proxy_person = ?,
           gift_date = ?, lunar_date_label = ?, linked_transaction_id = ?,
           linked_precious_holding_id = ?, note = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      nextContactId,
      nextEventId,
      nextEventType,
      nextEventTitle,
      nextInvitedBy,
      nextDirection,
      nextReciprocity,
      nextReplyId,
      nextForm,
      nextAmount,
      nextQty,
      nextUnit,
      nextQuoteCode,
      nextAssetLabel,
      nextInKind,
      nextAttendance,
      nextProxy,
      nextDate,
      nextLunarLabel,
      nextLinkedTx,
      nextLinkedHolding,
      nextNote,
      nowIso,
      id,
    )
    .run();

  if (patch.sync_linked_transaction && nextLinkedTx && nextAmount > 0) {
    const linkedTx = await db
      .prepare("SELECT id, source FROM transactions WHERE id = ? LIMIT 1")
      .bind(nextLinkedTx)
      .first<{ id: number; source: string }>();
    if (linkedTx && linkedTx.source === 'manual') {
      await db
        .prepare(
          'UPDATE transactions SET amount = ?, transaction_type = ?, transaction_date = ? WHERE id = ?',
        )
        .bind(nextAmount, nextDirection === 'received' ? 'credit' : 'debit', `${nextDate}T12:00:00+07:00`, nextLinkedTx)
        .run();
      invalidateTransactionCaches(db);
    }
  }

  const row = await db
    .prepare('SELECT * FROM social_gifts WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  return mapGiftRow(row!);
}

export async function deleteSocialGift(
  db: D1Database,
  id: number,
  opts?: { deleteLinkedManualTx?: boolean },
): Promise<void> {
  await ensureSchema(db);
  let manualTxToDelete: number | null = null;
  if (opts?.deleteLinkedManualTx) {
    const row = await db
      .prepare('SELECT linked_transaction_id FROM social_gifts WHERE id = ? LIMIT 1')
      .bind(id)
      .first<{ linked_transaction_id: number | null }>();
    const txId = row?.linked_transaction_id ? Number(row.linked_transaction_id) : null;
    if (txId) {
      const tx = await db
        .prepare("SELECT id, source FROM transactions WHERE id = ? LIMIT 1")
        .bind(txId)
        .first<{ id: number; source: string }>();
      const otherRef = await db
        .prepare('SELECT id FROM social_gifts WHERE linked_transaction_id = ? AND id != ? LIMIT 1')
        .bind(txId, id)
        .first<{ id: number }>();
      if (tx && tx.source === 'manual' && !otherRef) {
        manualTxToDelete = txId;
      }
    }
  }
  await db.batch([
    db.prepare('UPDATE social_gifts SET reply_to_gift_id = NULL WHERE reply_to_gift_id = ?').bind(id),
    db.prepare('DELETE FROM social_gifts WHERE id = ?').bind(id),
  ]);
  if (manualTxToDelete) {
    await deleteTransactionsByIds(db, [manualTxToDelete]);
  }
}

export async function createBatchSocialGifts(
  db: D1Database,
  input: BatchSocialGiftsInput,
): Promise<{ created_count: number; total_amount_vnd: number; summary_transaction_id: number | null; gifts: SocialGiftRecord[] }> {
  await ensureSchema(db);
  const rawItems = Array.isArray(input.items) ? input.items.slice(0, 200) : [];
  if (rawItems.length === 0) throw new Error('Danh sách phong bì trống');

  const giftDate = parseIsoDate(input.gift_date) ? input.gift_date.slice(0, 10) : getTodayVnIso();
  const direction = normDirection(input.direction || 'received');
  const eventType = normEventType(input.event_type, 'wedding');
  const eventId = input.event_id && Number(input.event_id) > 0 ? Number(input.event_id) : null;
  let eventTitle = String(input.event_title || '').trim().slice(0, 140);
  if (!eventTitle && eventId) {
    const evRow = await db
      .prepare('SELECT title FROM personal_events WHERE id = ?')
      .bind(eventId)
      .first<{ title: string }>();
    if (evRow?.title) eventTitle = String(evRow.title);
  }
  if (!eventTitle) eventTitle = SOCIAL_EVENT_TYPE_LABELS[eventType];

  const created: SocialGiftRecord[] = [];
  let cashTransferTotal = 0;

  for (const item of rawItems) {
    if (!String(item.contact_name || '').trim() && !item.contact_id) continue;
    const contact = await resolveOrCreateContact(db, {
      contact_id: item.contact_id,
      name: item.contact_name,
      relation_group: item.relation_group,
      household_note: item.household_note,
    });

    // Auto-detect return gift if caller did not explicitly choose reciprocity_type
    let reciprocity: GiftReciprocityType = item.reciprocity_type
      ? normReciprocity(item.reciprocity_type)
      : 'initial';
    let replyToId: number | null = null;
    if (!item.reciprocity_type && contact?.id) {
      const oppDir = direction === 'received' ? 'given' : 'received';
      const prior = await db
        .prepare(
          `SELECT g.id FROM social_gifts g
           WHERE g.contact_id = ? AND g.direction = ? AND g.reciprocity_type = 'initial'
             AND NOT EXISTS (SELECT 1 FROM social_gifts r WHERE r.reply_to_gift_id = g.id)
           ORDER BY g.gift_date ASC, g.id ASC LIMIT 1`,
        )
        .bind(contact.id, oppDir)
        .first<{ id: number }>();
      if (prior?.id) {
        reciprocity = 'return';
        replyToId = Number(prior.id);
      }
    }

    const g = await createSocialGift(db, {
      contact_id: contact?.id ?? null,
      event_id: eventId,
      event_type: eventType,
      event_title: eventTitle,
      invited_by: String(item.invited_by ?? input.invited_by ?? '').trim().slice(0, 80),
      direction,
      reciprocity_type: reciprocity,
      reply_to_gift_id: replyToId,
      gift_form: item.gift_form,
      amount_vnd: item.amount_vnd,
      asset_quantity: item.asset_quantity,
      asset_unit: item.asset_unit,
      asset_quote_code: item.asset_quote_code,
      asset_label: item.asset_label,
      in_kind_description: item.in_kind_description,
      attendance_mode: item.attendance_mode,
      proxy_person: item.proxy_person,
      gift_date: giftDate,
      note: item.note,
      create_transaction: false,
      sync_precious_holding: Boolean(input.sync_precious_holdings),
    });
    created.push(g);
    if (g.gift_form === 'cash' || g.gift_form === 'transfer') {
      cashTransferTotal += g.amount_vnd;
    }
  }

  let summaryTxId: number | null = null;
  if (input.create_summary_transaction && cashTransferTotal > 0 && created.length > 0) {
    const ep = await resolveTransactionEndpoint(db, 'cash', input.wallet_id, input.bank_account_id);
    const shouldExclude = input.exclude_from_report !== undefined ? Boolean(input.exclude_from_report) : true;
    const tx = await createManualTransaction(db, {
      transaction_type: direction === 'received' ? 'credit' : 'debit',
      amount: cashTransferTotal,
      bank_code: ep.bank_code,
      bank_name: ep.bank_name,
      account_number: ep.account_number,
      wallet_id: ep.wallet_id,
      description: `Tổng hợp ${created.length} phong bì · ${eventTitle}`,
      transaction_date: `${giftDate}T12:00:00+07:00`,
      exclude_from_report: shouldExclude,
    });
    summaryTxId = tx.id;
    invalidateTransactionCaches(db);
  }

  return {
    created_count: created.length,
    total_amount_vnd: created.reduce((s, x) => s + x.amount_vnd, 0),
    summary_transaction_id: summaryTxId,
    gifts: created,
  };
}

export async function getSocialGiftByTransactionId(
  db: D1Database,
  txId: number,
): Promise<SocialGiftRecord | null> {
  await ensureSchema(db);
  const row = await db
    .prepare('SELECT * FROM social_gifts WHERE linked_transaction_id = ? LIMIT 1')
    .bind(txId)
    .first<Record<string, unknown>>();
  return row ? mapGiftRow(row) : null;
}

export async function convertTransactionToSocialGift(
  db: D1Database,
  txId: number,
  input: {
    existing_gift_id?: number | null;
    contact_id?: number | null;
    new_contact_name?: string;
    new_contact_relation_group?: EventRelationGroup;
    new_contact_household_note?: string;
    event_id?: number | null;
    event_type?: SocialEventType;
    event_title?: string;
    invited_by?: string;
    reciprocity_type?: GiftReciprocityType;
    reply_to_gift_id?: number | null;
    gift_form?: GiftFormKind;
    asset_quantity?: number | null;
    asset_unit?: string | null;
    asset_quote_code?: string | null;
    asset_label?: string | null;
    in_kind_description?: string;
    sync_precious_holding?: boolean;
    attendance_mode?: GiftAttendanceMode;
    proxy_person?: string;
    note?: string;
    exclude_from_report?: boolean;
  },
): Promise<{ gift: SocialGiftRecord; transaction_excluded: boolean }> {
  await ensureSchema(db);
  const tx = await db
    .prepare('SELECT id, amount, transaction_type, transaction_date, bank_code, sender_name, description FROM transactions WHERE id = ?')
    .bind(txId)
    .first<{
      id: number;
      amount: number;
      transaction_type: string;
      transaction_date: string;
      bank_code: string;
      sender_name: string | null;
      description: string | null;
    }>();
  if (!tx) throw new Error('Không tìm thấy giao dịch');

  const existing = await getSocialGiftByTransactionId(db, txId);
  if (existing) {
    throw new Error(`Giao dịch #${txId} đã được liên kết với sổ Hiếu Hỉ (${existing.event_title})`);
  }

  let gift: SocialGiftRecord;
  if (input.existing_gift_id && Number(input.existing_gift_id) > 0) {
    const targetGiftId = Number(input.existing_gift_id);
    gift = await updateSocialGift(db, targetGiftId, {
      linked_transaction_id: tx.id,
    });
  } else {
    const direction: GiftDirection = tx.transaction_type === 'credit' ? 'received' : 'given';
    const defaultForm: GiftFormKind = String(tx.bank_code || '').toUpperCase() === 'CASH' ? 'cash' : 'transfer';
    const giftForm: GiftFormKind = input.gift_form ? normGiftForm(input.gift_form) : defaultForm;
    const giftDate = /^\d{4}-\d{2}-\d{2}/.test(String(tx.transaction_date || ''))
      ? String(tx.transaction_date).slice(0, 10)
      : getTodayVnIso();

    gift = await createSocialGift(db, {
      contact_id: input.contact_id,
      new_contact_name:
        input.new_contact_name || (!input.contact_id ? tx.sender_name || '' : ''),
      new_contact_relation_group: input.new_contact_relation_group,
      new_contact_household_note: input.new_contact_household_note,
      event_id: input.event_id,
      event_type: input.event_type || 'wedding',
      event_title: input.event_title,
      invited_by: input.invited_by,
      direction,
      reciprocity_type: input.reciprocity_type || 'initial',
      reply_to_gift_id: input.reply_to_gift_id,
      gift_form: giftForm,
      amount_vnd: Math.round(Number(tx.amount || 0)),
      asset_quantity: input.asset_quantity,
      asset_unit: input.asset_unit,
      asset_quote_code: input.asset_quote_code,
      asset_label: input.asset_label,
      in_kind_description: input.in_kind_description,
      sync_precious_holding: Boolean(input.sync_precious_holding),
      attendance_mode: input.attendance_mode || (giftForm === 'transfer' ? 'transfer' : 'attended'),
      proxy_person: input.proxy_person,
      gift_date: giftDate,
      note: input.note || (tx.description ? tx.description.slice(0, 200) : ''),
      create_transaction: false,
      linked_transaction_id: tx.id,
    });
  }

  let excluded = false;
  if (input.exclude_from_report) {
    await db.prepare('UPDATE transactions SET exclude_from_report = 1 WHERE id = ?').bind(tx.id).run();
    invalidateTransactionCaches(db);
    excluded = true;
  }
  return { gift, transaction_excluded: excluded };
}

function foldVietnameseSearchText(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function dateDiffDays(isoA: string, isoB: string): number | null {
  if (!parseIsoDate(isoA.slice(0, 10)) || !parseIsoDate(isoB.slice(0, 10))) return null;
  const a = Date.parse(`${isoA.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${isoB.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round(Math.abs(a - b) / 86400_000);
}

function scoreTxCandidate(
  tx: {
    id: number;
    tx_code: string | null;
    amount: number;
    transaction_type: 'credit' | 'debit';
    bank_code: string;
    bank_name: string;
    account_number: string | null;
    sender_name: string | null;
    description: string | null;
    transaction_date: string;
    source: string;
  },
  criteria: {
    direction?: GiftDirection;
    amountVnd?: number;
    giftDate?: string;
    contactName?: string;
    query?: string;
  },
): SocialGiftTxMatchCandidate {
  let score = 0;
  const reasons: string[] = [];
  const expectedTxType =
    criteria.direction === 'received' ? 'credit' : criteria.direction === 'given' ? 'debit' : null;
  if (expectedTxType && tx.transaction_type === expectedTxType) {
    score += 20;
  }
  if (criteria.amountVnd && criteria.amountVnd > 0) {
    const diff = Math.abs(Math.round(tx.amount) - Math.round(criteria.amountVnd));
    if (diff === 0) {
      score += 50;
      reasons.push('Khớp đúng số tiền');
    } else if (diff <= Math.max(50_000, criteria.amountVnd * 0.05)) {
      score += 20;
      reasons.push('Số tiền gần khớp');
    }
  }
  if (criteria.giftDate) {
    const days = dateDiffDays(tx.transaction_date, criteria.giftDate);
    if (days !== null) {
      if (days === 0) {
        score += 20;
        reasons.push('Cùng ngày');
      } else if (days <= 3) {
        score += 14;
        reasons.push(`Lệch ${days} ngày`);
      } else if (days <= 10) {
        score += 6;
      }
    }
  }
  const hay = foldVietnameseSearchText(`${tx.sender_name || ''} ${tx.description || ''} ${tx.bank_name || ''} ${tx.tx_code || ''}`);
  if (criteria.contactName) {
    const tokens = foldVietnameseSearchText(criteria.contactName)
      .split(' ')
      .filter((t) => t.length >= 2);
    if (tokens.length > 0) {
      const matchedTokens = tokens.filter((t) => hay.includes(t));
      if (matchedTokens.length === tokens.length) {
        score += 30;
        reasons.push('Khớp tên khách');
      } else if (matchedTokens.length >= Math.max(1, Math.ceil(tokens.length / 2))) {
        score += 18;
        reasons.push('Gần khớp tên');
      }
    }
  }
  if (criteria.query) {
    const qFold = foldVietnameseSearchText(criteria.query);
    if (qFold && (hay.includes(qFold) || String(tx.amount).includes(qFold.replace(/\s+/g, '')))) {
      score += 25;
    }
  }
  return { ...tx, score, reasons };
}

export async function suggestTransactionsForSocialGift(
  db: D1Database,
  opts: {
    direction?: GiftDirection;
    amountVnd?: number;
    giftDate?: string;
    contactName?: string;
    query?: string;
    excludeGiftId?: number | null;
    limit?: number;
    filterBank?: (bankCode: string, accountNumber: string | null) => boolean;
  },
): Promise<SocialGiftTxMatchCandidate[]> {
  await ensureSchema(db);
  const limit = Math.min(40, Math.max(5, Number(opts.limit || 20)));
  const whereClauses: string[] = [
    opts.excludeGiftId
      ? `id NOT IN (SELECT linked_transaction_id FROM social_gifts WHERE linked_transaction_id IS NOT NULL AND id != ${Math.trunc(opts.excludeGiftId)})`
      : 'id NOT IN (SELECT linked_transaction_id FROM social_gifts WHERE linked_transaction_id IS NOT NULL)',
  ];
  const binds: unknown[] = [];
  if (opts.direction === 'received') {
    whereClauses.push("transaction_type = 'credit'");
  } else if (opts.direction === 'given') {
    whereClauses.push("transaction_type = 'debit'");
  }
  if (opts.query && opts.query.trim()) {
    const rawQ = opts.query.trim();
    const digits = rawQ.replace(/[^\d]/g, '');
    if (digits.length >= 4 && digits === rawQ.replace(/[\s.,đ₫]/gi, '')) {
      whereClauses.push('amount = ?');
      binds.push(Number(digits));
    } else {
      const like = `%${rawQ}%`;
      whereClauses.push('(description LIKE ? OR sender_name LIKE ? OR tx_code LIKE ? OR bank_name LIKE ?)');
      binds.push(like, like, like, like);
    }
  }
  const { results } = await db
    .prepare(
      `SELECT id, tx_code, amount, transaction_type, bank_code, bank_name, account_number,
              sender_name, description, transaction_date, source
       FROM transactions
       WHERE ${whereClauses.join(' AND ')}
       ORDER BY transaction_date DESC, id DESC
       LIMIT 250`,
    )
    .bind(...binds)
    .all<Record<string, unknown>>();

  const candidates: SocialGiftTxMatchCandidate[] = [];
  for (const r of results || []) {
    const bankCode = String(r.bank_code || '');
    const accountNumber = r.account_number != null ? String(r.account_number) : null;
    if (opts.filterBank && !opts.filterBank(bankCode, accountNumber)) continue;
    candidates.push(
      scoreTxCandidate(
        {
          id: Number(r.id),
          tx_code: r.tx_code != null ? String(r.tx_code) : null,
          amount: Math.round(Number(r.amount || 0)),
          transaction_type: r.transaction_type === 'debit' ? 'debit' : 'credit',
          bank_code: bankCode,
          bank_name: String(r.bank_name || bankCode),
          account_number: accountNumber,
          sender_name: r.sender_name != null ? String(r.sender_name) : null,
          description: r.description != null ? String(r.description) : null,
          transaction_date: String(r.transaction_date || ''),
          source: String(r.source || 'manual'),
        },
        opts,
      ),
    );
  }

  candidates.sort((a, b) => b.score - a.score || b.transaction_date.localeCompare(a.transaction_date) || b.id - a.id);
  return candidates.slice(0, limit);
}

export async function suggestAutoMatchesForUnlinkedGifts(
  db: D1Database,
  env?: Env,
  filterBank?: (bankCode: string, accountNumber: string | null) => boolean,
): Promise<SocialGiftAutoMatchItem[]> {
  const overview = await getEventsOverview(db, env);
  const unlinkedGifts = overview.gifts.filter((g) => {
    if (g.linked_transaction_id) return false;
    const effectiveVnd = g.amount_vnd > 0 ? g.amount_vnd : g.current_estimated_vnd;
    if (effectiveVnd <= 0) return false;
    // Suggest for cash/transfer (both directions) and given precious/in_kind (bought with money)
    return g.gift_form === 'cash' || g.gift_form === 'transfer' || g.direction === 'given';
  });
  if (unlinkedGifts.length === 0) return [];

  const { results } = await db
    .prepare(
      `SELECT id, tx_code, amount, transaction_type, bank_code, bank_name, account_number,
              sender_name, description, transaction_date, source
       FROM transactions
       WHERE id NOT IN (SELECT linked_transaction_id FROM social_gifts WHERE linked_transaction_id IS NOT NULL)
       ORDER BY transaction_date DESC, id DESC
       LIMIT 500`,
    )
    .all<Record<string, unknown>>();

  const pool = (results || [])
    .map((r) => ({
      id: Number(r.id),
      tx_code: r.tx_code != null ? String(r.tx_code) : null,
      amount: Math.round(Number(r.amount || 0)),
      transaction_type: (r.transaction_type === 'debit' ? 'debit' : 'credit') as 'credit' | 'debit',
      bank_code: String(r.bank_code || ''),
      bank_name: String(r.bank_name || r.bank_code || ''),
      account_number: r.account_number != null ? String(r.account_number) : null,
      sender_name: r.sender_name != null ? String(r.sender_name) : null,
      description: r.description != null ? String(r.description) : null,
      transaction_date: String(r.transaction_date || ''),
      source: String(r.source || 'manual'),
    }))
    .filter((tx) => (!filterBank ? true : filterBank(tx.bank_code, tx.account_number)));

  const items: SocialGiftAutoMatchItem[] = [];
  for (const gift of unlinkedGifts) {
    const targetAmt = gift.amount_vnd > 0 ? gift.amount_vnd : gift.current_estimated_vnd;
    const expectedType = gift.direction === 'received' ? 'credit' : 'debit';
    const scored = pool
      .filter((tx) => tx.transaction_type === expectedType)
      .map((tx) =>
        scoreTxCandidate(tx, {
          direction: gift.direction,
          amountVnd: targetAmt,
          giftDate: gift.gift_date,
          contactName: gift.contact_name,
        }),
      )
      .filter((c) => c.score >= 70)
      .sort((a, b) => b.score - a.score || b.transaction_date.localeCompare(a.transaction_date));

    if (scored.length > 0) {
      items.push({
        gift,
        best_tx: scored[0],
        alternatives: scored.slice(1, 4),
      });
    }
  }
  return items.sort((a, b) => b.best_tx.score - a.best_tx.score);
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function exportSocialGiftsCsv(db: D1Database, env?: Env): Promise<string> {
  const overview = await getEventsOverview(db, env);
  const headers = [
    'ID',
    'Ngày dương',
    'Ngày âm',
    'Chiều',
    'Người / Hộ gia đình',
    'Nhóm quan hệ',
    'Ghi chú nhận diện',
    'Loại sự kiện',
    'Tên sự kiện',
    'Khách của',
    'Tính chất đối ứng',
    'Hình thức',
    'Số tiền gốc (VNĐ)',
    'Giá trị quy đổi hiện tại (VNĐ)',
    'Đáp lễ gốc (VNĐ)',
    'Đi thêm (VNĐ)',
    'Tài sản (SL)',
    'Đơn vị',
    'Mô tả quà',
    'Cách đi',
    'Người cầm hộ',
    'Ghi chú',
  ];
  const lines = [headers.map(csvCell).join(',')];
  for (const g of overview.gifts) {
    lines.push(
      [
        g.id,
        formatSolarVi(g.gift_date),
        g.lunar_date_label,
        GIFT_DIRECTION_LABELS[g.direction],
        g.contact_name,
        g.contact_relation_group ? RELATION_GROUP_LABELS[g.contact_relation_group] : '',
        g.contact_household_note,
        SOCIAL_EVENT_TYPE_LABELS[g.event_type],
        g.event_title,
        g.invited_by || '',
        GIFT_RECIPROCITY_LABELS[g.reciprocity_type],
        GIFT_FORM_LABELS[g.gift_form],
        g.amount_vnd,
        g.current_estimated_vnd,
        g.base_return_vnd ?? '',
        g.extra_topup_vnd ?? '',
        g.asset_quantity ?? '',
        g.asset_unit ?? '',
        g.in_kind_description,
        g.attendance_mode,
        g.proxy_person,
        g.note,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

// --- Cron & Telegram Reminders ---

export async function sendPersonalEventReminders(
  env: Env,
  now: Date = new Date(),
  preloadedSettings?: AppSettings,
): Promise<{ sent: boolean; count: number; reason?: string }> {
  const settings = preloadedSettings ?? (await getSettings(env.DB, env));
  if (settings.event_reminder_enabled === false) {
    return { sent: false, count: 0, reason: 'Đã tắt nhắc lịch sự kiện' };
  }
  if (!settings.telegram_enabled || !settings.telegram_bot_token?.trim()) {
    return { sent: false, count: 0, reason: 'Telegram chưa bật' };
  }
  if (!isWithinReminderWindow(now, settings.event_reminder_time || '07:30', 5)) {
    return { sent: false, count: 0, reason: 'Ngoài khung giờ nhắc lịch' };
  }
  const chatIds = parseTelegramChatIds(settings.telegram_chat_id || '');
  if (chatIds.length === 0) return { sent: false, count: 0, reason: 'Chưa cấu hình chat ID' };

  const overview = await getEventsOverview(env.DB, env, now);
  const due = selectDuePersonalEventReminders(overview.events);
  if (due.length === 0) return { sent: false, count: 0, reason: 'Không có sự kiện đến hạn nhắc' };

  const msg = formatPersonalEventReminderTelegramMessage(due, getTodayVnIso(now));
  const results = await Promise.all(
    chatIds.map((cid) => sendTelegramMessage(settings.telegram_bot_token, cid, msg)),
  );
  if (!results.some((r) => r.ok)) {
    return { sent: false, count: 0, reason: 'Gửi Telegram thất bại' };
  }

  await env.DB.batch(
    due.map(({ event, remindedKey }) =>
      env.DB
        .prepare('UPDATE personal_events SET last_reminded_key = ? WHERE id = ?')
        .bind(remindedKey, event.id),
    ),
  );
  return { sent: true, count: due.length };
}

export async function buildEventsTelegramDigestMessage(
  db: D1Database,
  env?: Env,
  now: Date = new Date(),
): Promise<string> {
  const todayIso = getTodayVnIso(now);
  const todayLunar = solarIsoToLunar(todayIso);
  const overview = await getEventsOverview(db, env, now);
  const upcoming = overview.events
    .filter((e) => !e.is_archived && e.days_until !== null && e.days_until >= 0 && e.days_until <= 60)
    .slice(0, 10);

  const lines: string[] = [
    `📅 <b>Lịch Âm Dương &amp; Sổ Hiếu Hỉ</b>`,
    `Hôm nay: <b>${formatSolarVi(todayIso)}</b> · <b>${todayLunar ? formatLunarShort(todayLunar, true) : ''}</b>`,
    '',
    `📊 <b>Tổng quan đối ứng:</b>`,
    `• Chờ mình đáp lễ: <b>${overview.stats.waiting_us_count}</b> hộ`,
    `• Mình đã đi trước: <b>${overview.stats.waiting_them_count}</b> hộ`,
    `• Đã đi lại: <b>${overview.stats.balanced_count}</b> hộ`,
    `• Tổng mình đi: <code>${overview.stats.total_given_estimated_vnd.toLocaleString('vi-VN')}đ</code>`,
    `• Tổng mình nhận: <code>${overview.stats.total_received_estimated_vnd.toLocaleString('vi-VN')}đ</code>`,
    '',
  ];

  if (upcoming.length === 0) {
    lines.push('🗓 <i>Không có sự kiện nào trong 60 ngày tới.</i>');
  } else {
    lines.push('🗓 <b>Sự kiện sắp tới (60 ngày):</b>');
    for (const ev of upcoming) {
      const cd =
        ev.days_until === 0 ? 'HÔM NAY' : ev.days_until === 1 ? 'Ngày mai' : `Còn ${ev.days_until} ngày`;
      lines.push(
        `• <b>${ev.title}</b> — ${cd} (${ev.next_solar_date ? formatSolarVi(ev.next_solar_date) : ''}${ev.next_lunar_label ? ` · ${ev.next_lunar_label}` : ''})`,
      );
    }
  }
  return lines.join('\n');
}

export async function sendTestEventReminderTelegram(
  db: D1Database,
  env: Env,
): Promise<{ sent: boolean; chats: number }> {
  const settings = await getSettings(db, env);
  if (!settings.telegram_bot_token?.trim()) {
    throw new Error('Chưa cấu hình Telegram Bot Token trong Cài đặt → Telegram');
  }
  const chatIds = parseTelegramChatIds(settings.telegram_chat_id || '');
  if (chatIds.length === 0) {
    throw new Error('Chưa cấu hình Telegram Chat ID trong Cài đặt → Telegram');
  }
  const msg = await buildEventsTelegramDigestMessage(db, env);
  const results = await Promise.all(
    chatIds.map((cid) => sendTelegramMessage(settings.telegram_bot_token, cid, msg)),
  );
  const okCount = results.filter((r) => r.ok).length;
  if (okCount === 0) throw new Error('Không gửi được tin nhắn thử qua Telegram');
  return { sent: true, chats: okCount };
}

export async function ensureEventsIcalToken(db: D1Database, env?: Env): Promise<string> {
  await ensureSchema(db);
  const settings = await getSettings(db, env ?? ({} as Env));
  if (settings.events_ical_token?.trim()) return settings.events_ical_token.trim();
  const token = generateRandomSecret('ical_', 24);
  await updateSettings(db, { events_ical_token: token }, env ?? ({} as Env));
  return token;
}

export async function rotateEventsIcalToken(db: D1Database, env?: Env): Promise<string> {
  await ensureSchema(db);
  const token = generateRandomSecret('ical_', 24);
  await updateSettings(db, { events_ical_token: token }, env ?? ({} as Env));
  return token;
}

export async function exportEventsIcs(
  db: D1Database,
  env?: Env,
  options?: number | { yearsAhead?: number; includeImported?: boolean },
): Promise<string> {
  await ensureSchema(db);
  const [eventsRes, settings] = await Promise.all([
    db.prepare('SELECT * FROM personal_events WHERE is_archived = 0 ORDER BY id ASC').all<Record<string, unknown>>(),
    getSettings(db, env ?? ({} as Env)),
  ]);
  const yearsAheadOverride = typeof options === 'number' ? options : options?.yearsAhead;
  const includeImported =
    (typeof options === 'object' && options !== null && options.includeImported !== undefined)
      ? options.includeImported
      : Boolean(settings.events_ical_include_imported);
  const allEvents = (eventsRes.results || []).map(mapEventRow);
  const events = includeImported ? allEvents : allEvents.filter((e) => !e.external_source);
  const calName =
    settings.events_ical_name?.trim() ||
    (settings.shop_name?.trim()
      ? `${settings.shop_name.trim()} · Giỗ Tết & Sự kiện`
      : 'Finmark · Giỗ Tết & Sự kiện');
  const timezone = settings.events_ical_timezone || 'Asia/Ho_Chi_Minh';
  const yearsAhead = yearsAheadOverride ?? settings.events_ical_years_ahead ?? 5;
  return buildEventsIcsCalendar(events, { calendarName: calName, timezone, yearsAhead });
}

export interface IcsImportSummary {
  total_parsed: number;
  created: number;
  updated: number;
  skipped_finmark: number;
  skipped_duplicate: number;
  skipped_past: number;
}

export async function importEventsFromIcs(
  db: D1Database,
  options: {
    icsText: string;
    source: 'ics_import' | 'google_ics_url';
    remindEnabled?: boolean;
    skipPastBeforeYear?: number;
  },
): Promise<IcsImportSummary> {
  await ensureSchema(db);
  const rawText = String(options.icsText || '');
  if (!rawText.includes('BEGIN:VCALENDAR') || !rawText.includes('BEGIN:VEVENT')) {
    throw new Error('Nội dung không phải file lịch .ics hợp lệ (thiếu BEGIN:VCALENDAR / VEVENT)');
  }
  const parsed = parseIcsCalendar(rawText);
  const existingRes = await db
    .prepare('SELECT id, title, solar_date, recurrence, event_type, location, note, external_uid FROM personal_events WHERE is_archived = 0')
    .all<Record<string, unknown>>();
  const existingRows = existingRes.results || [];
  const byUid = new Map<string, Record<string, unknown>>();
  const byTitleDate = new Set<string>();
  for (const row of existingRows) {
    const uid = String(row.external_uid || '').trim();
    if (uid) byUid.set(uid, row);
    const t = String(row.title || '').trim().toLowerCase();
    const d = String(row.solar_date || '').slice(0, 10);
    if (t && d) byTitleDate.add(`${t}::${d}`);
  }

  const nowIso = new Date().toISOString();
  const minYear = options.skipPastBeforeYear ?? Number(getTodayVnIso().slice(0, 4)) - 1;
  const remindFlag = options.remindEnabled === false ? 0 : 1;

  let created = 0;
  let updated = 0;
  let skippedFinmark = 0;
  let skippedDuplicate = 0;
  let skippedPast = 0;
  const stmts: D1PreparedStatement[] = [];

  for (const ev of parsed) {
    if (ev.isFinmarkExported) {
      skippedFinmark += 1;
      continue;
    }
    const evYear = Number(ev.solarDate.slice(0, 4));
    if (ev.recurrence === 'none' && evYear < minYear) {
      skippedPast += 1;
      continue;
    }

    const matchByUid = ev.uid ? byUid.get(ev.uid) : undefined;
    if (matchByUid) {
      const changed =
        String(matchByUid.title || '') !== ev.title ||
        String(matchByUid.solar_date || '') !== ev.solarDate ||
        String(matchByUid.recurrence || '') !== ev.recurrence ||
        String(matchByUid.location || '') !== ev.location ||
        String(matchByUid.note || '') !== ev.note;
      if (changed) {
        stmts.push(
          db
            .prepare(
              `UPDATE personal_events
               SET title = ?, solar_date = ?, recurrence = ?, location = ?, note = ?, external_source = ?, updated_at = ?
               WHERE id = ?`,
            )
            .bind(ev.title, ev.solarDate, ev.recurrence, ev.location, ev.note, options.source, nowIso, Number(matchByUid.id)),
        );
        updated += 1;
      } else {
        skippedDuplicate += 1;
      }
      continue;
    }

    const key = `${ev.title.trim().toLowerCase()}::${ev.solarDate}`;
    if (byTitleDate.has(key)) {
      skippedDuplicate += 1;
      continue;
    }
    byTitleDate.add(key);
    if (ev.uid) byUid.set(ev.uid, { id: -1, title: ev.title, solar_date: ev.solarDate });

    stmts.push(
      db
        .prepare(
          `INSERT INTO personal_events (
             title, event_type, calendar_type, solar_date, lunar_day, lunar_month, lunar_year, lunar_is_leap,
             recurrence, remind_enabled, remind_days_before_json, is_host_event, event_cost_vnd,
             default_exclude_report, location, note, external_uid, external_source, is_archived, created_at, updated_at
           ) VALUES (?, ?, 'solar', ?, NULL, NULL, NULL, 0, ?, ?, '[3,1,0]', 0, 0, 0, ?, ?, ?, ?, 0, ?, ?)`,
        )
        .bind(
          ev.title,
          ev.eventType,
          ev.solarDate,
          ev.recurrence,
          remindFlag,
          ev.location,
          ev.note,
          ev.uid || null,
          options.source,
          nowIso,
          nowIso,
        ),
    );
    created += 1;
  }

  // Execute in chunks of 40 to respect D1 batch limits
  for (let i = 0; i < stmts.length; i += 40) {
    await db.batch(stmts.slice(i, i + 40));
  }

  return {
    total_parsed: parsed.length,
    created,
    updated,
    skipped_finmark: skippedFinmark,
    skipped_duplicate: skippedDuplicate,
    skipped_past: skippedPast,
  };
}

export async function syncExternalIcsUrl(
  db: D1Database,
  env?: Env,
  overrideUrl?: string,
): Promise<IcsImportSummary & { synced_at: string; status_text: string; masked_url: string }> {
  await ensureSchema(db);
  const settings = await getSettings(db, env ?? ({} as Env));
  const rawUrl = overrideUrl?.trim() ? overrideUrl.trim() : (settings.events_external_ical_url || '').trim();
  const validUrl = validateExternalIcalUrl(rawUrl);

  if (overrideUrl?.trim()) {
    await updateSettings(db, { events_external_ical_url: validUrl }, env ?? ({} as Env));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  let icsText = '';
  try {
    const res = await fetch(validUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5' },
    });
    if (!res.ok) {
      throw new Error(`Không tải được lịch (HTTP ${res.status}). Hãy kiểm tra lại URL bí mật iCal.`);
    }
    const MAX_ICS_BYTES = 2 * 1024 * 1024;
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_ICS_BYTES) {
      void res.body?.cancel().catch(() => {});
      throw new Error('File lịch .ics quá lớn (vượt quá 2 MB)');
    }
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let totalBytes = 0;
      const chunks: string[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_ICS_BYTES) {
            void reader.cancel().catch(() => {});
            throw new Error('File lịch .ics quá lớn (vượt quá 2 MB)');
          }
          chunks.push(decoder.decode(value, { stream: true }));
        }
      }
      chunks.push(decoder.decode());
      icsText = chunks.join('');
    } else {
      icsText = await res.text();
      if (icsText.length > MAX_ICS_BYTES) {
        throw new Error('File lịch .ics quá lớn (vượt quá 2 MB)');
      }
    }
  } finally {
    clearTimeout(timer);
  }

  const summary = await importEventsFromIcs(db, {
    icsText,
    source: 'google_ics_url',
    remindEnabled: true,
  });
  const syncedAt = new Date().toISOString();
  const statusText = `Thêm ${summary.created}, cập nhật ${summary.updated}, bỏ qua ${summary.skipped_duplicate + summary.skipped_finmark + summary.skipped_past}`;
  await updateSettings(
    db,
    {
      events_external_ical_last_sync_at: syncedAt,
      events_external_ical_last_sync_status: statusText,
    },
    env ?? ({} as Env),
  );
  return {
    ...summary,
    synced_at: syncedAt,
    status_text: statusText,
    masked_url: maskExternalIcalUrl(validUrl),
  };
}

export async function clearExternalIcsUrl(db: D1Database, env?: Env): Promise<void> {
  await ensureSchema(db);
  await updateSettings(
    db,
    {
      events_external_ical_url: '',
      events_external_ical_last_sync_at: '',
      events_external_ical_last_sync_status: '',
    },
    env ?? ({} as Env),
  );
}

export async function syncExternalIcsUrlIfDue(
  db: D1Database,
  env: Env,
  nowMs: number = Date.now(),
  preloadedSettings?: AppSettings,
): Promise<boolean> {
  const settings = preloadedSettings ?? (await getSettings(db, env));
  const rawUrl = (settings.events_external_ical_url || '').trim();
  if (!rawUrl) return false;
  const lastRaw = (settings.events_external_ical_last_sync_at || '').trim();
  if (lastRaw) {
    const lastMs = Date.parse(lastRaw);
    // Auto-sync at most once every 60 minutes in cron
    if (Number.isFinite(lastMs) && nowMs - lastMs < 60 * 60 * 1000) {
      return false;
    }
  }
  try {
    await syncExternalIcsUrl(db, env);
    return true;
  } catch (err) {
    console.warn('[finmark] Background external iCal sync failed:', err instanceof Error ? err.message : err);
    return false;
  }
}

export interface ExportedEventContactItem {
  key: string;
  name: string;
  relation_group: EventRelationGroup;
  household_note: string;
  phone: string;
  address: string;
  note: string;
  is_archived: boolean;
}

export interface ExportedPersonalEventItem {
  key: string;
  title: string;
  event_type: SocialEventType;
  calendar_type: CalendarKind;
  solar_date: string | null;
  lunar_day: number | null;
  lunar_month: number | null;
  lunar_year: number | null;
  lunar_is_leap: boolean;
  recurrence: EventRecurrenceKind;
  remind_enabled: boolean;
  remind_days_before: number[];
  is_host_event: boolean;
  event_cost_vnd: number;
  default_exclude_report: boolean;
  location: string;
  note: string;
  external_uid: string | null;
  external_source: string | null;
  is_archived: boolean;
}

export interface ExportedSocialGiftItem {
  key: string;
  contact_key: string | null;
  contact_name: string | null;
  contact_relation_group: EventRelationGroup | null;
  contact_household_note: string;
  event_key: string | null;
  event_type: SocialEventType;
  event_title: string;
  invited_by?: string;
  direction: GiftDirection;
  reciprocity_type: GiftReciprocityType;
  reply_to_key: string | null;
  gift_form: GiftFormKind;
  amount_vnd: number;
  asset_quantity: number | null;
  asset_unit: string | null;
  asset_quote_code: string | null;
  asset_label: string | null;
  in_kind_description: string;
  attendance_mode: GiftAttendanceMode;
  proxy_person: string;
  gift_date: string;
  lunar_date_label: string;
  note: string;
}

export interface EventsExportBundle {
  schema: 'finmark-events-v1';
  exported_at: string;
  contacts: ExportedEventContactItem[];
  events: ExportedPersonalEventItem[];
  gifts: ExportedSocialGiftItem[];
}

export interface EventsImportResult {
  contacts_created: number;
  contacts_updated: number;
  events_created: number;
  events_updated: number;
  gifts_created: number;
  gifts_skipped: number;
}

export async function exportEventContactsCsv(db: D1Database, env?: Env): Promise<string> {
  const overview = await getEventsOverview(db, env);
  const headers = [
    'name',
    'relation_group',
    'relation_label',
    'household_note',
    'phone',
    'address',
    'note',
    'status',
    'given_estimated_vnd',
    'received_estimated_vnd',
    'given_count',
    'received_count',
  ];
  const lines = [headers.map(csvCell).join(',')];
  for (const cs of overview.contacts) {
    const c = cs.contact;
    lines.push(
      [
        c.name,
        c.relation_group,
        RELATION_GROUP_LABELS[c.relation_group] || '',
        c.household_note,
        c.phone,
        c.address,
        c.note,
        cs.status,
        cs.given_estimated_vnd,
        cs.received_estimated_vnd,
        cs.given_count,
        cs.received_count,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export async function exportEventsBundle(db: D1Database): Promise<EventsExportBundle> {
  await ensureSchema(db);
  const [contactsRes, eventsRes, giftsRes] = await Promise.all([
    db.prepare('SELECT * FROM event_contacts ORDER BY id ASC').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM personal_events ORDER BY id ASC').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM social_gifts ORDER BY id ASC').all<Record<string, unknown>>(),
  ]);

  const contacts = (contactsRes.results || []).map(mapContactRow);
  const events = (eventsRes.results || []).map(mapEventRow);
  const gifts = (giftsRes.results || []).map(mapGiftRow);

  const contactById = new Map(contacts.map((c) => [c.id, c]));

  return {
    schema: 'finmark-events-v1',
    exported_at: new Date().toISOString(),
    contacts: contacts.map((c) => ({
      key: `c:${c.id}`,
      name: c.name,
      relation_group: c.relation_group,
      household_note: c.household_note,
      phone: c.phone,
      address: c.address,
      note: c.note,
      is_archived: c.is_archived,
    })),
    events: events.map((e) => ({
      key: `e:${e.id}`,
      title: e.title,
      event_type: e.event_type,
      calendar_type: e.calendar_type,
      solar_date: e.solar_date,
      lunar_day: e.lunar_day,
      lunar_month: e.lunar_month,
      lunar_year: e.lunar_year,
      lunar_is_leap: e.lunar_is_leap,
      recurrence: e.recurrence,
      remind_enabled: e.remind_enabled,
      remind_days_before: e.remind_days_before,
      is_host_event: e.is_host_event,
      event_cost_vnd: e.event_cost_vnd,
      default_exclude_report: e.default_exclude_report,
      location: e.location,
      note: e.note,
      external_uid: e.external_uid ?? null,
      external_source: e.external_source ?? null,
      is_archived: e.is_archived,
    })),
    gifts: gifts.map((g) => {
      const c = g.contact_id != null ? contactById.get(g.contact_id) : undefined;
      return {
        key: `g:${g.id}`,
        contact_key: g.contact_id != null ? `c:${g.contact_id}` : null,
        contact_name: c?.name ?? null,
        contact_relation_group: c?.relation_group ?? null,
        contact_household_note: c?.household_note ?? '',
        event_key: g.event_id != null ? `e:${g.event_id}` : null,
        event_type: g.event_type,
        event_title: g.event_title,
        invited_by: g.invited_by || '',
        direction: g.direction,
        reciprocity_type: g.reciprocity_type,
        reply_to_key: g.reply_to_gift_id != null ? `g:${g.reply_to_gift_id}` : null,
        gift_form: g.gift_form,
        amount_vnd: g.amount_vnd,
        asset_quantity: g.asset_quantity,
        asset_unit: g.asset_unit,
        asset_quote_code: g.asset_quote_code,
        asset_label: g.asset_label,
        in_kind_description: g.in_kind_description,
        attendance_mode: g.attendance_mode,
        proxy_person: g.proxy_person,
        gift_date: g.gift_date,
        lunar_date_label: g.lunar_date_label,
        note: g.note,
      };
    }),
  };
}

export async function importEventsBundle(
  db: D1Database,
  options: {
    format?: 'json' | 'contacts_csv' | 'gifts_csv';
    content?: string;
    payload?: Partial<EventsExportBundle>;
    mode?: 'merge' | 'replace';
    include_contacts?: boolean;
    include_events?: boolean;
    include_gifts?: boolean;
    default_event_title?: string;
    default_event_date?: string;
    default_event_type?: SocialEventType;
    default_direction?: GiftDirection;
  },
): Promise<EventsImportResult> {
  await ensureSchema(db);
  const mode = options.mode === 'replace' ? 'replace' : 'merge';
  const format =
    options.format === 'contacts_csv'
      ? 'contacts_csv'
      : options.format === 'gifts_csv'
        ? 'gifts_csv'
        : 'json';
  const includeContacts = options.include_contacts !== false;
  const includeEvents = options.include_events !== false;
  const includeGifts = (format === 'json' || format === 'gifts_csv') && options.include_gifts !== false;

  let rawContacts: Partial<ExportedEventContactItem>[] = [];
  let rawEvents: Partial<ExportedPersonalEventItem>[] = [];
  let rawGifts: Partial<ExportedSocialGiftItem>[] = [];

  if (format === 'gifts_csv') {
    const rawCsv = String(options.content || '');
    const allLines = rawCsv.replace(/^\uFEFF/, '').split(/\r?\n/);
    // Auto-skip title/banner lines before the actual header row
    let headerIdx = 0;
    const headerHints = ['họ và tên', 'họ tên', 'tên', 'name', 'số tiền', 'so tien', 'amount', 'khách của', 'khach cua', 'hình thức'];
    for (let i = 0; i < Math.min(allLines.length, 15); i += 1) {
      const low = allLines[i].toLowerCase();
      const hits = headerHints.filter((h) => low.includes(h)).length;
      if (hits >= 2) {
        headerIdx = i;
        break;
      }
    }
    const parsed = parseCsvTable(allLines.slice(headerIdx).join('\n'));
    if (parsed.rows.length === 0) {
      throw new Error('File CSV Sổ Hiếu Hỉ không có dữ liệu');
    }
    const headers = parsed.headers.map((h) => h.trim().toLowerCase());
    const usedCols = new Set<number>();
    const idxAny = (names: string[]) => {
      for (const n of names) {
        const exact = headers.findIndex((h, idx) => !usedCols.has(idx) && h === n);
        if (exact >= 0) {
          usedCols.add(exact);
          return exact;
        }
      }
      for (const n of names) {
        const sub = headers.findIndex((h, idx) => !usedCols.has(idx) && h.includes(n));
        if (sub >= 0) {
          usedCols.add(sub);
          return sub;
        }
      }
      return -1;
    };
    const iInvitedBy = idxAny(['khách của', 'khach cua', 'invited_by', 'người mời', 'chủ tiệc']);
    const iEventTitle = idxAny(['tên sự kiện', 'event_title', 'sự kiện', 'event']);
    const iName = idxAny(['họ và tên / đơn vị', 'họ và tên', 'họ tên', 'người / hộ gia đình', 'contact_name', 'name', 'tên', 'ten', 'khách']);
    const iAmount = idxAny(['số tiền gốc', 'số tiền', 'so tien', 'amount_vnd', 'amount', 'tiền']);
    const iAssetQty = idxAny(['tài sản (sl)', 'asset_quantity', 'số lượng', 'so luong']);
    const iAssetUnit = idxAny(['đơn vị tài sản', 'asset_unit', 'đơn vị']);
    const iDirection = idxAny(['chiều', 'direction']);
    const iForm = idxAny(['hình thức', 'hinh thuc', 'gift_form', 'form']);
    const iDate = idxAny(['ngày dương', 'gift_date', 'ngày', 'date']);
    const iGroup = idxAny(['nhóm quan hệ', 'relation_group', 'group', 'nhóm']);
    const iNote = idxAny(['ghi chú', 'ghi chu', 'note']);
    if (iName < 0) {
      throw new Error('File CSV Sổ Hiếu Hỉ thiếu cột tên khách (Họ và Tên / Name)');
    }
    const parseCsvVndAmount = (raw: string): number => {
      const cleaned = raw.trim().replace(/[^\d.,-]/g, '');
      if (!cleaned) return 0;
      // Handle trailing decimal fraction like 500000.00 or 500,000.00 or 500.000,00
      const decimalTrimmed = cleaned.replace(/[.,]\d{1,2}$/, (m) => {
        const prefix = cleaned.slice(0, cleaned.length - m.length);
        // Only strip as decimal if prefix is plain digits or uses the opposite thousands separator
        if (/^-?\d+$/.test(prefix) || (m[0] === '.' && prefix.includes(',')) || (m[0] === ',' && prefix.includes('.'))) {
          return '';
        }
        return m;
      });
      const digitsOnly = decimalTrimmed.replace(/[^\d]/g, '');
      const n = Number(digitsOnly || '0');
      return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
    };
    const parseCsvAssetQty = (raw: string): number => {
      const cleaned = raw.trim().replace(/[^\d.,]/g, '');
      if (!cleaned) return 1;
      // Vietnamese comma decimal like "0,5" or "1,5" -> "0.5"
      const normalized = cleaned.includes(',') && !cleaned.includes('.')
        ? cleaned.replace(',', '.')
        : cleaned.replace(/,/g, '');
      const q = Number(normalized);
      return Number.isFinite(q) && q > 0 ? q : 1;
    };
    const defTitle = String(options.default_event_title || 'Đám cưới').trim().slice(0, 120) || 'Đám cưới';
    const defDateRaw = String(options.default_event_date || '').trim().slice(0, 10);
    const defDate = parseIsoDate(defDateRaw) ? defDateRaw : getTodayVnIso();
    const defType = normEventType(options.default_event_type || 'wedding', 'wedding');
    const defDir = options.default_direction === 'given' ? 'given' : 'received';

    const eventKeyByKey = new Map<string, string>();
    const contactKeyByNatural = new Map<string, string>();
    let seq = 0;

    const getRelFromInvitedBy = (invitedBy: string, explicitRel: string): EventRelationGroup => {
      if (explicitRel && VALID_RELATION_GROUPS.has(explicitRel)) return explicitRel as EventRelationGroup;
      const low = invitedBy.toLowerCase();
      if (low.includes('bố') || low.includes('ba ') || low.includes('nội')) return 'family_paternal';
      if (low.includes('mẹ') || low.includes('me ') || low.includes('ngoại')) return 'family_maternal';
      if (low.includes('đồng nghiệp') || low.includes('công ty')) return 'colleague';
      return 'friend';
    };

    for (const row of parsed.rows) {
      const name = String(row[iName] || '').trim();
      if (!name) continue;
      seq += 1;
      const invitedBy = iInvitedBy >= 0 ? String(row[iInvitedBy] || '').trim().slice(0, 80) : '';
      const rawRel = iGroup >= 0 ? String(row[iGroup] || '').trim() : '';
      const rel = getRelFromInvitedBy(invitedBy, rawRel);
      const rawDate = iDate >= 0 ? String(row[iDate] || '').trim() : '';
      const dMatch = rawDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
      const candidateDmy = dMatch
        ? `${dMatch[3]}-${dMatch[2].padStart(2, '0')}-${dMatch[1].padStart(2, '0')}`
        : '';
      const giftDate = parseIsoDate(rawDate.slice(0, 10))
        ? rawDate.slice(0, 10)
        : candidateDmy && parseIsoDate(candidateDmy)
          ? candidateDmy
          : defDate;
      const rowDirRaw = iDirection >= 0 ? String(row[iDirection] || '').trim().toLowerCase() : '';
      const rowDir: 'given' | 'received' =
        rowDirRaw === 'given' || rowDirRaw.includes('đi mừng') || rowDirRaw.includes('phúng') || rowDirRaw.includes('chi')
          ? 'given'
          : rowDirRaw === 'received' || rowDirRaw.includes('nhận') || rowDirRaw.includes('thu')
            ? 'received'
            : defDir;
      const evTitle = (iEventTitle >= 0 ? String(row[iEventTitle] || '').trim() : '') || defTitle;
      const evNat = `${evTitle.toLowerCase()}::${giftDate}`;
      let evKey = eventKeyByKey.get(evNat);
      if (!evKey) {
        evKey = `csv_ev_${eventKeyByKey.size + 1}`;
        eventKeyByKey.set(evNat, evKey);
        rawEvents.push({
          key: evKey,
          title: evTitle,
          event_type: defType,
          calendar_type: 'solar',
          solar_date: giftDate,
          recurrence: 'none',
          remind_enabled: false,
          remind_days_before: [],
          is_host_event: rowDir === 'received',
          event_cost_vnd: 0,
          default_exclude_report: false,
          location: '',
          note: 'Nhập từ CSV Sổ Hiếu Hỉ',
          is_archived: false,
        });
      }

      const cNat = `${normalizeContactKey(name)}::${rel}::${normalizeContactKey(invitedBy)}`;
      let cKey = contactKeyByNatural.get(cNat);
      if (!cKey) {
        cKey = `csv_c_${contactKeyByNatural.size + 1}`;
        contactKeyByNatural.set(cNat, cKey);
        rawContacts.push({
          key: cKey,
          name,
          relation_group: rel,
          household_note: invitedBy,
          phone: '',
          address: '',
          note: '',
          is_archived: false,
        });
      }

      const formRaw = iForm >= 0 ? String(row[iForm] || '').trim() : '';
      const formLow = formRaw.toLowerCase();
      const amtRaw = iAmount >= 0 ? String(row[iAmount] || '').trim() : '';
      const qtyRaw = iAssetQty >= 0 ? String(row[iAssetQty] || '').trim() : '';
      const unitRaw = iAssetUnit >= 0 ? String(row[iAssetUnit] || '').trim() : '';
      const noteRaw = iNote >= 0 ? String(row[iNote] || '').trim() : '';
      let giftForm: GiftFormKind = 'cash';
      let amountVnd = 0;
      let assetQty: number | null = null;
      let assetUnit: string | null = null;
      let assetLabel: string | null = null;
      let attendance: GiftAttendanceMode = 'attended';

      if (formLow.includes('doji') || formLow.includes('vàng') || formLow === 'gold' || formLow.includes('sjc') || formLow.includes('pnj')) {
        giftForm = 'gold';
        assetQty = parseCsvAssetQty(qtyRaw || amtRaw);
        assetUnit = unitRaw || 'chỉ';
        assetLabel = formRaw.toLowerCase() === 'doji' ? 'Vàng DOJI' : formRaw || 'Vàng';
      } else if (formLow.includes('bạc') || formLow === 'silver') {
        giftForm = 'silver';
        assetQty = parseCsvAssetQty(qtyRaw || amtRaw);
        assetUnit = unitRaw || 'lượng';
        assetLabel = formRaw || 'Bạc';
      } else if (formLow.includes('chuyển khoản') || formLow.includes('chuyen khoan') || formLow === 'transfer' || formLow === 'ck') {
        giftForm = 'transfer';
        attendance = 'transfer';
        amountVnd = parseCsvVndAmount(amtRaw);
      } else {
        giftForm = 'cash';
        attendance = 'attended';
        amountVnd = parseCsvVndAmount(amtRaw);
      }

      rawGifts.push({
        key: `csv_g_${seq}`,
        contact_key: cKey,
        contact_name: name,
        contact_relation_group: rel,
        contact_household_note: invitedBy,
        event_key: evKey,
        event_type: defType,
        event_title: evTitle,
        invited_by: invitedBy,
        direction: rowDir,
        reciprocity_type: 'initial',
        reply_to_key: null,
        gift_form: giftForm,
        amount_vnd: amountVnd,
        asset_quantity: assetQty,
        asset_unit: assetUnit,
        asset_quote_code: null,
        asset_label: assetLabel,
        in_kind_description: '',
        attendance_mode: attendance,
        proxy_person: '',
        gift_date: giftDate,
        note: noteRaw || (formRaw ? `Hình thức gốc: ${formRaw}` : ''),
      });
    }
  } else if (format === 'contacts_csv') {
    const parsed = parseCsvTable(String(options.content || ''));
    if (parsed.rows.length === 0) {
      throw new Error('File CSV danh bạ không có dữ liệu');
    }
    const headers = parsed.headers.map((h) => h.trim().toLowerCase());
    const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));
    const iName = idx(['name', 'ten', 'tên', 'nguoi', 'người']);
    const iGroup = idx(['relation_group', 'group', 'nhom', 'nhóm']);
    const iHouse = idx(['household_note', 'household', 'ghi chu nhan dien']);
    const iPhone = idx(['phone', 'sdt', 'sđt', 'so dien thoai']);
    const iAddr = idx(['address', 'dia chi', 'địa chỉ']);
    const iNote = idx(['note', 'ghi chu', 'ghi chú']);
    if (iName < 0) {
      throw new Error('File CSV danh bạ thiếu cột "name" (tên người / hộ gia đình)');
    }
    for (const row of parsed.rows) {
      const name = String(row[iName] || '').trim();
      if (!name) continue;
      rawContacts.push({
        name,
        relation_group: normRelationGroup(iGroup >= 0 ? row[iGroup] : 'friend'),
        household_note: iHouse >= 0 ? String(row[iHouse] || '').trim() : '',
        phone: iPhone >= 0 ? String(row[iPhone] || '').trim() : '',
        address: iAddr >= 0 ? String(row[iAddr] || '').trim() : '',
        note: iNote >= 0 ? String(row[iNote] || '').trim() : '',
        is_archived: false,
      });
    }
  } else {
    let data: Partial<EventsExportBundle>;
    if (options.payload && typeof options.payload === 'object') {
      data = options.payload;
    } else {
      try {
        data = JSON.parse(String(options.content || '{}')) as Partial<EventsExportBundle>;
      } catch {
        throw new Error('Nội dung JSON không hợp lệ');
      }
    }
    if (!Array.isArray(data.contacts) && !Array.isArray(data.events) && !Array.isArray(data.gifts)) {
      throw new Error('File JSON không đúng định dạng Hiếu Hỉ (thiếu contacts / events / gifts)');
    }
    rawContacts = includeContacts && Array.isArray(data.contacts) ? data.contacts : [];
    rawEvents = includeEvents && Array.isArray(data.events) ? data.events : [];
    rawGifts = includeGifts && Array.isArray(data.gifts) ? data.gifts : [];
  }

  if (mode === 'replace' && format === 'json') {
    await db.batch([
      db.prepare('DELETE FROM social_gifts'),
      db.prepare('DELETE FROM personal_events'),
      db.prepare('DELETE FROM event_contacts'),
    ]);
  }

  const nowIso = new Date().toISOString();
  let contactsCreated = 0;
  let contactsUpdated = 0;
  let eventsCreated = 0;
  let eventsUpdated = 0;
  let giftsCreated = 0;
  let giftsSkipped = 0;

  // 1. Contacts
  const existingContactsRes = await db.prepare('SELECT * FROM event_contacts').all<Record<string, unknown>>();
  const existingContacts = (existingContactsRes.results || []).map(mapContactRow);
  const contactByNaturalKey = new Map<string, EventContactRecord>();
  for (const c of existingContacts) {
    contactByNaturalKey.set(
      `${normalizeContactKey(c.name)}::${c.relation_group}::${normalizeContactKey(c.household_note)}`,
      c,
    );
  }
  const contactKeyToId = new Map<string, number>();

  const contactUpdateStmts: D1PreparedStatement[] = [];
  const pendingContactInserts: Array<{
    itemKey: string | null;
    nKey: string;
    name: string;
    rel: EventRelationGroup;
    house: string;
    phone: string;
    address: string;
    note: string;
    archived: number;
    stmt: D1PreparedStatement;
  }> = [];
  const pendingContactByNatural = new Map<string, string[]>();

  for (const item of rawContacts) {
    const name = String(item.name || '').trim().slice(0, 120);
    if (!name) continue;
    const rel = normRelationGroup(item.relation_group);
    const house = String(item.household_note || '').trim().slice(0, 120);
    const phone = String(item.phone || '').trim().slice(0, 40);
    const address = String(item.address || '').trim().slice(0, 200);
    const note = String(item.note || '').trim().slice(0, 500);
    const archived = item.is_archived ? 1 : 0;
    const nKey = `${normalizeContactKey(name)}::${rel}::${normalizeContactKey(house)}`;
    const existing = contactByNaturalKey.get(nKey);
    if (existing) {
      contactUpdateStmts.push(
        db
          .prepare(
            `UPDATE event_contacts SET phone = ?, address = ?, note = ?, is_archived = ?, updated_at = ? WHERE id = ?`,
          )
          .bind(phone || existing.phone, address || existing.address, note || existing.note, archived, nowIso, existing.id),
      );
      if (item.key) contactKeyToId.set(String(item.key), existing.id);
      contactsUpdated += 1;
    } else if (pendingContactByNatural.has(nKey)) {
      if (item.key) pendingContactByNatural.get(nKey)!.push(String(item.key));
    } else {
      pendingContactByNatural.set(nKey, item.key ? [String(item.key)] : []);
      pendingContactInserts.push({
        itemKey: item.key ? String(item.key) : null,
        nKey,
        name,
        rel,
        house,
        phone,
        address,
        note,
        archived,
        stmt: db
          .prepare(
            `INSERT INTO event_contacts (name, relation_group, household_note, phone, address, note, is_archived, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(name, rel, house, phone, address, note, archived, nowIso, nowIso),
      });
    }
  }

  for (let i = 0; i < contactUpdateStmts.length; i += 40) {
    await db.batch(contactUpdateStmts.slice(i, i + 40));
  }
  for (let i = 0; i < pendingContactInserts.length; i += 40) {
    const chunk = pendingContactInserts.slice(i, i + 40);
    const results = await db.batch(chunk.map((c) => c.stmt));
    for (let j = 0; j < chunk.length; j += 1) {
      const c = chunk[j];
      const newId = Number(results[j]?.meta?.last_row_id || 0);
      const rec: EventContactRecord = {
        id: newId,
        name: c.name,
        relation_group: c.rel,
        household_note: c.house,
        phone: c.phone,
        address: c.address,
        note: c.note,
        is_archived: Boolean(c.archived),
        created_at: nowIso,
        updated_at: nowIso,
      };
      contactByNaturalKey.set(c.nKey, rec);
      for (const aliasKey of pendingContactByNatural.get(c.nKey) || []) {
        contactKeyToId.set(aliasKey, newId);
      }
      contactsCreated += 1;
    }
  }

  // 2. Personal Events
  const existingEventsRes = await db.prepare('SELECT * FROM personal_events').all<Record<string, unknown>>();
  const existingEvents = (existingEventsRes.results || []).map(mapEventRow);
  const eventByUid = new Map<string, PersonalEventRecord>();
  const eventByNaturalKey = new Map<string, PersonalEventRecord>();
  for (const e of existingEvents) {
    if (e.external_uid) eventByUid.set(e.external_uid, e);
    const dk =
      e.calendar_type === 'lunar'
        ? `L:${e.lunar_month || 0}-${e.lunar_day || 0}-${e.lunar_is_leap ? 1 : 0}`
        : `S:${(e.solar_date || '').slice(0, 10)}`;
    eventByNaturalKey.set(`${e.title.trim().toLowerCase()}::${dk}`, e);
  }
  const eventKeyToId = new Map<string, number>();

  for (const item of rawEvents) {
    const title = String(item.title || '').trim().slice(0, 160);
    if (!title) continue;
    const calType: CalendarKind = item.calendar_type === 'lunar' ? 'lunar' : 'solar';
    const eventType = normEventType(item.event_type, 'personal');
    const solarDate = item.solar_date ? String(item.solar_date).slice(0, 10) : null;
    const lunarDay = item.lunar_day != null ? Number(item.lunar_day) : null;
    const lunarMonth = item.lunar_month != null ? Number(item.lunar_month) : null;
    const lunarYear = item.lunar_year != null ? Number(item.lunar_year) : null;
    const lunarLeap = item.lunar_is_leap ? 1 : 0;
    const recurrence = normRecurrence(item.recurrence);
    const remindEnabled = item.remind_enabled === false ? 0 : 1;
    const remindDaysJson = JSON.stringify(parseReminderDaysBefore(item.remind_days_before));
    const isHost = item.is_host_event ? 1 : 0;
    const cost = Math.max(0, Math.round(Number(item.event_cost_vnd || 0)));
    const excludeRep = item.default_exclude_report ? 1 : 0;
    const location = String(item.location || '').trim().slice(0, 200);
    const note = String(item.note || '').trim().slice(0, 1200);
    const extUid = item.external_uid ? String(item.external_uid).trim() : null;
    const extSource = item.external_source ? String(item.external_source).trim() : null;
    const archived = item.is_archived ? 1 : 0;
    const dk =
      calType === 'lunar' ? `L:${lunarMonth || 0}-${lunarDay || 0}-${lunarLeap}` : `S:${solarDate || ''}`;
    const nKey = `${title.toLowerCase()}::${dk}`;
    const existing = (extUid ? eventByUid.get(extUid) : undefined) || eventByNaturalKey.get(nKey);
    if (existing) {
      await db
        .prepare(
          `UPDATE personal_events
           SET event_type = ?, recurrence = ?, remind_enabled = ?, remind_days_before_json = ?,
               is_host_event = ?, event_cost_vnd = ?, default_exclude_report = ?, location = ?, note = ?,
               is_archived = ?, updated_at = ?
           WHERE id = ?`,
        )
        .bind(eventType, recurrence, remindEnabled, remindDaysJson, isHost, cost, excludeRep, location, note, archived, nowIso, existing.id)
        .run();
      if (item.key) eventKeyToId.set(String(item.key), existing.id);
      eventsUpdated += 1;
    } else {
      const ins = await db
        .prepare(
          `INSERT INTO personal_events (
             title, event_type, calendar_type, solar_date, lunar_day, lunar_month, lunar_year, lunar_is_leap,
             recurrence, remind_enabled, remind_days_before_json, is_host_event, event_cost_vnd,
             default_exclude_report, location, note, external_uid, external_source, is_archived, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          title,
          eventType,
          calType,
          solarDate,
          lunarDay,
          lunarMonth,
          lunarYear,
          lunarLeap,
          recurrence,
          remindEnabled,
          remindDaysJson,
          isHost,
          cost,
          excludeRep,
          location,
          note,
          extUid,
          extSource,
          archived,
          nowIso,
          nowIso,
        )
        .run();
      const newId = Number(ins.meta.last_row_id);
      if (item.key) eventKeyToId.set(String(item.key), newId);
      const stub = { id: newId, title, external_uid: extUid } as PersonalEventRecord;
      if (extUid) eventByUid.set(extUid, stub);
      eventByNaturalKey.set(nKey, stub);
      eventsCreated += 1;
    }
  }

  // 3. Social Gifts (two-pass so reply_to_gift_id links stay 100% intact)
  if (includeGifts && rawGifts.length > 0) {
    const existingGiftsRes = await db
      .prepare('SELECT id, contact_id, event_type, direction, gift_date, amount_vnd, gift_form, reciprocity_type FROM social_gifts')
      .all<Record<string, unknown>>();
    const giftDedup = new Set<string>(
      (existingGiftsRes.results || []).map(
        (g) =>
          `${g.contact_id ?? 0}::${g.event_type}::${g.direction}::${String(g.gift_date || '').slice(0, 10)}::${Number(g.amount_vnd || 0)}::${g.gift_form}::${g.reciprocity_type}`,
      ),
    );
    const giftKeyToId = new Map<string, number>();
    const pendingReplies: Array<{ newId: number; replyToKey: string }> = [];
    const pendingGiftInserts: Array<{
      itemKey: string | null;
      replyToKey: string | null;
      stmt: D1PreparedStatement;
    }> = [];

    for (const item of rawGifts) {
      const giftDate = String(item.gift_date || '').slice(0, 10);
      if (!parseIsoDate(giftDate)) {
        giftsSkipped += 1;
        continue;
      }
      let contactId: number | null = item.contact_key ? contactKeyToId.get(String(item.contact_key)) ?? null : null;
      if (contactId === null && item.contact_name) {
        const rel = normRelationGroup(item.contact_relation_group);
        const house = String(item.contact_household_note || '').trim();
        const nKey = `${normalizeContactKey(item.contact_name)}::${rel}::${normalizeContactKey(house)}`;
        contactId = contactByNaturalKey.get(nKey)?.id ?? null;
      }
      const eventId: number | null = item.event_key ? eventKeyToId.get(String(item.event_key)) ?? null : null;
      const eventType = normEventType(item.event_type, 'wedding');
      const direction = normDirection(item.direction);
      const reciprocity = normReciprocity(item.reciprocity_type);
      const giftForm = normGiftForm(item.gift_form);
      const amountVnd = Math.max(0, Math.round(Number(item.amount_vnd || 0)));
      const dedupKey = `${contactId ?? 0}::${eventType}::${direction}::${giftDate}::${amountVnd}::${giftForm}::${reciprocity}`;
      if (giftDedup.has(dedupKey)) {
        giftsSkipped += 1;
        continue;
      }
      giftDedup.add(dedupKey);

      const lunarLabel =
        String(item.lunar_date_label || '').trim() ||
        (() => {
          const l = solarIsoToLunar(giftDate);
          return l ? formatLunarShort(l, false) : '';
        })();

      pendingGiftInserts.push({
        itemKey: item.key ? String(item.key) : null,
        replyToKey: item.reply_to_key ? String(item.reply_to_key) : null,
        stmt: db
          .prepare(
            `INSERT INTO social_gifts (
               contact_id, event_id, event_type, event_title, invited_by, direction, reciprocity_type, reply_to_gift_id,
               gift_form, amount_vnd, asset_quantity, asset_unit, asset_quote_code, asset_label,
               in_kind_description, attendance_mode, proxy_person, gift_date, lunar_date_label,
               note, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            contactId,
            eventId,
            eventType,
            String(item.event_title || '').trim().slice(0, 160),
            String(item.invited_by || '').trim().slice(0, 80),
            direction,
            reciprocity,
            giftForm,
            amountVnd,
            item.asset_quantity != null ? Number(item.asset_quantity) : null,
            item.asset_unit ? String(item.asset_unit).trim().slice(0, 20) : null,
            item.asset_quote_code ? String(item.asset_quote_code).trim().slice(0, 64) : null,
            item.asset_label ? String(item.asset_label).trim().slice(0, 120) : null,
            String(item.in_kind_description || '').trim().slice(0, 200),
            normAttendance(item.attendance_mode, giftForm),
            String(item.proxy_person || '').trim().slice(0, 120),
            giftDate,
            lunarLabel,
            String(item.note || '').trim().slice(0, 600),
            nowIso,
            nowIso,
          ),
      });
    }

    for (let i = 0; i < pendingGiftInserts.length; i += 40) {
      const chunk = pendingGiftInserts.slice(i, i + 40);
      const results = await db.batch(chunk.map((g) => g.stmt));
      for (let j = 0; j < chunk.length; j += 1) {
        const g = chunk[j];
        const newId = Number(results[j]?.meta?.last_row_id || 0);
        if (g.itemKey) giftKeyToId.set(g.itemKey, newId);
        if (g.replyToKey) pendingReplies.push({ newId, replyToKey: g.replyToKey });
        giftsCreated += 1;
      }
    }

    // Pass 2: Restore reply_to_gift_id chains
    const replyStmts: D1PreparedStatement[] = [];
    for (const pr of pendingReplies) {
      const targetId = giftKeyToId.get(pr.replyToKey);
      if (targetId && targetId !== pr.newId) {
        replyStmts.push(
          db.prepare('UPDATE social_gifts SET reply_to_gift_id = ? WHERE id = ?').bind(targetId, pr.newId),
        );
      }
    }
    for (let i = 0; i < replyStmts.length; i += 40) {
      await db.batch(replyStmts.slice(i, i + 40));
    }
  }

  return {
    contacts_created: contactsCreated,
    contacts_updated: contactsUpdated,
    events_created: eventsCreated,
    events_updated: eventsUpdated,
    gifts_created: giftsCreated,
    gifts_skipped: giftsSkipped,
  };
}



