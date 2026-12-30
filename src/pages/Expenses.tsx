import React, { useState, useMemo, useEffect, useRef } from 'react';
import { loadNotesOfflineFirst } from '@/lib/notesCache';
import { useCardGradient } from '@/lib/cardColors';
import { XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid, AreaChart, Area, ReferenceLine } from 'recharts';
import { Plus, CreditCard, Calendar, TrendingDown, ShoppingBag, BarChart3, Filter, Search, ReceiptText, Calculator, Bell, ArrowRightLeft, Loader2, Clock, ArrowUp, ChevronDown } from 'lucide-react';

// Tooltip for spending pattern
const SpendingTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-card/95 backdrop-blur-sm border border-border rounded-lg p-3 shadow-xl">
        <p className="text-xs text-muted-foreground mb-1">{payload[0].payload.fullLabel || label}</p>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-expense" />
          <span className="text-lg font-bold text-expense">₹{payload[0].value.toLocaleString()}</span>
        </div>
      </div>
    );
  }
  return null;
};

const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
}).format(amount);
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useFinancial } from '@/contexts/FinancialContext';
import { useLanguage } from '@/i18n/language';
import { BulkAccountMap } from '@/components/ui/bulk-account-map';
import { RecurringSplit } from '@/components/expenses/RecurringSplit';
import { SubscriptionBrandIcon } from '@/components/ui/subscription-brand-icon';
import { brandMatchesExpenseCategory, findSubscriptionBrand } from '@/lib/subscriptionBrands';
import { PageSkeleton } from '@/components/layout/PageSkeleton';
import { ExpenseForm } from '@/components/forms/ExpenseForm';
import { AIInsightsCard } from '@/components/ai/AIInsights';
import { AdBanner } from '@/components/ads/AdBanner';
import { EditDeleteMenu } from '@/components/ui/edit-delete-menu';
import { EntryDetailsDialog } from '@/components/ui/entry-details-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { format, startOfWeek, endOfWeek, startOfYear, endOfYear, isWithinInterval, parseISO } from 'date-fns';
import { formatDisplayDate } from '@/lib/dateFormat';
import { database } from '@/lib/database';
import { categoryDisplay } from '@/lib/categoryTaxonomy';
import { CategoryIcon } from '@/components/forms/CategoryPicker';
import { isTempId, usePendingEntryIds } from '@/lib/offlineQueue';
import { linkedGoalSummary } from '@/lib/overspend';

const categoryEmoji = (name: string) => {
  const n = name.toLowerCase();
  if (n.includes('rent') || n.includes('home') || n.includes('house')) return '🏠';
  if (n.includes('gym') || n.includes('fitness')) return '🏋️';
  if (n.includes('health') || n.includes('medical') || n.includes('hospital')) return '🏥';
  if (n.includes('fruit') || n.includes('banana') || n.includes('apple')) return '🍎';
  if (n.includes('vegetable') || n.includes('veggie')) return '🥦';
  if (n.includes('grocer')) return '🛒';
  if (n.includes('food') || n.includes('dining') || n.includes('restaurant')) return '🍽️';
  if (n.includes('petrol') || n.includes('fuel')) return '⛽';
  if (n.includes('travel') || n.includes('transport') || n.includes('flight')) return '✈️';
  if (n.includes('bill') || n.includes('electric') || n.includes('mobile') || n.includes('internet') || n.includes('wifi')) return '💡';
  if (n.includes('shop')) return '🛍️';
  if (n.includes('gold') || n.includes('invest') || n.includes('mutual') || n.includes('stock')) return '📈';
  if (n.includes('saving') || n.includes('emergency') || n.includes('goal')) return '🐷';
  if (n.includes('insurance')) return '🛡️';
  if (n.includes('emi') || n.includes('loan')) return '🧾';
  if (n.includes('subscription') || n.includes('entertain') || n.includes('movie')) return '🎬';
  if (n.includes('education') || n.includes('school') || n.includes('course')) return '🎓';
  if (n.includes('gift')) return '🎁';
  if (n.includes('other')) return '✨';
  return '🧾';
};

const categoryTone = (name: string) => {
  const tones = [
    'ring-amber-500/30',
    'ring-emerald-500/30',
    'ring-sky-500/30',
    'ring-violet-500/30',
    'ring-rose-500/30',
    'ring-teal-500/30',
  ];
  let hash = 0;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return tones[hash % tones.length];
};

const shortPaymentMode = (mode?: string) => {
  if (!mode) return '';
  if (mode === 'Bank Transfer') return 'Bank';
  if (mode === 'Net Banking') return 'Net bank';
  return mode;
};

