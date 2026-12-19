import { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, AlertTriangle, CheckCircle, TrendingUp, Calendar, WalletCards, PiggyBank, Target, Sparkles, CircleDollarSign } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useFinancial } from '@/contexts/FinancialContext';
import { PageSkeleton } from '@/components/layout/PageSkeleton';
import { BudgetCategory } from '@/types/financial';
import { EditDeleteMenu } from '@/components/ui/edit-delete-menu';
import { AIInsightsCard } from '@/components/ai/AIInsights';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear, isWithinInterval, getWeeksInMonth, getYear, getMonth } from 'date-fns';
import { formatDisplayDate } from '@/lib/dateFormat';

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
  { emoji: '🎯', label: 'Goal' }, { emoji: '🐷', label: 'Piggy bank' }, { emoji: '🏥', label: 'Health / Insurance' },
  { emoji: '🛡️', label: 'Protection' }, { emoji: '🏠', label: 'Home' }, { emoji: '🚗', label: 'Car' },
  { emoji: '🏍️', label: 'Bike' }, { emoji: '✈️', label: 'Travel' }, { emoji: '🎓', label: 'Education' },
  { emoji: '💍', label: 'Wedding' }, { emoji: '👶', label: 'Children' }, { emoji: '📱', label: 'Phone' },
  { emoji: '💻', label: 'Laptop' }, { emoji: '🎁', label: 'Gift' }, { emoji: '🆘', label: 'Emergency' },
  { emoji: '💰', label: 'Money' }, { emoji: '🏦', label: 'Bank' }, { emoji: '❤️', label: 'Family' },
];
const INVESTMENT_EMOJIS: { emoji: string; label: string }[] = [
  { emoji: '📈', label: 'Growth' }, { emoji: '📊', label: 'Mutual fund' }, { emoji: '🥇', label: 'Gold' },
  { emoji: '🥈', label: 'Silver' }, { emoji: '₿', label: 'Crypto' }, { emoji: '🏠', label: 'Real estate' },
  { emoji: '🏦', label: 'FD / Bank' }, { emoji: '📉', label: 'Stocks' }, { emoji: '💹', label: 'Market' },
  { emoji: '🎯', label: 'Goal' }, { emoji: '💰', label: 'Money' }, { emoji: '🌱', label: 'Wealth' },
];
const budgetEmojisFor = (type: string) => type === 'savings' ? SAVINGS_EMOJIS : type === 'investment' ? INVESTMENT_EMOJIS : BUDGET_EMOJIS;

