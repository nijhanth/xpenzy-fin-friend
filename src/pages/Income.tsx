import React, { useState, useMemo } from 'react';
import { useCardGradient } from '@/lib/cardColors';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, AreaChart, Area, CartesianGrid, Tooltip, Cell, ReferenceLine } from 'recharts';
import { Plus, TrendingUp, Calendar, Tag, BarChart3, WalletCards, Sparkles, Calculator, ArrowUpRight, Clock, ChevronDown, Landmark } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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

// Bar labels share one sixth of a phone card, so ₹33,600 becomes ₹33.6k there.
const formatCompactCurrency = (amount: number) => {
  const abs = Math.abs(amount);
  if (abs >= 100000) return `₹${(amount / 100000).toFixed(abs >= 1000000 ? 0 : 1).replace(/\.0$/, '')}L`;
  if (abs >= 1000) return `₹${(amount / 1000).toFixed(abs >= 10000 ? 1 : 1).replace(/\.0$/, '')}k`;
  return formatCurrency(amount);
};

const sourceEmoji = (name: string) => {
  const n = name.toLowerCase();
  if (n.includes('salary') || n.includes('payroll')) return '💼';
  if (n.includes('freelance') || n.includes('client')) return '🧑‍💻';
  if (n.includes('business') || n.includes('shop')) return '🏪';
  if (n.includes('invest') || n.includes('dividend') || n.includes('interest') || n.includes('mutual') || n.includes('stock')) return '📈';
  if (n.includes('rent') || n.includes('property')) return '🏠';
  if (n.includes('gift')) return '🎁';
  if (n.includes('refund') || n.includes('cashback')) return '↩️';
  if (n.includes('bonus')) return '🎉';
  return '💰';
};
const sourceTone = (name: string) => {
  const tones = ['ring-emerald-500/30','ring-amber-500/30','ring-sky-500/30','ring-violet-500/30','ring-teal-500/30','ring-rose-500/30'];
  let hash = 0;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return tones[hash % tones.length];
};
const shortPaymentMode = (mode?: string) => mode === 'Bank Transfer' ? 'Bank' : mode === 'Net Banking' ? 'Net bank' : (mode || '');

