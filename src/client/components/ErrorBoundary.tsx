import React from 'react';
import { AlertTriangle, Bug, RotateCw } from 'lucide-react';
import { openBugReport, recordClientError } from '../error-tracker';

interface ErrorBoundaryProps {
  activeTab?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

const CHUNK_RELOAD_KEY = 'pp_chunk_reload_at';

function isStaleChunkError(err: Error | null | undefined): boolean {
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('chunkloaderror') ||
    msg.includes('unable to preload css')
  );
}

function reloadPageHard(): void {
  try {
    if ('caches' in window) {
      void window.caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.startsWith('pay-personal-shell'))
              .map((k) => window.caches.delete(k)),
          ),
        )
        .catch(() => undefined);
    }
  } catch {
    // ignore
  }
  window.location.reload();
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.activeTab !== this.props.activeTab) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isStaleChunkError(error)) {
      try {
        const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
        const now = Date.now();
        if (!Number.isFinite(lastReload) || now - lastReload > 15000) {
          window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
          reloadPageHard();
          return;
        }
      } catch {
        reloadPageHard();
        return;
      }
    }

    recordClientError(
      {
        kind: 'ui_crash',
        source: this.props.activeTab || 'workspace',
        message: error.message || 'Unexpected React UI crash',
        stack: `${error.stack || ''}\n${info.componentStack || ''}`.slice(0, 1500),
      },
      false,
    );
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const msg = this.state.error?.message || 'Đã xảy ra lỗi hiển thị không mong muốn';
    return (
      <section className="panel" role="alert">
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="badge badge-danger">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>Lỗi hiển thị màn hình</span>
            </span>
            <strong style={{ fontSize: '15px' }}>Màn hình này vừa gặp sự cố tạm thời</strong>
          </div>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '13.5px', lineHeight: 1.55 }}>
            Dữ liệu giao dịch trên Worker và D1 vẫn an toàn. Bạn có thể tải lại màn hình này hoặc gửi nhanh báo cáo lỗi (đã tự động ẩn thông tin nhạy cảm) để tác giả khắc phục.
          </p>
          <pre
            className="flat-well mono"
            style={{
              margin: 0,
              fontSize: '12px',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              maxHeight: 160,
              overflowY: 'auto',
            }}
          >
            {msg}
          </pre>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (isStaleChunkError(this.state.error)) {
                  reloadPageHard();
                } else {
                  this.setState({ hasError: false, error: null });
                }
              }}
            >
              <RotateCw size={14} aria-hidden="true" />
              <span>Tải lại màn hình này</span>
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => reloadPageHard()}
            >
              <RotateCw size={14} aria-hidden="true" />
              <span>Tải lại trang</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                openBugReport({
                  category: 'ui_crash',
                  title: `Crash giao diện (${this.props.activeTab || 'workspace'}): ${msg.slice(0, 75)}`,
                  errorStack: this.state.error?.stack || msg,
                  activeTab: this.props.activeTab,
                })
              }
            >
              <Bug size={14} aria-hidden="true" />
              <span>Báo lỗi sự cố này</span>
            </button>
          </div>
        </div>
      </section>
    );
  }
}
