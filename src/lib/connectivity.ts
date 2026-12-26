import { useSyncExternalStore } from 'react';

// Connectivity is a tri-state: 'unknown' until verified, then 'online' or
// 'offline'. navigator.onLine is unreliable in iOS PWAs — it can stay
// false after the network returns, so seeding state from it made the app
// open with a "You are offline" banner while actually online. Launch
// therefore starts 'unknown' (treated as online for save attempts, no
// offline banner), a same-origin probe verifies, and 'offline' is only
// entered after two consecutive failed probes (grace), never on a single
// failure or a bare 'offline' event. Any successful real traffic
// (Supabase load/sync) calls markOnline() and clears offline at once.
export type ConnectivityState = 'unknown' | 'online' | 'offline';

let state: ConnectivityState = 'unknown';
const listeners = new Set<() => void>();
let probeInFlight: Promise<boolean> | null = null;
let lastProbeAt = 0;
let pollTimer: number | null = null;
let confirmTimer: number | null = null;
let started = false;
// Last time real traffic (probe, successful sync / data load, even a
// server rejection — the server answered) proved the network works. A
// probe failure shortly after proof must not flip the app offline: on
// iOS the probe fetch can hang/fail through the service worker while
// Supabase traffic works fine.
let lastProofAt = 0;
const PROOF_GRACE_MS = 60000;
const OFFLINE_CONFIRM_MS = 2500;

const emit = () => listeners.forEach((listener) => listener());

const setState = (next: ConnectivityState) => {
  if (state !== next) {
    state = next;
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
  // network returns even if no 'online' event fires. Online/unknown: a
  // slow heartbeat catches silent drops.
  pollTimer = window.setTimeout(
    () => { void probeConnectivity(true); },
    state === 'offline' ? 5000 : 30000,
  );
}

export const getConnectivityState = (): ConnectivityState => state;
// Boolean view for save/load paths: only *verified* offline counts as
// offline. Unknown attempts the network and queues on a network error,
// which is safer than queueing (or banner-ing) on a guess.
export const getOnline = (): boolean => state !== 'offline';

export const markOnline = () => {
  lastProofAt = Date.now();
  if (confirmTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(confirmTimer);
    confirmTimer = null;
  }
  setState('online');
};
// Explicit only; no caller should use this on a single failed request.
export const markOffline = () => setState('offline');

const probeEndpoint = async (path: string): Promise<boolean> => {
  const controller = new AbortController();
  let timer = 0;
  try {
    const response = await Promise.race([
      fetch(`${window.location.origin}${path}${path.includes('?') ? '&' : '?'}xpenzy_ping=${Date.now()}`, {
        cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
      }),
      // Hard race timeout: a fetch intercepted by the service worker can
      // hang past AbortController on iOS during a network transition.
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => { controller.abort(); reject(new Error('probe timeout')); }, 4000);
      }),
    ]);
    return response.status < 500;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
};

// First success wins: Promise.all waited for a hanging endpoint even
// when the other had already answered, delaying the online verdict (and
// leaving a false offline banner up) for the full timeout.
const probeOnce = async (): Promise<boolean> => {
  const attempt = (path: string) => probeEndpoint(path).then((ok) => {
    if (!ok) throw new Error('probe failed');
    return true;
  });
  try {
    return await Promise.any([
      attempt('/favicon.ico'),
      attempt('/__xpenzy_ping'),
    ]);
  } catch {
    return false;
  }
};

export const probeConnectivity = (force = false): Promise<boolean> => {
  if (typeof window === 'undefined') return Promise.resolve(true);
  if (probeInFlight) return probeInFlight;
  const now = Date.now();
  if (!force && now - lastProbeAt < 3000) return Promise.resolve(getOnline());
  lastProbeAt = now;
  probeInFlight = (async () => {
    try {
      const ok = await probeOnce();
      if (ok) {
        markOnline();
        return true;
      }
      // Failed probe. Recent real-traffic proof outranks it.
      if (Date.now() - lastProofAt <= PROOF_GRACE_MS) return true;
      if (state === 'offline') return false;
      // Grace: one failure never shows the offline banner. Confirm with
      // a second probe shortly after; only two consecutive failures
      // (with no proof in between) enter verified offline. Callers
      // awaiting this still get the honest probe result (false) so
      // online-only actions can stop, without the banner flashing.
      if (confirmTimer === null) {
        confirmTimer = window.setTimeout(() => {
          confirmTimer = null;
          void (async () => {
            if (Date.now() - lastProofAt <= PROOF_GRACE_MS) return;
            const confirmed = await probeOnce();
            if (confirmed) markOnline();
            else if (Date.now() - lastProofAt > PROOF_GRACE_MS) setState('offline');
          })();
        }, OFFLINE_CONFIRM_MS);
      }
      return false;
    } finally {
      probeInFlight = null;
      schedulePoll();
    }
  })();
  return probeInFlight;
};

const start = () => {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('online', () => { markOnline(); void probeConnectivity(true); });
  // A bare 'offline' event is not proof (iOS fires it spuriously and
  // navigator.onLine sticks false): verify with the probe + grace.
  window.addEventListener('offline', () => { void probeConnectivity(true); });
  window.addEventListener('focus', () => { void probeConnectivity(true); });
  window.addEventListener('pageshow', () => { void probeConnectivity(true); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void probeConnectivity(true);
  });
  schedulePoll();
  // Verify the initial 'unknown' state right away.
  void probeConnectivity(true);
};

export const subscribeOnline = (listener: () => void) => {
  start();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useOnline = (): boolean =>
  useSyncExternalStore(subscribeOnline, getOnline, () => true);

export const useConnectivityState = (): ConnectivityState =>
  useSyncExternalStore(subscribeOnline, getConnectivityState, () => 'unknown' as ConnectivityState);

// True for failures that mean "no network" rather than "server said no".
// Those saves must queue locally instead of failing, even when
// navigator.onLine wrongly reports true (common on iOS).
export const isNetworkError = (error: unknown): boolean => {
  if (state === 'offline') return true;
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
