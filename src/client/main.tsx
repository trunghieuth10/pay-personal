import React from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider } from './theme';
import App from './App';
import { registerFinmarkServiceWorker } from './pwa';
import './styles.css';

declare global {
  interface Window {
    __FINMARK_BOOTED__?: boolean;
  }
}

const CHUNK_RELOAD_KEY = 'pp_chunk_reload_once';

function recoverFromStaleChunk(force = false) {
  try {
    if (!force && window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1') return;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  } catch {
    // ignore storage errors
  }
  const reload = () => {
    try {
      const next = new URL(window.location.href);
      next.searchParams.set('_r', String(Date.now()));
      window.location.replace(next.toString());
    } catch {
      window.location.reload();
    }
  };
  const clearCaches =
    'caches' in window
      ? caches
          .keys()
          .then((keys) => Promise.all(keys.filter((k) => k.startsWith('finmark-')).map((k) => caches.delete(k))))
      : Promise.resolve();
  const unregisterSw =
    'serviceWorker' in navigator
      ? navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister().catch(() => undefined))))
      : Promise.resolve();
  void Promise.allSettled([clearCaches, unregisterSw]).finally(reload);
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    const msg = String(error?.message || error || '');
    if (/ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(msg)) {
      recoverFromStaleChunk();
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            fontFamily: 'system-ui, -apple-system, sans-serif',
            background: '#f8fafc',
            color: '#0f172a',
          }}
        >
          <div
            style={{
              maxWidth: 420,
              width: '100%',
              background: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: 14,
              padding: 24,
              textAlign: 'center',
              boxShadow: '0 8px 30px rgba(15,23,42,0.08)',
            }}
          >
            <h1 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700 }}>
              Có lỗi khi hiển thị giao diện
            </h1>
            <p style={{ margin: '0 0 18px', fontSize: 14, lineHeight: 1.5, color: '#475569' }}>
              Có thể phiên bản cũ đang còn lưu trong bộ nhớ đệm sau khi cập nhật. Bấm tải lại để xoá cache và mở bản mới nhất.
            </p>
            <button
              type="button"
              onClick={() => recoverFromStaleChunk(true)}
              style={{
                background: '#059669',
                color: '#fff',
                border: 0,
                borderRadius: 10,
                padding: '10px 18px',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Tải lại &amp; xoá cache
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function BootMarker({ children }: { children: React.ReactNode }) {
  React.useEffect(() => {
    window.__FINMARK_BOOTED__ = true;
  }, []);
  return <>{children}</>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <ThemeProvider>
        <BootMarker>
          <App />
        </BootMarker>
      </ThemeProvider>
    </RootErrorBoundary>
  </React.StrictMode>,
);

registerFinmarkServiceWorker();

// Clear one-shot guard and strip ?_r= cache-bust param after the app boots stably
window.setTimeout(() => {
  try {
    window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    const url = new URL(window.location.href);
    if (url.searchParams.has('_r')) {
      url.searchParams.delete('_r');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // ignore
  }
}, 3000);

// Auto-recover once if a deploy invalidates a cached lazy chunk hash
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  recoverFromStaleChunk();
});

window.addEventListener('unhandledrejection', (event) => {
  const msg = String(event.reason?.message || event.reason || '');
  if (
    /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(
      msg,
    )
  ) {
    event.preventDefault();
    recoverFromStaleChunk();
  }
});
