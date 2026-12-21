import React, { useState, useMemo } from 'react';
import { useCardGradient } from '@/lib/cardColors';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, AreaChart, Area, CartesianGrid, Tooltip, Cell, ReferenceLine } from 'recharts';
import { Plus, TrendingUp, Calendar, DollarSign, Tag, BarChart3, WalletCards, Sparkles, Calculator, ArrowUpRight, Clock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useFinancial } from '@/contexts/FinancialContext';
import { BulkAccountMap } from '@/components/ui/bulk-account-map';
import { PageSkeleton } from '@/components/layout/PageSkeleton';
import { IncomeForm } from '@/components/forms/IncomeForm';
import { AIInsightsCard } from '@/components/ai/AIInsights';
import { EditDeleteMenu } from '@/components/ui/edit-delete-menu';
import { EntryDetailsDialog } from '@/components/ui/entry-details-dialog';
import { useToast } from '@/hooks/use-toast';
import { formatCompactDisplayDate, formatDisplayDate } from '@/lib/dateFormat';
import { stripPropertyMarkers } from '@/lib/realEstateDetails';
import { isTempId, usePendingEntryIds } from '@/lib/offlineQueue';

// Trade-style tooltip for bar chart
const BarChartTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-card/95 backdrop-blur-sm border border-border rounded-lg p-3 shadow-xl">
        <p className="text-sm font-semibold text-foreground mb-1">{label}</p>
        <p className="text-lg font-bold text-income">₹{payload[0].value.toLocaleString()}</p>
      </div>
    );
  }
  return null;
};

// Trade-style tooltip for growth chart
const GrowthChartTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-card/95 backdrop-blur-sm border border-border rounded-lg p-3 shadow-xl">
        <p className="text-xs text-muted-foreground mb-1">{label}</p>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-income" />
          <span className="text-lg font-bold text-income">₹{payload[0].value.toLocaleString()}</span>
        </div>
      </div>
    );
  }
  return null;
};

// Category colors for bar chart
const CATEGORY_COLORS = [
  'hsl(142 76% 36%)',  // Green
  'hsl(142 71% 45%)',  // Light green
  'hsl(160 84% 39%)',  // Teal
  'hsl(172 66% 50%)',  // Cyan
  'hsl(187 92% 35%)',  // Ocean
  'hsl(199 89% 48%)',  // Blue
];

const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
}).format(amount);