export const Income = ({ onViewReport }: { onViewReport?: () => void }) => {
  const { data, isLoading: isFinancialLoading } = useFinancial();
  const pendingIncomeIds = usePendingEntryIds('income');
  const cardGradient = useCardGradient('income');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [viewingEntry, setViewingEntry] = useState<(typeof data.income)[number] | null>(null);
  const [timePeriod, setTimePeriod] = useState<'7d' | '30d' | '3m'>('30d');
  const [visibleCount, setVisibleCount] = useState(20);
  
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
  const visibleIncome = sortedIncome.slice(0, visibleCount);
  const visibleGroups = useMemo(() => {
    const groups = new Map<string, typeof visibleIncome>();
    visibleIncome.forEach((entry) => {
      const key = entry.date?.slice(0, 7) || 'unknown';
      groups.set(key, [...(groups.get(key) || []), entry]);
    });
    return [...groups.entries()].map(([key, entries]) => ({
      key,
      entries,
      label: key === 'unknown' ? 'Income' : new Date(`${key}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
      total: entries.filter((entry) => entry.date <= todayKey).reduce((sum, entry) => sum + entry.amount, 0),
    }));
  }, [visibleIncome, todayKey]);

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
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-3 overflow-x-clip p-3 pb-8 animate-fade-in sm:p-6">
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
        <div className="mt-4 grid min-w-0 grid-cols-3 gap-2 text-center">
          <div className="min-w-0 rounded-2xl bg-white/10 px-2 py-3"><p className="text-xs text-white/70">All-time total</p><p className="mt-0.5 truncate text-sm font-bold tabular-nums">{formatCurrency(totalIncome)}</p></div>
          <div className="min-w-0 rounded-2xl bg-white/10 px-2 py-3"><p className="text-xs text-white/70">Avg/entry · {currentIncome.length} {currentIncome.length === 1 ? 'entry' : 'entries'}</p><p className="mt-0.5 truncate text-sm font-bold tabular-nums">{formatCurrency(averageEntry)}</p></div>
          <div className="min-w-0 rounded-2xl bg-white/10 px-2 py-3"><p className="text-xs text-white/70">Top source (all-time)</p><p className="mt-0.5 truncate text-sm font-bold">{topCategory?.category || '—'}</p></div>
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
      <div className="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
        <Card className="min-w-0 overflow-hidden rounded-[24px] border-border/70 bg-card shadow-sm">
          <CardContent className="min-w-0 p-3 sm:p-4">
            <h2 className="text-[17px] font-bold">Income growth</h2>
            <p className="break-words text-xs leading-relaxed text-muted-foreground">Monthly total · last 6 months incl. this month so far · best month in gold</p>
            <div className={`mt-4 grid w-full min-w-0 grid-cols-6 items-end gap-1.5 sm:gap-2 ${totalIncome ? "h-36" : "h-16"}`}>
              {monthlyData.map((m, i) => (
                <div key={`${m.label}-${i}`} className="flex min-w-0 flex-col items-center gap-1">
                  <span className="w-full truncate text-center text-[10px] font-bold tabular-nums" title={m.amount ? formatCurrency(m.amount) : undefined}>{m.amount ? formatCompactCurrency(m.amount) : ''}</span>
                  <div className="w-full rounded-t-xl transition-all duration-700"
                    style={{ height: `${Math.max(4, (m.amount / maxMonth) * 96)}px`, transitionDelay: `${i * 70}ms`,
                      background: m === bestMonth ? 'linear-gradient(180deg,#fbbf24,#f59e0b)' : 'linear-gradient(180deg,#34d399,#059669)' }} />
                  <span className="w-full truncate text-center text-[11px] text-muted-foreground">{m.label}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden rounded-[24px] border-border/70 bg-card shadow-sm">
          <CardContent className="min-w-0 p-3 sm:p-4">
            <h2 className="text-[17px] font-bold">Income by category</h2>
            <p className="break-words text-xs leading-relaxed text-muted-foreground">All-time · {categoryData.length} categories{categoryData.length > 6 ? ' · smaller ones grouped as Other' : ''} · shares sum to 100%</p>
            {categoryData.length ? (
              <div className="mt-3 flex min-w-0 flex-col items-center gap-3 min-[400px]:flex-row min-[400px]:gap-4">
                <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0 -rotate-90 sm:h-32 sm:w-32" aria-hidden>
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
                <div className="w-full min-w-0 flex-1 space-y-2">
                  <p className="break-words text-sm text-muted-foreground">All-time total <span className="font-extrabold text-foreground">{formatCurrency(totalIncome)}</span></p>
                  {donutData.map((entry, i) => (
                    <p key={entry.category} className="grid min-w-0 grid-cols-[10px_minmax(0,1fr)_auto_36px] items-center gap-2 text-sm">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: donutColors[i % donutColors.length] }} />
                      <span className="min-w-0 truncate" title={entry.category}>{entry.category}</span>
                      <b className="whitespace-nowrap text-[13px] tabular-nums sm:text-sm">{formatCurrency(entry.amount)}</b>
                      <span className="text-right tabular-nums text-muted-foreground">{donutPercentages[i] ?? 0}%</span>
                    </p>
                  ))}
                </div>
              </div>
            ) : <p className="mt-4 text-sm text-muted-foreground">Add income entries to see categories.</p>}
          </CardContent>
        </Card>
      </div>

      {/* Income Entries List — same premium compact rows as Expenses */}
      <Card className="overflow-hidden rounded-[24px] border-border/80 bg-card shadow-[0_18px_45px_-28px_rgba(0,0,0,0.45)]">
        <CardHeader className="border-b border-border/70 bg-[linear-gradient(135deg,rgba(16,185,129,0.12),transparent_55%)] px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-[17px] font-black tracking-tight text-foreground">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"><Landmark className="h-4 w-4" aria-hidden /></span>
                Income history
              </CardTitle>
              <p className="mt-1 truncate pl-11 text-xs text-muted-foreground">
                Showing {visibleIncome.length} of {data.income.length} · Total {formatCurrency(totalIncome)} (all-time){scheduledIncome.length ? ` · +${scheduledIncome.length} scheduled not in total` : ''}
              </p>
            </div>
            <Button variant="outline" className="h-10 shrink-0 rounded-full px-3 text-[13px] font-bold" onClick={onViewReport}>
              <BarChart3 className="mr-1.5 h-4 w-4" aria-hidden /> Report
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {data.income.length > 0 ? (
            <div aria-label="Income history">
              {visibleGroups.map((group) => (
                <section key={group.key} aria-label={group.label}>
                  <h3 className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border/50 bg-muted/70 px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-muted-foreground backdrop-blur sm:px-5">
                    <span>{group.label}</span>
                    <span className="tabular-nums normal-case text-emerald-600 dark:text-emerald-400">+{formatCurrency(group.total)}</span>
                  </h3>
                  <ul className="divide-y divide-border/60">
                    {group.entries.map((entry) => {
                      const source = entry.customCategory?.trim() || entry.category;
                      const title = stripPropertyMarkers(entry.notes)?.trim() || source;
                      const account = entry.accountId ? data.accounts.find((a) => a.id === entry.accountId) : undefined;
                      const accountName = account ? `${account.name}${account.lastFour ? ` ••${account.lastFour}` : ''}` : '';
                      const metadata = [
                        entry.date > todayKey ? 'Scheduled — not in totals' : '',
                        title !== source ? source : '',
                        shortPaymentMode(entry.paymentMode),
                        accountName || 'No account mapped',
                      ].filter(Boolean).join(' · ');
                      const isPendingSync = isTempId(entry.id) || pendingIncomeIds.has(entry.id);
                      return (
                        <li key={entry.id} className="grid grid-cols-[44px_minmax(0,1fr)_92px_44px] items-center gap-2.5 px-3 py-3 transition-colors hover:bg-muted/40 sm:grid-cols-[48px_minmax(0,1fr)_112px_44px] sm:gap-3 sm:px-5">
                          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-[20px] leading-none shadow-sm ring-1 dark:bg-zinc-100 sm:h-12 sm:w-12 ${sourceTone(source)}`} aria-hidden>{sourceEmoji(source)}</span>
                          <button type="button" className="min-w-0 text-left" onClick={() => setViewingEntry(entry)} aria-label={`View details for ${title}${isPendingSync ? ' (saved in phone, will sync when online)' : ''}`}>
                            <p className="flex min-w-0 items-center gap-1.5 text-[15px] font-bold text-foreground">
                              <span className="truncate">{title}</span>
                              {isPendingSync && <span title="Saved in phone · will sync when online" className="shrink-0"><Clock className="h-3.5 w-3.5 text-amber-500" aria-hidden /><span className="sr-only">Saved in phone, will sync when online</span></span>}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">{metadata}</p>
                          </button>
                          <div className="w-[92px] shrink-0 text-right sm:w-[112px]">
                            <p className="whitespace-nowrap text-[14px] font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-[15px]">+₹{entry.amount.toLocaleString('en-IN')}</p>
                            <p className="mt-0.5 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">{formatDisplayDate(entry.date)}</p>
                          </div>
                          <EditDeleteMenu
                            onView={() => setViewingEntry(entry)}
                            onEdit={() => handleEdit(entry.id)}
                            onDelete={() => handleDelete(entry.id)}
                            itemName="income entry"
                            deleteTitle="Delete this income?"
                            deleteDescription={`“${title}” · ₹${entry.amount.toLocaleString('en-IN')} · ${formatDisplayDate(entry.date)} · ${source}. This cannot be undone.`}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              <div className="flex flex-col items-center gap-1 border-t border-border/60 px-4 py-3">
                <p className="text-xs text-muted-foreground">Showing {visibleIncome.length} of {data.income.length} entries</p>
                {visibleCount < data.income.length && (
                  <Button variant="outline" className="h-11 rounded-full px-5 font-bold" onClick={() => setVisibleCount((count) => count + 20)}>
                    <ChevronDown className="mr-1.5 h-4 w-4" aria-hidden /> Show more 20
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="px-4 py-12 text-center text-muted-foreground">
              <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-2xl" aria-hidden>💰</span>
              <h3 className="font-medium text-foreground">No income entries</h3>
              <p className="mt-1 text-sm">Add your first income entry.</p>
              <Button onClick={() => setIsFormOpen(true)} className="mt-3 h-11 rounded-full bg-emerald-600 px-5 font-bold text-white hover:bg-emerald-500">
                <Plus className="mr-1.5 h-4 w-4" aria-hidden /> Add first income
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
