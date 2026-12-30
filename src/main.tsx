import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import './index.css'
import { registerServiceWorker } from './lib/registerSW'

// Register service worker for PWA after the app has opened: the
// precache download must not compete with the first bundle download
// and parse, or phones sit on the boot shell ("taking too long").
// Warm the 25 main-category 3D icons in idle time (~3 KB each) so opening
// Add Budget / the category picker never waits on icon downloads.
if (import.meta.env.PROD) {
  const preloadIconsWhenIdle = () => {
    const run = () => { void import('./lib/categoryEmoji').then((m) => m.preloadCategoryIcons()); };
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 6000 });
    else window.setTimeout(run, 2500);
  };
  if (document.readyState === 'complete') preloadIconsWhenIdle();
  else window.addEventListener('load', preloadIconsWhenIdle, { once: true });
}

if (import.meta.env.PROD) {
  const registerWhenIdle = () => {
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(() => { void registerServiceWorker(); }, { timeout: 4000 });
    } else {
      window.setTimeout(() => { void registerServiceWorker(); }, 1500);
    }
  };
  if (document.readyState === 'complete') registerWhenIdle();
  else window.addEventListener('load', registerWhenIdle, { once: true });
}

// Real-app feel: block manual pinch zoom. iOS Safari ignores
// user-scalable=no in a browser tab, so also prevent its proprietary
// gesture events and any multi-touch move. Single-touch scrolling,
// forms and charts are untouched; desktop Ctrl-zoom still works.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);

// App always opens at the top: stop the browser/PWA restoring the
// previous session's scroll position (it landed mid-Home on reopen,
// after async data made the page tall enough to restore into).
if ('scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}
window.scrollTo(0, 0);

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );
}