export const Expenses = ({ onViewReport }: { onViewReport?: () => void }) => {
  const { t, locale } = useLanguage();
  const { data, isLoading: isFinancialLoading } = useFinancial();
  const pendingExpenseIds = usePendingEntryIds('expense');
  const cardGradient = useCardGradient('expenses');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [viewingEntry, setViewingEntry] = useState<(typeof data.expenses)[number] | null>(null);
  const [editingEntry, setEditingEntry] = useState<string | null>(null);
  const { deleteExpense, updateExpense } = useFinancial();
  const { toast } = useToast();

  // Date filter states
  const [selectedYear, setSelectedYear] = useState<string>(String(new Date().getFullYear()));
  const [selectedMonth, setSelectedMonth] = useState<string>(String(new Date().getMonth() + 1));
  const [selectedWeek, setSelectedWeek] = useState<string>('all');
  const [selectedDate, setSelectedDate] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(20);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [graphPeriod, setGraphPeriod] = useState<'this-week' | 'last-week' | 'this-month' | 'last-month'>('this-week');
  const [reminderTitles, setReminderTitles] = useState<Record<string, string>>({});
  // Move-category: entries being moved (one from a row menu, or all
  // currently filtered entries from the bulk button).
  const [moveEntries, setMoveEntries] = useState<(typeof data.expenses)[number][] | null>(null);
  const [moveTarget, setMoveTarget] = useState('');
  const [moveCustom, setMoveCustom] = useState('');
  const [moveAllMatching, setMoveAllMatching] = useState(false);
  const [moveBusy, setMoveBusy] = useState(false);
  const moveBusyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadNotesOfflineFirst().then((notes) => {
      if (!cancelled) setReminderTitles(Object.fromEntries(notes.map((note) => [note.id, note.title])));
    }).catch((error) => console.error('Could not load linked reminder labels:', error));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => { setVisibleCount(20); }, [searchQuery, categoryFilter, accountFilter, selectedYear, selectedMonth, selectedWeek, selectedDate]);

  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 700);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const categories = useMemo(
    () => [...new Set(data.expenses.map((expense) => expense.category))].sort((a, b) => a.localeCompare(b)),
    [data.expenses]
  );

  // Generate years from expenses data
  const availableYears = useMemo(() => {
    const years = new Set(data.expenses.map(expense => new Date(expense.date).getFullYear()));
    const currentYear = new Date().getFullYear();
    years.add(currentYear);
    return Array.from(years).sort((a, b) => b - a);
  }, [data.expenses]);

  // Generate months for selected year
  const availableMonths = useMemo(() => {
    const months = [];
    const year = selectedYear === 'all' ? new Date().getFullYear() : parseInt(selectedYear);
    for (let i = 1; i <= 12; i++) {
      months.push({
        value: i.toString(),
        label: new Date(year, i - 1).toLocaleDateString('en-US', { month: 'long' })
      });
    }
    return months;
  }, [selectedYear]);

  // Generate weeks for selected month
  const availableWeeks = useMemo(() => {
    if (!selectedYear || selectedYear === 'all' || selectedMonth === 'all') return [];
    
    const year = parseInt(selectedYear);
    const month = parseInt(selectedMonth) - 1;
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    
    const weeks = [];
    let currentWeek = startOfWeek(firstDay, { weekStartsOn: 1 });
    let weekNumber = 1;
    
    while (currentWeek <= lastDay) {
      const weekEnd = endOfWeek(currentWeek, { weekStartsOn: 1 });
      weeks.push({
        value: weekNumber.toString(),
        label: `Week ${weekNumber} (${format(currentWeek, 'MMM d')} - ${format(weekEnd, 'MMM d')})`,
        start: currentWeek,
        end: weekEnd
      });
      currentWeek = new Date(currentWeek.getTime() + 7 * 24 * 60 * 60 * 1000);
      weekNumber++;
    }
    
    return weeks;
  }, [selectedYear, selectedMonth]);

  // Generate dates for selected period
  const availableDates = useMemo(() => {
    const dates = new Set(data.expenses.map(expense => expense.date));
    return Array.from(dates).sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
  }, [data.expenses]);

  const monthOptions = useMemo(() => {
    const keys = new Set(data.expenses.map((expense) => expense.date.slice(0, 7)));
    const now = new Date();
    keys.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    return [...keys].sort().reverse().map((key) => ({ value: key, label: format(parseISO(`${key}-01`), 'MMM yyyy') }));
  }, [data.expenses]);

  // Filter expenses based on selected filters
  const filteredExpenses = useMemo(() => {
    let filtered = data.expenses;

    // Search looks across all months so old matching expenses are found.
    if (searchQuery.trim()) {
      // no date restriction while searching
    } else if (selectedDate && selectedDate !== 'all') {
      filtered = filtered.filter(expense => expense.date === selectedDate);
    } else if (selectedWeek && selectedWeek !== 'all' && selectedYear && selectedYear !== 'all' && selectedMonth && selectedMonth !== 'all') {
      // Filter by week
      const week = availableWeeks.find(w => w.value === selectedWeek);
      if (week) {
        filtered = filtered.filter(expense => {
          const expenseDate = parseISO(expense.date);
          return isWithinInterval(expenseDate, { start: week.start, end: week.end });
        });
      }
    } else if (selectedMonth && selectedMonth !== 'all') {
      // A month can be selected across all years, or within one selected year.
      const month = parseInt(selectedMonth) - 1;
      filtered = filtered.filter(expense => {
        const expenseDate = parseISO(expense.date);
        return expenseDate.getMonth() === month && (selectedYear === 'all' || expenseDate.getFullYear() === parseInt(selectedYear));
      });
    } else if (selectedYear && selectedYear !== 'all') {
      // Filter by year
      const year = parseInt(selectedYear);
      const yearStart = startOfYear(new Date(year, 0));
      const yearEnd = endOfYear(new Date(year, 0));
      
      filtered = filtered.filter(expense => {
        const expenseDate = parseISO(expense.date);
        return isWithinInterval(expenseDate, { start: yearStart, end: yearEnd });
      });
    }

    const query = searchQuery.trim().toLocaleLowerCase();
    return filtered.filter((expense) => {
      const accountName = data.accounts.find((account) => account.id === expense.accountId)?.name;
      const matchesQuery = !query || [expense.category, expense.customCategory, expense.notes, expense.subcategory, expense.paymentMode, accountName]
        .some((value) => value?.toLocaleLowerCase().includes(query));
      const matchesCategory = categoryFilter === 'all' || expense.category === categoryFilter || expense.customCategory === categoryFilter;
      const matchesAccount = accountFilter === 'all' || (accountFilter === 'none' ? !expense.accountId : expense.accountId === accountFilter);
      return matchesQuery && matchesCategory && matchesAccount;
    });
  }, [data.expenses, data.accounts, selectedYear, selectedMonth, selectedWeek, selectedDate, availableWeeks, searchQuery, categoryFilter, accountFilter]);

  // Future-dated entries are scheduled: shown in the list, excluded from totals.
  const todayKey = (() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; })();
  const currentFilteredExpenses = filteredExpenses.filter(entry => entry.date <= todayKey);
  const scheduledFilteredExpenses = filteredExpenses.filter(entry => entry.date > todayKey);
  const scheduledTotal = scheduledFilteredExpenses.reduce((sum, entry) => sum + entry.amount, 0);
  const totalExpenses = currentFilteredExpenses.reduce((sum, entry) => sum + entry.amount, 0);
  const averageTransaction = currentFilteredExpenses.length ? totalExpenses / currentFilteredExpenses.length : 0;
  const monthsWithEntries = new Set(currentFilteredExpenses.map(entry => entry.date.slice(0, 7))).size;
  const averagePerMonth = monthsWithEntries ? totalExpenses / monthsWithEntries : 0;
  const scopeLabel = (() => {
    const parts: string[] = [];
    if (selectedDate !== 'all') parts.push(formatDisplayDate(selectedDate));
    else if (selectedWeek !== 'all' && selectedMonth !== 'all' && selectedYear !== 'all') {
      parts.push(availableWeeks.find(week => week.value === selectedWeek)?.label || `Week ${selectedWeek}`);
      parts.push(`${availableMonths[parseInt(selectedMonth) - 1]?.label || ''} ${selectedYear}`.trim());
    } else if (selectedMonth !== 'all') {
      const monthName = availableMonths[parseInt(selectedMonth) - 1]?.label || '';
      parts.push(selectedYear === 'all' ? `${monthName} · all years` : `${monthName} ${selectedYear}`);
    } else if (selectedYear !== 'all') parts.push(selectedYear);
    else parts.push('All-time');
    if (searchQuery.trim()) parts.splice(0, parts.length, 'All months');
    if (categoryFilter !== 'all') parts.push(categoryFilter);
    if (accountFilter !== 'all') parts.push(accountFilter === 'none' ? 'No account' : data.accounts.find((a) => a.id === accountFilter)?.name || 'Account');
    if (searchQuery.trim()) parts.push(`“${searchQuery.trim()}”`);
    return parts.filter(Boolean).join(' · ');
  })();
  const isThisMonth = selectedYear === String(new Date().getFullYear()) && selectedMonth === String(new Date().getMonth() + 1) && selectedWeek === 'all' && selectedDate === 'all';
  const hasActiveFilters = !isThisMonth || categoryFilter !== 'all' || accountFilter !== 'all' || !!searchQuery.trim();
  const visibleExpenses = filteredExpenses.slice(0, visibleCount);
  const visibleGroups = useMemo(() => {
    const groups: { key: string; label: string; entries: typeof visibleExpenses }[] = [];
    visibleExpenses.forEach((entry) => {
      const key = entry.date.slice(0, 7);
      const last = groups[groups.length - 1];
      if (last?.key === key) last.entries.push(entry);
      else groups.push({ key, label: format(parseISO(entry.date), 'MMMM yyyy'), entries: [entry] });
    });
    return groups;
  }, [visibleExpenses]);

  // Generate category data from filtered expense entries with percentages
  const categoryExpenses = useMemo(() => {
    const categories = currentFilteredExpenses.reduce((acc, entry) => {
      const category = entry.category;
      acc[category] = (acc[category] || 0) + entry.amount;
      return acc;
    }, {} as Record<string, number>);

    const total = Object.values(categories).reduce((sum, val) => sum + val, 0);
    
    return Object.entries(categories)
      .map(([name, value], index) => ({
        name,
        value,
        percentage: total > 0 ? (value / total) * 100 : 0
      }))
      .sort((a, b) => b.value - a.value);
  }, [currentFilteredExpenses]);
  const topCategory = categoryExpenses[0];

  const graphData = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let start: Date;
    let end: Date;
    if (graphPeriod === 'this-week' || graphPeriod === 'last-week') {
      start = startOfWeek(today, { weekStartsOn: 1 });
      if (graphPeriod === 'last-week') start.setDate(start.getDate() - 7);
      end = new Date(start);
      end.setDate(end.getDate() + 6);
    } else {
      const monthOffset = graphPeriod === 'last-month' ? -1 : 0;
      start = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
      end = new Date(today.getFullYear(), today.getMonth() + monthOffset + 1, 0);
    }
    const query = searchQuery.trim().toLocaleLowerCase();
    const totals = new Map<string, number>();
    const expenseTodayKey = (() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; })();
    data.expenses.forEach(expense => {
      const matchesQuery = !query || [expense.category, expense.notes, expense.subcategory, expense.paymentMode]
        .some(value => value?.toLocaleLowerCase().includes(query));
      const matchesCategory = categoryFilter === 'all' || expense.category === categoryFilter;
      if (matchesQuery && matchesCategory && expense.date <= expenseTodayKey) totals.set(expense.date, (totals.get(expense.date) || 0) + expense.amount);
    });
    const points: { date: string; label: string; fullLabel: string; amount: number }[] = [];
    for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
      const key = format(cursor, 'yyyy-MM-dd');
      points.push({
        date: key,
        label: graphPeriod.includes('week') ? format(cursor, 'EEE') : format(cursor, 'd'),
        fullLabel: format(cursor, 'EEE, d MMM yyyy'),
        amount: totals.get(key) || 0,
      });
    }
    const elapsedDays = graphPeriod === 'this-week'
      ? Math.min(7, Math.floor((today.getTime() - start.getTime()) / 86400000) + 1)
      : graphPeriod === 'this-month' ? today.getDate() : points.length;
    const total = points.reduce((sum, point) => sum + point.amount, 0);
    const highest = points.reduce((best, point) => point.amount > best.amount ? point : best, points[0]);
    return {
      points,
      total,
      elapsedDays,
      periodLabel: graphPeriod === 'this-week' ? 'This week so far' : graphPeriod === 'last-week' ? 'Last week' : graphPeriod === 'this-month' ? 'This month so far' : 'Last month',
      average: elapsedDays > 0 ? total / elapsedDays : 0,
      highest,
      rangeLabel: `${format(start, 'd MMM')} – ${format(end, 'd MMM yyyy')}`,
    };
  }, [data.expenses, graphPeriod, searchQuery, categoryFilter]);

  const handleEdit = (entryId: string) => {
    setEditingEntry(entryId);
    setIsFormOpen(true);
  };

  const handleDelete = async (entryId: string) => {
    const deleted = await deleteExpense(entryId);
    if (deleted) {
      toast({
        title: "Expense Deleted",
        description: "Expense entry has been successfully deleted."
      });
    }
  };

  // Target categories: budget categories first (exact name, so the budget
  // mapping picks the expense up), then existing categories, then defaults.
  const moveCategoryOptions = useMemo(() => {
    const budgetCats = [...new Set(data.budgets
      .filter((b) => !b.linked_type || b.linked_type === 'expenses')
      .map((b) => b.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const seen = new Set(budgetCats.map((c) => c.toLowerCase()));
    const rest = [...categories, 'Fruits', 'Vegetables', 'Groceries', 'Food', 'Petrol', 'Shopping', 'Bills', 'Travel', 'Health', 'Other']
      .filter((c) => { const k = c.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => a.localeCompare(b));
    return { budgetCats, rest };
  }, [data.budgets, categories]);

  const openMoveCategory = (entries: (typeof data.expenses)[number][]) => {
    if (entries.length === 0) return;
    setMoveEntries(entries);
    setMoveTarget('');
    setMoveCustom('');
    setMoveAllMatching(false);
  };

  // Same-category entries in the current filter (e.g. search "banana" +
  // Groceries) — offered as a bulk move from a single row.
  const matchingMoveEntries = moveEntries?.length === 1
    ? filteredExpenses.filter((e) => e.category === moveEntries[0].category)
    : [];
  const moveCount = moveAllMatching && matchingMoveEntries.length > 1
    ? matchingMoveEntries.length
    : (moveEntries?.length ?? 0);

  const handleMoveCategory = async () => {
    if (!moveEntries?.length || moveBusyRef.current) return;
    const target = (moveTarget === '__custom' ? moveCustom : moveTarget).trim();
    if (!target) {
      toast({ title: 'Choose a category', description: 'Select where these expenses should move.', variant: 'destructive' });
      return;
    }
    const entries = (moveAllMatching && matchingMoveEntries.length > 1 ? matchingMoveEntries : moveEntries)
      .filter((e) => e.category.toLowerCase() !== target.toLowerCase());
    if (entries.length === 0) {
      toast({ title: 'Already there', description: `These expenses are already in ${target}.` });
      setMoveEntries(null);
      return;
    }
    moveBusyRef.current = true;
    setMoveBusy(true);
    let moved = 0;
    try {
      for (const entry of entries) {
        // Pass every field: the update service writes all columns.
        const updated = await updateExpense(entry.id, {
          amount: entry.amount,
          date: entry.date,
          accountId: entry.accountId ?? null,
          category: target,
          subcategory: entry.subcategory || 'General',
          paymentMode: entry.paymentMode,
          notes: entry.notes,
          customCategory: '',
          goalId: entry.goalId ?? null,
          linkedNoteId: entry.linkedNoteId ?? null,
        });
        if (updated) moved += 1;
      }
    } finally {
      moveBusyRef.current = false;
      setMoveBusy(false);
    }
    if (moved > 0) {
      toast({
        title: `Moved to ${target}`,
        description: `${moved} ${moved === 1 ? 'expense' : 'expenses'} moved from ${entries[0].category}. Budget totals update automatically.`,
      });
      setMoveEntries(null);
    }
    if (moved < entries.length) {
      toast({ title: 'Some expenses were not moved', description: 'Please try again for the remaining expenses.', variant: 'destructive' });
    }
  };

  const handleViewReport = (_reportType: string) => {
    onViewReport?.();
  };

  if (isFinancialLoading) return <PageSkeleton label="transactions" />;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 p-4 pb-4 sm:p-6 sm:pb-6 animate-fade-in">
      <section className="overflow-hidden rounded-[24px] p-4 text-white shadow-lg" style={cardGradient}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t('expenses')}</h1>
                      </div>
          <Button data-tour="add-expense" className="h-11 shrink-0 rounded-full bg-rose-500 px-4 font-semibold text-white hover:bg-rose-400" onClick={() => setIsFormOpen(true)}>
            <Plus className="mr-1 h-4 w-4" /> Add expense
          </Button>
        </div>
        <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/60">Total spend · {scopeLabel}</p>
        <p className="mt-1 text-[28px] font-extrabold leading-tight tabular-nums">{formatCurrency(totalExpenses)}</p>
        <p className="mt-2 text-[13px] text-white/75">Avg/entry {formatCurrency(averageTransaction)} · {currentFilteredExpenses.length} {currentFilteredExpenses.length === 1 ? 'entry' : 'entries'} · Avg/month {formatCurrency(averagePerMonth)} · {monthsWithEntries} {monthsWithEntries === 1 ? 'month' : 'months'} with entries · Top {topCategory?.name || '—'}</p>
        {scheduledFilteredExpenses.length > 0 && <p className="mt-1 text-[12px] text-white/70">+ {scheduledFilteredExpenses.length} scheduled {scheduledFilteredExpenses.length === 1 ? 'entry' : 'entries'} ({formatCurrency(scheduledTotal)}) not included in total.</p>}
      </section>
      <RecurringSplit />
      <BulkAccountMap type="expense" />
      <div className="grid gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            id="transaction-search"
            aria-label="Search transactions"
            placeholder={t('search')}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="h-12 rounded-full pl-9 text-base"
          />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Select value={selectedMonth === 'all' || selectedYear === 'all' ? 'all' : `${selectedYear}-${selectedMonth.padStart(2, '0')}`} onValueChange={(value) => {
            if (value === 'all') { setSelectedYear('all'); setSelectedMonth('all'); }
            else { const [year, month] = value.split('-'); setSelectedYear(year); setSelectedMonth(String(Number(month))); }
            setSelectedWeek('all'); setSelectedDate('all');
          }}>
            <SelectTrigger aria-label="Filter by month" className="h-11 rounded-full px-3 text-[13px] font-semibold"><SelectValue placeholder="Month" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All months</SelectItem>
              {monthOptions.map((month) => <SelectItem key={month.value} value={month.value}>{month.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger aria-label="Filter by category" className="h-11 rounded-full px-3 text-[13px] font-semibold"><SelectValue placeholder="Category" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={accountFilter} onValueChange={setAccountFilter}>
            <SelectTrigger aria-label="Filter by account" className="h-11 rounded-full px-3 text-[13px] font-semibold"><SelectValue placeholder="Account" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accounts</SelectItem>
              {data.accounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}
              <SelectItem value="none">No account</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div>
      {/* Date Filters */}
      <details className="group [&[open]]:col-span-2">
        <summary className="flex h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Filter className="h-4 w-4" aria-hidden />
          Filter by date
        </summary>
      <Card className="mt-3 bg-gradient-card border-border shadow-card">
        <CardHeader>
          <CardTitle className="flex min-w-0 items-center gap-2 text-base font-semibold sm:text-lg">
            <Filter className="w-5 h-5" />
            Filter by Period
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {/* Year Filter */}
            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground">Year</label>
              <Select value={selectedYear} onValueChange={(value) => {
                setSelectedYear(value);
                setSelectedMonth('all');
                setSelectedWeek('all');
                setSelectedDate('all');
              }}>
                <SelectTrigger>
                  <SelectValue placeholder="Select year" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All years</SelectItem>
                  {availableYears.map(year => (
                    <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Month Filter */}
            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground">Month</label>
              <Select value={selectedMonth} onValueChange={(value) => {
                setSelectedMonth(value);
                setSelectedWeek('all');
                setSelectedDate('all');
              }}>
                <SelectTrigger>
                  <SelectValue placeholder="Select month" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All months</SelectItem>
                  {availableMonths.map(month => (
                    <SelectItem key={month.value} value={month.value}>{month.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Week Filter */}
            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground">Week</label>
              <Select value={selectedWeek} onValueChange={setSelectedWeek}>
                <SelectTrigger>
                  <SelectValue placeholder="Select week" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All weeks</SelectItem>
                  {availableWeeks.map(week => (
                    <SelectItem key={week.value} value={week.value}>{week.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Date Filter */}
            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground">Specific Date</label>
              <Select value={selectedDate} onValueChange={setSelectedDate}>
                <SelectTrigger>
                  <SelectValue placeholder="Select date" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All dates</SelectItem>
                  {availableDates.map(date => (
                    <SelectItem key={date} value={date}>
                      {formatDisplayDate(date)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>
      </details>

      </div>

      <Card className="relative overflow-hidden border-rose-200/70 bg-gradient-to-br from-white via-rose-50/70 to-white shadow-card dark:border-border dark:from-card dark:via-expense/5 dark:to-card">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-rose-500/10 blur-3xl" />
        <CardHeader className="relative space-y-3 px-4 pb-2 pt-4 sm:px-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base font-semibold sm:text-lg">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400"><TrendingDown className="h-4 w-4" /></span>
                Daily spending
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">{graphData.rangeLabel}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Total · {graphData.periodLabel}</p>
              <p className="text-xl font-bold tabular-nums text-foreground">{formatCurrency(graphData.total)}</p>
            </div>
          </div>
          <div className="grid min-w-0 grid-cols-4 gap-1 rounded-full bg-muted/70 p-1" role="group" aria-label="Daily spending period">
            {([
              ['this-week', 'This week'],
              ['last-week', 'Last week'],
              ['this-month', t('thisMonth')],
              ['last-month', 'Last month'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={graphPeriod === value}
                onClick={() => setGraphPeriod(value)}
                className={`h-10 min-w-0 truncate rounded-full px-1 text-[11px] font-medium transition-all sm:px-3 sm:text-sm ${graphPeriod === value ? 'bg-foreground text-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="relative px-3 pb-4 pt-1 sm:px-5">
          <div className="mb-2 grid grid-cols-2 gap-3 px-1 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Avg/day · {graphData.elapsedDays} {graphData.elapsedDays === 1 ? 'day' : 'days'}{graphPeriod.startsWith('this') ? ' so far' : ''} (excl. scheduled)</p>
              <p className="font-semibold tabular-nums text-foreground">{formatCurrency(graphData.average)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Highest day</p>
              <p className="font-semibold tabular-nums text-foreground">
                {graphData.highest?.amount ? `${formatCurrency(graphData.highest.amount)} · ${format(parseISO(graphData.highest.date), 'd MMM')}` : '—'}
              </p>
            </div>
          </div>
          <div className="h-56 w-full min-w-0 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart key={`${graphPeriod}-${graphData.total}-${graphData.points.map((point) => point.amount).join(',')}`} data={graphData.points} margin={{ top: 14, right: 8, left: 2, bottom: 2 }}>
                <defs>
                  <linearGradient id="expenseSpendingGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(0 84% 60%)" stopOpacity={0.38} />
                    <stop offset="55%" stopColor="hsl(0 84% 60%)" stopOpacity={0.14} />
                    <stop offset="100%" stopColor="hsl(0 84% 60%)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.45} vertical={false} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} interval={graphPeriod.includes('month') ? 4 : 0} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} dy={8} />
                <YAxis axisLine={false} tickLine={false} width={48} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }} tickFormatter={(value) => value >= 1000 ? `₹${Math.round(value / 1000)}k` : `₹${value}`} />
                <Tooltip content={<SpendingTooltip />} />
                {graphData.average > 0 && (
                  <ReferenceLine y={graphData.average} stroke="hsl(var(--muted-foreground))" strokeDasharray="5 5" strokeOpacity={0.55} label={{ value: 'Avg/day', position: 'insideTopRight', fill: 'hsl(var(--muted-foreground))', fontSize: 10 }} />
                )}
                <Area type="monotone" dataKey="amount" stroke="hsl(0 84% 60%)" strokeWidth={2.5} fill="url(#expenseSpendingGradient)" dot={graphPeriod.includes('week') ? { fill: 'hsl(0 84% 60%)', strokeWidth: 0, r: 3.5 } : false} activeDot={{ r: 6, fill: 'hsl(0 84% 60%)', stroke: 'white', strokeWidth: 2 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {graphData.total === 0 && <p className="pb-1 text-center text-sm text-muted-foreground">No expenses in this period.</p>}
        </CardContent>
      </Card>

      {/* Expense Entries List */}
      <Card className="overflow-hidden rounded-[24px] border-border/80 bg-card shadow-[0_18px_45px_-28px_rgba(0,0,0,0.45)]">
        <CardHeader className="border-b border-border/70 bg-[linear-gradient(135deg,rgba(244,63,94,0.10),transparent_55%)] px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-[17px] font-black tracking-tight text-foreground">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400"><CreditCard className="h-4 w-4" aria-hidden /></span>
                {searchQuery.trim() ? t('matchingExpenses') : t('expenses')}
              </CardTitle>
              <p className="mt-1 truncate pl-11 text-xs text-muted-foreground">
                {t('showing')} {visibleExpenses.length} {t('of')} {filteredExpenses.length} · {t('total')} {formatCurrency(totalExpenses)} ({scopeLabel}){scheduledFilteredExpenses.length ? ` · +${scheduledFilteredExpenses.length} scheduled not in total` : ''}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              {hasActiveFilters && filteredExpenses.length > 0 && (
                <Button variant="outline" className="h-10 shrink-0 rounded-full px-3 text-[13px] font-bold" onClick={() => openMoveCategory(filteredExpenses)}>
                  <ArrowRightLeft className="mr-1.5 h-4 w-4" aria-hidden />
                  Move category
                </Button>
              )}
              <Button variant="outline" className="h-10 shrink-0 rounded-full px-3 text-[13px] font-bold" onClick={() => handleViewReport('recent')}>
                <BarChart3 className="mr-1.5 h-4 w-4" aria-hidden />
                Report
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredExpenses.length > 0 ? (
            <div aria-label="All expenses">
              {visibleGroups.map((group) => (
                <section key={group.key} aria-label={group.label}>
                  <h3 className="sticky top-0 z-10 border-b border-border/50 bg-muted/70 px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-muted-foreground backdrop-blur sm:px-5">{group.label}</h3>
                  <ul className="divide-y divide-border/60">
                  {group.entries.map((entry) => {
                const title = entry.notes?.trim() || categoryDisplay(entry.category, entry.subcategory).label;
                const accountName = entry.accountId
                  ? data.accounts.find((a) => a.id === entry.accountId)?.name
                  : undefined;
                const categoryInfo = categoryDisplay(entry.category, entry.subcategory);
                const metadata = [
                  entry.date > todayKey ? 'Scheduled — not in totals' : '',
                  entry.notes?.trim() ? `${categoryInfo.label} · ${categoryInfo.detail}` : categoryInfo.detail,
                  shortPaymentMode(entry.paymentMode),
                  accountName || '',
                ].filter(Boolean).join(' · ');
                // Queued offline create/update (temp id or queued target):
                // clock until sync removes the op / replaces the temp id.
                const isPendingSync = isTempId(entry.id) || pendingExpenseIds.has(entry.id);
                // Recurring auto-expenses carry the rule name in notes
                // (e.g. Netflix), so show its brand instead of the
                // generic category emoji. Linked reminder title is a
                // fallback when notes were edited.
                // Brand logo only when the category is that brand's kind
                // (Vi recharge, Netflix OTT). Otherwise subcategory icon
                // first: Hero Honda Bike Service, Amazon Mobile Recharge.
                const brandCandidate = findSubscriptionBrand(title)
                  || findSubscriptionBrand(entry.subcategory)
                  || (entry.linkedNoteId ? findSubscriptionBrand(reminderTitles[entry.linkedNoteId]) : undefined);
                const expenseBrand = brandCandidate && brandMatchesExpenseCategory(brandCandidate, `${entry.category} ${entry.subcategory || ''}`)
                  ? brandCandidate
                  : undefined;
                return (
                  <li
                    key={entry.id}
                    className="grid grid-cols-[44px_minmax(0,1fr)_92px_44px] items-center gap-2.5 px-3 py-3 transition-colors hover:bg-muted/40 sm:grid-cols-[48px_minmax(0,1fr)_112px_44px] sm:gap-3 sm:px-5"
                  >
                    {expenseBrand ? (
                      <SubscriptionBrandIcon brand={expenseBrand} className="h-11 w-11 rounded-2xl sm:h-12 sm:w-12" />
                    ) : (
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-[20px] leading-none shadow-sm ring-1 dark:bg-zinc-100 sm:h-12 sm:w-12 ${categoryTone(entry.category)}`}
                        aria-hidden
                      >
                        <CategoryIcon icon={categoryDisplay(entry.category, entry.subcategory).icon} color={categoryDisplay(entry.category, entry.subcategory).color} label={entry.subcategory ? `${entry.subcategory} | ${title} | ${entry.category}` : `${title} | ${entry.category}`} className="h-11 w-11" />
                      </span>
                    )}
                    <button
                      type="button"
                      className="min-w-0 text-left"
                      onClick={() => setViewingEntry(entry)}
                      aria-label={`View details for ${title}${isPendingSync ? ' (saved in phone, will sync when online)' : ''}`}
                    >
                      <p className="flex min-w-0 items-center gap-1.5 text-[15px] font-bold text-foreground">
                        <span className="truncate">{title}</span>
                        {isPendingSync && (
                          <span title="Saved in phone · will sync when online" className="shrink-0">
                            <Clock className="h-3.5 w-3.5 text-amber-500" aria-hidden />
                            <span className="sr-only">Saved in phone, will sync when online</span>
                          </span>
                        )}
                      </p>
                      {metadata && <p className="mt-0.5 truncate text-xs text-muted-foreground">{metadata}</p>}
                      {entry.linkedNoteId && (
                        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                          <Bell className="h-3 w-3 shrink-0" aria-hidden />
                          <span className="truncate">{reminderTitles[entry.linkedNoteId] || 'Linked reminder'}</span>
                        </p>
                      )}
                    </button>
                    <div className="w-[92px] shrink-0 text-right sm:w-[112px]">
                      <p className="whitespace-nowrap text-[14px] font-extrabold tabular-nums text-rose-600 dark:text-rose-400 sm:text-[15px]">
                        −₹{entry.amount.toLocaleString('en-IN')}
                      </p>
                      <p className="mt-0.5 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">
                        {formatDisplayDate(entry.date)}
                      </p>
                    </div>
                    <EditDeleteMenu
                      onView={() => setViewingEntry(entry)}
                      onEdit={() => handleEdit(entry.id)}
                      onMoveCategory={() => openMoveCategory([entry])}
                      onDelete={() => handleDelete(entry.id)}
                      itemName="expense entry"
                      deleteTitle="Delete this expense?"
                      deleteDescription={`“${title}” · ₹${entry.amount.toLocaleString('en-IN')} · ${formatDisplayDate(entry.date)} · ${entry.category}. This cannot be undone.`}
                    />
                  </li>
                );
                  })}
                  </ul>
                </section>
              ))}
              <div className="flex flex-col items-center gap-1 border-t border-border/60 px-4 py-3">
                <p className="text-xs text-muted-foreground">{t('showing')} {visibleExpenses.length} {t('of')} {filteredExpenses.length} {t('expenses')}</p>
                {visibleCount < filteredExpenses.length && (
                  <Button variant="outline" className="h-11 rounded-full px-5 font-bold" onClick={() => setVisibleCount((count) => count + 20)}>
                    <ChevronDown className="mr-1.5 h-4 w-4" aria-hidden /> {t('showMore')} 20
                  </Button>
                )}
              </div>
            </div>
          ) : data.expenses.length ? (
            <div className="px-4 py-12 text-center text-muted-foreground">
              <Search className="mx-auto mb-4 h-8 w-8" aria-hidden />
              <h3 className="font-medium text-foreground">No matching expenses</h3>
              <p className="mt-1 text-sm">Try another search or clear a filter.</p>
              <Button variant="ghost" className="mt-2" onClick={() => {
                setSearchQuery('');
                setCategoryFilter('all');
                setAccountFilter('all');
                setSelectedDate('all');
                setSelectedWeek('all');
                setSelectedMonth(String(new Date().getMonth() + 1));
                setSelectedYear(String(new Date().getFullYear()));
              }}>Clear filters</Button>
            </div>
          ) : (
            <div className="px-4 py-12 text-center text-muted-foreground">
              <CreditCard className="mx-auto mb-4 h-16 w-16 opacity-50" aria-hidden />
              <h3 className="mb-2 text-lg font-medium">No Expenses</h3>
              <p className="mb-4 text-sm">Add your first expense to start tracking.</p>
              <Button onClick={() => setIsFormOpen(true)} className="h-12 bg-gradient-expense px-6 text-base">
                <Plus className="mr-2 h-4 w-4" aria-hidden />
                Add First Expense
              </Button>
            </div>
          )}
        </CardContent>
      </Card>


      {showBackToTop && (
        <Button type="button" aria-label="Back to top" className="fixed bottom-24 left-4 z-40 h-11 rounded-full px-4 shadow-lg" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <ArrowUp className="mr-1.5 h-4 w-4" aria-hidden /> Top
        </Button>
      )}

      <EntryDetailsDialog
        title={viewingEntry ? (viewingEntry.notes?.trim() || viewingEntry.category) : null}
        amount={viewingEntry ? `₹${viewingEntry.amount.toLocaleString('en-IN')}` : undefined}
        rows={viewingEntry ? [
          { label: 'Amount', value: `₹${viewingEntry.amount.toLocaleString('en-IN')}` },
          { label: 'Date', value: formatDisplayDate(viewingEntry.date) },
          { label: 'Category', value: categoryDisplay(viewingEntry.category, viewingEntry.subcategory).detail },
          { label: 'Subcategory', value: categoryDisplay(viewingEntry.category, viewingEntry.subcategory).label },
          { label: 'Custom category', value: viewingEntry.customCategory || '' },
          { label: 'Payment mode', value: viewingEntry.paymentMode },
          { label: 'Account', value: (() => { const account = data.accounts.find((item) => item.id === viewingEntry.accountId); return account ? `${account.name}${account.bankName ? ` · ${account.bankName}` : ''}${account.lastFour ? ` · ••${account.lastFour}` : ''}` : ''; })() },
          { label: 'Notes', value: viewingEntry.notes?.trim() || '' },
          { label: 'Linked goal', value: linkedGoalSummary(data, viewingEntry) },
          { label: 'Linked reminder', value: viewingEntry.linkedNoteId ? (reminderTitles[viewingEntry.linkedNoteId] || 'Linked reminder') : '' },
        ] : []}
        onClose={() => setViewingEntry(null)}
        onEdit={viewingEntry ? () => { const id = viewingEntry.id; setViewingEntry(null); handleEdit(id); } : undefined}
      />

      <AdBanner placement="expenses" />
      <AIInsightsCard title="AI tips to reduce expenses" focus="expenses" autoGenerate isDataLoading={isFinancialLoading} />
      
      <Dialog open={!!moveEntries} onOpenChange={(open) => { if (!open && !moveBusyRef.current) setMoveEntries(null); }}>
        <DialogContent className="bg-background border-border">
          <DialogHeader>
            <DialogTitle>Move category</DialogTitle>
            <div className="text-sm text-muted-foreground">
              {moveEntries?.length === 1
                ? <>{moveEntries[0].notes?.trim() || moveEntries[0].category} · ₹{moveEntries[0].amount.toLocaleString('en-IN')} · now in <b>{moveEntries[0].category}</b></>
                : <>{moveEntries?.length ?? 0} matching expenses</>}
            </div>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Move to</Label>
              <Select value={moveTarget} onValueChange={setMoveTarget}>
                <SelectTrigger className="h-12 text-base" aria-label="Move to category">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent className="bg-background border-border z-50">
                  {moveCategoryOptions.budgetCats.map((category) => (
                    <SelectItem key={`budget-${category}`} value={category}>{categoryEmoji(category)} {category} · Budget</SelectItem>
                  ))}
                  {moveCategoryOptions.rest.map((category) => (
                    <SelectItem key={category} value={category}>{categoryEmoji(category)} {category}</SelectItem>
                  ))}
                  <SelectItem value="__custom">✏️ Custom category…</SelectItem>
                </SelectContent>
              </Select>
              {moveTarget === '__custom' && (
                <Input
                  aria-label="Custom category name"
                  placeholder="Category name, e.g. Fruits"
                  value={moveCustom}
                  onChange={(event) => setMoveCustom(event.target.value)}
                  className="h-12 text-base"
                />
              )}
            </div>
            {matchingMoveEntries.length > 1 && (
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm">
                <Checkbox
                  checked={moveAllMatching}
                  onCheckedChange={(checked) => setMoveAllMatching(!!checked)}
                />
                <span>Move all {matchingMoveEntries.length} matching {moveEntries?.[0].category} expenses shown now</span>
              </label>
            )}
            <p className="text-xs text-muted-foreground">
              Example: search “banana”, filter Groceries, then move all matching to Fruits — the Groceries budget goes down and the Fruits budget goes up.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" className="h-12 flex-1" disabled={moveBusy} onClick={() => setMoveEntries(null)}>Cancel</Button>
              <Button className="h-12 flex-1 text-base" disabled={moveBusy} aria-busy={moveBusy} onClick={handleMoveCategory}>
                {moveBusy
                  ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />Moving…</>
                  : `Move ${moveCount} ${moveCount === 1 ? 'expense' : 'expenses'}`}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ExpenseForm 
        open={isFormOpen} 
        onClose={() => {
          setIsFormOpen(false);
          window.setTimeout(() => setEditingEntry(null), 300);
        }}
        editingId={editingEntry}
      />
    </div>
  );
};
