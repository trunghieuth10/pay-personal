import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Pencil,
  KeyRound,
  LogOut,
  Trash2,
  ShieldCheck,
  X,
  RefreshCw,
  Check,
  Building2,
} from 'lucide-react';
import { api, type AuthUserProfile, type PermissionKey, type UserRecord, type UserRole } from '../api';
import { TOGGLEABLE_MODULES, type ToggleableModuleId } from '../../shared/modules';
import {
  ALL_PERMISSIONS,
  ROLE_PRESETS,
  USER_ROLE_LABELS,
} from '../../shared/rbac';
import { useToast } from './Toast';

interface UsersManagerPanelProps {
  currentUser?: AuthUserProfile | null;
}

const ASSIGNABLE_ROLES: UserRole[] = ['admin', 'manager', 'cashier', 'viewer'];

const ROLE_BADGE_STYLE: Record<UserRole, string> = {
  owner: 'badge-primary',
  admin: 'badge-danger',
  manager: 'badge-warning',
  cashier: 'badge-success',
  viewer: 'badge-neutral',
};

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Chưa đăng nhập';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

interface BankOption {
  key: string;
  label: string;
  subLabel?: string;
}

interface UserFormState {
  username: string;
  display_name: string;
  email: string;
  password: string;
  role: UserRole;
  permissions: PermissionKey[];
  allowed_modules: ToggleableModuleId[] | null;
  allowed_banks: string[];
  is_active: boolean;
}

function defaultFormForRole(role: UserRole): UserFormState {
  const preset = ROLE_PRESETS[role];
  return {
    username: '',
    display_name: '',
    email: '',
    password: '',
    role,
    permissions: [...preset.permissions],
    allowed_modules: [...preset.allowed_modules],
    allowed_banks: [],
    is_active: true,
  };
}

