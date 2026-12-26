import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  GlobeLock,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../../api';
import { useToast } from '../Toast';

type TelegramUserRole = 'admin' | 'operator' | 'viewer' | 'blocked';

interface TelegramUserItem {
  id: number;
  telegram_user_id: string;
  username: string;
  first_name: string;
  last_name: string;
  last_chat_id: string;
  last_chat_type: string;
  interaction_count: number;
  first_seen_at: string;
  last_seen_at: string;
  role: TelegramUserRole;
  is_blocked_bot: boolean;
  is_blocked_web: boolean;
  linked_user_id: number | null;
  note: string;
  permissions: {
    can_view?: boolean;
    can_create_tx?: boolean;
    can_manage_qr?: boolean;
    can_manage_settings?: boolean;
    can_use_miniapp?: boolean;
  };
  updated_at: string;
}

interface WebUserLite {
  id: number;
  username: string;
  display_name?: string;
}

const ROLE_LABELS: Record<TelegramUserRole, { label: string; badge: string }> = {
  admin: { label: 'Quản trị', badge: 'badge-brand' },
  operator: { label: 'Vận hành', badge: 'badge-success' },
  viewer: { label: 'Chỉ xem', badge: 'badge-neutral' },
  blocked: { label: 'Đã chặn', badge: 'badge-danger' },
};

const PERM_ITEMS: Array<{ key: 'can_view' | 'can_create_tx' | 'can_manage_qr' | 'can_manage_settings' | 'can_use_miniapp'; label: string }> = [
  { key: 'can_view', label: 'Xem báo cáo' },
  { key: 'can_create_tx', label: 'Tạo/sửa GD' },
  { key: 'can_manage_qr', label: 'Tạo/hủy QR' },
  { key: 'can_manage_settings', label: 'Cấu hình Bot' },
  { key: 'can_use_miniapp', label: 'Mở Mini App' },
];

const DEFAULT_ROLE_PERMS: Record<TelegramUserRole, Record<'can_view' | 'can_create_tx' | 'can_manage_qr' | 'can_manage_settings' | 'can_use_miniapp', boolean>> = {
  admin: { can_view: true, can_create_tx: true, can_manage_qr: true, can_manage_settings: true, can_use_miniapp: true },
  operator: { can_view: true, can_create_tx: true, can_manage_qr: true, can_manage_settings: false, can_use_miniapp: true },
  viewer: { can_view: true, can_create_tx: false, can_manage_qr: false, can_manage_settings: false, can_use_miniapp: true },
  blocked: { can_view: false, can_create_tx: false, can_manage_qr: false, can_manage_settings: false, can_use_miniapp: false },
};

