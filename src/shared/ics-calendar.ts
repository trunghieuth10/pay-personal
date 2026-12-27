import {
  formatLunarShort,
  formatSolarVi,
  getTodayVnIso,
  parseIsoDate,
  resolveEventOccurrencesInSolarYear,
} from './lunar-calendar';
import { SOCIAL_EVENT_TYPE_LABELS } from './social-events';
import type { PersonalEventRecord, PersonalEventSummary } from './types';

function escapeIcsText(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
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

/**
 * Generates an RFC 5545 iCalendar (.ics) feed compatible with Google Calendar,
 * Samsung Calendar, and Apple Calendar.
 *
 * Because Google Calendar and Samsung Calendar do NOT natively support Vietnamese
 * Lunar RRULE recurrence, recurring lunar (and solar) events are expanded into
 * concrete all-day VEVENT dates across the requested multi-year horizon.
 */
export function buildEventsIcsCalendar(
  events: readonly (PersonalEventRecord | PersonalEventSummary)[],
  options?: {
    calendarName?: string;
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
  const dtStamp = formatUtcTimestampCompact(now);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Finmark//Events & Vietnamese Lunar Calendar//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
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
  return `${lines.join('\r\n')}\r\n`;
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
