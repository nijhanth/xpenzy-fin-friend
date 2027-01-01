import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useCardGradient } from '@/lib/cardColors';
import { CategoryIcon } from '@/components/forms/CategoryPicker';
import { categoryDisplay } from '@/lib/categoryTaxonomy';
import { NotificationCenter } from '@/components/ui/notification-center';
import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  ChartNoAxesColumn,
  CircleDollarSign,
  Info,
  Landmark,
  PiggyBank,
  LogOut,
  Plus,
  RefreshCw,
  ReceiptText,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useFinancial } from '@/contexts/FinancialContext';
import { useLanguage } from '@/i18n/language';
import { FinancialLoadGate, FinancialLoadNotice } from '@/components/layout/PageSkeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
const HomeFinancialOutlook = lazy(() => import('@/components/ai/HomeFinancialOutlook').then((m) => ({ default: m.HomeFinancialOutlook })));
import { AdBanner } from '@/components/ads/AdBanner';
import { FestivalOfferBanner } from '@/components/subscriptions/FestivalOfferBanner';
import { PlanExpiryBanner } from '@/components/subscriptions/PlanExpiryBanner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getAccountBalances } from '@/lib/financialAccounts';
import { formatBudgetPeriod, inrExact, inrExactSigned, mergedBudgetGroups, normalizeLinkedType, periodSafeGuidance, roundToPaise, safeSpendCap } from '@/lib/budgetTotals';
import { matchedEntriesForBudget, monthAllocationSummary, yearlySavingsBudgetEntries } from '@/lib/budgetCarryForward';
import { loadNotesOfflineFirst, type CachedNote } from '@/lib/notesCache';
import { getOnline } from '@/lib/connectivity';
import { assetEventAddedAmount } from '@/lib/addedMoney';
import { accountExtraBreakup, budgetExtraWarning, currentLendBorrowRows, monthFlowBreakdown, monthLendBorrowFlow, monthSelectionRange, reconcileAccountGoals, shiftMonthSelection, unappliedLendBorrowAdjustment } from '@/lib/accountSummary';
import { ACTUAL_CASH_LEFT_FORMULA, allocatedByAccount, currentInvestmentsValue, currentSavingsInGoals, formatSavingsRate, moneyForRange, netWorthSnapshot, savingsRatePercent } from '@/lib/moneySelectors';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';

