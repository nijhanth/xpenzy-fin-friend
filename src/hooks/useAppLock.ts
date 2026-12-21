import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import {
  buildAppLockSettings,
  normalizeTimeoutSeconds,
  resolveAppLockPrefs,
  resolveIsLocked,
  type AppLockCheckReason,
  type AppLockPrefs,
} from '@/lib/appLock';

// App Lock is a PIN gate only. It never signs the user out and never
// touches the Supabase auth session, so locking/unlocking works offline
// and the saved session and data are still there after entering the PIN.
const STORAGE_KEY = 'xpenzy_app_lock';
const LOCK_STATE_KEY = 'xpenzy_lock_state';
const LAST_ACTIVITY_KEY = 'xpenzy_last_activity';
const BACKGROUNDED_AT_KEY = 'xpenzy_backgrounded_at';
const ATTEMPTS_KEY = 'xpenzy_lock_attempts';
const LOCKOUT_KEY = 'xpenzy_lock_lockout';
// Security settings hold the Auto-Lock switch/timeout the user sees and
// edits; the PIN record mirrors them. Both are written together and read
// through resolveAppLockPrefs so the screen and the lock logic agree.
const SECURITY_SETTINGS_KEY = 'xpenzy_security_settings';

// Every useAppLock instance (app wrapper, lock screen, Security page,
// PIN dialog) must agree on locked/unlocked, so any change is broadcast
// and every instance re-reads storage.
const APP_LOCK_CHANGED_EVENT = 'xpenzy:app-lock-changed';

const MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const PBKDF2_ITERATIONS = 100_000;
const INACTIVITY_CHECK_MS = 5_000;
const ACTIVITY_WRITE_THROTTLE_MS = 5_000;

// Users whose launch check already ran in this page session. Later hook
// mounts (opening Security, the PIN dialog) are not a reopen and must
// not re-apply launch-only rules such as "Immediately".
const launchCheckedUserIds = new Set<string>();
// True while the app is in the background in this page session, so the
// return to the foreground runs the elapsed-time check exactly once.
let backgroundedInSession = false;
let blurredInSession = false;

interface AppLockSettings {
  pin_hash: string | null;
  salt: string | null;
  is_locked: boolean;
  auto_lock?: boolean;
  auto_lock_timeout: number; // seconds, 0 = immediately on reopen
}

const bytesToHex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

const hexToBytes = (hex: string): Uint8Array => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return out;
};

const generateSalt = (): string => {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return bytesToHex(arr.buffer);
};

const hashPin = async (pin: string, saltHex: string): Promise<string> => {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const saltBuffer = new ArrayBuffer(saltBytes.byteLength);
  new Uint8Array(saltBuffer).set(saltBytes);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(bits);
};

const safeParse = <T,>(raw: string | null): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

interface StoredAppLock {
  settings: AppLockSettings | null;
  prefs: AppLockPrefs;
  hasPin: boolean;
  persistedLocked: boolean;
  lastActiveAt: number | null;
}

const readStoredAppLock = (userId: string): StoredAppLock => {
  const settings = safeParse<AppLockSettings>(localStorage.getItem(`${STORAGE_KEY}_${userId}`));
  const security = safeParse<Record<string, unknown>>(
    localStorage.getItem(`${SECURITY_SETTINGS_KEY}_${userId}`),
  );
  const lastActivityRaw = localStorage.getItem(`${LAST_ACTIVITY_KEY}_${userId}`);
  const lastActiveAt = lastActivityRaw ? parseInt(lastActivityRaw, 10) : NaN;
  return {
    settings,
    prefs: resolveAppLockPrefs(settings, security),
    hasPin: !!settings?.pin_hash,
    persistedLocked: localStorage.getItem(`${LOCK_STATE_KEY}_${userId}`) === 'locked',
    lastActiveAt: Number.isFinite(lastActiveAt) ? lastActiveAt : null,
  };
};

/** Write the Auto-Lock preferences to both stores so they cannot drift. */
const writePrefsMirror = (userId: string, prefs: AppLockPrefs, appLockEnabled?: boolean) => {
  const settings = safeParse<AppLockSettings>(localStorage.getItem(`${STORAGE_KEY}_${userId}`));
  if (settings) {
    settings.auto_lock = prefs.autoLock;
    settings.auto_lock_timeout = prefs.timeoutSeconds;
    localStorage.setItem(`${STORAGE_KEY}_${userId}`, JSON.stringify(settings));
  }
  const security = safeParse<Record<string, unknown>>(
    localStorage.getItem(`${SECURITY_SETTINGS_KEY}_${userId}`),
  ) ?? {};
  security.auto_lock = prefs.autoLock;
  security.auto_lock_timeout = prefs.timeoutSeconds;
  if (appLockEnabled !== undefined) security.app_lock = appLockEnabled;
  localStorage.setItem(`${SECURITY_SETTINGS_KEY}_${userId}`, JSON.stringify(security));
};

