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
  { id: 'dashboard', label: 'home', icon: Home, tile: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  { id: 'expenses', label: 'expenses', icon: List, tile: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
];

const rightItems = [
  { id: 'budget', label: 'budgets', icon: Target, tile: 'bg-teal-500/10 text-teal-700 dark:text-teal-300' },
];

const moreItems = [
  { id: 'income', label: 'income', icon: Wallet, tile: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  { id: 'savings', label: 'savings', icon: PiggyBank, tile: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  { id: 'investments', label: 'investments', icon: TrendingUp, tile: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  { id: 'calendar', label: 'calendar', icon: Calendar, tile: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
  { id: 'notes', label: 'reminders', icon: BellRing, tile: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  { id: 'reports', label: 'reports', icon: BarChart3, tile: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300' },
  { id: 'news', label: 'news', icon: Newspaper, tile: 'bg-orange-500/10 text-orange-700 dark:text-orange-300' },
  { id: 'lend-borrow', label: 'lendBorrow', icon: HandCoins, tile: 'bg-lime-500/10 text-lime-700 dark:text-lime-300' },
  { id: 'waiting', label: 'waitingApprovals', icon: Inbox, tile: 'bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300' },
  { id: 'subscription', label: 'subscription', icon: CreditCard, tile: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  { id: 'settings', label: 'settings', icon: Settings, tile: 'bg-slate-500/10 text-slate-700 dark:text-slate-300' },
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

const activeTile = 'bg-gradient-to-br from-emerald-600 via-teal-600 to-emerald-700 text-white shadow-md shadow-emerald-600/25 ring-1 ring-amber-300/70';
const NavIconTile = ({ icon: Icon, active, tile, badge, badgeLabel, size = 'md' }: {
  icon: LucideIcon; active?: boolean; tile?: string; badge?: number; badgeLabel?: string; size?: 'md' | 'lg';
}) => (
  <span className={cn(
    'relative flex shrink-0 items-center justify-center rounded-2xl transition-all duration-200',
    size === 'lg' ? 'h-11 w-11' : 'h-9 w-9',
    active ? activeTile : (tile || 'bg-muted text-muted-foreground'),
  )}>
    <Icon className={size === 'lg' ? 'h-5 w-5' : 'h-[18px] w-[18px]'} strokeWidth={active ? 2.4 : 2.1} aria-hidden />
    {badge !== undefined && badge > 0 && <Badge count={badge} label={badgeLabel || `${badge} unread notifications`} />}
  </span>
);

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

  const NavBtn = ({ label, icon: Icon, tile, active, onClick, badge, ariaLabel, expanded }: {
    label: string; icon: LucideIcon; tile?: string; active?: boolean; onClick: () => void;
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
        'group relative flex min-h-[3.75rem] min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-[11px] leading-none transition-all duration-200 active:scale-95',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active ? 'font-bold text-emerald-700 dark:text-emerald-300' : 'font-medium text-muted-foreground hover:text-foreground',
      )}
    >
      <NavIconTile icon={Icon} tile={tile} active={active} badge={badge} />
      <span className="max-w-full whitespace-nowrap text-[10.5px] tracking-[-0.01em]">{label}</span>
      <span aria-hidden className={cn('h-1 w-1 rounded-full transition-opacity', active ? 'bg-amber-500 opacity-100' : 'opacity-0')} />
    </button>
  );

  const sheetClass = 'mx-auto w-full max-w-lg rounded-t-[1.75rem] border-t border-emerald-900/10 bg-gradient-to-b from-white to-emerald-50/80 pb-[max(1.5rem,env(safe-area-inset-bottom))] dark:border-white/10 dark:from-stone-950 dark:to-emerald-950/80';

  return (
    <>

      {/* Desktop sidebar (lg+): replaces mobile bottom bar */}
      <aside aria-label="Main" className="fixed inset-y-0 left-0 z-50 hidden w-60 flex-col border-r border-emerald-900/10 bg-gradient-to-b from-emerald-50/95 via-card/95 to-amber-50/80 px-3 py-5 shadow-[8px_0_32px_-24px_rgba(6,78,59,0.55)] backdrop-blur-xl dark:border-white/10 dark:from-emerald-950/90 dark:via-card/95 dark:to-stone-950/90 lg:flex">
        <div className="flex items-center gap-2.5 px-2 pb-5"><span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-lg font-black text-white shadow-md shadow-emerald-600/25 ring-1 ring-amber-300/70">X</span><span className="text-xl font-extrabold tracking-tight text-emerald-800 dark:text-emerald-200">Xpenzy</span></div>
        <button type="button" onClick={() => setAddOpen(true)} className="mb-4 flex h-11 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 font-semibold text-white shadow-md shadow-emerald-600/25 ring-1 ring-amber-300/60 transition hover:brightness-110 active:scale-[0.98]"><Plus className="h-5 w-5" />{t('add')}</button>
        <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
          {[...leftItems, ...rightItems, ...moreItems].map((i) => { const Icon=i.icon; const badge=badgeFor(i.id); const active=activeTab===i.id; return (
            <button key={i.id} type="button" onClick={() => onTabChange(i.id)} aria-current={active?'page':undefined}
              className={cn('group relative flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-sm transition-all duration-200 active:scale-[0.99]', active?'bg-gradient-to-r from-emerald-600/10 via-teal-600/10 to-amber-400/10 font-bold text-emerald-800 shadow-sm ring-1 ring-emerald-600/15 dark:text-emerald-200':'font-medium text-muted-foreground hover:bg-white/70 hover:text-foreground hover:shadow-sm dark:hover:bg-white/5')}>
              {active && <span aria-hidden className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-full bg-gradient-to-b from-emerald-500 to-amber-400" />}
              <NavIconTile icon={Icon} tile={i.tile} active={active} badge={badge.count} badgeLabel={badge.label} />
              <span className="truncate">{t(i.label)}</span>
            </button>); })}
        </div>
      </aside>
      <nav
        aria-label="Main"
        aria-hidden={keyboardOpen || undefined}
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 rounded-t-[1.75rem] border-t border-emerald-900/10 bg-gradient-to-b from-white/95 to-emerald-50/95 shadow-[0_-12px_36px_-20px_rgba(6,78,59,0.55)] backdrop-blur-xl dark:border-white/10 dark:from-stone-950/95 dark:to-emerald-950/95 lg:hidden transition-transform duration-200',
          // Slide the whole bar (incl. centre Add button) away while the
          // on-screen keyboard is open so it never floats over content.
          keyboardOpen && 'pointer-events-none translate-y-[calc(100%+2rem)]',
        )}
      >
        <div className="mx-auto flex max-w-2xl items-end gap-1 px-2 pt-1.5 pb-[env(safe-area-inset-bottom)]">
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
              className="-mt-6 flex h-14 w-14 items-center justify-center rounded-[1.35rem] bg-gradient-to-br from-emerald-500 via-teal-600 to-emerald-700 text-white shadow-xl shadow-emerald-600/35 ring-4 ring-background transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Plus className="h-7 w-7" aria-hidden />
            </button>
            <span className="mt-1 text-[11px] font-bold leading-none text-emerald-700 dark:text-emerald-300">{t('add')}</span><span aria-hidden className="mt-1 h-1 w-1 rounded-full bg-amber-500" />
          </div>
          {rightItems.map((i) => (
            <NavBtn key={i.id} {...i} label={t(i.label)} active={activeTab === i.id} onClick={() => onTabChange(i.id)} />
          ))}
          <NavBtn
            // Show where the user currently is instead of a bare "More".
            label={currentMore ? t(currentMore.label) : t('more')}
            icon={MoreHorizontal}
            tile={currentMore?.tile || 'bg-slate-500/10 text-slate-700 dark:text-slate-300'}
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
                className="flex min-h-11 flex-col items-center gap-2 rounded-3xl border border-emerald-900/10 bg-white/80 p-4 text-base font-semibold shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] dark:border-white/10 dark:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500/10 to-amber-400/10 ring-1 ring-emerald-600/10"><Icon className={cn('h-6 w-6', iconClass)} strokeWidth={2.2} aria-hidden /></span>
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
            {moreItems.map(({ id, label, icon: Icon, tile }) => {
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
                    'relative flex min-h-[5.5rem] flex-col items-center justify-center gap-2 rounded-3xl border p-3 text-[13px] leading-tight transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'border-emerald-600/25 bg-gradient-to-b from-emerald-600/10 to-amber-400/10 font-bold text-emerald-800 shadow-sm dark:text-emerald-200'
                      : 'border-emerald-900/10 bg-white/75 font-medium shadow-sm hover:-translate-y-0.5 hover:shadow-md dark:border-white/10 dark:bg-white/5',
                  )}
                >
                  <NavIconTile icon={Icon} tile={tile} active={active} badge={badge.count} badgeLabel={badge.label} size="lg" />
                  <span className="max-w-full break-words text-center [overflow-wrap:anywhere]">{t(label)}</span>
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
