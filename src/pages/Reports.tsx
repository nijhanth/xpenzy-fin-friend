import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCardGradient } from '@/lib/cardColors';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FileText, Download, TrendingUp, TrendingDown, IndianRupee, Calendar as CalendarIcon, ArrowUpRight, ArrowDownRight, Wallet, Layers3, ReceiptText, CreditCard, PiggyBank, Landmark, type LucideIcon } from 'lucide-react';
import { useFinancial } from '@/contexts/FinancialContext';
import { useMemo, useState } from 'react';
import { format, startOfMonth, endOfMonth, startOfDay, endOfDay, subMonths, startOfYear, endOfYear, subDays, addDays, addMonths, differenceInCalendarDays } from 'date-fns';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell, AreaChart, Area } from 'recharts';
import { formatDisplayDate } from '@/lib/dateFormat';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

type DateRange = 'thisMonth' | 'lastMonth' | 'last7Days' | 'last30Days' | 'last90Days' | 'thisYear' | 'custom';
type ReportType = 'overview' | 'expenses' | 'income' | 'savings' | 'investments' | 'payments';
const reportTypes: { id: ReportType; label: string; description: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', description: 'Your complete financial snapshot', icon: FileText },
  { id: 'expenses', label: 'Expenses', description: 'Spending totals by category and all transactions', icon: TrendingDown },
  { id: 'income', label: 'Income', description: 'Income totals by source and all transactions', icon: TrendingUp },
  { id: 'savings', label: 'Savings', description: 'Current savings goals and balances', icon: IndianRupee },
  { id: 'investments', label: 'Investments', description: 'Current investment balances', icon: Wallet },
  { id: 'payments', label: 'Payment methods', description: 'Transactions grouped by payment method', icon: CreditCard },
];

const currency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
}).format(amount);

const ReportKpi = ({ title, value, detail, icon: Icon, tone }: {
  title: string; value: string; detail: string; icon: LucideIcon; tone: 'green' | 'red' | 'blue' | 'violet' | 'amber';
}) => {
  const tones = {
    green: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    red: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    blue: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  };
  return (
    <Card className="overflow-hidden rounded-xl border-border/60 bg-card shadow-sm transition-shadow duration-200 hover:shadow-md">
      <CardContent className="p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground sm:text-xs">{title}</p>
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tones[tone]}`}><Icon className="h-4 w-4" /></span>
        </div>
        <p className="mt-3 truncate text-[clamp(1rem,4vw,1.5rem)] font-bold leading-tight tracking-tight text-foreground">{value}</p>
        <p className="mt-1 truncate text-[11px] text-muted-foreground sm:text-xs">{detail}</p>
      </CardContent>
    </Card>
  );
};

const ReportTable = ({ title, headers, rows, mobileTitleIndex = 0, mobileSubtitleIndices = [], mobileValueIndex }: {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  mobileTitleIndex?: number;
  mobileSubtitleIndices?: number[];
  mobileValueIndex?: number;
}) => {
  const valueIndex = mobileValueIndex ?? headers.length - 1;
  const collapsible = rows.length > 8;
  return (
    <Card className="overflow-hidden rounded-[24px] border-border/70 bg-card shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-base">{title}</CardTitle>
          <span className="shrink-0 text-xs text-muted-foreground">{rows.length} {rows.length === 1 ? 'row' : 'rows'}</span>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="border-t border-border/60 px-4 py-6 text-sm text-muted-foreground">No records in this report.</p>
        ) : (
          <>
            <div className="divide-y divide-border/60 md:hidden">
              {(collapsible ? rows.slice(0, 8) : rows).map((row, rowIndex) => {
                const details = mobileSubtitleIndices
                  .map(index => {
                    const value = String(row[index] ?? '');
                    return value ? `${headers[index]}: ${value}` : '';
                  })
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div key={`${String(row[0])}-${rowIndex}`} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{String(row[mobileTitleIndex] ?? '')}</p>
                      {details && <p className="mt-0.5 truncate text-xs text-muted-foreground">{details}</p>}
                    </div>
                    <p className="shrink-0 text-right text-sm font-semibold">{String(row[valueIndex] ?? '')}</p>
                  </div>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <Table aria-label={title}>
                <TableHeader>
                  <TableRow className="bg-secondary/30 hover:bg-secondary/30">
                    {headers.map((header, index) => (
                      <TableHead key={header} className={`font-semibold text-foreground ${index === valueIndex ? 'text-right' : ''}`}>{header}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(collapsible ? rows.slice(0, 8) : rows).map((row, rowIndex) => (
                    <TableRow key={`${String(row[0])}-${rowIndex}`}>
                      {row.map((cell, cellIndex) => (
                        <TableCell key={`${headers[cellIndex]}-${cellIndex}`} className={cellIndex === valueIndex ? 'text-right font-semibold' : ''}>
                          {String(cell)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
        {collapsible && <p className="border-t border-border/60 px-4 py-3 text-center text-xs text-muted-foreground">Showing first 8 of {rows.length} rows. Download PDF/CSV for full list.</p>}
      </CardContent>
    </Card>
  );
};

const downloadFile = (fileName: string, content: BlobPart, type: string) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const escapeCsvCell = (value: string | number) => {
  const text = String(value);
  const safeText = typeof value === 'string' && /^\s*[=+\-@]/.test(text)
    ? `'${text}`
    : text;
  return `"${safeText.replace(/"/g, '""')}"`;
};

export const parseLocalDate = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : new Date(value);
};

function filterByDate<T extends { date: string }>(items: T[], startDate: Date, endDate: Date): T[] {
  return items.filter(item => {
    const itemDate = parseLocalDate(item.date);
    return itemDate >= startOfDay(startDate) && itemDate <= endOfDay(endDate);
  });
}