const broadcastAppLockChanged = (userId: string) => {
  window.dispatchEvent(new CustomEvent(APP_LOCK_CHANGED_EVENT, { detail: { userId } }));
};

const stampActivity = (userId: string, now = Date.now()) => {
  localStorage.setItem(`${LAST_ACTIVITY_KEY}_${userId}`, now.toString());
};

/** Persist the locked state. Returns false if it was already locked. */
const persistLocked = (userId: string): boolean => {
  const key = `${LOCK_STATE_KEY}_${userId}`;
  if (localStorage.getItem(key) === 'locked') return false;
  localStorage.setItem(key, 'locked');
  broadcastAppLockChanged(userId);
  return true;
};

export const useAppLock = () => {
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const userId = user?.id ?? null;
  const [isLocked, setIsLocked] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [autoLock, setAutoLockState] = useState(true);
  const [autoLockTimeout, setAutoLockTimeoutState] = useState(300);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);

  const isLockedRef = useRef(false);
  isLockedRef.current = isLocked;
  const lastActivityWriteRef = useRef(0);

  /**
   * Re-read storage and apply the lock decision for this moment.
   * Launch/foreground checks compare the elapsed time since last
   * activity against the chosen timeout BEFORE anything stamps a fresh
   * activity time — stamping first is what made reopening hours later
   * open unlocked.
   */
  const syncFromStorage = useCallback((reason: AppLockCheckReason) => {
    if (!userId) return;
    const stored = readStoredAppLock(userId);
    const now = Date.now();
    const locked = resolveIsLocked({
      hasPin: stored.hasPin,
      autoLock: stored.prefs.autoLock,
      timeoutSeconds: stored.prefs.timeoutSeconds,
      lastActiveAt: stored.lastActiveAt,
      now,
      reason,
      persistedLocked: stored.persistedLocked,
    });

    setHasPin(stored.hasPin);
    setAutoLockState(stored.prefs.autoLock);
    setAutoLockTimeoutState(stored.prefs.timeoutSeconds);
    setIsLocked(locked);
    setLoadedUserId(userId);

    if (locked && !stored.persistedLocked) {
      // Auto-lock just triggered: persist it so a close/reopen (or
      // another tab) stays locked until the PIN is entered.
      persistLocked(userId);
    } else if (!locked && stored.hasPin && (reason === 'launch' || reason === 'foreground')) {
      // Reopening within the timeout counts as activity, so the next
      // lock is measured from this return, not from before the break.
      stampActivity(userId, now);
      lastActivityWriteRef.current = now;
    }
  }, [userId]);

  const syncRef = useRef(syncFromStorage);
  syncRef.current = syncFromStorage;

  // Initial load / launch check.
  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      setIsLocked(false);
      setHasPin(false);
      setLoadedUserId(null);
      return;
    }
    const isLaunch = !launchCheckedUserIds.has(userId);
    launchCheckedUserIds.add(userId);
    syncFromStorage(isLaunch ? 'launch' : 'sync');
  }, [userId, authLoading, syncFromStorage]);

  // Cross-instance / cross-tab sync. Registered whenever signed in, not
  // only when a PIN exists: an instance that loaded before the PIN was
  // set up (e.g. the app wrapper) must still learn about the new PIN,
  // later locks, and unlocks.
  useEffect(() => {
    if (!userId) return;
    const onAppLockChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (detail?.userId === userId) syncRef.current('sync');
    };
    const onStorage = (event: StorageEvent) => {
      const watched = [
        `${STORAGE_KEY}_${userId}`,
        `${LOCK_STATE_KEY}_${userId}`,
        `${SECURITY_SETTINGS_KEY}_${userId}`,
      ];
      if (event.key && watched.includes(event.key)) syncRef.current('sync');
    };
    window.addEventListener(APP_LOCK_CHANGED_EVENT, onAppLockChanged);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(APP_LOCK_CHANGED_EVENT, onAppLockChanged);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId]);

  // Activity tracking, inactivity check, and background/foreground
  // handling while a PIN is set.
  useEffect(() => {
    if (!userId || !hasPin) return;

    const onActivity = () => {
      // Taps on the lock screen are not activity: they must not push
      // the auto-lock deadline out or mark the app as recently used.
      if (isLockedRef.current) return;
      const now = Date.now();
      if (now - lastActivityWriteRef.current < ACTIVITY_WRITE_THROTTLE_MS) return;
      lastActivityWriteRef.current = now;
      stampActivity(userId, now);
    };

    const onBackground = () => {
      backgroundedInSession = true;
      // Record when the app was left, but do not stamp activity: the
      // lock decision measures from the last real interaction, so idle
      // time before closing counts towards the timeout.
      localStorage.setItem(`${BACKGROUNDED_AT_KEY}_${userId}`, Date.now().toString());
      // "Immediately": lock as soon as the app is left, so the lock
      // screen (not the data) is what shows on return / in the
      // app-switcher snapshot.
      const stored = readStoredAppLock(userId);
      if (stored.hasPin && stored.prefs.autoLock && stored.prefs.timeoutSeconds === 0
        && !isLockedRef.current) {
        setIsLocked(true);
        persistLocked(userId);
      }
    };

    const onForeground = () => {
      if (!backgroundedInSession && !blurredInSession) return;
      backgroundedInSession = false;
      blurredInSession = false;
      syncRef.current('foreground');
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') onBackground();
      else onForeground();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      // Restored from the back/forward cache = a reopen. The first
      // pageshow of a fresh load is the launch check's job.
      if (event.persisted) {
        backgroundedInSession = true;
        onForeground();
      }
    };
    const onBlur = () => {
      blurredInSession = true;
      localStorage.setItem(`${BACKGROUNDED_AT_KEY}_${userId}`, Date.now().toString());
    };

    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'] as const;
    activityEvents.forEach(event => window.addEventListener(event, onActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onBackground);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onForeground);

    const interval = setInterval(() => {
      // While hidden, timers are throttled anyway; the foreground
      // check on return decides. While locked, nothing to decide.
      if (document.visibilityState !== 'visible' || isLockedRef.current) return;
      syncRef.current('inactivity');
    }, INACTIVITY_CHECK_MS);

    return () => {
      activityEvents.forEach(event => window.removeEventListener(event, onActivity));
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onBackground);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onForeground);
      clearInterval(interval);
    };
  }, [userId, hasPin]);

  const setupPin = useCallback(async (pin: string): Promise<boolean> => {
    if (!userId || pin.length !== 4 || !/^\d{4}$/.test(pin)) {
      toast({
        title: 'Error',
        description: 'PIN must be 4 digits',
        variant: 'destructive',
      });
      return false;
    }

    try {
      // Carry the existing Auto-Lock switch and timeout over unchanged.
      // This covers both changing the PIN and setting one up again
      // after removal — neither may reset the timeout to 5 minutes.
      const existing = readStoredAppLock(userId);
      const salt = generateSalt();
      const pinHash = await hashPin(pin, salt);
      const settings = buildAppLockSettings({ pinHash, salt, prefs: existing.prefs });

      localStorage.setItem(`${STORAGE_KEY}_${userId}`, JSON.stringify(settings));
      localStorage.setItem(`${LOCK_STATE_KEY}_${userId}`, 'unlocked');
      localStorage.removeItem(`${ATTEMPTS_KEY}_${userId}`);
      localStorage.removeItem(`${LOCKOUT_KEY}_${userId}`);
      stampActivity(userId);
      writePrefsMirror(userId, existing.prefs, true);
      setHasPin(true);
      setIsLocked(false);
      setAutoLockState(existing.prefs.autoLock);
      setAutoLockTimeoutState(existing.prefs.timeoutSeconds);
      broadcastAppLockChanged(userId);

      toast({
        title: existing.hasPin ? 'PIN Changed' : 'PIN Set',
        description:
          'App Lock enabled. Note: this is convenience protection only and can be bypassed by someone with technical access to your device.',
      });

      return true;
    } catch {
      toast({
        title: 'Error',
        description: 'Failed to set PIN',
        variant: 'destructive',
      });
      return false;
    }
  }, [userId, toast]);

  const verifyPin = useCallback(async (pin: string): Promise<boolean> => {
    if (!userId) return false;
    const attemptsKey = `${ATTEMPTS_KEY}_${userId}`;
    const lockoutKey = `${LOCKOUT_KEY}_${userId}`;

    // Check lockout
    const lockoutUntil = localStorage.getItem(lockoutKey);
    if (lockoutUntil && Date.now() < parseInt(lockoutUntil)) {
      const mins = Math.ceil((parseInt(lockoutUntil) - Date.now()) / 60000);
      toast({
        title: 'Locked Out',
        description: `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`,
        variant: 'destructive',
      });
      return false;
    }

    try {
      const { settings } = readStoredAppLock(userId);
      if (!settings?.salt || !settings.pin_hash) return false;

      const inputHash = await hashPin(pin, settings.salt);

      if (inputHash === settings.pin_hash) {
        localStorage.removeItem(attemptsKey);
        localStorage.removeItem(lockoutKey);
        localStorage.setItem(`${LOCK_STATE_KEY}_${userId}`, 'unlocked');
        stampActivity(userId);
        lastActivityWriteRef.current = Date.now();
        setIsLocked(false);
        broadcastAppLockChanged(userId);
        return true;
      }

      const attempts = parseInt(localStorage.getItem(attemptsKey) || '0', 10) + 1;
      localStorage.setItem(attemptsKey, attempts.toString());

      if (attempts >= MAX_ATTEMPTS) {
        localStorage.setItem(lockoutKey, (Date.now() + LOCKOUT_DURATION_MS).toString());
        localStorage.removeItem(attemptsKey);
        toast({
          title: 'Too Many Attempts',
          description: 'Locked for 5 minutes.',
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'Incorrect PIN',
          description: `${MAX_ATTEMPTS - attempts} attempt${MAX_ATTEMPTS - attempts === 1 ? '' : 's'} remaining.`,
          variant: 'destructive',
        });
      }

      return false;
    } catch {
      return false;
    }
  }, [userId, toast]);

  const lockApp = useCallback(() => {
    if (!userId) return;
    // Manual lock works whether Auto-Lock is on or off, and stays
    // locked across close/reopen until the PIN is entered.
    if (!readStoredAppLock(userId).hasPin) return;
    setIsLocked(true);
    persistLocked(userId);
  }, [userId]);

  const removePin = useCallback(() => {
    if (!userId) return;
    const { prefs } = readStoredAppLock(userId);
    localStorage.removeItem(`${STORAGE_KEY}_${userId}`);
    localStorage.setItem(`${LOCK_STATE_KEY}_${userId}`, 'unlocked');
    localStorage.removeItem(`${LAST_ACTIVITY_KEY}_${userId}`);
    localStorage.removeItem(`${BACKGROUNDED_AT_KEY}_${userId}`);
    localStorage.removeItem(`${ATTEMPTS_KEY}_${userId}`);
    localStorage.removeItem(`${LOCKOUT_KEY}_${userId}`);
    // Keep the Auto-Lock switch/timeout for the next PIN setup.
    writePrefsMirror(userId, prefs, false);
    setHasPin(false);
    setIsLocked(false);
    broadcastAppLockChanged(userId);

    toast({
      title: 'PIN Removed',
      description: 'App lock has been disabled',
    });
  }, [userId, toast]);

  const changePin = useCallback(async (oldPin: string, newPin: string): Promise<boolean> => {
    const ok = await verifyPin(oldPin);
    if (!ok) {
      toast({
        title: 'Error',
        description: 'Current PIN is incorrect',
        variant: 'destructive',
      });
      return false;
    }
    // setupPin preserves the existing Auto-Lock switch and timeout.
    return setupPin(newPin);
  }, [verifyPin, setupPin, toast]);

  const setAutoLock = useCallback((enabled: boolean) => {
    if (!userId) return;
    const { prefs } = readStoredAppLock(userId);
    const next: AppLockPrefs = { ...prefs, autoLock: enabled };
    writePrefsMirror(userId, next);
    // Switching Auto-Lock on starts the timer from now, so it cannot
    // lock instantly because of activity from before it was enabled.
    // Switching it off stops future automatic locks; a lock already in
    // place still needs the PIN once.
    stampActivity(userId);
    lastActivityWriteRef.current = Date.now();
    setAutoLockState(enabled);
    broadcastAppLockChanged(userId);
  }, [userId]);

  const setAutoLockTimeout = useCallback((seconds: number) => {
    if (!userId) return;
    const timeoutSeconds = normalizeTimeoutSeconds(seconds);
    if (timeoutSeconds === null) return;
    const { prefs } = readStoredAppLock(userId);
    const next: AppLockPrefs = { ...prefs, timeoutSeconds };
    writePrefsMirror(userId, next);
    // Changing the time is activity: shortening it must not lock the
    // app on the spot. The new time applies from now / next reopen.
    stampActivity(userId);
    lastActivityWriteRef.current = Date.now();
    setAutoLockTimeoutState(timeoutSeconds);
    broadcastAppLockChanged(userId);
  }, [userId]);

  return {
    isLocked,
    hasPin,
    autoLock,
    autoLockTimeout,
    loading: authLoading || (userId !== null && loadedUserId !== userId),
    setupPin,
    verifyPin,
    lockApp,
    removePin,
    changePin,
    setAutoLock,
    setAutoLockTimeout,
  };
};