const inr = (amount: number) => `₹${Math.round(amount).toLocaleString('en-IN')}`;
const inrSigned = (amount: number) => amount < 0 ? `-${inr(Math.abs(amount))}` : inr(amount);
const chartColors = ['hsl(var(--primary))', '#34d399', '#60a5fa', '#fbbf24', '#a78bfa'];
type RangePreset = 'this_week' | 'this_month' | 'last_month' | 'last_3_months' | 'this_year' | 'custom';
const toDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const useDateRangeFilter = (defaultPreset: RangePreset = 'this_month') => {
  const [preset, setPreset] = useState<RangePreset>(defaultPreset);
  const [customStart, setCustomStart] = useState(() => {
    const today = new Date();
    return toDateKey(new Date(today.getFullYear(), today.getMonth(), 1));
  });
  const [customEnd, setCustomEnd] = useState(() => toDateKey(new Date()));
  const range = useMemo(() => {
    const today = new Date();
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let start: Date;
    if (preset === 'this_week') {
      start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    } else if (preset === 'last_month') {
      start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      end.setDate(0);
    } else if (preset === 'last_3_months') {
      start = new Date(today.getFullYear(), today.getMonth() - 2, 1);
    } else if (preset === 'this_year') {
      start = new Date(today.getFullYear(), 0, 1);
    } else if (preset === 'custom') {
      const first = customStart || toDateKey(new Date(today.getFullYear(), today.getMonth(), 1));
      const last = customEnd || toDateKey(today);
      return first <= last ? { start: first, end: last } : { start: last, end: first };
    } else {
      start = new Date(today.getFullYear(), today.getMonth(), 1);
    }
    return { start: toDateKey(start), end: toDateKey(end) };
  }, [preset, customStart, customEnd]);
  const label = `${new Date(`${range.start}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} – ${new Date(`${range.end}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;

  return { preset, setPreset, customStart, setCustomStart, customEnd, setCustomEnd, range, label };
};

type DateRangeFilter = ReturnType<typeof useDateRangeFilter>;

const DateRangeFilterControl = ({ filter, widget, options }: { filter: DateRangeFilter; widget: string; options?: Array<{ value: RangePreset; label: string }> }) => (
  <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
    <Select value={filter.preset} onValueChange={(value) => filter.setPreset(value as RangePreset)}>
      <SelectTrigger className="h-9 w-full sm:w-[160px]" aria-label={`Filter ${widget} by date range`}>
        <SelectValue placeholder="Choose a range" />
      </SelectTrigger>
      <SelectContent>
        {(options || [
          { value: 'this_month', label: 'This month' },
          { value: 'last_month', label: 'Last month' },
          { value: 'last_3_months', label: 'Last 3 months' },
          { value: 'this_year', label: 'This year' },
          { value: 'custom', label: 'Custom range' },
        ]).map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
    {filter.preset === 'custom' && (
      <div className="grid grid-cols-2 gap-2">
        <Input aria-label={`${widget} start date`} type="date" value={filter.customStart} max={filter.customEnd} onChange={(event) => filter.setCustomStart(event.target.value)} className="h-9 min-w-0 px-2 text-xs" />
        <Input aria-label={`${widget} end date`} type="date" value={filter.customEnd} min={filter.customStart} onChange={(event) => filter.setCustomEnd(event.target.value)} className="h-9 min-w-0 px-2 text-xs" />
      </div>
    )}
  </div>
);

interface Props {
  onAdd: () => void;
  onAddIncome: () => void;
  onNavigate: (tab: string) => void;
}

export const Dashboard = ({ onAdd, onAddIncome, onNavigate }: Props) => {
  const { t, locale } = useLanguage();
  const { data, isLoading, hasCompleteSnapshot, refreshBudgets, refreshExpenses, refreshIncome, refreshSavingsTransactions, refreshInvestmentTransactions } = useFinancial();
  const cardGradient = useCardGradient('home');
  const { user, signOut } = useAuth();
  const { toast } = useToast();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  // My accounts month flow: swipe/arrows move one month, tap the month
  // for a month-year picker. Money now above it never changes month.
  const [accountsFlowMonth, setAccountsFlowMonth] = useState(() => {
    const today = new Date();
    return { year: today.getFullYear(), month: today.getMonth() };
  });
  const [accountsFlowPickerOpen, setAccountsFlowPickerOpen] = useState(false);
  const [accountsFlowPickerYear, setAccountsFlowPickerYear] = useState(() => new Date().getFullYear());
  const accountsFlowTouchX = useRef<number | null>(null);
  const handleAccountsOpenChange = (open: boolean) => {
    if (open) {
      const today = new Date();
      setAccountsFlowMonth({ year: today.getFullYear(), month: today.getMonth() });
      setAccountsFlowPickerOpen(false);
    }
    setAccountsOpen(open);
  };
  const [openInfo, setOpenInfo] = useState<'left' | 'income' | 'expenses' | 'savings' | 'investments' | null>(null);
  const [showBudgetInfo, setShowBudgetInfo] = useState(false);
  const toggleInfo = (id: NonNullable<typeof openInfo>) => setOpenInfo((open) => (open === id ? null : id));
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
  const accountBalances = useMemo(() => getAccountBalances(data), [data]);
  const activeAccounts = data.accounts.filter((item) => item.isActive);
  const totalAccountBalance = activeAccounts.reduce((total, item) => total + (accountBalances.get(item.id) || 0), 0);
  const [categoryType, setCategoryType] = useState<'expenses' | 'savings' | 'investment'>('expenses');
  const budgetDateFilter = useDateRangeFilter();
  // Monthly budget period is the whole month (1st to month end), never
  // 1st-to-today: safe/day divides the plan left by the days left in
  // the period including today (21 Dec -> 11 days), exactly like the
  // Budgets page. Other presets use their full calendar period too.
  const budgetPeriodRange = useMemo(() => {
    const today = new Date();
    const { start, end } = budgetDateFilter.range;
    if (budgetDateFilter.preset === 'this_month' || budgetDateFilter.preset === 'last_3_months') {
      return { start, end: toDateKey(new Date(today.getFullYear(), today.getMonth() + 1, 0)) };
    }
    if (budgetDateFilter.preset === 'this_year') return { start, end: `${today.getFullYear()}-12-31` };
    if (budgetDateFilter.preset === 'this_week') {
      const weekStart = new Date(`${start}T12:00:00`);
      weekStart.setDate(weekStart.getDate() + 6);
      return { start, end: toDateKey(weekStart) };
    }
    return { start, end };
  }, [budgetDateFilter.preset, budgetDateFilter.range]);
  const budgetPeriodInterval = useMemo(() => ({
    start: new Date(`${budgetPeriodRange.start}T00:00:00`),
    end: new Date(`${budgetPeriodRange.end}T23:59:59.999`),
  }), [budgetPeriodRange]);
  const budgetPeriodLabel = formatBudgetPeriod(budgetPeriodInterval);
  const categoryDateFilter = useDateRangeFilter();
  const [flowPeriod, setFlowPeriod] = useState<'last4' | 'this_year' | 'last_year'>('last4');
  const [selectedFlowMonth, setSelectedFlowMonth] = useState<string | null>(null);
  const [flowInView, setFlowInView] = useState(false);
  const flowCardRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = flowCardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setFlowInView(true); return; }
    const observer = new IntersectionObserver(([entry]) => setFlowInView(entry.isIntersecting), { threshold: 0.25 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const topExpensesDateFilter = useDateRangeFilter();
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const dayOfMonth = now.getDate();
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  const stats = useMemo(() => {
    const monthExpenses = data.expenses.filter((entry) => entry.date?.startsWith(monthKey));
    const monthIncome = data.income.filter((entry) => entry.date?.startsWith(monthKey));
    const inRange = (date: string | undefined, range: DateRangeFilter['range']) => Boolean(date && date >= range.start && date <= range.end);
    const cashFlowRange = flowPeriod === 'this_year'
      ? { start: `${year}-01-01`, end: `${year}-12-31` }
      : flowPeriod === 'last_year'
        ? { start: `${year - 1}-01-01`, end: `${year - 1}-12-31` }
        : { start: toDateKey(new Date(year, month - 4, 1)), end: toDateKey(new Date(year, month, 0)) };
    const categoryExpenses = data.expenses.filter((entry) => inRange(entry.date, categoryDateFilter.range));
    const cashFlowExpenses = data.expenses.filter((entry) => inRange(entry.date, cashFlowRange));
    const cashFlowIncome = data.income.filter((entry) => inRange(entry.date, cashFlowRange));
    const cashFlowSavingsTransactions = data.savingsTransactions.filter((entry) => inRange(entry.date, cashFlowRange) && !entry.notes?.startsWith('Existing balance adjustment:') && !entry.notes?.startsWith('Existing balance allocation:'));
    const cashFlowInvestmentTransactions = data.investmentTransactions.filter((entry) =>
      inRange(entry.date, cashFlowRange) && !entry.notes?.startsWith('Statement snapshot:'));
    const activityExpenses = data.expenses;
    const activityIncome = data.income;
    const topExpenses = data.expenses
      .filter((entry) => inRange(entry.date, topExpensesDateFilter.range))
      .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0) || b.date.localeCompare(a.date))
      .slice(0, 5);
    // One shared definition (moneySelectors + addedMoney) for Actual
    // cash left and savings rate, identical on Home/Calendar/Reports:
    // cash left = income - expenses - savings added - investments added.
    const monthStart = `${monthKey}-01`;
    const monthEnd = toDateKey(new Date(year, month, 0));
    const monthMoney = moneyForRange(data, monthStart, monthEnd);
    const spent = monthMoney.expenses;
    const monthInvestmentContributions = monthMoney.investmentsAdded;
    const received = monthMoney.income;
    const monthSavingsContributions = monthMoney.savingsAdded;
    const rangeStartMonth = new Date(`${budgetPeriodRange.start.slice(0, 7)}-01T00:00:00`);
    const rangeEndMonth = new Date(`${budgetPeriodRange.end.slice(0, 7)}-01T00:00:00`);
    const monthlyBudgets = data.budgets.filter((budget) => {
      if (budget.period !== 'monthly') return false;
      if (budget.year == null && budget.month == null) return true;
      for (const cursor = new Date(rangeStartMonth); cursor <= rangeEndMonth; cursor.setMonth(cursor.getMonth() + 1)) {
        if ((budget.year == null || budget.year === cursor.getFullYear()) &&
          (budget.month == null || budget.month === cursor.getMonth())) return true;
      }
      return false;
    });
    const expenseCategories = categoryExpenses.reduce<Record<string, number>>((totals, entry) => {
      totals[entry.category] = (totals[entry.category] || 0) + Number(entry.amount || 0);
      return totals;
    }, {});
    const savingsCategories: Record<string, number> = {};
    const categorySavingsTransactions = data.savingsTransactions.filter((entry) => inRange(entry.date, categoryDateFilter.range) && Number(entry.amount || 0) > 0 && !entry.notes?.startsWith('Existing balance adjustment:') && !entry.notes?.startsWith('Existing balance allocation:'));
    for (const transaction of categorySavingsTransactions) {
      const goal = data.savings.find((item) => item.id === transaction.savings_goal_id);
      const name = goal?.name || 'Other savings';
      savingsCategories[name] = (savingsCategories[name] || 0) + Number(transaction.amount || 0);
    }
    for (const goal of data.savings) {
      const transactionTotal = data.savingsTransactions
        .filter((transaction) => transaction.savings_goal_id === goal.id)
        .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);
      const startingBalance = Math.max(0, Number(goal.current || 0) - transactionTotal);
      if (startingBalance > 0 && inRange(goal.date, categoryDateFilter.range)) {
        savingsCategories[goal.name] = (savingsCategories[goal.name] || 0) + startingBalance;
      }
    }
    const investmentCategories: Record<string, number> = {};
    const categoryInvestmentTransactions = data.investmentTransactions.filter((entry) => inRange(entry.date, categoryDateFilter.range) && Number(entry.amount || 0) > 0);
    for (const transaction of categoryInvestmentTransactions) {
      const investment = data.investments.find((item) => item.id === transaction.investment_id);
      const name = investment?.name || 'Other investments';
      investmentCategories[name] = (investmentCategories[name] || 0) + Number(transaction.amount || 0);
    }
    for (const event of data.investmentAssetEvents || []) {
      if (!inRange(event.date, categoryDateFilter.range) || (event.event_type !== 'purchase' && event.event_type !== 'opening')) continue;
      const investment = data.investments.find((item) => item.id === event.investment_id);
      const name = investment?.name || 'Other investments';
      investmentCategories[name] = (investmentCategories[name] || 0) + assetEventAddedAmount(event);
    }
    for (const investment of data.investments) {
      if (investment.notes?.startsWith('Imported from mutual fund statement snapshots.') || investment.notes?.startsWith('Imported from Angel One statement snapshots.')) continue;
      if ((data.investmentAssetEvents || []).some((event) => event.investment_id === investment.id)) continue;
      const hasTransactions = data.investmentTransactions.some((transaction) => transaction.investment_id === investment.id);
      const startingInvestment = Number(investment.initial_invested || (!hasTransactions ? investment.invested : 0) || 0);
      if (startingInvestment > 0 && inRange(investment.date, categoryDateFilter.range)) {
        investmentCategories[investment.name] = (investmentCategories[investment.name] || 0) + startingInvestment;
      }
    }
    const categoryBreakdowns = {
      expenses: expenseCategories,
      savings: savingsCategories,
      investment: investmentCategories,
    };
    const categoryDetails = Object.fromEntries(Object.entries(categoryBreakdowns).map(([type, entries]) => {
      const categories = Object.entries(entries).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
      const chart = categories.slice(0, 4);
      const otherCategoryTotal = categories.slice(4).reduce((total, entry) => total + entry.value, 0);
      if (otherCategoryTotal > 0) chart.push({ name: 'Other', value: otherCategoryTotal });
      return [type, { categories, chart }];
    })) as Record<'expenses' | 'savings' | 'investment', { categories: Array<{ name: string; value: number }>; chart: Array<{ name: string; value: number }> }>;
    // Budget plan left must reconcile with the Budgets page: same
    // budgets, same matched spend counted once (unbudgeted expenses do
    // not reduce the plan), same period. A legacy undated budget
    // applies to every month in the period, so it expands to one
    // instance per month; a dated budget counts only in its month.
    const periodMonths: { year: number; month: number }[] = [];
    for (const cursor = new Date(rangeStartMonth); cursor <= rangeEndMonth; cursor.setMonth(cursor.getMonth() + 1)) {
      periodMonths.push({ year: cursor.getFullYear(), month: cursor.getMonth() });
    }
    const budgetInstances = monthlyBudgets.flatMap((entry) => {
      const months = entry.year == null && entry.month == null
        ? periodMonths
        : [{ year: entry.year ?? rangeStartMonth.getFullYear(), month: entry.month ?? rangeStartMonth.getMonth() }];
      return months.map((instanceMonth) => {
        const instance = { ...entry, year: instanceMonth.year, month: instanceMonth.month };
        const matchedEntries = matchedEntriesForBudget(instance, data, instanceMonth)
          .filter((matched) => !matched.date || inRange(matched.date, budgetPeriodRange));
        return { budget: instance, matchedEntries };
      });
    });
    // Duplicates merged exactly like the Budgets page
    // (mergedBudgetGroups / duplicateBudgetKey): same category in the
    // same effective month is one row, limits summed (Food ₹300 +
    // ₹1,500 = ₹1,800), matched spend counted once — never once per
    // duplicate. Different months stay separate rows, so a multi-month
    // range cannot charge one month's spend to another month's budget.
    const mergedMonthly = mergedBudgetGroups(
      budgetInstances.map((row) => ({ ...row.budget, matchedEntries: row.matchedEntries })),
    );
    // Monthly allocation counts every period's share for this month:
    // monthly limits + weekly limits in the month + yearly limits / 12
    // (same category/goal in two periods counted once). Used is all
    // money out in the range — expenses + savings added + investments
    // added - returned — including yearly-goal money added this month
    // and anything unbudgeted, so income - used = cash left exactly.
    const allocationSummaries = periodMonths.map(({ year: y, month: m }) =>
      monthAllocationSummary(data, y, m));
    const budget = allocationSummaries.reduce((total, summary, index) => {
      const { year: y, month: m } = periodMonths[index];
      const monthStart = `${y}-${String(m + 1).padStart(2, '0')}-01`;
      const monthEnd = toDateKey(new Date(y, m + 1, 0));
      const overlapStart = budgetPeriodRange.start > monthStart ? budgetPeriodRange.start : monthStart;
      const overlapEnd = budgetPeriodRange.end < monthEnd ? budgetPeriodRange.end : monthEnd;
      const overlapDays = Math.max(0, Math.round(
        (new Date(`${overlapEnd}T12:00:00`).getTime() - new Date(`${overlapStart}T12:00:00`).getTime()) / 86400000) + 1);
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      return total + roundToPaise(summary.allocation * Math.min(1, overlapDays / daysInMonth));
    }, 0);
    const rangeMoney = moneyForRange(data, budgetPeriodRange.start, budgetPeriodRange.end);
    const rangeSpent = roundToPaise(rangeMoney.expenses + rangeMoney.savingsAdded
      + rangeMoney.investmentsAdded); // investmentsAdded is net of sells/redemptions
    const budgetCashLeft = roundToPaise(rangeMoney.income - rangeSpent);
    const unbudgetedUsed = allocationSummaries.reduce(
      (total, summary) => total + summary.unbudgetedUsed, 0);
    const budgetCategories = mergedMonthly
      .map((group) => ({
        key: group.key,
        category: group.category,
        type: normalizeLinkedType(group.linkedType) as 'expenses' | 'savings' | 'investment',
        linkedId: group.rows[0].linked_id,
        limit: group.limit,
        spent: group.spent,
        icon: group.rows.find((row) => row.icon)?.icon,
        duplicateCount: group.rows.length,
        // Only label the month when the range spans months, otherwise
        // identical-looking rows (Dec Food vs Nov Food) would confuse.
        periodLabel: periodMonths.length > 1 && group.rows[0].year != null && group.rows[0].month != null
          ? new Date(group.rows[0].year, group.rows[0].month).toLocaleDateString(locale, { month: 'short', year: 'numeric' })
          : '',
      }))
      .sort((a, b) => (b.limit > 0 ? b.spent / b.limit : 0) - (a.limit > 0 ? a.spent / a.limit : 0));

    const periodBudgetRows = (period: 'weekly' | 'yearly') => {
      const today = new Date();
      const start = period === 'yearly' ? `${year}-01-01`
        : new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay()).toISOString().slice(0, 10);
      const end = period === 'yearly' ? `${year}-12-31`
        : new Date(new Date(`${start}T00:00:00`).getTime() + 6 * 86400000).toISOString().slice(0, 10);
      const range = { start, end };
      const rows = data.budgets.filter((b) => b.period === period
        && (period === 'yearly'
          ? today >= new Date(b.year ?? year, b.month ?? 0, 1) && today < new Date((b.year ?? year) + 1, b.month ?? 0, 1)
          : (b.year == null || b.year === year) && (b.month == null || b.month === today.getMonth())))
        .map((b) => {
          const range = period === 'yearly'
            ? { start: new Date(b.year ?? year, b.month ?? 0, 1).toISOString().slice(0, 10), end: new Date((b.year ?? year) + 1, b.month ?? 0, 0).toISOString().slice(0, 10) }
            : { start, end };
          const type = b.linked_type || 'expenses'; let spent = 0;
          const yearlySavings = period === 'yearly'
            ? yearlySavingsBudgetEntries(b, data, { year, month: today.getMonth() })
            : null;
          if (yearlySavings) spent = yearlySavings.reduce((sum, entry) => sum + entry.amount, 0);
          else if (type === 'savings' && b.linked_id) spent = data.savingsTransactions.filter((t) => t.savings_goal_id === b.linked_id && inRange(t.date, range) && !t.notes?.startsWith('Goal allocation moved:') && !t.notes?.startsWith('Existing balance adjustment:') && !t.notes?.startsWith('Existing balance allocation:')).reduce((sum, t) => sum + Number(t.amount || 0), 0);
          else if (type === 'investment' && b.linked_id) spent = data.investmentTransactions.filter((t) => t.investment_id === b.linked_id && inRange(t.date, range) && Number(t.amount || 0) > 0).reduce((sum, t) => sum + Number(t.amount || 0), 0)
            + (data.investmentAssetEvents || []).filter((e) => e.investment_id === b.linked_id && inRange(e.date, range)).reduce((sum, e) => sum + assetEventAddedAmount(e), 0);
          else { const norm = (v?: string) => (v || '').trim().toLowerCase().replace(/s$/, ''); spent = data.expenses.filter((e) => inRange(e.date, range) && (norm(e.category) === norm(b.category) || norm((e as any).customCategory) === norm(b.category))).reduce((sum, e) => sum + Number(e.amount || 0), 0); }
          return { ...b, type, spent };
        });
      // Same duplicate merging as monthly/Budgets page: limits summed,
      // shared spend counted once (mergedBudgetGroups takes the largest
      // duplicate card spend when there are no matched entries).
      return mergedBudgetGroups(rows, {
        year, month: today.getMonth(), week: Math.ceil(today.getDate() / 7),
      }).map((group) => ({
        id: group.key,
        category: group.category,
        type: group.rows[0].type,
        limit: group.limit,
        spent: group.spent,
        icon: group.rows.find((row) => row.icon)?.icon,
        duplicateCount: group.rows.length,
        periodLabel: period === 'weekly' && group.rows[0].week != null
          ? `Week ${group.rows[0].week}`
          : period === 'yearly'
            ? `from ${new Date(group.rows[0].year ?? year, group.rows[0].month ?? 0).toLocaleDateString(locale, { month: 'short', year: 'numeric' })}`
            : '',
      }));
    };
    const weeklyBudgets = periodBudgetRows('weekly');
    const yearlyBudgets = periodBudgetRows('yearly');
    const rangeStartDate = new Date(`${cashFlowRange.start}T00:00:00`);
    const rangeEndDate = new Date(`${cashFlowRange.end}T00:00:00`);
    const monthlyMoneyBreakdown: Array<{ month: string; monthKey: string; income: number; expenses: number; setAside: number; withdrawals: number }> = [];
    const monthCursor = new Date(rangeStartDate.getFullYear(), rangeStartDate.getMonth(), 1);
    const finalMonth = new Date(rangeEndDate.getFullYear(), rangeEndDate.getMonth(), 1);
    for (const cursor = new Date(monthCursor); cursor <= finalMonth; cursor.setMonth(cursor.getMonth() + 1)) {
      const monthKey = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      monthlyMoneyBreakdown.push({
        month: cursor.toLocaleDateString(locale, { month: 'short' }),
        monthKey,
        income: 0,
        expenses: 0,
        setAside: 0,
        withdrawals: 0,
      });
    }
    const monthsByKey = new Map(monthlyMoneyBreakdown.map((item) => [item.monthKey, item]));
    const addToMonth = (date: string, key: 'income' | 'expenses' | 'setAside' | 'withdrawals', amount: number) => {
      const bucket = monthsByKey.get(date.slice(0, 7));
      if (bucket) bucket[key] += amount;
    };
    for (const entry of cashFlowIncome) addToMonth(entry.date, 'income', Number(entry.amount || 0));
    for (const entry of cashFlowExpenses) addToMonth(entry.date, 'expenses', Number(entry.amount || 0));
    for (const transaction of cashFlowSavingsTransactions) {
      const amount = Number(transaction.amount || 0);
      if (amount < 0) addToMonth(transaction.date, 'withdrawals', Math.abs(amount));
    }
    for (const transaction of cashFlowInvestmentTransactions) {
      const amount = Number(transaction.amount || 0);
      if (amount < 0) addToMonth(transaction.date, 'withdrawals', Math.abs(amount));
    }
    // Saved = savings added + investments added, same helper as the
    // Home tiles/formula, so Dec Saved always equals the two Added lines.
    for (const bucket of monthlyMoneyBreakdown) {
      const start = `${bucket.monthKey}-01`;
      const end = toDateKey(new Date(Number(bucket.monthKey.slice(0, 4)), Number(bucket.monthKey.slice(5, 7)), 0));
      bucket.setAside = moneyForRange(data, start, end).setAside;
    }
    const activity = [
      ...activityExpenses.map((entry) => ({
        id: `expense-${entry.id}`,
        type: 'expense' as const,
        title: entry.notes?.trim() || entry.category,
        detail: entry.category,
        subcategory: (entry as { subcategory?: string }).subcategory,
        date: entry.date,
        amount: Number(entry.amount || 0),
      })),
      ...activityIncome.map((entry) => ({
        id: `income-${entry.id}`,
        type: 'income' as const,
        title: entry.notes?.trim() || entry.category,
        detail: entry.category,
        subcategory: (entry as { subcategory?: string }).subcategory,
        date: entry.date,
        amount: Number(entry.amount || 0),
      })),
    ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    // Current snapshot (today), separate from this month's added amounts:
    // available in goals (saved - used) and holdings' current value.
    const savings = currentSavingsInGoals(data.savings, data.expenses);
    const investments = currentInvestmentsValue(data.investments);

    return {
      spent,
      monthInvestmentContributions,
      received,
      budget: roundToPaise(budget),
      rangeSpent,
      remaining: roundToPaise(budget - rangeSpent),
      budgetCashLeft,
      budgetIncome: rangeMoney.income,
      unbudgetedUsed,
      net: monthMoney.cashLeft,
      monthBudgetPlan: roundToPaise(monthAllocationSummary(data, year, month - 1).allocation),
      savingsRatePercent: monthMoney.savingsRatePercent,
      monthSavingsContributions,
      monthExpenses,
      monthIncome,
      budgetCategories,
      weeklyBudgets,
      yearlyBudgets,
      monthlyMoneyBreakdown,
      categoryDetails,
      topExpenses,
      activity,
      savings,
      investments,
      dailyAverage: (spent + monthInvestmentContributions) / Math.max(dayOfMonth, 1),
    };
  }, [data, monthKey, month, year, dayOfMonth, budgetPeriodRange, categoryDateFilter.range, flowPeriod, topExpensesDateFilter.range]);

  const firstName = (user?.user_metadata?.display_name || user?.user_metadata?.full_name || user?.user_metadata?.name || '').trim().split(/\s+/)[0];
  const greeting = now.getHours() < 12 ? t('goodMorning') : now.getHours() < 18 ? t('goodAfternoon') : t('goodEvening');
  const budgetUsed = stats.budget > 0 ? Math.max(0, Math.min(100, (stats.rangeSpent / stats.budget) * 100)) : 0;
  // Same helpers as the Budgets page: days left in the period including
  // today (22 Dec in 1-31 Dec = 10 days), then safe/day is the smaller
  // of cash left this period and plan left, floored. Bills due are
  // shown separately, never subtracted (already in plan/cash).
  // Example: cash ₹2,805, plan left ₹4,055 -> ₹280/day for 10 days.
  const budgetGuidance = periodSafeGuidance(stats.remaining, budgetPeriodInterval);
  const guidanceDays = budgetGuidance.phase === 'current' ? budgetGuidance.daysLeft : budgetGuidance.daysInPeriod;
  const snapshot = netWorthSnapshot(data);
  // My accounts rows only subtract goals assigned to shown active
  // accounts. Reconcile against all goals so unassigned goal money
  // gets its own row and row Free sums to header Free to spend.
  const allocatedGoalsByAccount = allocatedByAccount(data);
  const lendBorrowCurrent = currentLendBorrowRows(data.lendBorrowEntries, data.lendBorrowPayments);
  // Lent cash that never deducted from an account (old/unmapped row)
  // is not money in hand: ₹29,237 accounts - ₹2,100 with friend =
  // ₹27,137 Money now. Already-deducted lends adjust by ₹0.
  const lendBorrowAdjustment = unappliedLendBorrowAdjustment(
    data.lendBorrowEntries, data.lendBorrowPayments, data.accounts);
  const accountGoalSummary = reconcileAccountGoals({
    moneyNow: totalAccountBalance + lendBorrowAdjustment.adjustment,
    totalGoals: snapshot.savingsInGoals,
    assignedGoals: activeAccounts.reduce(
      (total, item) => total + (allocatedGoalsByAccount.get(item.id) || 0), 0),
    // Explicit: To receive/To pay never enter Money now/Free.
    toReceive: lendBorrowCurrent.totalToReceive,
    toPay: lendBorrowCurrent.totalToPay,
  });
  // Flow follows the selected month (swipe/arrows/picker); Money now
  // and account rows stay current. Same moneyForRange definition as
  // Home/Reports, so any month/year reconciles the same way.
  const accountsFlowRange = monthSelectionRange(accountsFlowMonth);
  const accountsFlowMoney = moneyForRange(data, accountsFlowRange.start, accountsFlowRange.end);
  const monthFlow = monthFlowBreakdown({
    income: accountsFlowMoney.income,
    expenses: accountsFlowMoney.expenses,
    savingsAdded: accountsFlowMoney.savingsAdded,
    investmentsAdded: accountsFlowMoney.investmentsAdded,
    // Lent/borrowed cash is not expense/income, but it moves cash,
    // so it changes this month's Left (rows show only when nonzero).
    lendBorrow: monthLendBorrowFlow(
      data.lendBorrowEntries, data.lendBorrowPayments,
      accountsFlowRange.start, accountsFlowRange.end),
  });
  // Current pending per friend, any month: wallet already dropped
  // when lent, so To receive shows where that cash is now.
  const accountsFlowBudgetPlan = roundToPaise(
    monthAllocationSummary(data, accountsFlowMonth.year, accountsFlowMonth.month).allocation);
  const accountsFlowDate = new Date(accountsFlowMonth.year, accountsFlowMonth.month, 1);
  const accountsFlowLabel = accountsFlowDate.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
  const accountsFlowShort = accountsFlowDate.toLocaleDateString(locale, { month: 'short' });
  const shiftAccountsFlowMonth = (delta: number) =>
    setAccountsFlowMonth((current) => shiftMonthSelection(current, delta));
  const lendBorrowPending = (() => {
    const paid = new Map<string, number>();
    (data.lendBorrowPayments || []).forEach((p) => paid.set(p.entry_id, (paid.get(p.entry_id) || 0) + Number(p.amount || 0)));
    const todayKey = toDateKey(new Date());
    let count = 0; let overdue = 0;
    (data.lendBorrowEntries || []).forEach((e) => {
      if (Number(e.principal || 0) - (paid.get(e.id) || 0) > 0) {
        count += 1;
        if (e.due_date && e.due_date < todayKey) overdue += 1;
      }
    });
    return { count, overdue };
  })();
  const hasActiveAccount = data.accounts.some(a => a.isActive);
  // Account-first: cash left is money actually in accounts, free of
  // goal allocation. Opening balance (existing money) counts here,
  // never as income. No account yet (old data): month flow fallback.
  const cashLeftForCap = hasActiveAccount ? snapshot.freeBalance : stats.budgetCashLeft;
  const billsDueInfo = (() => {
    if (budgetGuidance.phase === 'past') {
      return { billsDue: null as number | null, noAmountCount: 0, unknownReason: 'not counted for a past period' };
    }
    if (reminders === null) {
      return { billsDue: null as number | null, noAmountCount: 0, unknownReason: 'reminders not loaded yet' };
    }
    const due = reminders.filter((reminder) =>
      !reminder.is_completed
      && typeof reminder.due_date === 'string'
      && reminder.due_date.slice(0, 10) <= budgetPeriodRange.end);
    return {
      billsDue: due.reduce((sum, reminder) => sum + Math.max(0, Number(reminder.amount || 0)), 0),
      noAmountCount: due.filter((reminder) => !(Number(reminder.amount || 0) > 0)).length,
      unknownReason: '',
    };
  })();
  const safeCap = budgetGuidance.amount !== null && guidanceDays
    ? safeSpendCap({
      planLeft: stats.remaining,
      cashLeft: cashLeftForCap,
      days: guidanceDays,
    })
    : null;
  const safePerDay = safeCap ? safeCap.perDay : budgetGuidance.amount;
  const billsDueByLabel = new Date(`${budgetPeriodRange.end}T12:00:00`)
    .toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const safeFormula = safeCap && guidanceDays
    ? hasActiveAccount ? `Accounts ${inr(snapshot.accountsBalance)} − goals allocated ${inr(snapshot.savingsInGoals)} = cash left ${inrSigned(cashLeftForCap)}. Safe = smaller of cash left and plan left ${inrExactSigned(stats.remaining)}, ÷ ${guidanceDays} days. This month flow: income ${inrExact(stats.budgetIncome)} − used ${inrExact(stats.rangeSpent)} = ${inrExactSigned(stats.budgetCashLeft)}.` : `Income ${inrExact(stats.budgetIncome)} − used ${inrExact(stats.rangeSpent)} = cash left ${inrExactSigned(cashLeftForCap)}. Safe = smaller of cash left and plan left ${inrExactSigned(stats.remaining)}, ÷ ${guidanceDays} days.`
    : null;
  const safeFormulaNote = safeCap
    ? [
      billsDueInfo.billsDue === null ? `Bills due unknown (${billsDueInfo.unknownReason}).` : billsDueInfo.billsDue > 0 ? `Bills due ${inr(billsDueInfo.billsDue)} by ${billsDueByLabel} — shown separately, not subtracted from Safe.` : '',
      billsDueInfo.noAmountCount > 0 ? `${billsDueInfo.noAmountCount} due reminder${billsDueInfo.noAmountCount === 1 ? '' : 's'} without an amount.` : '',
      stats.unbudgetedUsed > 0.5 ? `Not in budget ${inr(stats.unbudgetedUsed)} is counted in used.` : '',
    ].filter(Boolean).join(' ')
    : '';
  const currentMonthShort = now.toLocaleDateString(locale, { month: 'short' });
  // Savings "added" is net of withdrawals: a negative month means more
  // was withdrawn than added, so label it withdrawn (net), not added -₹.
  const savingsNetLabel = stats.monthSavingsContributions < 0 ? 'Withdrawn (net)' : 'Added';
  const savingsNetAmount = isLoading ? '—' : inr(Math.abs(stats.monthSavingsContributions));
  const activeCategoryDetails = stats.categoryDetails[categoryType];
  const activeCategoryTotal = activeCategoryDetails.chart.reduce((total, entry) => total + entry.value, 0);
  const topCategory = activeCategoryDetails.chart[0];
  const flowMax = Math.max(1, ...stats.monthlyMoneyBreakdown.flatMap((item) => [item.income, item.expenses, item.setAside]));
  const selectedFlow = stats.monthlyMoneyBreakdown.find((item) => item.monthKey === selectedFlowMonth)
    || stats.monthlyMoneyBreakdown[stats.monthlyMoneyBreakdown.length - 1];
  const savedPercent = selectedFlow ? savingsRatePercent(selectedFlow.income, selectedFlow.setAside) : null;
  const categoryEmoji = (name: string) => {
    const n = name.toLowerCase();
    if (n.includes('rent') || n.includes('home') || n.includes('house')) return '🏠';
    if (n.includes('gym') || n.includes('fitness') || n.includes('health') || n.includes('medical')) return '🏋️';
    if (n.includes('grocer') || n.includes('food') || n.includes('dining')) return '🛒';
    if (n.includes('petrol') || n.includes('fuel') || n.includes('transport') || n.includes('travel')) return '⛽';
    if (n.includes('bill') || n.includes('electric') || n.includes('mobile') || n.includes('internet')) return '💡';
    if (n.includes('shop')) return '🛍️';
    if (n.includes('gold') || n.includes('invest') || n.includes('mutual') || n.includes('stock')) return '📈';
    if (n.includes('saving') || n.includes('emergency') || n.includes('goal')) return '🐷';
    if (n.includes('insurance')) return '🛡️';
    if (n.includes('salary') || n.includes('income') || n.includes('business')) return '💼';
    if (n.includes('interest') || n.includes('dividend')) return '🏦';
    if (n.includes('emi') || n.includes('loan')) return '🧾';
    if (n.includes('subscription') || n.includes('entertain') || n.includes('movie')) return '🎬';
    if (n.includes('education') || n.includes('school') || n.includes('course')) return '🎓';
    if (n.includes('gift')) return '🎁';
    if (n.includes('other')) return '✨';
    return '💰';
  };
  const categoryTone = (name: string) => {
    const tones = [
      'bg-amber-500/15 ring-amber-500/30',
      'bg-emerald-500/15 ring-emerald-500/30',
      'bg-sky-500/15 ring-sky-500/30',
      'bg-violet-500/15 ring-violet-500/30',
      'bg-rose-500/15 ring-rose-500/30',
      'bg-teal-500/15 ring-teal-500/30',
    ];
    let hash = 0;
    for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return tones[hash % tones.length];
  };
  const topExpensesTotal = stats.topExpenses.reduce((total, e) => total + Number(e.amount || 0), 0);
  const dateLabel = now.toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.all([
        refreshBudgets(),
        refreshExpenses(),
        refreshIncome(),
        refreshSavingsTransactions(),
        refreshInvestmentTransactions(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    const { error } = await signOut();
    if (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to sign out' });
      return;
    }
    window.location.href = '/auth';
  };

  if (!hasCompleteSnapshot) return <FinancialLoadGate label="home" />;

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 space-y-4 px-4 pb-2 pt-4 sm:space-y-6 sm:px-6 sm:pt-6">
      <FinancialLoadNotice />
      <header className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            <CalendarDays className="h-3.5 w-3.5" /> {dateLabel}
          </div>
          <h1 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            {greeting}{firstName ? `, ${firstName}` : ''}
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <NotificationCenter onNavigate={onNavigate} onAddExpense={onAdd} />
          <Button type="button" variant="ghost" size="icon" onClick={handleRefresh} disabled={isRefreshing} aria-label="Refresh financial data" title="Refresh data" className="h-11 w-11 rounded-xl">
            <RefreshCw className={`h-5 w-5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden />
          </Button>
          <Button type="button" variant="ghost" size="icon" onClick={handleSignOut} aria-label="Log out" title="Log out" className="h-11 w-11 rounded-xl">
            <LogOut className="h-5 w-5" aria-hidden />
          </Button>
        </div>
      </header>

      <section aria-label="Actual cash left" data-tour="home-summary">
        <div className="relative overflow-hidden rounded-2xl p-4 text-white shadow-[0_20px_60px_-30px_hsl(var(--primary)/0.7)] sm:p-5" style={cardGradient}>
          <div className="relative flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-white/70">
                {t('actualCashLeft')}
                <button type="button" onClick={() => toggleInfo('left')} aria-expanded={openInfo === 'left'} aria-controls="left-this-month-info" aria-label="How actual cash left is calculated" title="How this is calculated" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/75 transition hover:bg-white/15 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
                  <Info className="h-4 w-4" aria-hidden />
                </button>
              </p>
              <p className="mt-0.5 text-[11px] leading-4 text-white/60">{hasActiveAccount ? `Accounts ${inr(snapshot.accountsBalance)} − goals ${inr(snapshot.savingsInGoals)}` : `${currentMonthShort} · ${ACTUAL_CASH_LEFT_FORMULA}`}</p>
              {openInfo === 'left' && (
                <p id="left-this-month-info" className="mt-1 max-w-[17rem] text-[11px] leading-4 text-white/65">
                  <span className="block">Savings {savingsNetLabel.toLowerCase()} in {currentMonthShort} {savingsNetAmount} · Investments added in {currentMonthShort} {isLoading ? '—' : inr(stats.monthInvestmentContributions)}</span>
                  <span className="block">Savings rate {isLoading ? '—' : formatSavingsRate(stats.savingsRatePercent)} of income · (Savings added (net) + Investments added) ÷ Income</span>
                </p>
              )}
              {isLoading ? <Skeleton className="mt-2 h-10 w-40 bg-white/15" /> : (
                <p className="mt-0.5 text-[32px] leading-tight font-extrabold tracking-tight tabular-nums sm:text-4xl">{inr(cashLeftForCap)}</p>
              )}
            </div>
            <button type="button" onClick={() => setAccountsOpen(true)} aria-label="View account balances" title="View account balances" className="group relative flex shrink-0 flex-col items-center gap-1 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              <span className="relative flex h-11 w-11 items-center justify-center rounded-2xl border border-white/25 bg-white/15 backdrop-blur-sm transition group-hover:bg-white/25 group-active:scale-95">
                <span className="absolute inset-0 animate-ping rounded-2xl bg-white/20 [animation-duration:2.2s]" aria-hidden />
                <Wallet className="wallet-icon-wiggle relative h-6 w-6" aria-hidden />
              </span>
              <span className="text-[10px] font-semibold leading-none text-white/85">{t('accounts')}</span>
            </button>
          </div>
          <div className="relative mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-white/15 pt-3 sm:gap-x-8">
            {([
              {
                id: 'income' as const, label: t('income'), value: stats.received, icon: TrendingUp, sub: undefined as string | undefined,
                info: `This month ${isLoading ? '—' : inr(stats.received)} · ${stats.monthIncome.length} ${stats.monthIncome.length === 1 ? 'entry' : 'entries'}`,
              },
              {
                id: 'expenses' as const, label: t('expenses'), value: stats.spent, icon: TrendingDown, sub: undefined as string | undefined,
                info: `This month ${isLoading ? '—' : inr(stats.spent)} · ${stats.monthExpenses.length} ${stats.monthExpenses.length === 1 ? 'entry' : 'entries'}`,
              },
              {
                id: 'savings' as const, label: t('savings'), value: stats.savings, icon: PiggyBank,
                sub: `${savingsNetLabel} in ${currentMonthShort} ${savingsNetAmount}`,
                info: `${savingsNetLabel} in ${currentMonthShort} ${savingsNetAmount} · Allocated to goals inside accounts ${isLoading ? '—' : inr(stats.savings)} · Free balance ${isLoading ? '—' : inr(snapshot.freeBalance)}`,
              },
              {
                id: 'investments' as const, label: t('investments'), value: stats.investments, icon: CircleDollarSign,
                sub: `${t('addedIn')} ${currentMonthShort} ${isLoading ? '—' : inr(stats.monthInvestmentContributions)}`,
                info: `Added in ${currentMonthShort} ${isLoading ? '—' : inr(stats.monthInvestmentContributions)} · ${data.investments.length} ${data.investments.length === 1 ? 'holding' : 'holdings'} · Current value ${isLoading ? '—' : inr(stats.investments)}`,
              },
            ]).map(({ id, label, value, icon: Icon, sub, info }) => (
              <div key={id} className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs text-white/70">
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{label}</span>
                  <button type="button" onClick={() => toggleInfo(id)} aria-expanded={openInfo === id} aria-controls={`home-${id}-info`} aria-label={`${label} details`} title={`${label} details`} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/75 transition hover:bg-white/15 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
                    <Info className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </p>
                <p className="mt-0.5 truncate text-base font-semibold tabular-nums sm:text-lg">{isLoading ? '\u2014' : inr(value)}</p>
                {sub && <p className="truncate text-[11px] leading-4 text-white/60">{sub}</p>}
                {openInfo === id && (
                  <p id={`home-${id}-info`} className="mt-1 text-[11px] leading-4 text-white/65">{info}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {(snapshot.receivable > 0 || snapshot.payable > 0) && (
        <button
          type="button"
          onClick={() => onNavigate('lend-borrow')}
          aria-label={`${t('lendBorrow')}: ${t('toReceive')} ${inr(snapshot.receivable)}, ${t('toPay')} ${inr(snapshot.payable)}`}
          className="group relative flex w-full items-center gap-3 overflow-hidden rounded-[20px] border border-emerald-500/25 bg-[linear-gradient(120deg,#ecfdf5_0%,#ffffff_52%,#fff7ed_100%)] px-3 py-2.5 text-left shadow-[0_14px_34px_-18px_rgba(5,150,105,0.55)] transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 dark:border-emerald-400/20 dark:bg-[linear-gradient(120deg,#052e22_0%,#0a0a0a_55%,#2a1a05_100%)] dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.9)]"
        >
          <span className="pointer-events-none absolute -left-8 -top-12 h-28 w-28 rounded-full bg-emerald-400/20 blur-2xl dark:bg-emerald-400/10" aria-hidden />
          <span className="pointer-events-none absolute -bottom-14 -right-6 h-28 w-28 rounded-full bg-amber-400/20 blur-2xl dark:bg-amber-400/10" aria-hidden />
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white shadow-[0_8px_18px_-6px_rgba(5,150,105,0.8)]">
            <HandCoins className="h-5 w-5" aria-hidden />
          </span>
          <span className="relative min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[11px] font-extrabold uppercase tracking-[0.14em] text-foreground/70">{t('lendBorrow')}</span>
              {lendBorrowPending.overdue > 0 ? (
                <span className="shrink-0 rounded-full bg-red-500/10 px-1.5 py-px text-[10px] font-bold leading-4 text-red-600 dark:text-red-400">{lendBorrowPending.overdue} overdue</span>
              ) : lendBorrowPending.count > 0 ? (
                <span className="shrink-0 rounded-full bg-emerald-500/10 px-1.5 py-px text-[10px] font-bold leading-4 text-emerald-700 dark:text-emerald-300">{lendBorrowPending.count} pending</span>
              ) : null}
            </span>
            <span className="mt-1 flex min-w-0 items-center gap-2">
              {snapshot.receivable > 0 && (
                <span className="flex min-w-0 items-center gap-1.5 rounded-xl bg-emerald-500/[0.08] px-2 py-1 dark:bg-emerald-400/10">
                  <ArrowDownLeft className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  <span className="truncate text-[11px] font-medium text-muted-foreground">{t('toReceive')}</span>
                  <span className="shrink-0 text-sm font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">{inr(snapshot.receivable)}</span>
                </span>
              )}
              {snapshot.payable > 0 && (
                <span className="flex min-w-0 items-center gap-1.5 rounded-xl bg-amber-500/[0.10] px-2 py-1 dark:bg-amber-400/10">
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                  <span className="truncate text-[11px] font-medium text-muted-foreground">{t('toPay')}</span>
                  <span className="shrink-0 text-sm font-extrabold tabular-nums text-amber-700 dark:text-amber-300">{inr(snapshot.payable)}</span>
                </span>
              )}
            </span>
          </span>
          <ChevronRight className="relative h-5 w-5 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" aria-hidden />
        </button>
      )}
      <PlanExpiryBanner onOpenPlans={() => onNavigate('subscription')} />
      <FestivalOfferBanner onOpenPlans={() => onNavigate('subscription')} />
      <AdBanner placement="home" />

      <section className="grid min-w-0 gap-4 lg:grid-cols-2" aria-label="Spending charts">
        <div className="min-w-0 overflow-hidden rounded-[24px] border border-amber-500/40 bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.22),transparent_45%),linear-gradient(145deg,#ffffff,#fbf7ea)] p-4 shadow-[0_18px_40px_rgba(0,0,0,0.12)] dark:border-amber-500/50 dark:bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.25),transparent_45%),linear-gradient(145deg,#1a1710,#050505)] dark:shadow-[0_18px_40px_rgba(0,0,0,0.5)] sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><p className="text-[11px] font-extrabold uppercase tracking-[0.25em] text-[#b8860b] dark:text-[#d4af37]">{t('budget')}</p><h2 className="mt-0.5 text-[20px] font-black text-foreground">{t('monthlyBudget')}</h2><p className="mt-0.5 text-xs text-muted-foreground">{budgetPeriodLabel}</p></div>
            <div className="flex flex-wrap items-center gap-1">
              <DateRangeFilterControl filter={budgetDateFilter} widget="Monthly budget" />
              <Button variant="ghost" className="h-10 shrink-0 px-2 text-sm text-primary" onClick={() => onNavigate('budget')}>{t('manage')} <ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Button>
            </div>
          </div>
          {isLoading ? <div className="mt-4 space-y-3">{[1,2,3].map((i)=><Skeleton key={i} className="h-16 w-full rounded-2xl" />)}</div> : stats.budget > 0 ? (
            <>
              <div className="mt-3 flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-white/70 p-3 dark:bg-white/[0.04]">
                <div className="relative h-[132px] w-[132px] shrink-0 drop-shadow-[0_12px_24px_rgba(212,175,55,0.35)] sm:h-[132px] sm:w-[132px]" role="progressbar" aria-label="Monthly budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(budgetUsed)}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={[{ name: 'Used', value: budgetUsed }, { name: 'Left', value: Math.max(0, 100 - budgetUsed) }]} dataKey="value" nameKey="name" innerRadius="68%" outerRadius="96%" startAngle={90} endAngle={-270} paddingAngle={budgetUsed > 0 && budgetUsed < 100 ? 3 : 0} stroke="none" cornerRadius={8} isAnimationActive>
                        <Cell fill={budgetUsed >= 100 ? '#dc2626' : budgetUsed >= 80 ? '#f59e0b' : '#16a34a'} />
                        <Cell fill="rgba(212,175,55,0.22)" />
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className={`text-[22px] font-black leading-none tabular-nums ${budgetUsed >= 100 ? 'text-destructive' : 'text-[#b8860b] dark:text-[#d4af37]'}`}>{Math.round(budgetUsed)}%</span>
                    <span className="mt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{t('used')}</span>
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-foreground/70">
                    <span>{cashLeftForCap >= 0 ? t('cashLeft') : 'Cash overspent'}</span>
                    <button type="button" onClick={() => setShowBudgetInfo(v => !v)} aria-expanded={showBudgetInfo} aria-label="Budget details" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted active:scale-95">
                      <Info className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </p>
                  <p className={`break-words text-[26px] font-black leading-tight tabular-nums ${cashLeftForCap >= 0 ? 'text-foreground' : 'text-destructive'}`}>{inr(Math.abs(cashLeftForCap))}</p>
                  <p className="break-words text-xs font-semibold text-foreground/80">{safePerDay !== null && safePerDay > 0 ? <>{t('safePerDay')} <span className="text-foreground">{inr(safePerDay)}{t('perDay')}</span>{budgetGuidance.phase === 'current' && budgetGuidance.daysLeft !== null ? <> · {budgetGuidance.daysLeft} {budgetGuidance.daysLeft === 1 ? 'day' : 'days'} left</> : budgetGuidance.daysInPeriod ? <> · {budgetGuidance.daysInPeriod} days</> : null}</> : 'Safe ₹0/day'}</p>
                  <p className="break-words text-xs font-medium tabular-nums text-foreground/75">{t('planLeft')} {inrExactSigned(stats.remaining)} · {t('used')} {inrExact(stats.rangeSpent)} {t('of')} {inrExact(stats.budget)}</p>
                  {showBudgetInfo && (
                    <div className="mt-1.5 space-y-0.5 text-[11px] leading-4 text-muted-foreground">
                      <p>Weekly + monthly + yearly allocation for this period · {budgetPeriodLabel}</p>
                      {safeFormula && <p className="tabular-nums">{safeFormula}</p>}
                      {safeFormulaNote && <p className="text-amber-700 dark:text-amber-300">{safeFormulaNote}</p>}
                    </div>
                  )}
                </div>
              </div>
              <div className="mt-3 space-y-2">
                {stats.budgetCategories.length ? <div className={stats.budgetCategories.length > 5 ? 'max-h-[300px] space-y-1.5 overflow-y-auto pr-1' : 'space-y-1.5'} role="region" aria-label="Budget progress list" tabIndex={0}>
                {stats.budgetCategories.map((item) => {
                const percent = item.limit > 0 ? Math.max(0, Math.min(100, item.spent / item.limit * 100)) : 0;
                const left = item.limit - item.spent;
                const tone = percent >= 100 ? 'bg-gradient-to-r from-red-400 to-red-600' : percent >= 80 ? 'bg-gradient-to-r from-amber-400 to-orange-500' : 'bg-gradient-to-r from-emerald-400 to-green-600';
                const icon = !item.icon || /^[?�\s]+$/.test(item.icon) ? (item.type === 'savings' ? '🎯' : item.type === 'investment' ? '📈' : '💰') : item.icon;
                return <div key={item.key} className="rounded-2xl border border-amber-500/40 bg-white/80 px-3 py-2 shadow-sm dark:bg-white/[0.04]">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-black/10 bg-white text-lg leading-none shadow-[0_4px_14px_rgba(0,0,0,.14)] dark:border-white/25 dark:bg-zinc-100" aria-hidden>{icon}</span>
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-foreground">{item.category}</p><p className="text-xs tabular-nums text-muted-foreground">{item.periodLabel ? `${item.periodLabel} · ` : ''}{inr(item.spent)} / {inr(item.limit)}{item.duplicateCount > 1 ? ` · ${item.duplicateCount} budgets combined` : ''}</p></div>
                    <div className="shrink-0 text-right"><p className={`text-sm font-black tabular-nums ${left < 0 ? 'text-destructive' : percent >= 80 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{left < 0 ? `${inr(Math.abs(left))} over` : `${inr(left)} left`}</p><p className="text-[11px] text-muted-foreground">{Math.round(percent)}% used</p></div>
                  </div>
                  <div role="progressbar" aria-label={`${item.category} budget used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full transition-all duration-700 ${tone}`} style={{ width: `${percent}%` }} /></div>
                </div>;
              })}
                </div> : <p className="text-sm text-muted-foreground">Add category limits to see how spending compares.</p>}
              </div>
            </>
          ) : (
            <div className="mt-4 rounded-2xl border border-dashed border-amber-500/40 px-4 py-6 text-center">
              <Target className="mx-auto h-7 w-7 text-[#b8860b]" />
              <p className="mt-2 text-sm font-bold text-foreground">No monthly budget yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Set expense, savings, or investment limits to see your progress here.</p>
              <Button variant="outline" className="mt-3 h-10 rounded-full" onClick={() => onNavigate('budget')}>Create a budget</Button>
            </div>
          )}
          {([['This week budget', stats.weeklyBudgets], ['Yearly budget', stats.yearlyBudgets]] as const).map(([label, rows]) => rows.length > 0 && (
            <div key={label} className="mt-4 space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#b8860b] dark:text-[#d4af37]">{label}</div>
              {rows.map((item) => { const percent = item.limit > 0 ? Math.max(0, Math.min(100, item.spent / item.limit * 100)) : 0; const left = item.limit - item.spent; const icon = !item.icon || /^[?�\s]+$/.test(item.icon) ? '💰' : item.icon; return (
                <div key={item.id} className="rounded-2xl border border-amber-500/40 bg-white/80 px-3 py-2 dark:bg-white/[0.04]">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-black/10 bg-white text-lg leading-none shadow dark:bg-zinc-100" aria-hidden>{icon}</span>
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-foreground">{item.category}</p><p className="text-xs tabular-nums text-muted-foreground">{item.periodLabel ? `${item.periodLabel} · ` : ''}{inr(item.spent)} / {inr(item.limit)}{label === 'Yearly budget' ? ` · ≈ ${inr(item.limit / 12)}/month` : ''}{item.duplicateCount > 1 ? ` · ${item.duplicateCount} budgets combined` : ''}</p></div>
                    <p className={`shrink-0 text-sm font-black tabular-nums ${left < 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}`}>{left < 0 ? `${inr(Math.abs(left))} over` : `${inr(left)} left`}</p>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full transition-all duration-700 ${percent >= 100 ? 'bg-gradient-to-r from-red-400 to-red-600' : percent >= 80 ? 'bg-gradient-to-r from-amber-400 to-orange-500' : 'bg-gradient-to-r from-emerald-400 to-green-600'}`} style={{ width: `${percent}%` }} /></div>
                </div>); })}
            </div>
          ))}
        </div>

        <div className="min-w-0 overflow-hidden rounded-[24px] border border-[#e3e8e3] bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.28),transparent_45%),linear-gradient(145deg,#ffffff,#f4f7f4)] p-4 shadow-[0_18px_40px_rgba(0,0,0,0.14)] dark:border-[rgba(212,175,55,0.5)] dark:bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.30),transparent_45%),linear-gradient(145deg,#171717,#050505)] dark:shadow-[0_18px_40px_rgba(0,0,0,0.5)] sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div><p className="text-[11px] font-semibold uppercase tracking-[0.25em] font-extrabold text-[#b8860b] dark:text-[#d4af37]">Breakdown</p><h2 className="mt-0.5 text-[20px] font-black text-foreground">Spending by category</h2><p className="mt-1 text-xs text-muted-foreground">{categoryType === 'expenses' ? 'Expense' : categoryType === 'savings' ? 'Savings' : 'Investment'} breakdown | {categoryDateFilter.label}</p></div>
            <div className="flex flex-wrap items-center gap-2">
              <DateRangeFilterControl filter={categoryDateFilter} widget="Spending by category" />
              <button onClick={() => onNavigate(categoryType === 'expenses' ? 'expenses' : categoryType === 'savings' ? 'savings' : 'investments')} className="min-h-11 px-2 text-xs font-semibold text-primary hover:underline">View all</button>
            </div>
          </div>
          <div className="mt-4 flex gap-2" role="tablist" aria-label="Category type">
            {([
              { id: 'expenses', label: 'Expense' },
              { id: 'savings', label: t('savings') },
              { id: 'investment', label: 'Investment' },
            ] as const).map(({ id, label }) => (
              <button key={id} type="button" role="tab" aria-selected={categoryType === id} onClick={() => setCategoryType(id)} className={`min-h-11 flex-1 rounded-full px-3 py-2 text-[13px] transition-colors ${categoryType === id ? 'bg-[#16a34a] font-bold text-white shadow-[0_8px_20px_rgba(22,163,74,0.35)] dark:bg-[#22c55e]' : 'bg-[#eef2ee] text-muted-foreground hover:text-foreground dark:bg-white/10'}`}>
                {label}
              </button>
            ))}
          </div>
          {isLoading ? <Skeleton className="mt-5 h-56 w-full" /> : activeCategoryDetails.chart.length ? (
            <>
            <div className="mt-3 flex min-w-0 flex-col items-center gap-4 sm:flex-row">
              <div className="relative h-52 w-full min-w-0 drop-shadow-[0_16px_28px_rgba(20,83,45,0.30)] dark:drop-shadow-[0_0_28px_rgba(34,197,94,0.35)] sm:w-[52%]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={activeCategoryDetails.chart} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={3} stroke="none">
                      {activeCategoryDetails.chart.map((entry, index) => <Cell key={entry.name} fill={chartColors[index % chartColors.length]} />)}
                    </Pie>
                    <Tooltip formatter={(value: number) => inr(value)} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total</span>
                  <span className="text-xl font-black tabular-nums text-foreground">{inr(activeCategoryTotal)}</span>
                </div>
              </div>
              <div className="w-full sm:w-1/2">
              <p className="mb-1 text-[11px] font-semibold text-muted-foreground">All {activeCategoryDetails.categories.length} categories{activeCategoryDetails.categories.length > 5 ? ' · scroll to see more' : ''}</p>
              <ul className="max-h-[220px] overflow-y-auto overscroll-contain pr-1" aria-label={`${categoryType} categories`}>
                {activeCategoryDetails.categories.map((entry, index) => (
                  <li key={entry.name} className="flex min-h-11 items-center justify-between gap-3 border-b border-[#e8ece8] py-2 text-[13px] last:border-b-0 dark:border-white/10">
                    <span className="flex min-w-0 items-center gap-2 text-muted-foreground"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: chartColors[index % chartColors.length] }} /><span className="truncate"><span aria-hidden>{categoryEmoji(entry.name)}</span> {entry.name}</span></span>
                    <span className="shrink-0 font-bold tabular-nums text-foreground">{inr(entry.value)} <span className="text-muted-foreground">· {activeCategoryTotal > 0 ? Math.round((entry.value / activeCategoryTotal) * 100) : 0}%</span></span>
                  </li>
                ))}
              </ul>
              </div>
            </div>
            {topCategory && (
              <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-[linear-gradient(135deg,#052e16,#14532d)] px-4 py-3 text-sm text-white dark:border dark:border-[#22c55e]/60">
                <span className="min-w-0 truncate">💡 Top {categoryType === 'expenses' ? 'spend' : categoryType === 'savings' ? 'saving' : 'investment'}: {topCategory.name}</span>
                <span className="shrink-0 font-bold text-[#f5d76e]">{activeCategoryTotal > 0 ? Math.round((topCategory.value / activeCategoryTotal) * 100) : 0}% of {categoryType === 'expenses' ? 'expenses' : categoryType}</span>
              </div>
            )}
            </>
          ) : (
            <div className="mt-5 flex h-56 items-center justify-center rounded-xl bg-muted/40 px-4 text-center text-sm text-muted-foreground">No {categoryType === 'expenses' ? 'expenses' : categoryType === 'savings' ? 'savings contributions' : 'investment contributions'} in this date range.</div>
          )}
        </div>

        <div ref={flowCardRef} className="min-w-0 overflow-hidden rounded-[24px] border border-[#e3e8e3] bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.28),transparent_45%),linear-gradient(145deg,#ffffff,#f4f7f4)] p-4 shadow-[0_18px_40px_rgba(0,0,0,0.14)] dark:border-[rgba(212,175,55,0.5)] dark:bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.30),transparent_45%),linear-gradient(145deg,#171717,#050505)] dark:shadow-[0_18px_40px_rgba(0,0,0,0.5)] sm:p-6 lg:col-span-2">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.25em] text-[#b8860b] dark:text-[#d4af37]">Monthly flow</p>
              <h2 className="mt-0.5 text-[20px] font-black text-foreground">Monthly money breakdown</h2>
              <p className="mt-1 text-xs text-muted-foreground">Income · Expenses · Saved{flowPeriod === 'last_year' ? ` · ${year - 1}` : flowPeriod === 'this_year' ? ` · ${year}` : ''}</p>
            </div>
            <div className="flex gap-2" role="tablist" aria-label="Monthly flow period">
              {([
                { id: 'last4', label: 'Last 4 months' },
                { id: 'this_year', label: 'This year' },
                { id: 'last_year', label: 'Last year' },
              ] as const).map(({ id, label }) => (
                <button key={id} type="button" role="tab" aria-selected={flowPeriod === id} onClick={() => { setFlowPeriod(id); setSelectedFlowMonth(null); }} className={`min-h-11 rounded-full px-3 py-2 text-[13px] transition-colors ${flowPeriod === id ? 'bg-[#16a34a] font-bold text-white shadow-[0_8px_20px_rgba(22,163,74,0.35)] dark:bg-[#22c55e]' : 'bg-[#eef2ee] text-muted-foreground hover:text-foreground dark:bg-white/10'}`}>{label}</button>
              ))}
            </div>
          </div>
          {isLoading ? <Skeleton className="mt-5 h-48 w-full" /> : stats.monthlyMoneyBreakdown.some((item) => item.income || item.expenses || item.setAside || item.withdrawals) ? (
            <>
              <div className={flowPeriod === 'last4' ? 'mt-5' : '-mx-1 mt-5 overflow-x-auto overscroll-x-contain pb-1 sm:mx-0'} role="region" aria-label="Monthly money breakdown chart" tabIndex={flowPeriod === 'last4' ? undefined : 0}>
                <div className="flex items-end gap-2 sm:gap-4" style={flowPeriod === 'last4' ? undefined : { minWidth: 720 }}>
                  {stats.monthlyMoneyBreakdown.map((item, monthIndex) => {
                    const isSelected = selectedFlow?.monthKey === item.monthKey;
                    const bars = [
                      { key: 'income', value: item.income, className: 'bg-[linear-gradient(180deg,#86efac,#16a34a_60%,#14532d)] shadow-[0_8px_18px_rgba(22,163,74,0.35)]' },
                      { key: 'expenses', value: item.expenses, className: 'bg-[linear-gradient(180deg,#fda4af,#f43f5e_60%,#881337)] shadow-[0_8px_18px_rgba(244,63,94,0.30)]' },
                      { key: 'setAside', value: item.setAside, className: 'bg-[linear-gradient(180deg,#fde68a,#d4af37_60%,#92400e)] shadow-[0_8px_18px_rgba(212,175,55,0.40)]' },
                    ];
                    return (
                      <button key={item.monthKey} type="button" onClick={() => setSelectedFlowMonth(item.monthKey)} aria-pressed={isSelected} aria-label={`${item.month}: Income ${inr(item.income)}, Expenses ${inr(item.expenses)}, Saved ${inr(item.setAside)}`} className={`min-w-0 flex-1 rounded-2xl px-1 pb-1 pt-2 transition-colors ${isSelected ? 'bg-[#16a34a]/10 ring-1 ring-[#16a34a]/40 dark:bg-white/10' : 'hover:bg-black/5 dark:hover:bg-white/5'}`}>
                        <span className="flex h-36 items-end justify-center gap-[3px] sm:h-44">
                          {bars.map((bar, barIndex) => (
                            <span key={bar.key} className={`block w-[15px] rounded-t-lg sm:w-[18px] ${bar.className}`} style={{ height: flowInView ? `${Math.max(bar.value > 0 ? 4 : 0, (bar.value / flowMax) * 100)}%` : '0%', transition: `height 1.1s cubic-bezier(0.2,0.9,0.25,1.15) ${(monthIndex * 3 + barIndex) * 70}ms` }} />
                          ))}
                        </span>
                        <span className={`mt-2 block text-xs ${isSelected ? 'font-black text-foreground' : 'text-muted-foreground'}`}>{item.month}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {flowPeriod !== 'last4' && <p className="mt-1 text-center text-[11px] text-muted-foreground sm:hidden">Swipe sideways to view every month.</p>}
              {selectedFlow && (
                <>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#eef4ee] px-4 py-3 text-[13px] dark:bg-white/10">
                    <span className="font-black text-foreground">{selectedFlow.month}</span>
                    <span>🟢 Income <b className="tabular-nums">{inr(selectedFlow.income)}</b></span>
                    <span>🔴 Exp <b className="tabular-nums">{inr(selectedFlow.expenses)}</b></span>
                    <span>🟡 Saved <b className="tabular-nums">{inr(selectedFlow.setAside)}</b></span>
                    {selectedFlow.withdrawals > 0 && <span>Withdrawals <b className="tabular-nums">{inr(selectedFlow.withdrawals)}</b></span>}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-[linear-gradient(135deg,#052e16,#14532d)] px-4 py-3 text-sm text-white dark:border dark:border-[#22c55e]/60">
                    <span>💡 {savedPercent !== null ? `Savings rate ${formatSavingsRate(savedPercent)} of income in ${selectedFlow.month}` : `Saved ${inr(selectedFlow.setAside)} in ${selectedFlow.month} · add income to see savings rate`}</span>
                    <span className="shrink-0 font-bold text-[#f5d76e]">{savedPercent !== null && savedPercent >= 20 ? 'Good month' : savedPercent !== null && savedPercent > 0 ? 'Keep going' : 'Start saving'}</span>
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="mt-5 flex h-48 items-center justify-center rounded-xl bg-muted/40 px-4 text-center text-sm text-muted-foreground">Add income, expenses, savings, or investment records to compare monthly totals.</div>
          )}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2" aria-label="Expense and transaction activity">
      <section className="overflow-hidden rounded-[24px] border border-border/80 bg-card shadow-[0_18px_45px_-28px_rgba(0,0,0,0.45)]">
        <div className="border-b border-border/70 bg-[linear-gradient(135deg,rgba(22,163,74,0.10),transparent_55%)] px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="text-[17px] font-black tracking-tight text-foreground">Recent activity</h2><p className="mt-0.5 truncate text-xs text-muted-foreground">Latest 5 income & expenses</p></div>
            <Button variant="ghost" className="h-9 shrink-0 rounded-full px-3 text-[13px] font-bold text-primary" onClick={() => onNavigate('expenses')}>See all <ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Button>
          </div>
        </div>
        {isLoading ? <div className="space-y-3 p-5">{[1, 2, 3].map((item) => <Skeleton key={item} className="h-12 w-full" />)}</div> : stats.activity.length ? (
          <ul className="divide-y divide-border/60">
            {stats.activity.map((entry) => {
              const isIncome = entry.type === 'income';
              return <li key={entry.id} className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <CategoryIcon icon={categoryDisplay(entry.detail, entry.subcategory).icon} color={categoryDisplay(entry.detail, entry.subcategory).color} label={entry.subcategory ? `${entry.title} | ${entry.subcategory} | ${entry.detail}` : `${entry.title} | ${entry.detail}`} className="h-11 w-11" />
                  <div className="min-w-0"><p className="truncate text-[15px] font-bold text-foreground">{entry.title}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{entry.detail} · {new Date(`${entry.date}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}</p></div>
                </div>
                <p className={`shrink-0 text-[15px] font-extrabold tabular-nums ${isIncome ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{isIncome ? '+' : '−'}{inr(entry.amount)}</p>
              </li>;
            })}
          </ul>
        ) : (
          <div className="px-4 py-8 text-center sm:px-5"><ReceiptText className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden /><p className="mt-3 font-medium text-foreground">No activity yet</p><p className="mt-1 text-sm text-muted-foreground">Add your first income or expense.</p><Button variant="outline" className="mt-4 h-11 rounded-xl" onClick={onAdd}><Plus className="mr-2 h-4 w-4" />Add an expense</Button></div>
        )}
        <div className="grid grid-cols-2 border-t border-border/70 bg-muted/20">
          <button onClick={onAddIncome} className="flex items-center justify-center gap-2 min-h-11 px-3 py-3 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"><TrendingUp className="h-3.5 w-3.5 text-emerald-600" /> Add income</button>
          <button onClick={() => onNavigate('expenses')} className="flex items-center justify-center gap-2 border-l border-border/70 min-h-11 px-3 py-3 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"><TrendingDown className="h-3.5 w-3.5 text-rose-600" /> View expenses</button>
        </div>
      </section>
      <section className="overflow-hidden rounded-[24px] border border-border/80 bg-card shadow-[0_18px_45px_-28px_rgba(0,0,0,0.45)]">
        <div className="border-b border-border/70 bg-[linear-gradient(135deg,rgba(212,175,55,0.14),transparent_55%)] px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="text-[17px] font-black tracking-tight text-foreground">Top 5 expenses</h2><p className="mt-0.5 truncate text-xs text-muted-foreground">Largest spends · {topExpensesDateFilter.label}</p></div>
            <Button variant="ghost" className="h-9 shrink-0 rounded-full px-3 text-[13px] font-bold text-primary" onClick={() => onNavigate('expenses')}>See all <ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Button>
          </div>
          <div className="mt-2.5">
          <DateRangeFilterControl
            filter={topExpensesDateFilter}
            widget="Top 5 expenses"
            options={[
              { value: 'this_week', label: 'This week' },
              { value: 'this_month', label: 'This month' },
              { value: 'last_month', label: 'Last month' },
              { value: 'last_3_months', label: 'Last 3 months' },
              { value: 'this_year', label: 'This year' },
              { value: 'custom', label: 'Custom range' },
            ]}
          />
          </div>
        </div>
        {isLoading ? (
          <div className="space-y-3 p-5">{[1, 2, 3, 4, 5].map((item) => <Skeleton key={item} className="h-14 w-full" />)}</div>
        ) : stats.topExpenses.length ? (
          <ol className="divide-y divide-border/70">
            {stats.topExpenses.map((expense, index) => {
              const amount = Number(expense.amount || 0);
              const share = topExpensesTotal > 0 ? Math.round((amount / topExpensesTotal) * 100) : 0;
              const rankTone = index === 0 ? 'bg-[linear-gradient(135deg,#f5d76e,#d4af37)] text-[#3a2a00]' : index === 1 ? 'bg-[linear-gradient(135deg,#e5e7eb,#9ca3af)] text-[#1f2937]' : index === 2 ? 'bg-[linear-gradient(135deg,#f0b27a,#b45309)] text-white' : 'bg-muted text-muted-foreground';
              return (
              <li key={expense.id} className="px-4 py-3 sm:px-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <CategoryIcon icon={categoryDisplay(expense.category, (expense as { subcategory?: string }).subcategory).icon} color={categoryDisplay(expense.category, (expense as { subcategory?: string }).subcategory).color} label={`${expense.notes?.trim() || expense.category} | ${(expense as { subcategory?: string }).subcategory || expense.category} | ${expense.category}`} className="h-11 w-11" />
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate text-[15px] font-bold text-foreground"><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black tabular-nums ${rankTone}`}>{index + 1}</span><span className="truncate">{expense.notes?.trim() || expense.category}</span></p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{expense.category} · {new Date(`${expense.date}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[15px] font-extrabold tabular-nums text-rose-600 dark:text-rose-400">−{inr(amount)}</p>
                    <p className="mt-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">{share}% of top 5</p>
                  </div>
                </div>
                <div className="ml-14 mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${share}% of top 5 total`}>
                  <div className="h-full rounded-full bg-[linear-gradient(90deg,#fda4af,#f43f5e)]" style={{ width: `${Math.max(share, 3)}%` }} />
                </div>
              </li>
              );
            })}
          </ol>
        ) : (
          <div className="px-4 py-8 text-center sm:px-5"><ReceiptText className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden /><p className="mt-3 font-medium text-foreground">No expenses in this range</p><p className="mt-1 text-sm text-muted-foreground">Choose another period to see your largest expenses.</p></div>
        )}
      </section>
      </section>
      <Suspense fallback={null}><HomeFinancialOutlook isFinancialLoading={isLoading} /></Suspense>
      <Dialog open={accountsOpen} onOpenChange={handleAccountsOpenChange}>
        <DialogContent className="max-h-[92dvh] gap-3 overflow-y-auto overflow-x-hidden rounded-[28px] border-emerald-500/20 bg-[linear-gradient(160deg,#eefaf3_0%,#ffffff_52%,#f7f3e8_100%)] p-4 shadow-[0_32px_80px_-24px_rgba(6,78,59,0.5)] dark:border-emerald-400/15 dark:bg-[linear-gradient(160deg,#071a14_0%,#050505_55%,#100d08_100%)] sm:max-w-md sm:p-5">
          <DialogHeader className="pr-12 text-left">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(145deg,#065f46,#22c55e)] text-white shadow-[0_12px_24px_-10px_rgba(22,163,74,0.8)] ring-1 ring-white/40">
                <Wallet className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <DialogTitle className="text-[22px] font-extrabold leading-6 tracking-tight">My accounts</DialogTitle>
                <DialogDescription className="mt-0.5 text-xs font-medium">Money now · {accountsFlowLabel} flow · Accounts</DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="min-w-0 space-y-3">
              <div className="relative overflow-hidden rounded-[24px] p-5 text-white shadow-[0_24px_50px_-20px_rgba(6,78,59,0.85)] ring-1 ring-white/25 [animation:xpenzy-fade-up_.5s_ease_both]" style={{ background: 'radial-gradient(circle at 96% -18%, rgba(246,226,122,0.16), transparent 34%), radial-gradient(circle at -12% 112%, rgba(45,212,191,0.22), transparent 42%), linear-gradient(135deg, #041a13 0%, #0b3d27 55%, #116b3a 100%)' }}>
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-200/90 to-transparent" aria-hidden />
                <div className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full border border-white/15" aria-hidden />
                <div className="pointer-events-none absolute -right-2 -top-6 h-20 w-20 rounded-full border border-amber-200/25" aria-hidden />
                <span className="market-sheen pointer-events-none absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/25 to-transparent" aria-hidden />
                <div className="relative flex items-center justify-between gap-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-50/90">Money now</p>
                  <span className="rounded-full bg-black/25 px-2.5 py-1 text-[11px] font-bold text-white ring-1 ring-white/25 backdrop-blur">{activeAccounts.length} {activeAccounts.length === 1 ? 'account' : 'accounts'}</span>
                </div>
                <p className="relative mt-2 font-display text-[38px] font-extrabold leading-none tracking-tight tabular-nums drop-shadow-[0_2px_10px_rgba(0,0,0,0.25)]">{inrExactSigned(accountGoalSummary.moneyNow)}</p>
                <div className="relative mt-4 grid grid-cols-2 gap-2.5">
                  <div className="min-w-0 rounded-2xl bg-black/20 px-3.5 py-3 shadow-inner ring-1 ring-white/20 backdrop-blur-md">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-50/90"><Target className="h-3.5 w-3.5 text-amber-200" aria-hidden />Goals</p>
                    <p className="mt-1 truncate text-[17px] font-extrabold tabular-nums">{inrExact(accountGoalSummary.totalGoals)}</p>
                    {Math.abs(accountGoalSummary.unassignedGoals) > 0.005 && (
                      <p className="mt-0.5 text-[11px] font-medium leading-4 text-amber-100">
                        In accounts {inrExact(accountGoalSummary.assignedGoals)} · Not assigned {inrExactSigned(accountGoalSummary.unassignedGoals)}
                      </p>
                    )}
                  </div>
                  <div className="min-w-0 rounded-2xl bg-black/20 px-3.5 py-3 shadow-inner ring-1 ring-white/20 backdrop-blur-md">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-50/90"><Wallet className="h-3.5 w-3.5 text-emerald-200" aria-hidden />Free to spend</p>
                    <p className="mt-1 truncate text-[17px] font-extrabold tabular-nums">{inrExactSigned(accountGoalSummary.freeToSpend)}</p>
                    {lendBorrowCurrent.totalToReceive > 0.005 && (
                      <p className="mt-0.5 text-[11px] font-medium leading-4 text-emerald-50/85">Excludes To receive {inrExact(lendBorrowCurrent.totalToReceive)}</p>
                    )}
                  </div>
                </div>
                {accountGoalSummary.freeToSpend < -0.005 && <p className="relative mt-3 rounded-xl bg-amber-400/15 px-3 py-2 text-xs font-semibold text-amber-100 ring-1 ring-amber-200/25">Goals exceed money now by {inrExact(Math.abs(accountGoalSummary.freeToSpend))}</p>}
              </div>

              <section
                aria-label={`${accountsFlowLabel} flow`}
                className="touch-pan-y rounded-[24px] border border-emerald-500/15 bg-white/70 px-4 py-3.5 shadow-[0_18px_40px_-24px_rgba(6,78,59,0.45)] ring-1 ring-white/60 backdrop-blur-xl [animation:xpenzy-fade-up_.5s_ease_.07s_both] dark:border-white/10 dark:bg-white/[0.06] dark:ring-white/10"
                onTouchStart={(event) => { accountsFlowTouchX.current = event.touches[0]?.clientX ?? null; }}
                onTouchEnd={(event) => {
                  const startX = accountsFlowTouchX.current;
                  accountsFlowTouchX.current = null;
                  const endX = event.changedTouches[0]?.clientX;
                  if (startX === null || endX === undefined) return;
                  if (endX - startX <= -48) shiftAccountsFlowMonth(1);
                  else if (endX - startX >= 48) shiftAccountsFlowMonth(-1);
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <button type="button" aria-label="Previous month" onClick={() => shiftAccountsFlowMonth(-1)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 transition active:scale-95 dark:text-emerald-300">
                    <ChevronLeft className="h-5 w-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-expanded={accountsFlowPickerOpen}
                    aria-label={`Choose month and year, showing ${accountsFlowLabel}`}
                    onClick={() => {
                      setAccountsFlowPickerYear(accountsFlowMonth.year);
                      setAccountsFlowPickerOpen((open) => !open);
                    }}
                    className="flex min-w-0 items-center gap-1.5 rounded-full bg-[linear-gradient(120deg,rgba(22,163,74,0.14),rgba(212,175,55,0.16))] px-3.5 py-2 text-[13px] font-extrabold ring-1 ring-emerald-500/20 transition active:scale-[0.98]"
                  >
                    <span className="truncate">{accountsFlowLabel} flow</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                  <button type="button" aria-label="Next month" onClick={() => shiftAccountsFlowMonth(1)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 transition active:scale-95 dark:text-emerald-300">
                    <ChevronRight className="h-5 w-5" aria-hidden />
                  </button>
                </div>
                <p className="mt-1.5 flex items-center justify-center gap-1 text-center text-[11px] font-semibold text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" aria-hidden />Swipe or tap month</p>
                {accountsFlowPickerOpen && (
                  <div className="mt-3 rounded-2xl border border-emerald-500/15 bg-white/80 p-3 shadow-inner backdrop-blur dark:bg-black/30">
                    <div className="flex items-center justify-between gap-2">
                      <button type="button" aria-label="Previous year" onClick={() => setAccountsFlowPickerYear((y) => y - 1)} className="flex h-9 w-9 items-center justify-center rounded-full border border-border">
                        <ChevronLeft className="h-5 w-5" aria-hidden />
                      </button>
                      <p className="text-sm font-extrabold tabular-nums">{accountsFlowPickerYear}</p>
                      <button type="button" aria-label="Next year" onClick={() => setAccountsFlowPickerYear((y) => y + 1)} className="flex h-9 w-9 items-center justify-center rounded-full border border-border">
                        <ChevronRight className="h-5 w-5" aria-hidden />
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {Array.from({ length: 12 }, (_, monthIndex) => {
                        const selected = accountsFlowPickerYear === accountsFlowMonth.year && monthIndex === accountsFlowMonth.month;
                        return (
                          <button
                            key={monthIndex}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              setAccountsFlowMonth({ year: accountsFlowPickerYear, month: monthIndex });
                              setAccountsFlowPickerOpen(false);
                            }}
                            className={selected
                              ? 'h-10 rounded-xl bg-[linear-gradient(145deg,#059669,#22c55e)] text-[13px] font-bold text-white shadow-[0_10px_20px_-10px_rgba(22,163,74,0.9)]'
                              : 'h-10 rounded-xl bg-muted/50 text-[13px] font-semibold ring-1 ring-border/60 transition active:scale-95'}
                          >
                            {new Date(2024, monthIndex, 1).toLocaleDateString(locale, { month: 'short' })}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <dl className="mt-3 space-y-2 text-sm tabular-nums">
                  <div className="flex items-center justify-between gap-3"><dt className="flex min-w-0 items-center gap-2.5 font-medium text-foreground/80"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"><TrendingUp className="h-3.5 w-3.5" aria-hidden /></span>Income</dt><dd className="font-semibold text-emerald-600 dark:text-emerald-400">+{isLoading ? '—' : inrExact(monthFlow.income)}</dd></div>
                  <div className="flex items-center justify-between gap-3"><dt className="flex min-w-0 items-center gap-2.5 font-medium text-foreground/80"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-rose-500/12 text-rose-600 dark:text-rose-400"><ReceiptText className="h-3.5 w-3.5" aria-hidden /></span>Expenses</dt><dd className="font-semibold">−{isLoading ? '—' : inrExact(monthFlow.expenses)}</dd></div>
                  <div className="flex items-center justify-between gap-3"><dt className="flex min-w-0 items-center gap-2.5 font-medium text-foreground/80"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-amber-500/15 text-amber-600 dark:text-amber-400"><PiggyBank className="h-3.5 w-3.5" aria-hidden /></span>{monthFlow.savingsAdded < 0 ? 'Savings withdrawn' : 'Savings added'}</dt><dd className="font-semibold">{monthFlow.savingsAdded < 0 ? '+' : '−'}{isLoading ? '—' : inrExact(Math.abs(monthFlow.savingsAdded))}</dd></div>
                  <div className="flex items-center justify-between gap-3"><dt className="flex min-w-0 items-center gap-2.5 font-medium text-foreground/80"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-sky-500/12 text-sky-600 dark:text-sky-400"><TrendingUp className="h-3.5 w-3.5" aria-hidden /></span>{monthFlow.investmentsAdded < 0 ? 'Investments withdrawn' : 'Investments added'}</dt><dd className="font-semibold">{monthFlow.investmentsAdded < 0 ? '+' : '−'}{isLoading ? '—' : inrExact(Math.abs(monthFlow.investmentsAdded))}</dd></div>
                  {monthFlow.lendBorrow.lent > 0.005 && (
                    <div className="flex items-center justify-between gap-3"><dt className="flex min-w-0 items-center gap-2.5 font-medium text-foreground/80"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-violet-500/12 text-violet-600 dark:text-violet-400"><HandCoins className="h-3.5 w-3.5" aria-hidden /></span>Lent to friends</dt><dd className="font-semibold">−{isLoading ? '—' : inrExact(monthFlow.lendBorrow.lent)}</dd></div>
                  )}
                  {monthFlow.lendBorrow.borrowed > 0.005 && (
                    <div className="flex items-center justify-between gap-3"><dt className="flex min-w-0 items-center gap-2.5 font-medium text-foreground/80"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-amber-500/15 text-amber-600 dark:text-amber-400"><HandCoins className="h-3.5 w-3.5" aria-hidden /></span>Borrowed</dt><dd className="font-semibold text-emerald-600 dark:text-emerald-400">+{isLoading ? '—' : inrExact(monthFlow.lendBorrow.borrowed)}</dd></div>
                  )}
                  {monthFlow.lendBorrow.returned > 0.005 && (
                    <div className="flex items-center justify-between gap-3"><dt className="flex min-w-0 items-center gap-2.5 font-medium text-foreground/80"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"><ArrowDownLeft className="h-3.5 w-3.5" aria-hidden /></span>Returned to you</dt><dd className="font-semibold text-emerald-600 dark:text-emerald-400">+{isLoading ? '—' : inrExact(monthFlow.lendBorrow.returned)}</dd></div>
                  )}
                  {monthFlow.lendBorrow.paidBack > 0.005 && (
                    <div className="flex items-center justify-between gap-3"><dt className="flex min-w-0 items-center gap-2.5 font-medium text-foreground/80"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-rose-500/12 text-rose-600 dark:text-rose-400"><ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></span>Paid back</dt><dd className="font-semibold">−{isLoading ? '—' : inrExact(monthFlow.lendBorrow.paidBack)}</dd></div>
                  )}
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-emerald-500/[0.08] px-3 py-2.5 ring-1 ring-emerald-500/15"><dt className="flex items-center gap-2 font-bold"><PiggyBank className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />Saved</dt><dd className="font-extrabold text-emerald-700 dark:text-emerald-300">{isLoading ? '—' : inrExactSigned(monthFlow.saved)}</dd></div>
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-[linear-gradient(120deg,rgba(22,163,74,0.16),rgba(212,175,55,0.18))] px-3 py-3 ring-1 ring-emerald-500/20"><dt className="flex items-center gap-2 font-extrabold"><Wallet className="h-4 w-4 text-emerald-700 dark:text-emerald-300" aria-hidden />{accountsFlowShort} left</dt><dd className="text-[17px] font-extrabold">{isLoading ? '—' : inrExactSigned(monthFlow.left)}</dd></div>
                </dl>
              </section>

              {(() => {
                const warning = budgetExtraWarning(accountsFlowBudgetPlan, monthFlow.income);
                if (!warning || isLoading) return null;
                // Account-wise extra breakup: adjust from the account
                // with most free balance first, goal money untouched,
                // rows + shortfall reconcile to the extra total.
                const extraBreakup = warning.incomeMissing ? null : accountExtraBreakup(
                  warning.extra,
                  activeAccounts.map((item) => ({
                    id: item.id,
                    name: `${item.bankName} · ${item.name}`,
                    free: (accountBalances.get(item.id) || 0) - (allocatedGoalsByAccount.get(item.id) || 0),
                  })),
                  accountGoalSummary.freeToSpend,
                );
                return (
                  <div role="alert" className="flex gap-3 rounded-[20px] border border-amber-500/30 bg-[linear-gradient(130deg,rgba(245,158,11,0.14),rgba(255,255,255,0.55))] px-4 py-3 text-sm shadow-[0_14px_30px_-20px_rgba(217,119,6,0.7)] backdrop-blur dark:bg-[linear-gradient(130deg,rgba(245,158,11,0.16),rgba(255,255,255,0.04))]"><span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400"><Info className="h-4 w-4" aria-hidden /></span><div className="min-w-0">
                    <p className="font-bold">Budget plan {accountsFlowLabel} {inr(warning.plan)}</p>
                    <p className="mt-0.5 text-[13px] font-medium text-foreground/80">
                      {warning.incomeMissing
                        ? 'Income not added yet'
                        : <>Income {inr(warning.income)} · <span className="font-bold">Extra {inr(warning.extra)} from old balance</span></>}
                    </p>
                    {extraBreakup && (extraBreakup.rows.length > 0 || extraBreakup.shortfall > 0.005) && (
                      <div className="mt-2 space-y-1 border-t border-amber-500/20 pt-2 text-[13px] tabular-nums">
                        <p className="font-bold">Adjust extra from:</p>
                        {extraBreakup.rows.map((row) => (
                          <p key={row.id} className="flex items-center justify-between gap-3">
                            <span className="min-w-0 truncate font-medium text-foreground/80">{row.name} <span className="text-muted-foreground">· Free {inrExact(row.free)}</span></span>
                            <span className="shrink-0 font-extrabold">{inrExact(row.amount)}</span>
                          </p>
                        ))}
                        {extraBreakup.shortfall > 0.005 && (
                          <p className="flex items-center justify-between gap-3 text-amber-700 dark:text-amber-300">
                            <span className="font-medium">Still short — no free balance</span>
                            <span className="shrink-0 font-extrabold">{inrExact(extraBreakup.shortfall)}</span>
                          </p>
                        )}
                      </div>
                    )}
                    </div>
                  </div>
                );
              })()}

              <section aria-label="Accounts" className="[animation:xpenzy-fade-up_.5s_ease_.14s_both]">
                <div className="mb-2 flex items-center justify-between px-0.5"><h3 className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[0.08em] text-foreground/70"><Landmark className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />Accounts</h3><span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-500/15 dark:text-emerald-300">{activeAccounts.length}</span></div>
              {activeAccounts.length === 0 && Math.abs(accountGoalSummary.unassignedGoals) <= 0.005 ? (
                <p className="py-2 text-center text-sm text-muted-foreground">No accounts yet</p>
              ) : (
              <div className="divide-y divide-border/60 overflow-hidden rounded-[24px] border border-emerald-500/12 bg-white/70 shadow-[0_18px_40px_-26px_rgba(6,78,59,0.5)] ring-1 ring-white/60 backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.06] dark:ring-white/10">
                {activeAccounts.map((item) => {
                  const allocated = allocatedGoalsByAccount.get(item.id) || 0;
                  const balance = accountBalances.get(item.id) || 0;
                  return (
                  <div key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-3.5 transition hover:bg-emerald-500/[0.04]">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(145deg,rgba(22,163,74,0.16),rgba(212,175,55,0.18))] text-emerald-700 ring-1 ring-emerald-500/15 dark:text-emerald-300">
                      {item.accountType === 'cash' ? <Banknote className="h-5 w-5" aria-hidden /> : item.accountType === 'wallet' ? <Wallet className="h-5 w-5" aria-hidden /> : item.accountType === 'other' ? <CircleDollarSign className="h-5 w-5" aria-hidden /> : <Landmark className="h-5 w-5" aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold leading-5 tracking-tight">{item.bankName} · {item.accountType === 'wallet' ? 'Wallet' : item.accountType === 'cash' ? 'Cash' : item.accountType === 'other' ? 'Other' : 'Bank'}</p>
                      <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs leading-4 text-muted-foreground"><span className="truncate">{item.name}{item.lastFour ? ` · ••${item.lastFour}` : ''}</span>{item.isDefault && <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-px text-[10px] font-bold text-amber-700 ring-1 ring-amber-500/25 dark:text-amber-300">Default</span>}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-base font-bold tracking-tight tabular-nums">{inrExactSigned(balance)}</p>
                      <p className="text-[11px] font-medium tabular-nums text-foreground/70">Goals {inrExact(allocated)} · Free {inrExactSigned(balance - allocated)}</p>
                    </div>
                  </div>
                  );
                })}
                {Math.abs(accountGoalSummary.unassignedGoals) > 0.005 && (
                  <div className="flex items-center justify-between gap-3 bg-[linear-gradient(120deg,rgba(245,158,11,0.14),transparent)] px-3.5 py-3.5"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 ring-1 ring-amber-500/25 dark:text-amber-400"><Target className="h-5 w-5" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold leading-5 tracking-tight">Goals not assigned</p>
                      <p className="mt-0.5 text-xs leading-4 text-muted-foreground">Assign an account in Savings</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-base font-bold tracking-tight tabular-nums">{inrExactSigned(-accountGoalSummary.unassignedGoals)}</p>
                      <p className="text-[11px] font-medium tabular-nums text-foreground/70">Goals {inrExactSigned(accountGoalSummary.unassignedGoals)} · Free {inrExactSigned(-accountGoalSummary.unassignedGoals)}</p>
                    </div>
                  </div>
                )}
                {Math.abs(lendBorrowAdjustment.adjustment) > 0.005 && (
                  <div className="flex items-center justify-between gap-3 bg-violet-500/[0.06] px-3.5 py-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-violet-500/10 text-violet-600 ring-1 ring-violet-500/20 dark:text-violet-300"><HandCoins className="h-5 w-5" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-5">{lendBorrowAdjustment.withFriends > 0.005 ? 'With friends' : 'Borrowed cash'}</p>
                      <p className="text-xs leading-4 text-muted-foreground">{lendBorrowAdjustment.withFriends > 0.005 ? 'To receive, not in accounts' : 'To pay, cash in hand'}</p>
                    </div>
                    <p className="shrink-0 text-base font-bold tabular-nums">{inrExactSigned(lendBorrowAdjustment.adjustment)}</p>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 bg-[linear-gradient(120deg,rgba(22,163,74,0.12),rgba(212,175,55,0.14))] px-4 py-3">
                  <p className="text-sm font-bold">Free to spend</p>
                  <p className="shrink-0 text-base font-extrabold tabular-nums">{inrExactSigned(accountGoalSummary.freeToSpend)}</p>
                </div>
              </div>
              )}
              </section>

              {(lendBorrowCurrent.toReceive.length > 0 || lendBorrowCurrent.toPay.length > 0) && (
                <section aria-label="Lend and borrow pending" className="[animation:xpenzy-fade-up_.5s_ease_.2s_both]">
                  <button
                    type="button"
                    onClick={() => { setAccountsOpen(false); onNavigate('lend-borrow'); }}
                    className="block w-full rounded-[24px] border border-violet-500/15 bg-[linear-gradient(145deg,rgba(139,92,246,0.10),rgba(255,255,255,0.65)_55%,rgba(245,158,11,0.10))] px-4 py-3.5 text-left shadow-[0_18px_40px_-26px_rgba(109,40,217,0.55)] ring-1 ring-white/60 backdrop-blur-xl transition active:scale-[0.99] dark:bg-[linear-gradient(145deg,rgba(139,92,246,0.14),rgba(255,255,255,0.04)_55%,rgba(245,158,11,0.10))] dark:ring-white/10"
                    aria-label="Open Lend and Borrow details"
                  >
                    {lendBorrowCurrent.toReceive.length > 0 && (
                      <>
                        <span className="flex items-center justify-between gap-3">
                          <span className="flex items-center gap-2 text-[13px] font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400"><HandCoins className="h-4 w-4" aria-hidden /></span>To receive</span>
                          <span className="text-base font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">{inrExact(lendBorrowCurrent.totalToReceive)}</span>
                        </span>
                        {lendBorrowCurrent.toReceive.map((row) => (
                          <span key={`lend-${row.personName}`} className="mt-1.5 flex items-center justify-between gap-3 text-sm">
                            <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(145deg,#059669,#d4af37)] text-[11px] font-extrabold uppercase text-white ring-1 ring-white/50">{row.personName.trim().slice(0, 2) || '?'}</span>
                              <span className="min-w-0">
                                <span className="block break-words font-medium leading-5 text-foreground/85">{row.personName}</span>
                                <span className="block text-xs leading-4">
                                  {row.latestDate ? `Lent ${new Date(`${row.latestDate}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
                                  {row.dueDate ? `${row.latestDate ? ' · ' : ''}Due ${new Date(`${row.dueDate}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
                                </span>
                              </span>
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums">{inrExact(row.outstanding)}</span>
                          </span>
                        ))}
                      </>
                    )}
                    {lendBorrowCurrent.toPay.length > 0 && (
                      <>
                        <span className={`flex items-center justify-between gap-3 ${lendBorrowCurrent.toReceive.length > 0 ? 'mt-3 border-t border-dashed border-border pt-3' : ''}`}>
                          <span className="flex items-center gap-2 text-[13px] font-extrabold"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 ring-1 ring-amber-500/25 dark:text-amber-400"><HandCoins className="h-4 w-4" aria-hidden /></span>To pay</span>
                          <span className="text-base font-extrabold tabular-nums text-amber-600 dark:text-amber-400">{inrExact(lendBorrowCurrent.totalToPay)}</span>
                        </span>
                        {lendBorrowCurrent.toPay.map((row) => (
                          <span key={`borrow-${row.personName}`} className="mt-1.5 flex items-center justify-between gap-3 text-sm">
                            <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(145deg,#059669,#d4af37)] text-[11px] font-extrabold uppercase text-white ring-1 ring-white/50">{row.personName.trim().slice(0, 2) || '?'}</span>
                              <span className="min-w-0">
                                <span className="block break-words font-medium leading-5 text-foreground/85">{row.personName}</span>
                                <span className="block text-xs leading-4">
                                  {row.latestDate ? `Borrowed ${new Date(`${row.latestDate}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
                                  {row.dueDate ? `${row.latestDate ? ' · ' : ''}Due ${new Date(`${row.dueDate}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
                                </span>
                              </span>
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums">{inrExact(row.outstanding)}</span>
                          </span>
                        ))}
                      </>
                    )}
                    <span className="mt-2.5 flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      Tap for Lend &amp; Borrow details <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </span>
                  </button>
                </section>
              )}
          </div>
          <DialogFooter className="sticky bottom-0 z-10 -mx-1 bg-gradient-to-t from-background via-background/90 to-transparent px-1 pb-1 pt-3 backdrop-blur-sm">
            <Button className="h-12 w-full rounded-2xl bg-[linear-gradient(120deg,#047857,#22c55e)] text-[15px] font-bold text-white shadow-[0_16px_32px_-14px_rgba(22,163,74,0.9)] ring-1 ring-white/30 transition hover:brightness-105 active:scale-[0.99]" onClick={() => { setAccountsOpen(false); onNavigate('settings'); }}>{activeAccounts.length === 0 ? 'Add account' : 'Manage accounts'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
