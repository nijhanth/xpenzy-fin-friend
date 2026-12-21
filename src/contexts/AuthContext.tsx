import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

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


/**
 * Read the session Supabase persisted in localStorage, without any network.
 * Offline, getSession()/token refresh can hang or reject; the stored session
 * is still enough to open the app shell with last saved data. Shape-checked
 * so a corrupt entry can never crash startup.
 */
const readCachedSession = (): Session | null => {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
      const candidate = (parsed?.currentSession ?? parsed?.session ?? parsed) as Session | null;
      if (candidate && typeof candidate === 'object'
        && typeof candidate.access_token === 'string' && candidate.access_token
        && candidate.user && typeof candidate.user.id === 'string' && candidate.user.id) {
        return candidate;
      }
    }
  } catch { /* storage unavailable or corrupt: treat as signed out */ }
  return null;
};

const withAuthTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      setTimeout(() => reject(new Error('Auth check timed out')), ms);
    }),
  ]);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const applySession = (nextSession: Session | null) => {
      if (cancelled) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    };
    // Offline, a failed token refresh must not sign the user out into a
    // blank/landing screen: keep the stored session for the app shell.
    const applySessionOrCachedOffline = (nextSession: Session | null) => {
      if (nextSession) { applySession(nextSession); return; }
      if (!navigator.onLine) {
        const cached = readCachedSession();
        if (cached) { applySession(cached); return; }
      }
      applySession(null);
    };

    // Set up auth state listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (session) { applySession(session); return; }
        // Ignore a null INITIAL_SESSION while offline if a stored session
        // exists; a real sign-out online still clears the user.
        if ((event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') && !navigator.onLine && readCachedSession()) {
          applySession(readCachedSession());
          return;
        }
        applySession(null);
      }
    );

    // Detect return from the email confirmation link
    const url = new URL(window.location.href);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const linkError = hashParams.get('error_description') || url.searchParams.get('error_description');
    const cameFromConfirm = url.searchParams.get('confirmed') === '1';

    // Hard watchdog: loading must never spin forever (white screen).
    const watchdog = window.setTimeout(() => {
      applySessionOrCachedOffline(readCachedSession());
    }, 7000);

    // THEN check for existing session, with timeout + catch. Previously a
    // rejected/hung getSession() left loading=true forever offline.
    withAuthTimeout(supabase.auth.getSession(), 5000)
      .then(({ data: { session } }) => {
        if (cancelled) return;
        applySessionOrCachedOffline(session);

        if (linkError) {
          toast.error('Confirmation link problem', {
            description: linkError.includes('expired') || linkError.includes('invalid')
              ? 'This link has expired or was already used. Sign in, or sign up again to get a new link.'
              : linkError.replace(/\+/g, ' '),
          });
        } else if (cameFromConfirm && session) {
          toast.success('Email confirmed', { description: 'Welcome to Xpenzy — your account is ready.' });
        }
        if (linkError || cameFromConfirm) {
          url.searchParams.delete('confirmed');
          url.searchParams.delete('error_description');
          url.searchParams.delete('error');
          url.searchParams.delete('error_code');
          window.history.replaceState(null, '', url.pathname + url.search);
        }
      })
      .catch((error) => {
        console.error('Auth session check failed, using cached session if any:', error);
        applySessionOrCachedOffline(null);
      })
      .finally(() => window.clearTimeout(watchdog));

    return () => {
      cancelled = true;
      window.clearTimeout(watchdog);
      subscription.unsubscribe();
    };
  }, []);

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
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password
    });
    
    return { error };
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    return { error };
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth`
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