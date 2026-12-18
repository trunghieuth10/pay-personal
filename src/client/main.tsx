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

// Auto-recover once if a deploy invalidates a cached lazy chunk hash
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const key = 'pp_chunk_reload_once';
    if (window.sessionStorage.getItem(key) === '1') return;
    window.sessionStorage.setItem(key, '1');
  } catch {
    // ignore storage errors
  }
  const reload = () => window.location.reload();
  if ('caches' in window) {
    void caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('finmark-')).map((k) => caches.delete(k))))
      .finally(reload);
  } else {
    reload();
  }
});
