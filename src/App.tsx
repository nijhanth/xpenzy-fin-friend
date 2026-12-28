import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { Suspense, lazy, useEffect, useState, type ComponentType } from "react";
import { useConnectivityState } from "@/lib/connectivity";
import { useLastQueueDrainedAt, usePendingSyncCount, useQueueSyncState } from "@/lib/offlineQueue";
import { trackVisit } from "@/lib/visitorSource";
// Index static: dynamic Index chunk fetch failure showed error screen after deploy.
import Index from "./pages/Index";
// Route-level code splitting: opening the app must not download and
// parse every page (landing, admin, guides, legal, auth) first. The
// boot shell showed "taking too long" on phones when one 3.4 MB
// bundle had to arrive before React could mount.
// After a deploy, an old cached shell can point at a chunk hash that
// no longer exists: the dynamic import rejects and the whole app fell
// to "Something went wrong" / page not opened. Reload once (fresh
// shell + chunks) instead; a session flag stops any reload loop.
const lazyWithRetry = <T extends ComponentType<never>>(
  load: () => Promise<{ default: T }>,
) => lazy(async () => {
  try {
    const loaded = await load();
    sessionStorage.removeItem('xpenzy_chunk_reload');
    return loaded;
  } catch (error) {
    const KEY = 'xpenzy_chunk_reload';
    if (!sessionStorage.getItem(KEY)) {
      sessionStorage.setItem(KEY, '1');
      // A plain reload can be served the same stale shell by the
      // service worker, which points at the same missing chunk and
      // lands on "Something went wrong". Drop app-shell caches and
      // unregister the worker first so reload fetches current build.
      // User data is in localStorage/Supabase, not Cache Storage.
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
        }
        if ('serviceWorker' in navigator) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map((r) => r.unregister()));
        }
      } catch { /* best effort; reload regardless */ }
      window.location.reload();
      // Keep Suspense pending while the reload happens.
      return new Promise<{ default: T }>(() => {});
    }
    throw error;
  }
});
const Landing = lazyWithRetry(() => import("./pages/Landing"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound"));
const Admin = lazyWithRetry(() => import("./pages/Admin"));
const Auth = lazyWithRetry(() => import("./pages/Auth").then((m) => ({ default: m.Auth })));
const PrivacyPolicy = lazyWithRetry(() => import("./pages/Legal").then((m) => ({ default: m.PrivacyPolicy })));
const TermsAndConditions = lazyWithRetry(() => import("./pages/Legal").then((m) => ({ default: m.TermsAndConditions })));
const RefundPolicy = lazyWithRetry(() => import("./pages/Legal").then((m) => ({ default: m.RefundPolicy })));
const AboutPage = lazyWithRetry(() => import("./pages/PublicPages").then((m) => ({ default: m.AboutPage })));
const ContactPage = lazyWithRetry(() => import("./pages/PublicPages").then((m) => ({ default: m.ContactPage })));
const GuidesPage = lazyWithRetry(() => import("./pages/PublicPages").then((m) => ({ default: m.GuidesPage })));
const GuidePage = lazyWithRetry(() => import("./pages/PublicPages").then((m) => ({ default: m.GuidePage })));
const RouteLoading = () => (
  <div className="min-h-screen bg-background flex items-center justify-center" role="status" aria-label="Loading">
    <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-primary"></div>
  </div>
);
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { PrivacyProvider } from "@/contexts/PrivacyContext";
import { LanguageProvider } from "@/i18n/language";
import { FinancialProvider } from "@/contexts/FinancialContext";
import { useNoteReminders } from "./hooks/useNoteReminders";
import { loadNotificationPrefs } from "@/lib/notificationCenter";
import { installNotificationSoundUnlock, normalizeNotificationSound, playNotificationChime } from "@/lib/notificationSound";
import { useAppLock } from "./hooks/useAppLock";
import { AppLockScreen } from "./components/ui/app-lock-screen";
import { PendingSyncDialog } from "@/components/PendingSyncDialog";
import { parsePasswordRecoveryLink } from "@/lib/passwordRecovery";
import { installKeyboardFieldVisibility } from "@/lib/keyboardVisibility";

const queryClient = new QueryClient();

const NotificationProvider = ({ children }: { children: React.ReactNode }) => {
  useNoteReminders();
  useEffect(() => {
    // Audio needs a user gesture first; prime on first tap/keypress.
    installNotificationSoundUnlock();
    // Push received while the app is open: the service worker shows
    // a silent notification and asks us to play the selected Xpenzy
    // tone, so the phone default and app tone never ring together.
    const onServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'xpenzy:notification-sound') return;
      const sound = event.data.soundChoice
        ? normalizeNotificationSound(event.data.soundChoice)
        : loadNotificationPrefs().sound;
      playNotificationChime(sound, String(event.data.tag || 'push'));
    };
    navigator.serviceWorker?.addEventListener('message', onServiceWorkerMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onServiceWorkerMessage);
  }, []);
  return <>{children}</>;
};