const emojiForCategory = (category: string) => {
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

export const Budget = () => {
  const { toast } = useToast();
  const { data, isLoading: isFinancialLoading, addBudget, updateBudget, deleteBudget, updateExpense } = useFinancial();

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
  const [editingBudget, setEditingBudget] = useState<BudgetCategory | null>(null);
  const [isUnbudgetedSheetOpen, setIsUnbudgetedSheetOpen] = useState(false);
  const [mappingTargets, setMappingTargets] = useState<Record<string, string>>({});
  const [mappingBusyKey, setMappingBusyKey] = useState<string | null>(null);
  const [periodFilter, setPeriodFilter] = useState<'all' | 'weekly' | 'monthly' | 'yearly'>('all');

  // Date selection state
  const currentDate = new Date();
  const [selectedYear, setSelectedYear] = useState(getYear(currentDate));
  const [selectedMonth, setSelectedMonth] = useState(getMonth(currentDate));
  const [selectedWeek, setSelectedWeek] = useState(1);

  // Generate options for date selectors
  const yearOptions = Array.from({ length: 5 }, (_, i) => getYear(currentDate) - 2 + i);
  const monthOptions = Array.from({ length: 12 }, (_, i) => i);
  const weeksInSelectedMonth = getWeeksInMonth(new Date(selectedYear, selectedMonth));
  const weekOptions = Array.from({ length: weeksInSelectedMonth }, (_, i) => i + 1);

  // Helper function to filter expenses by selected period
  const getFilteredExpenses = (period: 'yearly' | 'monthly' | 'weekly') => {
    const year = selectedYear;
    const month = selectedMonth;
    const week = selectedWeek;

    let startDate: Date;
    let endDate: Date;

    if (period === 'yearly') {
      startDate = startOfYear(new Date(year, 0));
      endDate = endOfYear(new Date(year, 0));
    } else if (period === 'monthly') {
      startDate = startOfMonth(new Date(year, month));
      endDate = endOfMonth(new Date(year, month));
    } else {
      // weekly
      const firstDayOfMonth = startOfMonth(new Date(year, month));
      const startOfTargetWeek = startOfWeek(new Date(firstDayOfMonth.getTime() + (week - 1) * 7 * 24 * 60 * 60 * 1000));
      startDate = startOfTargetWeek;
      endDate = endOfWeek(startOfTargetWeek);
    }

    return data.expenses.filter(expense => {
      const expenseDate = new Date(expense.date);
      return isWithinInterval(expenseDate, { start: startDate, end: endDate });
    });
  };

  const isInSelectedPeriod = (date: string, period: 'yearly' | 'monthly' | 'weekly', budget?: { year?: number; month?: number }) => {
    const entryDate = new Date(`${date}T00:00:00`);
    if (Number.isNaN(entryDate.getTime())) return false;
    if (period === 'yearly') {
      const start = new Date(budget?.year ?? selectedYear, budget?.month ?? 0, 1);
      const end = new Date(start.getFullYear() + 1, start.getMonth(), 0, 23, 59, 59);
      return isWithinInterval(entryDate, { start, end });
    }
    if (period === 'monthly') {
      return isWithinInterval(entryDate, { start: startOfMonth(new Date(selectedYear, selectedMonth)), end: endOfMonth(new Date(selectedYear, selectedMonth)) });
    }
    const firstDayOfMonth = startOfMonth(new Date(selectedYear, selectedMonth));
    const targetWeekStart = startOfWeek(new Date(firstDayOfMonth.getTime() + (selectedWeek - 1) * 7 * 24 * 60 * 60 * 1000));
    return isWithinInterval(entryDate, { start: targetWeekStart, end: endOfWeek(targetWeekStart) });
  };

  // Filter budgets to show only those relevant to the selected period
  const filteredBudgets = useMemo(() => {
    return data.budgets.filter(budget => {
      // If budget doesn't have date fields, show it (legacy budgets)
      if (!budget.year && !budget.month && !budget.week) {
        return true;
      }

      // Check if budget matches the selected period
      if (budget.period === 'yearly') {
        const start = new Date(budget.year ?? selectedYear, budget.month ?? 0, 1);
        const view = new Date(selectedYear, selectedMonth, 1);
        if (view >= start && view < new Date(start.getFullYear() + 1, start.getMonth(), 1)) return true;
      }
      if (budget.period === 'monthly' && budget.year === selectedYear && budget.month === selectedMonth) {
        return true;
      }
      if (budget.period === 'weekly' && budget.year === selectedYear && budget.month === selectedMonth && budget.week === selectedWeek) {
        return true;
      }
      
      return false;
    });
  }, [data.budgets, selectedYear, selectedMonth, selectedWeek]);

  // Calculate spent amounts from real data automatically
  const budgetsWithRealSpent = useMemo(() => {
    return filteredBudgets.map(budget => {
      let spent = 0;
      
      if (budget.linked_type === 'investment' && budget.linked_id) {
        const mutualFundAdded = data.investmentTransactions
          .filter(transaction => transaction.investment_id === budget.linked_id &&
            transaction.amount > 0 &&
            isInSelectedPeriod(transaction.date, budget.period, budget))
          .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
        const detailedInvestmentAdded = data.investmentAssetEvents
          .filter(event => event.investment_id === budget.linked_id &&
            (event.event_type === 'purchase' || event.event_type === 'opening') &&
            isInSelectedPeriod(event.date, budget.period, budget))
          .reduce((sum, event) => sum + Math.max(0,
            Number(event.quantity || 0) * Number(event.unit_price || 0)
            + Number(event.fees || 0) + Number(event.taxes || 0)), 0);
        spent = mutualFundAdded + detailedInvestmentAdded;
      } else if (budget.linked_type === 'savings') {
        // Read savings activity directly so progress stays accurate even when
        // the database's cached budget.current value has not been refreshed.
        const goalTransactions = data.savingsTransactions
          .filter(transaction => transaction.savings_goal_id === budget.linked_id);
        spent = goalTransactions.length > 0
          ? goalTransactions
            .filter(transaction => isInSelectedPeriod(transaction.date, budget.period, budget))
            .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0)
          : budget.current || 0;
      } else {
        // For expense budgets, calculate from actual expenses matching this budget category
        const filteredExpenses = data.expenses.filter((expense) => isInSelectedPeriod(expense.date, budget.period, budget));
        const norm = (value?: string) => (value || '').trim().toLowerCase().replace(/s$/, '');
        spent = filteredExpenses
          .filter(expense => norm(expense.category) === norm(budget.category) || norm((expense as any).customCategory) === norm(budget.category))
          .reduce((sum, expense) => sum + expense.amount, 0);
      }
      
      return {
        ...budget,
        spent
      };
    });
  }, [filteredBudgets, data.expenses, data.investmentTransactions, data.investmentAssetEvents, data.savingsTransactions, selectedYear, selectedMonth, selectedWeek]);

  // Calculate expenses that don't have budgets (Others/Unbudgeted)
  const unbudgetedExpensesList = useMemo(() => {
    const budgetCategoryNames = filteredBudgets.map(b => b.category);
    const allFilteredExpenses = [...getFilteredExpenses('yearly'), ...getFilteredExpenses('monthly'), ...getFilteredExpenses('weekly')];
    const uniqueExpenses = allFilteredExpenses.filter((expense, index, self) =>
      index === self.findIndex(e => e.id === expense.id)
    );

    const norm = (value?: string) => (value || '').trim().toLowerCase().replace(/s$/, '');
    const budgetNorms = budgetCategoryNames.map(norm);
    return uniqueExpenses
      .filter(expense => !budgetNorms.includes(norm(expense.category)) && !budgetNorms.includes(norm((expense as any).customCategory)))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [filteredBudgets, data.expenses, selectedYear, selectedMonth, selectedWeek]);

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
    if (!targetCategory || expenses.length === 0 || mappingBusyKey) return;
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

  const handleAddBudget = async () => {
    if (!newBudget.name || !newBudget.limit) {
      toast({
        title: "Error",
        description: "Please fill in all fields",
        variant: "destructive"
      });
      return;
    }

    if (!Number.isFinite(enteredBudgetLimit) || enteredBudgetLimit <= 0) {
      toast({
        title: "Invalid budget limit",
        description: "Enter a budget amount greater than zero.",
        variant: "destructive"
      });
      return;
    }


    // Additional validation for savings/investment budgets
    if ((newBudget.type === 'savings' || newBudget.type === 'investment') && !newBudget.linkedId) {
      toast({
        title: "Error",
        description: `Please select a ${newBudget.type === 'savings' ? 'savings goal' : 'investment'}`,
        variant: "destructive"
      });
      return;
    }

    // Calculate current spending for this category (expenses only)
    const currentSpent = newBudget.type === 'expenses' ? 
      data.expenses
        .filter(expense => expense.category === newBudget.name)
        .reduce((sum, expense) => sum + expense.amount, 0) : 0;

    // Add date-specific fields based on the selected period
    const budgetData: Omit<BudgetCategory, 'id'> = {
      category: newBudget.name,
      limit_amount: enteredBudgetLimit,
      period: newBudget.period,
      icon: newBudget.icon,
      year: selectedYear,
      month: newBudget.period === 'yearly' ? (newBudget.startMonth ?? 0) : selectedMonth,
      week: newBudget.period === 'weekly' ? selectedWeek : undefined,
      linked_type: newBudget.type,
      linked_id: newBudget.linkedId
    };

    if (editingBudget) {
      const updated = await updateBudget(editingBudget.id, budgetData);
      if (!updated) return;
      toast({
        title: "Budget Updated",
        description: `Budget for ${newBudget.name} has been updated`,
      });
      setEditingBudget(null);
    } else {
      const savedBudget = await addBudget(budgetData);
      if (!savedBudget) return;
      toast({
        title: "Budget Added",
        description: `Budget for ${newBudget.name} has been created with current spending of ₹${currentSpent.toLocaleString()}`,
      });
    }
    
    setNewBudget({ name: '', limit: '', icon: '💰', period: 'monthly', type: 'expenses' });
    setIsDialogOpen(false);
  };

  const handleEditBudget = (budget: BudgetCategory) => {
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

  const shownBudgets = periodFilter === 'all' ? budgetsWithRealSpent : budgetsWithRealSpent.filter((b) => b.period === periodFilter);
  const totalBudget = shownBudgets.reduce((sum, budget) => sum + budget.limit_amount, 0);
  const totalSpent = shownBudgets.reduce((sum, budget) => sum + budget.spent, 0);
  const remainingBudget = totalBudget - totalSpent;
  const budgetUsage = totalBudget > 0 ? Math.min((totalSpent / totalBudget) * 100, 100) : 0;
  const overBudgetCount = shownBudgets.filter(budget => budget.spent > budget.limit_amount).length;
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
  const selectedPeriodLabel = format(new Date(selectedYear, selectedMonth), 'MMMM yyyy');

  if (isFinancialLoading) return <PageSkeleton label="budgets" />;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-8 sm:space-y-6 sm:p-6 animate-fade-in">
      <section className="relative isolate overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-card via-card to-primary/10 p-5 shadow-card sm:p-7">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-20 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl text-foreground">Budgets</h1>
            <p className="mt-1 text-sm text-muted-foreground">See what’s left to spend in each category.</p>
          </div>
          <div className="flex shrink-0 items-center gap-3 rounded-xl border border-border/70 bg-background/70 px-4 py-3 backdrop-blur-sm">
            <Calendar className="h-5 w-5 text-primary" />
            <div><p className="text-xs text-muted-foreground">Current view</p><p className="font-semibold text-foreground">{selectedPeriodLabel}</p></div>
          </div>
        </div>
      </section>
      {/* Date Selection */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Calendar className="w-5 h-5" />
            Choose a period
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor="year">Year</Label>
              <Select value={selectedYear.toString()} onValueChange={(value) => setSelectedYear(parseInt(value))}>
                <SelectTrigger className="h-12 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-background border-border">
                  {yearOptions.map(year => (
                    <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="month">Month</Label>
              <Select value={selectedMonth.toString()} onValueChange={(value) => setSelectedMonth(parseInt(value))}>
                <SelectTrigger className="h-12 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-background border-border">
                  {monthOptions.map(month => (
                    <SelectItem key={month} value={month.toString()}>
                      {format(new Date(2024, month), 'MMMM')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="week">Week</Label>
              <Select value={selectedWeek.toString()} onValueChange={(value) => setSelectedWeek(parseInt(value))}>
                <SelectTrigger className="h-12 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-background border-border">
                  {weekOptions.map(week => (
                    <SelectItem key={week} value={week.toString()}>Week {week}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Header Stats */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Total Budget</p>
                <p className="truncate text-xl font-bold sm:text-2xl text-primary">₹{totalBudget.toLocaleString('en-IN')}</p>
              </div>
              
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Total Spent</p>
                <p className="truncate text-xl font-bold sm:text-2xl text-destructive">₹{totalSpent.toLocaleString('en-IN')}</p>
              </div>
              
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Remaining</p>
                <p className={`text-2xl font-bold ${remainingBudget >= 0 ? 'text-green-500' : 'text-destructive'}`}>
                  ₹{remainingBudget.toLocaleString('en-IN')}
                </p>
              </div>
              
            </div>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => setIsUnbudgetedSheetOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsUnbudgetedSheetOpen(true);
            }
          }}
          className="cursor-pointer transition-all hover:shadow-elevated hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Unbudgeted</p>
                <p className="truncate text-xl font-bold sm:text-2xl text-orange-500">₹{unbudgetedExpenses.toLocaleString('en-IN')}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {unbudgetedExpensesList.length} {unbudgetedExpensesList.length === 1 ? 'expense' : 'expenses'}
                </p>
              </div>
              
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="overflow-hidden border-border/80 shadow-sm">
        <CardContent className="p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><CircleDollarSign className="h-4 w-4" /></span>
              <div><p className="font-semibold">Budget pace</p><p className="text-xs text-muted-foreground">{selectedPeriodLabel}</p></div>
            </div>
            <Badge variant={overBudgetCount > 0 ? 'destructive' : 'secondary'}>
              {overBudgetCount > 0 ? `${overBudgetCount} over limit` : `${budgetUsage.toFixed(0)}% used`}
            </Badge>
          </div>
          <Progress value={budgetUsage} className="h-2.5" />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><WalletCards className="h-3.5 w-3.5" />{shownBudgets.length} tracked {budgetsWithRealSpent.length === 1 ? 'budget' : 'budgets'}</span>
            <span className="inline-flex items-center gap-1.5"><PiggyBank className="h-3.5 w-3.5" />{remainingBudget >= 0 ? `${formatCurrency(remainingBudget)} available` : `${formatCurrency(Math.abs(remainingBudget))} over planned`}</span>
          </div>
        </CardContent>
      </Card>

      {/* Unbudgeted Expenses Bottom Sheet */}
      <Sheet open={isUnbudgetedSheetOpen} onOpenChange={setIsUnbudgetedSheetOpen}>
        <SheetContent side="bottom" className="h-[80vh] flex flex-col">
          <SheetHeader className="text-left">
            <SheetTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-orange-500" />
              Unbudgeted Expenses
            </SheetTitle>
            <SheetDescription>
              Map a full category or one expense to an existing budget.
              Total: <span className="font-semibold text-orange-500">₹{unbudgetedExpenses.toLocaleString('en-IN')}</span>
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
                            ₹{group.total.toLocaleString('en-IN')}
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
                            disabled={!target || Boolean(mappingBusyKey)}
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
                            ₹{Number(expense.amount || 0).toLocaleString('en-IN')}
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
                            disabled={!target || Boolean(mappingBusyKey)}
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
        </SheetContent>
      </Sheet>

      {/* Add Budget Button */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Target className="h-5 w-5 text-primary" />Category budgets</h2>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button className="h-12 shrink-0 px-4 text-base">
              <Plus className="w-4 h-4 mr-2" />
              Add Budget
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-background border-border">
            <DialogHeader>
              <DialogTitle>{editingBudget ? 'Edit Budget' : 'Add New Budget'}</DialogTitle>
              <div className="text-sm text-muted-foreground">
                Creating budget for: {newBudget.period === 'yearly' ? `Year ${selectedYear}` : 
                newBudget.period === 'monthly' ? `${format(new Date(selectedYear, selectedMonth), 'MMMM yyyy')}` : 
                `Week ${selectedWeek} of ${format(new Date(selectedYear, selectedMonth), 'MMMM yyyy')}`}
              </div>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label htmlFor="budget-type">Budget Type</Label>
                <Select value={newBudget.type} onValueChange={(value: 'expenses' | 'savings' | 'investment') => 
                  setNewBudget({...newBudget, type: value, name: '', linkedId: undefined, icon: value === 'savings' ? '🎯' : value === 'investment' ? '📈' : '💰'})
                }>
                  <SelectTrigger className="h-12 text-base">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-background border-border z-50">
                    <SelectItem value="expenses">Expenses</SelectItem>
                    <SelectItem value="savings">Savings</SelectItem>
                    <SelectItem value="investment">Investment</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {newBudget.type === 'expenses' ? (
                <div>
                  <Label htmlFor="category">Category Name</Label>
                  <Input
                    id="category"
                    value={newBudget.name}
                    onChange={(e) => setNewBudget({...newBudget, name: e.target.value, icon: emojiForCategory(e.target.value)})}
                    placeholder="e.g., Petrol, Groceries, Entertainment"
                  />
                </div>
              ) : newBudget.type === 'savings' ? (
                <div>
                  <Label htmlFor="savings-goal">Savings Goal</Label>
                  {data.savings.length === 0 ? (
                    <p role="status" className="mt-2 rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                      No savings goals yet. Create a savings goal in Savings before adding a savings budget.
                    </p>
                  ) : (
                    <Select value={newBudget.linkedId || ''} onValueChange={(value) => {
                      const selectedGoal = data.savings.find(s => s.id === value);
                      setNewBudget({
                        ...newBudget,
                        linkedId: value,
                        name: selectedGoal ? selectedGoal.name : ''
                      });
                    }}>
                      <SelectTrigger className="h-12 text-base">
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
                  <Label htmlFor="investment">Investment</Label>
                  {data.investments.length === 0 ? (
                    <p role="status" className="mt-2 rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                      No investments yet. Add an investment in Investments before creating an investment budget.
                    </p>
                  ) : (
                    <Select value={newBudget.linkedId || ''} onValueChange={(value) => {
                      const selectedInvestment = data.investments.find(i => i.id === value);
                      setNewBudget({
                        ...newBudget,
                        linkedId: value,
                        name: selectedInvestment ? selectedInvestment.name : ''
                      });
                    }}>
                      <SelectTrigger className="h-12 text-base">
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
                <Label htmlFor="limit">Budget Limit (₹)</Label>
                <Input
                  id="limit"
                  type="number"
                  value={newBudget.limit}
                  onChange={(e) => setNewBudget({...newBudget, limit: e.target.value})}
                  placeholder="5000"
                  min="1"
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
              <div>
                <Label htmlFor="period">Period</Label>
                <Select value={newBudget.period} onValueChange={(value: 'monthly' | 'weekly' | 'yearly') => setNewBudget({...newBudget, period: value})}>
                  <SelectTrigger className="h-12 text-base">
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
                    <Label>Year starts in</Label>
                    <Select value={String(newBudget.startMonth ?? 0)} onValueChange={(value) => setNewBudget({ ...newBudget, startMonth: Number(value) })}>
                      <SelectTrigger className="h-12 text-base"><SelectValue /></SelectTrigger>
                      <SelectContent className="bg-background border-border z-50">
                        {['January','February','March','April','May','June','July','August','September','October','November','December'].map((name, index) => (
                          <SelectItem key={name} value={String(index)}>{name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {['January','February','March','April','May','June','July','August','September','October','November','December'][newBudget.startMonth ?? 0]} {selectedYear} to {['January','February','March','April','May','June','July','August','September','October','November','December'][((newBudget.startMonth ?? 0) + 11) % 12]} {(newBudget.startMonth ?? 0) === 0 ? selectedYear : selectedYear + 1}
                    </p>
                  </div>
                )}
                {getBudgetPeriodGuidance(Number(newBudget.limit), newBudget.period) && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Planning estimate: {getBudgetPeriodGuidance(Number(newBudget.limit), newBudget.period)} This is a reference only; the budget limit still applies to the selected period and is not automatically divided or transferred.
                  </p>
                )}
              </div>
              {(
                <div>
                  <Label>Icon</Label>
                  <div className="mt-2 grid max-h-52 grid-cols-6 gap-2 overflow-y-auto rounded-2xl border border-border bg-muted/30 p-2 sm:grid-cols-8" role="group" aria-label="Choose budget icon">
                    {budgetEmojisFor(newBudget.type).map(item => (
                      <button
                        key={`${item.emoji}-${item.label}`}
                        type="button"
                        title={item.label}
                        aria-label={item.label}
                        aria-pressed={newBudget.icon === item.emoji}
                        onClick={() => setNewBudget({ ...newBudget, icon: item.emoji })}
                        className={`flex h-12 items-center justify-center rounded-xl text-2xl transition-all ${newBudget.icon === item.emoji ? 'bg-primary/15 ring-2 ring-primary scale-105' : 'bg-background hover:bg-muted'}`}
                      >
                        {item.emoji}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">Selected: {budgetEmojisFor(newBudget.type).find(item => item.emoji === newBudget.icon)?.label || 'Custom icon'}</p>
                </div>
              )}
              <Button onClick={handleAddBudget} className="h-12 w-full text-base" disabled={missingLinkedRecord}>
                {editingBudget ? 'Update Budget' : 'Add Budget'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-wrap gap-2">
        {(['all', 'weekly', 'monthly', 'yearly'] as const).map((period) => (
          <Button key={period} size="sm" variant={periodFilter === period ? 'default' : 'outline'} className="h-10 capitalize"
            onClick={() => setPeriodFilter(period)}>
            {period === 'all' ? 'All' : period} ({period === 'all' ? budgetsWithRealSpent.length : budgetsWithRealSpent.filter((b) => b.period === period).length})
          </Button>
        ))}
      </div>

      {/* Budget Categories */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {shownBudgets.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center">
              <div className="text-muted-foreground">
                <div className="text-4xl mb-2">📊</div>
                <p className="text-lg font-medium mb-1">No budgets set yet</p>
                <p className="text-sm">Tap Add Budget to create your first one.</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          shownBudgets.map((budget) => {
            const progressPercentage = getProgressPercentage(budget.spent, budget.limit_amount);
            const remaining = budget.limit_amount - budget.spent;
            
            return (
              <Card key={budget.id} className="border-border/80 bg-gradient-card shadow-sm transition-shadow hover:shadow-card">
                <CardContent className="p-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-muted/70 text-2xl" aria-hidden>{displayBudgetIcon(budget.icon, budget.category)}</span>
                        <div>
                          <h3 className="font-medium">{budget.category}</h3>
                          <p className="text-sm text-muted-foreground">
                            ₹{budget.spent.toLocaleString('en-IN')} of ₹{budget.limit_amount.toLocaleString('en-IN')}
                          </p>
                          <p className="text-xs capitalize text-muted-foreground">{budget.period}{budget.period === 'yearly' ? ` · ${format(new Date(budget.year ?? selectedYear, budget.month ?? 0, 1), 'MMM yyyy')}–${format(new Date((budget.year ?? selectedYear) + ((budget.month ?? 0) === 0 ? 0 : 1), ((budget.month ?? 0) + 11) % 12, 1), 'MMM yyyy')} · ≈ ₹${Math.round(budget.limit_amount / 12).toLocaleString('en-IN')}/month` : ''}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {getStatusIcon(budget.spent, budget.limit_amount)}
                        <Badge 
                          variant={progressPercentage >= 100 ? "destructive" : progressPercentage >= 80 ? "secondary" : "default"}
                        >
                          {progressPercentage.toFixed(0)}%
                        </Badge>
                        <EditDeleteMenu
                          onEdit={() => handleEditBudget(budget)}
                          onDelete={() => handleDeleteBudget(budget.id)}
                          itemName="budget"
                          deleteTitle="Delete Budget"
                          deleteDescription="Are you sure you want to delete this budget? This action cannot be undone."
                        />
                      </div>
                    </div>
                    
                    <Progress 
                      value={progressPercentage} 
                      className="h-2"
                    />
                    
                    <div className="flex justify-between text-sm">
                      <span className={getStatusColor(budget.spent, budget.limit_amount)}>
                        {remaining >= 0 ? `₹${remaining.toLocaleString('en-IN')} remaining` : `₹${Math.abs(remaining).toLocaleString('en-IN')} over budget`}
                      </span>

                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })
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
                ₹{unbudgetedExpenses.toLocaleString('en-IN')} of expenses have no budget category.
              </p>
              <Button variant="outline" className="mt-2 h-11" onClick={() => setIsUnbudgetedSheetOpen(true)}>
                View expenses
              </Button>
            </div>
          </CardContent>
        </Card>
      )}


      <AIInsightsCard title="AI budget tips" focus="budget" autoGenerate isDataLoading={isFinancialLoading} showLanguageSelector />
    </div>
  );
};
