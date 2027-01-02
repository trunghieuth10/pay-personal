import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, SlidersHorizontal, Trash2, Users, X } from 'lucide-react';
import { formatSolarVi } from '../../../shared/lunar-calendar';
import {
  CONTACT_STATUS_LABELS,
  CONTACT_STATUS_TONES,
  formatGiftValueShort,
  GIFT_DIRECTION_LABELS,
  GIFT_RECIPROCITY_LABELS,
  RELATION_GROUP_LABELS,
  RELATION_GROUP_OPTIONS,
  SOCIAL_EVENT_TYPE_LABELS,
} from '../../../shared/social-events';
import { matchesVietnameseSearch } from '../../../shared/text-search';
import { formatVND } from '../../../shared/vietqr';
import type {
  ContactReciprocityStatus,
  EventContactRecord,
  EventContactSummary,
  EventRelationGroup,
  SocialGiftViewRecord,
} from '../../../shared/types';
import { api } from '../../api';
import type { ToastTone } from '../Toast';

interface EventContactsPanelProps {
  contacts: EventContactSummary[];
  gifts: SocialGiftViewRecord[];
  onChanged: () => Promise<void> | void;
  onQuickGiftForContact: (contact: EventContactRecord, suggestedDirection: 'given' | 'received') => void;
  notify: (msg: string, tone?: ToastTone) => void;
}

