import { readCachedSession } from '@/lib/authSession';

// Sign-out isolation (Batch 1 trust fix #1).
//
// A phone can be shared: user A signs out, user B signs in on the same
// device. Anything personal kept in localStorage must therefore be
// either (a) stored under a key that includes the owner's user id and
// only ever read for that same id, or (b) deleted when its owner signs
// out. The old code used single unscoped keys for the offline finance
// cache, notes cache, AI consent/learned cache and notification
// prefs, so B inherited A's balances, AI consent and alert settings,
// and the device kept receiving A's push notifications with amounts.
//
// Legacy unscoped keys are never migrated to whoever happens to be
// signed in now — that is exactly the leak being fixed (A may have
// signed out under the old code and B signed in before this update).
// They are deleted on sight; the server copy reloads on next online
// load, and owner-tagged queued offline rows are kept separately.

export const financeCacheKey = (userId: string) => `xpenzy-offline-financial-data:${userId}`;
export const notesCacheKey = (userId: string) => `xpenzy-offline-notes:${userId}`;
export const aiConsentKey = (userId: string) => `xpenzy-ai-data-use-accepted:${userId}`;
export const aiLearnedKey = (userId: string) => `xpenzy-ai-learned:${userId}`;
export const notificationPrefsKey = (userId: string) => `xpenzy-notification-prefs:${userId}`;
export const notificationReadKey = (userId: string) => `xpenzy-notification-read:${userId}`;
export const noSpendDatesKey = (userId: string) => `xpenzy-no-spend-dates:${userId}`;

/** Pre-isolation keys with no owner. Deleted, never read or migrated. */
export const LEGACY_UNSCOPED_KEYS = [
  'xpenzy-offline-financial-data',
  'xpenzy-offline-notes',
  'xpenzy-ai-data-use-accepted',
  'xpenzy-ai-learned',
  'xpenzy-notification-prefs',
  'xpenzy-notification-read',
  'xpenzy-no-spend-dates',
] as const;

const removeKeys = (keys: readonly string[]) => {
  try { keys.forEach((key) => localStorage.removeItem(key)); } catch { /* storage unavailable */ }
};

export const clearLegacyUnscopedPersonalData = () => removeKeys(LEGACY_UNSCOPED_KEYS);

/**
 * The user id of the session Supabase persisted on this device, read
 * synchronously without network. Null when signed out. This is the
 * owner every device-local cache must match before it may be shown.
 */
export const currentStoredUserId = (): string | null =>
  readCachedSession()?.user?.id ?? null;

/** A queued offline op may only be shown to / synced for its owner.
 *  Ops queued before owner-tagging have no userId: owner unknown, so
 *  they are treated as another account's — hidden and never synced —
 *  rather than handed to whoever signs in next. */
export const isOwnedByUser = (
  op: { userId?: string } | null | undefined,
  userId: string | null | undefined,
): boolean => Boolean(userId) && op?.userId === userId;

// --- AI consent, per account -------------------------------------------
// Kept (scoped) across sign-out so the same user is not asked again on
// every sign-in, but a different account on this phone never inherits
// it and must consent for itself.
export const hasAiDataUseConsent = (userId: string | null | undefined): boolean => {
  removeKeys(['xpenzy-ai-data-use-accepted']);
  if (!userId) return false;
  try { return localStorage.getItem(aiConsentKey(userId)) === 'yes'; } catch { return false; }
};

export const grantAiDataUseConsent = (userId: string | null | undefined) => {
  if (!userId) return;
  try { localStorage.setItem(aiConsentKey(userId), 'yes'); } catch { /* session only */ }
};

// --- Google Drive label -------------------------------------------------
// The Drive backup code stores the connected Google email under an
// unscoped key. An owner marker records which Xpenzy account it was
// connected under; when a different account is signed in (or nobody),
// the label/period/last-backup are cleared so B never sees A's Drive
// email. The backup flow itself is untouched.
const DRIVE_KEYS = ['xpenzy-drive-account', 'xpenzy-drive-backup-period', 'xpenzy-last-drive-backup'];
const DRIVE_OWNER_KEY = 'xpenzy-drive-owner';

export const reconcileDriveOwner = (userId: string | null | undefined) => {
  try {
    if (!userId) {
      removeKeys([...DRIVE_KEYS, DRIVE_OWNER_KEY]);
      return;
    }
    if (localStorage.getItem(DRIVE_OWNER_KEY) !== userId) {
      removeKeys(DRIVE_KEYS);
      localStorage.setItem(DRIVE_OWNER_KEY, userId);
    }
  } catch { /* storage unavailable */ }
};

/**
 * Delete the departing user's personal device-local data on explicit
 * sign-out (also used when the session genuinely ends: revoked device,
 * sign-out-all, expired refresh token). Deliberately NOT cleared:
 * - the offline queue: ops are owner-tagged, hidden from other
 *   accounts, and sync when their owner signs back in — deleting them
 *   would silently lose unsynced saves;
 * - the per-account AI consent and new-user-tour flags (scoped keys,
 *   no financial data, and re-asking the same user helps nobody);
 * - device-level preferences with no personal data (theme, background,
 *   news language/state, AI voice/language choice).
 * Push unsubscription is handled separately in pushNotifications.ts
 * because the server row must be deleted while still authenticated.
 */
export const clearUserLocalData = (userId: string | null | undefined) => {
  clearLegacyUnscopedPersonalData();
  removeKeys([...DRIVE_KEYS, DRIVE_OWNER_KEY]);
  // Unscoped personal leftovers: last-used category/payment mode,
  // recurring-expense rules (names + amounts), dormant waiting
  // approvals (SMS amounts), load diagnostics + cache-age meta.
  removeKeys([
    'xpenzy:last-category',
    'xpenzy:last-payment-mode',
    'xpenzy-recurring-expenses',
    'xpenzy-waiting-approvals',
    'xpenzy-waiting-approvals-enabled',
    'xpenzy-last-load-error',
    'privacy-preferences',
    'xpenzy-offline-financial-data-meta',
  ]);
  try {
    // Cached AI voice audio is keyed by the spoken text itself, which
    // can contain amounts and category names.
    const voiceKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith('xpenzy-voice-cache:')) voiceKeys.push(key);
    }
    removeKeys(voiceKeys);
  } catch { /* storage unavailable */ }
  if (!userId) return;
  removeKeys([
    financeCacheKey(userId),
    notesCacheKey(userId),
    aiLearnedKey(userId),
    notificationPrefsKey(userId),
    notificationReadKey(userId),
    noSpendDatesKey(userId),
    // Already per-user keys owned by other modules (settings cache
    // holds display name + AI memories; devices cache holds device
    // names): cleared here so they do not outlive sign-out.
    `xpenzy-settings-cache:${userId}`,
    `xpenzy:devices-cache:${userId}`,
    `xpenzy-opening-balance-${userId}`,
    `privacy-preferences:${userId}`,
  ]);
};
