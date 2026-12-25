import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { api } from '../../api';

interface AuditLogItem {
  id: number;
  actor_user_id: number | null;
  actor_username: string;
  action: string;
  target_type: string;
  target_id: string | null;
  detail_json: string | null;
  ip_address: string | null;
  created_at: string;
}

const ACTION_LABELS: Record<string, string> = {
  'user.create': 'Tạo tài khoản',
  'user.update': 'Cập nhật tài khoản',
  'user.delete': 'Xoá tài khoản',
  'user.reset_password': 'Đặt lại mật khẩu user',
  'user.revoke_sessions': 'Thu hồi phiên user',
  'transaction.internal_transfer_pair': 'Ghép chuyển nội bộ',
  'transaction.internal_transfer_mark': 'Đánh dấu chuyển nội bộ',
};

function formatAuditTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function summarizeDetail(detailJson: string | null): string {
  if (!detailJson) return '—';
  try {
    const parsed = JSON.parse(detailJson) as Record<string, unknown>;
    const parts: string[] = [];
    if (Array.isArray(parsed.ids)) parts.push(`GD #${parsed.ids.join(', #')}`);
    if (Array.isArray(parsed.fields) && parsed.fields.length > 0) parts.push(`Trường: ${parsed.fields.join(', ')}`);
    if (typeof parsed.revoked_count === 'number') parts.push(`Đã thu hồi ${parsed.revoked_count} phiên`);
    if (parsed.disabled) parts.push('Đã khoá tài khoản');
    return parts.join(' · ') || detailJson.slice(0, 80);
  } catch {
    return detailJson.slice(0, 80);
  }
}

export function AuditLogsPanel() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAuditLogs({
        limit: 50,
        action: actionFilter || undefined,
      });
      setLogs(res.data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được nhật ký kiểm toán');
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [actionFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <section className="panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <ShieldAlert size={17} aria-hidden="true" />
            <span>Nhật ký kiểm toán (Audit Logs)</span>
          </h2>
          <p className="panel-sub">
            Ghi nhận bất biến các thao tác bảo mật và tài chính nhạy cảm (đổi mật khẩu, thu hồi phiên, ghép chuyển nội bộ…).
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="select"
            aria-label="Lọc theo hành động kiểm toán"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            style={{ height: 34, fontSize: 12.5, width: 'auto', minWidth: 165 }}
          >
            <option value="">Tất cả hành động</option>
            {Object.entries(ACTION_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={() => void loadLogs()}
          >
            <RefreshCw size={13} className={loading ? 'spin' : undefined} aria-hidden="true" />
            <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
          </button>
        </div>
      </div>

      <div className="panel-body">
        {error ? (
          <div className="notice notice-danger" style={{ marginBottom: 0 }}>
            {error}
          </div>
        ) : logs.length === 0 ? (
          <div className="flat-well" style={{ textAlign: 'center', padding: '24px 14px', color: 'var(--ink-muted)', fontSize: 13 }}>
            {loading ? 'Đang tải nhật ký kiểm toán...' : 'Chưa có bản ghi kiểm toán nào phù hợp.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {logs.map((row) => (
              <div
                key={row.id}
                className="flat-well"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  padding: '10px 12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="badge badge-neutral" style={{ fontSize: 11.5 }}>
                      {ACTION_LABELS[row.action] || row.action}
                    </span>
                    <strong style={{ fontSize: 12.5 }}>{row.actor_username}</strong>
                    {row.target_id && (
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        #{row.target_id}
                      </span>
                    )}
                  </div>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                    {formatAuditTime(row.created_at)}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12, color: 'var(--ink-secondary)' }}>
                  <span>{summarizeDetail(row.detail_json)}</span>
                  {row.ip_address && (
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      IP: {row.ip_address}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