export function EventContactsPanel({
  contacts,
  gifts,
  onChanged,
  onQuickGiftForContact,
  notify,
}: EventContactsPanelProps) {
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [groupFilter, setGroupFilter] = useState<'all' | EventRelationGroup>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ContactReciprocityStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EventContactRecord | null>(null);
  const [historyContact, setHistoryContact] = useState<EventContactSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState('');
  const [relationGroup, setRelationGroup] = useState<EventRelationGroup>('friend');
  const [householdNote, setHouseholdNote] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');

  const filtered = useMemo(() => {
    return contacts.filter((cs) => {
      if (cs.contact.is_archived) return false;
      if (groupFilter !== 'all' && cs.contact.relation_group !== groupFilter) return false;
      if (statusFilter !== 'all' && cs.status !== statusFilter) return false;
      if (
        search.trim() &&
        !matchesVietnameseSearch(
          [cs.contact.name, cs.contact.household_note, cs.contact.phone, cs.contact.address, cs.contact.note],
          search,
        )
      ) {
        return false;
      }
      return true;
    });
  }, [contacts, search, groupFilter, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setRelationGroup('friend');
    setHouseholdNote('');
    setPhone('');
    setAddress('');
    setNote('');
    setModalOpen(true);
  };

  const openEdit = (c: EventContactRecord) => {
    setEditing(c);
    setName(c.name);
    setRelationGroup(c.relation_group);
    setHouseholdNote(c.household_note);
    setPhone(c.phone);
    setAddress(c.address);
    setNote(c.note);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('Vui lòng nhập tên người / hộ gia đình', 'error');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        relation_group: relationGroup,
        household_note: householdNote.trim(),
        phone: phone.trim(),
        address: address.trim(),
        note: note.trim(),
      };
      if (editing) {
        await api.updateEventContact(editing.id, payload);
        notify('Đã cập nhật hồ sơ hộ gia đình');
      } else {
        await api.createEventContact(payload);
        notify('Đã thêm người / hộ gia đình');
      }
      setModalOpen(false);
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu thất bại', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (c: EventContactRecord) => {
    if (!window.confirm(`Xoá hồ sơ "${c.name}"? Lịch sử tiền mừng cũ vẫn được giữ lại.`)) return;
    try {
      await api.deleteEventContact(c.id);
      notify('Đã xoá hồ sơ');
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá thất bại', 'error');
    }
  };

  const historyGifts = useMemo(() => {
    if (!historyContact) return [];
    return gifts
      .filter((g) => g.contact_id === historyContact.contact.id)
      .sort((a, b) => b.gift_date.localeCompare(a.gift_date));
  }, [historyContact, gifts]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {(() => {
        const advCount = (groupFilter !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0);
        const hasAny = Boolean(search.trim() || advCount > 0);
        return (
          <div className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <div className="input-with-action" style={{ flex: 1, minWidth: 0 }}>
                <Search size={14} className="input-leading-icon" aria-hidden="true" />
                <input
                  type="search"
                  className="input"
                  style={{ paddingLeft: 32, height: 36 }}
                  placeholder="Tìm tên, hộ gia đình, SĐT..."
                  aria-label="Tìm danh bạ Hiếu Hỉ"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button
                type="button"
                className={`btn btn-sm ${showFilters || advCount > 0 ? 'btn-primary' : 'btn-secondary'}`}
                style={{ height: 36, flexShrink: 0, padding: '0 10px' }}
                aria-expanded={showFilters}
                onClick={() => setShowFilters((v) => !v)}
              >
                <SlidersHorizontal size={13} aria-hidden="true" />
                <span>Lọc{advCount > 0 ? ` (${advCount})` : ''}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ height: 36, flexShrink: 0, padding: '0 10px' }}
                onClick={openCreate}
              >
                <Plus size={14} aria-hidden="true" />
                <span>Thêm</span>
              </button>
            </div>

            {showFilters && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))',
                  gap: 8,
                  paddingTop: 8,
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <select
                  className="select"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value as 'all' | EventRelationGroup)}
                >
                  <option value="all">Tất cả quan hệ</option>
                  {RELATION_GROUP_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                <select
                  className="select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | ContactReciprocityStatus)}
                >
                  <option value="all">Mọi trạng thái đối ứng</option>
                  <option value="waiting_us">Chờ mình đáp lễ</option>
                  <option value="waiting_them">Mình đã đi trước</option>
                  <option value="balanced">Đã đi lại</option>
                  <option value="one_way">Một chiều</option>
                </select>
                {hasAny && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setSearch('');
                      setGroupFilter('all');
                      setStatusFilter('all');
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                    <span>Xoá lọc</span>
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--ink-secondary)', fontSize: '13.5px' }}>
          <Users size={24} style={{ opacity: 0.45, marginBottom: 8 }} />
          <div>Chưa có hồ sơ người / hộ gia đình phù hợp bộ lọc.</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 12 }}>
          {filtered.map((cs) => {
            const tone = CONTACT_STATUS_TONES[cs.status];
            return (
              <div key={cs.contact.id} className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '14.5px' }}>{cs.contact.name}</div>
                    <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                      {RELATION_GROUP_LABELS[cs.contact.relation_group]}
                      {cs.contact.household_note ? ` · ${cs.contact.household_note}` : ''}
                    </div>
                  </div>
                  <span
                    className={`badge ${tone === 'warn' ? 'badge-warn' : tone === 'success' ? 'badge-success' : ''}`}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    {CONTACT_STATUS_LABELS[cs.status]}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: '12.5px', padding: 8, borderRadius: 10, background: 'var(--surface-elevated)' }}>
                  <div>
                    <div style={{ color: 'var(--ink-muted)', fontSize: '11.5px' }}>Mình đã đi ({cs.given_count})</div>
                    <strong className="mono">{formatVND(cs.given_estimated_vnd)}</strong>
                  </div>
                  <div>
                    <div style={{ color: 'var(--ink-muted)', fontSize: '11.5px' }}>Mình đã nhận ({cs.received_count})</div>
                    <strong className="mono">{formatVND(cs.received_estimated_vnd)}</strong>
                  </div>
                </div>

                {cs.open_received_initial_count > 0 && (
                  <div style={{ fontSize: '12px', color: '#b45309' }}>
                    Họ đã mừng trước <strong>{cs.open_received_initial_count}</strong> dịp chưa có dịp đáp lễ.
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onQuickGiftForContact(cs.contact, cs.status === 'waiting_us' ? 'given' : 'received')}
                  >
                    + Ghi Hiếu Hỉ
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHistoryContact(cs)}>
                    Lịch sử
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" aria-label="Sửa" onClick={() => openEdit(cs.contact)}>
                    <Pencil size={14} />
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" aria-label="Xoá" onClick={() => void handleDelete(cs.contact)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !busy && setModalOpen(false)}>
          <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>{editing ? 'Sửa hồ sơ người / hộ gia đình' : 'Thêm người / hộ gia đình'}</strong>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModalOpen(false)}>Đóng</button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="field">
                <span className="field-label">Tên gọi / Chủ hộ *</span>
                <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Anh Nam (ĐH Bách Khoa)" />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label className="field">
                  <span className="field-label">Nhóm quan hệ</span>
                  <select className="select" value={relationGroup} onChange={(e) => setRelationGroup(e.target.value as EventRelationGroup)}>
                    {RELATION_GROUP_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Số điện thoại</span>
                  <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xx..." />
                </label>
              </div>
              <label className="field">
                <span className="field-label">Ghi chú nhận diện hộ gia đình (tránh trùng tên)</span>
                <input className="input" value={householdNote} onChange={(e) => setHouseholdNote(e.target.value)} placeholder="VD: Chồng chị Lan, nhà ngõ 12" />
              </label>
              <label className="field">
                <span className="field-label">Địa chỉ</span>
                <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Tuỳ chọn" />
              </label>
              <label className="field">
                <span className="field-label">Ghi chú thêm</span>
                <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="modal-footer" style={{ padding: 0, marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)} disabled={busy}>Huỷ</button>
                <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu hồ sơ'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {historyContact && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setHistoryContact(null)}>
          <div className="modal-card" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>Lịch sử đối ứng · {historyContact.contact.name}</strong>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHistoryContact(null)}>Đóng</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                {RELATION_GROUP_LABELS[historyContact.contact.relation_group]}
                {historyContact.contact.household_note ? ` · ${historyContact.contact.household_note}` : ''}
                {' · '}Trạng thái: <strong>{CONTACT_STATUS_LABELS[historyContact.status]}</strong>
              </div>
              {historyGifts.length === 0 ? (
                <div style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>Chưa có lịch sử đi lại nào.</div>
              ) : (
                historyGifts.map((g) => (
                  <div key={g.id} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--border-subtle)', fontSize: '12.5px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{GIFT_DIRECTION_LABELS[g.direction]} · {g.event_title || SOCIAL_EVENT_TYPE_LABELS[g.event_type]}</strong>
                      <strong className="mono">{formatGiftValueShort(g)}</strong>
                    </div>
                    <div style={{ color: 'var(--ink-muted)', marginTop: 3 }}>
                      {formatSolarVi(g.gift_date)} ({g.lunar_date_label}) · {GIFT_RECIPROCITY_LABELS[g.reciprocity_type]}
                      {g.asset_revalued ? ` · Quy đổi hiện tại: ${formatVND(g.current_estimated_vnd)}` : ''}
                    </div>
                    {g.base_return_vnd !== null && g.extra_topup_vnd !== null && (
                      <div style={{ marginTop: 3, color: 'var(--accent, #0f766e)' }}>
                        Đáp lễ gốc: {formatVND(g.base_return_vnd)} · Đi thêm: {formatVND(g.extra_topup_vnd)}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
