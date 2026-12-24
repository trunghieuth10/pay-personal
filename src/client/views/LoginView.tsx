import React, { useEffect, useRef, useState } from 'react';
import {
  Lock,
  Fingerprint,
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
  AlertTriangle,
  User,
} from 'lucide-react';
import { ThemePicker, useTheme } from '../theme';
import { api } from '../api';
import { passkeyError, supportsPasskeys } from '../passkeys';
import { CopyButton, useToast } from '../components/Toast';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        opts: {
          sitekey: string;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              width?: number;
              locale?: string;
            },
          ) => void;
          cancel?: () => void;
        };
      };
    };
  }
}

interface LoginViewProps {
  appTitle: string;
  passwordConfigured: boolean;
  turnstileSiteKey?: string | null;
  generatedPassword?: string | null;
  googleAuthEnabled?: boolean;
  googleClientId?: string | null;
  onDismissGeneratedPassword?: () => void;
  onSuccess: () => Promise<void> | void;
}

export function LoginView({
  appTitle,
  passwordConfigured,
  turnstileSiteKey,
  generatedPassword = null,
  googleAuthEnabled = false,
  googleClientId = null,
  onDismissGeneratedPassword,
  onSuccess,
}: LoginViewProps) {
  const { theme } = useTheme();
  const dark = theme === 'dark';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showBootstrapPassword, setShowBootstrapPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [usingPasskey, setUsingPasskey] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [error, setError] = useState('');
  const [mfaToken, setMfaToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const widgetContainerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const claimedBootstrapRef = useRef(false);
  const turnstileTokenRef = useRef(turnstileToken);
  const turnstileSiteKeyRef = useRef(turnstileSiteKey);
  const onSuccessRef = useRef(onSuccess);
  const { notify } = useToast();
  const notifyRef = useRef(notify);

  turnstileTokenRef.current = turnstileToken;
  turnstileSiteKeyRef.current = turnstileSiteKey;
  onSuccessRef.current = onSuccess;
  notifyRef.current = notify;

  const canUseGoogle = Boolean(googleAuthEnabled && googleClientId && googleClientId.trim());

  const claimBootstrapOnce = () => {
    if (claimedBootstrapRef.current || !generatedPassword) return;
    claimedBootstrapRef.current = true;
    void api.claimBootstrapPassword(generatedPassword).catch(() => {
      claimedBootstrapRef.current = false;
    });
  };

  useEffect(() => {
    if (generatedPassword) {
      setPassword(generatedPassword);
      const timer = window.setTimeout(() => {
        claimBootstrapOnce();
      }, 200);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [generatedPassword]);

  useEffect(() => {
    if (!turnstileSiteKey) {
      setTurnstileToken('');
      return;
    }

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !widgetContainerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = window.turnstile.render(widgetContainerRef.current, {
        sitekey: turnstileSiteKey,
        action: 'login',
        theme: dark ? 'dark' : 'light',
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existing = document.querySelector<HTMLScriptElement>('script[data-cf-turnstile="1"]');
      if (existing) {
        existing.addEventListener('load', renderWidget, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.cfTurnstile = '1';
        script.addEventListener('load', renderWidget, { once: true });
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = undefined;
      }
    };
  }, [turnstileSiteKey, dark]);

  useEffect(() => {
    const clientId = googleClientId?.trim() || '';
    if (!googleAuthEnabled || !clientId) {
      setGoogleReady(false);
      return;
    }

    let cancelled = false;

    const handleGoogleCredential = async (response: { credential?: string }) => {
      const credential = response?.credential?.trim() || '';
      if (!credential) {
        setError('Không nhận được mã xác thực từ Google. Vui lòng thử lại.');
        return;
      }
      if (turnstileSiteKeyRef.current && !turnstileTokenRef.current) {
        setError('Vui lòng bấm ô xác minh bảo mật trước khi đăng nhập bằng Google.');
        return;
      }
      setLoading(true);
      setError('');
      try {
        const res = await api.loginWithGoogle(credential, turnstileTokenRef.current || undefined);
        if (res.requires_mfa && res.mfa_token) {
          setMfaToken(res.mfa_token);
          setMfaCode('');
          setError('');
          return;
        }
        await onSuccessRef.current();
        notifyRef.current('Đăng nhập bằng Google thành công');
      } catch (err) {
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.reset(widgetIdRef.current);
          setTurnstileToken('');
        }
        setError(
          err instanceof Error
            ? err.message
            : 'Đăng nhập Google thất bại hoặc email chưa được cấp quyền quản trị.',
        );
      } finally {
        setLoading(false);
      }
    };

    const initGoogleButton = () => {
      const gsi = window.google?.accounts?.id;
      const container = googleBtnRef.current;
      if (cancelled || !gsi || !container) return;
      container.innerHTML = '';
      gsi.initialize({
        client_id: clientId,
        callback: (res) => {
          void handleGoogleCredential(res);
        },
        auto_select: false,
      });
      const targetWidth = Math.min(360, Math.max(240, container.clientWidth || 320));
      gsi.renderButton(container, {
        theme: dark ? 'filled_black' : 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'rectangular',
        width: targetWidth,
        locale: 'vi',
      });
      setGoogleReady(true);
    };

    if (window.google?.accounts?.id) {
      initGoogleButton();
    } else {
      const existing = document.querySelector<HTMLScriptElement>('script[data-google-gsi="1"]');
      if (existing) {
        existing.addEventListener('load', initGoogleButton, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.googleGsi = '1';
        script.addEventListener('load', initGoogleButton, { once: true });
        script.addEventListener(
          'error',
          () => {
            if (!cancelled) {
              setGoogleReady(false);
            }
          },
          { once: true },
        );
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      window.google?.accounts?.id?.cancel?.();
    };
  }, [googleAuthEnabled, googleClientId, dark]);

  const secretCmd = 'pnpm exec wrangler secret put ADMIN_PASSWORD';
  const resetSecretCmd = 'pnpm exec wrangler secret put ADMIN_PASSWORD --name finmark';
  const resetD1Sql =
    "DELETE FROM settings WHERE key = 'admin_password_hash'; INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('generated_admin_password', 'MatKhauTam_2026!', datetime('now')), ('generated_admin_password_claimed', 'true', datetime('now'));";

  const signIn = async (withPasskey: boolean) => {
    if (loading || (!withPasskey && !password.trim())) return;
    if (turnstileSiteKey && !turnstileToken) {
      setError('Vui lòng bấm ô xác minh bảo mật trước khi đăng nhập.');
      return;
    }
    setLoading(true);
    setUsingPasskey(withPasskey);
    setError('');
    try {
      if (withPasskey) {
        await api.loginWithPasskey(turnstileToken || undefined);
      } else {
        const res = await api.login(password, turnstileToken || undefined, username);
        if (res.requires_mfa && res.mfa_token) {
          setMfaToken(res.mfa_token);
          setMfaCode('');
          return;
        }
      }
      await onSuccess();
      notify('Đăng nhập thành công');
    } catch (err) {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current);
        setTurnstileToken('');
      }
      setError(
        withPasskey ? passkeyError(err) : err instanceof Error
          ? err.message
          : 'Mật khẩu chưa đúng hoặc kết nối mạng bị gián đoạn.',
      );
    } finally {
      setLoading(false);
      setUsingPasskey(false);
    }
  };

  const submitMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading || !mfaToken || !mfaCode.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.verifyMfaLogin(mfaToken, mfaCode.trim());
      if (res.used_recovery_code) {
        notify(`Đăng nhập thành công (còn ${res.recovery_remaining ?? 0} mã khôi phục)`);
      } else {
        notify('Đăng nhập thành công');
      }
      await onSuccess();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Mã xác thực 2 lớp không chính xác hoặc đã hết hạn.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="login-screen">
      <div style={{ position: 'fixed', top: 16, right: 16, zIndex: 10 }}>
        <ThemePicker />
      </div>
      <div className="login-shell">
        <section className="login-form-pane">
          <div className="login-brand-center">
            <span className="brand-mark login-brand-mark" aria-hidden="true">
              <ShieldCheck size={22} strokeWidth={2.1} />
            </span>
            <h1>{appTitle}</h1>
            <p className="login-brand-sub">Đăng nhập quản lý</p>
          </div>

          {generatedPassword && (
            <div className="notice notice-warning" style={{ flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
                  <span>Mật khẩu quản lý lần đầu (chỉ hiển thị 1 lần duy nhất)</span>
                </div>
                {onDismissGeneratedPassword && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      claimBootstrapOnce();
                      onDismissGeneratedPassword();
                    }}
                  >
                    Đã lưu, ẩn đi
                  </button>
                )}
              </div>
              <span style={{ fontSize: '12.5px', lineHeight: 1.45 }}>
                Hệ thống vừa tạo mật khẩu lần đầu và tự điền bên dưới để bạn vào ngay. Hãy bấm Chép để lưu lại — khi tải lại trang, mật khẩu này sẽ tự ẩn vĩnh viễn để bảo mật.
              </span>
              <div className="copy-row" style={{ width: '100%' }}>
                <div className="input-with-action" style={{ flex: 1 }}>
                  <input
                    readOnly
                    type={showBootstrapPassword ? 'text' : 'password'}
                    className="input mono"
                    style={{ paddingRight: 38 }}
                    value={generatedPassword}
                    aria-label="Mật khẩu quản trị được tạo sẵn"
                  />
                  <button
                    type="button"
                    className="input-trailing-btn"
                    onClick={() => setShowBootstrapPassword((v) => !v)}
                    aria-label={showBootstrapPassword ? 'Ẩn mật khẩu tạo sẵn' : 'Hiện mật khẩu tạo sẵn'}
                    title={showBootstrapPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    {showBootstrapPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                  </button>
                </div>
                <span onClickCapture={claimBootstrapOnce} style={{ display: 'inline-flex' }}>
                  <CopyButton value={generatedPassword} label="mật khẩu quản trị" text="Chép" size="sm" />
                </span>
              </div>
            </div>
          )}

          {!passwordConfigured && !generatedPassword && (
            <div className="notice notice-warning" style={{ flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>Chưa tạo mật khẩu đăng nhập lần đầu</span>
              </div>
              <span style={{ fontSize: '12.5px', lineHeight: 1.45 }}>
                Nhờ người cài đặt chạy lệnh dưới đây một lần để đặt mật khẩu quản lý:
              </span>
              <div className="copy-row" style={{ width: '100%' }}>
                <input readOnly className="input mono" value={secretCmd} aria-label="Lệnh cấu hình mật khẩu" />
                <CopyButton value={secretCmd} label="lệnh đặt mật khẩu" text="Chép" size="sm" />
              </div>
            </div>
          )}

          {canUseGoogle && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 14 }}>
              <div
                ref={googleBtnRef}
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  minHeight: 42,
                  alignItems: 'center',
                }}
              >
                {!googleReady && (
                  <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                    Đang tải nút đăng nhập Google...
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }} aria-hidden="true">
                <div style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
                <span style={{ fontSize: '12px', color: 'var(--ink-muted)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  hoặc dùng mật khẩu quản trị
                </span>
                <div style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
              </div>
            </div>
          )}

          {mfaToken ? (
            <form
              onSubmit={(event) => void submitMfa(event)}
              style={{ display: 'flex', flexDirection: 'column', gap: 15 }}
            >
              <div className="notice notice-info" style={{ marginBottom: 0 }}>
                <span style={{ fontSize: '13px', lineHeight: 1.45 }}>
                  Nhập mã 6 số từ ứng dụng Authenticator (hoặc 1 mã khôi phục dạng <code className="mono">XXXX-XXXX</code>).
                </span>
              </div>

              <div className="field">
                <label htmlFor="admin-mfa-input" className="field-label">
                  Mã xác thực 2 lớp (OTP / Khôi phục)
                </label>
                <div className="input-with-action">
                  <ShieldCheck size={15} className="input-leading-icon" aria-hidden="true" />
                  <input
                    id="admin-mfa-input"
                    name="mfa_code"
                    type="text"
                    autoComplete="one-time-code"
                    className="input mono"
                    style={{ paddingLeft: 34 }}
                    placeholder="123456 hoặc XXXX-XXXX"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    autoFocus
                    required
                  />
                </div>
              </div>

              {error && (
                <div role="alert" className="notice notice-danger" style={{ marginBottom: 0, padding: '10px 12px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 500 }}>{error}</span>
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', height: 42 }}
                disabled={loading || !mfaCode.trim()}
              >
                <span>{loading ? 'Đang xác minh...' : 'Xác nhận & Đăng nhập'}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="btn btn-ghost"
                style={{ width: '100%', height: 38 }}
                disabled={loading}
                onClick={() => {
                  setMfaToken('');
                  setMfaCode('');
                  setError('');
                }}
              >
                Quay lại nhập mật khẩu
              </button>
            </form>
          ) : (
          <form
            onSubmit={(event) => { event.preventDefault(); void signIn(false); }}
            autoComplete="on"
            style={{ display: 'flex', flexDirection: 'column', gap: 15 }}
          >
            <div className="field">
              <label htmlFor="admin-username-input" className="field-label" style={{ marginBottom: 4 }}>
                Tên đăng nhập <span className="text-muted" style={{ fontWeight: 400 }}>(tuỳ chọn)</span>
              </label>
              <div className="input-with-action">
                <User size={15} className="input-leading-icon" aria-hidden="true" />
                <input
                  id="admin-username-input"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="input"
                  style={{ paddingLeft: 34 }}
                  placeholder="Để trống nếu đăng nhập Admin mặc định"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <label htmlFor="admin-password-input" className="field-label" style={{ marginBottom: 0 }}>
                  Mật khẩu quản trị
                </label>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ height: 24, padding: '0 6px', fontSize: '12px' }}
                  aria-expanded={showForgotHelp}
                  aria-controls="forgot-password-guide"
                  onClick={() => setShowForgotHelp((v) => !v)}
                >
                  {showForgotHelp ? 'Ẩn hướng dẫn' : 'Quên mật khẩu?'}
                </button>
              </div>
              <div className="input-with-action">
                <Lock size={15} className="input-leading-icon" aria-hidden="true" />
                <input
                  id="admin-password-input"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="input"
                  style={{ paddingLeft: 34, paddingRight: 38 }}
                  placeholder="Nhập mật khẩu của bạn..."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  required
                />
                <button
                  type="button"
                  className="input-trailing-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                </button>
              </div>
            </div>

            {turnstileSiteKey && (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <div ref={widgetContainerRef} />
              </div>
            )}

            {error && (
              <div role="alert" className="notice notice-danger" style={{ marginBottom: 0, padding: '10px 12px' }}>
                <span style={{ fontSize: '13px', fontWeight: 500 }}>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', height: 42 }}
              disabled={loading || !passwordConfigured}
            >
              <span>{loading && !usingPasskey ? 'Đang đăng nhập...' : 'Vào trang quản lý'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
            {supportsPasskeys() && (
              <button
                type="button"
                className="btn"
                style={{ width: '100%', height: 42 }}
                disabled={loading}
                onClick={() => void signIn(true)}
              >
                <Fingerprint size={17} aria-hidden="true" />
                {usingPasskey ? 'Đang xác minh passkey…' : 'Đăng nhập bằng passkey'}
              </button>
            )}
          </form>
          )}

          {showForgotHelp && (
            <div
              id="forgot-password-guide"
              className="flat-well"
              style={{
                marginTop: 14,
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                fontSize: '12.5px',
                lineHeight: 1.5,
              }}
            >
              <strong style={{ fontSize: '13px' }}>
                Cách lấy lại / đổi mật khẩu quản trị khi quên mật khẩu cũ
              </strong>

              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  1. Qua Terminal (nhanh nhất — ghi đè mật khẩu cũ ngay lập tức):
                </div>
                <div className="copy-row" style={{ width: '100%' }}>
                  <input
                    readOnly
                    className="input mono"
                    value={resetSecretCmd}
                    aria-label="Lệnh đặt lại ADMIN_PASSWORD"
                  />
                  <CopyButton value={resetSecretCmd} label="lệnh đặt lại mật khẩu" text="Chép" size="sm" />
                </div>
              </div>

              <div>
                <strong>2. Trên web Cloudflare Dashboard (không cần máy tính):</strong> Vào{' '}
                <strong>Workers &amp; Pages → finmark → Settings → Variables and Secrets → Add Secret</strong>{' '}
                tên <code className="mono">ADMIN_PASSWORD</code>, nhập mật khẩu mới rồi bấm <strong>Deploy</strong>.
              </div>

              <div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  3. Qua D1 Console (nếu muốn tiếp tục đổi mật khẩu ngay trên giao diện Web):
                </div>
                <div style={{ marginBottom: 6, color: 'var(--ink-muted)' }}>
                  Vào <strong>Storage &amp; Databases → D1 → finmark-db → Console</strong>, chạy lệnh SQL dưới đây để đặt mật khẩu tạm{' '}
                  <code className="mono">MatKhauTam_2026!</code>, sau đó đăng nhập và đổi lại trong Cài đặt:
                </div>
                <div className="copy-row" style={{ width: '100%' }}>
                  <input
                    readOnly
                    className="input mono"
                    value={resetD1Sql}
                    aria-label="Lệnh SQL đặt lại mật khẩu tạm trong D1"
                  />
                  <CopyButton value={resetD1Sql} label="câu lệnh SQL đặt lại mật khẩu" text="Chép" size="sm" />
                </div>
              </div>

              <div style={{ color: 'var(--ink-muted)' }}>
                <strong>4. Đang chạy máy Local (</strong>
                <code className="mono">pnpm dev</code>
                <strong>):</strong> Mở file <code className="mono">.dev.vars</code> trong thư mục dự án để xem hoặc sửa dòng{' '}
                <code className="mono">ADMIN_PASSWORD=...</code>.
              </div>
            </div>
          )}

          <div
            style={{
              marginTop: 18,
              paddingTop: 12,
              borderTop: '1px solid var(--border-subtle)',
              textAlign: 'center',
              fontSize: '12px',
              color: 'var(--ink-muted)',
              display: 'flex',
              justifyContent: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <a href="/chinh-sach-bao-mat" style={{ color: 'var(--accent)', fontWeight: 500 }}>
              Chính sách bảo vệ dữ liệu cá nhân
            </a>
          </div>
        </section>
      </div>
    </main>
  );
}
