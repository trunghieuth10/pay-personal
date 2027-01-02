import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, CalendarHeart, Download, Gift, Upload, Users } from 'lucide-react';
import { formatVND } from '../../shared/vietqr';
import type {
  BankAccountRecord,
  EventContactRecord,
  EventsOverviewResponse,
  GiftDirection,
  PersonalEventSummary,
  WalletSummary,
} from '../../shared/types';
import { api } from '../api';
import { EventContactsPanel } from '../components/events/EventContactsPanel';
import { LunarCalendarPanel } from '../components/events/LunarCalendarPanel';
import { PersonalEventsPanel } from '../components/events/PersonalEventsPanel';
import { SocialGiftsPanel } from '../components/events/SocialGiftsPanel';
import { useToast } from '../components/Toast';

type EventsSubTab = 'calendar' | 'events' | 'gifts' | 'contacts';

interface EventsCalendarViewProps {
  refreshTrigger?: number;
  onInspectTransaction?: (id: number) => void;
  onDataChanged?: () => void;
}

export function EventsCalendarView({
  refreshTrigger = 0,
  onInspectTransaction,
  onDataChanged,
}: EventsCalendarViewProps) {
  const { notify } = useToast();
  const [subTab, setSubTab] = useState<EventsSubTab>('calendar');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<EventsOverviewResponse | null>(null);
  const [wallets, setWallets] = useState<WalletSummary[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRecord[]>([]);

  // Cross-panel triggers
  const [quickEventDate, setQuickEventDate] = useState<string | null>(null);
  const [editingEventTrigger, setEditingEventTrigger] = useState<PersonalEventSummary | null>(null);
  const [quickGiftDate, setQuickGiftDate] = useState<string | null>(null);
  const [presetGiftContact, setPresetGiftContact] = useState<{ contact: EventContactRecord; direction: GiftDirection } | null>(null);
  const [batchEventTrigger, setBatchEventTrigger] = useState<PersonalEventSummary | null>(null);
  const [dataImportOpen, setDataImportOpen] = useState(false);
  const [dataImportMode, setDataImportMode] = useState<'merge' | 'replace'>('merge');
  const [incContacts, setIncContacts] = useState(true);
  const [incEvents, setIncEvents] = useState(true);
  const [incGifts, setIncGifts] = useState(true);
  const [dataImporting, setDataImporting] = useState(false);
  const [csvEventTitle, setCsvEventTitle] = useState('Đám cưới');
  const [csvEventDate, setCsvEventDate] = useState('');
  const dataFileRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, wRes, bRes] = await Promise.all([
        api.getEventsOverview(),
        api.listWallets().catch(() => null),
        api.listBankAccounts().catch(() => null),
      ]);
      setOverview(ovRes.data);
      setWallets(wRes?.data?.wallets || []);
      setBankAccounts(bRes?.data || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được dữ liệu Sự kiện & Hiếu Hỉ', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshTrigger]);

  const handleChanged = async () => {
    await loadAll();
    onDataChanged?.();
  };

  const clearTriggers = () => {
    setQuickEventDate(null);
    setEditingEventTrigger(null);
    setQuickGiftDate(null);
    setPresetGiftContact(null);
    setBatchEventTrigger(null);
  };

  const stats = overview?.stats;

  const activeEventCount = overview ? overview.events.filter((e) => !e.is_archived).length : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Compact KPI Header (2x2 mobile, 4x1 desktop) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 8,
        }}
      >
        <div
          className="card"
          style={{
            padding: '10px 12px',
            borderLeft: '3px solid #6366f1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            minWidth: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              30 ngày tới
            </div>
            <div className="mono" style={{ fontSize: '19px', fontWeight: 800, lineHeight: 1.25 }}>
              {stats?.upcoming_30d_count ?? 0}
            </div>
          </div>
          <div style={{ width: 30, height: 30, borderRadius: 9, background: 'rgba(99,102,241,0.12)', color: '#6366f1', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <CalendarHeart size={15} />
          </div>
        </div>
        <div
          className="card"
          style={{
            padding: '10px 12px',
            borderLeft: '3px solid #f59e0b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            minWidth: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Chờ đáp lễ
            </div>
            <div className="mono" style={{ fontSize: '19px', fontWeight: 800, color: '#b45309', lineHeight: 1.25 }}>
              {stats?.waiting_us_count ?? 0} <span style={{ fontSize: '11.5px', fontWeight: 600 }}>hộ</span>
            </div>
          </div>
          <div style={{ width: 30, height: 30, borderRadius: 9, background: 'rgba(245,158,11,0.14)', color: '#b45309', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Users size={15} />
          </div>
        </div>
        <div
          className="card"
          style={{
            padding: '10px 12px',
            borderLeft: '3px solid #64748b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            minWidth: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Đã đi
            </div>
            <div className="mono" style={{ fontSize: '15.5px', fontWeight: 800, lineHeight: 1.35, overflowWrap: 'anywhere' }}>
              {formatVND(stats?.total_given_estimated_vnd ?? 0)}
            </div>
          </div>
          <div style={{ width: 30, height: 30, borderRadius: 9, background: 'rgba(100,116,139,0.12)', color: 'var(--ink-secondary)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Gift size={15} />
          </div>
        </div>
        <div
          className="card"
          style={{
            padding: '10px 12px',
            borderLeft: '3px solid #059669',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            minWidth: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Đã nhận
            </div>
            <div className="mono" style={{ fontSize: '15.5px', fontWeight: 800, color: '#059669', lineHeight: 1.35, overflowWrap: 'anywhere' }}>
              {formatVND(stats?.total_received_estimated_vnd ?? 0)}
            </div>
          </div>
          <div style={{ width: 30, height: 30, borderRadius: 9, background: 'rgba(5,150,105,0.12)', color: '#059669', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Gift size={15} />
          </div>
        </div>
      </div>

      {/* Single-Row 4-Tab Bar (fits 100% on mobile without clipping) */}
      <div
        role="tablist"
        aria-label="Hiếu Hỉ, Sự kiện & Lịch Âm Dương"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 4,
          padding: 4,
          borderRadius: 12,
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        {(
          [
            { id: 'calendar', label: 'Lịch', icon: CalendarDays, count: null },
            { id: 'events', label: 'Sự kiện', icon: CalendarHeart, count: overview ? activeEventCount : null },
            { id: 'gifts', label: 'Hiếu Hỉ', icon: Gift, count: overview ? overview.gifts.length : null },
            { id: 'contacts', label: 'Danh bạ', icon: Users, count: overview ? overview.contacts.length : null },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              style={{
                display: 'inline-flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                padding: '7px 4px',
                borderRadius: 9,
                border: 'none',
                cursor: 'pointer',
                fontSize: '12.5px',
                fontWeight: active ? 700 : 600,
                background: active ? 'var(--surface, #fff)' : 'transparent',
                color: active ? 'var(--accent, #059669)' : 'var(--ink-secondary)',
                boxShadow: active ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                transition: 'background 0.15s ease, color 0.15s ease',
              }}
            >
              <Icon size={13} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{tab.label}</span>
              {tab.count !== null && tab.count > 0 && (
                <span
                  className="mono"
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '0 4px',
                    borderRadius: 999,
                    background: active ? 'rgba(5,150,105,0.12)' : 'rgba(100,116,139,0.14)',
                    color: active ? 'var(--accent, #059669)' : 'var(--ink-muted)',
                    flexShrink: 0,
                  }}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {!overview && loading ? (
        <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-secondary)' }}>
          Đang tải Lịch Âm Dương &amp; Sổ Hiếu Hỉ...
        </div>
      ) : overview ? (
        <>
          {subTab === 'calendar' && (
            <LunarCalendarPanel
              events={overview.events}
              gifts={overview.gifts}
              onQuickAddEvent={(iso) => {
                setEditingEventTrigger(null);
                setQuickEventDate(iso);
                setSubTab('events');
              }}
              onQuickAddGift={(iso) => {
                setPresetGiftContact(null);
                setBatchEventTrigger(null);
                setQuickGiftDate(iso);
                setSubTab('gifts');
              }}
              onEditEvent={(ev) => {
                setQuickEventDate(null);
                setEditingEventTrigger(ev);
                setSubTab('events');
              }}
            />
          )}

          {subTab === 'events' && (
            <PersonalEventsPanel
              key={`ev-${quickEventDate || ''}-${editingEventTrigger?.id || ''}`}
              events={overview.events}
              reminderSettings={overview.reminder_settings}
              initialCreateSolarDate={quickEventDate}
              editingExternalEvent={editingEventTrigger}
              onClearExternalTrigger={clearTriggers}
              onChanged={handleChanged}
              onOpenBatchForEvent={(ev) => {
                setBatchEventTrigger(ev);
                setSubTab('gifts');
              }}
              notify={notify}
            />
          )}

          {subTab === 'gifts' && (
            <SocialGiftsPanel
              key={`gf-${quickGiftDate || ''}-${presetGiftContact?.contact.id || ''}-${batchEventTrigger?.id || ''}`}
              contacts={overview.contacts}
              events={overview.events}
              gifts={overview.gifts}
              quotes={overview.quotes}
              wallets={wallets}
              bankAccounts={bankAccounts}
              externalCreateDate={quickGiftDate}
              externalPresetContact={presetGiftContact}
              externalBatchEvent={batchEventTrigger}
              onClearExternalTrigger={clearTriggers}
              onChanged={handleChanged}
              onInspectTransaction={onInspectTransaction}
              notify={notify}
            />
          )}

          {subTab === 'contacts' && (
            <EventContactsPanel
              contacts={overview.contacts}
              gifts={overview.gifts}
              onChanged={handleChanged}
              onQuickGiftForContact={(contact, dir) => {
                setPresetGiftContact({ contact, direction: dir });
                setSubTab('gifts');
              }}
              notify={notify}
            />
          )}

          {/* Compact Export / Import Footer Bar */}
          <div className="card" style={{ padding: '10px 12px', marginBottom: 44, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-secondary)' }}>
              Sao lưu &amp; Nhập dữ liệu Hiếu Hỉ
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
                gap: 6,
              }}
            >
              <a href={api.exportEventsBundleUrl()} className="btn btn-secondary btn-sm" style={{ padding: '6px 8px', fontSize: '12px', justifyContent: 'center', textDecoration: 'none' }} title="Xuất trọn bộ danh bạ, sự kiện và sổ hiếu hỉ (.json)">
                <Download size={13} />
                <span>Xuất JSON</span>
              </a>
              <a href={api.exportSocialGiftsCsvUrl()} className="btn btn-secondary btn-sm" style={{ padding: '6px 8px', fontSize: '12px', justifyContent: 'center', textDecoration: 'none' }} title="Xuất giao dịch / mục hiếu hỉ (.csv)">
                <Download size={13} />
                <span>CSV Hiếu Hỉ</span>
              </a>
              <a href={api.exportEventContactsCsvUrl()} className="btn btn-secondary btn-sm" style={{ padding: '6px 8px', fontSize: '12px', justifyContent: 'center', textDecoration: 'none' }} title="Xuất danh bạ đối ứng (.csv)">
                <Download size={13} />
                <span>CSV Danh bạ</span>
              </a>
              <button
                type="button"
                className={`btn btn-sm ${dataImportOpen ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '6px 8px', fontSize: '12px', justifyContent: 'center' }}
                onClick={() => setDataImportOpen((v) => !v)}
              >
                <Upload size={13} />
                <span>Nhập file</span>
              </button>
            </div>

            {dataImportOpen && (
              <div
                style={{
                  padding: 10,
                  borderRadius: 10,
                  background: 'var(--surface-elevated)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span>Chế độ:</span>
                    <select
                      className="select"
                      style={{ padding: '4px 8px', fontSize: '12px' }}
                      value={dataImportMode}
                      onChange={(e) => setDataImportMode(e.target.value === 'replace' ? 'replace' : 'merge')}
                    >
                      <option value="merge">Gộp (chống trùng)</option>
                      <option value="replace">Thay thế toàn bộ (JSON)</option>
                    </select>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input type="checkbox" checked={incContacts} onChange={(e) => setIncContacts(e.target.checked)} />
                    <span>Danh bạ</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input type="checkbox" checked={incEvents} onChange={(e) => setIncEvents(e.target.checked)} />
                    <span>Sự kiện</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input type="checkbox" checked={incGifts} onChange={(e) => setIncGifts(e.target.checked)} />
                    <span>Sổ Hiếu Hỉ</span>
                  </label>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span>Tên sự kiện (CSV Hiếu Hỉ):</span>
                    <input
                      className="input"
                      style={{ padding: '4px 8px', fontSize: '12px', width: 170 }}
                      value={csvEventTitle}
                      onChange={(e) => setCsvEventTitle(e.target.value)}
                      placeholder="VD: Đám cưới, Tân gia..."
                    />
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span>Ngày sự kiện:</span>
                    <input
                      type="date"
                      className="input"
                      style={{ padding: '4px 8px', fontSize: '12px' }}
                      value={csvEventDate}
                      onChange={(e) => setCsvEventDate(e.target.value)}
                    />
                  </label>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    ref={dataFileRef}
                    type="file"
                    accept=".json,.csv,application/json,text/csv"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (file.size > 2 * 1024 * 1024) {
                        notify('File vượt quá 2 MB', 'error');
                        return;
                      }
                      const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type.includes('csv');
                      if (
                        !isCsv &&
                        dataImportMode === 'replace' &&
                        !window.confirm('Thay thế toàn bộ danh bạ, sự kiện và sổ hiếu hỉ hiện có? (Giao dịch ví/ngân hàng & sổ vàng không bị xoá.)')
                      ) {
                        return;
                      }
                      setDataImporting(true);
                      void file
                        .text()
                        .then((content) => {
                          const headerLine =
                            content
                              .replace(/^\uFEFF/, '')
                              .split(/\r?\n/)
                              .slice(0, 6)
                              .find((l) => l.includes(',') || l.includes(';'))
                              ?.toLowerCase() || '';
                          const isGiftsCsv =
                            isCsv &&
                            (headerLine.includes('số tiền') ||
                              headerLine.includes('so tien') ||
                              headerLine.includes('amount') ||
                              headerLine.includes('khách của') ||
                              headerLine.includes('khach cua') ||
                              headerLine.includes('hình thức'));
                          const fmt = isCsv ? (isGiftsCsv ? 'gifts_csv' : 'contacts_csv') : 'json';
                          return api.importEventsBundle({
                            format: fmt,
                            content,
                            mode: isCsv ? 'merge' : dataImportMode,
                            include_contacts: incContacts,
                            include_events: incEvents,
                            include_gifts: incGifts,
                            default_event_title: isGiftsCsv ? csvEventTitle.trim() || 'Đám cưới' : undefined,
                            default_event_date: isGiftsCsv ? csvEventDate || undefined : undefined,
                            default_event_type: isGiftsCsv ? 'wedding' : undefined,
                            default_direction: isGiftsCsv ? 'received' : undefined,
                          });
                        })
                        .then(async (res) => {
                          const d = res.data;
                          notify(
                            `Đã nhập: +${d.contacts_created} danh bạ, +${d.events_created} sự kiện, +${d.gifts_created} mục hiếu hỉ (bỏ qua ${d.gifts_skipped} trùng)`,
                          );
                          setDataImportOpen(false);
                          await handleChanged();
                        })
                        .catch((err) => {
                          notify(err instanceof Error ? err.message : 'Nhập dữ liệu thất bại', 'error');
                        })
                        .finally(() => setDataImporting(false));
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={dataImporting}
                    onClick={() => dataFileRef.current?.click()}
                  >
                    <Upload size={13} />
                    <span>{dataImporting ? 'Đang nhập...' : 'Chọn file .json hoặc .csv (Danh bạ / Sổ Hiếu Hỉ)'}</span>
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDataImportOpen(false)}>
                    Đóng
                  </button>
                  <span style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
                    Đã đồng bộ với <em>Cài đặt → Sao lưu &amp; Khôi phục</em>.
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default EventsCalendarView;
