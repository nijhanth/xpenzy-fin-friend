import { useState } from 'react';
import {
  Home, List, Target, MoreHorizontal, Wallet, PiggyBank, TrendingUp,
  BarChart3, Calendar, BellRing, Shield, Settings, CreditCard, Plus, ReceiptText, Newspaper,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';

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

interface Props {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onAddExpense: () => void;
  onAddIncome: () => void;
}

export const BottomNavigation = ({ activeTab, onTabChange, onAddExpense, onAddIncome }: Props) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const keyboardOpen = useKeyboardOpen();
  const inMore = moreItems.some((i) => i.id === activeTab);

  const NavBtn = ({ id, label, icon: Icon, active, onClick }: any) => (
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
    </button>
  );

  return (
    <>
      <nav
        aria-label="Main"
        aria-hidden={keyboardOpen || undefined}
        className={cn(
          'fixed bottom-0 inset-x-0 z-50 bg-card/95 backdrop-blur border-t border-border transition-transform duration-200',
          // Slide the whole bar (incl. centre Add button) away while the
          // on-screen keyboard is open so it never floats over content.
          keyboardOpen && 'translate-y-[calc(100%+2rem)] pointer-events-none'
        )}
      >
        <div className="max-w-2xl mx-auto flex items-end px-2 pb-[env(safe-area-inset-bottom)]">
          {leftItems.map((i) => (
            <NavBtn key={i.id} {...i} active={activeTab === i.id} onClick={() => onTabChange(i.id)} />
          ))}
          <div className="flex flex-1 flex-col items-center justify-center pb-1">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              data-tour="add"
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
          <NavBtn id="more" label="More" icon={MoreHorizontal} active={inMore} onClick={() => setMoreOpen(true)} />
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
              </button>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};
