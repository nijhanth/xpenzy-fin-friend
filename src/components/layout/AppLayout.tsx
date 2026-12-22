import { BottomNavigation, type AddKind } from './BottomNavigation';
import { FloatingAIAssistant } from '@/components/ui/floating-ai-assistant';
import { DriveBackupReminderBanner } from '@/components/settings/DriveBackupReminderBanner';
import { cn } from '@/lib/utils';
import { useEffect, useState } from 'react';
import { useFinancial } from '@/contexts/FinancialContext';
import { unmappedMoneySummary } from '@/lib/moneySelectors';
import { AccountManagement } from '@/components/settings/AccountManagement';
import { Button } from '@/components/ui/button';
import { MapEntriesDialog } from '@/components/ui/bulk-account-map';
import { processDueRecurring } from '@/lib/recurringExpenseService';
import { useToast } from '@/hooks/use-toast';

interface AppLayoutProps {
  children: React.ReactNode;
  className?: string;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onAdd: (kind: AddKind) => void;
}

export const AppLayout = ({ children, className, activeTab, onTabChange, onAdd }: AppLayoutProps) => {
  const { data, hasCompleteSnapshot, addExpense, refreshExpenses } = useFinancial();
  const { toast } = useToast();
  const accountState = unmappedMoneySummary(data);
  const [mapEntriesOpen, setMapEntriesOpen] = useState(false);
  const [glow, setGlow] = useState(() => localStorage.getItem('xpenzy-bg-style') || (localStorage.getItem('xpenzy-bg-glow') === 'off' ? 'plain' : 'glow'));
  useEffect(() => {
    const handler = () => setGlow(localStorage.getItem('xpenzy-bg-style') || 'glow');
    window.addEventListener('xpenzy-bg-glow', handler);
    return () => window.removeEventListener('xpenzy-bg-glow', handler);
  }, []);
  // Recurring expenses auto-add on app open, whichever page opens first.
  // The DB runner is occurrence-unique; the service shares one in-flight
  // run with the Expenses-page button so nothing duplicates.
  useEffect(() => {
    if (!hasCompleteSnapshot) return;
    let cancelled = false;
    processDueRecurring(addExpense)
      .then(async (result) => {
        if (cancelled || !result.created.length) return;
        await refreshExpenses();
        toast({
          title: 'Recurring expense added',
          description: result.created.map((item) => `${item.name} · ${item.occurrenceDate}`).join(', '),
        });
      })
      .catch((error) => console.error('Recurring expenses could not run', error));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCompleteSnapshot]);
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
      {hasCompleteSnapshot && accountState.needsAccountOnboarding && activeTab !== 'settings' ? (
        <div className="mx-auto w-full max-w-2xl space-y-4 px-4 pt-6">
          <div>
            <h1 className="text-xl font-bold">Add your first account</h1>
            <p className="mt-1 text-sm text-muted-foreground">Bank, cash or wallet — with the money already in it as opening balance. Opening balance is existing money, not income. After this, income adds to the account and expense, savings and investment deduct from it.</p>
          </div>
          <AccountManagement />
        </div>
      ) : (<>
      {hasCompleteSnapshot && (!accountState.hasActiveAccount || accountState.totalCount > 0) && activeTab !== 'settings' && (
        <div className="mx-auto w-full max-w-6xl px-4 pt-3 sm:px-6" role="alert">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
            <p className="min-w-0 flex-1">
              {!accountState.hasActiveAccount
                ? 'Add a bank, cash or wallet account with opening balance. Old entries stay safe.'
                : `${accountState.totalCount} old ${accountState.totalCount === 1 ? 'entry has' : 'entries have'} no account, so account balance may differ. Map them to an account.`}
            </p>
            <Button size="sm" className="h-10" onClick={() => accountState.hasActiveAccount ? setMapEntriesOpen(true) : onTabChange('settings')}>
              {accountState.hasActiveAccount ? 'Map entries' : 'Add account'}
            </Button>
          </div>
        </div>
      )}
      {children}
      </>)}
    </main>
    <MapEntriesDialog open={mapEntriesOpen} onClose={() => setMapEntriesOpen(false)} />
    <BottomNavigation activeTab={activeTab} onTabChange={onTabChange} onAdd={onAdd} />
    <FloatingAIAssistant />
  </div>
  );
};
