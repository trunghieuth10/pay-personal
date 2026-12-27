import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, CalendarHeart, Gift, RefreshCw, Users } from 'lucide-react';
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* KPI Header */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
          gap: 10,
        }}
      >
        <div
          className="card"
          style={{
            padding: '12px 14px',
            borderTop: '3px solid #6366f1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>Sự kiện 30 ngày tới</div>
            <div className="mono" style={{ fontSize: '22px', fontWeight: 800, marginTop: 2 }}>
              {stats?.upcoming_30d_count ?? 0}
            </div>
          </div>
          <div style={{ width: 34, height: 34, borderRadius: 10, background: 'rgba(99,102,241,0.12)', color: '#6366f1', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <CalendarHeart size={18} />
          </div>
        </div>
        <div
          className="card"
          style={{
            padding: '12px 14px',
            borderTop: '3px solid #f59e0b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div>
            <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>Chờ mình đáp lễ</div>
            <div className="mono" style={{ fontSize: '22px', fontWeight: 800, color: '#b45309', marginTop: 2 }}>
              {stats?.waiting_us_count ?? 0} <span style={{ fontSize: '13px', fontWeight: 600 }}>hộ</span>
            </div>
          </div>
          <div style={{ width: 34, height: 34, borderRadius: 10, background: 'rgba(245,158,11,0.14)', color: '#b45309', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Users size={18} />
          </div>
        </div>
        <div
          className="card"
          style={{
            padding: '12px 14px',
            borderTop: '3px solid #64748b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>Mình đã đi (quy đổi)</div>
            <div className="mono" style={{ fontSize: '17px', fontWeight: 800, marginTop: 4, overflowWrap: 'anywhere' }}>
              {formatVND(stats?.total_given_estimated_vnd ?? 0)}
            </div>
          </div>
          <div style={{ width: 34, height: 34, borderRadius: 10, background: 'rgba(100,116,139,0.12)', color: 'var(--ink-secondary)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Gift size={18} />
          </div>
        </div>
        <div
          className="card"
          style={{
            padding: '12px 14px',
            borderTop: '3px solid #059669',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>Mình đã nhận (quy đổi)</div>
            <div className="mono" style={{ fontSize: '17px', fontWeight: 800, color: '#059669', marginTop: 4, overflowWrap: 'anywhere' }}>
              {formatVND(stats?.total_received_estimated_vnd ?? 0)}
            </div>
          </div>
          <div style={{ width: 34, height: 34, borderRadius: 10, background: 'rgba(5,150,105,0.12)', color: '#059669', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Gift size={18} />
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="finance-hub-tabs" role="tablist" aria-label="Hiếu Hỉ, Sự kiện & Lịch Âm Dương">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'calendar'}
            className={subTab === 'calendar' ? 'is-active' : ''}
            onClick={() => setSubTab('calendar')}
          >
            <CalendarDays size={14} />
            <span>Lịch Âm Dương</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'events'}
            className={subTab === 'events' ? 'is-active' : ''}
            onClick={() => setSubTab('events')}
          >
            <CalendarHeart size={14} />
            <span>Sự kiện &amp; Nhắc lịch</span>
            {overview && (
              <span className="badge" style={{ marginLeft: 4, fontSize: '10.5px', padding: '1px 6px' }}>
                {overview.events.filter((e) => !e.is_archived).length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'gifts'}
            className={subTab === 'gifts' ? 'is-active' : ''}
            onClick={() => setSubTab('gifts')}
          >
            <Gift size={14} />
            <span>Sổ Hiếu Hỉ</span>
            {overview && (
              <span className="badge" style={{ marginLeft: 4, fontSize: '10.5px', padding: '1px 6px' }}>
                {overview.gifts.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'contacts'}
            className={subTab === 'contacts' ? 'is-active' : ''}
            onClick={() => setSubTab('contacts')}
          >
            <Users size={14} />
            <span>Danh bạ đối ứng</span>
            {overview && (
              <span className="badge" style={{ marginLeft: 4, fontSize: '10.5px', padding: '1px 6px' }}>
                {overview.contacts.length}
              </span>
            )}
          </button>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw size={14} />
          <span>Làm mới</span>
        </button>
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
        </>
      ) : null}
    </div>
  );
}

export default EventsCalendarView;