const AppLockWrapper = ({ children }: { children: React.ReactNode }) => {
  const { isLocked, hasPin, loading } = useAppLock();

  // Never flash the app's data while the lock state is still being
  // read, and let the shared lock state alone decide: a one-time
  // "unlocked" flag here would block every later auto/manual lock in
  // the same session. Locking is a PIN gate only, not a sign-out.
  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-primary"></div>
      </div>
    );
  }
  if (hasPin && isLocked) {
    return <AppLockScreen />;
  }

  return <>{children}</>;
};

const OfflineScreen = () => (
  <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 p-6 text-center">
    <div className="text-4xl" aria-hidden="true">🌿</div>
    <h1 className="text-xl font-bold">Xpenzy</h1>
    <p className="max-w-sm text-sm text-muted-foreground">
      You are offline. Connect to the internet and sign in once — after that,
      Xpenzy opens offline with your last saved data.
    </p>
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="min-h-12 rounded-full bg-primary px-6 font-semibold text-primary-foreground"
    >
      Retry
    </button>
  </div>
);

const AppRoutes = () => {
  const { user, loading } = useAuth();
  const location = useLocation();
  useEffect(()=>{ if(!location.pathname.startsWith('/app')&&!location.pathname.startsWith('/admin')) void trackVisit(); },[location.pathname]);
  const connectivity = useConnectivityState();
  const online = connectivity !== 'offline';
  const pendingSync = usePendingSyncCount();
  const queueState = useQueueSyncState();
  const lastDrainedAt = useLastQueueDrainedAt();
  // Brief "Synced ✓" after the queue drains through a real sync, so the
  // banner does not just vanish and leave "did it save?" unanswered.
  const [showSynced, setShowSynced] = useState(false);
  const [pendingSyncOpen, setPendingSyncOpen] = useState(false);
  useEffect(() => {
    if (!lastDrainedAt || pendingSync > 0 || connectivity === 'offline') {
      setShowSynced(false);
      return;
    }
    const remaining = 3500 - (Date.now() - lastDrainedAt);
    if (remaining <= 0) { setShowSynced(false); return; }
    setShowSynced(true);
    const timer = window.setTimeout(() => setShowSynced(false), remaining);
    return () => window.clearTimeout(timer);
  }, [lastDrainedAt, pendingSync, connectivity]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-primary"></div>
      </div>
    );
  }

  const currentPath = location.pathname;
  const authMode = new URLSearchParams(location.search).get('mode');
  // A password-reset email link creates a recovery session. It must land
  // on "set new password", not be redirected into the app as a login.
  const recoveryLink = parsePasswordRecoveryLink(location.search, location.hash);
  // Signed out + offline: a clear screen with Retry, not a sign-in form
  // that can only fail (or a blank redirect loop).
  if (!user && !online && (currentPath === '/app' || currentPath === '/auth')) {
    return <OfflineScreen />;
  }
  if (user && (currentPath === '/' || (currentPath === '/auth' && !recoveryLink.isRecovery))) {
    return <Navigate to="/app" replace />;
  }
  if (!user && currentPath === '/app') {
    return <Navigate to="/" replace />;
  }
  if (!user && currentPath === '/auth' && !authMode && !recoveryLink.isRecovery) {
    return <Navigate to="/" replace />;
  }

  return (
    <>
      {/* Offline banner only on *verified* offline (two failed probes).
          Launch starts 'unknown': no banner flash while checking, and a
          pending queue online/unknown reads "Syncing", never offline. */}
      {(connectivity === 'offline' || pendingSync > 0 || showSynced) && (() => {
        const bannerText = connectivity === 'offline'
          ? pendingSync > 0
            ? `Saved in phone · will sync when online · ${pendingSync} change${pendingSync === 1 ? '' : 's'} waiting`
            : 'You are offline — showing last saved data. Anything you save will sync later.'
          : pendingSync > 0
            ? queueState === 'error'
              ? `${pendingSync} change${pendingSync === 1 ? '' : 's'} could not sync yet — saved in phone`
              : `Syncing ${pendingSync} change${pendingSync === 1 ? '' : 's'}…`
            : 'Synced ✓';
        const bannerClass = `fixed inset-x-0 top-0 z-[100] w-full px-4 pb-1.5 pt-[calc(env(safe-area-inset-top)+0.375rem)] text-center text-xs font-semibold text-white ${connectivity === 'offline' || queueState === 'error' ? 'bg-amber-500' : 'bg-emerald-600'}`;
        // Tap opens the Pending sync list (retry / edit / discard each
        // waiting change). The brief "Synced ✓" stays a plain status.
        return pendingSync > 0 || connectivity === 'offline' ? (
          <button
            type="button"
            aria-live="polite"
            aria-label={`${bannerText}. Tap to see pending sync changes.`}
            onClick={() => setPendingSyncOpen(true)}
            className={`${bannerClass} min-h-8 cursor-pointer`}
          >
            {bannerText} · Tap to view
          </button>
        ) : (
          <div role="status" aria-live="polite" className={bannerClass}>{bannerText}</div>
        );
      })()}
      <PendingSyncDialog open={pendingSyncOpen} onOpenChange={setPendingSyncOpen} />
    <Suspense fallback={<RouteLoading />}>
    <Routes>
      <Route path="/" element={typeof window !== "undefined" && window.location.hostname.startsWith("admin.") ? <Navigate to="/admin" replace /> : <Landing />} />
      <Route path="/app" element={
        <AppLockWrapper>
          <Index />
        </AppLockWrapper>
      } />
      <Route path="/auth" element={<Auth onAuthSuccess={() => window.location.href = "/app"} />} />
      <Route path="/admin" element={user ? <Admin /> : <Navigate to="/auth?mode=signin" replace />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/guides" element={<GuidesPage />} />
      <Route path="/guides/:slug" element={<GuidePage />} />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsAndConditions />} />
      <Route path="/refund" element={<RefundPolicy />} />
      <Route path="/refund-policy" element={<RefundPolicy />} />
      {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
    </>
  );
};

const App = () => {
  // Keep the focused field visible above the phone keyboard on
  // every page/dialog, and publish the visual viewport size for
  // dialog sizing (see lib/keyboardVisibility).
  useEffect(() => installKeyboardFieldVisibility(), []);
  return (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <LanguageProvider>
      <PrivacyProvider>
        <FinancialProvider>
          <NotificationProvider>
            <ThemeProvider attribute="class" defaultTheme="light" enableSystem storageKey="vite-ui-theme">
              <TooltipProvider>
                <Toaster />
                <Sonner />
                <BrowserRouter>
                  <AppRoutes />
                </BrowserRouter>
              </TooltipProvider>
            </ThemeProvider>
          </NotificationProvider>
        </FinancialProvider>
      </PrivacyProvider>
      </LanguageProvider>
    </AuthProvider>
  </QueryClientProvider>
  );
};

export default App;
