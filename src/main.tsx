import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import './index.css'
import { registerServiceWorker } from './lib/registerSW'

// Register service worker for PWA
if (import.meta.env.PROD) {
  registerServiceWorker();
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
