import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Gift,
  Moon,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  buildSolarMonthGrid,
  buildSolarYearOverview,
  formatLunarShort,
  formatSolarVi,
  getDayCalendarDetail,
  getTodayVnIso,
  lunarToSolar,
  resolveEventOccurrencesInSolarYear,
  solarIsoToLunar,
  WEEKDAY_SHORT_VI,
} from '../../../shared/lunar-calendar';
import {
  formatGiftValueShort,
  GIFT_DIRECTION_LABELS,
  SOCIAL_EVENT_TYPE_COLORS,
  SOCIAL_EVENT_TYPE_LABELS,
} from '../../../shared/social-events';
import type { PersonalEventSummary, SocialGiftViewRecord } from '../../../shared/types';

type CalendarMode = 'day' | 'month' | 'year';

interface LunarCalendarPanelProps {
  events: PersonalEventSummary[];
  gifts: SocialGiftViewRecord[];
  onQuickAddEvent: (isoDate: string) => void;
  onQuickAddGift: (isoDate: string) => void;
  onEditEvent: (event: PersonalEventSummary) => void;
}

export function LunarCalendarPanel({
  events,
  gifts,
  onQuickAddEvent,
  onQuickAddGift,
  onEditEvent,
}: LunarCalendarPanelProps) {
  const todayIso = useMemo(() => getTodayVnIso(), []);
  const [mode, setMode] = useState<CalendarMode>('month');
  const [selectedIso, setSelectedIso] = useState<string>(todayIso);
  const [viewYear, setViewYear] = useState<number>(() => Number(todayIso.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState<number>(() => Number(todayIso.slice(5, 7)));

  // Quick Solar ↔ Lunar converter
  const [convOpen, setConvOpen] = useState(false);
  const [convSolar, setConvSolar] = useState(todayIso);
  const [convLunarDay, setConvLunarDay] = useState('1');
  const [convLunarMonth, setConvLunarMonth] = useState('1');
  const [convLunarYear, setConvLunarYear] = useState(String(Number(todayIso.slice(0, 4))));
  const [convLunarLeap, setConvLunarLeap] = useState(false);

  const selectedDetail = useMemo(() => getDayCalendarDetail(selectedIso), [selectedIso]);

  const monthGrid = useMemo(
    () => buildSolarMonthGrid(viewYear, viewMonth, todayIso),
    [viewYear, viewMonth, todayIso],
  );

  const yearOverview = useMemo(
    () => (mode === 'year' ? buildSolarYearOverview(viewYear) : null),
    [mode, viewYear],
  );

  // Map active event occurrences for viewYear (and adjacent months shown in grid)
  const eventsByDateInView = useMemo(() => {
    const map = new Map<string, PersonalEventSummary[]>();
    const activeEvents = events.filter((e) => !e.is_archived);
    const years = mode === 'year' ? [viewYear] : [viewYear - 1, viewYear, viewYear + 1];
    for (const ev of activeEvents) {
      for (const y of years) {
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
        for (const o of occs) {
          const list = map.get(o.solarDate) || [];
          if (!list.some((x) => x.id === ev.id)) {
            list.push(ev);
            map.set(o.solarDate, list);
          }
        }
      }
    }
    return map;
  }, [events, viewYear, mode]);

  const giftsByDate = useMemo(() => {
    const map = new Map<string, SocialGiftViewRecord[]>();
    for (const g of gifts) {
      const key = g.gift_date.slice(0, 10);
      const list = map.get(key) || [];
      list.push(g);
      map.set(key, list);
    }
    return map;
  }, [gifts]);

  const yearlyEventAgenda = useMemo(() => {
    if (mode !== 'year') return [];
    const rows: Array<{ solarDate: string; month: number; event: PersonalEventSummary; lunarLabel: string; yearsElapsed: number | null }> = [];
    for (const ev of events.filter((e) => !e.is_archived)) {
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
        viewYear,
      );
      for (const o of occs) {
        rows.push({
          solarDate: o.solarDate,
          month: Number(o.solarDate.slice(5, 7)),
          event: ev,
          lunarLabel: formatLunarShort(o.lunar, false),
          yearsElapsed: o.yearsElapsed,
        });
      }
    }
    rows.sort((a, b) => a.solarDate.localeCompare(b.solarDate));
    return rows;
  }, [mode, events, viewYear]);

  const jumpToIso = (iso: string) => {
    setSelectedIso(iso);
    setViewYear(Number(iso.slice(0, 4)));
    setViewMonth(Number(iso.slice(5, 7)));
  };

  const shiftPeriod = (delta: number) => {
    if (mode === 'day') {
      const d = new Date(`${selectedIso}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + delta);
      jumpToIso(d.toISOString().slice(0, 10));
    } else if (mode === 'month') {
      let m = viewMonth + delta;
      let y = viewYear;
      while (m < 1) { m += 12; y -= 1; }
      while (m > 12) { m -= 12; y += 1; }
      setViewYear(y);
      setViewMonth(m);
    } else {
      setViewYear((y) => Math.max(1900, Math.min(2100, y + delta)));
    }
  };

  const dayEvents = eventsByDateInView.get(selectedIso) || [];
  const dayGifts = giftsByDate.get(selectedIso) || [];
  const convLunarResult = useMemo(() => solarIsoToLunar(convSolar), [convSolar]);
  const convSolarResult = useMemo(() => {
    const d = Math.trunc(Number(convLunarDay));
    const m = Math.trunc(Number(convLunarMonth));
    const y = Math.trunc(Number(convLunarYear));
    if (!d || !m || !y) return null;
    return lunarToSolar(d, m, y, convLunarLeap, { clampDay: true });
  }, [convLunarDay, convLunarMonth, convLunarYear, convLunarLeap]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Toolbar (2 balanced rows on mobile) */}
      <div
        className="card"
        style={{
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div
            style={{
              display: 'inline-flex',
              padding: 2,
              borderRadius: 9,
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {(
              [
                { id: 'day', label: 'Ngày' },
                { id: 'month', label: 'Tháng' },
                { id: 'year', label: 'Năm' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                style={{
                  border: 'none',
                  cursor: 'pointer',
                  padding: '5px 11px',
                  borderRadius: 7,
                  fontSize: '12.5px',
                  fontWeight: mode === item.id ? 700 : 500,
                  background: mode === item.id ? 'var(--accent, #059669)' : 'transparent',
                  color: mode === item.id ? '#fff' : 'var(--ink-secondary)',
                  whiteSpace: 'nowrap',
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            style={{ padding: '5px 10px', fontSize: '12px', whiteSpace: 'nowrap' }}
            onClick={() => jumpToIso(todayIso)}
          >
            Hôm nay
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '5px 7px' }}
              aria-label="Lùi thời gian"
              onClick={() => shiftPeriod(-1)}
            >
              <ChevronLeft size={15} />
            </button>
            <strong style={{ minWidth: 108, textAlign: 'center', fontSize: '13.5px' }}>
              {mode === 'day'
                ? formatSolarVi(selectedIso)
                : mode === 'month'
                  ? `Tháng ${viewMonth}/${viewYear}`
                  : `Năm ${viewYear}`}
            </strong>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '5px 7px' }}
              aria-label="Tiến thời gian"
              onClick={() => shiftPeriod(1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${convOpen ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '5px 10px', fontSize: '12px', whiteSpace: 'nowrap' }}
            onClick={() => setConvOpen((v) => !v)}
          >
            <ArrowLeftRight size={13} />
            <span>Âm ↔ Dương</span>
          </button>
        </div>
      </div>

      {/* Quick Converter */}
      {convOpen && (
        <div
          className="card"
          style={{
            padding: 14,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '13px' }}>
              <Sun size={14} />
              <span>Dương lịch → Âm lịch</span>
            </div>
            <input
              type="date"
              className="input"
              value={convSolar}
              onChange={(e) => setConvSolar(e.target.value)}
            />
            <div style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
              Kết quả:{' '}
              <strong style={{ color: 'var(--ink-primary)' }}>
                {convLunarResult ? formatLunarShort(convLunarResult, true) : '—'}
              </strong>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '13px' }}>
              <Moon size={14} />
              <span>Âm lịch → Dương lịch</span>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="number"
                min={1}
                max={30}
                className="input mono"
                style={{ width: 68 }}
                value={convLunarDay}
                onChange={(e) => setConvLunarDay(e.target.value)}
                placeholder="Ngày"
              />
              <input
                type="number"
                min={1}
                max={12}
                className="input mono"
                style={{ width: 68 }}
                value={convLunarMonth}
                onChange={(e) => setConvLunarMonth(e.target.value)}
                placeholder="Tháng"
              />
              <input
                type="number"
                min={1900}
                max={2100}
                className="input mono"
                style={{ width: 88 }}
                value={convLunarYear}
                onChange={(e) => setConvLunarYear(e.target.value)}
                placeholder="Năm"
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '12.5px' }}>
                <input
                  type="checkbox"
                  checked={convLunarLeap}
                  onChange={(e) => setConvLunarLeap(e.target.checked)}
                />
                <span>Nhuận</span>
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: '13px' }}>
              <span style={{ color: 'var(--ink-secondary)' }}>
                Kết quả:{' '}
                <strong style={{ color: 'var(--ink-primary)' }}>
                  {convSolarResult ? formatSolarVi(convSolarResult.isoDate) : '—'}
                </strong>
              </span>
              {convSolarResult && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    jumpToIso(convSolarResult.isoDate);
                    setMode('day');
                  }}
                >
                  Xem ngày này
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Day Bloc View */}
      {mode === 'day' && selectedDetail && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 14,
          }}
        >
          <div
            className="card"
            style={{
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
              borderTop: '4px solid #dc2626',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Tháng {selectedDetail.solarMonth} năm {selectedDetail.solarYear} · {selectedDetail.weekdayName}
            </div>
            <div
              className="mono"
              style={{
                fontSize: '64px',
                fontWeight: 800,
                lineHeight: 1,
                color: selectedDetail.weekdayIndex === 0 ? '#dc2626' : 'var(--ink-primary)',
              }}
            >
              {selectedDetail.solarDay}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <span className="badge badge-warn">
                <Moon size={12} style={{ marginRight: 4 }} />
                {selectedDetail.lunar.day}/{selectedDetail.lunar.month}
                {selectedDetail.lunar.isLeap ? ' (nhuận)' : ''} ÂL
              </span>
              <span className={`badge ${selectedDetail.auspiciousStatus === 'hoang_dao' ? 'badge-success' : ''}`}>
                <Sparkles size={12} style={{ marginRight: 4 }} />
                {selectedDetail.auspiciousLabel} ({selectedDetail.auspiciousStarName})
              </span>
            </div>
            <div
              style={{
                width: '100%',
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
                marginTop: 6,
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
                fontSize: '12.5px',
                textAlign: 'left',
              }}
            >
              <div><span style={{ color: 'var(--ink-muted)' }}>Năm:</span> <strong>{selectedDetail.yearCanChi}</strong> ({selectedDetail.zodiacAnimal})</div>
              <div><span style={{ color: 'var(--ink-muted)' }}>Tháng:</span> <strong>{selectedDetail.monthCanChi}</strong></div>
              <div><span style={{ color: 'var(--ink-muted)' }}>Ngày:</span> <strong>{selectedDetail.dayCanChi}</strong></div>
              <div><span style={{ color: 'var(--ink-muted)' }}>Giờ đầu:</span> <strong>{selectedDetail.firstHourCanChi}</strong></div>
              <div style={{ gridColumn: '1 / -1' }}>
                <span style={{ color: 'var(--ink-muted)' }}>Tiết khí:</span>{' '}
                <strong>{selectedDetail.solarTermName}</strong>
                {selectedDetail.isSolarTermStart ? ' (Bắt đầu tiết)' : ''}
                {' · '}Tháng âm có {selectedDetail.lunar.monthDays} ngày
              </div>
            </div>
            <div style={{ width: '100%', textAlign: 'left', marginTop: 4 }}>
              <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginBottom: 6, fontWeight: 600 }}>
                6 Giờ Hoàng Đạo trong ngày
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {selectedDetail.auspiciousHours.map((h) => (
                  <span
                    key={h.chiIndex}
                    style={{
                      fontSize: '11.5px',
                      padding: '4px 8px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--surface-elevated)',
                    }}
                  >
                    <strong>{h.chi}</strong> ({h.timeRange})
                  </span>
                ))}
              </div>
            </div>
          </div>

          <DayAgendaCard
            detail={selectedDetail}
            events={dayEvents}
            gifts={dayGifts}
            onQuickAddEvent={() => onQuickAddEvent(selectedDetail.isoDate)}
            onQuickAddGift={() => onQuickAddGift(selectedDetail.isoDate)}
            onEditEvent={onEditEvent}
          />
        </div>
      )}

      {/* Month View */}
      {mode === 'month' && (
        <div className="events-month-layout">
          <div className="card" style={{ padding: 12, overflowX: 'auto' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                gap: 4,
                marginBottom: 6,
                textAlign: 'center',
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--ink-secondary)',
              }}
            >
              {WEEKDAY_SHORT_VI.map((w, idx) => (
                <div key={w} style={{ color: idx === 6 ? '#dc2626' : undefined }}>{w}</div>
              ))}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                gap: 4,
              }}
            >
              {monthGrid.map((cell) => {
                const cellEvents = eventsByDateInView.get(cell.isoDate) || [];
                const cellGifts = giftsByDate.get(cell.isoDate) || [];
                const isSelected = cell.isoDate === selectedIso;
                const hasMajor = cell.holidays.some((h) => h.isMajor);
                return (
                  <button
                    key={cell.isoDate}
                    type="button"
                    onClick={() => setSelectedIso(cell.isoDate)}
                    style={{
                      minHeight: 62,
                      padding: '5px 4px',
                      borderRadius: 10,
                      border: isSelected
                        ? '2px solid var(--accent, #0f766e)'
                        : cell.isToday
                          ? '1.5px solid #dc2626'
                          : '1px solid var(--border-subtle)',
                      background: isSelected
                        ? 'rgba(15, 118, 110, 0.08)'
                        : cell.inCurrentMonth
                          ? 'var(--surface, #fff)'
                          : 'transparent',
                      opacity: cell.inCurrentMonth ? 1 : 0.42,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      gap: 2,
                    }}
                  >
                    <span
                      className="mono"
                      style={{
                        fontSize: '13.5px',
                        fontWeight: cell.isToday || isSelected ? 800 : 600,
                        color:
                          cell.weekdayIndex === 0 || hasMajor
                            ? '#dc2626'
                            : 'var(--ink-primary)',
                      }}
                    >
                      {cell.solarDay}
                    </span>
                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: cell.isLunarFirst || cell.isLunarFullMoon ? 700 : 400,
                        color: cell.isLunarFirst
                          ? '#dc2626'
                          : cell.isLunarFullMoon
                            ? '#7c3aed'
                            : 'var(--ink-muted)',
                      }}
                    >
                      {cell.lunarShortLabel}
                    </span>
                    <div style={{ display: 'flex', gap: 3, minHeight: 7, flexWrap: 'wrap', justifyContent: 'center' }}>
                      {hasMajor && (
                        <span title="Ngày lễ lớn" style={{ width: 6, height: 6, borderRadius: '50%', background: '#dc2626' }} />
                      )}
                      {cellEvents.slice(0, 3).map((ev) => (
                        <span
                          key={ev.id}
                          title={ev.title}
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            background: SOCIAL_EVENT_TYPE_COLORS[ev.event_type] || '#0f766e',
                          }}
                        />
                      ))}
                      {cellGifts.length > 0 && (
                        <span title={`${cellGifts.length} lượt hiếu hỉ`} style={{ width: 6, height: 6, borderRadius: '50%', background: '#d97706' }} />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10, fontSize: '11.5px', color: 'var(--ink-muted)' }}>
              <span>● Đỏ: Mùng 1 / Lễ lớn</span>
              <span>● Tím: Rằm / Giỗ chạp</span>
              <span>● Vàng: Có sổ Hiếu Hỉ</span>
            </div>
          </div>

          {selectedDetail && (
            <DayAgendaCard
              detail={selectedDetail}
              events={dayEvents}
              gifts={dayGifts}
              onQuickAddEvent={() => onQuickAddEvent(selectedDetail.isoDate)}
              onQuickAddGift={() => onQuickAddGift(selectedDetail.isoDate)}
              onEditEvent={onEditEvent}
            />
          )}
        </div>
      )}

      {/* Year View */}
      {mode === 'year' && yearOverview && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card" style={{ padding: 14, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <strong style={{ fontSize: '15px' }}>Năm Dương {yearOverview.solarYear}</strong>
            {yearOverview.lunarYearsInSolarYear.map((ly) => (
              <span key={ly.lunarYear} className="badge badge-warn">
                {ly.canChi} ({ly.zodiacAnimal})
                {ly.tetSolarDate ? ` · Tết ${formatSolarVi(ly.tetSolarDate)}` : ''}
                {ly.leapMonth ? ` · Nhuận tháng ${ly.leapMonth}` : ''}
              </span>
            ))}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(225px, 1fr))',
              gap: 12,
            }}
          >
            {yearOverview.months.map((mo) => (
              <div
                key={mo.solarMonth}
                className="card"
                style={{ padding: 10, cursor: 'pointer' }}
                onClick={() => {
                  setViewMonth(mo.solarMonth);
                  setMode('month');
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
                  <strong style={{ fontSize: '13.5px' }}>Tháng {mo.solarMonth}</strong>
                  <span style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>{mo.lunarSpanLabel}</span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                    gap: 2,
                    fontSize: '10px',
                    textAlign: 'center',
                    color: 'var(--ink-muted)',
                    marginBottom: 3,
                  }}
                >
                  {WEEKDAY_SHORT_VI.map((w) => (
                    <div key={w}>{w}</div>
                  ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2, textAlign: 'center' }}>
                  {Array.from({ length: mo.firstWeekdayMondayIndex }).map((_, i) => (
                    <div key={`pad-${i}`} />
                  ))}
                  {mo.cells.map((c) => {
                    const hasEv = (eventsByDateInView.get(c.isoDate) || []).length > 0;
                    return (
                      <div
                        key={c.isoDate}
                        style={{
                          fontSize: '10.5px',
                          padding: '2px 0',
                          borderRadius: 4,
                          fontWeight: c.hasMajorHoliday || hasEv ? 700 : 400,
                          background: hasEv
                            ? 'rgba(124, 58, 237, 0.16)'
                            : c.isoDate === todayIso
                              ? 'rgba(220, 38, 38, 0.18)'
                              : undefined,
                          color: c.hasMajorHoliday || c.weekdayIndex === 0 ? '#dc2626' : 'var(--ink-primary)',
                        }}
                        title={`${formatSolarVi(c.isoDate)} · ${c.lunarDay}/${c.lunarMonth}${c.lunarIsLeap ? 'N' : ''} ÂL`}
                      >
                        {c.solarDay}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontWeight: 700, fontSize: '14px', marginBottom: 10 }}>
              Lịch trình sự kiện cá nhân cả năm {viewYear} ({yearlyEventAgenda.length})
            </div>
            {yearlyEventAgenda.length === 0 ? (
              <div style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
                Chưa có sự kiện nào trong năm {viewYear}. Hãy thêm Giỗ chạp, Sinh nhật hoặc ngày Lễ ở mục Sự kiện &amp; Nhắc lịch.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {yearlyEventAgenda.map((item) => (
                  <button
                    key={`${item.event.id}-${item.solarDate}`}
                    type="button"
                    className="btn btn-ghost"
                    style={{
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 10,
                      textAlign: 'left',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                    onClick={() => {
                      jumpToIso(item.solarDate);
                      setMode('day');
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: SOCIAL_EVENT_TYPE_COLORS[item.event.event_type],
                        }}
                      />
                      <strong>{item.event.title}</strong>
                      <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        {SOCIAL_EVENT_TYPE_LABELS[item.event.event_type]}
                        {item.yearsElapsed && item.yearsElapsed > 0 ? ` · lần ${item.yearsElapsed}` : ''}
                      </span>
                    </span>
                    <span className="mono" style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                      {formatSolarVi(item.solarDate)} · {item.lunarLabel}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function DayAgendaCard({
  detail,
  events,
  gifts,
  onQuickAddEvent,
  onQuickAddGift,
  onEditEvent,
}: {
  detail: NonNullable<ReturnType<typeof getDayCalendarDetail>>;
  events: PersonalEventSummary[];
  gifts: SocialGiftViewRecord[];
  onQuickAddEvent: () => void;
  onQuickAddGift: () => void;
  onEditEvent: (ev: PersonalEventSummary) => void;
}) {
  return (
    <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: '15px' }}>
            {detail.weekdayName}, {formatSolarVi(detail.isoDate)}
          </div>
          <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', marginTop: 2 }}>
            {formatLunarShort(detail.lunar, true)} · Ngày {detail.dayCanChi} · Tháng {detail.monthCanChi}
          </div>
        </div>
        <span className={`badge ${detail.auspiciousStatus === 'hoang_dao' ? 'badge-success' : ''}`}>
          {detail.auspiciousStatus === 'hoang_dao' ? 'Hoàng Đạo' : 'Hắc Đạo'}
        </span>
      </div>

      {detail.holidays.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-muted)' }}>Ngày lễ / Tiết khí</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {detail.holidays.map((h) => (
              <span key={h.name} className={`badge ${h.isMajor ? 'badge-warn' : ''}`}>
                {h.name}
              </span>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-muted)' }}>
          Sự kiện cá nhân ({events.length})
        </div>
        {events.length === 0 ? (
          <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>Không có sự kiện nào trong ngày này.</div>
        ) : (
          events.map((ev) => (
            <button
              key={ev.id}
              type="button"
              onClick={() => onEditEvent(ev)}
              style={{
                padding: '8px 10px',
                borderRadius: 10,
                border: '1px solid var(--border-subtle)',
                borderLeft: `3px solid ${SOCIAL_EVENT_TYPE_COLORS[ev.event_type]}`,
                background: 'var(--surface-elevated)',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontWeight: 600, fontSize: '13px' }}>{ev.title}</div>
              <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                {SOCIAL_EVENT_TYPE_LABELS[ev.event_type]}
                {ev.location ? ` · ${ev.location}` : ''}
              </div>
            </button>
          ))
        )}
      </div>

      {gifts.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-muted)' }}>
            Sổ Hiếu Hỉ trong ngày ({gifts.length})
          </div>
          {gifts.map((g) => (
            <div
              key={g.id}
              style={{
                padding: '7px 10px',
                borderRadius: 10,
                border: '1px solid var(--border-subtle)',
                fontSize: '12.5px',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>
                <strong>{g.contact_name}</strong> · {GIFT_DIRECTION_LABELS[g.direction]}
              </span>
              <strong className="mono">{formatGiftValueShort(g)}</strong>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={onQuickAddEvent}>
          <CalendarPlus size={14} />
          <span>Thêm sự kiện</span>
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onQuickAddGift}>
          <Gift size={14} />
          <span>Ghi Hiếu Hỉ</span>
        </button>
      </div>
    </div>
  );
}