const DONUT_COLORS = ['#f43f5e', '#f59e0b', '#8b5cf6', '#0ea5e9', '#22c55e', '#94a3b8'];
const compactRupee = (v: number) => v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`;
const chartTooltipStyle = { background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, color: 'hsl(var(--foreground))', fontSize: 12 } as const;

const ChartCard = ({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) => (
  <Card className="overflow-hidden rounded-[24px] border-border/70 bg-card shadow-sm">
    <CardContent className="p-4">
      <h2 className="text-[17px] font-bold tracking-tight">{title}</h2>
      <p className="mb-3 mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      {children}
    </CardContent>
  </Card>
);
const ChartEmpty = ({ text }: { text: string }) => (
  <div className="flex h-40 items-center justify-center rounded-2xl bg-muted/40 px-4 text-center text-sm text-muted-foreground">{text}</div>
);

type BreakdownRow = { name: string; value: number; count: number; pct: number; sub?: string };
const SECTION_THEMES = {
  rose:    { card: 'border-rose-500/25 bg-gradient-to-br from-rose-500/[0.09] via-card to-amber-500/[0.07]', tile: 'bg-gradient-to-br from-rose-500 to-orange-400 text-white shadow-rose-500/30', bar: 'from-rose-500 to-amber-400', text: 'text-rose-600 dark:text-rose-400' },
  emerald: { card: 'border-emerald-500/25 bg-gradient-to-br from-emerald-500/[0.10] via-card to-teal-500/[0.07]', tile: 'bg-gradient-to-br from-emerald-500 to-teal-400 text-white shadow-emerald-500/30', bar: 'from-emerald-600 to-emerald-400', text: 'text-emerald-600 dark:text-emerald-400' },
  sky:     { card: 'border-sky-500/25 bg-gradient-to-br from-sky-500/[0.10] via-card to-blue-500/[0.07]', tile: 'bg-gradient-to-br from-sky-500 to-blue-500 text-white shadow-sky-500/30', bar: 'from-sky-500 to-blue-400', text: 'text-sky-600 dark:text-sky-400' },
  amber:   { card: 'border-amber-500/30 bg-gradient-to-br from-amber-500/[0.11] via-card to-violet-500/[0.08]', tile: 'bg-gradient-to-br from-amber-400 to-violet-500 text-white shadow-amber-500/30', bar: 'from-amber-400 to-violet-500', text: 'text-amber-600 dark:text-amber-400' },
  indigo:  { card: 'border-indigo-500/25 bg-gradient-to-br from-indigo-500/[0.10] via-card to-sky-500/[0.07]', tile: 'bg-gradient-to-br from-indigo-500 to-sky-400 text-white shadow-indigo-500/30', bar: 'from-indigo-500 to-sky-400', text: 'text-indigo-600 dark:text-indigo-400' },
  teal:    { card: 'border-teal-500/25 bg-gradient-to-br from-teal-500/[0.10] via-card to-emerald-500/[0.07]', tile: 'bg-gradient-to-br from-teal-500 to-emerald-400 text-white shadow-teal-500/30', bar: 'from-teal-500 to-emerald-400', text: 'text-teal-600 dark:text-teal-400' },
} as const;
type SectionTheme = keyof typeof SECTION_THEMES;

const SectionCard = ({ theme, icon: Icon, title, total, detail, children }: {
  theme: SectionTheme; icon: LucideIcon; title: string; total: string; detail: string; children: React.ReactNode;
}) => {
  const t = SECTION_THEMES[theme];
  return (
    <Card className={`overflow-hidden rounded-[24px] shadow-sm ${t.card}`}>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-lg ${t.tile}`}><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-extrabold uppercase tracking-wide">{title}</h2>
            <p className="truncate text-xs text-muted-foreground">{detail}</p>
          </div>
          <p className={`shrink-0 text-lg font-extrabold tabular-nums ${t.text}`}>{total}</p>
        </div>
        <div className="mt-4">{children}</div>
      </CardContent>
    </Card>
  );
};

// Data rows: name · amount · % · count, with animated share bar.
const BreakdownRows = ({ rows, theme, emptyText, valueLabel = '' }: {
  rows: BreakdownRow[]; theme: SectionTheme; emptyText: string; valueLabel?: string;
}) => {
  if (rows.length === 0) return <ChartEmpty text={emptyText} />;
  const max = Math.max(1, ...rows.map(r => Math.abs(r.value)));
  return (
    <ul className="space-y-3">
      {rows.map((row, i) => (
        <li key={row.name}>
          <div className="flex items-baseline justify-between gap-2 text-[13px]">
            <span className="min-w-0 flex-1 truncate font-semibold">{row.name}</span>
            <span className="shrink-0 font-extrabold tabular-nums">{currency(row.value)}{valueLabel}</span>
            <span className="w-11 shrink-0 text-right font-bold tabular-nums text-muted-foreground">{row.pct}%</span>
            <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{row.count} {row.count === 1 ? 'entry' : 'entries'}</span>
          </div>
          {row.sub && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{row.sub}</p>}
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/10">
            <div className={`h-full rounded-full bg-gradient-to-r ${SECTION_THEMES[theme].bar} transition-all duration-700`}
              style={{ width: `${Math.max(3, (Math.abs(row.value) / max) * 100)}%`, transitionDelay: `${i * 60}ms` }} />
          </div>
        </li>
      ))}
    </ul>
  );
};