export const Income = ({ onViewReport }: { onViewReport?: () => void }) => {
  const { data, isLoading: isFinancialLoading } = useFinancial();
  const pendingIncomeIds = usePendingEntryIds('income');
  const cardGradient = useCardGradient('income');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [viewingEntry, setViewingEntry] = useState<(typeof data.income)[number] | null>(null);
  const [timePeriod, setTimePeriod] = useState<'7d' | '30d' | '3m'>('30d');
  
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  // Future-dated entries are scheduled: shown in history, excluded from totals.
  const currentIncome = data.income.filter(entry => entry.date <= todayKey);
  const scheduledIncome = data.income.filter(entry => entry.date > todayKey);
  const scheduledTotal = scheduledIncome.reduce((sum, entry) => sum + entry.amount, 0);
  const totalIncome = currentIncome.reduce((sum, entry) => sum + entry.amount, 0);
  const monthKey = todayKey.slice(0, 7);
  const monthLabel = today.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const thisMonthEntries = currentIncome.filter(entry => entry.date?.startsWith(monthKey));
  const thisMonthIncome = thisMonthEntries.reduce((sum, entry) => sum + entry.amount, 0);
  const averageEntry = currentIncome.length ? totalIncome / currentIncome.length : 0;
  const [editingEntry, setEditingEntry] = useState<string | null>(null);
  const { deleteIncome } = useFinancial();
  const { toast } = useToast();

  // Generate category data from actual income entries
  const categoryData = useMemo(() => {
    const categories = currentIncome.reduce((acc, entry) => {
      const category = entry.category;
      acc[category] = (acc[category] || 0) + entry.amount;
      return acc;
    }, {} as Record<string, number>);

    return Object.entries(categories)
      .map(([category, amount]) => ({
        category,
        amount,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [currentIncome]);
  const topCategory = categoryData[0];
  // Donut: top 5 + Other (when needed) so shares cover 100% of all-time income.
  const donutData = categoryData.length > 6
    ? [...categoryData.slice(0, 5), { category: 'Other', amount: categoryData.slice(5).reduce((sum, entry) => sum + entry.amount, 0) }]
    : categoryData;
  // Integer % by largest remainder, so displayed shares sum to exactly 100.
  const donutPercentages = (() => {
    if (!totalIncome) return donutData.map(() => 0);
    const exact = donutData.map(entry => entry.amount / totalIncome * 100);
    const floored = exact.map(value => Math.floor(value));
    let remainder = 100 - floored.reduce((sum, value) => sum + value, 0);
    const order = exact.map((value, index) => ({ index, fraction: value - Math.floor(value) })).sort((a, b) => b.fraction - a.fraction);
    for (const item of order) { if (remainder <= 0) break; floored[item.index] += 1; remainder -= 1; }
    return floored;
  })();
  const sortedIncome = useMemo(
    () => [...data.income].sort((a, b) => b.date.localeCompare(a.date)),
    [data.income]
  );

  // Generate growth data based on daily income with time period filter
  const growthData = useMemo(() => {
    const now = new Date();
    let startDate: Date;
    
    switch (timePeriod) {
      case '7d':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case '30d':
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      case '3m':
        startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
        break;
    }

    // Group income by date
    const dailyIncome: Record<string, number> = {};
    currentIncome.forEach(entry => {
      const entryDate = new Date(entry.date);
      if (entryDate >= startDate && entry.date <= todayKey) {
        const dateKey = entry.date;
        dailyIncome[dateKey] = (dailyIncome[dateKey] || 0) + entry.amount;
      }
    });

    // Create cumulative growth data
    const sortedDates = Object.keys(dailyIncome).sort();
    let cumulative = 0;
    
    return sortedDates.map(date => {
      cumulative += dailyIncome[date];
      return {
        date,
        displayDate: formatCompactDisplayDate(date),
        amount: cumulative,
        daily: dailyIncome[date]
      };
    });
  }, [currentIncome, timePeriod, todayKey]);

  const monthlyData = useMemo(() => {
    const months: { label: string; amount: number }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({
        label: d.toLocaleDateString('en-IN', { month: 'short' }),
        amount: currentIncome.filter((e) => e.date.startsWith(key)).reduce((sum, e) => sum + e.amount, 0),
      });
    }
    return months;
  }, [currentIncome]);
  const bestMonth = monthlyData.reduce((best, m) => (m.amount > best.amount ? m : best), monthlyData[0] || { label: '—', amount: 0 });
  // Compare complete months only: current month is partial, so including it
  // made "income up/down %" wrong. Last 3 complete vs previous 3 complete.
  const completeMonths = useMemo(() => {
    const months: number[] = [];
    for (let i = 6; i >= 1; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push(currentIncome.filter((e) => e.date.startsWith(key)).reduce((sum, e) => sum + e.amount, 0));
    }
    return months;
  }, [currentIncome]);
  const firstHalf = completeMonths.slice(0, 3).reduce((sum, amount) => sum + amount, 0);
  const secondHalf = completeMonths.slice(3).reduce((sum, amount) => sum + amount, 0);
  const growthPct = firstHalf > 0 ? Math.round(((secondHalf - firstHalf) / firstHalf) * 100) : null;
  const avgMonth = monthlyData.length ? monthlyData.reduce((sum, m) => sum + m.amount, 0) / monthlyData.length : 0;
  const maxMonth = Math.max(1, ...monthlyData.map((m) => m.amount));
  const donutColors = ['#059669', '#f59e0b', '#3b82f6', '#8b5cf6', '#ec4899', '#64748b'];
  let donutOffset = 0;

  const handleEdit = (entryId: string) => {
    setEditingEntry(entryId);
    setIsFormOpen(true);
  };

  const handleDelete = async (entryId: string) => {
    const deleted = await deleteIncome(entryId);
    if (deleted) {
      toast({
        title: "Income Deleted",
        description: "Income entry has been successfully deleted."
      });
    }
  };

  if (isFinancialLoading) return <PageSkeleton label="income" />;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 p-4 pb-8 animate-fade-in sm:p-6">
      <section className="overflow-hidden rounded-[24px] p-5 text-white shadow-lg" style={cardGradient}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Income</h1>
            <p className="mt-0.5 text-sm text-white/70">Money coming in, by source</p>
          </div>
          <Button data-tour="add-income" className="h-11 shrink-0 rounded-full bg-emerald-500 px-4 font-semibold text-white hover:bg-emerald-400" onClick={() => setIsFormOpen(true)}>
            <Plus className="mr-1 h-4 w-4" /> Add Income
          </Button>
        </div>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-white/60">This month · {monthLabel} so far · {thisMonthEntries.length} {thisMonthEntries.length === 1 ? 'entry' : 'entries'}</p>
        <p className="mt-1 text-4xl font-extrabold tabular-nums">{formatCurrency(thisMonthIncome)}</p>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-white/10 px-2 py-3"><p className="text-xs text-white/70">All-time total</p><p className="mt-0.5 truncate text-sm font-bold tabular-nums">{formatCurrency(totalIncome)}</p></div>
          <div className="rounded-2xl bg-white/10 px-2 py-3"><p className="text-xs text-white/70">Avg/entry · {currentIncome.length} {currentIncome.length === 1 ? 'entry' : 'entries'}</p><p className="mt-0.5 truncate text-sm font-bold tabular-nums">{formatCurrency(averageEntry)}</p></div>
          <div className="rounded-2xl bg-white/10 px-2 py-3"><p className="text-xs text-white/70">Top source (all-time)</p><p className="mt-0.5 truncate text-sm font-bold">{topCategory?.category || '—'}</p></div>
        </div>
        {scheduledIncome.length > 0 && <p className="mt-2 text-[12px] text-white/70">+ {scheduledIncome.length} scheduled {scheduledIncome.length === 1 ? 'entry' : 'entries'} ({formatCurrency(scheduledTotal)}) not included in totals.</p>}
      </section>

      <BulkAccountMap type="income" />

      {/* Smart insight */}
      <section className="overflow-hidden rounded-[24px] p-4 text-white shadow-lg" style={cardGradient}>
        <p className="text-[11px] font-semibold uppercase tracking-wider opacity-70">Income insight</p>
        <p className="mt-1 text-lg font-extrabold">
          {growthPct === null
            ? (secondHalf > 0 ? 'Income started in the last 3 months' : 'Add income to see growth')
            : growthPct >= 0 ? `Income up ${growthPct}% (last 3 complete months vs previous 3)` : `Income down ${Math.abs(growthPct)}% (last 3 complete months vs previous 3)`}
        </p>
        <svg viewBox="0 0 300 50" className="mt-2 w-full" aria-hidden>
          <polyline fill="none" stroke="#34d399" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
            points={monthlyData.map((m, i) => `${i * 60},${44 - (m.amount / maxMonth) * 36}`).join(' ')} />
        </svg>
        <p className="text-[13px] opacity-85">
          Avg/month {formatCurrency(avgMonth)} · last 6 months incl. this month so far · Best month {bestMonth.label} {formatCurrency(bestMonth.amount)}
          {topCategory ? ` · ${topCategory.category} is ${totalIncome ? Math.round((topCategory.amount / totalIncome) * 100) : 0}% of all-time income` : ''}
        </p>
      </section>

      {/* Growth bars + category donut */}
      <div className="grid gap-3 xl:grid-cols-2">
        <Card className="rounded-[24px] border-border/70 bg-card shadow-sm">
          <CardContent className="p-4">
            <h2 className="text-[17px] font-bold">Income growth</h2>
            <p className="text-xs text-muted-foreground">Monthly total · last 6 months incl. this month so far · best month in gold</p>
            <div className={`mt-4 flex items-end gap-2 ${totalIncome ? "h-36" : "h-16"}`}>
              {monthlyData.map((m, i) => (
                <div key={`${m.label}-${i}`} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-[10px] font-bold tabular-nums">{m.amount ? formatCurrency(m.amount) : ''}</span>
                  <div className="w-full rounded-t-xl transition-all duration-700"
                    style={{ height: `${Math.max(4, (m.amount / maxMonth) * 96)}px`, transitionDelay: `${i * 70}ms`,
                      background: m === bestMonth ? 'linear-gradient(180deg,#fbbf24,#f59e0b)' : 'linear-gradient(180deg,#34d399,#059669)' }} />
                  <span className="text-[11px] text-muted-foreground">{m.label}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-[24px] border-border/70 bg-card shadow-sm">
          <CardContent className="p-4">
            <h2 className="text-[17px] font-bold">Income by category</h2>
            <p className="text-xs text-muted-foreground">All-time · {categoryData.length} categories{categoryData.length > 6 ? ' · smaller ones grouped as Other' : ''} · shares sum to 100%</p>
            {categoryData.length ? (
              <div className="mt-3 flex items-center gap-4">
                <svg viewBox="0 0 120 120" className="h-32 w-32 shrink-0 -rotate-90" aria-hidden>
                  <circle cx="60" cy="60" r="46" fill="none" stroke="hsl(var(--muted))" strokeWidth="16" />
                  {donutData.map((entry, i) => {
                    const fraction = totalIncome ? entry.amount / totalIncome : 0;
                    const dash = fraction * 289;
                    const offset = -donutOffset;
                    donutOffset += dash;
                    return <circle key={entry.category} cx="60" cy="60" r="46" fill="none"
                      stroke={donutColors[i % donutColors.length]} strokeWidth="16" strokeLinecap="round"
                      strokeDasharray={`${Math.max(0, dash - 3)} 289`} strokeDashoffset={offset}
                      className="transition-all duration-700" />;
                  })}
                </svg>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-sm text-muted-foreground">All-time total <span className="font-extrabold text-foreground">{formatCurrency(totalIncome)}</span></p>
                  {donutData.map((entry, i) => (
                    <p key={entry.category} className="flex items-center gap-2 truncate text-sm">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: donutColors[i % donutColors.length] }} />
                      <span className="min-w-0 flex-1 truncate">{entry.category}</span>
                      <b className="tabular-nums">{formatCurrency(entry.amount)}</b>
                      <span className="text-muted-foreground">{donutPercentages[i] ?? 0}%</span>
                    </p>
                  ))}
                </div>
              </div>
            ) : <p className="mt-4 text-sm text-muted-foreground">Add income entries to see categories.</p>}
          </CardContent>
        </Card>
      </div>

      {/* Income Entries List */}
      <Card className="rounded-[24px] border-border/70 bg-card shadow-sm">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2 text-base font-semibold sm:text-lg">
            <DollarSign className="w-5 h-5" />
            Income history <Badge variant="secondary">{currentIncome.length} {currentIncome.length === 1 ? 'entry' : 'entries'}{scheduledIncome.length ? ` · ${scheduledIncome.length} scheduled` : ''}</Badge>
          </CardTitle>
          <Button variant="outline" className="h-11" onClick={onViewReport}>
            <BarChart3 className="w-4 h-4 mr-2" />
            View Report
          </Button>
        </CardHeader>
        <CardContent>
          {data.income.length > 0 ? (
            <div className="max-h-[1000px] space-y-3 overflow-y-auto overscroll-contain pr-2" aria-label="Income history; scroll to view more">
              {sortedIncome.map((entry) => {
                const isPendingSync = isTempId(entry.id) || pendingIncomeIds.has(entry.id);
                return (
                <div 
                  key={entry.id} 
                  className="flex min-h-[76px] items-center justify-between gap-3 rounded-xl border border-border/50 bg-background/50 p-3 transition-all duration-200 hover:shadow-card sm:p-4"
                >
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setViewingEntry(entry)} aria-label={`View details for ${stripPropertyMarkers(entry.notes) || entry.category}${isPendingSync ? ' (saved in phone, will sync when online)' : ''}`}>
                    <p className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                      <span className="break-words">{stripPropertyMarkers(entry.notes) || entry.category}</span>
                      {isPendingSync && (
                        <span title="Saved in phone · will sync when online" className="shrink-0">
                          <Clock className="h-3.5 w-3.5 text-amber-500" aria-hidden />
                          <span className="sr-only">Saved in phone, will sync when online</span>
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 break-words text-xs leading-5 text-muted-foreground">
                      {entry.date > todayKey ? 'Scheduled — not in totals · ' : ''}{entry.category} · {entry.paymentMode}{entry.accountId ? ` · ${data.accounts.find((a) => a.id === entry.accountId)?.name || 'Account'}` : ''} · {formatDisplayDate(entry.date)}
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <p className="font-semibold tabular-nums text-foreground">₹{entry.amount.toLocaleString('en-IN')}</p>
                    <EditDeleteMenu
                      onView={() => setViewingEntry(entry)}
                      onEdit={() => handleEdit(entry.id)}
                      onDelete={() => handleDelete(entry.id)}
                      itemName="income entry"
                      deleteTitle="Delete Income Entry"
                      deleteDescription="Are you sure you want to delete this income entry? This action cannot be undone."
                    />
                  </div>
                </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-muted-foreground">
              <DollarSign className="w-16 h-16 mx-auto mb-4 opacity-50" />
              <h3 className="text-lg font-medium mb-2">No Income Entries</h3>
              <p className="text-sm mb-4">Add your first income entry.</p>
              <Button onClick={() => setIsFormOpen(true)} className="h-12 bg-gradient-income px-6 text-base">
                <Plus className="w-4 h-4 mr-2" />
                Add First Income
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      

      <EntryDetailsDialog
        title={viewingEntry ? (stripPropertyMarkers(viewingEntry.notes) || viewingEntry.category) : null}
        amount={viewingEntry ? `₹${viewingEntry.amount.toLocaleString('en-IN')}` : undefined}
        rows={viewingEntry ? [
          { label: 'Amount', value: `₹${viewingEntry.amount.toLocaleString('en-IN')}` },
          { label: 'Date', value: formatDisplayDate(viewingEntry.date) },
          { label: 'Category', value: viewingEntry.category },
          { label: 'Custom category', value: viewingEntry.customCategory || '' },
          { label: 'Payment mode', value: viewingEntry.paymentMode },
          { label: 'Account', value: (() => { const account = data.accounts.find((item) => item.id === viewingEntry.accountId); return account ? `${account.name}${account.bankName ? ` · ${account.bankName}` : ''}${account.lastFour ? ` · ••${account.lastFour}` : ''}` : ''; })() },
          { label: 'Notes', value: stripPropertyMarkers(viewingEntry.notes) },
        ] : []}
        onClose={() => setViewingEntry(null)}
        onEdit={viewingEntry ? () => { const id = viewingEntry.id; setViewingEntry(null); handleEdit(id); } : undefined}
      />

      <AIInsightsCard title="AI income tips" focus="income" autoGenerate isDataLoading={isFinancialLoading} />
      <IncomeForm 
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
