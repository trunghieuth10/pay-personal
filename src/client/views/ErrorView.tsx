import { useEffect } from 'react';
import { AlertTriangle, ArrowLeft, Home, RefreshCw } from 'lucide-react';
import { resolveErrorPageInfo } from '../../shared/error-catalog';
import { ThemePicker } from '../theme';

interface ErrorViewProps {
  status?: number;
  message?: string;
  path?: string;
  method?: string;
  onGoHome?: () => void;
}

export function ErrorView({
  status = 404,
  message,
  path,
  method = 'GET',
  onGoHome,
}: ErrorViewProps) {
  const info = resolveErrorPageInfo(status);
  const subtitle = message?.trim() || info.subtitle;
  const resolvedPath =
    path || (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}${window.location.hash}` : '/');

  useEffect(() => {
    document.title = `Lỗi ${info.status} · ${info.title} — Pay Personal`;
  }, [info.status, info.title]);

  const handleGoHome = () => {
    if (onGoHome) {
      onGoHome();
      return;
    }
    window.location.href = '/';
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      handleGoHome();
    }
  };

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
        padding: '20px',
        position: 'relative',
      }}
    >
      <div
        style={{
          position: 'fixed',
          top: '16px',
          right: '16px',
          zIndex: 10,
        }}
      >
        <ThemePicker />
      </div>

      <main
        role="main"
        className="card"
        style={{
          width: '100%',
          maxWidth: '520px',
          padding: '28px 26px',
          boxShadow: 'var(--shadow-lg)',
          borderRadius: '16px',
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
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
            margin: '14px 0 4px',
            fontFamily: 'var(--font-mono)',
            fontSize: '54px',
            lineHeight: 1,
            fontWeight: 800,
            letterSpacing: '-0.03em',
            color: 'var(--brand)',
          }}
        >
          {info.status}
        </div>

        <h1 style={{ margin: '6px 0 8px', fontSize: '22px', lineHeight: 1.3 }}>{info.title}</h1>

        <p style={{ margin: '0 0 12px', fontSize: '14.5px', lineHeight: 1.55, color: 'var(--ink-secondary)' }}>
          {subtitle}
        </p>

        <p
          style={{
            margin: '0 0 18px',
            padding: '10px 12px',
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
            gap: '8px',
            marginBottom: '20px',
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

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button type="button" className="btn btn-primary" onClick={handleGoHome}>
            <Home size={15} aria-hidden="true" />
            <span>Về trang chủ</span>
          </button>
          <button type="button" className="btn" onClick={handleBack}>
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Quay lại</span>
          </button>
          <button type="button" className="btn" onClick={() => window.location.reload()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Tải lại</span>
          </button>
        </div>
      </main>
    </div>
  );
}
