/* eslint-disable no-undef */
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

// Precache the app shell and hashed assets first. Workbox stores them under
// revisioned cache keys (e.g. /index.html?__WB_REVISION__=abc), so a plain
// caches.match('/index.html') NEVER matches offline — that was the offline
// white screen. Always resolve the shell through createHandlerBoundToURL.
// Connectivity probe must always hit the real network, never a cache,
// so a stuck navigator.onLine=false in an iOS PWA can be corrected.
registerRoute(({ url }) => url.pathname === '/__xpenzy_ping' || url.searchParams.has('xpenzy_ping'), new NetworkOnly());
precacheAndRoute(self.__WB_MANIFEST || []);
cleanupOutdatedCaches();

const appShellHandler = createHandlerBoundToURL('/index.html');

const offlineResponse = () => new Response(
  '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">' +
  '<title>Xpenzy - Offline</title></head>' +
  '<body style="margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#fff;color:#111827">' +
  '<div style="min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center">' +
  '<div style="font-size:40px">\u{1F33F}</div><h1 style="font-size:22px;margin:0">Xpenzy</h1>' +
  '<p style="margin:0;max-width:340px;line-height:1.5;color:#374151">You are offline and the app is not saved on this device yet. Connect to the internet once, open Xpenzy, then it will work offline.</p>' +
  '<button onclick="location.reload()" style="min-height:48px;padding:0 22px;border-radius:999px;border:none;background:#047857;color:#fff;font-size:16px;font-weight:600">Retry</button>' +
  '</div></body></html>',
  { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
);

// Navigations: latest deployed shell online, precached shell offline.
// A short timeout stops a flaky network hanging on a white screen forever.
registerRoute(
  ({ request }) => request.mode === 'navigate',
  async ({ event, request }) => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      try {
        const response = await fetch(request, { cache: 'no-store', signal: controller.signal });
        if (response && response.status < 500) return response;
        throw new Error('Navigation fetch failed: ' + (response && response.status));
      } finally {
        clearTimeout(timeoutId);
      }
    } catch (error) {
      try {
        return await appShellHandler({ event, request });
      } catch {
        // Shell was never precached (first visit offline): clear message,
        // never a browser error page / white screen.
        return offlineResponse();
      }
    }
  },
);

// Runtime-cache same-origin build assets as a second line of defence, so a
// shell/asset version skew can still boot offline after one online visit.
registerRoute(
  ({ url, request }) => url.origin === self.location.origin
    && (url.pathname.startsWith('/assets/') || request.destination === 'image'),
  new CacheFirst({
    cacheName: 'xpenzy-assets-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

// The app asks the user before activating an available update.
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Category 3D icons (resized WebP + original PNG fallback): cache-first for
// a year, so the picker/Budget icons are instant after the first load and
// still show offline. Pinned/immutable URLs, safe to keep.
registerRoute(
  ({ url }) => url.hostname === 'images.weserv.nl'
    || (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('fluentui-emoji')),
  new CacheFirst({
    cacheName: 'xpenzy-category-icons-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 250, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

// Cache Google Fonts
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  })
);

// Cache Google Fonts static files
registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  })
);

// Supabase API/auth calls are never cached and never served from cache:
// auth (sign-in, refresh, user) and finance data must always hit the
// real network. A cached or cache-fallback response here can break
// sign-in or show stale money data; offline data comes from the app's
// own verified local snapshot instead.
for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
  registerRoute(
    /^https:\/\/.*\.supabase\.co\/.*/i,
    new NetworkOnly(),
    method,
  );
}

// Handle push notifications, honouring the sound choice saved for
// this phone: app/coin/bell/pop = original Xpenzy tones while the
// app is visible, 'mobile' = phone default, 'silent' = no sound.
// iPhone closed-app sound is controlled by iOS and cannot be
// overridden by a web app.
self.addEventListener('push', (event) => {
  const data = event.data?.json() || {};
  const title = data.title || 'Xpenzy';
  const soundChoice = ['app', 'coin', 'bell', 'pop', 'silent'].includes(data.soundChoice)
    ? data.soundChoice : 'mobile';
  const options = {
    body: data.body || 'You have a new notification',
    icon: '/icon-192x192.png',
    badge: '/badge-192x192.png',
    tag: data.tag || 'default',
    requireInteraction: data.requireInteraction || false,
    data: data.data || {},
    silent: soundChoice === 'silent',
  };
  // No custom sound file: app tones play via WebAudio when a
  // visible client exists (below); closed-app uses the phone
  // default, 'silent' stays silent.

  event.waitUntil((async () => {
    if (['app', 'coin', 'bell', 'pop'].includes(soundChoice)) {
      // App open and visible: let the page play the selected tone with
      // WebAudio and keep the OS notification silent, so the phone
      // default and the chime never ring together.
      const clientList = await clients.matchAll({ type: 'window', includeUncontrolled: true })
        .catch(() => []);
      const visibleClient = clientList.find((client) => client.visibilityState === 'visible');
      if (visibleClient) {
        options.silent = true;
        visibleClient.postMessage({ type: 'xpenzy:notification-sound', tag: options.tag, soundChoice });
      }
    }
    await self.registration.showNotification(title, options);
  })());
});

// Handle notification clicks: open the exact screen/reminder the
// notification is about (data.url / data.reminderId), not just /app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  // Same-origin app paths only; never navigate to an arbitrary URL.
  const rawUrl = typeof data.url === 'string' ? data.url : '/app';
  const targetUrl = rawUrl.startsWith('/app') ? rawUrl : '/app';
  const reminderId = typeof data.reminderId === 'string' ? data.reminderId : null;
  const isAppUpdate = data.type === 'app-update'
    || targetUrl.includes('section=app-updates');

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      const appClient = clientList.find((client) => {
        try { return new URL(client.url).pathname.startsWith('/app'); } catch { return false; }
      }) || clientList[0];
      if (appClient) {
        // Already-open app: tell it which reminder to highlight, then focus.
        if (isAppUpdate) appClient.postMessage({ type: 'xpenzy:open-app-updates' });
        else if (reminderId) appClient.postMessage({ type: 'xpenzy:open-reminder', reminderId });
        else if (targetUrl !== '/app' && 'navigate' in appClient) {
          try { await appClient.navigate(targetUrl); } catch { /* focus below still helps */ }
        }
        if ('focus' in appClient) return appClient.focus();
        return undefined;
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
      return undefined;
    })
  );
});

// Handle background sync for offline actions
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-expenses') {
    event.waitUntil(syncExpenses());
  }
});

async function syncExpenses() {
  // This would sync any pending expenses when back online
  console.log('Syncing expenses...');
}

// Message handler for custom events
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});
