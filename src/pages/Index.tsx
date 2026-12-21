import { useState, useEffect, useLayoutEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { AppLayout } from '@/components/layout/AppLayout';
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
import { Security } from './Security';
import { Settings } from './Settings';
import { Subscription } from './Subscription';
import { Dashboard } from './Dashboard';
import { News } from './News';
import { WaitingApprovals } from './WaitingApprovals';
import { ExpenseForm } from '@/components/forms/ExpenseForm';
import { IncomeForm } from '@/components/forms/IncomeForm';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { NewUserTour } from '@/components/onboarding/NewUserTour';

const Index = () => {
  const [currentScreen, setCurrentScreen] = useState('dashboard');
  const [addOpen, setAddOpen] = useState(false);
  const [addIncomeOpen, setAddIncomeOpen] = useState(false);
  const [reportType, setReportType] = useState<'overview' | 'expenses' | 'income'>('overview');
  const { user, loading } = useAuth();
  const appUpdate = useAppUpdate();

  // Every page opens from the top when switching screens.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [currentScreen]);

  // AI tip action buttons open the related page.
  useEffect(() => {
    const onNavigate = (event: Event) => {
      const screen = (event as CustomEvent<string>).detail;
      if (screen) { setCurrentScreen(screen); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    };
    window.addEventListener('xpenzy:navigate', onNavigate);
    return () => window.removeEventListener('xpenzy:navigate', onNavigate);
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
    <AppLayout activeTab={currentScreen} onTabChange={setCurrentScreen} onAddExpense={() => setAddOpen(true)} onAddIncome={() => setAddIncomeOpen(true)}>
      {renderScreen()}
      <ExpenseForm open={addOpen} onClose={() => setAddOpen(false)} />
      <IncomeForm open={addIncomeOpen} onClose={() => setAddIncomeOpen(false)} />
      <NewUserTour currentScreen={currentScreen} />
    </AppLayout>
  );
};

export default Index;
