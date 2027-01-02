import {
  formatLunarShort,
  formatSolarVi,
  getTodayVnIso,
  parseIsoDate,
  resolveEventOccurrencesInSolarYear,
} from './lunar-calendar';
import { SOCIAL_EVENT_TYPE_LABELS } from './social-events';
import type { EventRecurrenceKind, PersonalEventRecord, PersonalEventSummary, SocialEventType } from './types';

function escapeIcsText(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function unescapeIcsText(raw: string): string {
  return String(raw || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function formatIcsDateCompact(isoDate: string): string {
  return isoDate.slice(0, 10).replace(/-/g, '');
}

function addOneDayIso(isoDate: string): string {
  const p = parseIsoDate(isoDate);
  if (!p) return isoDate;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  return d.toISOString().slice(0, 10);
}

function formatUtcTimestampCompact(date: Date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  solarDate: string;
  recurrence: EventRecurrenceKind;
  eventType: SocialEventType;
  location: string;
  note: string;
  isFinmarkExported: boolean;
}

function inferEventTypeFromText(title: string, note: string): SocialEventType {
  const hay = `${title} ${note}`.toLowerCase();
  if (/(sinh nhật|sinh nhat|birthday|bday|happy birthday)/i.test(hay)) return 'birthday';
  if (/(đám giỗ|dam gio|\bgiỗ\b|tưởng niệm|tuong niem|kỵ nhật|memorial)/i.test(hay)) return 'death_anniversary';
  if (/(đám cưới|dam cuoi|lễ cưới|le cuoi|\bcưới\b|đính hôn|dinh hon|wedding|anniversary)/i.test(hay)) return 'wedding';
  if (/(đám tang|dam tang|đám ma|dam ma|viếng|tang lễ|funeral)/i.test(hay)) return 'funeral';
  if (/(tân gia|tan gia|lên nhà mới|housewarming)/i.test(hay)) return 'housewarming';
  if (/(đầy tháng|day thang|thôi nôi|thoi noi|baby shower)/i.test(hay)) return 'baby';
  if (/(tết|tet nguyên đán|giao thừa|ông công ông táo|trung thu|rằm tháng|mùng 1)/i.test(hay)) return 'tet';
  if (/(thăm ốm|thăm bệnh|nhập viện|khám bệnh|tái khám)/i.test(hay)) return 'sickness';
  if (/(mừng thọ|mung tho|thượng thọ|thuong tho)/i.test(hay)) return 'longevity';
  if (/(kỷ niệm|ky niem|anniversary)/i.test(hay)) return 'anniversary';
  return 'personal';
}

function parseIcsDtStartToVnIso(rawVal: string): string | null {
  const v = rawVal.trim();
  // Pure date: YYYYMMDD
  const dateOnly = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) {
    const iso = `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`;
    return parseIsoDate(iso) ? iso : null;
  }
  // Date-time: YYYYMMDDTHHMMSS(Z)?
  const dt = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
  if (dt) {
    const [, y, m, d, hh, mm, ss, zFlag] = dt;
    if (zFlag) {
      const utcMs = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));
      const vnDate = new Date(utcMs + 7 * 3600 * 1000);
      return vnDate.toISOString().slice(0, 10);
    }
    const iso = `${y}-${m}-${d}`;
    return parseIsoDate(iso) ? iso : null;
  }
  return null;
}

function parseIcsRecurrence(rrule: string): EventRecurrenceKind {
  if (!rrule) return 'none';
  const upper = rrule.toUpperCase();
  if (upper.includes('FREQ=YEARLY')) return 'yearly_solar';
  return 'none';
}

/**
 * Parses an RFC 5545 iCalendar (.ics) document from Google Calendar, Samsung
 * Calendar, or Apple Calendar into structured solar event records.
 *
 * Events exported by Finmark itself (`UID:finmark-event-...`) are flagged with
 * `isFinmarkExported: true` so re-importing won't create duplicates.
 */
