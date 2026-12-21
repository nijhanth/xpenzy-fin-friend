import { useSyncExternalStore } from 'react';

// navigator.onLine is unreliable in iOS PWAs: it can stay false after the
// network returns (and the 'online' event may never fire), leaving the
// offline banner stuck. So connectivity here is *verified* with a tiny
// same-origin network probe, rechecked on focus/visibility/pageshow and
// polled while offline. The probe path is not precached and is fetched
// no-store, so the service worker cannot answer it from cache.
let online = typeof navigator === 'undefined' ? true : navigator.onLine;
const listeners = new Set<() => void>();
let probeInFlight: Promise<boolean> | null = null;
let lastProbeAt = 0;
let pollTimer: number | null = null;
let started = false;

const emit = () => listeners.forEach((listener) => listener());

const setOnline = (next: boolean) => {
  if (online !== next) {
    online = next;
    emit();
  }
  schedulePoll();
};

function schedulePoll() {
  if (typeof window === 'undefined') return;
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
  // While offline, keep checking so the banner clears by itself when the
  // network returns even if no 'online' event fires. Online: a slow
  // heartbeat catches silent drops.
  pollTimer = window.setTimeout(() => { void probeConnectivity(true); }, online ? 30000 : 5000);
}

export const getOnline = () => online;

export const probeConnectivity = (force = false): Promise<boolean> => {
  if (typeof window === 'undefined') return Promise.resolve(true);
  if (probeInFlight) return probeInFlight;
  const now = Date.now();
  if (!force && now - lastProbeAt < 3000) return Promise.resolve(online);
  lastProbeAt = now;
  probeInFlight = (async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(
        `${window.location.origin}/__xpenzy_ping?t=${Date.now()}`,
        { cache: 'no-store', credentials: 'same-origin', signal: controller.signal },
      );
      // Any HTTP answer (even 404/SPA fallback) proves the network is back.
      setOnline(response.status < 500);
    } catch {
      setOnline(false);
    } finally {
      window.clearTimeout(timeout);
      probeInFlight = null;
    }
    return online;
  })();
  return probeInFlight;
};

const start = () => {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('online', () => { void probeConnectivity(true); });
  window.addEventListener('offline', () => setOnline(false));
  window.addEventListener('focus', () => { void probeConnectivity(true); });
  window.addEventListener('pageshow', () => { void probeConnectivity(true); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void probeConnectivity(true);
  });
  schedulePoll();
  // Verify the initial state too: a stuck-false navigator.onLine at launch
  // must not pin the app offline.
  void probeConnectivity(true);
};

export const subscribeOnline = (listener: () => void) => {
  start();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useOnline = (): boolean =>
  useSyncExternalStore(subscribeOnline, getOnline, () => true);

// True for failures that mean "no network" rather than "server said no".
// Those saves must queue locally instead of failing, even when
// navigator.onLine wrongly reports true (common on iOS).
export const isNetworkError = (error: unknown): boolean => {
  if (!online) return true;
  const message = error instanceof Error
    ? error.message
    : (error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : String(error ?? ''));
  const code = error && typeof error === 'object' && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
  return /failed to fetch|network|load failed|fetch failed|timeout|timed out|abort|offline|connection|ERR_INTERNET|ERR_NETWORK|ERR_CONNECTION/i.test(message)
    || code === '0';
};
