import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Plus,
  RefreshCw,
  Trash2,
  Shield,
  Lock,
  Globe,
  KeyRound,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  memberRoleLabel,
  type LedgerMemberActivitySummary,
  type LedgerMemberRecord,
  type LedgerVisibility,
  type MemberRole,
} from '../../shared/members';
import { formatVND } from '../../shared/vietqr';
import { api } from '../api';
import { CopyChip, useToast } from './Toast';

export function MembersPanel() {
  const [members, setMembers] = useState<LedgerMemberRecord[]>([]);
  const [activity, setActivity] = useState<LedgerMemberActivitySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Add-member form state
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<MemberRole>('cashier');
  const [telegramUserId, setTelegramUserId] = useState('');
  const [allowedBanksText, setAllowedBanksText] = useState('');
  const [defaultVisibility, setDefaultVisibility] = useState<LedgerVisibility>('private');
  const [canRecordCash, setCanRecordCash] = useState(true);
  const [note, setNote] = useState('');

  const { notify } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listMembers();
      setMembers(res.data || []);
      setActivity(res.activity || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được danh sách thành viên', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      notify('Vui lòng nhập tên thành viên hoặc nhân viên', 'error');
      return;
    }
    setSaving(true);
    try {
      const banks = allowedBanksText
        .split(/[,\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      await api.createMember({
        display_name: displayName.trim(),
        role,
        telegram_user_id: telegramUserId.trim() || null,
        allowed_banks: banks,
        default_visibility: role === 'cashier' ? 'shared' : defaultVisibility,
        can_record_cash: role === 'cashier' ? canRecordCash : false,
        generate_staff_token: role === 'cashier',
        note: note.trim(),
      });
      setDisplayName('');
      setTelegramUserId('');
      setAllowedBanksText('');
      setNote('');
      notify('Đã thêm thành viên mới', 'ok');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể thêm thành viên', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (m: LedgerMemberRecord) => {
    try {
      await api.updateMember(m.id, { is_active: !m.is_active });
      notify(m.is_active ? `Đã tạm khóa ${m.display_name}` : `Đã kích hoạt lại ${m.display_name}`);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái', 'error');
    }
  };

  const handleToggleScope = async (m: LedgerMemberRecord) => {
    const nextVis: LedgerVisibility = m.default_visibility === 'private' ? 'shared' : 'private';
    try {
      await api.updateMember(m.id, { default_visibility: nextVis });
      notify(`Đã đổi mặc định DM của ${m.display_name} sang ${nextVis === 'private' ? 'Riêng tư' : 'Sổ chung'}`);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi cập nhật phạm vi', 'error');
    }
  };

  const handleRotateToken = async (m: LedgerMemberRecord) => {
    try {
      await api.rotateMemberStaffToken(m.id);
      notify(`Đã tạo mới liên kết thu ngân cho ${m.display_name}`, 'ok');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể đổi mã thu ngân', 'error');
    }
  };

  const handleDelete = async (m: LedgerMemberRecord) => {
    if (!window.confirm(`Xóa thành viên "${m.display_name}"? Các giao dịch cũ vẫn giữ nguyên tên người ghi.`)) {
      return;
    }
    try {
      await api.deleteMember(m.id);
      notify(`Đã xóa ${m.display_name}`);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể xóa thành viên', 'error');
    }
  };

  const activityMap = new Map(activity.map((a) => [a.member_id, a]));
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <div className="panel-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} aria-hidden="true" />
            <span>Quản lý Nhân viên Thu ngân &amp; Đa người dùng Telegram</span>
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--ink-muted)' }}>
            Cấp link thu ngân riêng theo từng nhân viên và phân tách sổ chung (Group) / sổ riêng (DM) theo từng Telegram User ID.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
      </div>

      <form onSubmit={handleCreate} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginTop: 14 }}>
        <label className="field">
          <span>Tên hiển thị</span>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="VD: Thu ngân Quầy 1 / Thành viên A"
            required
          />
        </label>

        <label className="field">
          <span>Vai trò</span>
          <select
            value={role}
            onChange={(e) => {
              const r = e.target.value as MemberRole;
              setRole(r);
              if (r === 'cashier') {
                setDefaultVisibility('shared');
                setCanRecordCash(true);
              } else {
                setDefaultVisibility('private');
              }
            }}
          >
            <option value="cashier">Thu ngân (Link quầy riêng)</option>
            <option value="member">Thành viên Telegram (Chung / Riêng)</option>
            <option value="admin">Quản trị viên</option>
          </select>
        </label>

        <label className="field">
          <span>Telegram User ID (gõ /whoami)</span>
          <input
            type="text"
            value={telegramUserId}
            onChange={(e) => setTelegramUserId(e.target.value)}
            placeholder="VD: 123456789 (tùy chọn)"
          />
        </label>

        {role === 'cashier' ? (
          <label className="field">
            <span>Ngân hàng được xem (tùy chọn)</span>
            <input
              type="text"
              value={allowedBanksText}
              onChange={(e) => setAllowedBanksText(e.target.value)}
              placeholder="VD: VCB, TCB (để trống = tất cả)"
            />
          </label>
        ) : (
          <label className="field">
            <span>Mặc định khi nhắn riêng (DM)</span>
            <select
              value={defaultVisibility}
              onChange={(e) => setDefaultVisibility(e.target.value as LedgerVisibility)}
            >
              <option value="private">🔒 Sổ riêng tư (chỉ user này thấy)</option>
              <option value="shared">🌐 Sổ chung (hiển thị trong nhóm)</option>
            </select>
          </label>
        )}

        <label className="field">
          <span>Ghi chú</span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="VD: Ca sáng / Quầy chính"
          />
        </label>

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
          {role === 'cashier' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={canRecordCash}
                onChange={(e) => setCanRecordCash(e.target.checked)}
              />
              <span>Cho ghi tiền mặt</span>
            </label>
          )}
          <button type="submit" className="btn btn-primary" disabled={saving} style={{ marginLeft: 'auto' }}>
            <Plus size={15} aria-hidden="true" />
            <span>{saving ? 'Đang thêm...' : 'Thêm mới'}</span>
          </button>
        </div>
      </form>

      <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
        {loading && members.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--ink-muted)', padding: '12px 0' }}>Đang tải danh sách thành viên...</div>
        ) : members.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--ink-muted)', padding: '12px 0' }}>
            Chưa có thành viên hoặc nhân viên thu ngân riêng nào. Thêm ở biểu mẫu trên để cấp link thu ngân độc lập hoặc bật chế độ sổ chung/riêng trên Telegram.
          </div>
        ) : (
          members.map((m) => {
            const act = activityMap.get(m.id);
            const staffUrl = m.staff_token ? `${origin}/staff/${m.staff_token}` : '';
            return (
              <div
                key={m.id}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 12,
                  padding: '12px 14px',
                  background: m.is_active ? 'var(--surface)' : 'var(--bg-subtle, rgba(148,163,184,0.08))',
                  opacity: m.is_active ? 1 : 0.72,
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{m.display_name}</strong>
                    <span className="pill" style={{ fontSize: 11 }}>
                      <Shield size={11} aria-hidden="true" /> {memberRoleLabel(m.role)}
                    </span>
                    <button
                      type="button"
                      className="pill"
                      onClick={() => void handleToggleScope(m)}
                      title="Bấm để đổi phạm vi mặc định khi nhắn riêng với bot"
                      style={{ fontSize: 11, cursor: 'pointer', border: '1px solid var(--line)' }}
                    >
                      {m.default_visibility === 'private' ? (
                        <>
                          <Lock size={11} aria-hidden="true" /> DM: Riêng tư
                        </>
                      ) : (
                        <>
                          <Globe size={11} aria-hidden="true" /> DM: Sổ chung
                        </>
                      )}
                    </button>
                    {m.telegram_user_id && (
                      <span className="pill" style={{ fontSize: 11 }}>
                        TG ID: <code>{m.telegram_user_id}</code>
                      </span>
                    )}
                    {m.can_record_cash && (
                      <span className="pill" style={{ fontSize: 11 }}>
                        💵 Ghi tiền mặt
                      </span>
                    )}
                    {m.allowed_banks.length > 0 && (
                      <span className="pill" style={{ fontSize: 11 }}>
                        NH: {m.allowed_banks.join(', ')}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handleToggleActive(m)}
                      title={m.is_active ? 'Tạm khóa quyền truy cập' : 'Kích hoạt lại'}
                    >
                      {m.is_active ? <UserX size={13} /> : <UserCheck size={13} />}
                      <span>{m.is_active ? 'Khóa' : 'Mở lại'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handleRotateToken(m)}
                      title="Tạo lại mã link thu ngân riêng"
                    >
                      <KeyRound size={13} />
                      <span>{m.staff_token ? 'Đổi link' : 'Tạo link'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handleDelete(m)}
                      style={{ color: 'var(--danger)' }}
                      title="Xóa thành viên"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {staffUrl && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
                    <span style={{ color: 'var(--ink-muted)' }}>Link Cổng Thu Ngân riêng:</span>
                    <CopyChip value={staffUrl} label={staffUrl} />
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', fontSize: 12, color: 'var(--ink-muted)' }}>
                  <span>Đã ghi: <b>{act?.tx_count ?? 0}</b> GD</span>
                  <span>Thu: <b style={{ color: 'var(--ok, #16a34a)' }}>+{formatVND(act?.total_in ?? 0)}</b></span>
                  <span>Chi: <b style={{ color: 'var(--danger, #dc2626)' }}>-{formatVND(act?.total_out ?? 0)}</b></span>
                  {act && act.private_count > 0 && <span>🔒 Riêng: <b>{act.private_count}</b></span>}
                  {m.note && <span>· {m.note}</span>}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