export function parseIcsCalendar(icsText: string): ParsedIcsEvent[] {
  const normalized = String(icsText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  if (!normalized.includes('BEGIN:VEVENT')) return [];

  // RFC 5545 line unfolding: lines starting with space or tab continue previous line
  const rawLines = normalized.split('\n');
  const lines: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }

  const events: ParsedIcsEvent[] = [];
  let current: Record<string, string> | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (trimmed === 'END:VEVENT') {
      if (current) {
        const uid = (current.UID || '').trim();
        const title = unescapeIcsText(current.SUMMARY || '');
        const solarDate = parseIcsDtStartToVnIso(current.DTSTART || '');
        const status = (current.STATUS || '').toUpperCase();
        if (title && solarDate && status !== 'CANCELLED') {
          const location = unescapeIcsText(current.LOCATION || '');
          const note = unescapeIcsText(current.DESCRIPTION || '');
          const recurrence = parseIcsRecurrence(current.RRULE || '');
          events.push({
            uid,
            title: title.slice(0, 160),
            solarDate,
            recurrence,
            eventType: inferEventTypeFromText(title, note),
            location: location.slice(0, 200),
            note: note.slice(0, 1200),
            isFinmarkExported: uid.startsWith('finmark-event-'),
          });
        }
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const keyPart = line.slice(0, colonIdx);
    const valPart = line.slice(colonIdx + 1);
    const propName = keyPart.split(';')[0].trim().toUpperCase();
    // Preserve first occurrence if duplicate (except SUMMARY/DTSTART override)
    if (!(propName in current)) {
      current[propName] = valPart;
    }
  }

  return events;
}

export function validateExternalIcalUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('Vui lòng dán đường dẫn lịch .ics (iCal)');
  const normalized = trimmed.replace(/^webcal:\/\//i, 'https://');
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Đường dẫn lịch .ics không hợp lệ');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Chỉ hỗ trợ đường dẫn https:// hoặc webcal://');
  }
  const host = parsed.hostname.toLowerCase();
  const bareHost = host.replace(/^\[|\]$/g, '');
  if (
    !bareHost ||
    bareHost === 'localhost' ||
    bareHost.endsWith('.local') ||
    bareHost === '0.0.0.0' ||
    bareHost.startsWith('127.') ||
    bareHost.startsWith('10.') ||
    bareHost.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(bareHost) ||
    bareHost.startsWith('169.254.') ||
    bareHost === '::1' ||
    bareHost === '::' ||
    bareHost.startsWith('::ffff:') ||
    /^f[cd][0-9a-f]{2}:/i.test(bareHost) ||
    /^fe[89ab][0-9a-f]:/i.test(bareHost)
  ) {
    throw new Error('Không cho phép địa chỉ nội bộ (localhost / private IP)');
  }
  return parsed.toString();
}

export function maskExternalIcalUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const pathParts = u.pathname.split('/').filter(Boolean);
    const tail = pathParts.length > 0 ? pathParts[pathParts.length - 1] : '';
    const maskedTail = tail.length > 8 ? `…${tail.slice(-8)}` : tail;
    return `${u.origin}/${pathParts.slice(0, -1).slice(0, 2).join('/')}${maskedTail ? `/${maskedTail}` : ''}`;
  } catch {
    return trimmed.length > 24 ? `${trimmed.slice(0, 12)}…${trimmed.slice(-8)}` : trimmed;
  }
}

export const ICS_TIMEZONE_PRESETS = [
  { id: 'Asia/Ho_Chi_Minh', label: 'Việt Nam (GMT+07:00)', offset: '+0700', tzname: '+07' },
  { id: 'Asia/Singapore', label: 'Singapore (GMT+08:00)', offset: '+0800', tzname: '+08' },
  { id: 'Asia/Tokyo', label: 'Nhật Bản (GMT+09:00)', offset: '+0900', tzname: '+09' },
  { id: 'UTC', label: 'UTC (GMT+00:00)', offset: '+0000', tzname: 'UTC' },
] as const;

