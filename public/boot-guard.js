// Unhashed pre-bundle boot guard (runs even when a hashed /assets/index-*.js chunk fails to load after deploy).
(function () {
  var GUARD_KEY = 'pp_boot_recover_at';
  var RECOVERY_WINDOW_MS = 20000;
  var recoveryStarted = false;

  function showFallbackUi(reason) {
    var root = document.getElementById('root');
    if (!root || window.__FINMARK_BOOTED__) return;
    if (document.getElementById('pp-boot-fallback')) return;

    var wrap = document.createElement('div');
    wrap.id = 'pp-boot-fallback';
    wrap.style.cssText =
      'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;box-sizing:border-box;';

    var card = document.createElement('div');
    card.style.cssText =
      'max-width:420px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:24px;text-align:center;box-shadow:0 8px 30px rgba(15,23,42,0.08);';

    var title = document.createElement('h1');
    title.textContent = 'Đang cập nhật phiên bản mới';
    title.style.cssText = 'margin:0 0 8px;font-size:18px;font-weight:700;';

    var desc = document.createElement('p');
    desc.textContent =
      reason || 'Trình duyệt đang giữ bản cũ sau khi triển khai. Bấm nút bên dưới để xoá cache và tải lại.';
    desc.style.cssText = 'margin:0 0 18px;font-size:14px;line-height:1.5;color:#475569;';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Tải lại & xoá cache';
    btn.style.cssText =
      'background:#059669;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:14px;font-weight:600;cursor:pointer;';
    btn.addEventListener('click', function () {
      try {
        window.sessionStorage.removeItem(GUARD_KEY);
      } catch (e) {
        // ignore
      }
      purgeAndReload();
    });

    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(btn);
    wrap.appendChild(card);
    root.innerHTML = '';
    root.appendChild(wrap);
  }

  function purgeAndReload() {
    var clearCaches =
      'caches' in window
        ? caches
            .keys()
            .then(function (keys) {
              return Promise.all(
                keys
                  .filter(function (k) {
                    return k.indexOf('finmark-') === 0;
                  })
                  .map(function (k) {
                    return caches.delete(k);
                  }),
              );
            })
            .catch(function () {})
        : Promise.resolve();

    var unregisterSw =
      'serviceWorker' in navigator
        ? navigator.serviceWorker
            .getRegistrations()
            .then(function (regs) {
              return Promise.all(
                regs.map(function (r) {
                  return r.unregister().catch(function () {});
                }),
              );
            })
            .catch(function () {})
        : Promise.resolve();

    Promise.all([clearCaches, unregisterSw]).finally(function () {
      try {
        var next = new URL(window.location.href);
        next.searchParams.set('_r', String(Date.now()));
        window.location.replace(next.toString());
      } catch (e) {
        window.location.reload();
      }
    });
  }

  function triggerRecovery(reason) {
    if (recoveryStarted || window.__FINMARK_BOOTED__) return;
    recoveryStarted = true;
    var lastAt = 0;
    try {
      lastAt = Number(window.sessionStorage.getItem(GUARD_KEY) || '0');
    } catch (e) {
      lastAt = 0;
    }
    if (lastAt && Date.now() - lastAt < RECOVERY_WINDOW_MS) {
      showFallbackUi(reason);
      return;
    }
    try {
      window.sessionStorage.setItem(GUARD_KEY, String(Date.now()));
    } catch (e) {
      // ignore
    }
    purgeAndReload();
  }

  // Catch failed hashed JS/CSS asset loads (e.g. stale index.html after deploy)
  window.addEventListener(
    'error',
    function (event) {
      var target = event && event.target;
      if (!target || target === window) return;
      var tag = target.tagName;
      if (tag === 'SCRIPT' || (tag === 'LINK' && target.rel === 'stylesheet')) {
        var src = target.src || target.href || '';
        if (src.indexOf('/assets/') !== -1) {
          triggerRecovery('Không tải được tệp giao diện phiên bản mới. Vui lòng tải lại để cập nhật.');
        }
      }
    },
    true,
  );

  // Catch dynamic import failures before or during React boot
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    var msg = String((reason && reason.message) || reason || '');
    if (/ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(msg)) {
      if (event.preventDefault) event.preventDefault();
      triggerRecovery('Phiên bản ứng dụng đã được cập nhật. Bấm tải lại để mở bản mới nhất.');
    }
  });

  // Safety net: if React never finishes mounting within 8s, show recovery UI instead of blank screen
  window.setTimeout(function () {
    if (window.__FINMARK_BOOTED__) return;
    var root = document.getElementById('root');
    if (root && root.childElementCount === 0) {
      showFallbackUi('Ứng dụng chưa khởi động được sau khi cập nhật. Bấm tải lại để xoá cache và thử lại.');
    }
  }, 8000);
})();
