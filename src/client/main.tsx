import React from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider } from './theme';
import App from './App';
import { registerFinmarkServiceWorker } from './pwa';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>,
);

registerFinmarkServiceWorker();

const CHUNK_RELOAD_KEY = 'pp_chunk_reload_once';

function recoverFromStaleChunk() {
  try {
    if (window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1') return;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  } catch {
    // ignore storage errors
  }
  const reload = () => window.location.reload();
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
          .then((regs) => Promise.all(regs.map((r) => r.update().catch(() => undefined))))
      : Promise.resolve();
  void Promise.allSettled([clearCaches, unregisterSw]).finally(reload);
}

// Clear one-shot guard after the app boots stably
window.setTimeout(() => {
  try {
    window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // ignore
  }
}, 4000);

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
