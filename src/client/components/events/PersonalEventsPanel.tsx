import React, { useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, CalendarPlus, Copy, Download, Link2, Pencil, Plus, RefreshCw, Send, Trash2, Unlink, Upload, Zap } from 'lucide-react';
import { buildGoogleCalendarEventUrl, ICS_TIMEZONE_PRESETS } from '../../../shared/ics-calendar';
import { formatLunarShort, formatSolarVi, getTodayVnIso, lunarToSolar, solarIsoToLunar } from '../../../shared/lunar-calendar';
import {
  EVENT_RECURRENCE_LABELS,
  SOCIAL_EVENT_TYPE_COLORS,
  SOCIAL_EVENT_TYPE_LABELS,
  SOCIAL_EVENT_TYPE_OPTIONS,
} from '../../../shared/social-events';
import { formatVND } from '../../../shared/vietqr';
import type {
  CalendarKind,
  EventRecurrenceKind,
  PersonalEventSummary,
  SocialEventType,
} from '../../../shared/types';
import { api } from '../../api';
import type { ToastTone } from '../Toast';

interface PersonalEventsPanelProps {
  events: PersonalEventSummary[];
  reminderSettings: {
    enabled: boolean;
    time: string;
    ical_token?: string;
    ical_name?: string;
    ical_timezone?: string;
    ical_years_ahead?: number;
    ical_include_imported?: boolean;
    external_ical_configured?: boolean;
    external_ical_url_masked?: string;
    external_ical_last_sync_at?: string;
    external_ical_last_sync_status?: string;
  };
  initialCreateSolarDate?: string | null;
  editingExternalEvent?: PersonalEventSummary | null;
  onClearExternalTrigger?: () => void;
  onChanged: () => Promise<void> | void;
  onOpenBatchForEvent: (event: PersonalEventSummary) => void;
  notify: (msg: string, tone?: ToastTone) => void;
}

const REMIND_MILESTONES = [7, 3, 1, 0];

