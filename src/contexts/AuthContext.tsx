import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { isFreshSignIn, readCachedSession, resolveAuthSession } from '@/lib/authSession';
import { markDeviceSignedInNow, registerCurrentDevice, revokeCurrentDevice } from '@/lib/userDevices';
import { clearUserLocalData, reconcileDriveOwner } from '@/lib/userIsolation';
import { disablePushForSignOut } from '@/lib/pushNotifications';
import { parsePasswordRecoveryLink } from '@/lib/passwordRecovery';
import { isAuthNetworkError } from '@/lib/authErrors';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (email: string, password: string, displayName?: string) => Promise<{ error: any; user: User | null; session: Session | null }>;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signOut: () => Promise<{ error: any }>;
  resetPassword: (email: string) => Promise<{ error: any }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};


const withAuthTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      setTimeout(() => reject(new Error('Auth check timed out')), ms);
    }),
  ]);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Seed synchronously from the stored session so a returning user opens
  // straight into the app; getSession() then confirms/refreshes in the
  // background instead of gating (or wrongly clearing) the first render.
  const [initialSession] = useState<Session | null>(() => readCachedSession());
  const [user, setUser] = useState<User | null>(initialSession?.user ?? null);
  const [session, setSession] = useState<Session | null>(initialSession);
  const [loading, setLoading] = useState(!initialSession);
  const explicitSignOutRef = useRef(false);
  const hadUserRef = useRef(Boolean(initialSession));
  const lastUserIdRef = useRef<string | null>(initialSession?.user?.id ?? null);

  useEffect(() => {
    let cancelled = false;
    const applySession = (nextSession: Session | null) => {
      if (cancelled) return;
      if (nextSession) hadUserRef.current = true;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    };
    // A null session from INITIAL_SESSION / getSession() timeout / network
    // error must not log the user out while a stored session still exists.
    // Supabase deletes storage before a genuine SIGNED_OUT, so re-reading
    // storage at decision time separates "slow check" from "really out".
    const applyResolved = (incoming: Session | null, event?: string) => {
      const resolved = resolveAuthSession(incoming, readCachedSession());
      if (!resolved && event === 'SIGNED_OUT' && hadUserRef.current && !explicitSignOutRef.current) {
        toast.error('Session expired', { description: 'Please sign in again to continue.' });
      }
      // Sign-out isolation: when a session genuinely ends (explicit
      // sign-out, another tab, sign-out-all, revoked device, expired
      // refresh token — all reach here with storage already empty),
      // delete the departing user's personal device-local data and
      // cancel this device's push subscription so their alerts (with
      // amounts) stop. A slow session check never reaches here with
      // a stored session present, so offline reopen is unaffected.
      // The server push row is deleted in signOut() itself, while
      // still authenticated; here only the local unsubscribe can run.
      const departingId = lastUserIdRef.current;
      if (!resolved && hadUserRef.current && departingId) {
        clearUserLocalData(departingId);
        void disablePushForSignOut(null);
      } else if (resolved && departingId && resolved.user.id !== departingId) {
        // Direct account switch without sign-out: same cleanup for
        // the previous account before the new one takes over.
        clearUserLocalData(departingId);
        void disablePushForSignOut(null);
      }
      if (resolved) lastUserIdRef.current = resolved.user.id;
      if (!resolved) { hadUserRef.current = false; lastUserIdRef.current = null; }
      applySession(resolved);
    };

    // Set up auth state listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        // SIGNED_IN also fires on session recovery (app open / return to
        // foreground). Only a login for a user who was not already signed
        // in here counts as fresh; otherwise the device registry's
        // "signed in at" keeps moving and cancels a revoke from another
        // device.
        if (event === 'SIGNED_IN' && nextSession
          && isFreshSignIn(lastUserIdRef.current, nextSession.user.id)) {
          markDeviceSignedInNow();
        }
        applyResolved(nextSession, event);
      },
    );

    // Detect return from the email confirmation link
    const url = new URL(window.location.href);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const linkError = hashParams.get('error_description') || url.searchParams.get('error_description');
    const cameFromConfirm = url.searchParams.get('confirmed') === '1';
    // Password-reset links are handled by the Auth page (set-new-password
    // or a plain expired-link retry). Don't toast them here as a generic
    // confirmation problem, and don't strip the URL before Auth reads it.
    const recoveryLink = parsePasswordRecoveryLink(url.search, url.hash);

    // Hard watchdog: loading must never spin forever (white screen), and it
    // must never clear a stored session either.
    const watchdog = window.setTimeout(() => applyResolved(null), 7000);

    // THEN check for existing session, with timeout + catch. A timeout or
    // rejection keeps the stored session; only empty storage signs out.
    withAuthTimeout(supabase.auth.getSession(), 5000)
      .then(({ data: { session: checkedSession } }) => {
        if (cancelled) return;
        applyResolved(checkedSession);

        if (linkError && !recoveryLink.isRecovery) {
          toast.error('Confirmation link problem', {
            description: linkError.includes('expired') || linkError.includes('invalid')
              ? 'This link has expired or was already used. Sign in, or sign up again to get a new link.'
              : linkError.replace(/\+/g, ' '),
          });
        } else if (cameFromConfirm && checkedSession) {
          toast.success('Email confirmed', { description: 'Welcome to Xpenzy — your account is ready.' });
        }
        if ((linkError && !recoveryLink.isRecovery) || cameFromConfirm) {
          url.searchParams.delete('confirmed');
          url.searchParams.delete('error_description');
          url.searchParams.delete('error');
          url.searchParams.delete('error_code');
          window.history.replaceState(null, '', url.pathname + url.search);
        }
      })
      .catch((error) => {
        console.error('Auth session check failed, keeping stored session if any:', error);
        applyResolved(null);
      })
      .finally(() => window.clearTimeout(watchdog));

    return () => {
      cancelled = true;
      window.clearTimeout(watchdog);
      subscription.unsubscribe();
    };
  }, []);

  // Signed-in devices registry: register this device on sign-in/app open
  // and sign this device out if it was revoked from another device.
  // Checks on open, focus, back-online and every minute; never while offline.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const check = async () => {
      // A sign-out started on this device marks its own registry row
      // revoked; that must not be read back as "signed out from another
      // device" while the sign-out is still finishing.
      if (explicitSignOutRef.current) return;
      const result = await registerCurrentDevice(user.id);
      if (!cancelled && result === 'revoked') {
        toast.error('Signed out', { description: 'This device was signed out from another device.' });
        explicitSignOutRef.current = true;
        await disablePushForSignOut(user.id);
        await supabase.auth.signOut({ scope: 'local' });
        clearUserLocalData(user.id);
        explicitSignOutRef.current = false;
        if (!cancelled) { setSession(null); setUser(null); setLoading(false); }
      }
    };
    void check();
    const interval = window.setInterval(() => { void check(); }, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The connected Google Drive email label belongs to one account:
  // clear it whenever a different account (or nobody) is signed in.
  useEffect(() => {
    reconcileDriveOwner(user?.id ?? null);
  }, [user?.id]);

  const signUp = async (email: string, password: string, displayName?: string) => {
    const redirectUrl = `${window.location.origin}/?confirmed=1`;
    
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          display_name: displayName
        }
      }
    });
    
    return { error, user: data.user, session: data.session };
  };

  const signIn = async (email: string, password: string) => {
    // A single dropped fetch (common on iOS PWA network transitions)
    // surfaces as "Failed to fetch" even with the correct password and
    // a healthy server. Retry once on a network-class failure only —
    // a real invalid-credentials answer is never retried — and cap
    // each attempt so sign-in cannot spin forever on a dead network.
    let error: any = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        ({ error } = await withAuthTimeout(
          supabase.auth.signInWithPassword({ email, password }),
          15000,
        ));
      } catch (timeoutError) {
        error = timeoutError;
      }
      if (!error || !isAuthNetworkError(error) || attempt === 1) break;
      await new Promise((resolve) => { setTimeout(resolve, 800); });
    }
    if (!error) markDeviceSignedInNow();
    return { error };
  };

  const signOut = async () => {
    explicitSignOutRef.current = true;
    const departingId = user?.id ?? lastUserIdRef.current;
    // Delete this device's push row + cancel the subscription first,
    // while still authenticated, so the previous user's alerts stop
    // reaching this phone. Best-effort: never blocks sign-out.
    await disablePushForSignOut(departingId);
    // Mark only this device signed out in the registry, while still
    // authenticated, so the Signed-in devices list stays truthful.
    // Best-effort with a timeout: offline sign-out must still work.
    if (departingId) {
      try { await withAuthTimeout(revokeCurrentDevice(departingId), 4000); } catch { /* registry only */ }
    }
    let error: any = null;
    try {
      // scope 'local' is essential: supabase-js defaults signOut() to
      // 'global', which revokes every refresh token for the account —
      // signing out on this phone was logging the user out on every
      // other device too. 'local' ends only this device's session;
      // "Sign out all devices" in Security passes 'global' explicitly.
      ({ error } = await withAuthTimeout(supabase.auth.signOut({ scope: 'local' }), 8000));
    } catch (timeoutError) {
      error = timeoutError;
    }
    if (error) {
      // Offline / server unreachable: signing out on this device must
      // still work (shared phone), so retry the local sign-out once.
      const { error: localError } = await supabase.auth.signOut({ scope: 'local' });
      error = localError;
    }
    if (!error) {
      // Finance/AI/notification/Drive caches for this account are
      // deleted; owner-tagged queued offline changes stay hidden and
      // sync only if this same account signs back in.
      clearUserLocalData(departingId);
      hadUserRef.current = false;
      lastUserIdRef.current = null;
      setSession(null);
      setUser(null);
      setLoading(false);
    }
    explicitSignOutRef.current = false;
    return { error };
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth?mode=reset-password`
    });
    
    return { error };
  };

  const value = {
    user,
    session,
    loading,
    signUp,
    signIn,
    signOut,
    resetPassword
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};