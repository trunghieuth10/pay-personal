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

export function renderThemedErrorHtml(params: {
  status: number;
  message?: string;
  path?: string;
  method?: string;
}): string {
  const info = resolveErrorPageInfo(params.status);
  const subtitle = params.message?.trim() ? params.message.trim() : info.subtitle;
  const pathText = params.path ? escapeHtml(params.path) : '/';
  const methodText = params.method ? escapeHtml(params.method.toUpperCase()) : 'GET';

  return `<!doctype html>
<html lang="vi" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#f4f7fb" />
  <title>Lỗi ${info.status} · ${escapeHtml(info.title)} — Pay Personal</title>
  <script>
    (function(){
      var valid = ['light','dark','lavender','sand','cake','vpbank','mbbank'];
      var colors = {
        light:'#f4f7fb', dark:'#09101d', lavender:'#f3f0f8',
        sand:'#f6f1e8', cake:'#fdf4f8', vpbank:'#f6faf8', mbbank:'#f3f5fc'
      };
      try {
        var t = localStorage.getItem('pp_theme');
        if (t && valid.indexOf(t) !== -1) {
          document.documentElement.dataset.theme = t;
          var m = document.querySelector('meta[name="theme-color"]');
          if (m && colors[t]) m.setAttribute('content', colors[t]);
        }
      } catch (e) {}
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
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 20px;
      transition: background 0.2s ease, color 0.2s ease;
    }
    .topbar {
      position: fixed;
      top: 16px;
      right: 16px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .theme-select {
      appearance: none;
      background: var(--bg-surface);
      color: var(--ink-primary);
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      padding: 7px 12px;
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .card {
      width: 100%;
      max-width: 520px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 16px;
      box-shadow: var(--shadow-lg);
      padding: 28px 26px;
    }
    .badge {
      display: inline-flex;
      align-items: center;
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
      margin: 14px 0 4px;
      font-family: var(--font-mono);
      font-size: 54px;
      line-height: 1;
      font-weight: 800;
      letter-spacing: -0.03em;
      color: var(--brand);
    }
    h1 {
      margin: 6px 0 8px;
      font-size: 22px;
      line-height: 1.3;
    }
    .subtitle {
      margin: 0 0 12px;
      font-size: 14.5px;
      line-height: 1.55;
      color: var(--ink-secondary);
    }
    .hint {
      margin: 0 0 18px;
      padding: 10px 12px;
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
      gap: 8px;
      margin-bottom: 20px;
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
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 9px 16px;
      border-radius: 9px;
      font: inherit;
      font-size: 13.5px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      color: var(--ink-primary);
    }
    .btn:hover { background: var(--bg-subtle); }
    .btn-primary {
      background: var(--brand);
      border-color: var(--brand);
      color: #ffffff;
    }
    .btn-primary:hover { background: var(--brand-hover); }
  </style>
</head>
<body>
  <div class="topbar">
    <select id="pp-err-theme" class="theme-select" aria-label="Chọn giao diện">
      <option value="light">Giao diện: Sáng</option>
      <option value="dark">Giao diện: Tối</option>
      <option value="lavender">Giao diện: Tím oải hương</option>
      <option value="sand">Giao diện: Cát ấm</option>
      <option value="cake">Giao diện: Cake (Hồng)</option>
      <option value="vpbank">Giao diện: VPBank (Xanh ngọc)</option>
      <option value="mbbank">Giao diện: MBBank (Xanh dương)</option>
    </select>
  </div>
  <main class="card" role="main">
    <span class="badge">HTTP ${info.status}</span>
    <div class="code">${info.status}</div>
    <h1>${escapeHtml(info.title)}</h1>
    <p class="subtitle">${escapeHtml(subtitle)}</p>
    <p class="hint">${escapeHtml(info.hint)}</p>
    <div class="meta">
      <span>${methodText}</span>
      <span title="${pathText}">${pathText}</span>
    </div>
    <div class="actions">
      <a class="btn btn-primary" href="/">Về trang chủ</a>
      <button type="button" class="btn" id="pp-err-back">Quay lại</button>
      <button type="button" class="btn" id="pp-err-reload">Tải lại</button>
    </div>
  </main>
  <script>
    (function(){
      var sel = document.getElementById('pp-err-theme');
      var colors = {
        light:'#f4f7fb', dark:'#09101d', lavender:'#f3f0f8',
        sand:'#f6f1e8', cake:'#fdf4f8', vpbank:'#f6faf8', mbbank:'#f3f5fc'
      };
      if (sel) {
        sel.value = document.documentElement.dataset.theme || 'light';
        sel.addEventListener('change', function(){
          var v = sel.value;
          document.documentElement.dataset.theme = v;
          try { localStorage.setItem('pp_theme', v); } catch (e) {}
          var m = document.querySelector('meta[name="theme-color"]');
          if (m && colors[v]) m.setAttribute('content', colors[v]);
        });
      }
      var backBtn = document.getElementById('pp-err-back');
      if (backBtn) backBtn.addEventListener('click', function(){
        if (window.history.length > 1) window.history.back();
        else window.location.href = '/';
      });
      var reloadBtn = document.getElementById('pp-err-reload');
      if (reloadBtn) reloadBtn.addEventListener('click', function(){ window.location.reload(); });
    })();
  </script>
</body>
</html>`;
}