export const Reports = ({ initialReportType = 'overview' }: { initialReportType?: ReportType }) => {
  const { data } = useFinancial();
  const cardGradient = useCardGradient('reports');
  const [reportType, setReportType] = useState<ReportType>(initialReportType);
  // One shared date filter for every tab, so switching tabs never resets it.
  const [dateRange, setDateRangeState] = useState<DateRange>('thisMonth');
  const [customStartDate, setCustomStartDate] = useState<Date | undefined>(undefined);
  const [customEndDate, setCustomEndDate] = useState<Date | undefined>(undefined);
  const isSnapshotReport = reportType === 'savings' || reportType === 'investments';
  const customInvalid = dateRange === 'custom' && (!customStartDate || !customEndDate || customStartDate > customEndDate);

  // Calculate date range. Presets apply instantly; 7/30/90 include today.
  const { startDate, endDate } = useMemo(() => {
    const now = new Date();
    switch (dateRange) {
      case 'lastMonth': {
        const lastMonth = subMonths(now, 1);
        return { startDate: startOfMonth(lastMonth), endDate: endOfDay(endOfMonth(lastMonth)) };
      }
      case 'last7Days':
        return { startDate: startOfDay(subDays(now, 6)), endDate: endOfDay(now) };
      case 'last30Days':
        return { startDate: startOfDay(subDays(now, 29)), endDate: endOfDay(now) };
      case 'last90Days':
        return { startDate: startOfDay(subDays(now, 89)), endDate: endOfDay(now) };
      case 'thisYear':
        return { startDate: startOfYear(now), endDate: endOfDay(endOfYear(now)) };
      case 'custom':
        if (!customStartDate || !customEndDate || customStartDate > customEndDate) {
          return { startDate: startOfMonth(now), endDate: endOfDay(endOfMonth(now)) };
        }
        return { startDate: startOfDay(customStartDate), endDate: endOfDay(customEndDate) };
      default:
        return { startDate: startOfMonth(now), endDate: endOfDay(endOfMonth(now)) };
    }
  }, [dateRange, customStartDate, customEndDate]);

  const selectPreset = (value: DateRange) => {
    if (value === 'custom' && !customStartDate && !customEndDate) {
      // Prefill custom with the range currently on screen.
      setCustomStartDate(startOfDay(startDate));
      setCustomEndDate(startOfDay(endDate > new Date() ? new Date() : endDate));
    }
    setDateRangeState(value);
  };

  // Filter data by date range
  const filteredData = useMemo(() => {
    return {
      income: filterByDate(data.income, startDate, endDate),
      expenses: filterByDate(data.expenses, startDate, endDate),
      savings: data.savings,
      investments: data.investments,
    };
  }, [data, startDate, endDate]);

  // Calculate totals
  const totals = useMemo(() => {
    const totalIncome = filteredData.income.reduce((sum, item) => sum + item.amount, 0);
    const totalExpenses = filteredData.expenses.reduce((sum, item) => sum + item.amount, 0);
    const lifetimeSavings = filteredData.savings.reduce((sum, item) => sum + (item.current || 0), 0);
    const totalUsedFromGoals = filteredData.savings.reduce((sum, item) => sum + (item.used_amount || 0), 0);
    const totalSavings = Math.max(0, lifetimeSavings - totalUsedFromGoals);
    const totalInvestments = filteredData.investments.reduce((sum, item) => sum + item.current, 0);
    const netBalance = totalIncome - totalExpenses;

    return {
      income: totalIncome,
      expenses: totalExpenses,
      savings: totalSavings,
      investments: totalInvestments,
      netBalance,
      totalWealth: totalSavings + totalInvestments,
    };
  }, [filteredData]);

  // Breakdowns: every type with amount, % share and entry count.
  const breakdown = (entries: { name: string; amount: number }[]): BreakdownRow[] => {
    const map = new Map<string, { value: number; count: number }>();
    entries.forEach(e => {
      const cur = map.get(e.name) || { value: 0, count: 0 };
      map.set(e.name, { value: cur.value + e.amount, count: cur.count + 1 });
    });
    const total = entries.reduce((sum, e) => sum + e.amount, 0);
    return Array.from(map.entries())
      .map(([name, v]) => ({ name, value: v.value, count: v.count, pct: total ? Math.round((v.value / total) * 100) : 0 }))
      .sort((a, b) => b.value - a.value);
  };
  const expensesByCategory = useMemo(
    () => breakdown(filteredData.expenses.map(e => ({ name: e.category, amount: e.amount }))),
    [filteredData.expenses]);
  const incomeByCategory = useMemo(
    () => breakdown(filteredData.income.map(i => ({ name: i.customCategory || i.category, amount: i.amount }))),
    [filteredData.income]);
  // Payment mode: money moved (income + expenses), with count and share.
  const paymentModeData = useMemo(
    () => breakdown([...filteredData.expenses, ...filteredData.income].map(i => ({ name: i.paymentMode, amount: i.amount }))),
    [filteredData]);
  // Account wise: expense / income / net per account.
  const accountWise = useMemo(() => {
    const nameOf = (id?: string | null) => data.accounts.find(a => a.id === id)?.name || 'No account';
    const map = new Map<string, { expenses: number; income: number; count: number }>();
    const add = (id: string | null | undefined, amount: number, kind: 'expenses' | 'income') => {
      const name = nameOf(id);
      const cur = map.get(name) || { expenses: 0, income: 0, count: 0 };
      cur[kind] += amount; cur.count += 1; map.set(name, cur);
    };
    filteredData.expenses.forEach(e => add(e.accountId, e.amount, 'expenses'));
    filteredData.income.forEach(i => add(i.accountId, i.amount, 'income'));
    const totalMoved = Array.from(map.values()).reduce((sum, v) => sum + v.expenses + v.income, 0);
    return Array.from(map.entries())
      .map(([name, v]) => ({
        name, value: v.income - v.expenses, count: v.count,
        pct: totalMoved ? Math.round(((v.expenses + v.income) / totalMoved) * 100) : 0,
        sub: `In ${currency(v.income)} · Out ${currency(v.expenses)}`,
        expenses: v.expenses, income: v.income,
      }))
      .sort((a, b) => (b.expenses + b.income) - (a.expenses + a.income));
  }, [filteredData, data.accounts]);
  // Savings goals: available, target, progress.
  const savingsBreakdown = useMemo<BreakdownRow[]>(() => filteredData.savings.map(goal => {
    const available = Math.max(0, (goal.current || 0) - (goal.used_amount || 0));
    const progress = goal.target > 0 ? Math.min(100, Math.round((available / goal.target) * 100)) : 0;
    return {
      name: goal.name, value: available, count: 1, pct: progress,
      sub: `Target ${currency(goal.target)} · ${progress}% reached${goal.used_amount ? ` · Used ${currency(goal.used_amount)}` : ''}`,
    };
  }).sort((a, b) => b.value - a.value), [filteredData.savings]);
  // Investments by type: current value, invested, gain, count, share.
  const investmentsByType = useMemo(() => {
    const map = new Map<string, { current: number; invested: number; count: number }>();
    filteredData.investments.forEach(item => {
      const name = item.customType || item.type;
      const cur = map.get(name) || { current: 0, invested: 0, count: 0 };
      map.set(name, { current: cur.current + item.current, invested: cur.invested + item.invested, count: cur.count + 1 });
    });
    const total = Array.from(map.values()).reduce((sum, v) => sum + v.current, 0);
    return Array.from(map.entries())
      .map(([name, v]) => ({
        name, value: v.current, count: v.count,
        pct: total ? Math.round((v.current / total) * 100) : 0,
        invested: v.invested, gain: v.current - v.invested,
        sub: `Invested ${currency(v.invested)} · ${v.current - v.invested >= 0 ? 'Gain +' : 'Loss −'}${currency(Math.abs(v.current - v.invested))}`,
      }))
      .sort((a, b) => b.value - a.value);
  }, [filteredData.investments]);
  // Savings rate: share of income kept after expenses.
  const savingsRate = totals.income > 0 ? Math.round(((totals.income - totals.expenses) / totals.income) * 100) : null;

  // Monthly income vs expenses: months in the period, or last 6 months for short periods.
  const monthlyBars = useMemo(() => {
    const endMonth = startOfMonth(endDate > new Date() ? new Date() : endDate);
    let firstMonth = startOfMonth(startDate);
    const span = (endMonth.getFullYear() - firstMonth.getFullYear()) * 12 + endMonth.getMonth() - firstMonth.getMonth() + 1;
    if (span < 2) firstMonth = subMonths(endMonth, 5);
    const count = Math.min(12, Math.max(2, (endMonth.getFullYear() - firstMonth.getFullYear()) * 12 + endMonth.getMonth() - firstMonth.getMonth() + 1));
    return Array.from({ length: count }, (_, i) => {
      const month = addMonths(firstMonth, i);
      const key = format(month, 'yyyy-MM');
      const sum = (items: { date: string; amount: number }[]) =>
        items.filter(item => item.date.slice(0, 7) === key).reduce((total, item) => total + item.amount, 0);
      return { label: format(month, 'MMM'), fullLabel: format(month, 'MMMM yyyy'), income: sum(data.income), expenses: sum(data.expenses) };
    });
  }, [data.income, data.expenses, startDate, endDate]);

  // Category donut: top 5 + Other.
  const donutData = useMemo(() => {
    const top = expensesByCategory.slice(0, 5);
    const rest = expensesByCategory.slice(5).reduce((sum, c) => sum + c.value, 0);
    return rest > 0 ? [...top, { name: 'Other', value: rest }] : top;
  }, [expensesByCategory]);

  // Spending trend: daily for short periods, weekly buckets for long ones.
  const trendData = useMemo(() => {
    const days = differenceInCalendarDays(endDate, startDate) + 1;
    const bucketDays = days <= 62 ? 1 : 7;
    const buckets: { label: string; fullLabel: string; expenses: number; income: number }[] = [];
    for (let cursor = startOfDay(startDate); cursor <= endDate; cursor = addDays(cursor, bucketDays)) {
      const bucketEnd = endOfDay(addDays(cursor, bucketDays - 1));
      const inBucket = (item: { date: string }) => {
        const d = parseLocalDate(item.date);
        return d >= cursor && d <= bucketEnd;
      };
      buckets.push({
        label: format(cursor, 'd MMM'),
        fullLabel: bucketDays === 1 ? format(cursor, 'd MMMM yyyy') : `${format(cursor, 'd MMM')} – ${format(bucketEnd, 'd MMM yyyy')}`,
        expenses: filteredData.expenses.filter(inBucket).reduce((sum, i) => sum + i.amount, 0),
        income: filteredData.income.filter(inBucket).reduce((sum, i) => sum + i.amount, 0),
      });
    }
    return { buckets, bucketDays };
  }, [filteredData.expenses, filteredData.income, startDate, endDate]);

  const savingsTarget = filteredData.savings.reduce((sum, goal) => sum + goal.target, 0);
  const savingsGoalProgress = savingsTarget > 0 ? Math.min(100, Math.round((totals.savings / savingsTarget) * 100)) : 0;
  const investmentNetChange = filteredData.investments.reduce((sum, item) => sum + item.current - item.invested, 0);
  const mostUsedPaymentMode = paymentModeData[0];

  const kpis = useMemo(() => {
    const overview = [
      { title: 'Income', value: currency(totals.income), detail: `${filteredData.income.length} transaction${filteredData.income.length === 1 ? '' : 's'}`, icon: TrendingUp, tone: 'green' as const },
      { title: 'Expenses', value: currency(totals.expenses), detail: `${filteredData.expenses.length} transaction${filteredData.expenses.length === 1 ? '' : 's'}`, icon: TrendingDown, tone: 'red' as const },
      { title: 'Money left', value: currency(totals.netBalance), detail: totals.netBalance >= 0 ? 'Income minus expenses' : 'Spent more than income', icon: totals.netBalance >= 0 ? ArrowUpRight : ArrowDownRight, tone: totals.netBalance >= 0 ? 'blue' as const : 'red' as const },
      { title: 'Savings rate', value: savingsRate === null ? '—' : `${savingsRate}%`, detail: savingsRate === null ? 'Add income to see this' : savingsRate >= 0 ? `You kept ${savingsRate}% of income` : 'Expenses above income', icon: IndianRupee, tone: 'amber' as const },
    ];
    switch (reportType) {
      case 'expenses': return [overview[1], { title: 'Largest category', value: expensesByCategory[0]?.name || '—', detail: expensesByCategory[0] ? currency(expensesByCategory[0].value) : 'No spending recorded', icon: Layers3, tone: 'amber' as const }];
      case 'income': return [overview[0], { title: 'Income sources', value: String(incomeByCategory.length), detail: 'Categories in this period', icon: Layers3, tone: 'blue' as const }];
      case 'savings':
        return [
          { title: 'Available savings', value: currency(totals.savings), detail: `${filteredData.savings.length} goals · after goal spending`, icon: IndianRupee, tone: 'green' as const },
          { title: 'Goal progress', value: `${savingsGoalProgress}%`, detail: `Of ${currency(savingsTarget)} total target`, icon: Layers3, tone: 'blue' as const },
        ];
      case 'investments':
        return [
          { title: 'Portfolio value', value: currency(totals.investments), detail: `${filteredData.investments.length} investments`, icon: TrendingUp, tone: 'violet' as const },
          { title: 'Net change', value: `${investmentNetChange >= 0 ? '+' : '−'}${currency(Math.abs(investmentNetChange))}`, detail: 'Current value compared with invested', icon: investmentNetChange >= 0 ? ArrowUpRight : ArrowDownRight, tone: investmentNetChange >= 0 ? 'green' as const : 'red' as const },
        ];
      case 'payments': {
        return [
          { title: 'Transactions', value: String(paymentModeData.reduce((sum, item) => sum + item.count, 0)), detail: `${paymentModeData.length} payment methods`, icon: ReceiptText, tone: 'blue' as const },
          { title: 'Most used', value: mostUsedPaymentMode?.name || '—', detail: mostUsedPaymentMode ? `${mostUsedPaymentMode.count} transactions · ${currency(mostUsedPaymentMode.value)}` : 'No payments recorded', icon: Wallet, tone: 'violet' as const },
        ];
      }
      default: return overview;
    }
  }, [reportType, totals, filteredData, expensesByCategory, incomeByCategory, paymentModeData, savingsTarget, savingsGoalProgress, investmentNetChange, mostUsedPaymentMode, savingsRate]);

  const hasData = reportType === 'overview'
    ? filteredData.income.length > 0 || filteredData.expenses.length > 0 || filteredData.savings.length > 0 || filteredData.investments.length > 0
    : reportType === 'expenses' ? filteredData.expenses.length > 0
    : reportType === 'income' ? filteredData.income.length > 0
    : reportType === 'savings' ? filteredData.savings.length > 0
    : reportType === 'investments' ? filteredData.investments.length > 0
    : paymentModeData.length > 0;

  const sortedExpenses = useMemo(
    () => [...filteredData.expenses].sort((a, b) => b.date.localeCompare(a.date)),
    [filteredData.expenses]
  );
  const sortedIncome = useMemo(
    () => [...filteredData.income].sort((a, b) => b.date.localeCompare(a.date)),
    [filteredData.income]
  );
  const expenseRows = useMemo(
    () => sortedExpenses.map(expense => [
      formatDisplayDate(expense.date),
      expense.category,
      expense.subcategory || '',
      expense.paymentMode,
      currency(expense.amount),
      expense.notes || '',
    ]),
    [sortedExpenses]
  );
  const incomeRows = useMemo(
    () => sortedIncome.map(income => [
      formatDisplayDate(income.date),
      income.customCategory || income.category,
      income.paymentMode,
      currency(income.amount),
      income.notes || '',
    ]),
    [sortedIncome]
  );
  const savingsRows = filteredData.savings.map(goal => [goal.name, currency(goal.current || 0), currency(goal.used_amount || 0), currency(Math.max(0, (goal.current || 0) - (goal.used_amount || 0))), currency(goal.target)]);
  const investmentRows = filteredData.investments.map(item => [
    item.name,
    item.customType || item.type,
    currency(item.invested),
    currency(item.current),
  ]);
  const paymentRows = paymentModeData.map(item => [item.name, currency(item.value), `${item.pct}%`, String(item.count)]);

  // Export function
  const exportData = (exportFormat: 'csv' | 'json' | 'pdf') => {
    const reportDate = new Date();
    const asOfDate = format(reportDate, 'yyyy-MM-dd');
    const periodString = isSnapshotReport
      ? `Current balance snapshot as of ${formatDisplayDate(reportDate)}`
      : `${formatDisplayDate(startDate)} - ${formatDisplayDate(endDate)}`;
    const fileName = isSnapshotReport
      ? `xpenzy-${reportType}-report-as-of-${asOfDate}`
      : `xpenzy-${reportType}-report-${format(startDate, 'yyyy-MM-dd')}-to-${format(endDate, 'yyyy-MM-dd')}`;
    const summary = reportType === 'overview'
      ? {
          income: totals.income,
          expenses: totals.expenses,
          netBalance: totals.netBalance,
          currentSavings: totals.savings,
          currentInvestments: totals.investments,
          currentWealth: totals.totalWealth,
        }
      : reportType === 'expenses'
          ? {
              totalExpenses: totals.expenses,
              transactionCount: sortedExpenses.length,
              largestCategory: expensesByCategory[0]?.name || null,
              largestCategoryAmount: expensesByCategory[0]?.value || 0,
            }
        : reportType === 'income'
            ? { totalIncome: totals.income, transactionCount: sortedIncome.length, incomeSources: incomeByCategory.length }
          : reportType === 'savings'
              ? {
                  currentSavings: totals.savings,
                  goalCount: filteredData.savings.length,
                  goalTarget: savingsTarget,
                  goalProgressPercent: savingsGoalProgress,
                }
            : reportType === 'investments'
                ? { currentInvestments: totals.investments, investmentCount: filteredData.investments.length, netChange: investmentNetChange }
                : {
                    transactionCount: paymentModeData.reduce((sum, item) => sum + item.count, 0),
                    paymentMethodCount: paymentModeData.length,
                    mostUsedPaymentMode: mostUsedPaymentMode?.name || null,
                  };
    const reportData = {
      reportType,
      generatedAt: new Date().toISOString(),
      ...(isSnapshotReport ? { asOfDate } : {
        period: {
          startDate: format(startDate, 'yyyy-MM-dd'),
          endDate: format(endDate, 'yyyy-MM-dd'),
        },
      }),
      summary,
      ...(reportType === 'overview' || reportType === 'income' ? { incomeTransactions: sortedIncome, incomeByCategory } : {}),
      ...(reportType === 'overview' || reportType === 'expenses' ? { expenseTransactions: sortedExpenses, expensesByCategory } : {}),
      ...(reportType === 'savings' ? { currentSavingsGoals: filteredData.savings } : {}),
      ...(reportType === 'investments' ? { currentInvestments: filteredData.investments } : {}),
      expensesByCategory, incomeByCategory,
      savingsGoalsBreakdown: savingsBreakdown,
      investmentsByType, paymentMethods: paymentModeData, accountWise,
    };

    if (exportFormat === 'json') {
      downloadFile(`${fileName}.json`, JSON.stringify(reportData, null, 2), 'application/json;charset=utf-8');
    } else if (exportFormat === 'csv') {
      const csvRows: (string | number)[][] = [
        ['Xpenzy Financial Report'],
        [isSnapshotReport ? 'Snapshot' : 'Period', periodString],
        [],
        ['Summary'],
        ['Metric', 'Value'],
        ...(reportType === 'overview' ? [
          ['Total Income', totals.income], ['Total Expenses', totals.expenses], ['Net Cash Flow', totals.netBalance],
          ['Current Savings', totals.savings], ['Current Investments', totals.investments], ['Current Wealth', totals.totalWealth],
        ] : reportType === 'expenses' ? [
          ['Total Expenses', totals.expenses], ['Transactions', sortedExpenses.length],
          ['Largest Category', expensesByCategory[0]?.name || '—'],
          ['Largest Category Amount', expensesByCategory[0]?.value || 0],
        ] : reportType === 'income' ? [
          ['Total Income', totals.income], ['Transactions', sortedIncome.length], ['Income Sources', incomeByCategory.length],
        ] : reportType === 'savings' ? [
          ['Current Savings', totals.savings], ['Goals', filteredData.savings.length],
          ['Goal Target', savingsTarget], ['Goal Progress', `${savingsGoalProgress}%`],
        ] : reportType === 'investments' ? [
          ['Current Investments', totals.investments], ['Investments', filteredData.investments.length], ['Net Change', investmentNetChange],
        ] : [
          ['Transactions', paymentModeData.reduce((sum, item) => sum + item.count, 0)],
          ['Payment Methods', paymentModeData.length], ['Most Used Method', mostUsedPaymentMode?.name || '—'],
        ]),
      ];

      if (reportType === 'overview' || reportType === 'expenses') {
        csvRows.push(
          [],
          ['Expenses by Category'],
          ['Category', 'Amount (INR)', 'Share %', 'Entries'],
          ...expensesByCategory.map(category => [category.name, category.value, category.pct, category.count]),
          [],
          ['Expense Transactions'],
          ['Date', 'Category', 'Subcategory', 'Payment Mode', 'Amount (INR)', 'Notes'],
          ...sortedExpenses.map(expense => [
            formatDisplayDate(expense.date),
            expense.category,
            expense.subcategory || '',
            expense.paymentMode,
            expense.amount,
            expense.notes || '',
          ])
        );
      }

      if (reportType === 'overview' || reportType === 'income') {
        csvRows.push(
          [],
          ['Income by Source'],
          ['Source', 'Amount (INR)', 'Share %', 'Entries'],
          ...incomeByCategory.map(category => [category.name, category.value, category.pct, category.count]),
          [],
          ['Income Transactions'],
          ['Date', 'Category', 'Payment Mode', 'Amount (INR)', 'Notes'],
          ...sortedIncome.map(income => [
            formatDisplayDate(income.date),
            income.customCategory || income.category,
            income.paymentMode,
            income.amount,
            income.notes || '',
          ])
        );
      }

      if (reportType === 'overview' || reportType === 'savings') {
        csvRows.push([], ['Savings Goals'], ['Goal', 'Saved (INR)', 'Used (INR)', 'Available (INR)', 'Target (INR)', 'Progress %'],
          ...filteredData.savings.map(goal => [goal.name, goal.current || 0, goal.used_amount || 0, Math.max(0, (goal.current || 0) - (goal.used_amount || 0)), goal.target, goal.target > 0 ? Math.min(100, Math.round((Math.max(0, (goal.current || 0) - (goal.used_amount || 0)) / goal.target) * 100)) : 0]));
      }
      if (reportType === 'overview' || reportType === 'investments') {
        csvRows.push([], ['Investments by Type'], ['Type', 'Current (INR)', 'Share %', 'Holdings', 'Invested (INR)', 'Gain/Loss (INR)'],
          ...investmentsByType.map(t => [t.name, t.value, t.pct, t.count, t.invested, t.gain]));
        csvRows.push([], ['Investments'], ['Investment', 'Type', 'Invested (INR)', 'Current (INR)'],
          ...filteredData.investments.map(item => [item.name, item.customType || item.type, item.invested, item.current]));
      }
      if (reportType === 'overview' || reportType === 'payments') {
        csvRows.push([], ['Payment Methods'], ['Method', 'Amount (INR)', 'Share %', 'Transactions'],
          ...paymentModeData.map(item => [item.name, item.value, item.pct, item.count]));
        csvRows.push([], ['Account Wise'], ['Account', 'Income (INR)', 'Expenses (INR)', 'Net (INR)', 'Share %', 'Entries'],
          ...accountWise.map(a => [a.name, a.income, a.expenses, a.value, a.pct, a.count]));
      }

      const csvContent = `\uFEFF${csvRows.map(row => row.map(escapeCsvCell).join(',')).join('\r\n')}`;
      downloadFile(`${fileName}.csv`, csvContent, 'text/csv;charset=utf-8');
    } else if (exportFormat === 'pdf') {
      const doc = new jsPDF({ orientation: reportType === 'overview' || reportType === 'expenses' || reportType === 'income' ? 'landscape' : 'portrait' });
      const pageWidth = doc.internal.pageSize.width;
      doc.setFontSize(20);
      doc.setTextColor(40, 40, 40);
      doc.text(`Xpenzy ${reportTypes.find(type => type.id === reportType)?.label} Report`, pageWidth / 2, 20, { align: 'center' });
      doc.setFontSize(12);
      doc.setTextColor(100, 100, 100);
      doc.text(periodString, pageWidth / 2, 30, { align: 'center' });

      const pdfSummaryRows: string[][] = reportType === 'overview'
        ? [
            ['Total Income', currency(totals.income)],
            ['Total Expenses', currency(totals.expenses)],
            ['Net Cash Flow', currency(totals.netBalance)],
            ['Current Savings', currency(totals.savings)],
            ['Current Investments', currency(totals.investments)],
            ['Current Wealth', currency(totals.totalWealth)],
          ]
        : reportType === 'expenses'
            ? [
                ['Total Expenses', currency(totals.expenses)],
                ['Transactions', String(sortedExpenses.length)],
                ['Largest Category', expensesByCategory[0]?.name || '—'],
                ['Largest Category Amount', currency(expensesByCategory[0]?.value || 0)],
              ]
          : reportType === 'income'
              ? [['Total Income', currency(totals.income)], ['Transactions', String(sortedIncome.length)], ['Income Sources', String(incomeByCategory.length)]]
            : reportType === 'savings'
                ? [
                    ['Current Savings', currency(totals.savings)],
                    ['Goals', String(filteredData.savings.length)],
                    ['Goal Target', currency(savingsTarget)],
                    ['Goal Progress', `${savingsGoalProgress}%`],
                  ]
              : reportType === 'investments'
                  ? [
                      ['Current Investments', currency(totals.investments)],
                      ['Investments', String(filteredData.investments.length)],
                      ['Net Change', currency(investmentNetChange)],
                    ]
                : [
                    ['Transactions', String(paymentModeData.reduce((sum, item) => sum + item.count, 0))],
                    ['Payment Methods', String(paymentModeData.length)],
                      ['Most Used Method', mostUsedPaymentMode?.name || '—'],
                  ];

      let cursorY = 42;
      const addPdfTable = (title: string, headers: string[], rows: string[][]) => {
        if (rows.length === 0) return;
        if (cursorY > doc.internal.pageSize.height - 38) {
          doc.addPage();
          cursorY = 20;
        }
        doc.setFontSize(13);
        doc.setTextColor(40, 40, 40);
        doc.text(title, 14, cursorY);
        const tableStartY = cursorY + 5;
        autoTable(doc, {
          startY: tableStartY,
          head: [headers],
          body: rows,
          theme: 'striped',
          headStyles: { fillColor: [66, 139, 202] },
          styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak' },
          margin: { left: 14, right: 14 },
        });
        const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
        cursorY = (finalY ?? tableStartY) + 12;
      };

      addPdfTable('Summary', ['Metric', 'Value'], pdfSummaryRows);
      if (reportType === 'overview' || reportType === 'expenses') {
        addPdfTable('Expenses by Category', ['Category', 'Amount (INR)', 'Share', 'Entries'],
          expensesByCategory.map(category => [category.name, currency(category.value), `${category.pct}%`, String(category.count)]));
        addPdfTable('Expense Transactions',
          ['Date', 'Category', 'Subcategory', 'Payment Mode', 'Amount (INR)', 'Notes'],
          expenseRows);
      }
      if (reportType === 'overview' || reportType === 'income') {
        addPdfTable('Income by Source', ['Source', 'Amount (INR)', 'Share', 'Entries'],
          incomeByCategory.map(category => [category.name, currency(category.value), `${category.pct}%`, String(category.count)]));
        addPdfTable('Income Transactions',
          ['Date', 'Category', 'Payment Mode', 'Amount (INR)', 'Notes'],
          incomeRows);
      }
      if (reportType === 'overview' || reportType === 'savings') {
        addPdfTable('Savings Goals', ['Goal', 'Saved (INR)', 'Used (INR)', 'Available (INR)', 'Target (INR)'], savingsRows);
      }
      if (reportType === 'overview' || reportType === 'investments') {
        addPdfTable('Investments by Type', ['Type', 'Current (INR)', 'Share', 'Holdings', 'Invested (INR)', 'Gain/Loss (INR)'],
          investmentsByType.map(t => [t.name, currency(t.value), `${t.pct}%`, String(t.count), currency(t.invested), currency(t.gain)]));
        addPdfTable('Investments', ['Investment', 'Type', 'Invested (INR)', 'Current (INR)'], investmentRows);
      }
      if (reportType === 'overview' || reportType === 'payments') {
        addPdfTable('Payment Methods', ['Method', 'Amount (INR)', 'Share', 'Transactions'], paymentRows);
        addPdfTable('Account Wise', ['Account', 'Income (INR)', 'Expenses (INR)', 'Net (INR)', 'Share', 'Entries'],
          accountWise.map(a => [a.name, currency(a.income), currency(a.expenses), currency(a.value), `${a.pct}%`, String(a.count)]));
      }

      doc.save(`${fileName}.pdf`);
    }
  };

  return (
    <div className="mx-auto min-h-screen max-w-7xl space-y-3 bg-background px-4 pb-28 pt-4 sm:px-6 md:pb-8 animate-fade-in">
      <section className="overflow-hidden rounded-[24px] p-4 text-white shadow-lg" style={cardGradient}>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Reports</h1>
        <p className="mt-0.5 text-[13px] text-white/70">{isSnapshotReport ? 'Current balances' : `${formatDisplayDate(startDate)} – ${formatDisplayDate(endDate)}`}</p>
        <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/60">Money left in period</p>
        <p className="mt-1 text-[28px] font-extrabold leading-tight tabular-nums text-amber-300">{currency(totals.income - totals.expenses)}</p>
        <p className="mt-2 text-[13px] text-white/75">Income {currency(totals.income)} · Expenses {currency(totals.expenses)} · Wealth {currency(totals.totalWealth)}</p>
      </section>

      <Card className="overflow-hidden rounded-2xl border-border/60 bg-card shadow-sm">
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex items-center gap-2 overflow-x-auto pb-1" role="group" aria-label="Report type">
            {reportTypes.map(type => {
              const TypeIcon = type.icon;
              const selected = reportType === type.id;
              return <Button key={type.id} type="button" aria-pressed={selected} variant="ghost" className={'h-11 shrink-0 gap-2 rounded-xl px-3 ' + (selected ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')} onClick={() => setReportType(type.id)}><TypeIcon className="h-4 w-4" />{type.label}</Button>;
            })}
          </div>
          {isSnapshotReport ? (
            <p className="border-t border-border/60 pt-4 text-sm text-muted-foreground">
              Showing current {reportType} balances. Date filter does not apply here.
            </p>
          ) : (
          <div className="space-y-3 border-t border-border/60 pt-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2"><CalendarIcon className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Date range</h2></div>
              {dateRange !== 'thisMonth' && (
                <button type="button" onClick={() => selectPreset('thisMonth')} className="text-xs font-semibold text-primary underline-offset-2 hover:underline">Reset to this month</button>
              )}
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Date range">
              {[
                { label: 'This month', value: 'thisMonth' as DateRange },
                { label: 'Last month', value: 'lastMonth' as DateRange },
                { label: 'Last 7 days', value: 'last7Days' as DateRange },
                { label: 'Last 30 days', value: 'last30Days' as DateRange },
                { label: 'Last 90 days', value: 'last90Days' as DateRange },
                { label: 'This year (Jan–Dec)', value: 'thisYear' as DateRange },
                { label: 'Custom', value: 'custom' as DateRange },
              ].map(option => {
                const selected = dateRange === option.value;
                return (
                  <button key={option.value} type="button" aria-pressed={selected} onClick={() => selectPreset(option.value)}
                    className={'h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors ' + (selected
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'border border-border bg-background text-foreground hover:bg-muted')}>
                    {option.label}
                  </button>
                );
              })}
            </div>
            {dateRange === 'custom' && (
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <label className="min-w-0 space-y-1 text-xs font-semibold text-foreground">From
                  <input type="date" value={customStartDate ? format(customStartDate, 'yyyy-MM-dd') : ''} max={customEndDate ? format(customEndDate, 'yyyy-MM-dd') : undefined}
                    onChange={event => setCustomStartDate(event.target.value ? new Date(event.target.value + 'T00:00:00') : undefined)}
                    className="block h-12 w-full min-w-0 max-w-full appearance-none rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20" />
                </label>
                <label className="min-w-0 space-y-1 text-xs font-semibold text-foreground">To
                  <input type="date" value={customEndDate ? format(customEndDate, 'yyyy-MM-dd') : ''} min={customStartDate ? format(customStartDate, 'yyyy-MM-dd') : undefined}
                    onChange={event => setCustomEndDate(event.target.value ? new Date(event.target.value + 'T00:00:00') : undefined)}
                    className="block h-12 w-full min-w-0 max-w-full appearance-none rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20" />
                </label>
              </div>
            )}
            {customInvalid
              ? <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">Pick a From date and a To date (From must be before To). Showing the last valid range until then.</p>
              : <p className="text-sm text-muted-foreground">Showing <span className="font-semibold text-foreground">{formatDisplayDate(startDate)} – {formatDisplayDate(endDate)}</span> · updates instantly, same for every tab</p>}
          </div>
          )}
        </CardContent>
      </Card>

      {!hasData ? (
        <Card className="bg-gradient-card border-border/50 shadow-card">
          <CardContent className="p-12 text-center">
            <div className="text-muted-foreground">
              <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-primary/10 flex items-center justify-center">
                <FileText className="w-12 h-12 text-primary/50" />
              </div>
              <p className="text-xl font-medium mb-2">No data for this period</p>
              <p className="text-sm">Try selecting a different date range or add some transactions</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Report-specific KPIs */}
          <section aria-label={`${reportType} key metrics`} className={`grid grid-cols-2 gap-3 ${kpis.length >= 4 ? 'lg:grid-cols-4' : ''}`}>
            {kpis.map(kpi => <ReportKpi key={kpi.title} {...kpi} />)}
          </section>
          {reportType === 'overview' && (
            <section aria-label="Current balances" className="grid grid-cols-2 gap-3 rounded-xl border border-border/60 bg-card p-3 shadow-sm sm:grid-cols-3">
              {[
                ['Available savings', currency(totals.savings)],
                ['Current investments', currency(totals.investments)],
                ['Current wealth', currency(totals.totalWealth)],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-muted-foreground">{label}</p>
                  <p className="mt-1 truncate text-sm font-bold tracking-tight">{value}</p>
                </div>
              ))}
            </section>
          )}

          {/* Premium breakdowns: every type, chart + amount / % / count */}
          <div className="grid gap-3 lg:grid-cols-2">
            {(reportType === 'overview' || reportType === 'expenses') && (
              <SectionCard theme="rose" icon={TrendingDown} title="Expenses by category"
                total={currency(totals.expenses)}
                detail={`${filteredData.expenses.length} entries · biggest ${expensesByCategory[0]?.name || '—'}`}>
                {donutData.length > 0 && (
                  <div className="mb-4 flex items-center gap-3">
                    <div className="relative h-36 w-36 shrink-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={donutData} dataKey="value" nameKey="name" innerRadius={42} outerRadius={64} paddingAngle={2} strokeWidth={0}>
                            {donutData.map((entry, i) => <Cell key={entry.name} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />)}
                          </Pie>
                          <Tooltip contentStyle={chartTooltipStyle} formatter={(value: number, name: string) => [`${currency(value)} · ${totals.expenses ? Math.round((value / totals.expenses) * 100) : 0}%`, name]} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Spent</span>
                        <span className="text-sm font-extrabold tabular-nums">{currency(totals.expenses)}</span>
                      </div>
                    </div>
                    <ul className="min-w-0 flex-1 space-y-1.5">
                      {donutData.map((entry, i) => (
                        <li key={entry.name} className="flex items-center gap-2 text-[13px]">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: DONUT_COLORS[i % DONUT_COLORS.length] }} />
                          <span className="min-w-0 flex-1 truncate font-medium">{entry.name}</span>
                          <span className="shrink-0 font-bold tabular-nums">{totals.expenses ? Math.round((entry.value / totals.expenses) * 100) : 0}%</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <BreakdownRows rows={expensesByCategory} theme="rose" emptyText="No expenses in this period." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'income') && (
              <SectionCard theme="emerald" icon={TrendingUp} title="Income by source"
                total={currency(totals.income)}
                detail={`${filteredData.income.length} entries · ${incomeByCategory.length} sources`}>
                {monthlyBars.some(m => m.income > 0) && (
                  <div className="mb-4 h-36">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyBars} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={3}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                        <YAxis tickFormatter={compactRupee} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={44} />
                        <Tooltip contentStyle={chartTooltipStyle} formatter={(value: number, name: string) => [currency(value), name === 'income' ? 'Income' : 'Expenses']} labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel ?? ''} cursor={{ fill: 'hsl(var(--muted))', opacity: 0.4 }} />
                        <Bar dataKey="income" fill="#22c55e" radius={[5, 5, 0, 0]} maxBarSize={20} />
                        <Bar dataKey="expenses" fill="#f43f5e" radius={[5, 5, 0, 0]} maxBarSize={20} />
                      </BarChart>
                    </ResponsiveContainer>
                    <p className="mt-1 text-[11px] text-muted-foreground">Green income vs red expenses, month by month</p>
                  </div>
                )}
                <BreakdownRows rows={incomeByCategory} theme="emerald" emptyText="No income in this period." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'savings') && (
              <SectionCard theme="sky" icon={PiggyBank} title="Savings goals"
                total={currency(totals.savings)}
                detail={`${filteredData.savings.length} goals · ${savingsGoalProgress}% of ${currency(savingsTarget)} target`}>
                <BreakdownRows rows={savingsBreakdown} theme="sky" emptyText="No savings goals yet." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'investments') && (
              <SectionCard theme="amber" icon={Wallet} title="Investments by type"
                total={currency(totals.investments)}
                detail={`${filteredData.investments.length} holdings · ${investmentNetChange >= 0 ? 'Gain +' : 'Loss −'}${currency(Math.abs(investmentNetChange))}`}>
                {investmentsByType.length > 0 && (
                  <div className="mb-4 h-36">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={investmentsByType} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={3}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} interval={0} angle={-18} textAnchor="end" height={42} />
                        <YAxis tickFormatter={compactRupee} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={44} />
                        <Tooltip contentStyle={chartTooltipStyle} formatter={(value: number, name: string) => [currency(value), name === 'invested' ? 'Invested' : 'Current value']} cursor={{ fill: 'hsl(var(--muted))', opacity: 0.4 }} />
                        <Bar dataKey="invested" fill="#94a3b8" radius={[5, 5, 0, 0]} maxBarSize={20} />
                        <Bar dataKey="value" fill="#f59e0b" radius={[5, 5, 0, 0]} maxBarSize={20} />
                      </BarChart>
                    </ResponsiveContainer>
                    <p className="mt-1 text-[11px] text-muted-foreground">Grey invested vs gold current value, by type</p>
                  </div>
                )}
                <BreakdownRows rows={investmentsByType} theme="amber" emptyText="No investments yet." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'expenses' || reportType === 'income' || reportType === 'payments') && (
              <SectionCard theme="indigo" icon={CreditCard} title="Payment mode"
                total={currency(paymentModeData.reduce((sum, i) => sum + i.value, 0))}
                detail={`${paymentModeData.reduce((sum, i) => sum + i.count, 0)} transactions · money in + out`}>
                <BreakdownRows rows={paymentModeData} theme="indigo" emptyText="No payments in this period." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'expenses' || reportType === 'income' || reportType === 'payments') && (
              <SectionCard theme="teal" icon={Landmark} title="Account wise"
                total={currency(accountWise.reduce((sum, a) => sum + a.value, 0))}
                detail="Net = income − expenses, per account">
                <BreakdownRows rows={accountWise} theme="teal" emptyText="No account activity in this period." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'expenses') && (
              <div className="lg:col-span-2">
                <ChartCard title="Spending trend" subtitle={trendData.bucketDays === 1 ? 'How much you spent each day in this period' : 'How much you spent each week in this period'}>
                  {trendData.buckets.every(b => b.expenses === 0)
                    ? <ChartEmpty text="No spending in this period." />
                    : (
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={trendData.buckets} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                          <defs>
                            <linearGradient id="reportSpend" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.35} />
                              <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} minTickGap={36} />
                          <YAxis tickFormatter={compactRupee} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={44} />
                          <Tooltip contentStyle={chartTooltipStyle} formatter={(value: number) => [currency(value), 'Spent']} labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel ?? ''} />
                          <Area type="monotone" dataKey="expenses" stroke="#f43f5e" strokeWidth={2.5} fill="url(#reportSpend)" dot={false} activeDot={{ r: 4 }} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>)}
                </ChartCard>
              </div>
            )}
          </div>

          <Card className="rounded-2xl border-border/60 bg-card shadow-sm">
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold">Download {reportTypes.find(type => type.id === reportType)?.label.toLowerCase()} report</h2>
                <p className="text-xs text-muted-foreground">
                  {isSnapshotReport ? `Current balances as of ${formatDisplayDate(new Date())}.` : `For ${formatDisplayDate(startDate)} – ${formatDisplayDate(endDate)}.`} Excel (CSV), JSON and PDF include every breakdown above: category, source, goals, investment type, payment mode and account wise, with amount, % and count.
                </p>
              </div>
              <div className="grid w-full grid-cols-3 gap-2 sm:w-auto">
                <Button variant="outline" className="h-11 w-full px-2" onClick={() => exportData('csv')}>
                  <Download className="mr-1.5 h-4 w-4" aria-hidden />
                  Excel
                </Button>
                <Button variant="outline" className="h-11 w-full px-2" onClick={() => exportData('json')}>
                  <Download className="mr-1.5 h-4 w-4" aria-hidden />
                  JSON
                </Button>
                <Button variant="outline" className="h-11 w-full px-2" onClick={() => exportData('pdf')}>
                  <Download className="mr-1.5 h-4 w-4" aria-hidden />
                  PDF
                </Button>
              </div>
            </CardContent>
          </Card>
          {/* Charts Row */}
          <div className="space-y-4">
            {(reportType === 'overview' || reportType === 'expenses') && (
              <>
                <ReportTable
                  title="Expense transactions"
                  headers={['Date', 'Category', 'Subcategory', 'Payment mode', 'Amount', 'Notes']}
                  rows={expenseRows}
                  mobileTitleIndex={1}
                  mobileSubtitleIndices={[0, 2, 3, 5]}
                  mobileValueIndex={4}
                />
              </>
            )}

            {(reportType === 'overview' || reportType === 'income') && (
              <>
                <ReportTable
                  title="Income transactions"
                  headers={['Date', 'Category', 'Payment mode', 'Amount', 'Notes']}
                  rows={incomeRows}
                  mobileTitleIndex={1}
                  mobileSubtitleIndices={[0, 2, 4]}
                  mobileValueIndex={3}
                />
              </>
            )}

            {(reportType === 'overview' || reportType === 'payments') && (
              <>
              <ReportTable
                title="Payment methods"
                headers={['Method', 'Amount', 'Share', 'Transactions']}
                rows={paymentRows}
                mobileSubtitleIndices={[2, 3]}
                mobileValueIndex={1}
              />
              <ReportTable
                title="Account wise"
                headers={['Account', 'Income', 'Expenses', 'Net', 'Share', 'Entries']}
                rows={accountWise.map(a => [a.name, currency(a.income), currency(a.expenses), currency(a.value), `${a.pct}%`, String(a.count)])}
                mobileSubtitleIndices={[1, 2, 4, 5]}
                mobileValueIndex={3}
              />
              </>
            )}

          </div>

          {reportType === 'savings' && (
            <ReportTable
              title="Savings goals"
              headers={['Goal', 'Saved', 'Used', 'Available', 'Target']}
              rows={savingsRows}
              mobileSubtitleIndices={[1, 2, 4]}
              mobileValueIndex={3}
            />
          )}
          {reportType === 'investments' && (
            <ReportTable
              title="Investments"
              headers={['Investment', 'Type', 'Invested', 'Current']}
              rows={investmentRows}
              mobileSubtitleIndices={[1, 2]}
              mobileValueIndex={3}
            />
          )}

        </>
      )}
    </div>
  );
};
