import { Suspense, lazy, useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { AppLayout } from '@/components/layout/AppLayout';
import type { AddKind } from '@/components/layout/BottomNavigation';
import { Dashboard } from './Dashboard';
// Screen-level code splitting: only Dashboard (first screen) loads
// with the app. Other screens load on first tap, so opening the app
// no longer downloads/parses every screen before React can mount.
const Auth = lazy(() => import('./Auth').then((m) => ({ default: m.Auth })));
const Home = lazy(() => import('./Home').then((m) => ({ default: m.Home })));
const Income = lazy(() => import('./Income').then((m) => ({ default: m.Income })));
const Expenses = lazy(() => import('./Expenses').then((m) => ({ default: m.Expenses })));
const Budget = lazy(() => import('./Budget').then((m) => ({ default: m.Budget })));
const Savings = lazy(() => import('./Savings').then((m) => ({ default: m.Savings })));
const Investments = lazy(() => import('./Investments').then((m) => ({ default: m.Investments })));
const Calendar = lazy(() => import('./Calendar').then((m) => ({ default: m.Calendar })));
const Reports = lazy(() => import('./Reports').then((m) => ({ default: m.Reports })));
const Notes = lazy(() => import('./Notes').then((m) => ({ default: m.Notes })));
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));
const Subscription = lazy(() => import('./Subscription').then((m) => ({ default: m.Subscription })));
const News = lazy(() => import('./News').then((m) => ({ default: m.News })));
const WaitingApprovals = lazy(() => import('./WaitingApprovals').then((m) => ({ default: m.WaitingApprovals })));
const LendBorrow = lazy(() => import('./LendBorrow').then((m) => ({ default: m.LendBorrow })));
const ExpenseForm = lazy(() => import('@/components/forms/ExpenseForm').then((m) => ({ default: m.ExpenseForm })));
const IncomeForm = lazy(() => import('@/components/forms/IncomeForm').then((m) => ({ default: m.IncomeForm })));
const AppUpdatePopup = lazy(() => import('@/components/AppUpdatePopup').then((m) => ({ default: m.AppUpdatePopup })));
const NewUserTour = lazy(() => import('@/components/onboarding/NewUserTour').then((m) => ({ default: m.NewUserTour })));
const ScreenLoading = () => (
  <div className="flex min-h-[50dvh] items-center justify-center" role="status" aria-label="Loading">
    <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary"></div>
  </div>
);
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { OPEN_REMINDER_EVENT, reminderIdFromSearch, requestReminderFocus } from '@/lib/reminderHighlight';
import { requestAppUpdatesFocus } from '@/lib/appUpdateNotification';

const KNOWN_SCREENS = new Set([
  'dashboard', 'home', 'income', 'expenses', 'savings', 'investments',
  'calendar', 'budget', 'news', 'waiting', 'lend-borrow', 'reports', 'subscription',
  'notes', 'security', 'settings',
]);

/** Deep link, e.g. a push tap: /app?screen=notes&reminder=<id>. */
const initialScreenFromUrl = (): string => {
  try {
    const params = new URLSearchParams(window.location.search);
    if (reminderIdFromSearch(window.location.search)) return 'notes';
    const screen = params.get('screen');
    return screen && KNOWN_SCREENS.has(screen) ? screen : 'dashboard';
  } catch {
    return 'dashboard';
  }
};

