import { useEffect, useState } from 'react';
import {
  Home, List, Target, MoreHorizontal, Wallet, PiggyBank, TrendingUp,
  BarChart3, Calendar, StickyNote, Shield, Settings, CreditCard, Plus, ReceiptText, Newspaper, Inbox,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { WAITING_EVENT, pendingCount } from '@/lib/waitingApprovals';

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
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'news', label: 'News', icon: Newspaper },
  { id: 'waiting', label: 'Waiting Approvals', icon: Inbox },
  { id: 'subscription', label: 'Subscription', icon: CreditCard },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface Props {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onAddExpense: () => void;
  onAddIncome: () => void;
}

export const BottomNavigation = ({ activeTab, onTabChange, onAddExpense, onAddIncome }: Props) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [waiting, setWaiting] = useState(() => pendingCount());
  useEffect(() => {
    const sync = () => setWaiting(pendingCount());
    window.addEventListener(WAITING_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(WAITING_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const inMore = moreItems.some((i) => i.id === activeTab);

  const NavBtn = ({ id, label, icon: Icon, active, onClick, badge = 0 }: any) => (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex flex-col items-center justify-center gap-1 flex-1 py-2 rounded-xl text-xs transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      <Icon className="w-5 h-5" aria-hidden />
      <span>{label}</span>
      {badge > 0 && (
        <span className="absolute right-3 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[11px] font-bold text-black" aria-label={`${badge} waiting approvals`}>
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  );

  return (
    <>
      <nav aria-label="Main" className="fixed bottom-0 inset-x-0 z-50 bg-card/95 backdrop-blur border-t border-border">
        <div className="max-w-2xl mx-auto flex items-end px-2 pb-[env(safe-area-inset-bottom)]">
          {leftItems.map((i) => (
            <NavBtn key={i.id} {...i} active={activeTab === i.id} onClick={() => onTabChange(i.id)} />
          ))}
          <div className="flex flex-1 flex-col items-center justify-center pb-1">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              aria-label="Add expense or income"
              aria-haspopup="dialog"
              className="-mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Plus className="h-7 w-7" aria-hidden />
            </button>
            <span className="mt-0.5 text-xs font-semibold text-primary">Add</span>
          </div>
          {rightItems.map((i) => (
            <NavBtn key={i.id} {...i} active={activeTab === i.id} onClick={() => onTabChange(i.id)} />
          ))}
          <NavBtn id="more" label="More" icon={MoreHorizontal} active={inMore} badge={waiting} onClick={() => setMoreOpen(true)} />
        </div>
      </nav>

      <Sheet open={addOpen} onOpenChange={setAddOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl">
          <SheetHeader><SheetTitle>Add</SheetTitle></SheetHeader>
          <div className="grid grid-cols-2 gap-3 py-4">
            <button
              type="button"
              onClick={() => { setAddOpen(false); onAddExpense(); }}
              className="flex flex-col items-center gap-2 rounded-2xl border border-border p-5 text-base font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ReceiptText className="h-7 w-7 text-rose-600 dark:text-rose-400" aria-hidden />
              Expense
              <span className="text-xs font-normal text-muted-foreground">Money going out</span>
            </button>
            <button
              type="button"
              onClick={() => { setAddOpen(false); onAddIncome(); }}
              className="flex flex-col items-center gap-2 rounded-2xl border border-border p-5 text-base font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Wallet className="h-7 w-7 text-emerald-600 dark:text-emerald-400" aria-hidden />
              Income
              <span className="text-xs font-normal text-muted-foreground">Money coming in</span>
            </button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl">
          <SheetHeader><SheetTitle>More</SheetTitle></SheetHeader>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 py-4">
            {moreItems.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => { onTabChange(id); setMoreOpen(false); }}
                className={cn(
                  'relative flex flex-col items-center gap-2 p-3 rounded-xl text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  activeTab === id ? 'bg-secondary text-primary font-medium' : 'hover:bg-muted'
                )}
              >
                <Icon className="w-5 h-5" aria-hidden />
                {label}
                {id === 'waiting' && waiting > 0 && (
                  <span className="absolute right-2 top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[11px] font-bold text-black" aria-label={`${waiting} pending`}>
                    {waiting > 99 ? '99+' : waiting}
                  </span>
                )}
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};
