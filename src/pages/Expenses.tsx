import React, { useState, useMemo, useEffect } from 'react';
import { useCardGradient } from '@/lib/cardColors';
import { XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid, AreaChart, Area, ReferenceLine } from 'recharts';
import { Plus, CreditCard, Calendar, TrendingDown, ShoppingBag, BarChart3, Filter, Search, ReceiptText, Calculator, Bell } from 'lucide-react';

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
import { BulkAccountMap } from '@/components/ui/bulk-account-map';
import { RecurringSplit } from '@/components/expenses/RecurringSplit';
import { PageSkeleton } from '@/components/layout/PageSkeleton';
import { ExpenseForm } from '@/components/forms/ExpenseForm';
import { AIInsightsCard } from '@/components/ai/AIInsights';
import { EditDeleteMenu } from '@/components/ui/edit-delete-menu';
import { EntryDetailsDialog } from '@/components/ui/entry-details-dialog';
import { useToast } from '@/hooks/use-toast';
import { format, startOfWeek, endOfWeek, startOfYear, endOfYear, isWithinInterval, parseISO } from 'date-fns';
import { formatDisplayDate } from '@/lib/dateFormat';
import { database } from '@/lib/database';

const categoryEmoji = (name: string) => {
  const n = name.toLowerCase();
  if (n.includes('rent') || n.includes('home') || n.includes('house')) return '🏠';
  if (n.includes('gym') || n.includes('fitness')) return '🏋️';
  if (n.includes('health') || n.includes('medical') || n.includes('hospital')) return '🏥';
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
  const { data, isLoading: isFinancialLoading } = useFinancial();
  const cardGradient = useCardGradient('expenses');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [viewingEntry, setViewingEntry] = useState<(typeof data.expenses)[number] | null>(null);
  const [editingEntry, setEditingEntry] = useState<string | null>(null);
  const { deleteExpense } = useFinancial();
  const { toast } = useToast();

  // Date filter states
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedWeek, setSelectedWeek] = useState<string>('all');
  const [selectedDate, setSelectedDate] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [graphPeriod, setGraphPeriod] = useState<'this-week' | 'last-week' | 'this-month' | 'last-month'>('this-week');
  const [reminderTitles, setReminderTitles] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    void database.notes.getAll().then((notes) => {
      if (!cancelled) setReminderTitles(Object.fromEntries(notes.map((note) => [note.id, note.title])));
    }).catch((error) => console.error('Could not load linked reminder labels:', error));
    return () => { cancelled = true; };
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

  // Filter expenses based on selected filters
  const filteredExpenses = useMemo(() => {
    let filtered = data.expenses;

    // Filter by specific date first
    if (selectedDate && selectedDate !== 'all') {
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
      const matchesQuery = !query || [expense.category, expense.notes, expense.subcategory, expense.paymentMode]
        .some((value) => value?.toLocaleLowerCase().includes(query));
      const matchesCategory = categoryFilter === 'all' || expense.category === categoryFilter;
      return matchesQuery && matchesCategory;
    });
  }, [data.expenses, selectedYear, selectedMonth, selectedWeek, selectedDate, availableWeeks, searchQuery, categoryFilter]);

  const totalExpenses = filteredExpenses.reduce((sum, entry) => sum + entry.amount, 0);
  const averageTransaction = filteredExpenses.length ? totalExpenses / filteredExpenses.length : 0;
  const hasActiveFilters = selectedYear !== 'all' || selectedMonth !== 'all' || selectedWeek !== 'all' || selectedDate !== 'all' || categoryFilter !== 'all' || !!searchQuery.trim();

  // Generate category data from filtered expense entries with percentages
  const categoryExpenses = useMemo(() => {
    const categories = filteredExpenses.reduce((acc, entry) => {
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
  }, [filteredExpenses]);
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
    data.expenses.forEach(expense => {
      const matchesQuery = !query || [expense.category, expense.notes, expense.subcategory, expense.paymentMode]
        .some(value => value?.toLocaleLowerCase().includes(query));
      const matchesCategory = categoryFilter === 'all' || expense.category === categoryFilter;
      if (matchesQuery && matchesCategory) totals.set(expense.date, (totals.get(expense.date) || 0) + expense.amount);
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

  const handleViewReport = (_reportType: string) => {
    onViewReport?.();
  };

  if (isFinancialLoading) return <PageSkeleton label="transactions" />;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 p-4 pb-28 sm:p-6 sm:pb-28 animate-fade-in">
      <section className="overflow-hidden rounded-[24px] p-4 text-white shadow-lg" style={cardGradient}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Expenses</h1>
                      </div>
          <Button className="h-11 shrink-0 rounded-full bg-rose-500 px-4 font-semibold text-white hover:bg-rose-400" onClick={() => setIsFormOpen(true)}>
            <Plus className="mr-1 h-4 w-4" /> Add expense
          </Button>
        </div>
        <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/60">Total spend</p>
        <p className="mt-1 text-[28px] font-extrabold leading-tight tabular-nums">{formatCurrency(totalExpenses)}</p>
        <p className="mt-2 text-[13px] text-white/75">{filteredExpenses.length} {filteredExpenses.length === 1 ? 'entry' : 'entries'} · Avg/entry {formatCurrency(averageTransaction)} · Top {topCategory?.name || '—'}</p>
      </section>
      <RecurringSplit />
      <BulkAccountMap type="expense" />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            id="transaction-search"
            aria-label="Search transactions"
            placeholder="Search expenses"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="h-12 rounded-full pl-9 text-base"
          />
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger aria-label="Filter by category" className="h-12 rounded-full text-base">
            <SelectValue placeholder="All categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
          </SelectContent>
        </Select>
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
              <p className="text-xs text-muted-foreground">Total</p>
              <p className="text-xl font-bold tabular-nums text-foreground">{formatCurrency(graphData.total)}</p>
            </div>
          </div>
          <div className="flex gap-1 overflow-x-auto rounded-full bg-muted/70 p-1" role="group" aria-label="Daily spending period">
            {([
              ['this-week', 'This week'],
              ['last-week', 'Last week'],
              ['this-month', 'This month'],
              ['last-month', 'Last month'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={graphPeriod === value}
                onClick={() => setGraphPeriod(value)}
                className={`h-10 flex-1 whitespace-nowrap rounded-full px-3 text-sm font-medium transition-all ${graphPeriod === value ? 'bg-foreground text-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="relative px-3 pb-4 pt-1 sm:px-5">
          <div className="mb-2 grid grid-cols-2 gap-3 px-1 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Average / day</p>
              <p className="font-semibold tabular-nums text-foreground">{formatCurrency(graphData.average)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Highest day</p>
              <p className="font-semibold tabular-nums text-foreground">
                {graphData.highest?.amount ? `${formatCurrency(graphData.highest.amount)} · ${format(parseISO(graphData.highest.date), 'd MMM')}` : '—'}
              </p>
            </div>
          </div>
          <div className="h-56 sm:h-64">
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
                  <ReferenceLine y={graphData.average} stroke="hsl(var(--muted-foreground))" strokeDasharray="5 5" strokeOpacity={0.55} label={{ value: 'Avg', position: 'insideTopRight', fill: 'hsl(var(--muted-foreground))', fontSize: 10 }} />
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
                {hasActiveFilters ? 'Matching expenses' : 'All expenses'}
              </CardTitle>
              <p className="mt-1 truncate pl-11 text-xs text-muted-foreground">
                {filteredExpenses.length} {filteredExpenses.length === 1 ? 'entry' : 'entries'} · {formatCurrency(totalExpenses)}
              </p>
            </div>
            <Button variant="outline" className="h-10 shrink-0 rounded-full px-3 text-[13px] font-bold" onClick={() => handleViewReport('recent')}>
              <BarChart3 className="mr-1.5 h-4 w-4" aria-hidden />
              Report
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredExpenses.length > 0 ? (
            <ul className="divide-y divide-border/60" aria-label="All expenses">
              {filteredExpenses.map((entry) => {
                const title = entry.notes?.trim() || entry.category;
                const accountName = entry.accountId
                  ? data.accounts.find((a) => a.id === entry.accountId)?.name
                  : undefined;
                const metadata = [
                  title !== entry.category ? entry.category : '',
                  shortPaymentMode(entry.paymentMode),
                  accountName || '',
                ].filter(Boolean).join(' · ');
                return (
                  <li
                    key={entry.id}
                    className="grid grid-cols-[44px_minmax(0,1fr)_92px_44px] items-center gap-2.5 px-3 py-3 transition-colors hover:bg-muted/40 sm:grid-cols-[48px_minmax(0,1fr)_112px_44px] sm:gap-3 sm:px-5"
                  >
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-[20px] leading-none shadow-sm ring-1 dark:bg-zinc-100 sm:h-12 sm:w-12 ${categoryTone(entry.category)}`}
                      aria-hidden
                    >
                      {categoryEmoji(entry.category)}
                    </span>
                    <button
                      type="button"
                      className="min-w-0 text-left"
                      onClick={() => setViewingEntry(entry)}
                      aria-label={`View details for ${title}`}
                    >
                      <p className="truncate text-[15px] font-bold text-foreground">{title}</p>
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
                      onDelete={() => handleDelete(entry.id)}
                      itemName="expense entry"
                      deleteTitle="Delete Expense Entry"
                      deleteDescription="Are you sure you want to delete this expense entry? This action cannot be undone."
                    />
                  </li>
                );
              })}
            </ul>
          ) : data.expenses.length ? (
            <div className="px-4 py-12 text-center text-muted-foreground">
              <Search className="mx-auto mb-4 h-8 w-8" aria-hidden />
              <h3 className="font-medium text-foreground">No matching expenses</h3>
              <p className="mt-1 text-sm">Try another search or clear a filter.</p>
              <Button variant="ghost" className="mt-2" onClick={() => {
                setSearchQuery('');
                setCategoryFilter('all');
                setSelectedDate('all');
                setSelectedWeek('all');
                setSelectedMonth('all');
                setSelectedYear('all');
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


      <EntryDetailsDialog
        title={viewingEntry ? (viewingEntry.notes?.trim() || viewingEntry.category) : null}
        amount={viewingEntry ? `₹${viewingEntry.amount.toLocaleString('en-IN')}` : undefined}
        rows={viewingEntry ? [
          { label: 'Amount', value: `₹${viewingEntry.amount.toLocaleString('en-IN')}` },
          { label: 'Date', value: formatDisplayDate(viewingEntry.date) },
          { label: 'Category', value: viewingEntry.category },
          { label: 'Subcategory', value: viewingEntry.subcategory || '' },
          { label: 'Custom category', value: viewingEntry.customCategory || '' },
          { label: 'Payment mode', value: viewingEntry.paymentMode },
          { label: 'Account', value: (() => { const account = data.accounts.find((item) => item.id === viewingEntry.accountId); return account ? `${account.name}${account.bankName ? ` · ${account.bankName}` : ''}${account.lastFour ? ` · ••${account.lastFour}` : ''}` : ''; })() },
          { label: 'Notes', value: viewingEntry.notes?.trim() || '' },
          { label: 'Linked goal', value: data.savings.find((goal) => goal.id === viewingEntry.goalId)?.name || '' },
          { label: 'Linked reminder', value: viewingEntry.linkedNoteId ? (reminderTitles[viewingEntry.linkedNoteId] || 'Linked reminder') : '' },
        ] : []}
        onClose={() => setViewingEntry(null)}
        onEdit={viewingEntry ? () => { const id = viewingEntry.id; setViewingEntry(null); handleEdit(id); } : undefined}
      />

      <AIInsightsCard title="AI tips to reduce expenses" focus="expenses" autoGenerate isDataLoading={isFinancialLoading} showLanguageSelector />
      
      <ExpenseForm 
        open={isFormOpen} 
        onClose={() => {
          setIsFormOpen(false);
          setEditingEntry(null);
        }}
        editingId={editingEntry}
      />
    </div>
  );
};
