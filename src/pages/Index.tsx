import { useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { AppLayout } from '@/components/layout/AppLayout';
import type { AddKind } from '@/components/layout/BottomNavigation';
import { Dashboard } from './Dashboard';
import { Auth } from './Auth';
import { Home } from './Home';
import { Income } from './Income';
import { Expenses } from './Expenses';
import { Budget } from './Budget';
import { Savings } from './Savings';
import { Investments } from './Investments';
import { Calendar } from './Calendar';
import { Reports } from './Reports';
import { Notes } from './Notes';
import { Settings } from './Settings';
import { Subscription } from './Subscription';
import { News } from './News';
import { WaitingApprovals } from './WaitingApprovals';
import { LendBorrow } from './LendBorrow';
import { ExpenseForm } from '@/components/forms/ExpenseForm';
import { IncomeForm } from '@/components/forms/IncomeForm';
import { AppUpdatePopup } from '@/components/AppUpdatePopup';
import { NewUserTour } from '@/components/onboarding/NewUserTour';
// Screens are bundled with Index on purpose: after a deploy, a stale
// service-worker shell could open Home but fail every lazy screen chunk
// (Expenses/Budgets/More never opened). Static imports make page
// switching work as soon as Home opens, with no chunk fetch to fail.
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
    // Default Home after login/open. Only explicit deep links
    // (?screen=x&deep=1, or reminder link above) open another page;
    // a leftover ?screen=settings from update/reload must not.
    return screen && params.get('deep') === '1' && KNOWN_SCREENS.has(screen) ? screen : 'dashboard';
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

  // Every page opens from the top: app open, login, and switching
  // screens. Repeat after paint/data load, because on reopen the
  // browser restored the old scroll once async content made the
  // page tall (landed mid-Home instead of top). Reminder deep link
  // keeps its focus scroll.
  useLayoutEffect(() => {
    if (loading) return;
    if (currentScreen === 'notes' && reminderIdFromSearch(window.location.search)) return;
    const toTop = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    toTop();
    const frame = window.requestAnimationFrame(toTop);
    const timers = [60, 300].map((ms) => window.setTimeout(toTop, ms));
    return () => {
      window.cancelAnimationFrame(frame);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [currentScreen, loading, user?.id]);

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
    return <Auth onAuthSuccess={() => window.location.reload()} />;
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
      {renderScreen()}
      {addOpen && <ExpenseForm open={addOpen} onClose={() => setAddOpen(false)} />}
      {addIncomeOpen && <IncomeForm open={addIncomeOpen} onClose={() => setAddIncomeOpen(false)} />}
      <AppUpdatePopup appUpdate={appUpdate} />
      <NewUserTour currentScreen={currentScreen} />
    </AppLayout>
  );
};

export default Index;