const Index = () => {
  const [currentScreen, setCurrentScreen] = useState(initialScreenFromUrl);
  const [addOpen, setAddOpen] = useState(false);
  const [addIncomeOpen, setAddIncomeOpen] = useState(false);
  // Central Add menu target waiting for its page to mount (see handleAdd).
  const [pendingAdd, setPendingAdd] = useState<{ screen: string; selector: string } | null>(null);
  const [reportType, setReportType] = useState<'overview' | 'expenses' | 'income'>('overview');
  const { user, loading } = useAuth();
  const appUpdate = useAppUpdate();

  // Every page opens from the top when switching screens.
  useLayoutEffect(() => {
    if (currentScreen === 'notes' && reminderIdFromSearch(window.location.search)) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [currentScreen]);

  // Central Add menu. Expense/Income forms live here, so they open in
  // place from any screen. The other four add flows live on their own
  // pages, so route there first, then press that page's existing Add
  // button (the stable data-tour hooks the tour already relies on).
  // Polling covers pages that mount a loading spinner first (Reminders)
  // or keep Add disabled until a plan-limit check finishes (Investments,
  // Savings); if the button stays disabled (limit reached) we simply
  // land on the page, where the limit is explained.
  const handleAdd = useCallback((kind: AddKind) => {
    if (kind === 'expense') { setPendingAdd(null); setAddOpen(true); return; }
    if (kind === 'income') { setPendingAdd(null); setAddIncomeOpen(true); return; }
    const targets: Record<string, { screen: string; selector: string }> = {
      savings: { screen: 'savings', selector: '[data-tour="add-goal"]' },
      investment: { screen: 'investments', selector: '[data-tour="add-investment"]' },
      reminder: { screen: 'notes', selector: '[data-tour="add-reminder"]' },
      budget: { screen: 'budget', selector: '[data-tour="add-budget"]' },
      lend: { screen: 'lend-borrow', selector: '[data-tour="add-lend"]' },
      borrow: { screen: 'lend-borrow', selector: '[data-tour="add-borrow"]' },
    };
    const target = targets[kind];
    setPendingAdd(target);
    setCurrentScreen(target.screen);
  }, []);

  useEffect(() => {
    if (!pendingAdd || pendingAdd.screen !== currentScreen) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      const button = document.querySelector<HTMLButtonElement>(pendingAdd.selector);
      if (button && !button.disabled) {
        window.clearInterval(timer);
        setPendingAdd(null);
        button.click();
      } else if (attempts >= 40) { // ~4.8s: page loaded, button still unavailable
        window.clearInterval(timer);
        setPendingAdd(null);
      }
    }, 120);
    return () => window.clearInterval(timer);
  }, [pendingAdd, currentScreen]);

  // Manual tab change cancels a pending central-Add target.
  const handleTabChange = useCallback((tab: string) => {
    setPendingAdd(null);
    setCurrentScreen(tab);
  }, []);

  // AI tip action buttons open the related page.
  useEffect(() => {
    const onNavigate = (event: Event) => {
      const screen = (event as CustomEvent<string>).detail;
      if (screen) { setCurrentScreen(screen); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    };
    window.addEventListener('xpenzy:navigate', onNavigate);
    return () => window.removeEventListener('xpenzy:navigate', onNavigate);
  }, []);

  // Notification / badge tap: open Reminders on the exact reminder.
  useEffect(() => {
    const showReminders = () => {
      setPendingAdd(null);
      setCurrentScreen('notes');
    };
    // In-app taps already stored the focus via requestReminderFocus.
    const onOpenReminder = () => showReminders();
    const onServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === 'xpenzy:open-app-updates') {
        // App-update notification tap: Settings, scrolled to the
        // App updates card (flag + event handled in Settings).
        requestAppUpdatesFocus();
        setPendingAdd(null);
        setCurrentScreen('settings');
        return;
      }
      if (event.data?.type !== 'xpenzy:open-reminder') return;
      requestReminderFocus(event.data.reminderId || null);
      showReminders();
    };
    window.addEventListener(OPEN_REMINDER_EVENT, onOpenReminder);
    navigator.serviceWorker?.addEventListener('message', onServiceWorkerMessage);
    return () => {
      window.removeEventListener(OPEN_REMINDER_EVENT, onOpenReminder);
      navigator.serviceWorker?.removeEventListener('message', onServiceWorkerMessage);
    };
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      // Redirect to auth page if not authenticated
      window.location.href = '/auth';
    }
  }, [user, loading]);

  // Show loading state while checking authentication
  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-primary"></div>
      </div>
    );
  }

  // Show auth page if not authenticated
  if (!user) {
    return <Suspense fallback={<ScreenLoading />}><Auth onAuthSuccess={() => window.location.reload()} /></Suspense>;
  }

  const renderScreen = () => {
    switch (currentScreen) {
      case 'dashboard':
        return <Dashboard onAdd={() => setAddOpen(true)} onAddIncome={() => setAddIncomeOpen(true)} onNavigate={setCurrentScreen} />;
      case 'home':
        return <Home />;
      case 'income':
        return <Income onViewReport={() => { setReportType('income'); setCurrentScreen('reports'); }} />;
      case 'expenses':
        return <Expenses onViewReport={() => { setReportType('expenses'); setCurrentScreen('reports'); }} />;
      case 'savings':
        return <Savings />;
      case 'investments':
        return <Investments />;
      case 'calendar':
        return <Calendar />;
      case 'budget':
        return <Budget />;
      case 'news':
        return <News />;
      case 'lend-borrow':
        return <LendBorrow />;
      case 'waiting':
        return <WaitingApprovals />;
      case 'reports':
        return <Reports initialReportType={reportType} />;
      case 'subscription':
        return <Subscription />;
      case 'notes':
        return <Notes />;
      case 'security':
        return <Settings appUpdate={appUpdate} onNavigate={setCurrentScreen} />;
      case 'settings':
        return <Settings appUpdate={appUpdate} onNavigate={setCurrentScreen} />;
      default:
        return <Dashboard onAdd={() => setAddOpen(true)} onAddIncome={() => setAddIncomeOpen(true)} onNavigate={setCurrentScreen} />;
    }
  };

  return (
    <AppLayout activeTab={currentScreen} onTabChange={handleTabChange} onAdd={handleAdd}>
      <Suspense fallback={<ScreenLoading />}>{renderScreen()}</Suspense>
      {addOpen && <Suspense fallback={null}><ExpenseForm open={addOpen} onClose={() => setAddOpen(false)} /></Suspense>}
      {addIncomeOpen && <Suspense fallback={null}><IncomeForm open={addIncomeOpen} onClose={() => setAddIncomeOpen(false)} /></Suspense>}
      <Suspense fallback={null}><AppUpdatePopup appUpdate={appUpdate} /></Suspense>
      <Suspense fallback={null}><NewUserTour currentScreen={currentScreen} /></Suspense>
    </AppLayout>
  );
};

export default Index;
