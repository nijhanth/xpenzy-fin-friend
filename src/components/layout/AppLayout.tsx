import { BottomNavigation } from './BottomNavigation';
import { FloatingAIAssistant } from '@/components/ui/floating-ai-assistant';
import { cn } from '@/lib/utils';

interface AppLayoutProps {
  children: React.ReactNode;
  className?: string;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onAddExpense: () => void;
  onAddIncome: () => void;
}

export const AppLayout = ({ children, className, activeTab, onTabChange, onAddExpense, onAddIncome }: AppLayoutProps) => (
  <div className="relative min-h-screen overflow-x-clip bg-background font-xpenzy">
    <main className={cn('min-h-screen min-w-0 pb-28 pt-[env(safe-area-inset-top)]', className)}>{children}</main>
    <BottomNavigation activeTab={activeTab} onTabChange={onTabChange} onAddExpense={onAddExpense} onAddIncome={onAddIncome} />
    <FloatingAIAssistant />
  </div>
);
