import { useCallback, useEffect, useState } from 'react';
import {
  Home, List, Target, MoreHorizontal, Wallet, PiggyBank, TrendingUp,
  BarChart3, Calendar, BellRing, Settings, CreditCard, Plus, ReceiptText, Newspaper,
  type LucideIcon,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { useFinancial } from '@/contexts/FinancialContext';
import { buildNotifications, loadNotificationPrefs, loadReadIds } from '@/lib/notificationCenter';
import { loadCachedNotes } from '@/lib/notesCache';

export type AddKind = 'expense' | 'income' | 'savings' | 'investment' | 'reminder' | 'budget';

const leftItems = [
  { id: 'dashboard', label: 'Home', icon: Home },
  { id: 'expenses', label: 'Expenses', icon: List },
];

const rightItems = [
  { id: 'budget', label: 'Budgets', icon: Target },
];

const moreItems = [
  { id: 'income', label: 'Income', icon: Wallet },
  { id: 'savings', label: 'Savings', icon: PiggyBank },
  { id: 'investments', label: 'Investments', icon: TrendingUp },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'notes', label: 'Reminders', icon: BellRing },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'news', label: 'News', icon: Newspaper },
  { id: 'subscription', label: 'Subscription', icon: CreditCard },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const addItems: { kind: AddKind; label: string; hint: string; icon: LucideIcon; iconClass: string }[] = [
  { kind: 'expense', label: 'Expense', hint: 'Money going out', icon: ReceiptText, iconClass: 'text-rose-600 dark:text-rose-400' },
  { kind: 'income', label: 'Income', hint: 'Money coming in', icon: Wallet, iconClass: 'text-emerald-600 dark:text-emerald-400' },
  { kind: 'savings', label: 'Savings', hint: 'New savings goal', icon: PiggyBank, iconClass: 'text-sky-600 dark:text-sky-400' },
  { kind: 'investment', label: 'Investment', hint: 'Add a holding', icon: TrendingUp, iconClass: 'text-violet-600 dark:text-violet-400' },
  { kind: 'reminder', label: 'Reminder', hint: 'Bill or due date', icon: BellRing, iconClass: 'text-amber-600 dark:text-amber-400' },
  { kind: 'budget', label: 'Budget', hint: 'Category limit', icon: Target, iconClass: 'text-teal-600 dark:text-teal-400' },
];

const Badge = ({ count, label }: { count: number; label: string }) => {
  if (count <= 0) return null;
  return (
    <span
      aria-label={label}
      className="absolute -right-1 -top-1 z-10 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-bold leading-none text-destructive-foreground"
    >
      {count > 99 ? '99+' : count}
    </span>
  );
};

interface Props {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onAdd: (kind: AddKind) => void;
}

