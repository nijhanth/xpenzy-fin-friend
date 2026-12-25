import { useCallback, useEffect, useState } from 'react';
import {
  Home, List, Target, MoreHorizontal, Wallet, PiggyBank, TrendingUp,
  BarChart3, Calendar, BellRing, Settings, CreditCard, Plus, ReceiptText, Newspaper, Inbox, HandCoins, ArrowUpRight, ArrowDownLeft,
  type LucideIcon,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { useFinancial } from '@/contexts/FinancialContext';
import { buildNotifications, loadNotificationPrefs, loadReadIds } from '@/lib/notificationCenter';
import { loadCachedNotes } from '@/lib/notesCache';
import { useLanguage } from '@/i18n/language';
import { pendingCount as waitingPendingCount, WAITING_EVENT } from '@/lib/waitingApprovals';
import { firstAttentionReminder, reminderAttention, requestReminderFocus } from '@/lib/reminderHighlight';
import { dedupeReminderCards } from '@/lib/recurringReminderMerge';

export type AddKind = 'expense' | 'income' | 'savings' | 'investment' | 'reminder' | 'budget' | 'lend' | 'borrow';

const leftItems = [
  { id: 'dashboard', label: 'home', icon: Home },
  { id: 'expenses', label: 'expenses', icon: List },
];

const rightItems = [
  { id: 'budget', label: 'budgets', icon: Target },
];

const moreItems = [
  { id: 'income', label: 'income', icon: Wallet },
  { id: 'savings', label: 'savings', icon: PiggyBank },
  { id: 'investments', label: 'investments', icon: TrendingUp },
  { id: 'calendar', label: 'calendar', icon: Calendar },
  { id: 'notes', label: 'reminders', icon: BellRing },
  { id: 'reports', label: 'reports', icon: BarChart3 },
  { id: 'news', label: 'news', icon: Newspaper },
  { id: 'lend-borrow', label: 'lendBorrow', icon: HandCoins },
  { id: 'waiting', label: 'waitingApprovals', icon: Inbox },
  { id: 'subscription', label: 'subscription', icon: CreditCard },
  { id: 'settings', label: 'settings', icon: Settings },
];

const addItems: { kind: AddKind; label: string; hint: string; icon: LucideIcon; iconClass: string }[] = [
  { kind: 'expense', label: 'expense', hint: 'moneyOut', icon: ReceiptText, iconClass: 'text-rose-600 dark:text-rose-400' },
  { kind: 'income', label: 'income', hint: 'moneyIn', icon: Wallet, iconClass: 'text-emerald-600 dark:text-emerald-400' },
  { kind: 'savings', label: 'savings', hint: 'newGoal', icon: PiggyBank, iconClass: 'text-sky-600 dark:text-sky-400' },
  { kind: 'investment', label: 'investment', hint: 'addHolding', icon: TrendingUp, iconClass: 'text-violet-600 dark:text-violet-400' },
  { kind: 'reminder', label: 'reminder', hint: 'billDue', icon: BellRing, iconClass: 'text-amber-600 dark:text-amber-400' },
  { kind: 'lend', label: 'lendMoney', hint: 'toReceive', icon: ArrowUpRight, iconClass: 'text-emerald-600 dark:text-emerald-400' },
  { kind: 'borrow', label: 'borrowMoney', hint: 'toPay', icon: ArrowDownLeft, iconClass: 'text-amber-600 dark:text-amber-400' },
  { kind: 'budget', label: 'budget', hint: 'categoryLimit', icon: Target, iconClass: 'text-teal-600 dark:text-teal-400' },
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
  const { t } = useLanguage();
  const [moreOpen, setMoreOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const keyboardOpen = useKeyboardOpen();
  const { data } = useFinancial();
  const currentMore = moreItems.find((i) => i.id === activeTab);
  const inMore = Boolean(currentMore);

  // Badges: unread notifications per target section + due/overdue
  // reminders. Reminder notifications target 'notes' and carry the
  // exact reminder id so the tap highlights that card.
  const [unreadBySection, setUnreadBySection] = useState<Record<string, number>>({});
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [overdueReminders, setOverdueReminders] = useState(0);
  const [waitingCount, setWaitingCount] = useState(() => waitingPendingCount());
  useEffect(() => {
    const update = () => setWaitingCount(waitingPendingCount());
    window.addEventListener(WAITING_EVENT, update);
    return () => window.removeEventListener(WAITING_EVENT, update);
  }, []);

  const refreshBadges = useCallback(async () => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const cachedNotes = dedupeReminderCards(loadCachedNotes() as any[]);
    const cachedOverdue = cachedNotes.filter(
      (n) => reminderAttention(n, today) === 'overdue',
    ).length;
    const cachedDueToday = cachedNotes.filter(
      (n) => reminderAttention(n, today) === 'due-today',
    ).length;
    try {
      const [items, read] = [await buildNotifications(data, loadNotificationPrefs()), loadReadIds()];
      const unread = items.filter((i) => !read.includes(i.id));
      const bySection: Record<string, number> = {};
      unread.forEach((i) => {
        const section = i.target;
        bySection[section] = (bySection[section] || 0) + 1;
      });
      setUnreadBySection(bySection);
      setUnreadTotal(unread.length);
      // Cache can be empty before Reminders was ever opened; the
      // notification build fetches notes itself, so take whichever knows more.
      const notifiedOverdue = items.filter((i) => i.id.startsWith('reminder-overdue-')).length;
      // Badge = overdue + due today, whichever source knows more.
      setOverdueReminders(Math.max(cachedOverdue + cachedDueToday, notifiedOverdue));
    } catch {
      // Offline / data not ready: cached overdue count still works.
      setOverdueReminders(cachedOverdue + cachedDueToday);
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
            ? `${overdueReminders} reminder${overdueReminders === 1 ? '' : 's'} due or overdue`
            : `${count} unread notification${count === 1 ? '' : 's'}`,
        };
      }
      if (id === 'waiting') {
        return { count: waitingCount, label: `${waitingCount} waiting approval${waitingCount === 1 ? '' : 's'}` };
      }
      const count = unreadBySection[id] || 0;
      return { count, label: `${count} unread notification${count === 1 ? '' : 's'}` };
    },
    [overdueReminders, unreadBySection, waitingCount],
  );

  const moreBadge = unreadTotal > 0 ? unreadTotal : Math.max(overdueReminders, waitingCount);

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

      {/* Desktop sidebar (lg+): replaces mobile bottom bar */}
      <aside aria-label="Main" className="fixed inset-y-0 left-0 z-50 hidden w-60 flex-col border-r border-border bg-card/95 px-3 py-5 backdrop-blur lg:flex">
        <div className="px-2 pb-4 text-xl font-extrabold tracking-tight text-primary">Xpenzy</div>
        <button type="button" onClick={() => setAddOpen(true)} className="mb-4 flex h-11 items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-primary-foreground shadow hover:opacity-90"><Plus className="h-5 w-5" />{t('add')}</button>
        <div className="flex-1 space-y-1 overflow-y-auto">
          {[...leftItems, ...rightItems, ...moreItems].map((i) => { const Icon=i.icon; const badge=badgeFor(i.id); const active=activeTab===i.id; return (
            <button key={i.id} type="button" onClick={() => onTabChange(i.id)} aria-current={active?'page':undefined}
              className={cn('relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors', active?'bg-secondary font-semibold text-primary':'text-muted-foreground hover:bg-muted hover:text-foreground')}>
              <span className="relative"><Icon className="h-5 w-5" aria-hidden />{badge.count>0 && <Badge count={badge.count} label={badge.label} />}</span>
              <span className="truncate">{t(i.label)}</span>
            </button>); })}
        </div>
      </aside>
      <nav
        aria-label="Main"
        aria-hidden={keyboardOpen || undefined}
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 border-t lg:hidden border-border bg-card/95 backdrop-blur transition-transform duration-200',
          // Slide the whole bar (incl. centre Add button) away while the
          // on-screen keyboard is open so it never floats over content.
          keyboardOpen && 'pointer-events-none translate-y-[calc(100%+2rem)]',
        )}
      >
        <div className="mx-auto flex max-w-2xl items-end px-2 pb-[env(safe-area-inset-bottom)]">
          {leftItems.map((i) => (
            <NavBtn key={i.id} {...i} label={t(i.label)} active={activeTab === i.id} onClick={() => onTabChange(i.id)} />
          ))}
          <div className="flex flex-1 flex-col items-center justify-center pb-1">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              data-tour="add"
              aria-label="Add expense, income, savings, investment, reminder, lend, borrow or budget"
              aria-haspopup="dialog"
              aria-expanded={addOpen}
              className="-mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Plus className="h-7 w-7" aria-hidden />
            </button>
            <span className="mt-0.5 text-xs font-semibold text-primary">{t('add')}</span>
          </div>
          {rightItems.map((i) => (
            <NavBtn key={i.id} {...i} label={t(i.label)} active={activeTab === i.id} onClick={() => onTabChange(i.id)} />
          ))}
          <NavBtn
            // Show where the user currently is instead of a bare "More".
            label={currentMore ? t(currentMore.label) : t('more')}
            icon={MoreHorizontal}
            active={inMore}
            badge={moreBadge}
            expanded={moreOpen}
            ariaLabel={currentMore ? `${t('more')}, ${t(currentMore.label)}` : t('more')}
            onClick={() => setMoreOpen(true)}
          />
        </div>
      </nav>

      <Sheet open={addOpen} onOpenChange={setAddOpen}>
        <SheetContent side="bottom" className={sheetClass}>
          <SheetHeader><SheetTitle>{t('add')}</SheetTitle></SheetHeader>
          {/* Add options grid. */}
          <div className="grid grid-cols-2 gap-3 py-4 sm:grid-cols-3">
            {addItems.map(({ kind, label, hint, icon: Icon, iconClass }) => (
              <button
                key={kind}
                type="button"
                onClick={() => { setAddOpen(false); onAdd(kind); }}
                className="flex min-h-11 flex-col items-center gap-1.5 rounded-2xl border border-border p-4 text-base font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon className={cn('h-7 w-7', iconClass)} aria-hidden />
                {t(label)}
                <span className="text-center text-xs font-normal text-muted-foreground">{t(hint)}</span>
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className={sheetClass}>
          <SheetHeader>
            <SheetTitle>{t('more')}</SheetTitle>
            <p className="text-sm text-muted-foreground">
              {currentMore ? <>{t('youAreIn')} <span className="font-semibold text-primary">{t(currentMore.label)}</span></> : t('allSections')}
            </p>
          </SheetHeader>
          {/* More sections grid. */}
          <div className="grid grid-cols-3 gap-2 py-4">
            {moreItems.map(({ id, label, icon: Icon }) => {
              const badge = badgeFor(id);
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (id === 'notes' && badge.count > 0) {
                      const now = new Date();
                      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                      requestReminderFocus(firstAttentionReminder(dedupeReminderCards(loadCachedNotes() as any[]), today)?.id ?? null);
                    }
                    onTabChange(id); setMoreOpen(false);
                  }}
                  aria-current={active ? 'page' : undefined}
                  aria-label={badge.count > 0 ? `${t(label)}, ${badge.label}` : undefined}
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
                  <span className="max-w-full truncate">{t(label)}</span>
                  {active && <span className="text-[11px] font-semibold uppercase tracking-wide">{t('current')}</span>}
                </button>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};
