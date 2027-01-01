import { useState, useMemo, useRef, useEffect } from 'react';
import { useCardGradient } from '@/lib/cardColors';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, AlertTriangle, CheckCircle, TrendingUp, Calendar, WalletCards, PiggyBank, Target, Sparkles, CircleDollarSign, Copy, Loader2, X, Info } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { useFinancial } from '@/contexts/FinancialContext';
import { useLanguage } from '@/i18n/language';
import { FinancialLoadGate, FinancialLoadNotice } from '@/components/layout/PageSkeleton';
import { BudgetCategory } from '@/types/financial';
import { EditDeleteMenu } from '@/components/ui/edit-delete-menu';
import { AIInsightsCard } from '@/components/ai/AIInsights';
import { format, getYear, getMonth } from 'date-fns';
import { budgetInterval, duplicateBudgetKey, expandLegacyMonthlyBudgets, formatBudgetPeriod, inrExact, inrExactSigned, mergedBudgetGroups, normalizeBudgetName, roundToPaise, safeGuidance, safeSpendCap, uniqueMatchedTotal, weeksInMonth, withMergedDuplicateDisplay, type MatchedEntry } from '@/lib/budgetTotals';
import { getAccountBalances } from '@/lib/financialAccounts';
import { carryForwardSummary, copyCarryRows, cumulativeCashLeft, cumulativeCashNow, matchedEntriesForBudget, monthAllocationSummary, monthIndex, plannedYearlyTotal, yearlyCarrySummary, yearlySavingsBudgetEntries, type CarryForwardSummary, type CumulativeCash } from '@/lib/budgetCarryForward';
import { budgetExtraWarning } from '@/lib/accountSummary';
import { loadNotesOfflineFirst, type CachedNote } from '@/lib/notesCache';
import { netWorthSnapshot } from '@/lib/moneySelectors';
import { getOnline } from '@/lib/connectivity';
import { formatDisplayDate } from '@/lib/dateFormat';
import { CategoryIcon, CategoryPicker } from '@/components/forms/CategoryPicker';
import { categoryDisplay, categoryMatchesBudget } from '@/lib/categoryTaxonomy';
import { categoryEmoji } from '@/lib/categoryEmoji';

const BUDGET_EMOJIS: { emoji: string; label: string }[] = [
  { emoji: '🍽️', label: 'Food' }, { emoji: '🍔', label: 'Fast food' }, { emoji: '☕', label: 'Coffee' },
  { emoji: '🛒', label: 'Groceries' }, { emoji: '🥦', label: 'Vegetables' }, { emoji: '🍎', label: 'Fruits' },
  { emoji: '🏠', label: 'Rent / Home' }, { emoji: '🛋️', label: 'Furniture' }, { emoji: '🧹', label: 'Home care' },
  { emoji: '🚗', label: 'Transport' }, { emoji: '⛽', label: 'Petrol' }, { emoji: '🚌', label: 'Bus' },
  { emoji: '🚆', label: 'Train' }, { emoji: '✈️', label: 'Travel' }, { emoji: '🏨', label: 'Hotel' },
  { emoji: '📱', label: 'Recharge / Mobile' }, { emoji: '🌐', label: 'Web / Internet' }, { emoji: '💻', label: 'Computer' },
  { emoji: '⚡', label: 'Electricity' }, { emoji: '💡', label: 'Bills' }, { emoji: '💧', label: 'Water' },
  { emoji: '🛍️', label: 'Shopping' }, { emoji: '👕', label: 'Clothes' }, { emoji: '👟', label: 'Shoes' },
  { emoji: '🎬', label: 'Entertainment' }, { emoji: '🎮', label: 'Games' }, { emoji: '🎵', label: 'Music' },
  { emoji: '🏥', label: 'Healthcare' }, { emoji: '💊', label: 'Medicine' }, { emoji: '🏋️', label: 'Fitness' },
  { emoji: '🎓', label: 'Education' }, { emoji: '📚', label: 'Books' }, { emoji: '✏️', label: 'Stationery' },
  { emoji: '👶', label: 'Children' }, { emoji: '🐶', label: 'Pets' }, { emoji: '🎁', label: 'Gifts' },
  { emoji: '💄', label: 'Beauty' }, { emoji: '💇', label: 'Salon' }, { emoji: '🧴', label: 'Personal care' },
  { emoji: '🔧', label: 'Repair' }, { emoji: '🧾', label: 'Tax / Fees' }, { emoji: '🏦', label: 'Bank / EMI' },
  { emoji: '📈', label: 'Investment' }, { emoji: '🎯', label: 'Savings goal' }, { emoji: '💰', label: 'Money / Other' },
  { emoji: '❤️', label: 'Family' }, { emoji: '🙏', label: 'Donation' }, { emoji: '🎉', label: 'Celebration' },
];

const SAVINGS_EMOJIS: { emoji: string; label: string }[] = [
  { emoji: '🛟', label: 'Emergency fund' }, { emoji: '🏥', label: 'Health insurance' }, { emoji: '🛡️', label: 'Term insurance' },
  { emoji: '🎯', label: 'General goal' }, { emoji: '🐷', label: 'Piggy saving' }, { emoji: '🏡', label: 'Home down payment' },
  { emoji: '🚗', label: 'Car' }, { emoji: '🏍️', label: 'Bike' }, { emoji: '✈️', label: 'Travel' },
  { emoji: '🏨', label: 'Hotel stay' }, { emoji: '🎓', label: 'Education' }, { emoji: '🎒', label: 'Child education' },
  { emoji: '💍', label: 'Wedding' }, { emoji: '👶', label: 'Baby' }, { emoji: '📱', label: 'Phone' },
  { emoji: '💻', label: 'Laptop' }, { emoji: '🎉', label: 'Festival' }, { emoji: '🎁', label: 'Gift' },
  { emoji: '❤️', label: 'Parents / Family' }, { emoji: '👴', label: 'Retirement' }, { emoji: '🌱', label: 'Business seed' },
  { emoji: '💳', label: 'Debt payoff' }, { emoji: '🧾', label: 'Tax saving' }, { emoji: '💎', label: 'Jewellery' },
  { emoji: '🛋️', label: 'Furniture' }, { emoji: '🚲', label: 'Bicycle' }, { emoji: '⌚', label: 'Watch / Gadget' },
  { emoji: '🏦', label: 'Bank saving' },
];
const INVESTMENT_EMOJIS: { emoji: string; label: string }[] = [
  { emoji: '📊', label: 'Mutual fund' }, { emoji: '🔁', label: 'SIP' }, { emoji: '📈', label: 'Equity / Stocks' },
  { emoji: '🗂️', label: 'ETF' }, { emoji: '🫙', label: 'RD' }, { emoji: '🔐', label: 'FD' },
  { emoji: '🪙', label: 'Digital gold' }, { emoji: '🥇', label: 'Physical gold' }, { emoji: '🥈', label: 'Silver' },
  { emoji: '₿', label: 'Crypto' }, { emoji: '🏠', label: 'Real estate' }, { emoji: '🗺️', label: 'Land / Plot' },
  { emoji: '🏛️', label: 'PPF' }, { emoji: '🌅', label: 'NPS' }, { emoji: '📜', label: 'Bonds' },
  { emoji: '🤝', label: 'Chit fund' }, { emoji: '☂️', label: 'ULIP' }, { emoji: '💸', label: 'Dividend' },
  { emoji: '⭐', label: 'Custom investment' }, { emoji: '💹', label: 'Other investment' },
];
const budgetEmojisFor = (type: string) => type === 'savings' ? SAVINGS_EMOJIS : type === 'investment' ? INVESTMENT_EMOJIS : BUDGET_EMOJIS;

const emojiForCategory = (category: string) => {
  const byName = categoryEmoji('', category.split('›').pop()?.trim() || category).glyph;
  if (byName && byName !== '❓') return byName;
  const name = category.toLocaleLowerCase();
  const match = BUDGET_EMOJIS.find(item => name.includes(item.label.split(' /')[0].toLocaleLowerCase()));
  if (match) return match.emoji;
  if (/web|internet|online|hosting|domain|software|subscription/.test(name)) return '🌐';
  if (/recharge|mobile|phone|sim|dth/.test(name)) return '📱';
  if (/rent|house|home|flat/.test(name)) return '🏠';
  if (/petrol|diesel|fuel/.test(name)) return '⛽';
  if (/grocery|groceries|market/.test(name)) return '🛒';
  if (/food|restaurant|hotel food|snack/.test(name)) return '🍽️';
  if (/electric|current bill/.test(name)) return '⚡';
  if (/school|college|tuition|course/.test(name)) return '🎓';
  if (/medical|doctor|hospital|health/.test(name)) return '🏥';
  if (/travel|trip|tour/.test(name)) return '✈️';
  if (/emi|loan|bank/.test(name)) return '🏦';
  return '💰';
};

const displayBudgetIcon = (icon: string | undefined, category: string) =>
  !icon || /^[?�\s]+$/.test(icon) ? emojiForCategory(category) : icon;


const inr = (amount: number) => `₹${Math.round(amount).toLocaleString('en-IN')}`;
/** Signed rupees for formulas: -₹5,000, never ₹-5,000. */
const inrSigned = (amount: number) => amount < 0 ? `-${inr(Math.abs(amount))}` : inr(amount);
/** Negative in-hand is overspent, not a negative balance to puzzle over. */
const inHandLabel = (amount: number) => amount < 0 ? `Overspent by ${inr(Math.abs(amount))}` : inr(amount);
const anchorLabel = (anchorDate: string | null, anchorKind: 'account' | 'record' | null) =>
  anchorDate
    ? `Cumulative from ${format(new Date(`${anchorDate}T00:00:00`), 'd MMM yyyy')} (${anchorKind === 'account' ? 'account opening' : 'first record'})`
    : 'No records yet — cash in hand not known';

/**
 * Simple planning summary inside Copy/Add dialogs.
 * Calculated in hand (actual cash left) + actual income received in
 * the target month. No expected income. Account balance is shown
 * separately and is never added in: it may differ from calculated
 * in hand if some entries are not mapped to an account.
 */
const CarryForwardCard = ({ summary, targetLabel, targetYear, targetMonth, cashNow, accountBalance, freeBalance, goalsAllocated }: {
  summary: CarryForwardSummary;
  targetLabel: string;
  targetYear: number;
  targetMonth: number;
  /** Cumulative calculated in hand through today. */
  cashNow: CumulativeCash;
  accountBalance: number;
  freeBalance: number;
  goalsAllocated: number;
}) => {
  const row = "flex items-center justify-between gap-3 py-0.5 text-[13px]";
  const now = new Date();
  const targetIndex = monthIndex(targetYear, targetMonth);
  const nowIndex = monthIndex(now.getFullYear(), now.getMonth());
  const isCurrentMonth = targetIndex === nowIndex;
  // Current month: cumulative in hand right now. Any other month: the
  // cumulative opening carried into it (through the previous month) —
  // never just last month's left, and a no-income month keeps it.
  const rowLabel = isCurrentMonth
    ? 'Cash in hand now (free balance)'
    : `In hand at start of ${targetLabel.split(' ')[0]} (through ${format(new Date(summary.previousYear, summary.previousMonth), 'MMM yyyy')})`;
  const inHandAmount = isCurrentMonth ? freeBalance : summary.openingBalance;
  const hasAnchor = isCurrentMonth ? true : summary.hasCashAnchor;
  return (
    <div className="rounded-xl border border-emerald-600/25 bg-emerald-50/70 px-3 py-2 dark:bg-emerald-950/20">
      <p className="text-[13px] font-semibold">Planning {targetLabel}</p>
      <div className="mt-0.5">
        <div className={row}>
          <span className="text-muted-foreground">{rowLabel}</span>
          <b className={`tabular-nums ${inHandAmount < 0 ? 'text-red-500' : ''}`}>
            {hasAnchor ? inHandLabel(inHandAmount) : 'Not known yet'}
          </b>
        </div>
        <p className="text-[11px] leading-4 text-muted-foreground">
          {isCurrentMonth
            ? `Accounts ${inr(accountBalance)} − goals allocated ${inr(goalsAllocated)} = free ${inr(freeBalance)}.`
            : anchorLabel(summary.anchorDate, summary.anchorKind)}
        </p>
        <div className={row}>
          <span className="text-muted-foreground">Accounts · goals inside</span>
          <b className="tabular-nums">{inr(accountBalance)} · {inr(goalsAllocated)}</b>
        </div>
        <div className={row}>
          <span className="text-muted-foreground">{targetLabel.split(' ')[0]} income received</span>
          {summary.hasActualIncome
            ? <b className="tabular-nums">{inr(summary.actualIncome)}</b>
            : <b className="text-muted-foreground">Income not added yet</b>}
        </div>
        {!isCurrentMonth && (
          <div className={`${row} border-t border-emerald-600/20 font-semibold`}>
            <span>Total to plan with</span>
            <b className={`tabular-nums ${summary.totalAvailable < 0 ? 'text-red-500' : ''}`}>{inHandLabel(summary.totalAvailable)}</b>
          </div>
        )}
        <p className="pt-0.5 text-[11px] leading-4 text-muted-foreground">Goals are inside accounts. Free balance is what is not allocated to a goal.</p>
      </div>
    </div>
  );
};

