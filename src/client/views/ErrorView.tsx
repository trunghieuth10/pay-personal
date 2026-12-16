import { useEffect, useState } from 'react';
import { AlertTriangle, Home, RotateCw } from 'lucide-react';
import { resolveErrorPageInfo } from '../../shared/error-catalog';
import { api } from '../api';
import { ThemePicker } from '../theme';

interface ErrorViewProps {
  status?: number;
  message?: string;
  path?: string;
  method?: string;
  appTitle?: string;
  logoUrl?: string;
  onGoHome?: () => void;
}

export function ErrorView({
  status = 404,
  message,
  path,
  method = 'GET',
  appTitle: initialAppTitle,
  logoUrl: initialLogoUrl,
  onGoHome,
}: ErrorViewProps) {
  const info = resolveErrorPageInfo(status);
  const subtitle = message?.trim() || info.subtitle;
  const resolvedPath =
    path || (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}${window.location.hash}` : '/');

  const [resolvedTitle, setResolvedTitle] = useState(() => (initialAppTitle || '').trim() || 'Pay Personal');
  const [resolvedLogo] = useState(() => (initialLogoUrl || '').trim() || '/icons/icon.svg');

  useEffect(() => {
    if (initialAppTitle?.trim()) {
      setResolvedTitle(initialAppTitle.trim());
      return;
    }
    let cancelled = false;
    void api
      .authMe()
      .then((res) => {
        if (!cancelled && res.app_title?.trim()) {
          setResolvedTitle(res.app_title.trim());
        }
      })
      .catch(() => {
        // Keep fallback title when auth endpoint is unavailable
      });
    return () => {
      cancelled = true;
    };
  }, [initialAppTitle]);

  useEffect(() => {
    document.title = `Lỗi ${info.status} · ${info.title} — ${resolvedTitle}`;
  }, [info.status, info.title, resolvedTitle]);

  const handleGoHome = () => {
    if (onGoHome) {
      onGoHome();
      return;
    }
    window.location.href = '/';
  };

  const showHomeAction = info.status === 404 || info.status >= 500;
  const showReloadAction = info.status >= 500;

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-canvas)',
        color: 'var(--ink-primary)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        position: 'relative',
      }}
    >
      <div style={{ position: 'fixed', top: '16px', right: '16px', zIndex: 10 }}>
        <ThemePicker />
      </div>

      <main
        role="main"
        className="card"
        style={{
          width: '100%',
          maxWidth: '480px',
          padding: '32px 28px',
          boxShadow: 'var(--shadow-lg)',
          borderRadius: '18px',
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
          textAlign: 'center',
        }}
      >
        <div style={{ marginBottom: '18px' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              padding: '6px 14px 6px 8px',
              borderRadius: '999px',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <img
              src={resolvedLogo}
              alt=""
              style={{ width: '24px', height: '24px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0 }}
            />
            <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--ink-primary)', letterSpacing: '-0.01em' }}>
              {resolvedTitle}
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            padding: '5px 12px',
            borderRadius: '999px',
            background: 'var(--danger-soft)',
            color: 'var(--danger)',
            border: '1px solid var(--danger-border)',
            fontFamily: 'var(--font-mono)',
            fontSize: '12.5px',
            fontWeight: 700,
          }}
        >
          <AlertTriangle size={14} aria-hidden="true" />
          <span>HTTP {info.status}</span>
        </div>

        <div
          style={{
            margin: '14px 0 6px',
            fontFamily: 'var(--font-mono)',
            fontSize: '60px',
            lineHeight: 1,
            fontWeight: 800,
            letterSpacing: '-0.03em',
            color: 'var(--brand)',
          }}
        >
          {info.status}
        </div>

        <h1 style={{ margin: '8px 0 10px', fontSize: '22px', lineHeight: 1.3 }}>{info.title}</h1>

        <p style={{ margin: '0 0 14px', fontSize: '14.5px', lineHeight: 1.6, color: 'var(--ink-secondary)' }}>
          {subtitle}
        </p>

        <p
          style={{
            margin: '0 0 18px',
            padding: '10px 14px',
            borderRadius: '10px',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
            fontSize: '13px',
            color: 'var(--ink-muted)',
            lineHeight: 1.5,
          }}
        >
          {info.hint}
        </p>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: '8px',
            fontFamily: 'var(--font-mono)',
            fontSize: '12px',
            color: 'var(--ink-muted)',
          }}
        >
          <span
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '4px 8px',
            }}
          >
            {method.toUpperCase()}
          </span>
          <span
            title={resolvedPath}
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '4px 8px',
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {resolvedPath}
          </span>
        </div>

        {(showHomeAction || showReloadAction) && (
          <div style={{ marginTop: '22px', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '10px' }}>
            {showHomeAction && (
              <button type="button" className="btn btn-primary" onClick={handleGoHome}>
                <Home size={15} aria-hidden="true" />
                <span>Về trang chủ</span>
              </button>
            )}
            {showReloadAction && (
              <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>
                <RotateCw size={15} aria-hidden="true" />
                <span>Thử tải lại</span>
              </button>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
