export interface BudgetPeriodFields {
  period: 'monthly' | 'weekly' | 'yearly';
  year?: number | null;
  month?: number | null;
  week?: number | null;
  category?: string;
  linked_type?: string | null;
  linked_id?: string | null;
}

export interface DateInterval { start: Date; end: Date }

const dayStart = (year: number, month: number, day = 1) => new Date(year, month, day, 0, 0, 0, 0);
const dayEnd = (year: number, month: number, day: number) => new Date(year, month, day, 23, 59, 59, 999);
export const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
/** Week of month matches budget creation: days 1-7, 8-14, ... 29-end (Week 5). */
export const weeksInMonth = (year: number, month: number) => Math.ceil(daysInMonth(year, month) / 7);

/**
 * The exact period a budget instance covers. Spend for a card is always
 * matched inside this interval, never inside the wider filter selection,
 * so "All months" cannot charge November spending to a December budget.
 * Legacy budgets without year/month fall back to the viewed/current period.
 */
export function budgetInterval(
  budget: BudgetPeriodFields,
  fallback: { year: number; month: number },
): DateInterval {
  const year = budget.year ?? fallback.year;
  const month = budget.month ?? (budget.period === 'yearly' ? 0 : fallback.month);
  if (budget.period === 'yearly') {
    return { start: dayStart(year, month, 1), end: dayEnd(year + 1, month, 0) };
  }
  if (budget.period === 'weekly') {
    const week = Math.min(Math.max(1, budget.week ?? 1), weeksInMonth(year, month));
    const first = (week - 1) * 7 + 1;
    const last = Math.min(week * 7, daysInMonth(year, month));
    return { start: dayStart(year, month, first), end: dayEnd(year, month, last) };
  }
  return { start: dayStart(year, month, 1), end: dayEnd(year, month, daysInMonth(year, month)) };
}

export function isDateInInterval(date: string, interval: DateInterval): boolean {
  const parsed = new Date(`${String(date).slice(0, 10)}T00:00:00`);
  return !Number.isNaN(parsed.getTime()) && parsed >= interval.start && parsed <= interval.end;
}

export const normalizeBudgetName = (value?: string | null) =>
  (value || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/s$/, '');

/** Same category/type/link in the same own-period = duplicate budget. */
export function duplicateBudgetKey(budget: BudgetPeriodFields): string {
  return [
    normalizeBudgetName(budget.category),
    budget.period,
    budget.linked_type || 'expenses',
    budget.linked_id || '',
    budget.year ?? '',
    budget.month ?? '',
    budget.period === 'weekly' ? (budget.week ?? '') : '',
  ].join('|');
}

export interface MatchedEntry { id: string; amount: number }

/** Header spend: every matched transaction counted once, even if two
 * duplicate (or monthly + yearly) budget cards both match it. */
export function uniqueMatchedTotal(rows: { matchedEntries: MatchedEntry[] }[]): number {
  const seen = new Map<string, number>();
  rows.forEach((row) => row.matchedEntries.forEach((entry) => {
    if (!seen.has(entry.id)) seen.set(entry.id, Number(entry.amount || 0));
  }));
  return [...seen.values()].reduce((sum, amount) => sum + amount, 0);
}

export interface SafeGuidance { label: string; amount: number | null; note?: string }

const wholeDaysBetween = (from: Date, to: Date) =>
  Math.max(1, Math.round((dayStart(to.getFullYear(), to.getMonth(), to.getDate()).getTime()
    - dayStart(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) / 86400000) + 1);

/**
 * Safe/day only when it means something:
 * - current month/week/yearly period: remaining / days left in that period
 * - past period: remaining / days in that period, labelled as an average
 * - mixed monthly+yearly, All months, All years: no daily figure
 */
export function safeGuidance(input: {
  remaining: number;
  periodFilter: 'all' | 'weekly' | 'monthly' | 'yearly';
  selectedYear: number;
  selectedMonth: number;
  selectedWeek: number;
  intervals: DateInterval[];
  now?: Date;
}): SafeGuidance {
  const now = input.now ?? new Date();
  const remaining = Math.max(0, input.remaining);
  if (input.intervals.length === 0) return { label: 'No budgets in this view', amount: null };
  if (input.periodFilter === 'all') {
    return { label: 'Monthly + yearly combined', amount: null, note: 'Safe/day is shown in Monthly, Weekly or Yearly view.' };
  }
  if (input.selectedYear === -1 || (input.periodFilter !== 'yearly' && input.selectedMonth === -1)) {
    return { label: 'Across the selected periods', amount: null, note: 'Pick one month to see safe/day.' };
  }
  const start = new Date(Math.min(...input.intervals.map((i) => i.start.getTime())));
  const end = new Date(Math.max(...input.intervals.map((i) => i.end.getTime())));
  if (now < start) {
    return { label: 'Safe to spend / day', amount: remaining / wholeDaysBetween(start, end) };
  }
  if (now > end) {
    return { label: 'Avg safe / day in that period', amount: remaining / wholeDaysBetween(start, end) };
  }
  return { label: 'Safe to spend / day', amount: remaining / wholeDaysBetween(now, end) };
}