/** Sticky compact dialog header: title left, always-visible X right,
 *  clear of the phone status bar / notch. */
const BudgetDialogHeader = ({ title, subtitle, closeDisabled }: {
  title: string; subtitle: string; closeDisabled?: boolean;
}) => (
  <DialogHeader className="shrink-0 space-y-0 border-b border-border px-4 pb-2.5 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-left sm:pt-4">
    <div className="flex items-center justify-between gap-3">
      <DialogTitle className="text-base leading-tight">{title}</DialogTitle>
      <DialogClose asChild>
        <button type="button" aria-label={closeDisabled ? 'Close unavailable while saving' : 'Close'} title={closeDisabled ? 'Please wait — saving…' : 'Close'} disabled={closeDisabled}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground disabled:opacity-50">
          <X className="h-5 w-5" />
        </button>
      </DialogClose>
    </div>
    <div className="text-xs text-muted-foreground">{subtitle}</div>
  </DialogHeader>
);

export const Budget = () => {
  const { t, locale } = useLanguage();
  const { toast } = useToast();
  const { data, isLoading: isFinancialLoading, hasCompleteSnapshot, addBudget, updateBudget, deleteBudget, updateExpense } = useFinancial();
  const cardGradient = useCardGradient('budget');

  const [newBudget, setNewBudget] = useState<{
    name: string;
    limit: string;
    icon: string;
    period: 'monthly' | 'weekly' | 'yearly';
    type: 'expenses' | 'savings' | 'investment';
    linkedId?: string;
    startMonth?: number;
  }>({
    name: '',
    limit: '',
    icon: '💰',
    period: 'monthly',
    type: 'expenses'
  });

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [budgetFormError, setBudgetFormError] = useState('');
  const [showBudgetIcons, setShowBudgetIcons] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetCategory | null>(null);
  const [isUnbudgetedSheetOpen, setIsUnbudgetedSheetOpen] = useState(false);
  const [mappingTargets, setMappingTargets] = useState<Record<string, string>>({});
  const [mappingBusyKey, setMappingBusyKey] = useState<string | null>(null);
  const [periodFilter, setPeriodFilter] = useState<'all' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [isCopyOpen, setIsCopyOpen] = useState(false);
  const [copySourceYear, setCopySourceYear] = useState(getYear(new Date()));
  const [copySourceMonth, setCopySourceMonth] = useState(getMonth(new Date()));
  const [copySelected, setCopySelected] = useState<Set<string>>(new Set());
  // Copy target month: starts as the page filter, changeable in dialog.
  const [copyTargetYear, setCopyTargetYear] = useState(getYear(new Date()));
  const [copyTargetMonth, setCopyTargetMonth] = useState(getMonth(new Date()));
  // Add/Edit dialog target: starts as the page filter, changeable in
  // dialog so the user never has to change the filter first.
  const [dialogYear, setDialogYear] = useState(getYear(new Date()));
  const [dialogMonth, setDialogMonth] = useState(getMonth(new Date()));
  const [dialogWeek, setDialogWeek] = useState(1);
  const [copyBusy, setCopyBusy] = useState(false);
  // Reminders only to show bills due in the budget info text. Bills
  // are not subtracted from Safe (see safeSpendCap). Null = not
  // loaded yet, so bills are labelled unknown instead of shown as ₹0.
  const [reminders, setReminders] = useState<CachedNote[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadNotesOfflineFirst()
      .then((notes) => {
        if (cancelled) return;
        // Offline with an empty cache may mean "never loaded", not
        // "no bills" — keep bills unknown in that case.
        setReminders(!getOnline() && notes.length === 0 ? null : notes);
      })
      .catch(() => { if (!cancelled) setReminders(null); });
    return () => { cancelled = true; };
  }, []);
  const [isSavingBudget, setIsSavingBudget] = useState(false);
  const savingBudgetRef = useRef(false);
  const copyBusyRef = useRef(false);

  // Date selection state
  const currentDate = new Date();
  const [selectedYear, setSelectedYear] = useState(getYear(currentDate));
  const [selectedMonth, setSelectedMonth] = useState(getMonth(currentDate));
  const [selectedWeek, setSelectedWeek] = useState(-1); // -1 = all weeks
  const [showBudgetInfo, setShowBudgetInfo] = useState(false);

  // Generate options for date selectors
  const yearOptions = Array.from({ length: 5 }, (_, i) => getYear(currentDate) - 2 + i);
  const monthOptions = Array.from({ length: 12 }, (_, i) => i);
  const weeksInSelectedMonth = weeksInMonth(selectedYear === -1 ? getYear(currentDate) : selectedYear, selectedMonth === -1 ? getMonth(currentDate) : selectedMonth);
  const weekOptions = Array.from({ length: weeksInSelectedMonth }, (_, i) => i + 1);
  const weekFilterEnabled = periodFilter === 'weekly' && selectedYear !== -1 && selectedMonth !== -1;

  // Date-view range for Unbudgeted only. Card spend uses each budget's own
  // period interval (below), never this wider selection.
  const isInDateView = (date: string) => {
    const entryDate = new Date(`${String(date).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(entryDate.getTime())) return false;
    if (selectedYear !== -1 && entryDate.getFullYear() !== selectedYear) return false;
    if (selectedMonth !== -1 && entryDate.getMonth() !== selectedMonth) return false;
    return true;
  };

  // Filter budgets to show only those relevant to the selected period
  const filteredBudgets = useMemo(() => {
    // All months: expand legacy undated monthly budgets into one instance
    // per month with dated budgets, so tracked count and Budget total add
    // up with the single-month views instead of dropping a month instance.
    const expanded = expandLegacyMonthlyBudgets(data.budgets, selectedYear, selectedMonth, {
      year: getYear(currentDate),
      month: getMonth(currentDate),
    });
    return expanded.filter(budget => {
      // If budget doesn't have date fields, show it (legacy budgets)
      if (budget.year == null && budget.month == null && budget.week == null) {
        return true;
      }

      // Check if budget matches the selected period
      if (budget.period === 'yearly') {
        if (selectedYear === -1 && selectedMonth === -1) return true;
        const interval = budgetInterval(budget, {
          year: selectedYear === -1 ? getYear(currentDate) : selectedYear,
          month: selectedMonth === -1 ? getMonth(currentDate) : selectedMonth,
        });
        if (selectedYear !== -1 && selectedMonth !== -1) {
          const view = new Date(selectedYear, selectedMonth, 1);
          if (view >= interval.start && view <= interval.end) return true;
        } else if (selectedYear !== -1) {
          // All months of a year: yearly budget must overlap that year.
          if (interval.start <= new Date(selectedYear, 11, 31) && interval.end >= new Date(selectedYear, 0, 1)) return true;
        } else {
          // All years, one month: that month must fall inside the budget year.
          for (let offset = 0; offset < 12; offset += 1) {
            if (new Date(interval.start.getFullYear(), interval.start.getMonth() + offset, 1).getMonth() === selectedMonth) return true;
          }
        }
      }
      if (budget.period === 'monthly'
        && (selectedYear === -1 || budget.year === selectedYear)
        && (selectedMonth === -1 || budget.month === selectedMonth)) return true;
      if (budget.period === 'weekly'
        && (selectedYear === -1 || budget.year === selectedYear)
        && (selectedMonth === -1 || budget.month === selectedMonth)
        && (periodFilter !== 'weekly' || selectedWeek === -1 || budget.week === selectedWeek)) return true;
      
      return false;
    });
  }, [data.budgets, selectedYear, selectedMonth, selectedWeek, periodFilter]);

  // Card spend is matched inside each budget's OWN period, so All months /
  // All years aggregate budget instances like-for-like instead of charging
  // every month's spending to one month's budget. Matched entry ids let the
  // header count each transaction once across duplicate/monthly+yearly cards.
  const budgetsWithRealSpent = useMemo(() => {
    // Legacy undated budgets key against the viewed month, so an undated
    // Food budget duplicates the dated Food budget shown beside it.
    const duplicateFallback = {
      year: selectedYear === -1 ? getYear(currentDate) : selectedYear,
      month: selectedMonth === -1 ? getMonth(currentDate) : selectedMonth,
      week: selectedWeek === -1 ? Math.ceil(currentDate.getDate() / 7) : selectedWeek,
    };
    const duplicateCounts = new Map<string, number>();
    filteredBudgets.forEach((budget) => {
      const key = duplicateBudgetKey(budget, duplicateFallback);
      duplicateCounts.set(key, (duplicateCounts.get(key) || 0) + 1);
    });
    return filteredBudgets.map(budget => {
      const interval = budgetInterval(budget, {
        year: selectedYear === -1 ? getYear(currentDate) : selectedYear,
        month: selectedMonth === -1 ? getMonth(currentDate) : selectedMonth,
      });
      const fallback = {
        year: selectedYear === -1 ? getYear(currentDate) : selectedYear,
        month: selectedMonth === -1 ? getMonth(currentDate) : selectedMonth,
      };
      // Yearly savings card = goal progress in its year (existing
      // assignment inside the year counts, allocation moves do not),
      // so it reconciles with the Savings page and Home yearly rows.
      const matchedEntries: MatchedEntry[] = (budget.period === 'yearly' && budget.linked_type === 'savings'
        ? yearlySavingsBudgetEntries(budget, data, fallback)
        : null) ?? matchedEntriesForBudget(budget, data, fallback);

      return {
        ...budget,
        spent: matchedEntries.reduce((sum, entry) => sum + entry.amount, 0),
        matchedEntries,
        interval,
        isDuplicate: (duplicateCounts.get(duplicateBudgetKey(budget, duplicateFallback)) || 0) > 1,
      };
    });
  }, [filteredBudgets, data.expenses, data.accounts, data.investments, data.savings, data.investmentTransactions, data.investmentAssetEvents, data.savingsTransactions, selectedYear, selectedMonth, selectedWeek]);

  // Unbudgeted = expenses in the selected date view whose category has no
  // budget relevant to that view (not a whole extra year of expenses).
  const unbudgetedExpensesList = useMemo(() => {
    const budgetNorms = filteredBudgets
      .filter(budget => !budget.linked_type || budget.linked_type === 'expenses')
      .map(budget => normalizeBudgetName(budget.category));
    const matchedExpenseIds = new Set(
      budgetsWithRealSpent.flatMap(budget => budget.matchedEntries.map(entry => entry.id)),
    );
    return data.expenses
      .filter(expense => isInDateView(expense.date)
        && !matchedExpenseIds.has(`expense:${expense.id}`)
        && !filteredBudgets.some(budget => (!budget.linked_type || budget.linked_type === 'expenses') && categoryMatchesBudget(expense.category, expense.subcategory, (expense as any).customCategory, budget.category)))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [filteredBudgets, budgetsWithRealSpent, data.expenses, selectedYear, selectedMonth]);

  const unbudgetedExpenses = useMemo(
    () => unbudgetedExpensesList.reduce((sum, e) => sum + e.amount, 0),
    [unbudgetedExpensesList]
  );

  const expenseBudgetOptions = useMemo(
    () => Array.from(new Set(
      filteredBudgets
        .filter(budget => !budget.linked_type || budget.linked_type === 'expenses')
        .map(budget => budget.category)
        .filter(Boolean)
    )).sort((a, b) => a.localeCompare(b)),
    [filteredBudgets]
  );

  const unbudgetedCategoryGroups = useMemo(() => {
    const groups = new Map<string, typeof unbudgetedExpensesList>();
    unbudgetedExpensesList.forEach(expense => {
      groups.set(expense.category, [...(groups.get(expense.category) || []), expense]);
    });
    return Array.from(groups.entries())
      .map(([category, expenses]) => ({
        category,
        expenses,
        total: expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0),
      }))
      .sort((a, b) => b.total - a.total);
  }, [unbudgetedExpensesList]);

  const mapExpensesToBudget = async (
    expenses: typeof unbudgetedExpensesList,
    targetCategory: string,
    busyKey: string,
  ) => {
    if (mappingBusyKey) return;
    if (!targetCategory) {
      toast({
        variant: 'destructive',
        title: expenseBudgetOptions.length === 0 ? 'Create a budget first' : 'Choose a budget',
        description: expenseBudgetOptions.length === 0
          ? 'Add an expense budget, then map these expenses to it.'
          : 'Pick the budget from the list, then tap Map.',
      });
      return;
    }
    if (expenses.length === 0) return;
    setMappingBusyKey(busyKey);
    let mappedCount = 0;
    try {
      for (const expense of expenses) {
        const updated = await updateExpense(expense.id, {
          amount: expense.amount,
          date: expense.date,
          accountId: expense.accountId ?? null,
          category: targetCategory,
          subcategory: expense.subcategory || expense.category,
          paymentMode: expense.paymentMode,
          notes: expense.notes,
          customCategory: '',
          goalId: expense.goalId ?? null,
          linkedNoteId: expense.linkedNoteId ?? null,
        });
        if (updated) mappedCount += 1;
      }
      if (mappedCount > 0) {
        toast({
          title: 'Mapped to budget',
          description: `${mappedCount} ${mappedCount === 1 ? 'expense' : 'expenses'} moved to ${targetCategory}.`,
        });
        setMappingTargets(prev => {
          const next = { ...prev };
          delete next[busyKey];
          return next;
        });
      }
      if (mappedCount < expenses.length) {
        toast({
          variant: 'destructive',
          title: 'Some expenses were not mapped',
          description: 'Please try again for the remaining expenses.',
        });
      }
    } finally {
      setMappingBusyKey(null);
    }
  };

  const getProgressPercentage = (spent: number, limit: number) => {
    return Math.min((spent / limit) * 100, 100);
  };

  const getStatusColor = (spent: number, limit: number) => {
    const percentage = (spent / limit) * 100;
    if (percentage >= 100) return 'text-destructive';
    if (percentage >= 80) return 'text-orange-500';
    return 'text-green-500';
  };

  const getStatusIcon = (spent: number, limit: number) => {
    const percentage = (spent / limit) * 100;
    if (percentage >= 100) return <AlertTriangle className="w-4 h-4 text-destructive" />;
    if (percentage >= 80) return <TrendingUp className="w-4 h-4 text-orange-500" />;
    return <CheckCircle className="w-4 h-4 text-green-500" />;
  };

  const selectedSavingsGoal = newBudget.type === 'savings'
    ? data.savings.find(goal => goal.id === newBudget.linkedId)
    : undefined;
  const selectedGoalUsedAmount = selectedSavingsGoal
    ? data.expenses
      .filter(expense => expense.goalId === selectedSavingsGoal.id)
      .reduce((total, expense) => total + Number(expense.amount || 0), 0)
    : 0;
  const savingsGoalRemainingTarget = selectedSavingsGoal
    ? Math.max(0, Number(selectedSavingsGoal.target || 0) - Math.max(0, Number(selectedSavingsGoal.current || 0) - selectedGoalUsedAmount))
    : undefined;
  const enteredBudgetLimit = newBudget.limit.trim() ? Number(newBudget.limit) : 0;
  const savingsLimitExceedsGoal = savingsGoalRemainingTarget !== undefined
    && enteredBudgetLimit > savingsGoalRemainingTarget;
  const missingLinkedRecord = !editingBudget && (
    (newBudget.type === 'savings' && data.savings.length === 0)
    || (newBudget.type === 'investment' && data.investments.length === 0)
  );

  const duplicateBudgetsPreview = newBudget.name ? data.budgets.filter((budget) => {
    if (budget.id === editingBudget?.id) return false;
    const candidate = { category: newBudget.name, limit_amount: enteredBudgetLimit, period: newBudget.period, icon: newBudget.icon, year: dialogYear, month: newBudget.period === 'yearly' ? (newBudget.startMonth ?? 0) : dialogMonth, week: newBudget.period === 'weekly' ? dialogWeek : undefined, linked_type: newBudget.type, linked_id: newBudget.linkedId };
    return duplicateBudgetKey(budget, { year: candidate.year, month: candidate.month, week: candidate.week }) === duplicateBudgetKey(candidate as any);
  }) : [];
  const duplicateBudgetPreview = duplicateBudgetsPreview[0];
  const duplicateBudgetTotal = duplicateBudgetsPreview.reduce((sum, budget) => sum + Number(budget.limit_amount || 0), 0);

  const handleAddBudget = async () => {
    if (savingBudgetRef.current) return;
    if (missingLinkedRecord) {
      toast({
        title: newBudget.type === 'savings' ? 'No savings goal yet' : 'No investment yet',
        description: newBudget.type === 'savings'
          ? 'Create a savings goal in Savings first, then add this budget.'
          : 'Add an investment in Investments first, then add this budget.',
        variant: 'destructive',
      });
      return;
    }
    if (!newBudget.name) {
      setBudgetFormError('Select a category first. Your amount and month are saved in this form.');
      return;
    }
    if (!newBudget.limit) {
      setBudgetFormError('Enter the budget amount. Your category and month are saved in this form.');
      return;
    }

    if (!Number.isFinite(enteredBudgetLimit) || enteredBudgetLimit <= 0) {
      setBudgetFormError('Enter a budget amount greater than zero.');
      return;
    }


    // Additional validation for savings/investment budgets
    if ((newBudget.type === 'savings' || newBudget.type === 'investment') && !newBudget.linkedId) {
      setBudgetFormError(`Select a ${newBudget.type === 'savings' ? 'savings goal' : 'investment'} first. Your amount and month are saved in this form.`);
      return;
    }

    // Calculate current spending for this category (expenses only)
    const currentSpent = newBudget.type === 'expenses' ? 
      data.expenses
        .filter(expense => categoryMatchesBudget(expense.category, expense.subcategory, expense.customCategory, newBudget.name))
        .reduce((sum, expense) => sum + expense.amount, 0) : 0;

    // Add date-specific fields based on the selected period
    const budgetData: Omit<BudgetCategory, 'id'> = {
      category: newBudget.name,
      limit_amount: enteredBudgetLimit,
      period: newBudget.period,
      icon: newBudget.icon,
      year: dialogYear,
      month: newBudget.period === 'yearly' ? (newBudget.startMonth ?? 0) : dialogMonth,
      week: newBudget.period === 'weekly' ? dialogWeek : undefined,
      linked_type: newBudget.type,
      linked_id: newBudget.linkedId
    };

    // Effective-period key: a legacy undated Food budget already covers
    // this month, so creating another Food budget here is a duplicate.
    const duplicateKey = duplicateBudgetKey(budgetData);
    const duplicates = data.budgets.filter((budget) => budget.id !== editingBudget?.id
      && duplicateBudgetKey(budget, {
        year: budgetData.year ?? getYear(currentDate),
        month: budgetData.month ?? getMonth(currentDate),
        week: budgetData.week,
      }) === duplicateKey);
    if (duplicates.length) {
      const total = duplicates.reduce((sum, budget) => sum + Number(budget.limit_amount || 0), 0);
      toast({
        title: 'Budget already exists',
        description: `${duplicates.length} ${budgetData.period} budget${duplicates.length > 1 ? 's' : ''} for ${budgetData.category} already exist${duplicates.length > 1 ? '' : 's'} for this period, total ${formatCurrency(total)}. Edit ${duplicates.length > 1 ? 'one of those budgets' : 'that budget'} instead of creating a duplicate.`,
        variant: 'destructive',
      });
      return;
    }

    // Lock before the network call so a second tap during the save delay
    // cannot create a duplicate budget.
    savingBudgetRef.current = true;
    setIsSavingBudget(true);
    try {
      if (editingBudget) {
        const updated = await updateBudget(editingBudget.id, budgetData);
        if (!updated) return;
        toast({
          title: "Budget Updated",
          description: `Budget for ${newBudget.name} has been updated`,
        });
      } else {
        const savedBudget = await addBudget(budgetData);
        if (!savedBudget) return;
        toast({
          title: "Budget Added",
          description: `Budget for ${newBudget.name} created for ${format(new Date(dialogYear, dialogMonth), 'MMMM yyyy')}.`,
        });
      }
      // Show the saved budget: move the page filter to its month.
      setSelectedYear(dialogYear);
      setSelectedMonth(newBudget.period === 'yearly' ? (newBudget.startMonth ?? 0) : dialogMonth);
      setPeriodFilter(newBudget.period);
      setSelectedWeek(newBudget.period === 'weekly' ? dialogWeek : -1);
      setIsDialogOpen(false);
      window.setTimeout(() => {
        setEditingBudget(null);
        setNewBudget({ name: '', limit: '', icon: '💰', period: 'monthly', type: 'expenses' }); setBudgetFormError(''); setShowBudgetIcons(false);
      }, 300);
    } finally {
      savingBudgetRef.current = false;
      setIsSavingBudget(false);
    }
  };

  const handleEditBudget = (budget: BudgetCategory) => {
    setBudgetFormError(''); setShowBudgetIcons(false);
    setEditingBudget(budget);
    setNewBudget({
      name: budget.category,
      limit: budget.limit_amount.toString(),
      icon: displayBudgetIcon(budget.icon, budget.category),
      period: budget.period,
      type: budget.linked_type || 'expenses',
      linkedId: budget.linked_id || undefined,
      startMonth: budget.period === 'yearly' ? (budget.month ?? 0) : undefined
    });
    setDialogYear(budget.year ?? (selectedYear === -1 ? getYear(currentDate) : selectedYear));
    setDialogMonth(budget.period === 'yearly'
      ? (selectedMonth === -1 ? getMonth(currentDate) : selectedMonth)
      : (budget.month ?? (selectedMonth === -1 ? getMonth(currentDate) : selectedMonth)));
    setDialogWeek(budget.week ?? 1);
    setIsDialogOpen(true);
  };

  /** Add Budget opens for the month currently shown in the filter;
   *  the month can be changed inside the dialog. */
  const openAddBudget = () => {
    const year = selectedYear === -1 ? getYear(currentDate) : selectedYear;
    const month = selectedMonth === -1 ? getMonth(currentDate) : selectedMonth;
    setEditingBudget(null); setBudgetFormError(''); setShowBudgetIcons(false);
    // Fresh form on every Add open (deleted/cancelled values must not
    // return); values are preserved only while this dialog stays open.
    setNewBudget({ name: '', limit: '', icon: '💰', period: 'monthly', type: 'expenses' });
    setDialogYear(year);
    setDialogMonth(month);
    setDialogWeek(selectedWeek !== -1 ? selectedWeek
      : (year === getYear(currentDate) && month === getMonth(currentDate)
        ? Math.min(Math.ceil(currentDate.getDate() / 7), weeksInMonth(year, month)) : 1));
    setIsDialogOpen(true);
  };

  const handleDeleteBudget = async (budgetId: string) => {
    const deleted = await deleteBudget(budgetId);
    if (deleted) {
      toast({
        title: "Budget Deleted",
        description: "Budget has been successfully deleted."
      });
    }
  };

  // --- Copy budgets: exact copy of category/type/icon/amount ---
  // Source starts as the page filter month; target defaults to the next
  // month (Dec 2026 -> Jan 2027). A row is selectable when the
  // target month does not already have that category and no earlier
  // selectable row already covers it, so duplicates copy only once.
  const copyRows = copyCarryRows(data, copySourceYear, copySourceMonth, {
    year: copyTargetYear, month: copyTargetMonth,
  });
  const copySelectableIds = new Set<string>();
  {
    const covered = new Set<string>();
    copyRows.forEach((row) => {
      const key = duplicateBudgetKey(row.budget, { year: copySourceYear, month: copySourceMonth });
      if (!row.isTargetDuplicate && !covered.has(key)) {
        copySelectableIds.add(row.budget.id);
        covered.add(key);
      }
    });
  }
  // Duplicate source budgets copy once at their MERGED limit (Food
  // ₹300 + ₹1,500 copies as one ₹1,800 budget), so the target month's
  // plan equals the source month's merged plan instead of dropping
  // the duplicate's limit.
  const copyGroupLimit = new Map<string, number>();
  const copyGroupCount = new Map<string, number>();
  copyRows.forEach((row) => {
    const key = duplicateBudgetKey(row.budget, { year: copySourceYear, month: copySourceMonth });
    copyGroupLimit.set(key, (copyGroupLimit.get(key) || 0) + Number(row.budget.limit_amount || 0));
    copyGroupCount.set(key, (copyGroupCount.get(key) || 0) + 1);
  });
  const copyRowAmount = (row: (typeof copyRows)[number]) =>
    copyGroupLimit.get(duplicateBudgetKey(row.budget, { year: copySourceYear, month: copySourceMonth }))
    ?? Number(row.budget.limit_amount || 0);
  const copySelectedRows = copyRows.filter((row) => copySelectableIds.has(row.budget.id) && copySelected.has(row.budget.id));
  const copyNewTotal = copySelectedRows.reduce((sum, row) => sum + copyRowAmount(row), 0);
  // Count excluded ROWS by reason so the summary adds up with the list:
  // every row is to-copy, already in target, or a source duplicate.
  const copyAlreadyCount = copyRows.filter((row) => row.isTargetDuplicate).length;
  const copyDuplicateCount = copyRows.filter(
    (row) => !row.isTargetDuplicate && !copySelectableIds.has(row.budget.id),
  ).length;
  const copyTargetMonthName = format(new Date(copyTargetYear, copyTargetMonth), 'MMMM');

  const resetCopySelection = (sourceYear: number, sourceMonth: number, targetYear = copyTargetYear, targetMonth = copyTargetMonth) => {
    const rows = copyCarryRows(data, sourceYear, sourceMonth, { year: targetYear, month: targetMonth });
    const covered = new Set<string>();
    const selected = new Set<string>();
    rows.forEach((row) => {
      const key = duplicateBudgetKey(row.budget, { year: sourceYear, month: sourceMonth });
      if (!row.isTargetDuplicate && !covered.has(key)) {
        covered.add(key);
        selected.add(row.budget.id);
      }
    });
    setCopySelected(selected);
  };

  const openCopyDialog = () => {
    // From = month currently shown; To = the next month, so December
    // copies into January of the next year.
    const sourceYear = selectedYear === -1 ? getYear(currentDate) : selectedYear;
    const sourceMonth = selectedMonth === -1 ? getMonth(currentDate) : selectedMonth;
    const next = new Date(sourceYear, sourceMonth + 1, 1);
    setCopySourceYear(sourceYear);
    setCopySourceMonth(sourceMonth);
    setCopyTargetYear(next.getFullYear());
    setCopyTargetMonth(next.getMonth());
    resetCopySelection(sourceYear, sourceMonth, next.getFullYear(), next.getMonth());
    setIsCopyOpen(true);
  };

  const changeCopySource = (year: number, month: number) => {
    setCopySourceYear(year);
    setCopySourceMonth(month);
    resetCopySelection(year, month);
  };

  const changeCopyTarget = (year: number, month: number) => {
    setCopyTargetYear(year);
    setCopyTargetMonth(month);
    resetCopySelection(copySourceYear, copySourceMonth, year, month);
  };

  const handleCopyBudgets = async () => {
    const chosen = copySelectedRows;
    if (copyBusyRef.current) return;
    if (chosen.length === 0) {
      toast({ title: 'Nothing selected', description: 'Tick at least one budget to copy, or tap Cancel.', variant: 'destructive' });
      return;
    }
    copyBusyRef.current = true;
    setCopyBusy(true);
    let copied = 0;
    let failed = 0;
    const skippedAlready = copyAlreadyCount;
    const skippedDuplicate = copyDuplicateCount;
    const copiedKeys = new Set<string>();
    for (const row of chosen) {
      const budget = row.budget;
      const key = duplicateBudgetKey({ ...budget, year: copyTargetYear, month: copyTargetMonth });
      if (row.isTargetDuplicate || copiedKeys.has(key)) { continue; }
      copiedKeys.add(key);
      // Exact copy; duplicates copy once at the merged limit.
      // Offline-safe: addBudget queues when offline.
      const saved = await addBudget({
        category: budget.category,
        limit_amount: copyRowAmount(row),
        period: 'monthly',
        icon: budget.icon,
        year: copyTargetYear,
        month: copyTargetMonth,
        linked_type: budget.linked_type,
        linked_id: budget.linked_id,
      });
      if (saved) copied++; else failed++;
    }
    copyBusyRef.current = false;
    setCopyBusy(false);
    setIsCopyOpen(false);
    if (copied > 0) {
      // Show the copied budgets: move the page filter to the target.
      setSelectedYear(copyTargetYear);
      setSelectedMonth(copyTargetMonth);
      setPeriodFilter('monthly');
      setSelectedWeek(-1);
    }
    toast({
      title: copied > 0 ? 'Budgets copied' : 'Nothing copied',
      description: `${copied} budget${copied === 1 ? '' : 's'} copied to ${format(new Date(copyTargetYear, copyTargetMonth), 'MMMM yyyy')}${skippedAlready > 0 ? ` · ${skippedAlready} already in ${copyTargetMonthName}` : ''}${skippedDuplicate > 0 ? ` · ${skippedDuplicate} duplicate skipped` : ''}${failed > 0 ? ` · ${failed} could not be saved` : ''}.`,
    });
  };

  // --- Planning summary for the Add/Edit dialog month ---
  const addSummary = carryForwardSummary(data, dialogYear, dialogMonth);
  // Cumulative in hand through today (from the anchor), not just this
  // month's left — last month's leftover is still in hand.
  const cashNow = cumulativeCashNow(data);
  const snapshot = netWorthSnapshot(data);
  const currentLeft = data.accounts.some(a => a.isActive) ? snapshot.freeBalance : cashNow.amount;
  const accountBalances = getAccountBalances(data);
  const totalAccountBalance = data.accounts
    .filter((account) => account.isActive)
    .reduce((total, account) => total + (accountBalances.get(account.id) || 0), 0);
  const copySummary = carryForwardSummary(data, copyTargetYear, copyTargetMonth);
  const yearlyStartMonth = newBudget.startMonth ?? 0;
  const yearlySummary = yearlyCarrySummary(data, dialogYear, yearlyStartMonth);
  const editingCountsInYearlyPeriod = editingBudget?.period === 'yearly'
    && editingBudget.year === dialogYear && (editingBudget.month ?? 0) === yearlyStartMonth;
  const yearlyBudgetTotal = plannedYearlyTotal(data, dialogYear, yearlyStartMonth)
    - (editingCountsInYearlyPeriod ? Number(editingBudget?.limit_amount || 0) : 0)
    + (newBudget.period === 'yearly' && Number.isFinite(enteredBudgetLimit) ? enteredBudgetLimit : 0);
  const yearlyPeriodLabel = `${format(new Date(yearlySummary.startYear, yearlySummary.startMonth), 'MMM yyyy')} – ${format(new Date(yearlySummary.endYear, yearlySummary.endMonth), 'MMM yyyy')}`;

  // Duplicate cards share ONE combined spent/total (merged union), so
  // no card stays stale at ₹4,839 while its duplicate shows ₹4,919.
  // Recomputed from current expenses: save/delete refreshes all cards.
  const shownBudgets = withMergedDuplicateDisplay(
    periodFilter === 'all' ? budgetsWithRealSpent : budgetsWithRealSpent.filter((b) => b.period === periodFilter),
    {
      year: selectedYear === -1 ? getYear(currentDate) : selectedYear,
      month: selectedMonth === -1 ? getMonth(currentDate) : selectedMonth,
      week: selectedWeek === -1 ? Math.ceil(currentDate.getDate() / 7) : selectedWeek,
    },
  ).slice().sort((a, b) => (b.displaySpent / Math.max(1, b.displayLimit)) - (a.displaySpent / Math.max(1, a.displayLimit)));
  // Duplicates merged for every total/count: limits summed (Food
  // ₹300 + ₹1,500 = ₹1,800 plan), spend counted once. Cards stay
  // individual with their warning; only aggregation merges, matching
  // Home's merged budget list.
  const shownDuplicateFallback = {
    year: selectedYear === -1 ? getYear(currentDate) : selectedYear,
    month: selectedMonth === -1 ? getMonth(currentDate) : selectedMonth,
    week: selectedWeek === -1 ? Math.ceil(currentDate.getDate() / 7) : selectedWeek,
  };
  const mergedGroups = mergedBudgetGroups(shownBudgets, shownDuplicateFallback);
  const mergedGroupByKey = new Map(mergedGroups.map((group) => [group.key, group]));
  // Monthly view: allocation is this month's share of weekly +
  // monthly + yearly budgets (yearly / 12, same category/goal once),
  // and used is all money out this month, so yearly-goal money added
  // this month counts here and income - used = cash left. Other
  // views keep their own period totals.
  const monthSummary = periodFilter === 'monthly' && selectedYear !== -1 && selectedMonth !== -1
    ? monthAllocationSummary(data, selectedYear, selectedMonth)
    : null;
  const totalBudget = roundToPaise(monthSummary
    ? monthSummary.allocation
    : mergedGroups.reduce((sum, group) => sum + group.limit, 0));
  const totalSpent = roundToPaise(monthSummary ? monthSummary.used : uniqueMatchedTotal(shownBudgets));
  const remainingBudget = roundToPaise(totalBudget - totalSpent);
  const budgetUsage = totalBudget > 0 ? Math.min((totalSpent / totalBudget) * 100, 100) : 0;
  const overBudgetCount = mergedGroups.filter((group) => group.spent > group.limit).length;
  const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 0,
  }).format(amount);
  const getBudgetPeriodGuidance = (amount: number, period: BudgetCategory['period']) => {
    if (!Number.isFinite(amount) || amount <= 0) return null;
    if (period === 'yearly') {
      return `About ${formatCurrency(amount / 12)} per month or ${formatCurrency(amount / 52)} per week.`;
    }
    if (period === 'monthly') {
      return `About ${formatCurrency((amount * 12) / 52)} per week (${formatCurrency(amount * 12)} per year).`;
    }
    return `About ${formatCurrency((amount * 52) / 12)} per month (${formatCurrency(amount * 52)} per year).`;
  };
  const selectedPeriodLabel = `${selectedMonth === -1 ? 'All months' : format(new Date(2024, selectedMonth), 'MMMM')} ${selectedYear === -1 ? '· All years' : selectedYear}${periodFilter === 'weekly' ? (selectedWeek === -1 ? ' · All weeks' : ` · Week ${selectedWeek}`) : ''}`;
  // Monthly period is the whole month (1st to month end) even before
  // any budget exists, so period dates and days left including today
  // (21 Dec -> 11 days) match Home exactly.
  const guidanceIntervals = periodFilter === 'monthly' && selectedYear !== -1 && selectedMonth !== -1
    ? [budgetInterval({ period: 'monthly', year: selectedYear, month: selectedMonth }, { year: selectedYear, month: selectedMonth })]
    : periodFilter === 'weekly' && selectedYear !== -1 && selectedMonth !== -1
      ? [selectedWeek === -1
        ? budgetInterval({ period: 'monthly', year: selectedYear, month: selectedMonth }, { year: selectedYear, month: selectedMonth })
        : budgetInterval({ period: 'weekly', year: selectedYear, month: selectedMonth, week: selectedWeek }, { year: selectedYear, month: selectedMonth })]
      : shownBudgets.map((budget) => budget.interval);
  const guidance = safeGuidance({
    remaining: remainingBudget,
    periodFilter,
    selectedYear,
    selectedMonth,
    selectedWeek,
    intervals: guidanceIntervals,
  });
  const guidancePeriodLabel = guidance.periodStart && guidance.periodEnd
    ? formatBudgetPeriod({ start: guidance.periodStart, end: guidance.periodEnd })
    : null;
  // Over / near / safe counts use merged duplicate groups, so Food
  // ₹300 + ₹1,500 with ₹1,000 spent is one safe budget, not one over
  // plus one safe.
  const overCount = mergedGroups.filter((g) => g.spent > g.limit).length;
  const nearCount = mergedGroups.filter((g) => g.spent <= g.limit && g.limit > 0 && g.spent >= g.limit * 0.8).length;
  const safeCount = mergedGroups.filter((g) => g.limit <= 0 || g.spent < g.limit * 0.8).length;

  // --- Safe-spend cap ---
  // Monthly view: smaller of this month's cash left and plan left,
  // floored (cash ₹2,805 / 10 days = ₹280/day; test cash ₹1,418,
  // plan ₹8,568 -> ₹141/day). Other views keep cumulative/free cash.
  // Bills due are shown separately, never subtracted from Safe.
  const guidanceDays = guidance.phase === 'current' ? guidance.daysLeft : guidance.daysInPeriod;
  const cashForCap = guidance.periodEnd
    ? (guidance.phase === 'past'
      ? cumulativeCashLeft(data, format(guidance.periodEnd, 'yyyy-MM-dd'))
      : cashNow)
    : null;
  const isSelectedCurrentMonth = selectedYear === new Date().getFullYear() && selectedMonth === new Date().getMonth();
  // Account-first for the current month: cash left = account balances
  // free of goal allocation (opening/existing money included, not
  // income). Past months and no-account old data keep period flow.
  const cashLeftForCap = monthSummary && isSelectedCurrentMonth && data.accounts.some(a => a.isActive)
    ? snapshot.freeBalance
    : monthSummary
      ? monthSummary.cashLeft
      : guidance.phase !== 'past' && data.accounts.some(a => a.isActive)
        ? snapshot.freeBalance
        : cashForCap?.hasAnchor ? cashForCap.amount : null;
  const billsDueInfo = (() => {
    if (!guidance.periodEnd || guidance.phase === 'past') {
      return { billsDue: null as number | null, noAmountCount: 0, unknownReason: 'not counted for a past period' };
    }
    if (reminders === null) {
      return { billsDue: null as number | null, noAmountCount: 0, unknownReason: 'reminders not loaded yet' };
    }
    const periodEndKey = format(guidance.periodEnd, 'yyyy-MM-dd');
    const due = reminders.filter((reminder) =>
      !reminder.is_completed
      && typeof reminder.due_date === 'string'
      && reminder.due_date.slice(0, 10) <= periodEndKey);
    return {
      billsDue: due.reduce((sum, reminder) => sum + Math.max(0, Number(reminder.amount || 0)), 0),
      noAmountCount: due.filter((reminder) => !(Number(reminder.amount || 0) > 0)).length,
      unknownReason: '',
    };
  })();
  const safeCap = guidance.amount !== null && guidanceDays
    ? safeSpendCap({
      planLeft: remainingBudget,
      cashLeft: cashLeftForCap,
      days: guidanceDays,
    })
    : null;
  const safePerDay = safeCap ? safeCap.perDay : guidance.amount;
  const safeFormula = safeCap
    ? monthSummary
      ? isSelectedCurrentMonth && data.accounts.some(a => a.isActive)
        ? `Accounts ${inr(snapshot.accountsBalance)} − goals allocated ${inr(snapshot.savingsInGoals)} = cash left ${inrSigned(cashLeftForCap ?? 0)}. Safe = smaller of cash left and plan left ${inrExactSigned(remainingBudget)}, ÷ ${guidanceDays} days. This month flow: income ${inrExact(monthSummary.income)} − used ${inrExact(totalSpent)} = ${inrExactSigned(monthSummary.cashLeft)}.`
        : `Income ${inrExact(monthSummary.income)} − used ${inrExact(totalSpent)} = cash left ${inrExactSigned(monthSummary.cashLeft)}. Safe = smaller of cash left and plan left ${inrExactSigned(remainingBudget)}, ÷ ${guidanceDays} days.`
      : `Cash left ${cashLeftForCap === null ? 'unknown' : inrSigned(cashLeftForCap)}. Plan left ${inrExactSigned(remainingBudget)}. Safe = smaller of the two, ÷ ${guidanceDays} days.`
    : null;
  const safeFormulaNote = safeCap
    ? [
      cashLeftForCap === null ? 'Cash left unknown (no records yet) — not counted in Safe.' : '',
      billsDueInfo.billsDue === null ? `Bills due unknown (${billsDueInfo.unknownReason}).` : billsDueInfo.billsDue > 0 ? `Bills due ${inr(billsDueInfo.billsDue)} — shown separately, not subtracted from Safe.` : '',
      billsDueInfo.noAmountCount > 0 ? `${billsDueInfo.noAmountCount} due reminder${billsDueInfo.noAmountCount === 1 ? '' : 's'} without an amount.` : '',
      !monthSummary && cashLeftForCap !== null && cashLeftForCap < 0 ? 'Goals are more than accounts — assign goals to accounts or add missing balance.' : '',
      monthSummary && monthSummary.unbudgetedUsed > 0.5 ? `Not in budget ${inr(monthSummary.unbudgetedUsed)} is counted in used.` : '',
    ].filter(Boolean).join(' ')
    : '';
  const budgetPeriodLabel = (budget: (typeof shownBudgets)[number]) => {
    if (budget.period === 'yearly') {
      return `${format(budget.interval.start, 'MMM yyyy')} – ${format(budget.interval.end, 'MMM yyyy')} · Yearly`;
    }
    if (budget.period === 'weekly') return `${format(budget.interval.start, 'd MMM')} – ${format(budget.interval.end, 'd MMM yyyy')} · Weekly`;
    return `${format(budget.interval.start, 'MMMM yyyy')} · Monthly`;
  };

  if (!hasCompleteSnapshot) return <FinancialLoadGate label="budgets" />;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-2.5 p-3 pb-4 sm:p-4 animate-fade-in">
      <FinancialLoadNotice />
      <section className="overflow-hidden rounded-[24px] p-3.5 text-white shadow-lg sm:p-4" style={cardGradient}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight sm:text-xl">{t('budgets')}</h1>
            <p className="truncate text-[11px] font-medium text-white/90">{selectedPeriodLabel} · {shownBudgets.length} tracked</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${overBudgetCount > 0 ? 'bg-red-500/90' : 'bg-white/15'}`}>
              {overBudgetCount > 0 ? `${overBudgetCount} over` : `${budgetUsage.toFixed(0)}% used`}
            </span>
            <button type="button" onClick={() => setShowBudgetInfo(v => !v)} aria-expanded={showBudgetInfo} aria-label="Budget details" className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/85 active:scale-95">
              <Info className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
        <p className="mt-2.5 text-[11px] font-semibold uppercase tracking-wide text-white/85">{monthSummary ? ((cashLeftForCap ?? monthSummary.cashLeft) >= 0 ? t('cashLeft') : 'Cash overspent') : remainingBudget >= 0 ? 'Budget plan left' : 'Over budget plan'}</p>
        <p className="break-words text-[28px] font-extrabold leading-tight tabular-nums tracking-tight">₹{Math.round(Math.abs(monthSummary ? (cashLeftForCap ?? monthSummary.cashLeft) : remainingBudget)).toLocaleString(locale)}</p>
        <p className="break-words text-xs font-medium text-white">
          {safePerDay !== null && safePerDay > 0
            ? <>{t('safePerDay')} <b>₹{Math.round(safePerDay).toLocaleString(locale)}{t('perDay')}</b>{guidance.phase === 'current' && guidance.daysLeft !== null ? <> · {guidance.daysLeft} {guidance.daysLeft === 1 ? 'day' : 'days'} left</> : guidance.daysInPeriod ? <> · {guidance.daysInPeriod} days</> : null}</>
            : <b>{shownBudgets.length === 0 && !monthSummary ? 'No budgets in this view' : 'Safe ₹0/day'}</b>}
        </p>
        <p className="break-words text-xs font-medium tabular-nums text-white">{t('planLeft')} {inrExactSigned(remainingBudget)} · {t('used')} {inrExact(totalSpent)} {t('of')} {inrExact(totalBudget)}</p>
        {monthSummary && (() => {
          const warning = budgetExtraWarning(totalBudget, monthSummary.income);
          if (!warning) return null;
          return (
            <p role="alert" className="mt-2 rounded-xl bg-amber-400/20 px-3 py-2 text-xs font-semibold tabular-nums text-amber-100">
              Budget plan {inr(warning.plan)} · {warning.incomeMissing ? 'Income not added yet' : <>Income {inr(warning.income)} · Extra {inr(warning.extra)} from old balance</>}
            </p>
          );
        })()}
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20">
          <div className={`h-full rounded-full transition-all ${budgetUsage >= 100 ? 'bg-red-400' : budgetUsage >= 80 ? 'bg-amber-300' : 'bg-emerald-300'}`} style={{ width: `${budgetUsage}%` }} />
        </div>
        {showBudgetInfo && (
          <div className="mt-2.5 space-y-1 rounded-2xl bg-white/10 p-2.5 text-[11px] leading-4 text-white/90">
            <p>{monthSummary ? 'Weekly + monthly + yearly allocation for this month' : 'Plan only, not cash in hand'} · {overCount} over · {nearCount} near · {safeCount} safe</p>
            {guidancePeriodLabel && <p>{guidancePeriodLabel}</p>}
            {guidance.note && <p>{guidance.note}</p>}
            {safeFormula && (shownBudgets.length > 0 || monthSummary) && <p className="tabular-nums">{safeFormula}</p>}
            {safeFormulaNote && (shownBudgets.length > 0 || monthSummary) && <p className="text-amber-200/90">{safeFormulaNote}</p>}
            <button type="button" onClick={() => setIsUnbudgetedSheetOpen(true)} className="font-bold text-amber-300 underline-offset-2 active:scale-[0.98]">
              Unbudgeted ₹{Math.round(unbudgetedExpenses).toLocaleString(locale)} — tap to map
            </button>
          </div>
        )}
      </section>

      <div className="grid grid-cols-3 gap-2">
        <Select value={selectedYear.toString()} onValueChange={(value) => setSelectedYear(parseInt(value))}>
          <SelectTrigger className="h-11 rounded-xl text-sm" aria-label="Year"><SelectValue /></SelectTrigger>
          <SelectContent side="bottom" align="start" sideOffset={4} className="bg-background border-border max-h-[min(320px,60dvh)] overflow-y-auto">
            <SelectItem value="-1">All years</SelectItem>{yearOptions.map(year => <SelectItem key={year} value={year.toString()}>{year}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={selectedMonth.toString()} onValueChange={(value) => setSelectedMonth(parseInt(value))}>
          <SelectTrigger className="h-11 rounded-xl text-sm" aria-label="Month"><SelectValue /></SelectTrigger>
          <SelectContent side="bottom" align="start" sideOffset={4} className="bg-background border-border max-h-[min(320px,60dvh)] overflow-y-auto">
            <SelectItem value="-1">All months</SelectItem>{monthOptions.map(month => <SelectItem key={month} value={month.toString()}>{format(new Date(2024, month), 'MMMM')}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={(weekFilterEnabled ? selectedWeek : -1).toString()} onValueChange={(value) => setSelectedWeek(parseInt(value))} disabled={!weekFilterEnabled}>
          <SelectTrigger className="h-11 rounded-xl text-sm disabled:opacity-50" aria-label="Week (Weekly view only)" title={weekFilterEnabled ? 'Week' : 'Week filter works in Weekly view'}><SelectValue /></SelectTrigger>
          <SelectContent side="bottom" align="end" sideOffset={4} className="bg-background border-border max-h-[min(320px,60dvh)] overflow-y-auto">
            <SelectItem value="-1">All weeks</SelectItem>{weekOptions.map(week => <SelectItem key={week} value={week.toString()}>Week {week}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {!weekFilterEnabled && (
        <p className="-mt-1 text-right text-[11px] text-muted-foreground">Week filter works in Weekly view</p>
      )}

      {/* Unbudgeted Expenses Bottom Sheet */}
      <Sheet open={isUnbudgetedSheetOpen} onOpenChange={(open) => { if (!mappingBusyKey) setIsUnbudgetedSheetOpen(open); }}>
        <SheetContent side="bottom" className="h-[80vh] flex flex-col">
          <SheetHeader className="text-left">
            <SheetTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-orange-500" />
              Unbudgeted Expenses
            </SheetTitle>
            <SheetDescription>
              Map a full category or one expense to an existing budget.
              Total: <span className="font-semibold text-orange-500">₹{unbudgetedExpenses.toLocaleString(locale)}</span>
            </SheetDescription>
          </SheetHeader>

          <ScrollArea className="flex-1 mt-4 -mx-6 px-6">
            {unbudgetedExpensesList.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <CheckCircle className="w-12 h-12 text-green-500 mb-3" />
                <p className="text-sm text-muted-foreground">
                  No unbudgeted expenses for this period.
                </p>
              </div>
            ) : (
              <div className="space-y-5 pb-6">
                {expenseBudgetOptions.length === 0 && (
                  <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                    Create an expense budget first, then map these expenses to it.
                  </div>
                )}

                <section className="space-y-2">
                  <div>
                    <h3 className="font-semibold">Map full category</h3>
                    <p className="text-xs text-muted-foreground">Move every shown expense in that category together.</p>
                  </div>
                  {unbudgetedCategoryGroups.map(group => {
                    const key = `category:${group.category}`;
                    const target = mappingTargets[key] || '';
                    const busy = mappingBusyKey === key;
                    return (
                      <div key={group.category} className="rounded-xl border bg-card p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{group.category}</p>
                            <p className="text-xs text-muted-foreground">
                              {group.expenses.length} {group.expenses.length === 1 ? 'expense' : 'expenses'}
                            </p>
                          </div>
                          <p className="shrink-0 font-bold tabular-nums text-orange-500">
                            ₹{group.total.toLocaleString(locale)}
                          </p>
                        </div>
                        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                          <Select
                            value={target}
                            onValueChange={value => setMappingTargets(prev => ({ ...prev, [key]: value }))}
                            disabled={expenseBudgetOptions.length === 0 || Boolean(mappingBusyKey)}
                          >
                            <SelectTrigger className="h-11 min-w-0" aria-label={`Choose budget for ${group.category}`}>
                              <SelectValue placeholder="Choose budget" />
                            </SelectTrigger>
                            <SelectContent>
                              {expenseBudgetOptions.map(category => (
                                <SelectItem key={category} value={category}>{category}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            className="h-11 px-4"
                            disabled={Boolean(mappingBusyKey)} aria-busy={busy}
                            onClick={() => mapExpensesToBudget(group.expenses, target, key)}
                          >
                            {busy ? 'Mapping…' : `Map all ${group.expenses.length}`}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </section>

                <section className="space-y-2">
                  <div>
                    <h3 className="font-semibold">Map one expense</h3>
                    <p className="text-xs text-muted-foreground">Move only the selected expense.</p>
                  </div>
                  {unbudgetedExpensesList.map((expense) => {
                    const key = `expense:${expense.id}`;
                    const target = mappingTargets[key] || '';
                    const busy = mappingBusyKey === key;
                    return (
                      <div key={expense.id} className="rounded-xl border bg-card p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{expense.notes || expense.category}</p>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              {expense.category} · {formatDisplayDate(expense.date)}
                              {expense.subcategory ? ` · ${expense.subcategory}` : ''}
                            </p>
                          </div>
                          <p className="shrink-0 font-semibold tabular-nums">
                            ₹{Number(expense.amount || 0).toLocaleString(locale)}
                          </p>
                        </div>
                        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                          <Select
                            value={target}
                            onValueChange={value => setMappingTargets(prev => ({ ...prev, [key]: value }))}
                            disabled={expenseBudgetOptions.length === 0 || Boolean(mappingBusyKey)}
                          >
                            <SelectTrigger className="h-11 min-w-0" aria-label="Choose budget for this expense">
                              <SelectValue placeholder="Choose budget" />
                            </SelectTrigger>
                            <SelectContent>
                              {expenseBudgetOptions.map(category => (
                                <SelectItem key={category} value={category}>{category}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            variant="outline"
                            className="h-11 px-4"
                            disabled={Boolean(mappingBusyKey)} aria-busy={busy}
                            onClick={() => mapExpensesToBudget([expense], target, key)}
                          >
                            {busy ? 'Mapping…' : 'Map'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              </div>
            )}
          </ScrollArea>
          <div className="shrink-0 border-t border-border pt-3 pb-[env(safe-area-inset-bottom)]">
            <Button variant="outline" className="h-11 w-full" disabled={Boolean(mappingBusyKey)}
              onClick={() => setIsUnbudgetedSheetOpen(false)}>
              {mappingBusyKey ? 'Mapping…' : 'Cancel'}
            </Button>
          </div>
        </SheetContent>
      </Sheet>


      {/* Add Budget Button */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <h2 className="flex items-center gap-2 whitespace-nowrap text-base font-semibold sm:text-lg"><Target className="h-5 w-5 shrink-0 text-primary" />Category budgets</h2>
        <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
        <Button variant="outline" className="h-10 flex-1 border-zinc-300 bg-white px-3 text-sm text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:hover:bg-zinc-800 sm:flex-none" onClick={openCopyDialog}>
          <Copy className="w-4 h-4 mr-1.5" />
          Copy
        </Button>
        <Dialog open={isCopyOpen} onOpenChange={(open) => { if (!copyBusyRef.current) setIsCopyOpen(open); }}>
          <DialogContent hideCloseButton className="bg-background border-border left-0 top-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 data-[state=open]:animate-none data-[state=closed]:animate-none sm:left-[50%] sm:top-[50%] sm:h-[92dvh] sm:max-h-[92dvh] sm:w-[calc(100vw-2rem)] sm:max-w-2xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border">
            <BudgetDialogHeader title="Copy budgets" closeDisabled={copyBusy}
              subtitle={`${format(new Date(copySourceYear, copySourceMonth), 'MMM yyyy')} → ${format(new Date(copyTargetYear, copyTargetMonth), 'MMM yyyy')} · untick any you don't want`} />
            <div className="grid shrink-0 grid-cols-[2.2rem_1fr_5.5rem] items-center gap-2 px-4 pt-3">
              <Label className="text-xs">From</Label>
              <Select value={copySourceMonth.toString()} onValueChange={(v) => changeCopySource(copySourceYear, parseInt(v))}>
                <SelectTrigger className="h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-background border-border z-50">
                  {monthOptions.map((m) => <SelectItem key={m} value={m.toString()}>{format(new Date(2024, m), 'MMMM')}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={copySourceYear.toString()} onValueChange={(v) => changeCopySource(parseInt(v), copySourceMonth)}>
                <SelectTrigger className="h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-background border-border z-50">
                  {yearOptions.map((y) => <SelectItem key={y} value={y.toString()}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
              <Label className="text-xs">To</Label>
              <Select value={copyTargetMonth.toString()} onValueChange={(v) => changeCopyTarget(copyTargetYear, parseInt(v))}>
                <SelectTrigger className="h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-background border-border z-50">
                  {monthOptions.map((m) => <SelectItem key={m} value={m.toString()}>{format(new Date(2024, m), 'MMMM')}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={copyTargetYear.toString()} onValueChange={(v) => changeCopyTarget(parseInt(v), copyTargetMonth)}>
                <SelectTrigger className="h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-background border-border z-50">
                  {yearOptions.map((y) => <SelectItem key={y} value={y.toString()}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <p className="shrink-0 px-4 pt-2 text-[13px] text-muted-foreground">
              Cash in hand now (free) <b className={`tabular-nums ${currentLeft < 0 ? 'text-red-500' : 'text-foreground'}`}>{inHandLabel(currentLeft)}</b>
              {' · '}Opening for {format(new Date(copyTargetYear, copyTargetMonth), 'MMM yyyy')} <b className={`tabular-nums ${copySummary.openingBalance < 0 ? 'text-red-500' : 'text-foreground'}`}>{copySummary.hasCashAnchor ? inHandLabel(copySummary.openingBalance) : 'Not known yet'}</b>
              {' · '}Account balance <b className="text-foreground tabular-nums">{inr(totalAccountBalance)}</b>
              {' · '}{format(new Date(copyTargetYear, copyTargetMonth), 'MMM')} income{' '}
              {copySummary.hasActualIncome
                ? <b className="text-foreground tabular-nums">{inr(copySummary.actualIncome)}</b>
                : 'not added yet'}
              <span className="block text-[11px] leading-4">Free = accounts {inr(snapshot.accountsBalance)} − goals allocated {inr(snapshot.savingsInGoals)}. Goals are inside accounts.</span>
            </p>
            {copyRows.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No monthly budgets in {format(new Date(copySourceYear, copySourceMonth), 'MMMM yyyy')}. Choose another month.</p>
            ) : (
              <>
                <div className="flex shrink-0 items-center justify-between px-4 pt-2 text-xs">
                  <span className="text-muted-foreground">{copySelectedRows.length} to copy · {copyAlreadyCount} already in {copyTargetMonthName} · {copyDuplicateCount} duplicate · {inr(copyNewTotal)}</span>
                  <span className="flex gap-3">
                    <button type="button" className="font-medium text-primary" onClick={() => resetCopySelection(copySourceYear, copySourceMonth)}>Select all</button>
                    <button type="button" className="font-medium text-primary" onClick={() => setCopySelected(new Set())}>Clear</button>
                  </span>
                </div>
                <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-4 pb-3 pt-2 [-webkit-overflow-scrolling:touch]">
                  <div className="space-y-1.5 pb-1">
                    {copyRows.map((row) => {
                      const budget = row.budget;
                      const selectable = copySelectableIds.has(budget.id);
                      const selected = selectable && copySelected.has(budget.id);
                      return (
                        <div key={budget.id} className={`rounded-lg border px-2.5 py-2 ${selectable ? '' : 'opacity-50'}`}>
                          <label className={`flex items-center gap-3 ${selectable ? 'cursor-pointer' : ''}`}>
                            <Checkbox
                              checked={selected}
                              disabled={!selectable}
                              onCheckedChange={(checked) => setCopySelected((prev) => {
                                const next = new Set(prev);
                                if (checked) next.add(budget.id); else next.delete(budget.id);
                                return next;
                              })}
                            />
                            <CategoryIcon icon={categoryDisplay(budget.category).icon} color={categoryDisplay(budget.category).color} label={budget.category} className="h-10 w-10" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium leading-tight">{categoryDisplay(budget.category).label}</span><span className="block truncate text-[11px] text-muted-foreground">{categoryDisplay(budget.category).detail}</span>
                              <span className="block text-xs text-muted-foreground">
                                {selectable
                                  ? <>{inr(copyRowAmount(row))} / month{(copyGroupCount.get(duplicateBudgetKey(budget, { year: copySourceYear, month: copySourceMonth })) || 1) > 1 ? ' · duplicates merged' : ''}</>
                                  : <>{inr(Number(budget.limit_amount || 0))} / month</>}
                                {row.isLegacy ? ' · applies every month' : ''}
                              </span>
                              {row.isTargetDuplicate && (
                                <span className="block text-xs font-medium text-amber-600 dark:text-amber-400">Already in {copyTargetMonthName} — will not copy again</span>
                              )}
                            </span>
                            {!row.isTargetDuplicate && !selectable
                              ? <Badge variant="secondary" className="shrink-0">Duplicate</Badge>
                              : null}
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
            <div className="flex shrink-0 gap-2 border-t border-border bg-background px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              <Button variant="outline" className="h-11 flex-1" onClick={() => setIsCopyOpen(false)} disabled={copyBusy}>Cancel</Button>
              <Button className="h-11 flex-[1.4] text-sm" onClick={handleCopyBudgets} disabled={copyBusy} aria-busy={copyBusy}>
                {copyBusy ? 'Copying…' : `Copy ${copySelectedRows.length} budget${copySelectedRows.length === 1 ? '' : 's'} · ${inr(copyNewTotal)}`}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        <Dialog open={isDialogOpen} onOpenChange={(open) => {
          if (savingBudgetRef.current) return;
          setIsDialogOpen(open);
        }}>
          <Button data-tour="add-budget" className="h-10 flex-1 px-3 text-sm sm:flex-none sm:px-4" onClick={openAddBudget}>
            <Plus className="w-4 h-4 mr-1.5 shrink-0" />
            Add Budget
          </Button>
          <DialogContent hideCloseButton className="bg-background border-border left-0 top-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 data-[state=open]:animate-none data-[state=closed]:animate-none sm:left-[50%] sm:top-[50%] sm:h-[92dvh] sm:max-h-[92dvh] sm:w-[calc(100vw-2rem)] sm:max-w-2xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border">
            <BudgetDialogHeader title={editingBudget ? 'Edit Budget' : 'Add New Budget'} closeDisabled={isSavingBudget}
              subtitle={newBudget.period === 'yearly' ? `Year ${dialogYear}` :
                newBudget.period === 'monthly' ? format(new Date(dialogYear, dialogMonth), 'MMMM yyyy') :
                `Week ${dialogWeek} of ${format(new Date(dialogYear, dialogMonth), 'MMMM yyyy')}`} />
            <div className="min-h-0 flex-1 touch-pan-y space-y-2.5 overflow-y-auto overscroll-contain px-4 pb-4 pt-3 [-webkit-overflow-scrolling:touch]">
              {newBudget.type === 'expenses' ? (
                <div>
                  <Label className="text-sm font-semibold">1. Category</Label>
                  <CategoryPicker
                    value={newBudget.name || undefined}
                    recentValues={[...data.budgets.map((b) => b.category), ...data.expenses.map((e) => e.category)]}
                    onChange={(selection) => { setNewBudget((prev) => ({ ...prev, name: selection.value, icon: emojiForCategory(selection.sub) })); setBudgetFormError(''); }}
                  />
                </div>
              ) : newBudget.type === 'savings' ? (
                <div>
                  <Label className="text-sm font-semibold" htmlFor="savings-goal">1. Savings Goal</Label>
                  {data.savings.length === 0 ? (
                    <p role="status" className="mt-2 rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                      No savings goals yet. Create a savings goal in Savings before adding a savings budget.
                    </p>
                  ) : (
                    <Select value={newBudget.linkedId || ''} onValueChange={(value) => {
                      const selectedGoal = data.savings.find(s => s.id === value);
                      setNewBudget((prev) => ({ ...prev, linkedId: value, name: selectedGoal ? selectedGoal.name : '', icon: selectedGoal ? emojiForCategory(selectedGoal.name) : prev.icon })); setBudgetFormError('');
                    }}>
                      <SelectTrigger className="h-11 text-sm">
                        <SelectValue placeholder="Select a savings goal" />
                      </SelectTrigger>
                      <SelectContent className="bg-background border-border z-50">
                        {data.savings.map((goal) => (
                          <SelectItem key={goal.id} value={goal.id}>
                            {goal.name} (₹{goal.current.toLocaleString()} / ₹{goal.target.toLocaleString()})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              ) : (
                <div>
                  <Label className="text-sm font-semibold" htmlFor="investment">1. Investment</Label>
                  {data.investments.length === 0 ? (
                    <p role="status" className="mt-2 rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                      No investments yet. Add an investment in Investments before creating an investment budget.
                    </p>
                  ) : (
                    <Select value={newBudget.linkedId || ''} onValueChange={(value) => {
                      const selectedInvestment = data.investments.find(i => i.id === value);
                      setNewBudget((prev) => ({ ...prev, linkedId: value, name: selectedInvestment ? selectedInvestment.name : '', icon: selectedInvestment ? emojiForCategory(`${selectedInvestment.name} ${selectedInvestment.type || ''}`) : prev.icon })); setBudgetFormError('');
                    }}>
                      <SelectTrigger className="h-11 text-sm">
                        <SelectValue placeholder="Select an investment" />
                      </SelectTrigger>
                      <SelectContent className="bg-background border-border z-50">
                        {data.investments.map((investment) => (
                          <SelectItem key={investment.id} value={investment.id}>
                            {investment.name} ({investment.type}) - ₹{investment.current.toLocaleString()}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}
              <div>
                <Label className="text-sm font-semibold" htmlFor="limit">2. Amount (₹)</Label>
                <Input
                  id="limit"
                  type="number"
                  value={newBudget.limit}
                  onChange={(e) => { setNewBudget((prev) => ({ ...prev, limit: e.target.value })); setBudgetFormError(''); }}
                  placeholder="5000"
                  min="1"
                  inputMode="decimal"
                  autoComplete="off"
                  enterKeyHint="done"
                  onFocus={(e) => window.setTimeout(() => e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250)}
                  className="h-12 text-base"
                />
                {savingsGoalRemainingTarget !== undefined && selectedSavingsGoal && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Already saved {formatCurrency(Math.max(0, Number(selectedSavingsGoal.current || 0) - selectedGoalUsedAmount))} of {formatCurrency(Number(selectedSavingsGoal.target || 0))} · {formatCurrency(savingsGoalRemainingTarget)} left. Deposits in this period count toward the budget.
                  </p>
                )}
                {newBudget.type === 'investment' && (
                  <p className="mt-1 text-xs text-muted-foreground">Amount added during this period counts, including Mutual Fund statement import increase.</p>
                )}
              </div>
              {newBudget.name && (
                <p className="rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold" role="status">
                  Selected: {newBudget.name}{newBudget.limit ? ` · ₹${Number(newBudget.limit || 0).toLocaleString('en-IN')}` : ''} · {format(new Date(dialogYear, dialogMonth), 'MMM yyyy')} · {newBudget.period}
                </p>
              )}
              {duplicateBudgetPreview && <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium">{duplicateBudgetsPreview.length} budget{duplicateBudgetsPreview.length > 1 ? 's' : ''} already exist{duplicateBudgetsPreview.length > 1 ? '' : 's'} for {duplicateBudgetPreview.category} in this period, total {formatCurrency(duplicateBudgetTotal)}. Edit {duplicateBudgetsPreview.length > 1 ? 'one of those budgets' : 'that budget'} instead of creating a duplicate.</p>}
              {budgetFormError && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">{budgetFormError}</p>}
              <div className={`grid gap-2 ${newBudget.period === 'weekly' ? 'grid-cols-3' : 'grid-cols-2'}`}>
                {newBudget.period !== 'yearly' && (
                <div>
                  <Label className="text-xs">3. Month</Label>
                  <Select value={dialogMonth.toString()} onValueChange={(v) => {
                    const month = parseInt(v);
                    setDialogMonth(month);
                    setDialogWeek((week) => Math.min(week, weeksInMonth(dialogYear, month)));
                  }}>
                    <SelectTrigger className="h-11 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent className="bg-background border-border z-50">
                      {monthOptions.map((m) => <SelectItem key={m} value={m.toString()}>{format(new Date(2024, m), 'MMMM')}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                )}
                <div>
                  <Label className="text-xs">Year</Label>
                  <Select value={dialogYear.toString()} onValueChange={(v) => {
                    const year = parseInt(v);
                    setDialogYear(year);
                    setDialogWeek((week) => Math.min(week, weeksInMonth(year, dialogMonth)));
                  }}>
                    <SelectTrigger className="h-11 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent className="bg-background border-border z-50">
                      {yearOptions.map((y) => <SelectItem key={y} value={y.toString()}>{y}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {newBudget.period === 'weekly' && (
                <div>
                  <Label className="text-xs">Week</Label>
                  <Select value={dialogWeek.toString()} onValueChange={(v) => setDialogWeek(parseInt(v))}>
                    <SelectTrigger className="h-11 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent className="bg-background border-border z-50">
                      {Array.from({ length: weeksInMonth(dialogYear, dialogMonth) }, (_, i) => i + 1)
                        .map((w) => <SelectItem key={w} value={w.toString()}>Week {w}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                )}
              </div>
              <div>
                <Label className="text-xs" htmlFor="budget-type">Type</Label>
                <Select value={newBudget.type} onValueChange={(value: 'expenses' | 'savings' | 'investment') => {
                  setNewBudget((prev) => ({ ...prev, type: value, name: '', linkedId: undefined, icon: value === 'savings' ? '🎯' : value === 'investment' ? '📈' : '💰' })); setBudgetFormError(''); }}
                >
                  <SelectTrigger className="h-11 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-background border-border z-50">
                    <SelectItem value="expenses">Expenses</SelectItem>
                    <SelectItem value="savings">Savings</SelectItem>
                    <SelectItem value="investment">Investment</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs" htmlFor="period">Period</Label>
                <Select value={newBudget.period} onValueChange={(value: 'monthly' | 'weekly' | 'yearly') => setNewBudget((prev) => ({ ...prev, period: value }))}>
                  <SelectTrigger className="h-11 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-background border-border z-50">
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="weekly">Weekly</SelectItem>
                    <SelectItem value="yearly">Yearly</SelectItem>
                  </SelectContent>
                </Select>
                {newBudget.period === 'yearly' && (
                  <div className="mt-3">
                    <Label className="text-xs">Year starts in</Label>
                    <Select value={String(newBudget.startMonth ?? 0)} onValueChange={(value) => setNewBudget((prev) => ({ ...prev, startMonth: Number(value) }))}>
                      <SelectTrigger className="h-11 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent className="bg-background border-border z-50">
                        {['January','February','March','April','May','June','July','August','September','October','November','December'].map((name, index) => (
                          <SelectItem key={name} value={String(index)}>{name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {['January','February','March','April','May','June','July','August','September','October','November','December'][newBudget.startMonth ?? 0]} {dialogYear} to {['January','February','March','April','May','June','July','August','September','October','November','December'][((newBudget.startMonth ?? 0) + 11) % 12]} {(newBudget.startMonth ?? 0) === 0 ? dialogYear : dialogYear + 1}
                    </p>
                  </div>
                )}
                {getBudgetPeriodGuidance(Number(newBudget.limit), newBudget.period) && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Planning estimate: {getBudgetPeriodGuidance(Number(newBudget.limit), newBudget.period)} This is a reference only; the budget limit still applies to the selected period and is not automatically divided or transferred.
                  </p>
                )}
                {newBudget.period === 'yearly' && (
                  <div className="mt-2 rounded-xl border border-emerald-600/25 bg-emerald-50/70 px-3 py-2 dark:bg-emerald-950/20">
                    <p className="text-[13px] font-semibold">Planning {yearlyPeriodLabel}</p>
                    <div className="mt-0.5 text-[13px]">
                      <div className="flex items-center justify-between gap-3 py-0.5">
                        <span className="text-muted-foreground">Calculated in hand at start (cumulative through {format(new Date(yearlySummary.previousYear, yearlySummary.previousMonth), 'MMM yyyy')})</span>
                        <b className={`tabular-nums ${yearlySummary.openingBalance < 0 ? 'text-red-500' : ''}`}>{yearlySummary.hasCashAnchor ? inHandLabel(yearlySummary.openingBalance) : 'Not known yet'}</b>
                      </div>
                      <p className="text-[11px] leading-4 text-muted-foreground">{anchorLabel(yearlySummary.anchorDate, yearlySummary.anchorKind)}</p>
                      <div className="flex items-center justify-between gap-3 py-0.5">
                        <span className="text-muted-foreground">Account balance (all accounts)</span>
                        <b className="tabular-nums">{inr(totalAccountBalance)}</b>
                      </div>
                      <p className="py-0.5 text-[11px] leading-4 text-muted-foreground">Account balance is separate — don't add it to calculated in hand. It may differ if some entries are not mapped to an account.</p>
                      <div className="flex items-center justify-between gap-3 py-0.5">
                        <span className="text-muted-foreground">Income received in this period</span>
                        {yearlySummary.hasActualIncome
                          ? <b className="tabular-nums">{inr(yearlySummary.actualIncome)}</b>
                          : <b className="text-muted-foreground">Income not added yet</b>}
                      </div>
                      <div className="flex items-center justify-between gap-3 border-t border-emerald-600/20 py-1 font-semibold">
                        <span>Total available</span>
                        <b className={`tabular-nums ${yearlySummary.totalAvailable < 0 ? 'text-red-500' : ''}`}>{inHandLabel(yearlySummary.totalAvailable)}</b>
                      </div>
                      <div className="flex items-center justify-between gap-3 py-0.5">
                        <span className="text-muted-foreground">Yearly budget total</span>
                        <b className="tabular-nums">{inr(yearlyBudgetTotal)}</b>
                      </div>
                      <div className="flex items-center justify-between gap-3 py-0.5">
                        <span className="text-muted-foreground">Left after budget</span>
                        <b className={`tabular-nums ${yearlySummary.totalAvailable - yearlyBudgetTotal >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                          {yearlySummary.totalAvailable - yearlyBudgetTotal >= 0
                            ? inr(yearlySummary.totalAvailable - yearlyBudgetTotal)
                            : `Over by ${inr(Math.abs(yearlySummary.totalAvailable - yearlyBudgetTotal))}`}
                        </b>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <div>
                  <button type="button" aria-expanded={showBudgetIcons} onClick={() => setShowBudgetIcons((v) => !v)} className="flex min-h-11 w-full items-center justify-between rounded-xl border border-border px-3 text-left text-sm font-medium">
                    <span>Icon: {newBudget.icon} <span className="text-muted-foreground">(auto from category)</span></span><span>{showBudgetIcons ? 'Hide' : 'Change'}</span>
                  </button>
                  {showBudgetIcons && (<>
                  <div className="mt-1.5 grid grid-cols-6 gap-1.5 rounded-xl border border-border bg-muted/30 p-2 sm:grid-cols-8" role="group" aria-label="Choose budget icon">
                    {budgetEmojisFor(newBudget.type).map(item => (
                      <button
                        key={`${item.emoji}-${item.label}`}
                        type="button"
                        title={item.label}
                        aria-label={item.label}
                        aria-pressed={newBudget.icon === item.emoji}
                        onClick={() => setNewBudget((prev) => ({ ...prev, icon: item.emoji }))}
                        className={`flex h-10 items-center justify-center rounded-lg text-xl transition-all ${newBudget.icon === item.emoji ? 'bg-primary/15 ring-2 ring-primary scale-105' : 'bg-background hover:bg-muted'}`}
                      >
                        {item.emoji}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">Selected: {budgetEmojisFor(newBudget.type).find(item => item.emoji === newBudget.icon)?.label || 'Custom icon'}</p>
                  </>)}
              </div>
              <details className="rounded-xl border border-border px-3 py-2">
                <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">More options · Planning details (optional)</summary>
              {newBudget.period === 'monthly' && (
              <CarryForwardCard
                summary={addSummary}
                targetLabel={format(new Date(dialogYear, dialogMonth), 'MMMM yyyy')}
                targetYear={dialogYear}
                targetMonth={dialogMonth}
                cashNow={cashNow}
                accountBalance={totalAccountBalance}
                freeBalance={snapshot.freeBalance}
                goalsAllocated={snapshot.savingsInGoals}
              />
              )}
              </details>
            </div>
            <div className="flex shrink-0 gap-2 border-t border-border bg-background px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              <Button variant="outline" className="h-11 flex-1" disabled={isSavingBudget}
                onClick={() => { if (!savingBudgetRef.current) setIsDialogOpen(false); }}>Cancel</Button>
              <Button onClick={handleAddBudget} className="h-11 flex-[1.4] text-sm" disabled={isSavingBudget} aria-busy={isSavingBudget}>
                {isSavingBudget ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />{editingBudget ? 'Updating…' : 'Saving…'}</> : (editingBudget ? 'Update Budget' : 'Add Budget')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {(['monthly', 'weekly', 'yearly', 'all'] as const).map((period) => (
          <Button key={period} size="sm" variant={periodFilter === period ? 'default' : 'outline'} className="h-10 shrink-0 rounded-full capitalize"
            onClick={() => { setPeriodFilter(period); if (period !== 'weekly') setSelectedWeek(-1); }}>
            {period === 'all' ? 'All' : period} ({period === 'all' ? budgetsWithRealSpent.length : budgetsWithRealSpent.filter((b) => b.period === period).length})
          </Button>
        ))}
      </div>

      {/* Budget Categories */}
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
        {shownBudgets.length === 0 ? (
          <Card className="rounded-[24px] border-border/70 bg-card shadow-sm"><CardContent className="p-8 text-center">
            <p className="text-lg font-medium">No budgets set yet</p>
            <p className="text-sm text-muted-foreground">Tap Add Budget to create your first one.</p>
          </CardContent></Card>
        ) : (
          <>
            {shownBudgets.map((budget) => {
              const pct = budget.displayLimit > 0 ? (budget.displaySpent / budget.displayLimit) * 100 : 0;
              const remaining = budget.displayLimit - budget.displaySpent;
              const barColor = pct > 100 ? 'linear-gradient(90deg,#f87171,#dc2626)' : pct >= 80 ? 'linear-gradient(90deg,#fbbf24,#f59e0b)' : 'linear-gradient(90deg,#34d399,#059669)';
              const leftColor = pct > 100 ? 'text-red-500' : pct >= 80 ? 'text-amber-500' : 'text-emerald-500';
              const glow = pct > 100 ? 'rgba(220,38,38,.55)' : pct >= 80 ? 'rgba(245,158,11,.5)' : 'rgba(5,150,105,.45)';
              return (
                <div key={budget.rowKey} className="relative rounded-[24px] border border-amber-500/40 bg-gradient-to-br from-card to-amber-500/[0.06] px-4 py-3 shadow-[0_18px_40px_-24px_rgba(0,0,0,.55),inset_0_1px_0_rgba(255,255,255,.18)]">
                  <div className="flex items-center gap-3">
                    <CategoryIcon icon={categoryDisplay(budget.category).icon} color={categoryDisplay(budget.category).color} label={budget.category} className="h-14 w-14" />
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-[15px] font-semibold">{categoryDisplay(budget.category).label}</h3><p className="truncate text-[11px] text-muted-foreground">{categoryDisplay(budget.category).detail}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        ₹{budget.displaySpent.toLocaleString(locale)} / ₹{budget.displayLimit.toLocaleString(locale)}{budget.duplicateCount > 1 ? ` combined (${budget.duplicateCount} budgets)` : ''}
                        {budget.period === 'yearly' ? ` · ≈ ₹${Math.round(budget.displayLimit / 12).toLocaleString(locale)}/month` : ''}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">{budgetPeriodLabel(budget)}</p>
                      {budget.isDuplicate && (() => {
                        const group = mergedGroupByKey.get(duplicateBudgetKey(budget, shownDuplicateFallback));
                        return (
                          <p className="mt-0.5 flex items-start gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
                            <span>Duplicate budget{group ? <> — merged limit {inr(group.limit)}, spend {inr(group.spent)} counted once in totals</> : ' — spend counted once in total'}</span>
                          </p>
                        );
                      })()}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`text-sm font-bold tabular-nums ${leftColor}`}>
                        {remaining >= 0 ? `₹${remaining.toLocaleString(locale)} left` : `₹${Math.abs(remaining).toLocaleString(locale)} over`}
                      </p>
                      <p className="text-[11px] text-muted-foreground">{pct.toFixed(0)}% used</p>
                    </div>
                    <EditDeleteMenu
                      anchored
                      onEdit={() => handleEditBudget(budget)}
                      onDelete={() => handleDeleteBudget(budget.id)}
                      itemName="budget"
                      deleteTitle="Delete this budget?"
                      deleteDescription={`“${budget.category}” · ₹${Number(budget.limit_amount || 0).toLocaleString(locale)} limit · ${budgetPeriodLabel(budget)} · ₹${Number(budget.displaySpent || 0).toLocaleString(locale)} combined spent/saved. The budget plan is removed; your entries stay. This cannot be undone.`}
                    />
                  </div>
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, pct)}%`, background: barColor, boxShadow: `0 0 12px ${glow}` }} />
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      {/* Unbudgeted Expenses Warning */}
      {unbudgetedExpenses > 0 && (
        <Card className="border-orange-200 bg-orange-50 dark:bg-orange-950/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-orange-600">
              📊 Unbudgeted Expenses
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                ₹{unbudgetedExpenses.toLocaleString(locale)} of expenses have no budget category.
              </p>
              <Button variant="outline" className="mt-2 h-11" onClick={() => setIsUnbudgetedSheetOpen(true)}>
                View expenses
              </Button>
            </div>
          </CardContent>
        </Card>
      )}


      <AIInsightsCard
        title="AI budget tips"
        focus="budget"
        autoGenerate
        isDataLoading={isFinancialLoading}
        budgetView={{
          // Merged duplicate groups, same numbers as the header: limits
          // summed, spend once, warning kept via isDuplicate.
          rows: mergedGroups.map((group) => ({
            category: group.category,
            used: group.spent,
            limit: group.limit,
            period: group.period,
            linkedType: group.linkedType,
            isDuplicate: group.isDuplicate,
            duplicateCount: group.count,
          })),
          totalLimit: totalBudget,
          totalUsed: totalSpent,
          remaining: remainingBudget,
          safePerDay: shownBudgets.length > 0 ? safePerDay : null,
          safeLabel: shownBudgets.length > 0 ? guidance.label : 'No budgets in this view',
          safeFormula: shownBudgets.length > 0 ? safeFormula ?? undefined : undefined,
          daysLeft: guidanceDays,
          periodLabel: `${periodFilter === 'all' ? 'All periods' : periodFilter[0].toUpperCase() + periodFilter.slice(1)} · ${selectedPeriodLabel}`,
          unbudgeted: unbudgetedCategoryGroups[0]
            ? { name: unbudgetedCategoryGroups[0].category, total: unbudgetedCategoryGroups[0].total }
            : undefined,
        }}
      />
    </div>
  );
};