export function UsersManagerPanel({ currentUser }: UsersManagerPanelProps) {
  const { notify } = useToast();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [bankOptions, setBankOptions] = useState<BankOption[]>([]);
  const [bankLoadError, setBankLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [form, setForm] = useState<UserFormState>(() => defaultFormForRole('cashier'));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [resetTarget, setResetTarget] = useState<UserRecord | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetSaving, setResetSaving] = useState(false);

  const permissionGroups = useMemo(() => {
    const map = new Map<string, Array<{ key: PermissionKey; label: string }>>();
    for (const meta of ALL_PERMISSIONS) {
      const list = map.get(meta.group) || [];
      list.push({ key: meta.key, label: meta.label });
      map.set(meta.group, list);
    }
    return Array.from(map.entries());
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    setBankLoadError('');
    try {
      const [usersRes, accountsRes] = await Promise.all([
        api.listUsers(),
        api.listBankAccounts().catch((err) => {
          setBankLoadError(
            err instanceof Error ? err.message : 'Không tải được danh sách tài khoản ngân hàng',
          );
          return { data: [] };
        }),
      ]);
      setUsers(usersRes.data || []);
      const opts: BankOption[] = [];
      const seen = new Set<string>();
      // One chip per bank account: key by account_number when available so selecting
      // a single account does not silently grant access to all accounts at that bank.
      for (const acc of accountsRes.data || []) {
        const code = (acc.bank_code || '').trim().toUpperCase();
        const num = (acc.account_number || '').trim().toUpperCase();
        const key = num || code;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const bankLabel = acc.bank_name || code || key;
        opts.push({
          key,
          label: num ? `${bankLabel} · ${num}` : bankLabel,
          subLabel: acc.account_holder || undefined,
        });
      }
      setBankOptions(opts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách tài khoản');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingUser(null);
    setForm(defaultFormForRole('cashier'));
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (u: UserRecord) => {
    setEditingUser(u);
    setForm({
      username: u.username,
      display_name: u.display_name,
      email: u.email || '',
      password: '',
      role: u.role,
      permissions: [...u.permissions],
      allowed_modules: u.allowed_modules === null ? null : [...u.allowed_modules],
      allowed_banks: [...u.allowed_banks],
      is_active: u.is_active,
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleRoleChange = (role: UserRole) => {
    const preset = ROLE_PRESETS[role];
    setForm((prev) => ({
      ...prev,
      role,
      permissions: [...preset.permissions],
      allowed_modules: [...preset.allowed_modules],
    }));
  };

  const togglePermission = (key: PermissionKey) => {
    setForm((prev) => {
      const has = prev.permissions.includes(key);
      return {
        ...prev,
        permissions: has
          ? prev.permissions.filter((p) => p !== key)
          : [...prev.permissions, key],
      };
    });
  };

  const toggleModule = (modId: ToggleableModuleId) => {
    setForm((prev) => {
      const base =
        prev.allowed_modules === null
          ? TOGGLEABLE_MODULES.map((m) => m.id)
          : prev.allowed_modules;
      const has = base.includes(modId);
      return {
        ...prev,
        allowed_modules: has ? base.filter((m) => m !== modId) : [...base, modId],
      };
    });
  };

  const toggleBank = (bankKey: string) => {
    setForm((prev) => {
      const has = prev.allowed_banks.includes(bankKey);
      return {
        ...prev,
        allowed_banks: has
          ? prev.allowed_banks.filter((b) => b !== bankKey)
          : [...prev.allowed_banks, bankKey],
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError('');
    if (!editingUser) {
      if (!form.username.trim()) {
        setFormError('Vui lòng nhập tên đăng nhập.');
        return;
      }
      if (form.password.length < 6) {
        setFormError('Mật khẩu phải có ít nhất 6 ký tự.');
        return;
      }
    }
    setSaving(true);
    try {
      if (editingUser) {
        await api.updateUser(editingUser.id, {
          display_name: form.display_name.trim() || editingUser.username,
          email: form.email.trim() || null,
          ...(editingUser.role === 'owner' ? {} : { role: form.role }),
          permissions: form.permissions,
          allowed_modules: form.allowed_modules,
          allowed_banks: form.allowed_banks,
          is_active: editingUser.id === currentUser?.id ? true : form.is_active,
        });
        notify('Đã cập nhật tài khoản và phân quyền');
      } else {
        await api.createUser({
          username: form.username.trim().toLowerCase(),
          display_name: form.display_name.trim() || form.username.trim(),
          email: form.email.trim() || null,
          password: form.password,
          role: form.role,
          permissions: form.permissions,
          allowed_modules: form.allowed_modules,
          allowed_banks: form.allowed_banks,
          is_active: form.is_active,
        });
        notify('Đã tạo tài khoản đăng nhập mới');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể lưu tài khoản');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: UserRecord) => {
    if (currentUser?.id === u.id) {
      notify('Không thể tự khoá tài khoản đang đăng nhập', 'error');
      return;
    }
    try {
      await api.updateUser(u.id, { is_active: !u.is_active });
      notify(u.is_active ? `Đã khoá tài khoản ${u.username}` : `Đã mở khoá tài khoản ${u.username}`);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái', 'error');
    }
  };

  const handleRevokeSessions = async (u: UserRecord) => {
    if (currentUser?.id === u.id) {
      notify('Để đăng xuất chính mình, vui lòng dùng nút Đăng xuất ở thanh bên', 'error');
      return;
    }
    if (!window.confirm(`Đăng xuất toàn bộ thiết bị của tài khoản "${u.username}"?`)) return;
    try {
      await api.revokeUserSessions(u.id);
      notify(`Đã đăng xuất tất cả thiết bị của ${u.username}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể thu hồi phiên', 'error');
    }
  };

  const handleDelete = async (u: UserRecord) => {
    if (currentUser?.id === u.id) {
      notify('Không thể tự xoá tài khoản đang đăng nhập', 'error');
      return;
    }
    if (!window.confirm(`Xoá vĩnh viễn tài khoản "${u.username}" (${u.display_name})?`)) return;
    try {
      await api.deleteUser(u.id);
      notify(`Đã xoá tài khoản ${u.username}`);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể xoá tài khoản', 'error');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetSaving) return;
    setResetError('');
    if (resetPassword.length < 6) {
      setResetError('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    setResetSaving(true);
    try {
      await api.resetUserPassword(resetTarget.id, resetPassword);
      notify(`Đã đặt lại mật khẩu cho ${resetTarget.username}`);
      setResetTarget(null);
      setResetPassword('');
      setResetError('');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Không thể đặt lại mật khẩu');
    } finally {
      setResetSaving(false);
    }
  };

  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div
        className="panel-header"
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
      >
        <div style={{ minWidth: 0 }}>
          <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={17} aria-hidden="true" />
            <span>Tài khoản đăng nhập &amp; Phân quyền</span>
          </h3>
          <p className="panel-sub" style={{ marginTop: 2 }}>
            Tạo nhiều tài khoản nhân viên, giới hạn module, quyền xem số dư và tài khoản ngân hàng được phép xem giao dịch.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => void loadData()}
            disabled={loading}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={openCreateModal}>
            <UserPlus size={14} aria-hidden="true" />
            <span>Tạo tài khoản</span>
          </button>
        </div>
      </div>

      {error ? (
        <div className="flat-well" style={{ color: 'var(--danger)', fontSize: 13 }}>
          {error}
        </div>
      ) : loading ? (
        <div className="flat-well text-muted" style={{ fontSize: 13 }}>
          Đang tải danh sách tài khoản...
        </div>
      ) : users.length === 0 ? (
        <div className="flat-well" style={{ fontSize: 13 }}>
          <div style={{ fontWeight: 500, marginBottom: 4 }}>Chưa có tài khoản phụ nào</div>
          <div className="text-muted">
            Hiện tại chỉ có tài khoản gốc <strong>Admin (Chủ sở hữu)</strong>. Nhấn <strong>Tạo tài khoản</strong> để thêm nhân viên, thu ngân hoặc kế toán với quyền hạn riêng.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {users.map((u) => {
            const isSelf = currentUser?.id === u.id;
            const bankSummary =
              u.allowed_banks.length === 0
                ? 'Tất cả TK ngân hàng'
                : `${u.allowed_banks.length} TK: ${u.allowed_banks.join(', ')}`;
            const modSummary =
              u.allowed_modules === null
                ? 'Mọi module'
                : `${u.allowed_modules.length}/${TOGGLEABLE_MODULES.length} module`;
            const canSeeBalance = u.permissions.includes('balance.view');

            return (
              <div
                key={u.id}
                className="flat-well"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  opacity: u.is_active ? 1 : 0.68,
                }}
              >
                <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>{u.display_name}</strong>
                    <code style={{ fontSize: 12, opacity: 0.8 }}>@{u.username}</code>
                    <span className={`badge ${ROLE_BADGE_STYLE[u.role] || 'badge-neutral'}`}>
                      {USER_ROLE_LABELS[u.role] || u.role}
                    </span>
                    {!u.is_active && <span className="badge badge-danger">Đã khoá</span>}
                    {isSelf && <span className="badge badge-neutral">Đang dùng</span>}
                  </div>
                  <div
                    className="text-muted"
                    style={{
                      fontSize: 12,
                      marginTop: 5,
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '4px 12px',
                    }}
                  >
                    <span>{modSummary}</span>
                    <span>•</span>
                    <span>{u.permissions.length} quyền</span>
                    <span>•</span>
                    <span>{canSeeBalance ? 'Hiện số dư' : 'Ẩn số dư'}</span>
                    <span>•</span>
                    <span>{bankSummary}</span>
                    <span>•</span>
                    <span>Đăng nhập: {formatDateTime(u.last_login_at)}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => openEditModal(u)}
                    title="Sửa thông tin & phân quyền"
                  >
                    <Pencil size={13} aria-hidden="true" />
                    <span>Sửa quyền</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setResetTarget(u);
                      setResetPassword('');
                      setResetError('');
                    }}
                    title="Đặt lại mật khẩu"
                  >
                    <KeyRound size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={isSelf}
                    onClick={() => void handleRevokeSessions(u)}
                    title="Đăng xuất khỏi mọi thiết bị"
                  >
                    <LogOut size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={isSelf || u.role === 'owner'}
                    onClick={() => void handleToggleActive(u)}
                    title={u.is_active ? 'Khoá tài khoản' : 'Mở khoá tài khoản'}
                  >
                    {u.is_active ? 'Khoá' : 'Mở'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: 'var(--danger)' }}
                    disabled={isSelf || u.role === 'owner'}
                    onClick={() => void handleDelete(u)}
                    title="Xoá tài khoản"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editingUser ? `Chỉnh sửa tài khoản ${editingUser.username}` : 'Tạo tài khoản mới'}
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <div className="modal-card" style={{ maxWidth: 680 }}>
            <div className="modal-header">
              <h3>{editingUser ? `Phân quyền: @${editingUser.username}` : 'Tạo tài khoản nhân viên mới'}</h3>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setModalOpen(false)}
                aria-label="Đóng"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)}>
              <div
                className="modal-body"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                  padding: '16px 18px',
                  overflowY: 'auto',
                  flex: 1,
                  minHeight: 0,
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: 12,
                  }}
                >
                  <div className="field">
                    <label className="field-label" htmlFor="user-username">
                      Tên đăng nhập {!editingUser && '*'}
                    </label>
                    <input
                      id="user-username"
                      type="text"
                      className="input"
                      placeholder="vd: thungan01"
                      value={form.username}
                      disabled={Boolean(editingUser)}
                      onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
                      required={!editingUser}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="user-display-name">
                      Tên hiển thị
                    </label>
                    <input
                      id="user-display-name"
                      type="text"
                      className="input"
                      placeholder="vd: Nguyễn Văn A"
                      value={form.display_name}
                      onChange={(e) => setForm((p) => ({ ...p, display_name: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="user-email">
                      Email (tuỳ chọn)
                    </label>
                    <input
                      id="user-email"
                      type="email"
                      className="input"
                      placeholder="nhanvien@example.com"
                      value={form.email}
                      onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    />
                  </div>
                  {!editingUser && (
                    <div className="field">
                      <label className="field-label" htmlFor="user-password">
                        Mật khẩu * (≥ 6 ký tự)
                      </label>
                      <input
                        id="user-password"
                        type="password"
                        className="input"
                        placeholder="Nhập mật khẩu khởi tạo"
                        value={form.password}
                        onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                        minLength={6}
                        required
                      />
                    </div>
                  )}
                </div>

                {editingUser && editingUser.id !== currentUser?.id && (
                  <label
                    className="flat-well"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 12px',
                      cursor: 'pointer',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>Trạng thái tài khoản</div>
                      <div className="text-muted" style={{ fontSize: 12 }}>
                        {form.is_active ? 'Đang hoạt động, có thể đăng nhập' : 'Đang tạm khoá, sẽ thu hồi mọi phiên'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={form.is_active}
                      onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                    />
                  </label>
                )}

                {editingUser?.role !== 'owner' && (
                  <div className="field">
                    <span className="field-label">Vai trò mẫu (tự chọn sẵn bộ quyền)</span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {ASSIGNABLE_ROLES.map((role) => {
                        const active = form.role === role;
                        return (
                          <button
                            key={role}
                            type="button"
                            className={`filter-chip${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            onClick={() => handleRoleChange(role)}
                          >
                            {active && <Check size={12} aria-hidden="true" />}
                            <span>{USER_ROLE_LABELS[role]}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>
                      {ROLE_PRESETS[form.role].description}
                    </div>
                  </div>
                )}

                <div className="field">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                    <span className="field-label" style={{ marginBottom: 0 }}>
                      Module hiển thị trên thanh điều hướng
                    </span>
                    <span className="text-muted" style={{ fontSize: 12 }}>
                      {form.allowed_modules === null
                        ? 'Tất cả'
                        : `${form.allowed_modules.length}/${TOGGLEABLE_MODULES.length}`}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {TOGGLEABLE_MODULES.map((mod) => {
                      const active = form.allowed_modules === null || form.allowed_modules.includes(mod.id);
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          className={`filter-chip${active ? ' is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => toggleModule(mod.id)}
                        >
                          {active && <Check size={12} aria-hidden="true" />}
                          <span>{mod.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="field">
                  <span className="field-label">Quyền thao tác chi tiết</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {permissionGroups.map(([groupName, items]) => (
                      <div key={groupName} className="flat-well" style={{ padding: '10px 12px' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, opacity: 0.85 }}>
                          {groupName}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                          {items.map((item) => {
                            const checked = form.permissions.includes(item.key);
                            return (
                              <label
                                key={item.key}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  fontSize: 13,
                                  cursor: 'pointer',
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePermission(item.key)}
                                />
                                <span>{item.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Building2 size={14} aria-hidden="true" />
                    <span>Giới hạn tài khoản ngân hàng được xem giao dịch</span>
                  </span>
                  <div className="text-muted" style={{ fontSize: 12, marginBottom: 6 }}>
                    {form.allowed_banks.length === 0
                      ? 'Không chọn = được phép xem giao dịch của TẤT CẢ tài khoản ngân hàng.'
                      : `Đang giới hạn chỉ xem ${form.allowed_banks.length} tài khoản đã chọn.`}
                  </div>
                  {bankLoadError && (
                    <div className="text-muted" style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 6 }}>
                      {bankLoadError}
                    </div>
                  )}
                  {bankOptions.length === 0 && form.allowed_banks.length === 0 ? (
                    !bankLoadError && (
                      <div className="text-muted" style={{ fontSize: 12 }}>
                        Chưa có danh sách tài khoản ngân hàng để chọn.
                      </div>
                    )
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {bankOptions.map((opt) => {
                        const active = form.allowed_banks.includes(opt.key);
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            className={`filter-chip${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            title={opt.subLabel}
                            onClick={() => toggleBank(opt.key)}
                          >
                            {active && <Check size={12} aria-hidden="true" />}
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                      {form.allowed_banks
                        .filter((entry) => !bankOptions.some((opt) => opt.key === entry))
                        .map((legacy) => (
                          <button
                            key={`legacy-${legacy}`}
                            type="button"
                            className="filter-chip is-active"
                            aria-pressed={true}
                            title="Giá trị giới hạn cũ (bấm để bỏ)"
                            onClick={() => toggleBank(legacy)}
                          >
                            <Check size={12} aria-hidden="true" />
                            <span>{legacy} (cũ)</span>
                          </button>
                        ))}
                      {form.allowed_banks.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => setForm((p) => ({ ...p, allowed_banks: [] }))}
                        >
                          Bỏ giới hạn
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {formError && (
                  <div className="flat-well" style={{ color: 'var(--danger)', fontSize: 13 }}>
                    {formError}
                  </div>
                )}
              </div>

              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Huỷ
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Đang lưu...' : editingUser ? 'Lưu phân quyền' : 'Tạo tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resetTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Đặt lại mật khẩu cho ${resetTarget.username}`}
          onClick={(e) => {
            if (e.target === e.currentTarget && !resetSaving) setResetTarget(null);
          }}
        >
          <div className="modal-card" style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h3>Đặt lại mật khẩu: @{resetTarget.username}</h3>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setResetTarget(null)}
                aria-label="Đóng"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={(e) => void handleResetPassword(e)}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '16px 18px' }}>
                <p className="text-muted" style={{ fontSize: 13, margin: 0 }}>
                  Toàn bộ phiên đăng nhập hiện tại của tài khoản này sẽ bị đăng xuất ngay lập tức.
                </p>
                <div className="field">
                  <label className="field-label" htmlFor="reset-user-pwd">
                    Mật khẩu mới (≥ 6 ký tự)
                  </label>
                  <input
                    id="reset-user-pwd"
                    type="password"
                    className="input"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    minLength={6}
                    autoFocus
                    required
                  />
                </div>
                {resetError && (
                  <div className="flat-well" style={{ color: 'var(--danger)', fontSize: 13 }}>
                    {resetError}
                  </div>
                )}
              </div>
              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--border-subtle)', background: 'var(--bg-surface)' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setResetTarget(null)}
                  disabled={resetSaving}
                >
                  Huỷ
                </button>
                <button type="submit" className="btn btn-primary" disabled={resetSaving}>
                  {resetSaving ? 'Đang cập nhật...' : 'Xác nhận'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
