import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { categoryDisplay } from '@/lib/categoryTaxonomy';
import { useCardGradient } from '@/lib/cardColors';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FileText, Download, Sparkles, TrendingUp, TrendingDown, IndianRupee, ArrowUpRight, ArrowDownRight, Wallet, Layers3, ReceiptText, CreditCard, PiggyBank, Landmark, Info, ChevronRight, X, type LucideIcon } from 'lucide-react';
import { useFinancial } from '@/contexts/FinancialContext';
import { FinancialLoadGate, FinancialLoadNotice } from '@/components/layout/PageSkeleton';
import { useMemo, useState } from 'react';
import { format, startOfMonth, endOfMonth, startOfDay, endOfDay, subMonths, startOfYear, endOfYear, subDays, addDays, addMonths, differenceInCalendarDays } from 'date-fns';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell, AreaChart, Area } from 'recharts';
import { formatDisplayDate } from '@/lib/dateFormat';
import { ACTUAL_CASH_LEFT_FORMULA, NET_WORTH_FORMULA, formatSavingsRate, moneyForRange, netWorthSnapshot } from '@/lib/moneySelectors';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdBanner } from '@/components/ads/AdBanner';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { allocatePercentages, groupReportExpenses, groupedOtherReportExpenses } from '@/lib/reportCategoryDrilldown';
import type { ExpenseEntry } from '@/types/financial';

type DateRange = 'thisMonth' | 'lastMonth' | 'last7Days' | 'last30Days' | 'last90Days' | 'thisYear' | 'custom';
type ReportType = 'overview' | 'expenses' | 'income' | 'savings' | 'investments' | 'payments';
const reportTypes: { id: ReportType; label: string; description: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', description: 'Your complete financial snapshot', icon: FileText },
  { id: 'expenses', label: 'Expenses', description: 'Spending totals by category and all transactions', icon: TrendingDown },
  { id: 'income', label: 'Income', description: 'Income totals by source and all transactions', icon: TrendingUp },
  { id: 'savings', label: 'Savings', description: 'Current saved in goals, plus added in period', icon: IndianRupee },
  { id: 'investments', label: 'Investments', description: 'Current value and profit, plus added in period', icon: Wallet },
  { id: 'payments', label: 'Payment methods', description: 'Transactions grouped by payment method', icon: CreditCard },
];

const currency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
}).format(amount);
// Exact paise when present, so parts add to the total (no ₹1 gap).
const currencyExact = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
  minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  maximumFractionDigits: 2,
}).format(amount);