export function normalizeIcsTimezone(raw?: string): string {
  const s = String(raw || '').trim();
  const found = ICS_TIMEZONE_PRESETS.find((t) => t.id === s);
  return found ? found.id : 'Asia/Ho_Chi_Minh';
}

function buildVTimezoneBlock(tzid: string): string[] {
  const preset = ICS_TIMEZONE_PRESETS.find((t) => t.id === tzid) || ICS_TIMEZONE_PRESETS[0];
  return [
    'BEGIN:VTIMEZONE',
    `TZID:${preset.id}`,
    `X-LIC-LOCATION:${preset.id}`,
    'BEGIN:STANDARD',
    `TZOFFSETFROM:${preset.offset}`,
    `TZOFFSETTO:${preset.offset}`,
    `TZNAME:${preset.tzname}`,
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];
}

/**
 * Generates an RFC 5545 iCalendar (.ics) feed compatible with Google Calendar,
 * Samsung Calendar, and Apple Calendar.
 *
 * Includes a formal VTIMEZONE component so Google Calendar recognizes the
 * subscribed calendar timezone (e.g. GMT+07:00 Asia/Ho_Chi_Minh) instead of
 * defaulting to GMT+00:00 UTC.
 *
 * Because Google Calendar and Samsung Calendar do NOT natively support Vietnamese
 * Lunar RRULE recurrence, recurring lunar (and solar) events are expanded into
 * concrete all-day VEVENT dates across the requested multi-year horizon.
 */