export function PersonalEventsPanel({
  events,
  reminderSettings,
  initialCreateSolarDate,
  editingExternalEvent,
  onClearExternalTrigger,
  onChanged,
  onOpenBatchForEvent,
  notify,
}: PersonalEventsPanelProps) {
  const [rangeFilter, setRangeFilter] = useState<'30' | '90' | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | SocialEventType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [reminderPanelOpen, setReminderPanelOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(Boolean(initialCreateSolarDate || editingExternalEvent));
  const [editing, setEditing] = useState<PersonalEventSummary | null>(editingExternalEvent || null);
  const [busy, setBusy] = useState(false);

  const todayIso = useMemo(() => getTodayVnIso(), []);
  const todayLunar = useMemo(() => solarIsoToLunar(todayIso), [todayIso]);

  const [remEnabled, setRemEnabled] = useState(reminderSettings.enabled);
  const [remTime, setRemTime] = useState(reminderSettings.time || '07:30');
  const [savingRem, setSavingRem] = useState(false);
  const [testingRem, setTestingRem] = useState(false);
  const [icalToken, setIcalToken] = useState(reminderSettings.ical_token || '');
  const [rotatingIcal, setRotatingIcal] = useState(false);
  const [icalName, setIcalName] = useState(reminderSettings.ical_name || '');
  const [icalTz, setIcalTz] = useState(reminderSettings.ical_timezone || 'Asia/Ho_Chi_Minh');
  const [icalYears, setIcalYears] = useState(String(reminderSettings.ical_years_ahead || 5));
  const [icalIncludeImported, setIcalIncludeImported] = useState(Boolean(reminderSettings.ical_include_imported));
  const [savingIcalCfg, setSavingIcalCfg] = useState(false);
  const [showExportCfg, setShowExportCfg] = useState(false);
  const [extUrlInput, setExtUrlInput] = useState('');
  const [importingIcs, setImportingIcs] = useState(false);
  const [syncingExtIcs, setSyncingExtIcs] = useState(false);
  const [showIcalHelp, setShowIcalHelp] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Form states
  const seedSolar = editingExternalEvent?.solar_date || initialCreateSolarDate || todayIso;
  const seedLunar = solarIsoToLunar(seedSolar) || todayLunar;
  const [title, setTitle] = useState(editingExternalEvent?.title || '');
  const [eventType, setEventType] = useState<SocialEventType>(editingExternalEvent?.event_type || 'death_anniversary');
  const [calType, setCalType] = useState<CalendarKind>(editingExternalEvent?.calendar_type || 'lunar');
  const [solarDate, setSolarDate] = useState(seedSolar);
  const [lunarDay, setLunarDay] = useState(String(editingExternalEvent?.lunar_day || seedLunar?.day || 1));
  const [lunarMonth, setLunarMonth] = useState(String(editingExternalEvent?.lunar_month || seedLunar?.month || 1));
  const [lunarYear, setLunarYear] = useState(String(editingExternalEvent?.lunar_year || seedLunar?.year || 2026));
  const [lunarLeap, setLunarLeap] = useState(Boolean(editingExternalEvent?.lunar_is_leap));
  const [recurrence, setRecurrence] = useState<EventRecurrenceKind>(editingExternalEvent?.recurrence || 'yearly_lunar');
  const [remindOn, setRemindOn] = useState(editingExternalEvent ? editingExternalEvent.remind_enabled : true);
  const [remindDays, setRemindDays] = useState<number[]>(editingExternalEvent?.remind_days_before || [3, 1, 0]);
  const [isHost, setIsHost] = useState(Boolean(editingExternalEvent?.is_host_event));
  const [eventCost, setEventCost] = useState(String(editingExternalEvent?.event_cost_vnd || 0));
  const [excludeReport, setExcludeReport] = useState(editingExternalEvent ? editingExternalEvent.default_exclude_report : true);
  const [location, setLocation] = useState(editingExternalEvent?.location || '');
  const [note, setNote] = useState(editingExternalEvent?.note || '');

  const openCreate = (presetDate?: string) => {
    const d = presetDate || todayIso;
    const l = solarIsoToLunar(d);
    setEditing(null);
    setTitle('');
    setEventType('death_anniversary');
    setCalType('lunar');
    setSolarDate(d);
    setLunarDay(String(l?.day || 1));
    setLunarMonth(String(l?.month || 1));
    setLunarYear(String(l?.year || 2026));
    setLunarLeap(Boolean(l?.isLeap));
    setRecurrence('yearly_lunar');
    setRemindOn(true);
    setRemindDays([3, 1, 0]);
    setIsHost(false);
    setEventCost('0');
    setExcludeReport(true);
    setLocation('');
    setNote('');
    setModalOpen(true);
  };

  const openEdit = (ev: PersonalEventSummary) => {
    setEditing(ev);
    setTitle(ev.title);
    setEventType(ev.event_type);
    setCalType(ev.calendar_type);
    setSolarDate(ev.solar_date || todayIso);
    setLunarDay(String(ev.lunar_day || 1));
    setLunarMonth(String(ev.lunar_month || 1));
    setLunarYear(String(ev.lunar_year || todayLunar?.year || 2026));
    setLunarLeap(Boolean(ev.lunar_is_leap));
    setRecurrence(ev.recurrence);
    setRemindOn(ev.remind_enabled);
    setRemindDays(ev.remind_days_before.length > 0 ? ev.remind_days_before : [3, 1, 0]);
    setIsHost(ev.is_host_event);
    setEventCost(String(ev.event_cost_vnd || 0));
    setExcludeReport(ev.default_exclude_report);
    setLocation(ev.location || '');
    setNote(ev.note || '');
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    onClearExternalTrigger?.();
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (ev.is_archived) return false;
      if (typeFilter !== 'all' && ev.event_type !== typeFilter) return false;
      if (rangeFilter !== 'all') {
        const limit = Number(rangeFilter);
        if (ev.days_until === null || ev.days_until < 0 || ev.days_until > limit) return false;
      }
      if (q) {
        const hay = `${ev.title} ${ev.location} ${ev.note} ${SOCIAL_EVENT_TYPE_LABELS[ev.event_type] || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, rangeFilter, typeFilter, searchQuery]);

  const previewDateText = useMemo(() => {
    if (calType === 'lunar') {
      const conv = lunarToSolar(Number(lunarDay) || 1, Number(lunarMonth) || 1, Number(lunarYear) || 2026, lunarLeap, { clampDay: true });
      return conv ? `Dương lịch tương ứng: ${formatSolarVi(conv.isoDate)}` : 'Ngày âm không hợp lệ';
    }
    const l = solarIsoToLunar(solarDate);
    return l ? `Âm lịch tương ứng: ${formatLunarShort(l, true)}` : 'Ngày dương không hợp lệ';
  }, [calType, solarDate, lunarDay, lunarMonth, lunarYear, lunarLeap]);

  const toggleMilestone = (d: number) => {
    setRemindDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => b - a),
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Vui lòng nhập tên sự kiện', 'error');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        title: title.trim(),
        event_type: eventType,
        calendar_type: calType,
        solar_date: calType === 'solar' ? solarDate : null,
        lunar_day: calType === 'lunar' ? Number(lunarDay) : null,
        lunar_month: calType === 'lunar' ? Number(lunarMonth) : null,
        lunar_year: calType === 'lunar' ? Number(lunarYear) : null,
        lunar_is_leap: calType === 'lunar' ? lunarLeap : false,
        recurrence,
        remind_enabled: remindOn,
        remind_days_before: remindDays.length > 0 ? remindDays : [0],
        is_host_event: isHost,
        event_cost_vnd: Math.max(0, Number(eventCost.replace(/[^\d]/g, '')) || 0),
        default_exclude_report: excludeReport,
        location: location.trim(),
        note: note.trim(),
      };
      if (editing) {
        await api.updatePersonalEvent(editing.id, payload);
        notify('Đã cập nhật sự kiện');
      } else {
        await api.createPersonalEvent(payload);
        notify('Đã tạo sự kiện & lịch nhắc');
      }
      closeModal();
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu sự kiện thất bại', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (ev: PersonalEventSummary) => {
    if (!window.confirm(`Xoá sự kiện "${ev.title}"? Các khoản mừng đã gắn sẽ được giữ nguyên.`)) return;
    try {
      await api.deletePersonalEvent(ev.id);
      notify('Đã xoá sự kiện');
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá thất bại', 'error');
    }
  };

  const handleSaveReminderCfg = async () => {
    setSavingRem(true);
    try {
      await api.updateSettings({ event_reminder_enabled: remEnabled, event_reminder_time: remTime || '07:30' });
      notify('Đã lưu cấu hình giờ nhắc lịch sự kiện');
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu cấu hình thất bại', 'error');
    } finally {
      setSavingRem(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingRem(true);
    try {
      const res = await api.testEventReminderTelegram();
      notify(`Đã gửi bản nhắc thử tới ${res.data.chats} chat Telegram`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gửi thử thất bại', 'error');
    } finally {
      setTestingRem(false);
    }
  };

  const handleCopyIcalUrl = async () => {
    if (!icalToken) {
      notify('Chưa có link đăng ký lịch, hãy bấm Làm mới link', 'error');
      return;
    }
    const url = `${window.location.origin}${api.exportEventsIcsUrl(icalToken)}`;
    try {
      await navigator.clipboard.writeText(url);
      notify('Đã sao chép link lịch .ics (dán vào Google Calendar → Từ URL)');
    } catch {
      notify(url);
    }
  };

  const handleRotateIcalToken = async () => {
    if (!window.confirm('Làm mới link lịch? Các ứng dụng đang đăng ký link cũ sẽ cần dán lại link mới.')) return;
    setRotatingIcal(true);
    try {
      const res = await api.rotateEventsIcalToken();
      setIcalToken(res.data.token);
      notify('Đã tạo link đồng bộ lịch .ics mới');
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Làm mới link thất bại', 'error');
    } finally {
      setRotatingIcal(false);
    }
  };

  const handleImportIcsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      notify('File .ics vượt quá 2 MB', 'error');
      return;
    }
    setImportingIcs(true);
    try {
      const text = await file.text();
      const res = await api.importEventsIcs({ ics_text: text, remind_enabled: true });
      const d = res.data;
      notify(
        `Đã nhập file ${file.name}: thêm ${d.created}, cập nhật ${d.updated}, bỏ qua ${d.skipped_duplicate + d.skipped_finmark + d.skipped_past}`,
      );
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Nhập file .ics thất bại', 'error');
    } finally {
      setImportingIcs(false);
    }
  };

  const handleSyncExternalUrl = async (useSaved = false) => {
    const urlToSend = useSaved ? undefined : extUrlInput.trim();
    if (!useSaved && !urlToSend) {
      notify('Vui lòng dán đường dẫn bí mật iCal (.ics) từ Google Calendar', 'error');
      return;
    }
    setSyncingExtIcs(true);
    try {
      const res = await api.syncExternalEventsIcs(urlToSend);
      setExtUrlInput('');
      notify(`Đồng bộ thành công: ${res.data.status_text}`);
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Đồng bộ lịch thất bại', 'error');
    } finally {
      setSyncingExtIcs(false);
    }
  };

  const handleClearExternalUrl = async () => {
    if (!window.confirm('Gỡ đường dẫn đồng bộ lịch ngoài? Các sự kiện đã nhập vẫn được giữ nguyên.')) return;
    setSyncingExtIcs(true);
    try {
      await api.clearExternalEventsIcs();
      notify('Đã gỡ đường dẫn đồng bộ lịch ngoài');
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gỡ liên kết thất bại', 'error');
    } finally {
      setSyncingExtIcs(false);
    }
  };

  const handleSaveIcalExportCfg = async () => {
    setSavingIcalCfg(true);
    try {
      await api.updateSettings({
        events_ical_name: icalName.trim(),
        events_ical_timezone: icalTz,
        events_ical_years_ahead: Math.min(10, Math.max(1, Number(icalYears) || 5)),
        events_ical_include_imported: icalIncludeImported,
      });
      notify('Đã lưu cấu hình xuất lịch .ics');
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu cấu hình lịch thất bại', 'error');
    } finally {
      setSavingIcalCfg(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Content-First Compact Toolbar */}
      <div className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {/* Row 1: Search + Add */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="search"
            className="input"
            style={{ flex: 1, minWidth: 0, padding: '7px 10px', fontSize: '13px' }}
            placeholder="Tìm sự kiện, địa điểm, ghi chú..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ whiteSpace: 'nowrap', flexShrink: 0, padding: '7px 11px' }}
            onClick={() => openCreate()}
          >
            <Plus size={14} />
            <span>Thêm</span>
          </button>
        </div>

        {/* Row 2: Range + Type + Sync/Remind Toggles */}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              padding: 2,
              borderRadius: 8,
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {(['30', '90', 'all'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRangeFilter(r)}
                style={{
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px 8px',
                  borderRadius: 6,
                  fontSize: '12px',
                  fontWeight: rangeFilter === r ? 700 : 500,
                  background: rangeFilter === r ? 'var(--accent, #059669)' : 'transparent',
                  color: rangeFilter === r ? '#fff' : 'var(--ink-secondary)',
                  whiteSpace: 'nowrap',
                }}
              >
                {r === 'all' ? 'Tất cả' : `${r}d`}
              </button>
            ))}
          </div>

          <select
            className="select"
            style={{ flex: '1 1 115px', minWidth: 105, padding: '5px 8px', fontSize: '12.5px' }}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | SocialEventType)}
          >
            <option value="all">Mọi loại</option>
            {SOCIAL_EVENT_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          <div style={{ display: 'inline-flex', gap: 5, marginLeft: 'auto' }}>
            <button
              type="button"
              className={`btn btn-sm ${syncPanelOpen ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '5px 8px', fontSize: '12px', whiteSpace: 'nowrap', gap: 5 }}
              onClick={() => {
                setSyncPanelOpen((v) => !v);
                setReminderPanelOpen(false);
              }}
              title="Đồng bộ Google Calendar / Samsung Calendar (.ics)"
            >
              <Link2 size={13} />
              <span>Sync</span>
              {reminderSettings.external_ical_configured && !syncPanelOpen && (
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
              )}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${reminderPanelOpen ? 'btn-primary' : 'btn-secondary'}`}
              style={{ padding: '5px 8px', fontSize: '12px', whiteSpace: 'nowrap', gap: 5 }}
              onClick={() => {
                setReminderPanelOpen((v) => !v);
                setSyncPanelOpen(false);
              }}
              title="Cấu hình nhắc Telegram"
            >
              <Bell size={13} />
              <span>Nhắc</span>
              {remEnabled && !reminderPanelOpen && (
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Telegram Reminder Drawer */}
      {reminderPanelOpen && (
        <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '13px' }}>
              <Bell size={14} />
              Nhắc Telegram Giỗ / Tết / Sinh nhật
            </span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '12.5px', cursor: 'pointer' }}>
              <input type="checkbox" checked={remEnabled} onChange={(e) => setRemEnabled(e.target.checked)} />
              <span>Bật nhắc</span>
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="time"
              className="input mono"
              style={{ width: 112, padding: '6px 8px', fontSize: '13px' }}
              value={remTime}
              onChange={(e) => setRemTime(e.target.value)}
            />
            <button type="button" className="btn btn-primary btn-sm" disabled={savingRem} onClick={() => void handleSaveReminderCfg()}>
              {savingRem ? 'Đang lưu...' : 'Lưu'}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={testingRem} onClick={() => void handleTestTelegram()}>
              <Send size={13} />
              <span>{testingRem ? 'Đang gửi...' : 'Gửi thử'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Collapsible 2-Way Google & Samsung Calendar (.ics) Sync Drawer */}
      {syncPanelOpen && (
        <div
          className="card"
          style={{
            padding: 12,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 10,
          }}
        >
          {/* Export: Finmark -> Google/Samsung */}
          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <div style={{ fontSize: '13px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Download size={13} style={{ color: 'var(--accent, #059669)' }} />
                <span>Xuất lịch (.ics)</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ fontSize: '11.5px', padding: '2px 6px' }}
                onClick={() => setShowExportCfg((v) => !v)}
              >
                {showExportCfg ? 'Ẩn' : 'Tên & Múi giờ'}
              </button>
            </div>
            <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
              Quy đổi lịch Âm <strong>{icalYears || 5} năm</strong> · Múi giờ <strong>{icalTz}</strong>
              {' · '}
              <span style={{ color: icalIncludeImported ? '#b45309' : '#059669' }}>
                {icalIncludeImported ? 'Xuất cả sự kiện lịch ngoài' : 'Chống trùng 2 chiều'}
              </span>
            </div>
            {showExportCfg && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: '8px',
                  borderRadius: 8,
                  background: 'var(--surface)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <input
                  type="text"
                  className="input"
                  style={{ fontSize: '12.5px', padding: '5px 8px' }}
                  placeholder="Tên lịch (vd: Gia đình · Giỗ Tết)"
                  value={icalName}
                  onChange={(e) => setIcalName(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <select
                    className="select"
                    style={{ flex: 1, minWidth: 0, fontSize: '12px', padding: '5px 6px' }}
                    value={icalTz}
                    onChange={(e) => setIcalTz(e.target.value)}
                  >
                    {ICS_TIMEZONE_PRESETS.map((tz) => (
                      <option key={tz.id} value={tz.id}>{tz.label}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    className="input mono"
                    style={{ width: 54, fontSize: '12px', padding: '5px 6px' }}
                    value={icalYears}
                    onChange={(e) => setIcalYears(e.target.value)}
                    title="Số năm bung sẵn lịch Âm"
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={savingIcalCfg}
                    onClick={() => void handleSaveIcalExportCfg()}
                  >
                    {savingIcalCfg ? '...' : 'Lưu'}
                  </button>
                </div>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: '11.5px', color: 'var(--ink-secondary)', cursor: 'pointer', marginTop: 2 }}>
                  <input
                    type="checkbox"
                    style={{ marginTop: 2 }}
                    checked={icalIncludeImported}
                    onChange={(e) => setIcalIncludeImported(e.target.checked)}
                  />
                  <span>
                    Xuất kèm cả sự kiện đã nhập từ Google / .ics <em>(nên tắt khi đồng bộ 2 chiều cùng 1 tài khoản để không hiện 2 dòng)</em>
                  </span>
                </label>
              </div>
            )}
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <a href={api.exportEventsIcsUrl()} className="btn btn-secondary btn-sm" style={{ flex: 1, justifyContent: 'center' }}>
                <Download size={13} />
                <span>Tải .ics</span>
              </a>
              <button type="button" className="btn btn-primary btn-sm" style={{ flex: 1, justifyContent: 'center' }} onClick={() => void handleCopyIcalUrl()}>
                <Copy size={13} />
                <span>Copy link</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '6px 8px', flexShrink: 0 }}
                disabled={rotatingIcal}
                onClick={() => void handleRotateIcalToken()}
                title="Đổi token bảo mật link lịch"
              >
                <RefreshCw size={13} />
              </button>
            </div>
          </div>

          {/* Import: Google/Samsung -> Finmark */}
          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <div style={{ fontSize: '13px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Upload size={13} style={{ color: '#059669' }} />
                <span>Nhập từ Google / Samsung</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ fontSize: '11.5px', padding: '2px 6px' }}
                onClick={() => setShowIcalHelp((v) => !v)}
              >
                {showIcalHelp ? 'Ẩn' : 'Hướng dẫn'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".ics,text/calendar"
                style={{ display: 'none' }}
                onChange={(e) => void handleImportIcsFile(e)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ whiteSpace: 'nowrap' }}
                disabled={importingIcs}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={13} />
                <span>{importingIcs ? 'Đang nhập...' : 'Tải file .ics lên'}</span>
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="url"
                className="input"
                style={{ flex: 1, minWidth: 0, fontSize: '12px', padding: '6px 8px' }}
                placeholder={
                  reminderSettings.external_ical_configured
                    ? `Đã nối: ${reminderSettings.external_ical_url_masked || 'Google iCal'}`
                    : 'Dán địa chỉ bí mật iCal...'
                }
                value={extUrlInput}
                onChange={(e) => setExtUrlInput(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                disabled={syncingExtIcs || (!extUrlInput.trim() && !reminderSettings.external_ical_configured)}
                onClick={() => void handleSyncExternalUrl(!extUrlInput.trim())}
              >
                <Link2 size={13} />
                <span>{syncingExtIcs ? '...' : extUrlInput.trim() ? 'Lưu' : 'Đồng bộ'}</span>
              </button>
              {reminderSettings.external_ical_configured && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ padding: '6px 8px', flexShrink: 0 }}
                  disabled={syncingExtIcs}
                  onClick={() => void handleClearExternalUrl()}
                  title="Gỡ link đồng bộ lịch ngoài"
                >
                  <Unlink size={13} />
                </button>
              )}
            </div>

            {reminderSettings.external_ical_last_sync_at && (
              <div style={{ fontSize: '11px', color: '#059669' }}>
                ✓ {new Date(reminderSettings.external_ical_last_sync_at).toLocaleString('vi-VN')}
                {reminderSettings.external_ical_last_sync_status ? ` · ${reminderSettings.external_ical_last_sync_status}` : ''}
              </div>
            )}

            {showIcalHelp && (
              <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)', background: 'var(--surface)', padding: '7px 9px', borderRadius: 8, lineHeight: 1.5 }}>
                <div><strong>Google Calendar (web máy tính):</strong> Cài đặt → chọn tên lịch → <em>Tích hợp lịch</em> → copy <strong>Địa chỉ bí mật ở định dạng iCal</strong>.</div>
                <div style={{ marginTop: 3 }}><strong>Samsung Calendar:</strong> Menu → <em>Quản lý lịch → Xuất</em> file <code>.ics</code> rồi bấm <em>Tải file .ics lên</em>.</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Result count line */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: 'var(--ink-muted)', padding: '0 2px' }}>
        <span>
          Hiển thị <strong style={{ color: 'var(--ink-primary)' }}>{filtered.length}</strong> sự kiện
        </span>
        {(searchQuery.trim() || typeFilter !== 'all' || rangeFilter !== 'all') && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ fontSize: '11.5px', padding: '1px 6px' }}
            onClick={() => {
              setSearchQuery('');
              setTypeFilter('all');
              setRangeFilter('all');
            }}
          >
            Xoá lọc
          </button>
        )}
      </div>

      {/* Event Cards */}
      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--ink-secondary)', fontSize: '13.5px' }}>
          <CalendarDays size={24} style={{ opacity: 0.45, marginBottom: 8 }} />
          <div>Chưa có sự kiện nào phù hợp.</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 12 }}>
          {filtered.map((ev) => {
            const cdLabel =
              ev.days_until === null
                ? '—'
                : ev.days_until === 0
                  ? 'Hôm nay'
                  : ev.days_until === 1
                    ? 'Ngày mai'
                    : ev.days_until > 0
                      ? `Còn ${ev.days_until} ngày`
                      : `Đã qua ${Math.abs(ev.days_until)} ngày`;
            return (
              <div
                key={ev.id}
                className="card"
                style={{
                  padding: 14,
                  borderLeft: `4px solid ${SOCIAL_EVENT_TYPE_COLORS[ev.event_type]}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '14.5px', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>{ev.title}</span>
                      {ev.external_source && (
                        <span
                          className="badge"
                          style={{ fontSize: '10px', padding: '1px 6px', background: 'rgba(14,165,233,0.12)', color: '#0369a1' }}
                        >
                          {ev.external_source === 'google_ics_url' ? 'Google iCal' : 'File .ics'}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: 2 }}>
                      {SOCIAL_EVENT_TYPE_LABELS[ev.event_type]} · {EVENT_RECURRENCE_LABELS[ev.recurrence]}
                    </div>
                  </div>
                  <span
                    className={`badge ${
                      ev.days_until !== null && ev.days_until >= 0 && ev.days_until <= 1
                        ? 'badge-danger'
                        : ev.days_until !== null && ev.days_until >= 0 && ev.days_until <= 7
                          ? 'badge-warn'
                          : ''
                    }`}
                    style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  >
                    {cdLabel}
                  </span>
                </div>

                <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                  📅 <strong>{ev.next_solar_date ? formatSolarVi(ev.next_solar_date) : '—'}</strong>
                  {ev.next_lunar_label ? ` · ${ev.next_lunar_label}` : ''}
                  {ev.years_elapsed && ev.years_elapsed > 0 ? ` · Lần thứ ${ev.years_elapsed}` : ''}
                </div>
                {ev.clamped_note && (
                  <div style={{ fontSize: '11.5px', color: '#b45309' }}>ℹ️ {ev.clamped_note}</div>
                )}
                {ev.location && <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>📍 {ev.location}</div>}

                {(ev.is_host_event || ev.gift_count > 0) && (
                  <div style={{ padding: 8, borderRadius: 10, background: 'var(--surface-elevated)', fontSize: '12px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <div>
                      <span style={{ color: 'var(--ink-muted)' }}>Tiền mừng nhận ({ev.received_count}):</span>{' '}
                      <strong className="mono">{formatVND(ev.received_total_vnd)}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--ink-muted)' }}>Chi phí tổ chức:</span>{' '}
                      <strong className="mono">{formatVND(ev.event_cost_vnd)}</strong>
                    </div>
                    <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--border-subtle)', paddingTop: 4 }}>
                      <span style={{ color: 'var(--ink-muted)' }}>TM:</span> {formatVND(ev.received_cash_vnd)}
                      {' · '}<span style={{ color: 'var(--ink-muted)' }}>CK:</span> {formatVND(ev.received_transfer_vnd)}
                      {' · '}<span style={{ color: 'var(--ink-muted)' }}>Vàng/NT:</span> {formatVND(ev.received_precious_vnd)}
                      {ev.is_host_event && (
                        <>
                          {' · '}<strong style={{ color: ev.net_after_cost_vnd >= 0 ? '#059669' : '#dc2626' }}>
                            Còn dư sau chi: {formatVND(ev.net_after_cost_vnd)}
                          </strong>
                        </>
                      )}
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: 2 }}>
                  <div>
                    {(ev.is_host_event || ['wedding', 'funeral', 'housewarming', 'baby', 'longevity', 'death_anniversary'].includes(ev.event_type)) && (
                      <button type="button" className="btn btn-secondary btn-sm" style={{ padding: '4px 9px', fontSize: '12px' }} onClick={() => onOpenBatchForEvent(ev)}>
                        <Zap size={12} />
                        <span>Kiểm phong bì</span>
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}>
                    {(() => {
                      const gcalUrl = buildGoogleCalendarEventUrl(ev);
                      return gcalUrl ? (
                        <a
                          href={gcalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '5px 7px' }}
                          title="Thêm nhanh sự kiện này vào Google Calendar"
                        >
                          <CalendarPlus size={14} />
                        </a>
                      ) : null;
                    })()}
                    <button type="button" className="btn btn-ghost btn-sm" style={{ padding: '5px 7px' }} onClick={() => openEdit(ev)} title="Chỉnh sửa">
                      <Pencil size={14} />
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ padding: '5px 7px' }} onClick={() => void handleDelete(ev)} title="Xoá">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create/Edit Event Modal */}
      {modalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !busy && closeModal()}>
          <div className="modal-card" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>{editing ? 'Chỉnh sửa sự kiện' : 'Thêm sự kiện / Giỗ Tết / Sinh nhật'}</strong>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeModal}>Đóng</button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="field">
                <span className="field-label">Tên sự kiện *</span>
                <input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Giỗ cụ nội, Sinh nhật mẹ, Đám cưới..." />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label className="field">
                  <span className="field-label">Loại sự kiện</span>
                  <select className="select" value={eventType} onChange={(e) => setEventType(e.target.value as SocialEventType)}>
                    {SOCIAL_EVENT_TYPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Chu kỳ lặp lại</span>
                  <select className="select" value={recurrence} onChange={(e) => setRecurrence(e.target.value as EventRecurrenceKind)}>
                    {(Object.keys(EVENT_RECURRENCE_LABELS) as EventRecurrenceKind[]).map((k) => (
                      <option key={k} value={k}>{EVENT_RECURRENCE_LABELS[k]}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className={`btn btn-sm ${calType === 'lunar' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setCalType('lunar')}>
                  Nhập theo Âm lịch
                </button>
                <button type="button" className={`btn btn-sm ${calType === 'solar' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setCalType('solar')}>
                  Nhập theo Dương lịch
                </button>
              </div>

              {calType === 'lunar' ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input type="number" min={1} max={30} className="input mono" style={{ width: 78 }} value={lunarDay} onChange={(e) => setLunarDay(e.target.value)} placeholder="Ngày" />
                  <input type="number" min={1} max={12} className="input mono" style={{ width: 78 }} value={lunarMonth} onChange={(e) => setLunarMonth(e.target.value)} placeholder="Tháng" />
                  <input type="number" min={1900} max={2100} className="input mono" style={{ width: 96 }} value={lunarYear} onChange={(e) => setLunarYear(e.target.value)} placeholder="Năm gốc" />
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '12.5px' }}>
                    <input type="checkbox" checked={lunarLeap} onChange={(e) => setLunarLeap(e.target.checked)} />
                    <span>Tháng nhuận</span>
                  </label>
                </div>
              ) : (
                <input type="date" className="input" value={solarDate} onChange={(e) => setSolarDate(e.target.value)} />
              )}
              <div style={{ fontSize: '12px', color: 'var(--accent, #0f766e)' }}>{previewDateText}</div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12.5px', fontWeight: 600 }}>
                  <input type="checkbox" checked={remindOn} onChange={(e) => setRemindOn(e.target.checked)} />
                  <span>Nhắc lịch qua Telegram trước ngày diễn ra</span>
                </label>
                {remindOn && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {REMIND_MILESTONES.map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`btn btn-sm ${remindDays.includes(d) ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => toggleMilestone(d)}
                      >
                        {d === 0 ? 'Đúng ngày' : `Trước ${d} ngày`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-elevated)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12.5px', fontWeight: 600 }}>
                  <input type="checkbox" checked={isHost} onChange={(e) => setIsHost(e.target.checked)} />
                  <span>Nhà mình tổ chức (mở tiệc, nhận phong bì mừng)</span>
                </label>
                {isHost && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label className="field">
                      <span className="field-label">Chi phí tổ chức (VNĐ)</span>
                      <input type="number" min={0} className="input mono" value={eventCost} onChange={(e) => setEventCost(e.target.value)} />
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12px', alignSelf: 'end', paddingBottom: 8 }}>
                      <input type="checkbox" checked={excludeReport} onChange={(e) => setExcludeReport(e.target.checked)} />
                      <span>Ẩn tiền mừng khỏi thu nhập tháng</span>
                    </label>
                  </div>
                )}
              </div>

              <label className="field">
                <span className="field-label">Địa điểm</span>
                <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Tuỳ chọn" />
              </label>
              <label className="field">
                <span className="field-label">Ghi chú</span>
                <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>

              <div className="modal-footer" style={{ padding: 0, marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={busy}>Huỷ</button>
                <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu sự kiện'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