function formatDateTime(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    hour12: false,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function displayName(u: TelegramUserItem): string {
  const full = `${u.first_name || ''} ${u.last_name || ''}`.trim();
  if (full) return full;
  if (u.username) return `@${u.username}`;
  return `User ${u.telegram_user_id}`;
}

export function TelegramUsersPanel() {
  const { notify } = useToast();
  const [items, setItems] = useState<TelegramUserItem[]>([]);
  const [webUsers, setWebUsers] = useState<WebUserLite[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'admin' | 'operator' | 'viewer' | 'blocked_bot' | 'blocked_web'>('all');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [tgRes, webRes] = await Promise.all([
        api.listTelegramUsers(),
        api.listUsers().catch(() => ({ data: [] as WebUserLite[] })),
      ]);
      setItems(tgRes.data || []);
      setWebUsers(
        (webRes.data || []).map((u) => ({
          id: u.id,
          username: u.username,
          display_name: u.display_name,
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách người dùng Telegram');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePatch = async (
    item: TelegramUserItem,
    patch: Parameters<typeof api.updateTelegramUser>[1],
    successMsg: string,
  ) => {
    setBusyId(item.id);
    try {
      await api.updateTelegramUser(item.id, patch);
      notify(successMsg);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cập nhật thất bại', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: TelegramUserItem) => {
    setBusyId(item.id);
    try {
      await api.deleteTelegramUser(item.id);
      notify(`Đã xoá ${displayName(item)} khỏi danh sách theo dõi`);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá thất bại', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const stats = useMemo(() => {
    let blockedBot = 0;
    let blockedWeb = 0;
    let admins = 0;
    for (const u of items) {
      if (u.is_blocked_bot || u.role === 'blocked') blockedBot += 1;
      if (u.is_blocked_web) blockedWeb += 1;
      if (u.role === 'admin' && !u.is_blocked_bot) admins += 1;
    }
    return { total: items.length, admins, blockedBot, blockedWeb };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((u) => {
      if (filter === 'admin' && u.role !== 'admin') return false;
      if (filter === 'operator' && u.role !== 'operator') return false;
      if (filter === 'viewer' && u.role !== 'viewer') return false;
      if (filter === 'blocked_bot' && !(u.is_blocked_bot || u.role === 'blocked')) return false;
      if (filter === 'blocked_web' && !u.is_blocked_web) return false;
      if (!q) return true;
      return (
        u.telegram_user_id.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        `${u.first_name} ${u.last_name}`.toLowerCase().includes(q) ||
        u.note.toLowerCase().includes(q)
      );
    });
  }, [items, filter, search]);

  return (
    <section className="panel" style={{ marginTop: 18 }}>
      <div className="panel-header">
        <div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Users size={17} aria-hidden="true" />
            <span>Quản lý người dùng Telegram &amp; Phân quyền ({stats.total})</span>
          </h2>
          <p className="panel-sub">
            Tự động ghi nhận mọi người dùng từng tương tác với Bot (chat riêng, nhóm, bấm nút). Cấp quyền chi tiết, chặn dùng Bot hoặc khoá luôn tài khoản Web liên kết.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="badge badge-success">Tự lưu ngay</span>
          <button type="button" className="btn btn-sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={13} aria-hidden="true" />
            <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
          </button>
        </div>
      </div>

      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Summary chips */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
          <span className="badge badge-neutral">Tổng: {stats.total}</span>
          <span className="badge badge-brand">Quản trị: {stats.admins}</span>
          <span className={stats.blockedBot > 0 ? 'badge badge-danger' : 'badge badge-neutral'}>
            Chặn Bot: {stats.blockedBot}
          </span>
          <span className={stats.blockedWeb > 0 ? 'badge badge-danger' : 'badge badge-neutral'}>
            Chặn Web: {stats.blockedWeb}
          </span>
        </div>

        {/* Search & filter */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 180 }}>
            <Search
              size={14}
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
              }}
            />
            <input
              className="input"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Tìm tên, @username, Telegram ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="select"
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            aria-label="Lọc người dùng Telegram"
          >
            <option value="all">Tất cả ({items.length})</option>
            <option value="admin">Quản trị (Admin)</option>
            <option value="operator">Vận hành (Operator)</option>
            <option value="viewer">Chỉ xem (Viewer)</option>
            <option value="blocked_bot">Đang chặn Bot</option>
            <option value="blocked_web">Đang chặn Web</option>
          </select>
        </div>

        {error && (
          <div className="notice notice-danger" style={{ marginBottom: 0 }}>
            {error}
          </div>
        )}

        {filtered.length === 0 ? (
          <div
            className="flat-well"
            style={{ textAlign: 'center', fontSize: 13, color: 'var(--ink-muted)', padding: '20px 14px' }}
          >
            {loading
              ? 'Đang tải danh sách người dùng Telegram...'
              : 'Chưa có người dùng Telegram nào khớp bộ lọc. Khi có người nhắn tin hoặc bấm nút Bot, họ sẽ tự hiện ở đây.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {filtered.map((u) => {
              const roleMeta = ROLE_LABELS[u.role] || ROLE_LABELS.viewer;
              const isBlockedBot = u.is_blocked_bot || u.role === 'blocked';
              const isBusy = busyId === u.id;
              const basePerms = DEFAULT_ROLE_PERMS[u.role] || DEFAULT_ROLE_PERMS.viewer;

              return (
                <div
                  key={u.id}
                  style={{
                    border: `1px solid ${isBlockedBot || u.is_blocked_web ? 'rgba(220, 38, 38, 0.35)' : 'var(--border-subtle)'}`,
                    borderRadius: 12,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    background: isBlockedBot ? 'rgba(220, 38, 38, 0.04)' : 'var(--bg-surface)',
                  }}
                >
                  {/* Top row: identity + role + quick block actions */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14 }}>{displayName(u)}</strong>
                        {u.username && (
                          <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                            @{u.username}
                          </span>
                        )}
                        <span className={`badge ${roleMeta.badge}`}>{roleMeta.label}</span>
                        {isBlockedBot && (
                          <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Ban size={11} aria-hidden="true" /> Chặn Bot
                          </span>
                        )}
                        {u.is_blocked_web && (
                          <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <GlobeLock size={11} aria-hidden="true" /> Chặn Web
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        <span className="mono">ID: {u.telegram_user_id}</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <MessageSquare size={11} aria-hidden="true" />
                          {u.last_chat_type === 'private' ? 'Riêng tư' : 'Nhóm'} · {u.interaction_count} lần
                        </span>
                        <span>Cuối: {formatDateTime(u.last_seen_at)}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <select
                        className="select"
                        style={{ minWidth: 128, fontSize: 12.5, padding: '4px 8px' }}
                        value={u.role}
                        disabled={isBusy}
                        aria-label={`Vai trò của ${displayName(u)}`}
                        onChange={(e) =>
                          void handlePatch(
                            u,
                            { role: e.target.value as TelegramUserRole },
                            `Đã đổi vai trò của ${displayName(u)}`,
                          )
                        }
                      >
                        <option value="admin">Quản trị (Admin)</option>
                        <option value="operator">Vận hành (Operator)</option>
                        <option value="viewer">Chỉ xem (Viewer)</option>
                        <option value="blocked">Chặn Bot</option>
                      </select>

                      <button
                        type="button"
                        className={`btn btn-sm ${isBlockedBot ? 'btn-primary' : 'btn-danger'}`}
                        disabled={isBusy}
                        title={isBlockedBot ? 'Bỏ chặn dùng Bot' : 'Chặn dùng Bot ngay'}
                        onClick={() =>
                          void handlePatch(
                            u,
                            {
                              is_blocked_bot: !isBlockedBot,
                              role: !isBlockedBot ? 'blocked' : u.role === 'blocked' ? 'viewer' : u.role,
                            },
                            !isBlockedBot ? `Đã chặn Bot với ${displayName(u)}` : `Đã bỏ chặn Bot với ${displayName(u)}`,
                          )
                        }
                      >
                        {isBlockedBot ? <UserCheck size={13} aria-hidden="true" /> : <Ban size={13} aria-hidden="true" />}
                        <span>{isBlockedBot ? 'Bỏ chặn Bot' : 'Chặn Bot'}</span>
                      </button>

                      <button
                        type="button"
                        className={`btn btn-sm ${u.is_blocked_web ? 'btn-secondary' : 'btn-danger'}`}
                        disabled={isBusy}
                        title={u.is_blocked_web ? 'Mở khoá Web' : 'Chặn đăng nhập Web (thu hồi phiên đang mở)'}
                        onClick={() =>
                          void handlePatch(
                            u,
                            { is_blocked_web: !u.is_blocked_web },
                            !u.is_blocked_web
                              ? `Đã chặn Web với ${displayName(u)}${u.linked_user_id ? ' & thu hồi phiên đang mở' : ''}`
                              : `Đã mở khoá Web với ${displayName(u)}`,
                          )
                        }
                      >
                        {u.is_blocked_web ? <ShieldCheck size={13} aria-hidden="true" /> : <GlobeLock size={13} aria-hidden="true" />}
                        <span>{u.is_blocked_web ? 'Mở Web' : 'Chặn Web'}</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={isBusy}
                        title="Xoá khỏi danh sách theo dõi"
                        aria-label={`Xoá ${displayName(u)}`}
                        onClick={() => void handleDelete(u)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Second row: granular permissions + web account link */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
                      {PERM_ITEMS.map(({ key, label }) => {
                        const checked = u.permissions[key] ?? basePerms[key];
                        return (
                          <label key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: isBlockedBot ? 'not-allowed' : 'pointer', opacity: isBlockedBot ? 0.55 : 1 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isBusy || isBlockedBot}
                              onChange={(e) =>
                                void handlePatch(
                                  u,
                                  { permissions: { ...u.permissions, [key]: e.target.checked } },
                                  `Đã cập nhật quyền "${label}" cho ${displayName(u)}`,
                                )
                              }
                            />
                            <span>{label}</span>
                          </label>
                        );
                      })}
                    </div>

                    {webUsers.length > 0 && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                        <span style={{ color: 'var(--ink-muted)' }}>Liên kết Web:</span>
                        <select
                          className="select"
                          style={{ fontSize: 12, padding: '3px 6px', minWidth: 130 }}
                          value={u.linked_user_id ?? ''}
                          disabled={isBusy}
                          onChange={(e) =>
                            void handlePatch(
                              u,
                              { linked_user_id: e.target.value ? Number(e.target.value) : null },
                              'Đã cập nhật liên kết tài khoản Web',
                            )
                          }
                        >
                          <option value="">— Chưa liên kết —</option>
                          {webUsers.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.display_name || w.username} (@{w.username})
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
