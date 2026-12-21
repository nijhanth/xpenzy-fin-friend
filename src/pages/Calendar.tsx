import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { loadNotesOfflineFirst } from '@/lib/notesCache';
import { useCardGradient } from '@/lib/cardColors';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Calendar as CalendarIcon, TrendingDown, TrendingUp, IndianRupee, ChevronLeft, ChevronRight, ChevronDown, Bell, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useState, useMemo, useEffect } from 'react';
import { useFinancial } from '@/contexts/FinancialContext';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, addMonths, subMonths, getDay, startOfWeek, endOfWeek } from 'date-fns';
import { formatDisplayDate } from '@/lib/dateFormat';
import { database } from '@/lib/database';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ACTUAL_CASH_LEFT_FORMULA, formatSavingsRate, moneyForRange, setAsideByDate } from '@/lib/moneySelectors';

export const Calendar = () => {
  const { data } = useFinancial();
  const [currentDate, setCurrentDate] = useState(new Date());
  const cardGradient = useCardGradient('calendar');
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [reminders, setReminders] = useState<any[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(new Date().getFullYear());

  useEffect(() => {
    let active = true;
    loadNotesOfflineFirst()
      .then(rows => { if (active) setReminders(rows || []); })
      .catch(() => { if (active) setReminders([]); });
    return () => { active = false; };
  }, []);

  const remindersByDate = useMemo(() => {
    const grouped: Record<string, any[]> = {};
    reminders.forEach(reminder => {
      const key = String(reminder.due_date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(reminder);
    });
    return grouped;
  }, [reminders]);
  
  // Navigate months and keep the selected day inside the visible month,
  // so the day panel never shows a different month than the grid.
  const goToMonth = (next: Date) => {
    setCurrentDate(next);
    setSelectedDate(prev => {
      const lastDay = endOfMonth(next).getDate();
      return new Date(next.getFullYear(), next.getMonth(), Math.min(prev.getDate(), lastDay));
    });
  };
  const goToPreviousMonth = () => goToMonth(subMonths(currentDate, 1));
  const goToNextMonth = () => goToMonth(addMonths(currentDate, 1));

  // Go to today
  const goToToday = () => {
    const today = new Date();
    setCurrentDate(today);
    setSelectedDate(today);
  };

  // Get all days in the current month view (including padding days from previous/next month)
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(currentDate);
    const calendarStart = startOfWeek(monthStart, { weekStartsOn: 0 }); // Start on Sunday
    const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
    
    return eachDayOfInterval({ start: calendarStart, end: calendarEnd });
  }, [currentDate]);

  // Group every transaction by its local calendar date (yyyy-MM-dd), so
  // padding days from adjacent months and last-day entries are never hidden.
  const transactionsByDate = useMemo(() => {
    const grouped: Record<string, any[]> = {};
    const addEntry = (entry: any, type: 'income' | 'expense') => {
      const dateKey = String(entry.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
      if (!grouped[dateKey]) grouped[dateKey] = [];
      grouped[dateKey].push({
        type,
        category: entry.customCategory || entry.category,
        amount: entry.amount,
        notes: entry.notes,
      });
    };
    data.income.forEach(income => addEntry(income, 'income'));
    data.expenses.forEach(expense => addEntry(expense, 'expense'));
    return grouped;
  }, [data.income, data.expenses]);

  // Calculate daily totals for the current month
  const dailyTotals = useMemo(() => {
    const totals: Record<string, { income: number; expenses: number }> = {};
    
    Object.keys(transactionsByDate).forEach(dateKey => {
      const transactions = transactionsByDate[dateKey];
      totals[dateKey] = {
        income: transactions.filter(t => t.type === 'income').reduce((sum, t) => sum + t.amount, 0),
        expenses: transactions.filter(t => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0)
      };
    });

    return totals;
  }, [transactionsByDate]);

  // Savings/investments added per day (SIP, goal transfer, ...), same
  // definition as Home/Reports. Such a day is not a no-spend day.
  const setAsideDates = useMemo(() => {
    if (!calendarDays.length) return new Map<string, number>();
    return setAsideByDate(
      data,
      format(calendarDays[0], 'yyyy-MM-dd'),
      format(calendarDays[calendarDays.length - 1], 'yyyy-MM-dd'),
    );
  }, [data, calendarDays]);

  // Get day information for calendar rendering
  const getDayInfo = (day: Date) => {
    const dateKey = format(day, 'yyyy-MM-dd');
    const hasTransactions = !!transactionsByDate[dateKey];
    const totals = dailyTotals[dateKey] || { income: 0, expenses: 0 };
    const isToday = isSameDay(day, new Date());
    const isSelected = isSameDay(day, selectedDate);
    const isCurrentMonth = day.getMonth() === currentDate.getMonth();
    
    return {
      day,
      dateKey,
      hasTransactions,
      income: totals.income,
      expenses: totals.expenses,
      isToday,
      isSelected,
      isCurrentMonth,
      setAside: setAsideDates.get(dateKey) || 0,
      reminderCount: remindersByDate[dateKey]?.filter(r => !r.is_completed).length || 0
    };
  };

  const getDayStyle = (dayInfo: ReturnType<typeof getDayInfo>) => {
    let baseStyle = "h-11 w-full rounded-xl sm:aspect-square sm:h-auto flex items-center justify-center transition-all relative text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ";
    
    if (dayInfo.isSelected && !dayInfo.isToday) {
      baseStyle += "bg-emerald-600 text-white font-bold shadow-md ring-2 ring-emerald-600/30 ";
    } else if (!dayInfo.isCurrentMonth) {
      baseStyle += "text-muted-foreground/40 ";
    } else if (dayInfo.isToday) {
      baseStyle += "bg-primary text-primary-foreground shadow-glow font-bold ";
    } else if (dayInfo.hasTransactions) {
      baseStyle += dayInfo.expenses >= 5000 ? "bg-rose-500/25 text-rose-900 dark:text-rose-100 font-semibold hover:bg-rose-500/35 "
        : dayInfo.expenses >= 1000 ? "bg-rose-500/15 text-rose-900 dark:text-rose-100 font-medium hover:bg-rose-500/25 "
        : dayInfo.expenses > 0 ? "bg-rose-500/[0.07] font-medium hover:bg-rose-500/15 "
        : "bg-emerald-500/10 font-medium hover:bg-emerald-500/20 ";
    } else if (dayInfo.setAside > 0) {
      baseStyle += "bg-violet-500/10 font-medium hover:bg-violet-500/20 ";
    } else {
      baseStyle += "text-foreground hover:bg-secondary/50 ";
    }
    
    return baseStyle;
  };

  // Get transactions for the selected date
  const selectedDateKey = format(selectedDate, 'yyyy-MM-dd');
  const selectedDateTransactions = transactionsByDate[selectedDateKey] || [];
  const selectedDateTotals = dailyTotals[selectedDateKey] || { income: 0, expenses: 0 };
  const selectedReminders = remindersByDate[selectedDateKey] || [];
  const selectedSetAside = setAsideDates.get(selectedDateKey) || 0;

  // Selected month totals via the shared selector, so Actual cash left
  // and savings rate match Home and Reports for the same month:
  // cash left = income - expenses - savings added - investments added.
  const monthMoney = useMemo(() => moneyForRange(
    data,
    format(startOfMonth(currentDate), 'yyyy-MM-dd'),
    format(endOfMonth(currentDate), 'yyyy-MM-dd'),
  ), [data, currentDate]);
  const monthTotals = monthMoney;

  const monthInsights = useMemo(() => {
    const days = eachDayOfInterval({ start: startOfMonth(currentDate), end: endOfMonth(currentDate) });
    const todayKey = format(new Date(), 'yyyy-MM-dd');
    const elapsed = days.filter(day => format(day, 'yyyy-MM-dd') <= todayKey);
    // A day money was moved to savings/investments (e.g. SIP day) is
    // not a no-spend day, even with zero expenses.
    const noSpendDays = elapsed.filter(day => {
      const key = format(day, 'yyyy-MM-dd');
      return !(dailyTotals[key]?.expenses > 0) && !(setAsideDates.get(key) > 0);
    }).length;
    const highest = days.reduce((best, day) => {
      const amount = dailyTotals[format(day, 'yyyy-MM-dd')]?.expenses || 0;
      return amount > best.amount ? { day, amount } : best;
    }, { day: days[0], amount: 0 });
    return { noSpendDays, highest, net: monthMoney.cashLeft };
  }, [currentDate, dailyTotals, monthMoney, setAsideDates]);

  const money = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 p-3 pb-6 sm:space-y-4 sm:p-6">
      {/* Header with Navigation */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground">Calendar</h1>
          <button type="button" onClick={() => { setPickerYear(currentDate.getFullYear()); setPickerOpen(true); }} className="mt-0.5 flex h-9 items-center gap-1 rounded-full bg-muted px-3 text-sm font-semibold text-foreground" aria-label="Choose month and year">
            {format(currentDate, 'MMMM yyyy')} <ChevronDown className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" className="h-11 px-4" onClick={goToToday}>
            Today
          </Button>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Previous month" onClick={goToPreviousMonth}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Next month" onClick={goToNextMonth}>
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Premium month summary */}
      <section className="relative overflow-hidden rounded-[24px] p-4 text-white shadow-lg" style={cardGradient}>
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-amber-300 to-transparent" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-100/80">Actual cash left · {format(currentDate, 'MMMM yyyy')}</p>
        <p className={`mt-0.5 text-[28px] leading-8 font-extrabold sm:text-3xl tabular-nums ${monthInsights.net < 0 ? 'text-rose-200' : ''}`}>{monthInsights.net < 0 ? '−' : ''}{money(Math.abs(monthInsights.net))}</p>
        <p className="mt-0.5 text-[11px] leading-4 text-emerald-100/70">{ACTUAL_CASH_LEFT_FORMULA}</p>
        <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6 sm:gap-2">
          <div className="min-w-0 rounded-xl bg-white/10 px-2 py-2 sm:rounded-2xl sm:p-3"><p className="truncate text-[11px] text-emerald-100/80">Income</p><p className="truncate font-bold tabular-nums">{money(monthTotals.income)}</p></div>
          <div className="min-w-0 rounded-xl bg-white/10 px-2 py-2 sm:rounded-2xl sm:p-3"><p className="truncate text-[11px] text-emerald-100/80">Expenses</p><p className="truncate font-bold tabular-nums">{money(monthTotals.expenses)}</p></div>
          <div className="min-w-0 rounded-xl bg-white/10 px-2 py-2 sm:rounded-2xl sm:p-3"><p className="truncate text-[11px] text-emerald-100/80">Savings added</p><p className="truncate font-bold tabular-nums">{money(monthTotals.savingsAdded)}</p></div>
          <div className="min-w-0 rounded-xl bg-white/10 px-2 py-2 sm:rounded-2xl sm:p-3"><p className="truncate text-[11px] text-emerald-100/80">Investments added</p><p className="truncate font-bold tabular-nums">{money(monthTotals.investmentsAdded)}</p></div>
          <div className="min-w-0 rounded-xl bg-white/10 px-2 py-2 sm:rounded-2xl sm:p-3"><p className="truncate text-[11px] text-emerald-100/80">Savings rate</p><p className="truncate font-bold tabular-nums">{formatSavingsRate(monthTotals.savingsRatePercent)}</p><p className="truncate text-[11px] text-emerald-100/80">{monthTotals.savingsRatePercent === null ? 'Add income' : 'of income'}</p></div>
          <div className="min-w-0 rounded-xl bg-white/10 px-2 py-2 sm:rounded-2xl sm:p-3"><p className="truncate text-[11px] text-emerald-100/80">No-spend days</p><p className="truncate font-bold tabular-nums">{monthInsights.noSpendDays}</p><p className="truncate text-[11px] text-emerald-100/80">SIP day not counted</p></div>
        </div>
        <p className="mt-2 text-[11px] text-emerald-100/70">Highest spend {money(monthInsights.highest.amount)}{monthInsights.highest.amount ? ` on ${format(monthInsights.highest.day, 'd MMM')}` : ''} · Savings rate = (Savings added + Investments added) ÷ Income</p>
        {(() => {
          const monthKey = format(currentDate, 'yyyy-MM');
          const due = reminders.filter(r => !r.is_completed && String(r.due_date || '').slice(0, 7) === monthKey);
          const dueAmount = due.reduce((sum, r) => sum + Number(r.amount || 0), 0);
          return due.length ? (
            <div className="mt-3 flex items-center gap-2 rounded-2xl bg-amber-300/20 px-3 py-2 text-sm font-semibold text-amber-100">
              <Bell className="h-4 w-4 shrink-0" /> {due.length} reminder{due.length === 1 ? '' : 's'} due in {format(currentDate, 'MMMM')}{dueAmount > 0 ? ` · ${money(dueAmount)}` : ''}
            </div>
          ) : null;
        })()}
      </section>

      <div className="grid items-start gap-3 sm:gap-4 lg:grid-cols-2">
      {/* Calendar Grid */}
      <Card>
        <CardContent className="p-3 sm:p-4">
          {/* Month/Year Header */}
          <div className="flex items-center justify-between mb-1.5">
            <button type="button" onClick={() => { setPickerYear(currentDate.getFullYear()); setPickerOpen(true); }} className="flex h-10 items-center gap-1 rounded-full px-2 text-lg font-semibold hover:bg-muted" aria-label="Choose month and year">
              {format(currentDate, 'MMMM yyyy')} <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </button>
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-primary" />
            </div>
          </div>

          {/* Day Headers */}
          <div className="grid grid-cols-7 gap-1 mb-1.5">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
              <div key={day} className="text-center text-[11px] uppercase tracking-wide text-muted-foreground font-semibold py-1.5">
                {day}
              </div>
            ))}
          </div>
          
          {/* Calendar Days */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((day) => {
              const dayInfo = getDayInfo(day);
              
              const transactionCount = transactionsByDate[dayInfo.dateKey]?.length || 0;
              return (
                <button
                  type="button"
                  key={day.toISOString()}
                  onClick={() => {
                    setSelectedDate(day);
                    if (!dayInfo.isCurrentMonth) setCurrentDate(day);
                  }}
                  aria-label={`${format(day, 'd MMMM yyyy')}${transactionCount ? `, ${transactionCount} transaction${transactionCount === 1 ? '' : 's'}` : ''}${dayInfo.setAside > 0 ? `, saved/invested ${money(dayInfo.setAside)}` : ''}`}
                  aria-current={dayInfo.isToday ? 'date' : undefined}
                  aria-pressed={dayInfo.isSelected}
                  className={getDayStyle(dayInfo)}
                >
                  <span>{format(day, 'd')}</span>
                  {(dayInfo.hasTransactions || dayInfo.reminderCount > 0 || dayInfo.setAside > 0) && (
                    <span className="absolute bottom-1 left-1/2 flex -translate-x-1/2 gap-1" aria-hidden="true">
                      {dayInfo.income > 0 && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                      {dayInfo.expenses > 0 && <span className="h-1.5 w-1.5 rounded-full bg-red-500" />}
                      {dayInfo.setAside > 0 && <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />}
                      {dayInfo.reminderCount > 0 && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 ring-1 ring-amber-200" />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />Income day</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-red-500" />Expense day</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet-500" />Saved/invested day</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-500" />Reminder due</span><span>Darker pink = higher spending</span>
          </div>
        </CardContent>
      </Card>

      {/* Selected Date Transactions */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2">
            <span>{formatDisplayDate(selectedDate)}</span>
            <span className={`text-sm font-bold tabular-nums ${selectedDateTotals.income - selectedDateTotals.expenses < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {selectedDateTotals.income - selectedDateTotals.expenses < 0 ? '−' : '+'}{money(Math.abs(selectedDateTotals.income - selectedDateTotals.expenses))} net
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {selectedReminders.length > 0 && (
            <div className="mb-4 space-y-2">
              <p className="flex items-center gap-2 text-sm font-bold"><Bell className="h-4 w-4 text-amber-600" />Reminders due</p>
              {selectedReminders.map(reminder => {
                const overdue = !reminder.is_completed && selectedDateKey < format(new Date(), 'yyyy-MM-dd');
                return (
                  <div key={reminder.id} className={`flex items-center justify-between gap-3 rounded-2xl border p-3 ${reminder.is_completed ? 'border-emerald-500/20 bg-emerald-500/[0.06]' : overdue ? 'border-rose-500/25 bg-rose-500/[0.07]' : 'border-amber-500/25 bg-amber-500/[0.08]'}`}>
                    <div className="flex min-w-0 items-center gap-3">
                      {reminder.is_completed ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" /> : overdue ? <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" /> : <Bell className="h-5 w-5 shrink-0 text-amber-600" />}
                      <div className="min-w-0">
                        <p className={`truncate font-semibold ${reminder.is_completed ? 'line-through opacity-70' : ''}`}>{reminder.title}</p>
                        <p className="text-xs capitalize text-muted-foreground">{reminder.category || 'Reminder'} · {reminder.is_completed ? 'Completed' : overdue ? 'Overdue' : `${reminder.priority || 'medium'} priority`}</p>
                      </div>
                    </div>
                    {Number(reminder.amount) > 0 && <p className="shrink-0 font-bold tabular-nums">{money(Number(reminder.amount))}</p>}
                  </div>
                );
              })}
            </div>
          )}
          {selectedSetAside > 0 && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-violet-500/25 bg-violet-500/[0.07] p-3">
              <p className="text-sm font-semibold">Saved / invested this day</p>
              <p className="shrink-0 font-bold tabular-nums text-violet-700 dark:text-violet-300">{money(selectedSetAside)}</p>
            </div>
          )}
          {selectedDateTransactions.length === 0 ? (
            <div className="text-center text-muted-foreground py-8">
              <div className="text-4xl mb-2">📅</div>
              <p>{selectedReminders.length || selectedSetAside > 0 ? 'No income/expense transactions on this date' : 'Nothing on this date'}</p>
              <p className="text-sm">Select a date with indicators to view transactions</p>
            </div>
          ) : (
            <div className="space-y-3">
              {selectedDateTransactions.map((transaction, index) => (
                <div key={index} className="flex items-center justify-between p-3 rounded-lg border border-border">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                      transaction.type === 'income' 
                        ? 'bg-emerald-100 text-emerald-600' 
                        : 'bg-red-100 text-red-600'
                    }`}>
                      {transaction.type === 'income' ? (
                        <TrendingUp className="w-4 h-4" />
                      ) : (
                        <TrendingDown className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <h3 className="font-medium">{transaction.category}</h3>
                      {transaction.notes && (
                        <p className="text-xs text-muted-foreground">{transaction.notes}</p>
                      )}
                    </div>
                  </div>
                  <div className={`flex items-center gap-1 font-semibold ${
                    transaction.type === 'income' ? 'text-emerald-600' : 'text-red-600'
                  }`}>
                    {transaction.type === 'income' ? '+' : '-'}
                    <IndianRupee className="w-4 h-4" />
                    {transaction.amount.toLocaleString('en-IN')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      </div>


      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Go to month</DialogTitle></DialogHeader>
          <div className="flex items-center justify-between">
            <Button variant="outline" size="icon" className="h-11 w-11" aria-label="Previous year" onClick={() => setPickerYear(year => year - 1)}><ChevronLeft className="h-5 w-5" /></Button>
            <p className="text-xl font-extrabold tabular-nums">{pickerYear}</p>
            <Button variant="outline" size="icon" className="h-11 w-11" aria-label="Next year" onClick={() => setPickerYear(year => year + 1)}><ChevronRight className="h-5 w-5" /></Button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((label, month) => {
              const active = currentDate.getFullYear() === pickerYear && currentDate.getMonth() === month;
              const isThisMonth = new Date().getFullYear() === pickerYear && new Date().getMonth() === month;
              return (
                <button key={label} type="button" aria-pressed={active}
                  onClick={() => { goToMonth(new Date(pickerYear, month, 1)); setPickerOpen(false); }}
                  className={`h-12 rounded-2xl text-sm font-bold transition-all ${active ? 'bg-emerald-600 text-white shadow-md' : isThisMonth ? 'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/40' : 'bg-muted/70 hover:bg-muted'}`}>
                  {label}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="h-11 flex-1" onClick={() => setPickerOpen(false)}>Cancel</Button>
            <Button variant="secondary" className="h-11 flex-[1.4]" onClick={() => { goToToday(); setPickerOpen(false); }}>Go to today</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
