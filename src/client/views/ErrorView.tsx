import { useEffect } from 'react';
import { AlertTriangle, Home } from 'lucide-react';
import { resolveErrorPageInfo } from '../../shared/error-catalog';
import { themes, type Theme } from '../theme';

interface ErrorViewProps {
  status?: number;
  message?: string;
  path?: string;
  method?: string;
  onGoHome?: () => void;
}

const THEME_KEYS = Object.keys(themes) as Theme[];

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

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('pp_theme');
      if (saved && THEME_KEYS.includes(saved as Theme)) {
        document.documentElement.dataset.theme = saved;
        return;
      }
    } catch {
      // Ignore storage access errors
    }
    const randomTheme = THEME_KEYS[Math.floor(Math.random() * THEME_KEYS.length)];
    document.documentElement.dataset.theme = randomTheme;
  }, []);

  const handleGoHome = () => {
    if (onGoHome) {
      onGoHome();
      return;
    }
    window.location.href = '/';
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-canvas)',
        color: 'var(--ink-primary)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
    >
      <main
        role="main"
        className="card"
        style={{
          width: '100%',
          maxWidth: '480px',
          padding: '36px 28px',
          boxShadow: 'var(--shadow-lg)',
          borderRadius: '18px',
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
          textAlign: 'center',
        }}
      >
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
            margin: '16px 0 6px',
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

        {info.status === 404 && (
          <div style={{ marginTop: '22px', display: 'flex', justifyContent: 'center' }}>
            <button type="button" className="btn btn-primary" onClick={handleGoHome}>
              <Home size={15} aria-hidden="true" />
              <span>Về trang chủ</span>
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