export function buildEventsIcsCalendar(
  events: readonly (PersonalEventRecord | PersonalEventSummary)[],
  options?: {
    calendarName?: string;
    calendarDescription?: string;
    timezone?: string;
    startYear?: number;
    yearsAhead?: number;
    now?: Date;
  },
): string {
  const now = options?.now ?? new Date();
  const todayYear = Number(getTodayVnIso(now).slice(0, 4));
  const startYear = options?.startYear ?? todayYear;
  const yearsAhead = Math.min(10, Math.max(1, options?.yearsAhead ?? 5));
  const calName = options?.calendarName?.trim() || 'Finmark · Giỗ Tết & Sự kiện';
  const calDesc =
    options?.calendarDescription?.trim() ||
    `Lịch sự kiện & ngày Âm Việt Nam đồng bộ từ Finmark (quy đổi sẵn ${yearsAhead} năm tới).`;
  const tzid = normalizeIcsTimezone(options?.timezone);
  const dtStamp = formatUtcTimestampCompact(now);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Finmark//Events & Vietnamese Lunar Calendar//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `NAME:${escapeIcsText(calName)}`,
    `DESCRIPTION:${escapeIcsText(calDesc)}`,
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    `X-WR-CALDESC:${escapeIcsText(calDesc)}`,
    `X-WR-TIMEZONE:${tzid}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
    ...buildVTimezoneBlock(tzid),
  ];

  const active = events.filter((e) => !e.is_archived);
  for (const ev of active) {
    const typeLabel = SOCIAL_EVENT_TYPE_LABELS[ev.event_type] || 'Sự kiện';
    const seenDates = new Set<string>();

    for (let y = startYear; y < startYear + yearsAhead; y += 1) {
      const occs = resolveEventOccurrencesInSolarYear(
        {
          calendar_type: ev.calendar_type,
          recurrence: ev.recurrence,
          solar_date: ev.solar_date,
          lunar_day: ev.lunar_day,
          lunar_month: ev.lunar_month,
          lunar_year: ev.lunar_year,
          lunar_is_leap: ev.lunar_is_leap,
        },
        y,
      );

      for (const occ of occs) {
        if (seenDates.has(occ.solarDate)) continue;
        seenDates.add(occ.solarDate);

        const dtStart = formatIcsDateCompact(occ.solarDate);
        const dtEnd = formatIcsDateCompact(addOneDayIso(occ.solarDate));
        const lunarLabel = formatLunarShort(occ.lunar, true);
        const yearsNote = occ.yearsElapsed && occ.yearsElapsed > 0 ? ` (lần ${occ.yearsElapsed})` : '';
        const summary = `${ev.title}${yearsNote}`;

        const descParts = [
          `Loại: ${typeLabel}`,
          `Ngày dương: ${formatSolarVi(occ.solarDate)}`,
          `Ngày âm: ${lunarLabel}`,
        ];
        if (occ.clampedFrom30) {
          descParts.push('Lưu ý: Tháng âm năm nay chỉ có 29 ngày (tự quy về ngày 29).');
        }
        if (occ.clampedFromLeap) {
          descParts.push('Lưu ý: Năm nay không có tháng nhuận tương ứng (tự quy về tháng thường).');
        }
        if (occ.clampedFromFeb29) {
          descParts.push('Lưu ý: Năm không nhuận (tự quy về ngày 28/02).');
        }
        if (ev.note?.trim()) {
          descParts.push(`Ghi chú: ${ev.note.trim()}`);
        }

        lines.push('BEGIN:VEVENT');
        lines.push(`UID:finmark-event-${ev.id}-${dtStart}@pay-personal`);
        lines.push(`DTSTAMP:${dtStamp}`);
        lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
        lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
        lines.push(`SUMMARY:${escapeIcsText(summary)}`);
        lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
        lines.push(`CATEGORIES:${escapeIcsText(typeLabel)}`);
        if (ev.location?.trim()) {
          lines.push(`LOCATION:${escapeIcsText(ev.location.trim())}`);
        }

        if (ev.remind_enabled && Array.isArray(ev.remind_days_before)) {
          const days = Array.from(new Set(ev.remind_days_before)).slice(0, 3);
          for (const d of days) {
            // All-day event reminder at 07:30 VN on the target day before event
            const trigger = d <= 0 ? 'PT7H30M' : `-P${d - 1}DT16H30M`;
            lines.push('BEGIN:VALARM');
            lines.push('ACTION:DISPLAY');
            lines.push(`TRIGGER:${trigger}`);
            lines.push(`DESCRIPTION:${escapeIcsText(`Nhắc lịch: ${summary} (${lunarLabel})`)}`);
            lines.push('END:VALARM');
          }
        }
        lines.push('END:VEVENT');
      }
    }
  }

  lines.push('END:VCALENDAR');
  const encoder = new TextEncoder();
  const foldedLines = lines.map((line) => {
    if (encoder.encode(line).length <= 75) return line;
    const parts: string[] = [];
    let cur = '';
    let curBytes = 0;
    let limit = 75;
    for (const ch of line) {
      const chBytes = encoder.encode(ch).length;
      if (curBytes + chBytes > limit && cur.length > 0) {
        parts.push(cur);
        cur = ch;
        curBytes = chBytes;
        limit = 74;
      } else {
        cur += ch;
        curBytes += chBytes;
      }
    }
    if (cur.length > 0) parts.push(cur);
    return parts.join('\r\n ');
  });
  return `${foldedLines.join('\r\n')}\r\n`;
}

export function buildGoogleCalendarEventUrl(
  ev: Pick<PersonalEventSummary, 'title' | 'event_type' | 'next_solar_date' | 'next_lunar_label' | 'location' | 'note'>,
): string | null {
  if (!ev.next_solar_date || !parseIsoDate(ev.next_solar_date)) return null;
  const start = formatIcsDateCompact(ev.next_solar_date);
  const end = formatIcsDateCompact(addOneDayIso(ev.next_solar_date));
  const details = [
    `Loại: ${SOCIAL_EVENT_TYPE_LABELS[ev.event_type] || 'Sự kiện'}`,
    ev.next_lunar_label ? `Ngày âm: ${ev.next_lunar_label}` : '',
    ev.note?.trim() ? ev.note.trim() : '',
  ]
    .filter(Boolean)
    .join('\n');

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${start}/${end}`,
    details,
  });
  if (ev.location?.trim()) params.set('location', ev.location.trim());
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
