import React, { useEffect, useState } from 'react';
import { KeyRound, QrCode, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react';
import { api } from '../api';
import { CopyButton, useToast } from './Toast';

interface SetupData {
  secret: string;
  otpauth_uri: string;
  qr_data_url: string;
  setup_token: string;
}

export function TotpMfaSettings({
  onStatusChange,
}: {
  onStatusChange?: (enabled: boolean) => void;
}) {
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [recoveryRemaining, setRecoveryRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [setup, setSetup] = useState<SetupData | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const [actionMode, setActionMode] = useState<'none' | 'disable' | 'regen'>('none');
  const [verifySecret, setVerifySecret] = useState('');

  const loadStatus = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getMfaStatus();
      setEnabled(Boolean(res.enabled));
      setRecoveryRemaining(Number(res.recovery_remaining || 0));
      onStatusChange?.(Boolean(res.enabled));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được trạng thái 2FA');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleStartSetup = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setRecoveryCodes(null);
    try {
      const data = await api.setupMfaTotp();
      setSetup(data);
      setOtpInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không tạo được mã QR 2FA';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEnable = async () => {
    if (!setup || busy || !otpInput.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.enableMfaTotp(setup.setup_token, otpInput.trim());
      setEnabled(true);
      setRecoveryRemaining(res.recovery_remaining);
      setRecoveryCodes(res.recovery_codes);
      setSetup(null);
      setOtpInput('');
      onStatusChange?.(true);
      notify('Đã bật xác thực 2 lớp (TOTP) thành công');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Mã OTP chưa hợp lệ';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleActionSubmit = async () => {
    const val = verifySecret.trim();
    if (!val || busy) return;
    setBusy(true);
    setError('');
    try {
      const isOtpOrRecovery = /^\d{6}$/.test(val.replace(/[\s-]+/g, '')) || /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(val);
      const payload = isOtpOrRecovery ? { code: val } : { password: val };
      if (actionMode === 'disable') {
        await api.disableMfaTotp(payload);
        setEnabled(false);
        setRecoveryRemaining(0);
        setRecoveryCodes(null);
        setActionMode('none');
        setVerifySecret('');
        onStatusChange?.(false);
        notify('Đã tắt xác thực 2 lớp (TOTP)');
      } else if (actionMode === 'regen') {
        const res = await api.regenerateMfaRecoveryCodes(payload);
        setRecoveryRemaining(res.recovery_remaining);
        setRecoveryCodes(res.recovery_codes);
        setActionMode('none');
        setVerifySecret('');
        notify('Đã tạo bộ mã khôi phục mới');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Xác minh thất bại';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Xác thực 2 lớp (TOTP)" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="switch-copy" style={{ flex: '1 1 240px' }}>
          <strong>Xác thực 2 lớp bằng ứng dụng OTP (Google / Microsoft Authenticator)</strong>
          <span>
            Quét mã QR để bảo vệ khi đăng nhập bằng mật khẩu. Passkey và Google Sign-In vẫn hoạt động độc lập.
          </span>
        </div>
        <span className={enabled ? 'badge badge-success' : 'badge badge-neutral'}>
          {loading ? 'Đang kiểm tra…' : enabled ? 'Đang bật 2FA' : 'Chưa bật'}
        </span>
      </div>

      {error && (
        <div role="alert" className="notice notice-danger" style={{ marginBottom: 0 }}>
          <span>{error}</span>
        </div>
      )}

      {!loading && !enabled && !setup && (
        <div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleStartSetup()}>
            <QrCode size={15} aria-hidden="true" />
            <span>{busy ? 'Đang tạo mã QR…' : 'Thiết lập 2FA bằng mã QR'}</span>
          </button>
        </div>
      )}

      {setup && (
        <div className="flat-well" style={{ padding: 14, display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
            <div style={{ background: '#ffffff', padding: 8, borderRadius: 10, border: '1px solid var(--border-subtle)' }}>
              <img
                src={setup.qr_data_url}
                alt="Mã QR thiết lập xác thực 2 lớp"
                width={180}
                height={180}
                style={{ display: 'block' }}
              />
            </div>
            <div style={{ flex: '1 1 220px', display: 'grid', gap: 8 }}>
              <div style={{ fontSize: '13px', lineHeight: 1.5 }}>
                <strong>Bước 1:</strong> Mở Google Authenticator, Microsoft Authenticator hoặc Authy và quét mã QR bên cạnh.
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                Hoặc nhập khoá thủ công:
              </div>
              <div className="copy-row">
                <input readOnly className="input mono" value={setup.secret} aria-label="Khoá bí mật TOTP" />
                <CopyButton value={setup.secret} label="khoá bí mật TOTP" text="Chép" size="sm" />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
            <label className="field" style={{ flex: '1 1 200px', minWidth: 0 }}>
              <span className="field-label">Bước 2: Nhập mã 6 số từ ứng dụng</span>
              <input
                className="input mono"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="Ví dụ: 123456"
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.stopPropagation();
                    void handleEnable();
                  }
                }}
                disabled={busy}
              />
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !otpInput.trim()}
              onClick={() => void handleEnable()}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span>{busy ? 'Đang kích hoạt…' : 'Xác nhận & Bật 2FA'}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setSetup(null);
                setOtpInput('');
                setError('');
              }}
            >
              Huỷ
            </button>
          </div>
        </div>
      )}

      {recoveryCodes && recoveryCodes.length > 0 && (
        <div className="notice notice-warning" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <strong>Lưu lại {recoveryCodes.length} mã khôi phục dự phòng (chỉ hiện 1 lần)</strong>
            <CopyButton value={recoveryCodes.join('\n')} label="danh sách mã khôi phục 2FA" text="Chép tất cả" size="sm" />
          </div>
          <span style={{ fontSize: '12.5px', lineHeight: 1.45 }}>
            Mỗi mã dùng được 1 lần nếu bạn mất điện thoại hoặc không mở được app Authenticator.
          </span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))',
              gap: 6,
            }}
          >
            {recoveryCodes.map((code) => (
              <code
                key={code}
                className="mono"
                style={{
                  padding: '6px 8px',
                  borderRadius: 6,
                  background: 'var(--surface-1)',
                  border: '1px solid var(--border-subtle)',
                  textAlign: 'center',
                  fontSize: '13px',
                  fontWeight: 600,
                }}
              >
                {code}
              </code>
            ))}
          </div>
        </div>
      )}

      {!loading && enabled && (
        <div className="flat-well" style={{ padding: 12, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ fontSize: '13px' }}>
              <strong>Mã khôi phục dự phòng còn lại: </strong>
              <span className={recoveryRemaining <= 2 ? 'badge badge-warning' : 'badge badge-neutral'}>
                {recoveryRemaining} mã
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => {
                  setActionMode(actionMode === 'regen' ? 'none' : 'regen');
                  setVerifySecret('');
                  setError('');
                }}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Tạo lại mã khôi phục</span>
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={busy}
                onClick={() => {
                  setActionMode(actionMode === 'disable' ? 'none' : 'disable');
                  setVerifySecret('');
                  setError('');
                }}
              >
                <ShieldOff size={14} aria-hidden="true" />
                <span>Tắt 2FA</span>
              </button>
            </div>
          </div>

          {actionMode !== 'none' && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
              <label className="field" style={{ flex: '1 1 220px', minWidth: 0 }}>
                <span className="field-label">
                  {actionMode === 'disable'
                    ? 'Nhập mã OTP 6 số, mã khôi phục hoặc mật khẩu quản trị để tắt 2FA'
                    : 'Nhập mã OTP 6 số hoặc mật khẩu quản trị để tạo bộ mã mới'}
                </span>
                <input
                  className="input mono"
                  type="password"
                  autoComplete="one-time-code"
                  placeholder="Mã OTP 6 số hoặc mật khẩu..."
                  value={verifySecret}
                  onChange={(e) => setVerifySecret(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.stopPropagation();
                      void handleActionSubmit();
                    }
                  }}
                  disabled={busy}
                />
              </label>
              <button
                type="button"
                className={actionMode === 'disable' ? 'btn btn-sm btn-danger' : 'btn btn-sm btn-primary'}
                disabled={busy || !verifySecret.trim()}
                onClick={() => void handleActionSubmit()}
              >
                <KeyRound size={14} aria-hidden="true" />
                <span>{busy ? 'Đang xử lý…' : actionMode === 'disable' ? 'Xác nhận tắt 2FA' : 'Tạo bộ mã mới'}</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => {
                  setActionMode('none');
                  setVerifySecret('');
                  setError('');
                }}
              >
                Huỷ
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
