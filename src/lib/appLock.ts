// Pure App Lock decision logic, kept free of React/localStorage so the
// lock rules can be simulated in tests (appLock.test.mjs).
//
// App Lock is a PIN gate only. Nothing here signs the user out or touches
// the auth session: locking and unlocking never clear stored credentials,
// so an offline reopen can lock and still keep the saved session/data.

export interface AppLockPrefs {
  /** Auto-Lock switch. Off = the app never locks by itself. */
  autoLock: boolean;
  /** Seconds away/inactive before locking. 0 = immediately on reopen. */
  timeoutSeconds: number;
}

export const DEFAULT_APP_LOCK_PREFS: AppLockPrefs = {
  autoLock: true,
  timeoutSeconds: 300,
};

/** Timeout choices shown in Security settings (seconds). */
export const APP_LOCK_TIMEOUT_OPTIONS = [0, 60, 300, 900, 1800] as const;

export const normalizeTimeoutSeconds = (value: unknown): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
};

interface StoredPrefsShape {
  auto_lock?: unknown;
  auto_lock_timeout?: unknown;
}

const prefsFromStored = (stored: StoredPrefsShape | null | undefined): Partial<AppLockPrefs> => {
  if (!stored || typeof stored !== 'object') return {};
  const prefs: Partial<AppLockPrefs> = {};
  if (typeof stored.auto_lock === 'boolean') prefs.autoLock = stored.auto_lock;
  const timeout = normalizeTimeoutSeconds(stored.auto_lock_timeout);
  if (timeout !== null) prefs.timeoutSeconds = timeout;
  return prefs;
};

/**
 * Resolve the effective Auto-Lock preferences from the two places they
 * have historically been stored:
 *  - `xpenzy_security_settings_<userId>` — what the Security screen showed
 *    and edited (auto_lock switch + timeout). This is what the user last
 *    saw/chose, so it wins when present. In particular, changing the PIN
 *    used to reset the app-lock copy to 5 minutes while the screen still
 *    showed the chosen time; the screen's value is the intended one.
 *  - `xpenzy_app_lock_<userId>` — the PIN record, which also carries a
 *    mirrored copy of the preferences going forward.
 */
export const resolveAppLockPrefs = (
  appLockStored: StoredPrefsShape | null | undefined,
  securityStored: StoredPrefsShape | null | undefined,
): AppLockPrefs => ({
  ...DEFAULT_APP_LOCK_PREFS,
  ...prefsFromStored(appLockStored),
  ...prefsFromStored(securityStored),
});

export type AppLockCheckReason = 'launch' | 'foreground' | 'inactivity' | 'sync';

export interface ShouldAutoLockInput {
  hasPin: boolean;
  autoLock: boolean;
  timeoutSeconds: number;
  /** Epoch ms of last interaction / unlock / PIN setup, or null if unknown. */
  lastActiveAt: number | null;
  now: number;
  reason: AppLockCheckReason;
}

/**
 * Should the app lock by itself right now?
 *
 * - No PIN, or Auto-Lock switch off: never (manual "Lock App Now" is a
 *   separate, persisted state — see resolveIsLocked).
 * - Timeout 0 ("Immediately"): locks on launch and on every return from
 *   the background, but not while the user is actively using the app
 *   (inactivity checks must not re-lock right after unlocking).
 * - Unknown last-active time on launch/foreground: lock. The time away
 *   cannot be proven short (e.g. records written before this fix), and
 *   unlocking stamps a fresh activity time.
 * - Otherwise: lock once the elapsed time since last activity is
 *   greater than the chosen timeout. A last-active time in the future
 *   (device clock moved backwards) does not lock.
 * - 'sync' (a settings/state refresh, not a reopen) never locks by
 *   itself; it only reflects the persisted lock state.
 */
export const shouldAutoLock = ({
  hasPin,
  autoLock,
  timeoutSeconds,
  lastActiveAt,
  now,
  reason,
}: ShouldAutoLockInput): boolean => {
  if (!hasPin || !autoLock) return false;
  if (reason === 'sync') return false;

  const timeout = normalizeTimeoutSeconds(timeoutSeconds) ?? DEFAULT_APP_LOCK_PREFS.timeoutSeconds;

  if (timeout === 0) {
    return reason === 'launch' || reason === 'foreground';
  }

  if (lastActiveAt === null || !Number.isFinite(lastActiveAt)) {
    return reason === 'launch' || reason === 'foreground';
  }

  const elapsedMs = now - lastActiveAt;
  if (elapsedMs < 0) return false;
  return elapsedMs > timeout * 1000;
};

export interface ResolveIsLockedInput extends ShouldAutoLockInput {
  /** Persisted manual/auto lock state (`xpenzy_lock_state_<userId>`). */
  persistedLocked: boolean;
}

/**
 * A persisted lock (manual "Lock App Now", or an earlier auto-lock) stays
 * locked until the PIN is entered — even if Auto-Lock is switched off
 * afterwards. Turning Auto-Lock off only stops future automatic locks.
 */
export const resolveIsLocked = (input: ResolveIsLockedInput): boolean =>
  input.hasPin && (input.persistedLocked || shouldAutoLock(input));

export interface AppLockStoredSettings {
  pin_hash: string;
  salt: string;
  is_locked: boolean;
  auto_lock: boolean;
  auto_lock_timeout: number;
}

/**
 * Build the stored PIN record for setup / PIN change. The existing
 * Auto-Lock switch and timeout are carried over unchanged — changing
 * the PIN must not reset the timeout to 5 minutes.
 */
export const buildAppLockSettings = ({
  pinHash,
  salt,
  prefs,
}: {
  pinHash: string;
  salt: string;
  prefs: AppLockPrefs;
}): AppLockStoredSettings => ({
  pin_hash: pinHash,
  salt,
  is_locked: false,
  auto_lock: prefs.autoLock,
  auto_lock_timeout: normalizeTimeoutSeconds(prefs.timeoutSeconds) ?? DEFAULT_APP_LOCK_PREFS.timeoutSeconds,
});
