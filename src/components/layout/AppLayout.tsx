import { BottomNavigation, type AddKind } from './BottomNavigation';
import { FloatingAIAssistant } from '@/components/ui/floating-ai-assistant';
import { DriveBackupReminderBanner } from '@/components/settings/DriveBackupReminderBanner';
import { cn } from '@/lib/utils';
import { useEffect, useState } from 'react';

interface AppLayoutProps {
  children: React.ReactNode;
  className?: string;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onAdd: (kind: AddKind) => void;
}

export const AppLayout = ({ children, className, activeTab, onTabChange, onAdd }: AppLayoutProps) => {
  const [glow, setGlow] = useState(() => localStorage.getItem('xpenzy-bg-style') || (localStorage.getItem('xpenzy-bg-glow') === 'off' ? 'plain' : 'glow'));
  useEffect(() => {
    const handler = () => setGlow(localStorage.getItem('xpenzy-bg-style') || 'glow');
    window.addEventListener('xpenzy-bg-glow', handler);
    return () => window.removeEventListener('xpenzy-bg-glow', handler);
  }, []);
  return (
  <div className="relative min-h-screen overflow-x-clip bg-background font-xpenzy">
    {glow === 'glow' && <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden dark:opacity-40">
      <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-emerald-400/25 dark:bg-emerald-400/10 blur-3xl" />
      <div className="absolute -right-20 top-24 h-72 w-72 rounded-full bg-amber-400/25 dark:bg-amber-400/10 blur-3xl" />
      <div className="absolute left-1/3 top-96 h-64 w-64 rounded-full bg-rose-400/20 dark:bg-rose-400/10 blur-3xl" />
    </div>}
    {glow === 'gradient' && <div aria-hidden className="pointer-events-none fixed inset-0 bg-[linear-gradient(160deg,#ecfdf5,#fff7ed_45%,#fdf2f8)] dark:bg-[linear-gradient(160deg,#052e22,#1c1917_50%,#2b0f1c)]" />}
    {glow === 'dots' && <div aria-hidden className="pointer-events-none fixed inset-0 opacity-60 [background-image:radial-gradient(circle,hsl(var(--primary)/0.18)_1.5px,transparent_1.5px)] [background-size:22px_22px]" />}
    {glow === 'waves' && <div aria-hidden className="pointer-events-none fixed inset-0 bg-[radial-gradient(60%_40%_at_20%_0%,rgba(16,185,129,.28),transparent_70%),radial-gradient(55%_38%_at_90%_18%,rgba(59,130,246,.24),transparent_70%),radial-gradient(50%_35%_at_50%_100%,rgba(245,158,11,.22),transparent_70%)]" />}
    <main className={cn('relative min-h-screen min-w-0 pb-[calc(11.5rem+env(safe-area-inset-bottom))] pt-[env(safe-area-inset-top)]', className)}>
      {/* Drive backup due reminder; Settings shows its own due card. */}
      {activeTab !== 'settings' && activeTab !== 'security' && (
        <DriveBackupReminderBanner onOpenSettings={() => onTabChange('settings')} />
      )}
      {children}
    </main>
    <BottomNavigation activeTab={activeTab} onTabChange={onTabChange} onAdd={onAdd} />
    <FloatingAIAssistant />
  </div>
  );
};
