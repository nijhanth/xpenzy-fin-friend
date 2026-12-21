import type { Session } from '@supabase/supabase-js';

/**
 * Read the session Supabase persisted in localStorage, without any network.
 * getSession()/token refresh can hang or reject on a slow connection; the
 * stored session is still enough to open the app shell with last saved data.
 * Shape-checked so a corrupt entry can never crash startup.
 */
export const readCachedSession = (
  storage: Pick<Storage, 'length' | 'key' | 'getItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
): Session | null => {
  if (!storage) return null;
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
      const candidate = (parsed?.currentSession ?? parsed?.session ?? parsed) as Session | null;
      if (!candidate || typeof candidate !== 'object'
        || typeof candidate.access_token !== 'string' || !candidate.access_token) continue;
      // Newer Supabase clients may keep the user under a sibling `-user` key.
      if (!candidate.user?.id) {
        try {
          const userRaw = storage.getItem(`${key}-user`);
          const userParsed = userRaw ? JSON.parse(userRaw) as { user?: Session['user'] } : null;
          if (userParsed?.user?.id) candidate.user = userParsed.user;
        } catch { /* keep looking */ }
      }
      if (candidate.user && typeof candidate.user.id === 'string' && candidate.user.id) {
        return candidate;
      }
    }
  } catch { /* storage unavailable or corrupt: treat as signed out */ }
  return null;
};

/**
 * Decide what session the UI should show.
 *
 * A null result is NOT proof of sign-out: INITIAL_SESSION can fire before
 * storage recovery finishes, and getSession() can time out or reject on a
 * slow network while a perfectly valid session sits in localStorage. The old
 * code cleared the user in those cases (online), which looked like an
 * automatic logout and bounced the user to the landing page.
 *
 * Supabase removes the stored session BEFORE emitting a genuine SIGNED_OUT
 * (explicit sign-out, another tab signing out, or an invalid/expired refresh
 * token being discarded). So: keep the cached session while it still exists
 * in storage, and only clear when storage is actually empty.
 */
export const resolveAuthSession = (
  incoming: Session | null,
  cached: Session | null,
): Session | null => incoming ?? cached ?? null;
