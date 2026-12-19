import React, { useState, useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, AreaChart, Area, CartesianGrid, Tooltip, Cell, ReferenceLine } from 'recharts';
import { Plus, TrendingUp, Calendar, DollarSign, Tag, BarChart3, WalletCards, Sparkles, Calculator, ArrowUpRight } from 'lucide-react';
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
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [viewingEntry, setViewingEntry] = useState<(typeof data.income)[number] | null>(null);
  const [timePeriod, setTimePeriod] = useState<'7d' | '30d' | '3m'>('30d');
  
  const totalIncome = data.income.reduce((sum, entry) => sum + entry.amount, 0);
  const today = new Date();
  const monthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const thisMonthEntries = data.income.filter(entry => entry.date?.startsWith(monthKey));
  const thisMonthIncome = thisMonthEntries.reduce((sum, entry) => sum + entry.amount, 0);
  const averageEntry = data.income.length ? totalIncome / data.income.length : 0;
  const [editingEntry, setEditingEntry] = useState<string | null>(null);
  const { deleteIncome } = useFinancial();
  const { toast } = useToast();

  // Generate category data from actual income entries
  const categoryData = useMemo(() => {
    const categories = data.income.reduce((acc, entry) => {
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
  }, [data.income]);
  const topCategory = categoryData[0];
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
    data.income.forEach(entry => {
      const entryDate = new Date(entry.date);
      if (entryDate >= startDate && entryDate <= now) {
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
  }, [data.income, timePeriod]);

  const avgIncome = growthData.length > 0
    ? growthData.reduce((sum, point) => sum + point.amount, 0) / growthData.length
    : 0;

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
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-8 sm:space-y-6 animate-fade-in sm:p-6">
      {/* Header */}
      <div className="relative isolate flex flex-col gap-5 overflow-hidden rounded-2xl border border-income/15 bg-gradient-to-br from-card via-card to-income/10 p-5 shadow-card sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-20 h-56 w-56 rounded-full bg-income/10 blur-3xl" />
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">Income</h1>
          <p className="mt-1.5 max-w-xl text-sm text-muted-foreground">Money coming in, by source.</p>
        </div>
        <Button size="lg" className="relative h-12 w-full shrink-0 bg-gradient-income text-base shadow-sm sm:w-auto" onClick={() => setIsFormOpen(true)}>
          <Plus className="w-4 h-4 mr-2" />
          Add Income
        </Button>
      </div>

      <BulkAccountMap type="income" />
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Income overview">
        {[
          { label: 'Total income', value: formatCurrency(totalIncome), icon: WalletCards, tint: 'bg-income/10 text-income' },
          { label: 'This month', value: formatCurrency(thisMonthIncome), icon: Calendar, tint: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
          { label: 'Average', value: formatCurrency(averageEntry), icon: Calculator, tint: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
          { label: 'Top source', value: topCategory?.category || '—', icon: ArrowUpRight, tint: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
        ].map(({ label, value, icon: Icon, tint }) => (
          <Card key={label} className="border-border/80 shadow-sm">
            <CardContent className="flex items-center justify-between gap-2 p-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</p>
                <p className="mt-1 truncate text-lg font-bold tabular-nums text-foreground sm:text-xl">{value}</p>
              </div>
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon className="h-4 w-4" /></span>
            </CardContent>
          </Card>
        ))}
      </section>

      {/* Charts Section */}
      <div className="grid gap-5 xl:grid-cols-2">
        {/* Income by Category Bar Chart - Trade Style */}
        <Card className="relative overflow-hidden border-border/80 bg-card shadow-sm">
          {/* Background gradient */}
          <div className="absolute inset-0 bg-gradient-to-br from-income/5 via-transparent to-transparent pointer-events-none" />
          
          <CardHeader className="relative flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
                <div className="p-2 rounded-lg bg-income/10">
                  <Tag className="w-4 h-4 text-income" />
                </div>
                Income by Category
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                {categoryData.length} categories tracked
              </p>
            </div>
            <Badge variant="outline">By source</Badge>
          </CardHeader>
          <CardContent className="relative pt-0">
            {categoryData.length > 0 ? (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryData} margin={{ top: 20, right: 10, left: 10, bottom: 20 }}>
                    <defs>
                      <linearGradient id="incomeBarGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(142 76% 36%)" stopOpacity={1} />
                        <stop offset="100%" stopColor="hsl(142 71% 45%)" stopOpacity={0.8} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid 
                      strokeDasharray="3 3" 
                      stroke="hsl(var(--border))" 
                      opacity={0.3}
                      vertical={false}
                    />
                    <XAxis 
                      dataKey="category" 
                      axisLine={false} 
                      tickLine={false}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                      dy={10}
                    />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }}
                      tickFormatter={(value) => `₹${(value / 1000).toFixed(0)}k`}
                      width={45}
                    />
                    <Tooltip content={<BarChartTooltip />} cursor={{ fill: 'hsl(var(--muted))', opacity: 0.3 }} />
                    <Bar 
                      dataKey="amount" 
                      radius={[6, 6, 0, 0]}
                      maxBarSize={60}
                    >
                      {categoryData.map((entry, index) => (
                        <Cell 
                          key={`cell-${index}`} 
                          fill={CATEGORY_COLORS[index % CATEGORY_COLORS.length]}
                          className="drop-shadow-sm"
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-72 flex items-center justify-center text-muted-foreground">
                <div className="text-center">
                  <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-muted/50 flex items-center justify-center">
                    <DollarSign className="w-8 h-8 opacity-50" />
                  </div>
                  <p className="font-medium">No income data available</p>
                  <p className="text-sm mt-1">Add your first income entry to see the chart</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Income Growth Trend - Trade Style */}
        <Card className="relative overflow-hidden border-border/80 bg-card shadow-sm">
          {/* Background gradient */}
          <div className="absolute inset-0 bg-gradient-to-br from-income/5 via-transparent to-transparent pointer-events-none" />
          
          <CardHeader className="relative flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
                <div className="p-2 rounded-lg bg-income/10">
                  <TrendingUp className="w-4 h-4 text-income" />
                </div>
                Income Growth Trend
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                Cumulative income over time
              </p>
            </div>
            {/* Time Period Selector */}
            <div className="flex items-center gap-1 bg-muted/50 rounded-lg p-1">
              {(['7d', '30d', '3m'] as const).map((period) => (
                <Button
                  key={period}
                  variant={timePeriod === period ? 'default' : 'ghost'}
                  size="sm"
                  className={`h-7 px-3 text-xs ${
                    timePeriod === period 
                      ? 'bg-income text-white shadow-sm' 
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  onClick={() => setTimePeriod(period)}
                >
                  {period === '7d' ? '7D' : period === '30d' ? '30D' : '3M'}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="relative pt-0">
            {growthData.length > 0 ? (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={growthData} margin={{ top: 20, right: 10, left: 10, bottom: 10 }}>
                    <defs>
                      <linearGradient id="incomeGrowthGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(142 76% 36%)" stopOpacity={0.4} />
                        <stop offset="50%" stopColor="hsl(142 71% 45%)" stopOpacity={0.15} />
                        <stop offset="100%" stopColor="hsl(142 71% 45%)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid 
                      strokeDasharray="3 3" 
                      stroke="hsl(var(--border))" 
                      opacity={0.3}
                      vertical={false}
                    />
                    <XAxis 
                      dataKey="displayDate" 
                      axisLine={false} 
                      tickLine={false}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }}
                      dy={10}
                    />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }}
                      tickFormatter={(value) => `₹${(value / 1000).toFixed(0)}k`}
                      width={45}
                    />
                    <Tooltip content={<GrowthChartTooltip />} />
                    {avgIncome > 0 && (
                      <ReferenceLine 
                        y={avgIncome} 
                        stroke="hsl(var(--muted-foreground))" 
                        strokeDasharray="5 5"
                        strokeOpacity={0.5}
                        label={{ 
                          value: 'Avg', 
                          position: 'right',
                          fill: 'hsl(var(--muted-foreground))',
                          fontSize: 10
                        }}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="amount"
                      stroke="hsl(142 76% 36%)"
                      strokeWidth={2.5}
                      fill="url(#incomeGrowthGradient)"
                      dot={false}
                      activeDot={{ 
                        r: 6, 
                        fill: 'hsl(142 76% 36%)', 
                        stroke: 'white', 
                        strokeWidth: 2,
                        className: 'drop-shadow-lg'
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex items-center justify-center text-muted-foreground">
                <div className="text-center">
                  <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-muted/50 flex items-center justify-center">
                    <TrendingUp className="w-8 h-8 opacity-50" />
                  </div>
                  <p className="font-medium">No trend data available</p>
                  <p className="text-sm mt-1">Add income entries to see growth trends</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Income Entries List */}
      <Card className="border-border/80 bg-gradient-card shadow-card">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2 text-base font-semibold sm:text-lg">
            <DollarSign className="w-5 h-5" />
            Income history <Badge variant="secondary">{data.income.length} entries</Badge>
          </CardTitle>
          <Button variant="outline" className="h-11" onClick={onViewReport}>
            <BarChart3 className="w-4 h-4 mr-2" />
            View Report
          </Button>
        </CardHeader>
        <CardContent>
          {data.income.length > 0 ? (
            <div className="max-h-[1000px] space-y-3 overflow-y-auto overscroll-contain pr-2" aria-label="Income history; scroll to view more">
              {sortedIncome.map((entry) => (
                <div 
                  key={entry.id} 
                  className="flex min-h-[76px] items-center justify-between gap-3 rounded-xl border border-border/50 bg-background/50 p-3 transition-all duration-200 hover:shadow-card sm:p-4"
                >
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setViewingEntry(entry)} aria-label={`View details for ${stripPropertyMarkers(entry.notes) || entry.category}`}>
                    <p className="break-words font-medium text-foreground">{stripPropertyMarkers(entry.notes) || entry.category}</p>
                    <p className="mt-0.5 break-words text-xs leading-5 text-muted-foreground">
                      {entry.category} · {entry.paymentMode}{entry.accountId ? ` · ${data.accounts.find((a) => a.id === entry.accountId)?.name || 'Account'}` : ''} · {formatDisplayDate(entry.date)}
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
              ))}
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

      <AIInsightsCard title="AI income tips" focus="income" autoGenerate isDataLoading={isFinancialLoading} showLanguageSelector />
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
