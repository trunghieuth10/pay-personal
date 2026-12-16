import { resolveErrorPageInfo, type ErrorPageInfo } from '../shared/error-catalog';

export { resolveErrorPageInfo, type ErrorPageInfo };

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeLogoUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('/')) {
    return trimmed;
  }
  return '';
}

export function renderThemedErrorHtml(params: {
  status: number;
  message?: string;
  path?: string;
  method?: string;
  appTitle?: string;
  logoUrl?: string;
}): string {
  const info = resolveErrorPageInfo(params.status);
  const appTitle = (params.appTitle || '').trim() || 'Pay Personal';
  const safeAppTitle = escapeHtml(appTitle);
  const logoSrc = sanitizeLogoUrl(params.logoUrl) || '/icons/icon.svg';
  const subtitle = params.message?.trim() ? params.message.trim() : info.subtitle;
  const pathText = params.path ? escapeHtml(params.path) : '/';
  const methodText = params.method ? escapeHtml(params.method.toUpperCase()) : 'GET';
  const showHomeAction = info.status === 404 || info.status >= 500;

  return `<!doctype html>
<html lang="vi" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#f4f7fb" />
  <link rel="icon" type="image/svg+xml" href="/icons/icon.svg" />
  <link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link
    href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap"
    rel="stylesheet"
  />
  <title>Lỗi ${info.status} · ${escapeHtml(info.title)} — ${safeAppTitle}</title>
  <script>
    (function(){
      var valid = ['light','dark','lavender','sand','cake','vpbank','mbbank'];
      var colors = {
        light:'#f4f7fb', dark:'#09101d', lavender:'#f3f0f8',
        sand:'#f6f1e8', cake:'#fdf4f8', vpbank:'#f6faf8', mbbank:'#f3f5fc'
      };
      var t = null;
      try { t = localStorage.getItem('pp_theme'); } catch (e) {}
      if (!t || valid.indexOf(t) === -1) {
        t = 'light';
      }
      document.documentElement.dataset.theme = t;
      var m = document.querySelector('meta[name="theme-color"]');
      if (m && colors[t]) m.setAttribute('content', colors[t]);
    })();
  </script>
  <style>
    :root {
      --bg-canvas: #f4f7fb;
      --bg-surface: #ffffff;
      --bg-subtle: #f8fafc;
      --border-subtle: #e2e8f0;
      --border-strong: #cbd5e1;
      --ink-primary: #0f172a;
      --ink-secondary: #334155;
      --ink-muted: #526071;
      --brand: #1d70e8;
      --brand-hover: #155dcc;
      --brand-soft: #eff6ff;
      --brand-border: #bfdbfe;
      --danger: #b91c1c;
      --danger-soft: #fef2f2;
      --danger-border: #fecaca;
      --shadow-lg: 0 18px 40px -8px rgba(15, 23, 42, 0.14), 0 4px 12px -2px rgba(15, 23, 42, 0.06);
      --font-sans: 'Be Vietnam Pro', 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    [data-theme='dark'] {
      color-scheme: dark;
      --bg-canvas: #09101d; --bg-surface: #0f192d; --bg-subtle: #14213a;
      --border-subtle: #1e2f4d; --border-strong: #2b4168;
      --ink-primary: #f1f5f9; --ink-secondary: #cbd5e1; --ink-muted: #9fb0c7;
      --brand: #2563eb; --brand-hover: #3b82f6; --brand-soft: rgba(37,99,235,0.18); --brand-border: rgba(96,165,250,0.34);
      --danger: #f87171; --danger-soft: rgba(239,68,68,0.16); --danger-border: rgba(248,113,113,0.34);
      --shadow-lg: 0 20px 44px -8px rgba(0, 0, 0, 0.6);
    }
    [data-theme='lavender'] {
      --bg-canvas: #f3f0f8; --bg-surface: #fffdff; --bg-subtle: #faf7fd;
      --border-subtle: #e5ddeb; --border-strong: #cbbdd5;
      --ink-primary: #2c2038; --ink-secondary: #493c56; --ink-muted: #685a74;
      --brand: #7544a5; --brand-hover: #66378f; --brand-soft: #f3eafa; --brand-border: #d8bde9;
    }
    [data-theme='sand'] {
      --bg-canvas: #f6f1e8; --bg-surface: #fffcf7; --bg-subtle: #faf6ef;
      --border-subtle: #e7ddce; --border-strong: #cfbfaa;
      --ink-primary: #342a23; --ink-secondary: #504237; --ink-muted: #6b5a49;
      --brand: #995028; --brand-hover: #824323; --brand-soft: #fcf0e2; --brand-border: #e8c6a7;
    }
    [data-theme='cake'] {
      --bg-canvas: #fdf4f8; --bg-surface: #ffffff; --bg-subtle: #fef8fb;
      --border-subtle: #f2d9e6; --border-strong: #e3b8cf;
      --ink-primary: #27101f; --ink-secondary: #4e2b42; --ink-muted: #6e4a61;
      --brand: #d91b74; --brand-hover: #be1464; --brand-soft: #fff0f7; --brand-border: #fbcfe4;
    }
    [data-theme='vpbank'] {
      --bg-canvas: #f6faf8; --bg-surface: #ffffff; --bg-subtle: #fafdfb;
      --border-subtle: #e0ebe5; --border-strong: #c6dbd0;
      --ink-primary: #14221d; --ink-secondary: #344841; --ink-muted: #5a6f67;
      --brand: #0e9f56; --brand-hover: #0b8a4a; --brand-soft: #eefaf3; --brand-border: #bfe8d1;
    }
    [data-theme='mbbank'] {
      --bg-canvas: #f3f5fc; --bg-surface: #ffffff; --bg-subtle: #f8f9fe;
      --border-subtle: #d9dff4; --border-strong: #b8c2e8;
      --ink-primary: #0e153a; --ink-secondary: #2c3663; --ink-muted: #535f8c;
      --brand: #141ed2; --brand-hover: #1018b0; --brand-soft: #eef0ff; --brand-border: #c2c8fb;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: var(--font-sans);
      background: var(--bg-canvas);
      color: var(--ink-primary);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      transition: background 0.2s ease, color 0.2s ease;
    }
    .card {
      width: 100%;
      max-width: 480px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 18px;
      box-shadow: var(--shadow-lg);
      padding: 32px 28px;
      text-align: center;
    }
    .brand-bar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      margin-bottom: 18px;
      padding: 6px 14px 6px 8px;
      border-radius: 999px;
      background: var(--bg-subtle);
      border: 1px solid var(--border-subtle);
    }
    .brand-logo {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      object-fit: cover;
      flex-shrink: 0;
    }
    .brand-name {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink-primary);
      letter-spacing: -0.01em;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 5px 12px;
      border-radius: 999px;
      background: var(--danger-soft);
      color: var(--danger);
      border: 1px solid var(--danger-border);
      font-family: var(--font-mono);
      font-size: 12.5px;
      font-weight: 700;
    }
    .code {
      margin: 14px 0 6px;
      font-family: var(--font-mono);
      font-size: 60px;
      line-height: 1;
      font-weight: 800;
      letter-spacing: -0.03em;
      color: var(--brand);
    }
    h1 {
      margin: 8px 0 10px;
      font-size: 22px;
      line-height: 1.3;
    }
    .subtitle {
      margin: 0 0 14px;
      font-size: 14.5px;
      line-height: 1.6;
      color: var(--ink-secondary);
    }
    .hint {
      margin: 0 0 18px;
      padding: 10px 14px;
      border-radius: 10px;
      background: var(--bg-subtle);
      border: 1px solid var(--border-subtle);
      font-size: 13px;
      color: var(--ink-muted);
      line-height: 1.5;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--ink-muted);
    }
    .meta span {
      background: var(--bg-subtle);
      border: 1px solid var(--border-subtle);
      border-radius: 6px;
      padding: 4px 8px;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .actions {
      margin-top: 22px;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 10px;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 10px 20px;
      border-radius: 10px;
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid var(--brand);
      background: var(--brand);
      color: #ffffff;
    }
    .btn-primary:hover { background: var(--brand-hover); }
  </style>
</head>
<body>
  <main class="card" role="main">
    <div>
      <div class="brand-bar">
        <img class="brand-logo" src="${escapeHtml(logoSrc)}" alt="" />
        <span class="brand-name">${safeAppTitle}</span>
      </div>
    </div>
    <span class="badge">HTTP ${info.status}</span>
    <div class="code">${info.status}</div>
    <h1>${escapeHtml(info.title)}</h1>
    <p class="subtitle">${escapeHtml(subtitle)}</p>
    <p class="hint">${escapeHtml(info.hint)}</p>
    <div class="meta">
      <span>${methodText}</span>
      <span title="${pathText}">${pathText}</span>
    </div>${
      showHomeAction
        ? `
    <div class="actions">
      <a class="btn-primary" href="/">Về trang chủ</a>
    </div>`
        : ''
    }
  </main>
</body>
</html>`;
}