const ReportKpi = ({ title, value, detail, icon: Icon, tone }: {
  title: string; value: string; detail: string; icon: LucideIcon; tone: 'green' | 'red' | 'blue' | 'violet' | 'amber';
}) => {
  const tones = {
    green: 'from-emerald-400/30 to-teal-400/10 text-emerald-200',
    red: 'from-rose-400/30 to-orange-400/10 text-rose-200',
    blue: 'from-sky-400/30 to-blue-500/10 text-sky-200',
    violet: 'from-violet-400/30 to-fuchsia-400/10 text-violet-200',
    amber: 'from-amber-300/35 to-orange-400/10 text-amber-200',
  };
  return (
    <div className={`min-w-[8.5rem] flex-1 rounded-2xl border border-white/15 bg-gradient-to-br p-2.5 shadow-inner backdrop-blur-sm ${tones[tone]}`}>
      <div className="flex items-center gap-1.5">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-white/65">{title}</p>
      </div>
      <p className="mt-1 truncate text-base font-extrabold leading-tight tabular-nums text-white">{value}</p>
      <p className="truncate text-[10px] text-white/60">{detail}</p>
    </div>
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
const compactRupee = (v: number) => {
  const sign = v < 0 ? '−' : '';
  const abs = Math.abs(v);
  return abs >= 100000 ? `${sign}₹${(abs / 100000).toFixed(1)}L`
    : abs >= 1000 ? `${sign}₹${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`
    : `${sign}₹${Math.round(abs)}`;
};
const pctLabel = (pct: number, value: number) => value > 0 && pct === 0 ? '<1%' : `${pct}%`;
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

type BreakdownRow = { name: string; value: number; count: number; pct: number; barPct?: number; sub?: string; entries?: ExpenseEntry[] };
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
        <div className="flex items-start gap-3">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-lg ${t.tile}`}><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-[15px] font-extrabold uppercase leading-tight tracking-wide">{title}</h2>
            <p className="mt-0.5 break-words text-xs leading-relaxed text-muted-foreground">{detail}</p>
          </div>
          <p className={`max-w-[42%] shrink-0 break-words text-right text-base font-extrabold tabular-nums sm:text-lg ${t.text}`}>{total}</p>
        </div>
        <div className="mt-4">{children}</div>
      </CardContent>
    </Card>
  );
};

// Data rows: name · amount · % · count, with animated share bar.
const BreakdownRows = ({ rows, theme, emptyText, valueLabel = '', onRowClick, scrollable = false }: {
  rows: BreakdownRow[]; theme: SectionTheme; emptyText: string; valueLabel?: string;
  onRowClick?: (row: BreakdownRow) => void; scrollable?: boolean;
}) => {
  if (rows.length === 0) return <ChartEmpty text={emptyText} />;
  return (
    <ul className={scrollable
      ? 'max-h-[24rem] space-y-2.5 overflow-y-auto overscroll-contain pr-1.5 [scrollbar-width:thin] [scrollbar-color:hsl(var(--muted-foreground)/0.45)_transparent]'
      : 'space-y-2.5'} aria-label={scrollable ? 'Category list, scroll for more' : undefined}>
      {rows.map((row, i) => {
        const content = (<>
          <div className="min-w-0">
            <span className="block break-words text-[13px] font-semibold leading-snug">{row.name}</span>
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
              <span className="text-[13px] font-extrabold text-foreground">{currencyExact(row.value)}{valueLabel}</span>
              <span className="font-bold">{pctLabel(row.pct, row.value)}</span>
              <span className="inline-flex items-center gap-0.5">
                {row.count} {row.count === 1 ? 'entry' : 'entries'}
                {onRowClick && <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />}
              </span>
            </span>
          </div>
          {row.sub && <p className="mt-0.5 break-words text-[11px] leading-relaxed text-muted-foreground">{row.sub}</p>}
          <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/10" aria-hidden>
            <div className={`h-full rounded-full bg-gradient-to-r ${SECTION_THEMES[theme].bar} transition-all duration-700`}
              style={{ width: `${(row.barPct ?? row.pct) > 0 && (row.barPct !== undefined || row.value > 0) ? Math.max(2, Math.min(100, row.barPct ?? row.pct)) : 0}%`, transitionDelay: `${i * 60}ms` }} />
          </div>
        </>);
        return (
          <li key={row.name}>
            {onRowClick ? (
              <button type="button" onClick={() => onRowClick(row)}
                aria-label={`View ${row.count} ${row.count === 1 ? 'entry' : 'entries'} in ${row.name}`}
                className="block w-full min-w-0 rounded-2xl px-2 py-2 text-left transition hover:bg-black/[0.035] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 active:bg-black/[0.06] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.08]">
                {content}
              </button>
            ) : <div className="px-2 py-1">{content}</div>}
          </li>
        );
      })}
    </ul>
  );
};

export const Reports = ({ initialReportType = 'overview' }: { initialReportType?: ReportType }) => {
  const { data, hasCompleteSnapshot } = useFinancial();
  const cardGradient = useCardGradient('reports');
  const [reportType, setReportType] = useState<ReportType>(initialReportType);
  // One shared date filter for every tab, so switching tabs never resets it.
  const [dateRange, setDateRangeState] = useState<DateRange>('thisMonth');
  const [customStartDate, setCustomStartDate] = useState<Date | undefined>(undefined);
  const [customEndDate, setCustomEndDate] = useState<Date | undefined>(undefined);
  const [showReportInfo, setShowReportInfo] = useState(false);
  const [selectedCategoryRow, setSelectedCategoryRow] = useState<BreakdownRow | null>(null);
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
    setSelectedCategoryRow(null);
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

  // Period money via the shared selector. Reports is historical:
  // include every entry in the selected period so header, donut,
  // legend and breakdown reconcile even if an account was reset
  // after that period. Actual cash left / savings rate formulas:
  // cash left = income - expenses - savings added - investments added;
  // savings rate = (savings added + investments added) / income.
  const periodMoney = useMemo(
    () => moneyForRange(data, format(startDate, 'yyyy-MM-dd'), format(endDate, 'yyyy-MM-dd'), { includePreOpeningHistory: true }),
    [data, startDate, endDate],
  );
  // Net worth = accounts + investments. Savings goals are allocated
  // inside accounts, never added again.
  const snapshot = useMemo(() => netWorthSnapshot(data), [data]);

  const totals = useMemo(() => ({
    income: periodMoney.income,
    expenses: periodMoney.expenses,
    savingsAdded: periodMoney.savingsAdded,
    investmentsAdded: periodMoney.investmentsAdded,
    setAside: periodMoney.setAside,
    cashLeft: periodMoney.cashLeft,
    savingsRatePercent: periodMoney.savingsRatePercent,
    // Current snapshot values:
    savings: snapshot.savingsInGoals,
    investments: snapshot.investmentsValue,
    investmentsInvested: snapshot.investmentsInvested,
    investmentsProfit: snapshot.investmentsProfit,
    accountsBalance: snapshot.accountsBalance,
    freeBalance: snapshot.freeBalance,
    unmappedGoalMoney: snapshot.unmappedGoalMoney,
    goalsExceedAccounts: snapshot.goalsExceedAccounts,
    receivable: snapshot.receivable,
    payable: snapshot.payable,
    netWorth: snapshot.netWorth,
  }), [periodMoney, snapshot]);

  // Breakdowns: every type with amount, % share and entry count.
  const breakdown = (entries: { name: string; amount: number }[]): BreakdownRow[] => {
    const map = new Map<string, { value: number; count: number }>();
    entries.forEach(e => {
      const cur = map.get(e.name) || { value: 0, count: 0 };
      map.set(e.name, { value: cur.value + e.amount, count: cur.count + 1 });
    });
    const rows = Array.from(map.entries())
      .map(([name, v]) => ({ name, value: v.value, count: v.count, pct: 0 }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
    const percentages = allocatePercentages(rows.map(row => row.value));
    rows.forEach((row, index) => { row.pct = percentages[index]; });
    return rows;
  };
  const expensesByCategory = useMemo<BreakdownRow[]>(
    () => groupReportExpenses(filteredData.expenses, e => categoryDisplay(e.category, e.subcategory).detail),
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
    const rows = Array.from(map.entries())
      .map(([name, v]) => ({
        name, value: v.income - v.expenses, count: v.count, pct: 0, barPct: 0,
        sub: `In ${currencyExact(v.income)} · Out ${currencyExact(v.expenses)}`,
        expenses: v.expenses, income: v.income,
      }))
      .sort((a, b) => (b.expenses + b.income) - (a.expenses + a.income) || a.name.localeCompare(b.name));
    const percentages = allocatePercentages(rows.map(row => row.expenses + row.income));
    rows.forEach((row, index) => { row.pct = percentages[index]; row.barPct = percentages[index]; });
    return rows;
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
    const rows = Array.from(map.entries())
      .map(([name, v]) => ({
        name, value: v.current, count: v.count, pct: 0,
        invested: v.invested, gain: v.current - v.invested,
        sub: `Invested ${currencyExact(v.invested)} · ${v.current - v.invested >= 0 ? 'Gain +' : 'Loss −'}${currencyExact(Math.abs(v.current - v.invested))}`,
      }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
    const percentages = allocatePercentages(rows.map(row => row.value));
    rows.forEach((row, index) => { row.pct = percentages[index]; });
    return rows;
  }, [filteredData.investments]);
  // Savings rate: (savings added + investments added) / income for the
  // period; null (shown as —) when there is no income. Same as Home.
  const savingsRate = totals.savingsRatePercent;

  // Income vs expenses for the selected period only. Long custom
  // periods are grouped into month buckets so no month is silently cut.
  const monthlyBars = useMemo(() => {
    const latestEntry = [...data.income, ...data.expenses]
      .map(item => parseLocalDate(item.date))
      .filter(date => date >= startDate && date <= endDate)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    const chartEnd = endDate > new Date() && (!latestEntry || latestEntry < new Date())
      ? new Date() : endDate;
    const firstMonth = startOfMonth(startDate);
    const endMonth = startOfMonth(chartEnd < startDate ? startDate : chartEnd);
    const span = Math.max(1, (endMonth.getFullYear() - firstMonth.getFullYear()) * 12 + endMonth.getMonth() - firstMonth.getMonth() + 1);
    const bucketMonths = Math.ceil(span / 12);
    const count = Math.ceil(span / bucketMonths);
    return Array.from({ length: count }, (_, i) => {
      const bucketStart = addMonths(firstMonth, i * bucketMonths);
      const bucketEnd = endOfMonth(addMonths(bucketStart, bucketMonths - 1));
      const rangeStart = bucketStart < startDate ? startDate : bucketStart;
      const rangeEnd = bucketEnd > endDate ? endDate : bucketEnd;
      const sum = (items: { date: string; amount: number }[]) =>
        filterByDate(items, rangeStart, rangeEnd).reduce((total, item) => total + item.amount, 0);
      const sameYear = bucketStart.getFullYear() === endMonth.getFullYear() && span <= 12;
      return {
        label: bucketMonths === 1 ? format(bucketStart, sameYear ? 'MMM' : "MMM ''yy") : format(bucketStart, "MMM ''yy"),
        fullLabel: bucketMonths === 1 ? format(bucketStart, 'MMMM yyyy') : `${format(rangeStart, 'd MMM yyyy')} – ${format(rangeEnd, 'd MMM yyyy')}`,
        income: sum(data.income), expenses: sum(data.expenses),
      };
    });
  }, [data.income, data.expenses, startDate, endDate]);

  // Category donut: top 5 + Other.
  const donutOther = useMemo(
    () => groupedOtherReportExpenses(expensesByCategory, totals.expenses),
    [expensesByCategory, totals.expenses]);
  const donutData = useMemo<BreakdownRow[]>(() => {
    const rows = donutOther && donutOther.value > 0
      ? [...expensesByCategory.slice(0, 5), donutOther]
      : expensesByCategory.slice(0, 6);
    const percentages = allocatePercentages(rows.map(row => row.value));
    return rows.map((row, index) => ({ ...row, pct: percentages[index] }));
  }, [expensesByCategory, donutOther]);

  // Spending trend: daily for short periods, weekly buckets for long ones.
  const trendData = useMemo(() => {
    const latestEntry = [...filteredData.expenses, ...filteredData.income]
      .map(item => parseLocalDate(item.date))
      .sort((a, b) => b.getTime() - a.getTime())[0];
    const chartEnd = endDate > new Date() && (!latestEntry || latestEntry < new Date())
      ? endOfDay(new Date()) : endDate;
    const days = differenceInCalendarDays(chartEnd, startDate) + 1;
    const bucketDays = days <= 62 ? 1 : 7;
    const buckets: { label: string; fullLabel: string; expenses: number; income: number }[] = [];
    for (let cursor = startOfDay(startDate); cursor <= chartEnd; cursor = addDays(cursor, bucketDays)) {
      const bucketEnd = endOfDay(addDays(cursor, bucketDays - 1)) > chartEnd
        ? chartEnd : endOfDay(addDays(cursor, bucketDays - 1));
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
  const investmentNetChange = totals.investmentsProfit;
  const mostUsedPaymentMode = paymentModeData[0];

  const kpis = useMemo(() => {
    const cashLeftKpi = { title: 'Period flow left', value: currency(totals.cashLeft), detail: ACTUAL_CASH_LEFT_FORMULA, icon: totals.cashLeft >= 0 ? ArrowUpRight : ArrowDownRight, tone: totals.cashLeft >= 0 ? 'blue' as const : 'red' as const };
    const savingsRateKpi = { title: 'Savings rate', value: formatSavingsRate(savingsRate), detail: savingsRate === null ? 'Add income in this period' : 'Saved + invested ÷ income', icon: IndianRupee, tone: 'amber' as const };
    const overview = [
      { title: 'Income', value: currency(totals.income), detail: `${filteredData.income.length} transaction${filteredData.income.length === 1 ? '' : 's'} in period`, icon: TrendingUp, tone: 'green' as const },
      { title: 'Expenses', value: currency(totals.expenses), detail: `${filteredData.expenses.length} transaction${filteredData.expenses.length === 1 ? '' : 's'} in period`, icon: TrendingDown, tone: 'red' as const },
      { title: 'Savings added', value: currency(totals.savingsAdded), detail: 'Moved to goals in period', icon: PiggyBank, tone: 'blue' as const },
      { title: 'Investments added', value: currency(totals.investmentsAdded), detail: 'Moved to holdings in period', icon: Wallet, tone: 'violet' as const },
      savingsRateKpi,
    ];
    switch (reportType) {
      case 'expenses': return [
        { title: 'Largest category', value: expensesByCategory[0]?.name || '—', detail: expensesByCategory[0] ? currency(expensesByCategory[0].value) : 'No spending recorded', icon: Layers3, tone: 'amber' as const },
        cashLeftKpi, savingsRateKpi,
      ];
      case 'income': return [
        { title: 'Income sources', value: String(incomeByCategory.length), detail: 'Categories in this period', icon: Layers3, tone: 'blue' as const },
        cashLeftKpi, savingsRateKpi,
      ];
      case 'savings':
        return [
          { title: 'Added in period', value: currency(totals.savingsAdded), detail: 'Moved to goals in period', icon: PiggyBank, tone: 'green' as const },
          { title: 'Goal progress', value: `${savingsGoalProgress}%`, detail: `Of ${currency(savingsTarget)} total target · snapshot`, icon: Layers3, tone: 'blue' as const },
          savingsRateKpi,
        ];
      case 'investments':
        return [
          { title: investmentNetChange >= 0 ? 'Profit' : 'Loss', value: `${investmentNetChange >= 0 ? '+' : '−'}${currency(Math.abs(investmentNetChange))}`, detail: 'Current value − invested · snapshot', icon: investmentNetChange >= 0 ? ArrowUpRight : ArrowDownRight, tone: investmentNetChange >= 0 ? 'green' as const : 'red' as const },
          { title: 'Added in period', value: currency(totals.investmentsAdded), detail: 'Moved to holdings in period', icon: Wallet, tone: 'violet' as const },
          { title: 'Invested', value: currency(totals.investmentsInvested), detail: `${filteredData.investments.length} holdings · snapshot`, icon: Layers3, tone: 'blue' as const },
        ];
      case 'payments': {
        return [
          { title: 'Transactions', value: String(paymentModeData.reduce((sum, item) => sum + item.count, 0)), detail: `${paymentModeData.length} payment methods`, icon: ReceiptText, tone: 'blue' as const },
          { title: 'Most used', value: mostUsedPaymentMode?.name || '—', detail: mostUsedPaymentMode ? `${mostUsedPaymentMode.count} transactions · ${currency(mostUsedPaymentMode.value)}` : 'No payments recorded', icon: Wallet, tone: 'violet' as const },
          cashLeftKpi,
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
      categoryDisplay(expense.category, expense.subcategory).detail,
      categoryDisplay(expense.category, expense.subcategory).label,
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
  const paymentRows = paymentModeData.map(item => [item.name, currencyExact(item.value), pctLabel(item.pct, item.value), String(item.count)]);

  // Export function
  const exportData = async (exportFormat: 'csv' | 'json' | 'pdf') => {
    const reportDate = new Date();
    const asOfDate = format(reportDate, 'yyyy-MM-dd');
    const periodString = `Period ${formatDisplayDate(startDate)} - ${formatDisplayDate(endDate)} · Current snapshot as of ${formatDisplayDate(reportDate)}`;
    const fileName = `xpenzy-${reportType}-report-${format(startDate, 'yyyy-MM-dd')}-to-${format(endDate, 'yyyy-MM-dd')}`;
    const summary = reportType === 'overview'
      ? {
          period: {
            income: totals.income,
            expenses: totals.expenses,
            savingsAdded: totals.savingsAdded,
            investmentsAdded: totals.investmentsAdded,
            actualCashLeft: totals.cashLeft,
            actualCashLeftFormula: ACTUAL_CASH_LEFT_FORMULA,
            savingsRatePercent: totals.savingsRatePercent,
          },
          currentSnapshot: {
            accountsBalance: totals.accountsBalance,
            savingsAllocatedInsideAccounts: totals.savings,
            freeBalance: totals.freeBalance,
            investmentsValue: totals.investments,
            netWorth: totals.netWorth,
            netWorthFormula: NET_WORTH_FORMULA,
          },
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
                  currentSavedInGoals: totals.savings,
                  addedInPeriod: totals.savingsAdded,
                  goalCount: filteredData.savings.length,
                  goalTarget: savingsTarget,
                  goalProgressPercent: savingsGoalProgress,
                }
            : reportType === 'investments'
                ? { currentInvestmentsValue: totals.investments, invested: totals.investmentsInvested, profitLoss: investmentNetChange, addedInPeriod: totals.investmentsAdded, investmentCount: filteredData.investments.length }
                : {
                    transactionCount: paymentModeData.reduce((sum, item) => sum + item.count, 0),
                    paymentMethodCount: paymentModeData.length,
                    mostUsedPaymentMode: mostUsedPaymentMode?.name || null,
                  };
    const reportData = {
      reportType,
      generatedAt: new Date().toISOString(),
      period: {
        startDate: format(startDate, 'yyyy-MM-dd'),
        endDate: format(endDate, 'yyyy-MM-dd'),
      },
      snapshotAsOfDate: asOfDate,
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
        ['Period / snapshot', periodString],
        [],
        ['Summary'],
        ['Metric', 'Value'],
        ...(reportType === 'overview' ? [
          ['Total Income (period)', totals.income], ['Total Expenses (period)', totals.expenses],
          ['Savings Added (period)', totals.savingsAdded], ['Investments Added (period)', totals.investmentsAdded],
          ['Period Flow Left', totals.cashLeft], ['Actual Cash Left Today (accounts - goals)', totals.freeBalance], ['Accounts Balance Today', totals.accountsBalance], ['Savings Rate % (period)', totals.savingsRatePercent ?? ''],
          ['Accounts Balance (snapshot)', totals.accountsBalance], ['Savings Allocated Inside Accounts (snapshot)', totals.savings], ['Free Balance (snapshot)', totals.freeBalance],
          ['Investments Value (snapshot)', totals.investments], ['Net Worth (snapshot)', totals.netWorth],
        ] : reportType === 'expenses' ? [
          ['Total Expenses', totals.expenses], ['Transactions', sortedExpenses.length],
          ['Largest Category', expensesByCategory[0]?.name || '—'],
          ['Largest Category Amount', expensesByCategory[0]?.value || 0],
        ] : reportType === 'income' ? [
          ['Total Income', totals.income], ['Transactions', sortedIncome.length], ['Income Sources', incomeByCategory.length],
        ] : reportType === 'savings' ? [
          ['Current Saved in Goals (snapshot)', totals.savings], ['Added in Period', totals.savingsAdded], ['Goals', filteredData.savings.length],
          ['Goal Target', savingsTarget], ['Goal Progress', `${savingsGoalProgress}%`],
        ] : reportType === 'investments' ? [
          ['Current Investments Value (snapshot)', totals.investments], ['Invested (snapshot)', totals.investmentsInvested], ['Profit/Loss (snapshot)', investmentNetChange], ['Added in Period', totals.investmentsAdded], ['Investments', filteredData.investments.length],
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
            categoryDisplay(expense.category, expense.subcategory).detail,
            categoryDisplay(expense.category, expense.subcategory).label,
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
      // Load the PDF library only when exporting, not on app open.
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'), import('jspdf-autotable'),
      ]);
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
            ['Total Income (period)', currency(totals.income)],
            ['Total Expenses (period)', currency(totals.expenses)],
            ['Savings Added (period)', currency(totals.savingsAdded)],
            ['Investments Added (period)', currency(totals.investmentsAdded)],
            ['Actual Cash Left (period)', currency(totals.cashLeft)],
            ['Savings Rate (period)', formatSavingsRate(totals.savingsRatePercent)],
            ['Accounts Balance (snapshot)', currency(totals.accountsBalance)],
            ['Savings Allocated Inside Accounts (snapshot)', currency(totals.savings)], ['Free Balance (snapshot)', currency(totals.freeBalance)],
            ['Investments Value (snapshot)', currency(totals.investments)],
            ['Net Worth (snapshot)', currency(totals.netWorth)],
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
                    ['Current Saved in Goals (snapshot)', currency(totals.savings)],
                    ['Added in Period', currency(totals.savingsAdded)],
                    ['Goals', String(filteredData.savings.length)],
                    ['Goal Target', currency(savingsTarget)],
                    ['Goal Progress', `${savingsGoalProgress}%`],
                  ]
              : reportType === 'investments'
                  ? [
                      ['Current Investments Value (snapshot)', currency(totals.investments)],
                      ['Invested (snapshot)', currency(totals.investmentsInvested)],
                      ['Profit/Loss (snapshot)', currency(investmentNetChange)],
                      ['Added in Period', currency(totals.investmentsAdded)],
                      ['Investments', String(filteredData.investments.length)],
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
        const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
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

  // Hero amount follows the selected tab. Period amounts use the date
  // filter; savings/investments hero amounts are the current snapshot
  // (today), with the amount added in the period shown alongside.
  const hero = (() => {
    switch (reportType) {
      case 'expenses': return {
        label: 'Total expenses · period', value: totals.expenses,
        detail: `${filteredData.expenses.length} entries · Actual cash left ${currency(totals.cashLeft)}`,
      };
      case 'income': return {
        label: 'Total income · period', value: totals.income,
        detail: `${filteredData.income.length} entries · ${incomeByCategory.length} sources · Actual cash left ${currency(totals.cashLeft)}`,
      };
      case 'savings': return {
        label: 'Saved in goals · today', value: totals.savings,
        detail: `Added ${currency(totals.savingsAdded)} · ${filteredData.savings.length} goals`,
      };
      case 'investments': return {
        label: 'Investments value · today', value: totals.investments,
        detail: `${investmentNetChange >= 0 ? 'Profit +' : 'Loss −'}${currency(Math.abs(investmentNetChange))} · Added ${currency(totals.investmentsAdded)}`,
      };
      case 'payments': return {
        label: 'Money moved · period', value: totals.income + totals.expenses,
        detail: `Income ${currency(totals.income)} · Expenses ${currency(totals.expenses)}`,
      };
      default: return data.accounts.some(a => a.isActive) ? {
        label: 'Actual cash left · today', value: totals.freeBalance,
        detail: `Accounts ${currency(totals.accountsBalance)} − goals ${currency(totals.savings)} · Period flow ${currency(totals.cashLeft)}`,
      } : {
        label: 'Period flow left', value: totals.cashLeft,
        detail: `Income ${currency(totals.income)} · Expenses ${currency(totals.expenses)} · Add an account for actual balance`,
      };
    }
  })();

  if (!hasCompleteSnapshot) return <FinancialLoadGate label="reports" />;

  return (
    <div className="mx-auto max-w-7xl space-y-2.5 bg-background px-4 pb-4 pt-3 sm:px-6 md:pb-8 animate-fade-in">
      <FinancialLoadNotice />
      <section className="overflow-hidden rounded-[24px] p-3.5 text-white shadow-lg sm:p-4" style={cardGradient}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold tracking-tight sm:text-xl">Reports</h1>
            <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-white/60">
              <span>{hero.label}</span>
              <button type="button" onClick={() => setShowReportInfo(v => !v)} aria-expanded={showReportInfo} aria-label="Report details" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/85 active:scale-95">
                <Info className="h-3.5 w-3.5" aria-hidden />
              </button>
            </p>
            <p className="break-words text-[28px] font-extrabold leading-tight tabular-nums text-amber-300">{currencyExact(hero.value)}</p>
            <p className="break-words text-xs font-medium tabular-nums text-white">{hero.detail}</p>
            {reportType === 'overview' && (
              <>
                <p className="break-words text-xs font-medium tabular-nums text-white">Net worth <b className="text-amber-300">{currencyExact(totals.netWorth)}</b> · Accounts {currencyExact(totals.accountsBalance)} + Investments {currencyExact(totals.investments)} + To receive {currencyExact(totals.receivable)} − To pay {currencyExact(totals.payable)}</p>
                <p className="break-words text-[11px] font-medium tabular-nums text-white/90">Goals {currencyExact(totals.savings)} inside accounts · Free {currencyExact(totals.freeBalance)}</p>
              </>
            )}
          </div>
          <span className="max-w-[46%] shrink-0 break-words rounded-full text-center border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white/85 backdrop-blur-sm">
            {formatDisplayDate(startDate)} – {formatDisplayDate(endDate)}
          </span>
        </div>
        {showReportInfo && (
          <div className="mt-2.5 space-y-1 rounded-2xl bg-white/10 p-2.5 text-[11px] leading-4 text-white/75">
            <p>Actual cash left today = accounts − goals allocated. Opening balance is existing money, not income.</p>
            <p className="tabular-nums">Period flow: {ACTUAL_CASH_LEFT_FORMULA}: {currency(totals.income)} − {currency(totals.expenses)} − {currency(totals.savingsAdded)} − {currency(totals.investmentsAdded)} = {currency(totals.cashLeft)}</p>
            <p className="tabular-nums">Savings added {currency(totals.savingsAdded)} · Investments added {currency(totals.investmentsAdded)} · Savings rate {formatSavingsRate(savingsRate)}</p>
            <p>{NET_WORTH_FORMULA}. Goals are inside accounts, not added again. Free = accounts − goals.</p>
            {totals.goalsExceedAccounts && <p className="text-amber-200/90">Goals exceed accounts — assign goals to where kept or add missing account balance.</p>}
            {totals.unmappedGoalMoney > 0 && <p className="text-amber-200/90">{currency(totals.unmappedGoalMoney)} goal money not assigned to an account yet.</p>}
            <p>Net worth is today, not the selected period.</p>
          </div>
        )}
        {reportType !== 'overview' && (
          <div aria-label={`${reportType} key metrics`} className="mt-2.5 flex gap-2 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {kpis.map(kpi => <ReportKpi key={kpi.title} {...kpi} />)}
          </div>
        )}
      </section>

      {/* One-row toolbar: report tabs + date chips in a single scroll row. Period is shown once, in the hero. */}
      <div className="rounded-2xl border border-border/60 bg-card p-2 shadow-sm">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <p className="text-xs font-semibold text-muted-foreground">Report type and period</p>
          <Button type="button" size="sm" className="group h-11 shrink-0 gap-2 rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-600 to-emerald-800 py-1 pl-1 pr-3.5 font-bold text-white shadow-md shadow-emerald-700/25 ring-1 ring-amber-300/70 transition hover:-translate-y-0.5 hover:shadow-lg active:scale-95"
            onClick={() => window.dispatchEvent(new Event('xpenzy:open-ai'))}>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/35"><Sparkles className="h-4 w-4 text-amber-200 transition-transform group-hover:rotate-12" strokeWidth={2.3} aria-hidden /></span> Ask AI
          </Button>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-wrap lg:overflow-visible">
          <div className="flex shrink-0 items-center gap-1.5 lg:shrink lg:flex-wrap" role="group" aria-label="Report type">
            {reportTypes.map(type => {
              const TypeIcon = type.icon;
              const selected = reportType === type.id;
              return <Button key={type.id} type="button" data-tour={type.id === 'overview' ? 'reports-filter' : undefined} aria-pressed={selected} variant="ghost" className={'h-9 shrink-0 gap-1.5 rounded-full px-3 text-[13px] ' + (selected ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')} onClick={() => { setSelectedCategoryRow(null); setReportType(type.id); }}><TypeIcon className="h-3.5 w-3.5" />{type.label}</Button>;
            })}
          </div>
          {(
            <>
              <span aria-hidden className="h-6 w-px shrink-0 bg-border" />
              <div className="flex shrink-0 items-center gap-1.5 lg:shrink lg:flex-wrap" role="group" aria-label="Date range">
                {[
                  { label: 'This month', value: 'thisMonth' as DateRange },
                  { label: 'Last month', value: 'lastMonth' as DateRange },
                  { label: '7 days', value: 'last7Days' as DateRange },
                  { label: '30 days', value: 'last30Days' as DateRange },
                  { label: '90 days', value: 'last90Days' as DateRange },
                  { label: 'This year', value: 'thisYear' as DateRange },
                  { label: 'Custom', value: 'custom' as DateRange },
                ].map(option => {
                  const selected = dateRange === option.value;
                  return (
                    <button key={option.value} type="button" aria-pressed={selected} onClick={() => selectPreset(option.value)}
                      className={'h-9 shrink-0 rounded-full px-3 text-[13px] font-semibold transition-colors ' + (selected
                        ? 'bg-foreground text-background shadow-sm'
                        : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground')}>
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
        {dateRange === 'custom' && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="min-w-0 space-y-1 text-[11px] font-semibold text-foreground">From
              <input type="date" value={customStartDate ? format(customStartDate, 'yyyy-MM-dd') : ''} max={customEndDate ? format(customEndDate, 'yyyy-MM-dd') : undefined}
                onChange={event => { setSelectedCategoryRow(null); setCustomStartDate(event.target.value ? new Date(event.target.value + 'T00:00:00') : undefined); }}
                className="block h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20" />
            </label>
            <label className="min-w-0 space-y-1 text-[11px] font-semibold text-foreground">To
              <input type="date" value={customEndDate ? format(customEndDate, 'yyyy-MM-dd') : ''} min={customStartDate ? format(customStartDate, 'yyyy-MM-dd') : undefined}
                onChange={event => { setSelectedCategoryRow(null); setCustomEndDate(event.target.value ? new Date(event.target.value + 'T00:00:00') : undefined); }}
                className="block h-11 w-full min-w-0 max-w-full appearance-none rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20" />
            </label>
          </div>
        )}
        {customInvalid && (
          <p className="mt-2 text-xs font-semibold text-rose-600 dark:text-rose-400">Pick a From date and a To date (From must be before To).</p>
        )}
      </div>

      {customInvalid ? (
        <Card className="border-border/50 shadow-card">
          <CardContent className="p-6 text-center sm:p-10">
            <FileText className="mx-auto mb-3 h-10 w-10 text-primary/50" aria-hidden />
            <p className="text-lg font-semibold">Pick a valid custom period</p>
            <p className="mt-1 text-sm text-muted-foreground">Choose both From and To dates. Charts will update for that exact period.</p>
          </CardContent>
        </Card>
      ) : !hasData ? (
        <Card className="bg-gradient-card border-border/50 shadow-card">
          <CardContent className="p-6 text-center sm:p-12">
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
          {/* Premium breakdowns: every type, chart + amount / % / count */}
          <div className="grid gap-3 lg:grid-cols-2">
            {(reportType === 'overview' || reportType === 'expenses') && (
              <SectionCard theme="rose" icon={TrendingDown} title="Expenses by category"
                total={currencyExact(totals.expenses)}
                detail={`${filteredData.expenses.length} entries · biggest ${expensesByCategory[0]?.name || '—'}`}>
                {donutData.length > 0 && (
                  <div className="mb-4 flex items-center gap-3">
                    <div className="relative h-36 w-36 shrink-0" role="img" aria-label={`Expense donut chart, total ${currencyExact(totals.expenses)}`}>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={donutData} dataKey="value" nameKey="name" innerRadius={42} outerRadius={64} paddingAngle={2} strokeWidth={0} onClick={(_, index) => setSelectedCategoryRow(donutData[index])} className="cursor-pointer outline-none">
                            {donutData.map((entry, i) => <Cell key={entry.name} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />)}
                          </Pie>
                          <Tooltip contentStyle={chartTooltipStyle} formatter={(value: number, name: string) => [`${currencyExact(value)} · ${pctLabel(donutData.find(row => row.name === name)?.pct ?? 0, value)}`, name]} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Spent</span>
                        <span className="text-sm font-extrabold tabular-nums">{currency(totals.expenses)}</span>
                      </div>
                    </div>
                    <ul className="max-h-36 min-w-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin] [scrollbar-color:hsl(var(--muted-foreground)/0.45)_transparent]" aria-label="Donut categories, scroll for more">
                      {donutData.map((entry, i) => (
                        <li key={entry.name}>
                          <button type="button" onClick={() => setSelectedCategoryRow(entry)}
                            aria-label={`View entries in ${entry.name}, ${pctLabel(entry.pct, entry.value)}`}
                            className="flex w-full min-w-0 items-center gap-2 text-left text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: DONUT_COLORS[i % DONUT_COLORS.length] }} />
                            <span className="min-w-0 flex-1 truncate font-medium">{entry.name}</span>
                            <span className="shrink-0 font-bold tabular-nums">{pctLabel(entry.pct, entry.value)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <BreakdownRows rows={expensesByCategory} theme="rose" emptyText="No expenses in this period." onRowClick={row => setSelectedCategoryRow(row)} scrollable />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'income') && (
              <SectionCard theme="emerald" icon={TrendingUp} title="Income by source"
                total={currencyExact(totals.income)}
                detail={`${filteredData.income.length} entries · ${incomeByCategory.length} sources`}>
                {monthlyBars.some(m => m.income > 0 || m.expenses > 0) && (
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
                    <p className="mt-1 text-[11px] text-muted-foreground">Green income vs red expenses in the selected period</p>
                  </div>
                )}
                <BreakdownRows rows={incomeByCategory} theme="emerald" emptyText="No income in this period." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'savings') && (
              <SectionCard theme="sky" icon={PiggyBank} title="Savings goals"
                total={currencyExact(totals.savings)}
                detail={`Snapshot today · ${filteredData.savings.length} goals · ${savingsGoalProgress}% of ${currency(savingsTarget)} target · Added in period ${currency(totals.savingsAdded)}`}>
                <BreakdownRows rows={savingsBreakdown} theme="sky" emptyText="No savings goals yet." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'investments') && (
              <SectionCard theme="amber" icon={Wallet} title="Investments by type"
                total={currencyExact(totals.investments)}
                detail={`Snapshot today · ${filteredData.investments.length} holdings · ${investmentNetChange >= 0 ? 'Profit +' : 'Loss −'}${currency(Math.abs(investmentNetChange))} · Added in period ${currency(totals.investmentsAdded)}`}>
                {investmentsByType.length > 0 && (
                  <div className="mb-4 h-36">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={investmentsByType} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={3}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} interval={0} angle={-24} textAnchor="end" height={54} tickFormatter={(name: string) => name.length > 14 ? `${name.slice(0, 13)}…` : name} />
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
                total={currencyExact(paymentModeData.reduce((sum, i) => sum + i.value, 0))}
                detail={`${paymentModeData.reduce((sum, i) => sum + i.count, 0)} transactions · money in + out`}>
                <BreakdownRows rows={paymentModeData} theme="indigo" emptyText="No payments in this period." />
              </SectionCard>
            )}

            {(reportType === 'overview' || reportType === 'expenses' || reportType === 'income' || reportType === 'payments') && (
              <SectionCard theme="teal" icon={Landmark} title="Account wise"
                total={currencyExact(accountWise.reduce((sum, a) => sum + a.value, 0))}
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
                  For {formatDisplayDate(startDate)} to {formatDisplayDate(endDate)}. Excel opens in Excel/Google Sheets, PDF is easy to share or print, JSON is raw data for backup or another app. All include category, source, goals, investment type, payment mode and account wise, with amount, % and count.
                </p>
              </div>
              <div className="grid w-full grid-cols-3 gap-2 sm:w-auto">
                <Button variant="outline" className="h-auto min-h-11 w-full flex-col gap-0 px-2 py-1.5" onClick={() => exportData('csv')} aria-label="Download Excel report">
                  <span className="flex items-center font-bold"><Download className="mr-1.5 h-4 w-4" aria-hidden />Excel</span>
                  <span className="text-[10px] font-medium text-muted-foreground">Sheets</span>
                </Button>
                <Button variant="outline" className="h-auto min-h-11 w-full flex-col gap-0 px-2 py-1.5" onClick={() => exportData('json')} aria-label="Download JSON report">
                  <span className="flex items-center font-bold"><Download className="mr-1.5 h-4 w-4" aria-hidden />JSON</span>
                  <span className="text-[10px] font-medium text-muted-foreground">Raw data</span>
                </Button>
                <Button variant="outline" className="h-auto min-h-11 w-full flex-col gap-0 px-2 py-1.5" onClick={() => exportData('pdf')} aria-label="Download PDF report">
                  <span className="flex items-center font-bold"><Download className="mr-1.5 h-4 w-4" aria-hidden />PDF</span>
                  <span className="text-[10px] font-medium text-muted-foreground">Share / print</span>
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


          <Dialog open={!!selectedCategoryRow} onOpenChange={open => { if (!open) setSelectedCategoryRow(null); }}>
            <DialogContent hideCloseButton
              className="flex max-h-[min(92dvh,56rem)] w-[calc(100vw-1rem)] max-w-[min(36rem,calc(100vw-1rem))] flex-col gap-0 overflow-hidden rounded-[28px] border-rose-500/25 bg-gradient-to-br from-rose-500/[0.10] via-background to-amber-500/[0.08] p-0 shadow-2xl sm:w-[calc(100vw-2rem)]">
              {selectedCategoryRow && (<>
                <div className="shrink-0 border-b border-border/60 bg-background/75 px-4 pb-4 pt-4 backdrop-blur sm:px-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-orange-400 text-white shadow-lg shadow-rose-500/30">
                      <TrendingDown className="h-5 w-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <DialogTitle className="break-words text-lg font-extrabold leading-tight">{selectedCategoryRow.name}</DialogTitle>
                      <DialogDescription className="mt-0.5 text-xs">
                        {formatDisplayDate(format(startDate, 'yyyy-MM-dd'))} to {formatDisplayDate(format(endDate, 'yyyy-MM-dd'))}
                      </DialogDescription>
                    </div>
                    <DialogClose asChild>
                      <button type="button" aria-label="Close category entries"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted/80 transition hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                        <X className="h-5 w-5" aria-hidden />
                      </button>
                    </DialogClose>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    <div className="min-w-0 rounded-2xl border border-rose-500/20 bg-card/80 px-2 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Total</p>
                      <p className="truncate text-base font-extrabold tabular-nums text-rose-600 dark:text-rose-400">{currencyExact(selectedCategoryRow.value)}</p>
                    </div>
                    <div className="min-w-0 rounded-2xl border border-border/60 bg-card/80 px-2 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Share</p>
                      <p className="text-base font-extrabold tabular-nums">{pctLabel(selectedCategoryRow.pct, selectedCategoryRow.value)}</p>
                    </div>
                    <div className="min-w-0 rounded-2xl border border-border/60 bg-card/80 px-2 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Entries</p>
                      <p className="text-base font-extrabold tabular-nums">{selectedCategoryRow.count}</p>
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 [touch-action:pan-y] sm:px-4">
                  {(selectedCategoryRow.entries || []).length === 0 ? (
                    <p className="px-2 py-8 text-center text-sm text-muted-foreground">No entries in this period.</p>
                  ) : (
                    <ul className="space-y-2">
                      {(selectedCategoryRow.entries || []).map(entry => {
                        const display = categoryDisplay(entry.category, entry.subcategory);
                        const accountName = data.accounts.find(account => account.id === entry.accountId)?.name;
                        const title = entry.notes?.trim() || display.label;
                        const details = [
                          formatDisplayDate(entry.date),
                          display.label,
                          selectedCategoryRow.name === 'Other categories' ? display.detail : '',
                          accountName || 'No account',
                          entry.paymentMode,
                        ].filter(Boolean).join(' · ');
                        return (
                          <li key={entry.id} className="flex min-w-0 items-start gap-3 rounded-2xl border border-border/60 bg-card/90 px-3.5 py-3 shadow-sm">
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-sm font-bold leading-snug">{title}</p>
                              <p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground">{details}</p>
                            </div>
                            <p className="shrink-0 pt-0.5 text-right text-sm font-extrabold tabular-nums text-rose-600 dark:text-rose-400">
                              {currencyExact(entry.amount)}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="shrink-0 border-t border-border/60 bg-background/85 px-4 py-3 backdrop-blur sm:px-5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 text-xs text-muted-foreground">
                      {selectedCategoryRow.count} {selectedCategoryRow.count === 1 ? 'entry' : 'entries'} total
                    </p>
                    <p className="shrink-0 text-base font-extrabold tabular-nums">{currencyExact(selectedCategoryRow.value)}</p>
                  </div>
                  <DialogClose asChild>
                    <Button type="button" className="mt-3 h-11 w-full rounded-2xl">Close</Button>
                  </DialogClose>
                </div>
              </>)}
            </DialogContent>
          </Dialog>

          <AdBanner placement="reports" />
        </>
      )}
    </div>
  );
};
