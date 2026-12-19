import { BottomNavigation } from './BottomNavigation';
import { FloatingAIAssistant } from '@/components/ui/floating-ai-assistant';
import { cn } from '@/lib/utils';
import { useEffect, useState } from 'react';

interface AppLayoutProps {
  children: React.ReactNode;
  className?: string;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onAddExpense: () => void;
  onAddIncome: () => void;
}

export const AppLayout = ({ children, className, activeTab, onTabChange, onAddExpense, onAddIncome }: AppLayoutProps) => {
  const [glow, setGlow] = useState(() => localStorage.getItem('xpenzy-bg-glow') !== 'off');
  useEffect(() => {
    const handler = () => setGlow(localStorage.getItem('xpenzy-bg-glow') !== 'off');
    window.addEventListener('xpenzy-bg-glow', handler);
    return () => window.removeEventListener('xpenzy-bg-glow', handler);
  }, []);
  return (
  <div className="relative min-h-screen overflow-x-clip bg-background font-xpenzy">
    {glow && <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-emerald-400/25 blur-3xl" />
      <div className="absolute -right-20 top-24 h-72 w-72 rounded-full bg-amber-400/25 blur-3xl" />
      <div className="absolute left-1/3 top-96 h-64 w-64 rounded-full bg-rose-400/20 blur-3xl" />
    </div>}
    <main className={cn('relative min-h-screen min-w-0 pb-28 pt-[env(safe-area-inset-top)]', className)}>{children}</main>
    <BottomNavigation activeTab={activeTab} onTabChange={onTabChange} onAddExpense={onAddExpense} onAddIncome={onAddIncome} />
    <FloatingAIAssistant />
  </div>
  );
};