export const BottomNavigation = ({ activeTab, onTabChange, onAdd }: Props) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const keyboardOpen = useKeyboardOpen();
  const { data } = useFinancial();
  const currentMore = moreItems.find((i) => i.id === activeTab);
  const inMore = Boolean(currentMore);

  // Badges: unread notifications per target section + overdue reminders.
  // Reminder notifications target 'calendar' in notificationCenter, but for
  // the user they belong on Reminders, so they are counted there instead.
  const [unreadBySection, setUnreadBySection] = useState<Record<string, number>>({});
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [overdueReminders, setOverdueReminders] = useState(0);

  const refreshBadges = useCallback(async () => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const cachedOverdue = loadCachedNotes().filter(
      (n) => !n.is_completed && String(n.due_date || '').slice(0, 10) < today,
    ).length;
    try {
      const [items, read] = [await buildNotifications(data, loadNotificationPrefs()), loadReadIds()];
      const unread = items.filter((i) => !read.includes(i.id));
      const bySection: Record<string, number> = {};
      unread.forEach((i) => {
        const section = i.target === 'calendar' ? 'notes' : i.target;
        bySection[section] = (bySection[section] || 0) + 1;
      });
      setUnreadBySection(bySection);
      setUnreadTotal(unread.length);
      // Cache can be empty before Reminders was ever opened; the
      // notification build fetches notes itself, so take whichever knows more.
      const notifiedOverdue = items.filter((i) => i.id.startsWith('reminder-overdue-')).length;
      setOverdueReminders(Math.max(cachedOverdue, notifiedOverdue));
    } catch {
      // Offline / data not ready: cached overdue count still works.
      setOverdueReminders(cachedOverdue);
    }
  }, [data]);

  useEffect(() => {
    void refreshBadges();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshBadges();
    }, 60000);
    return () => window.clearInterval(t);
  }, [refreshBadges]);

  // Re-check when the menu opens: read state may have changed on Home.
  useEffect(() => {
    if (moreOpen) void refreshBadges();
  }, [moreOpen, refreshBadges]);

  const badgeFor = useCallback(
    (id: string): { count: number; label: string } => {
      if (id === 'notes') {
        const count = Math.max(overdueReminders, unreadBySection.notes || 0);
        return {
          count,
          label: overdueReminders > 0
            ? `${overdueReminders} overdue reminder${overdueReminders === 1 ? '' : 's'}`
            : `${count} unread notification${count === 1 ? '' : 's'}`,
        };
      }
      const count = unreadBySection[id] || 0;
      return { count, label: `${count} unread notification${count === 1 ? '' : 's'}` };
    },
    [overdueReminders, unreadBySection],
  );

  const moreBadge = unreadTotal > 0 ? unreadTotal : overdueReminders;

  const NavBtn = ({ label, icon: Icon, active, onClick, badge, ariaLabel, expanded }: {
    label: string; icon: LucideIcon; active?: boolean; onClick: () => void;
    badge?: number; ariaLabel?: string; expanded?: boolean;
  }) => (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-current={active ? 'page' : undefined}
      aria-haspopup={expanded !== undefined ? 'dialog' : undefined}
      aria-expanded={expanded}
      className={cn(
        'relative flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-xs transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active ? 'font-semibold text-primary' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <span className="relative">
        <Icon className="h-5 w-5" aria-hidden />
        {badge !== undefined && <Badge count={badge} label={`${badge} unread notifications`} />}
      </span>
      <span className="max-w-full truncate">{label}</span>
    </button>
  );

  const sheetClass = 'mx-auto w-full max-w-lg rounded-t-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))]';

  return (
    <>
      <nav
        aria-label="Main"
        aria-hidden={keyboardOpen || undefined}
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 border-t border-border bg-card/95 backdrop-blur transition-transform duration-200',
          // Slide the whole bar (incl. centre Add button) away while the
          // on-screen keyboard is open so it never floats over content.
          keyboardOpen && 'pointer-events-none translate-y-[calc(100%+2rem)]',
        )}
      >
        <div className="mx-auto flex max-w-2xl items-end px-2 pb-[env(safe-area-inset-bottom)]">
          {leftItems.map((i) => (
            <NavBtn key={i.id} {...i} active={activeTab === i.id} onClick={() => onTabChange(i.id)} />
          ))}
          <div className="flex flex-1 flex-col items-center justify-center pb-1">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              data-tour="add"
              aria-label="Add expense, income, savings, investment, reminder or budget"
              aria-haspopup="dialog"
              aria-expanded={addOpen}
              className="-mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Plus className="h-7 w-7" aria-hidden />
            </button>
            <span className="mt-0.5 text-xs font-semibold text-primary">Add</span>
          </div>
          {rightItems.map((i) => (
            <NavBtn key={i.id} {...i} active={activeTab === i.id} onClick={() => onTabChange(i.id)} />
          ))}
          <NavBtn
            // Show where the user currently is instead of a bare "More".
            label={currentMore ? currentMore.label : 'More'}
            icon={MoreHorizontal}
            active={inMore}
            badge={moreBadge}
            expanded={moreOpen}
            ariaLabel={currentMore ? `More sections, current section ${currentMore.label}` : 'More sections'}
            onClick={() => setMoreOpen(true)}
          />
        </div>
      </nav>

      <Sheet open={addOpen} onOpenChange={setAddOpen}>
        <SheetContent side="bottom" className={sheetClass}>
          <SheetHeader><SheetTitle>Add</SheetTitle></SheetHeader>
          {/* 6 options: full 2x3 grid on phones, 3x2 on wider screens. */}
          <div className="grid grid-cols-2 gap-3 py-4 sm:grid-cols-3">
            {addItems.map(({ kind, label, hint, icon: Icon, iconClass }) => (
              <button
                key={kind}
                type="button"
                onClick={() => { setAddOpen(false); onAdd(kind); }}
                className="flex min-h-11 flex-col items-center gap-1.5 rounded-2xl border border-border p-4 text-base font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon className={cn('h-7 w-7', iconClass)} aria-hidden />
                {label}
                <span className="text-center text-xs font-normal text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className={sheetClass}>
          <SheetHeader>
            <SheetTitle>More</SheetTitle>
            <p className="text-sm text-muted-foreground">
              {currentMore ? <>You are in <span className="font-semibold text-primary">{currentMore.label}</span></> : 'All sections'}
            </p>
          </SheetHeader>
          {/* 9 sections in a compact, full 3x3 grid at every width. */}
          <div className="grid grid-cols-3 gap-2 py-4">
            {moreItems.map(({ id, label, icon: Icon }) => {
              const badge = badgeFor(id);
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => { onTabChange(id); setMoreOpen(false); }}
                  aria-current={active ? 'page' : undefined}
                  aria-label={badge.count > 0 ? `${label}, ${badge.label}` : undefined}
                  className={cn(
                    'relative flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-xl p-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-secondary font-semibold text-primary ring-2 ring-primary'
                      : 'hover:bg-muted',
                  )}
                >
                  <span className="relative">
                    <Icon className="h-5 w-5" aria-hidden />
                    <Badge count={badge.count} label={badge.label} />
                  </span>
                  <span className="max-w-full truncate">{label}</span>
                  {active && <span className="text-[11px] font-semibold uppercase tracking-wide">Current</span>}
                </button>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};
