// Finmark PWA Service Worker (static icons/assets only — never caches HTML shell or API traffic)
const CACHE_SHELL = 'finmark-shell-v7';
const CACHE_ASSETS = 'finmark-assets-v7';
const PRECACHE_SHELL = ['/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png'];

function isNeverCachedPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/userapi/') ||
    pathname.startsWith('/mcp') ||
    pathname.startsWith('/.well-known/') ||
    pathname.startsWith('/oauth/') ||
    pathname.startsWith('/cdn-cgi/') ||
    pathname.startsWith('/pay/') ||
    pathname.startsWith('/staff/') ||
    pathname === '/openapi.json' ||
    pathname === '/img' ||
    pathname === '/qr.png' ||
    pathname === '/boot-guard.js'
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_SHELL)
      .then((cache) => cache.addAll(PRECACHE_SHELL))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_SHELL && k !== CACHE_ASSETS)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Allow Google Fonts caching with stale-while-revalidate; skip other cross-origin requests
  if (url.origin !== self.location.origin) {
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      event.respondWith(
        caches.open(CACHE_ASSETS).then((cache) =>
          cache.match(request).then((cached) => {
            const networkFetch = fetch(request)
              .then((res) => {
                if (res && res.ok) cache.put(request, res.clone());
                return res;
              })
              .catch(() => cached);
            return cached || networkFetch;
          }),
        ),
      );
    }
    return;
  }

  // Never intercept or cache API, MCP, Cloudflare internal, boot-guard, or public dynamic payment routes
  if (isNeverCachedPath(url.pathname)) {
    return;
  }

  // 1. Immutable hashed Vite assets & icons: Cache-First (never cache HTML fallback as JS/CSS)
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.open(CACHE_ASSETS).then((cache) =>
        cache.match(request).then((cached) => {
          const cachedCt = cached ? (cached.headers.get('content-type') || '').toLowerCase() : '';
          const cachedIsBadHtml = cached && url.pathname.startsWith('/assets/') && cachedCt.includes('text/html');
          if (cached && !cachedIsBadHtml) return cached;
          if (cachedIsBadHtml) void cache.delete(request);
          return fetch(request).then((res) => {
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            const isHtmlFallback = url.pathname.startsWith('/assets/') && ct.includes('text/html');
            if (res && res.ok && res.type === 'basic' && !isHtmlFallback) {
              cache.put(request, res.clone());
            }
            return res;
          });
        }),
      ),
    );
    return;
  }

  // 2. HTML navigation: Always Network-Only (no-store). Never serve stale cached HTML pointing to deleted JS chunks.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(
        () =>
          new Response(
            '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finmark — Mất kết nối</title></head><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;background:#f8fafc;color:#0f172a"><div style="max-width:380px;text-align:center;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:24px"><h1 style="margin:0 0 8px;font-size:18px">Không có kết nối mạng</h1><p style="margin:0 0 16px;font-size:14px;color:#475569">Vui lòng kiểm tra Internet rồi tải lại trang.</p><button onclick="location.reload()" style="background:#059669;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:14px;font-weight:600;cursor:pointer">Tải lại</button></div></body></html>',
            {
              status: 503,
              headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
              },
            },
          ),
      ),
    );
  }
});

function sanitizeNotificationPath(rawUrl) {
  if (typeof rawUrl !== 'string') return '/#transactions';
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/#transactions';
  }
  try {
    const resolved = new URL(trimmed, self.location.origin);
    if (resolved.origin !== self.location.origin) {
      return '/#transactions';
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return '/#transactions';
  }
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Finmark',
    body: 'Có biến động số dư mới',
    tag: 'finmark-tx',
    url: '/#transactions',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' ? parsed.body : payload.body,
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : payload.tag,
          url: sanitizeNotificationPath(parsed.url),
        };
      }
    }
  } catch {
    try {
      const txt = event.data ? event.data.text() : '';
      if (txt) payload.body = txt;
    } catch {
      // ignore malformed push data
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      renotify: true,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = sanitizeNotificationPath(
    event.notification.data && event.notification.data.url,
  );
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          try {
            const currentUrl = new URL(client.url);
            if (currentUrl.origin === self.location.origin) {
              if ('navigate' in client && typeof client.navigate === 'function' && currentUrl.pathname + currentUrl.hash !== targetUrl) {
                return client.navigate(targetUrl).then((navigated) => (navigated || client).focus());
              }
              return client.focus();
            }
          } catch {
            return client.focus();
          }
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
