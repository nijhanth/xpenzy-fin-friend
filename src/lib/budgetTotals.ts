import { canonicalCategoryKey } from './categoryTaxonomy.ts';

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

/** Round to exact paise. Allocation (yearly limit / 12), used and
 *  plan left are all quantized to paise BEFORE display, so the
 *  shown equation always holds: allocation - used = plan left.
 *  Rounding each to whole rupees separately broke it by ₹1
 *  (₹1,000.49 - ₹0.51 showed as ₹1,000 - ₹1, plan left ₹1,000). */
export const roundToPaise = (amount: number): number =>
  Math.round((Number(amount) || 0) * 100) / 100;

/** ₹ with exact paise only when there are paise: ₹2,805, ₹833.33. */
export const inrExact = (amount: number): string => {
  const paise = Math.round(Math.abs(Number(amount) || 0) * 100);
  const rupees = Math.floor(paise / 100).toLocaleString('en-IN');
  const rest = paise % 100;
  return rest === 0 ? `₹${rupees}` : `₹${rupees}.${String(rest).padStart(2, '0')}`;
};

/** Signed exact rupees: -₹167.18, never ₹-167.18. */
export const inrExactSigned = (amount: number): string =>
  amount < 0 ? `-${inrExact(amount)}` : inrExact(amount);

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

export const normalizeLinkedType = (value?: string | null) => {
  const type = (value || 'expenses').trim().toLowerCase();
  return type === 'expense' ? 'expenses' : type;
};

/**
 * Same category in the same EFFECTIVE period = duplicate budget.
 * Legacy undated budgets (no year/month, e.g. an old Food ₹300) are shown
 * in every month view, so they must key against the viewed month — with
 * empty year/month they never matched the dated Food budget beside them
 * and the duplicate warning silently missed them.
 * Expense budgets ignore linked_id (a stray id does not make two Food
 * budgets different); savings/investment budgets keep linked_id so two
 * different funds/goals with the same name are not false duplicates.
 */
export function duplicateBudgetKey(
  budget: BudgetPeriodFields,
  fallback?: { year: number; month: number; week?: number },
): string {
  const linkedType = normalizeLinkedType(budget.linked_type);
  const year = budget.year ?? fallback?.year ?? '';
  const month = budget.month ?? (budget.period === 'yearly' && !fallback ? 0 : fallback?.month ?? '');
  return [
    // Old names (Groceries, Food) and new taxonomy values
    // (Food & Groceries › Groceries) are the same budget category.
    linkedType === 'expenses' ? canonicalCategoryKey(budget.category) : normalizeBudgetName(budget.category),
    budget.period,
    linkedType,
    linkedType === 'expenses' ? '' : (budget.linked_id || normalizeBudgetName(budget.category)),
    year,
    month,
    budget.period === 'weekly' ? (budget.week ?? fallback?.week ?? '') : '',
  ].join('|');
}

export type BudgetRow<T> = T & { rowKey: string; isLegacyInstance?: boolean };

/**
 * All-months view: a legacy undated monthly budget applies to every month
 * (it is shown in each month view), so expand it into one instance per
 * month that has dated monthly budgets in the selection. Without this,
 * December (17, incl. legacy Food ₹300) + November (2, incl. same legacy)
 * showed only 18 tracked / ₹43,300 in All months instead of the 19
 * month-instances / ₹43,600 the month views add up to. The original id is
 * kept for edit/delete; rowKey makes each instance unique for rendering.
 */
export function expandLegacyMonthlyBudgets<T extends BudgetPeriodFields & { id: string }>(
  budgets: T[],
  selectedYear: number,
  selectedMonth: number,
  fallback: { year: number; month: number },
): BudgetRow<T>[] {
  if (selectedMonth !== -1) {
    return budgets.map((budget) => ({ ...budget, rowKey: budget.id }));
  }
  const datedMonths = new Map<string, { year: number; month: number }>();
  budgets.forEach((budget) => {
    if (budget.period === 'monthly' && budget.year != null && budget.month != null
      && (selectedYear === -1 || budget.year === selectedYear)) {
      datedMonths.set(`${budget.year}-${budget.month}`, { year: budget.year, month: budget.month });
    }
  });
  const months = datedMonths.size > 0
    ? [...datedMonths.values()].sort((a, b) => a.year - b.year || a.month - b.month)
    : [fallback];
  return budgets.flatMap((budget): BudgetRow<T>[] => {
    const isLegacyMonthly = budget.period === 'monthly' && budget.year == null && budget.month == null;
    if (!isLegacyMonthly) return [{ ...budget, rowKey: budget.id }];
    return months.map(({ year, month }) => ({
      ...budget,
      year,
      month,
      rowKey: `${budget.id}-legacy-${year}-${month}`,
      isLegacyInstance: true,
    }));
  });
}

export interface MatchedEntry { id: string; amount: number; date?: string }

export interface MergedBudgetGroup<T> {
  key: string;
  rows: T[];
  category: string;
  period: 'monthly' | 'weekly' | 'yearly';
  linkedType: string;
  /** Duplicate limits added together (Food ₹300 + ₹1,500 = ₹1,800). */
  limit: number;
  /** Matched spend counted once, never once per duplicate card. */
  spent: number;
  remaining: number;
  isDuplicate: boolean;
  /** Canonical merged count: how many budget rows this group combines
   *  (old Food + Groceries + new taxonomy rows all count). AI tips and
   *  cards must say this number, never assume "two". */
  count: number;
}

/** AI-tip sentence for duplicate groups, using each group's canonical
 *  merged count (4 Groceries budgets must read "4 budgets", not two). */
export function duplicateBudgetTipText(
  groups: { category: string; count?: number }[],
  viewLabel: string,
): string {
  const parts = groups.map((group) => {
    const count = Math.max(2, group.count || 2);
    return `${group.category} has ${count} budgets`;
  });
  const subject = parts.length === 1
    ? parts[0]
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${subject} covering the same period in ${viewLabel}. Their limits are added together and spend is counted once in totals.`;
}

/**
 * Duplicate budgets (same category + effective period) merged for every
 * total: limits are summed, spend is counted once. This is the same
 * grouping Home uses for its budget list, so Home, the Budgets header,
 * over/near/safe counts and AI tips all agree. Individual cards stay
 * visible with their duplicate warning — only aggregation merges.
 * Rows in different periods (Nov Food vs Dec Food, monthly vs yearly)
 * are separate groups because duplicateBudgetKey includes the period.
 */
export function mergedBudgetGroups<
  T extends BudgetPeriodFields & { category: string; limit_amount: number; spent?: number; matchedEntries?: MatchedEntry[] },
>(rows: T[], fallback?: { year: number; month: number; week?: number }): MergedBudgetGroup<T>[] {
  const groups = new Map<string, T[]>();
  rows.forEach((row) => {
    const key = duplicateBudgetKey(row, fallback);
    groups.set(key, [...(groups.get(key) || []), row]);
  });
  return [...groups.entries()].map(([key, groupRows]) => {
    const limit = groupRows.reduce((sum, row) => sum + Number(row.limit_amount || 0), 0);
    const spent = groupRows.some((row) => row.matchedEntries)
      ? uniqueMatchedTotal(groupRows.map((row) => ({ matchedEntries: row.matchedEntries || [] })))
      // No matched entries: duplicate cards share the same spend, so the
      // largest card spend is the group spend (never the sum).
      : Math.max(0, ...groupRows.map((row) => Number(row.spent || 0)));
    return {
      key,
      rows: groupRows,
      category: groupRows[0].category,
      period: groupRows[0].period,
      linkedType: normalizeLinkedType(groupRows[0].linked_type),
      limit,
      spent,
      remaining: limit - spent,
      isDuplicate: groupRows.length > 1,
      count: groupRows.length,
    };
  });
}

export interface SafeSpendCap {
  /** Smaller of cash left and plan left, floored at 0. */
  safeTotal: number;
  perDay: number;
  cashKnown: boolean;
}

/**
 * Safe/day, simple rule the user asked for:
 *   floor(smaller of cash left and plan left / days left)
 * Examples: cash ₹2,805, plan ₹4,055, 10 days -> ₹280/day.
 *           cash ₹1,418, plan ₹8,568, 10 days -> ₹141/day.
 * Bills due are NOT subtracted here. Reminders have no reliable link
 * to a budget, and a bill already allocated in the plan would be
 * reserved twice; subtracting ₹4,450 bills from ₹1,418 cash also
 * forced Safe to ₹0 even though cash is left. Bills due are shown
 * separately in the info text instead. Unknown cash (null) is not
 * treated as ₹0 — plan left alone is used and labelled.
 */
export function safeSpendCap(input: {
  planLeft: number;
  cashLeft: number | null;
  days: number;
}): SafeSpendCap {
  const safeTotal = Math.max(0, input.cashLeft == null
    ? input.planLeft
    : Math.min(input.planLeft, input.cashLeft));
  return {
    safeTotal,
    // Floor: ₹2,805 / 10 days is ₹280/day, never ₹281 (that overspends).
    perDay: input.days > 0 ? Math.floor(safeTotal / input.days) : 0,
    cashKnown: input.cashLeft != null,
  };
}

/** Header spend: every matched transaction counted once, even if two
 * duplicate (or monthly + yearly) budget cards both match it. */
export function uniqueMatchedTotal(rows: { matchedEntries: MatchedEntry[] }[]): number {
  const seen = new Map<string, number>();
  rows.forEach((row) => row.matchedEntries.forEach((entry) => {
    if (!seen.has(entry.id)) seen.set(entry.id, Number(entry.amount || 0));
  }));
  return [...seen.values()].reduce((sum, amount) => sum + amount, 0);
}

export interface SafeGuidance {
  label: string;
  amount: number | null;
  note?: string;
  /** Days left including today, only while the period is running. */
  daysLeft: number | null;
  daysInPeriod: number | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  phase: 'current' | 'past' | 'future' | null;
}

const wholeDaysBetween = (from: Date, to: Date) =>
  Math.max(1, Math.round((dayStart(to.getFullYear(), to.getMonth(), to.getDate()).getTime()
    - dayStart(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) / 86400000) + 1);

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Compact period dates, e.g. "1–31 Dec 2026" or "1 Dec 2026 – 31 Jan 2027". */
export function formatBudgetPeriod(interval: DateInterval): string {
  const { start, end } = interval;
  if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
    return `${start.getDate()}–${end.getDate()} ${MONTH_SHORT[start.getMonth()]} ${start.getFullYear()}`;
  }
  if (start.getFullYear() === end.getFullYear()) {
    return `${start.getDate()} ${MONTH_SHORT[start.getMonth()]} – ${end.getDate()} ${MONTH_SHORT[end.getMonth()]} ${end.getFullYear()}`;
  }
  return `${start.getDate()} ${MONTH_SHORT[start.getMonth()]} ${start.getFullYear()} – ${end.getDate()} ${MONTH_SHORT[end.getMonth()]} ${end.getFullYear()}`;
}

/**
 * Safe/day for one exact period. A monthly period is the 1st to month
 * end; while it is running the divisor is the days left INCLUDING today
 * (21 Dec in a 1–31 Dec period = 11 days, remaining / 11). Home and the
 * Budgets page both use this so the figure always reconciles.
 */
export function periodSafeGuidance(
  remaining: number,
  interval: DateInterval,
  now: Date = new Date(),
): SafeGuidance {
  const daysInPeriod = wholeDaysBetween(interval.start, interval.end);
  const base = { daysInPeriod, periodStart: interval.start, periodEnd: interval.end };
  const phase = now < interval.start ? 'future' as const : now > interval.end ? 'past' as const : 'current' as const;
  const daysLeft = phase === 'current' ? wholeDaysBetween(now, interval.end) : null;
  if (remaining <= 0) {
    return { ...base, label: 'Budget plan fully used', amount: 0, daysLeft, phase };
  }
  if (phase === 'future') {
    return { ...base, label: 'Safe to spend / day', amount: remaining / daysInPeriod, daysLeft: null, phase };
  }
  if (phase === 'past') {
    return { ...base, label: 'Avg safe / day in that period', amount: remaining / daysInPeriod, daysLeft: null, phase };
  }
  return { ...base, label: 'Safe to spend / day', amount: remaining / (daysLeft ?? 1), daysLeft, phase };
}

/**
 * Safe/day only when it means something:
 * - current month/week/yearly period: remaining / days left incl. today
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
  const none = { daysLeft: null, daysInPeriod: null, periodStart: null, periodEnd: null, phase: null };
  if (input.intervals.length === 0) return { ...none, label: 'No budgets in this view', amount: null };
  if (input.periodFilter === 'all') {
    return { ...none, label: 'Monthly + yearly combined', amount: null, note: 'Safe/day is shown in Monthly, Weekly or Yearly view.' };
  }
  if (input.selectedYear === -1 || (input.periodFilter !== 'yearly' && input.selectedMonth === -1)) {
    return { ...none, label: 'Across the selected periods', amount: null, note: 'Pick one month to see safe/day.' };
  }
  const interval = {
    start: new Date(Math.min(...input.intervals.map((i) => i.start.getTime()))),
    end: new Date(Math.max(...input.intervals.map((i) => i.end.getTime()))),
  };
  return periodSafeGuidance(input.remaining, interval, input.now ?? new Date());
}

export interface MergedDuplicateDisplay {
  displaySpent: number;
  displayLimit: number;
  duplicateCount: number;
}

/**
 * Duplicate cards must all show the SAME combined spent/total.
 * Individual matching can differ per card (an old "Groceries" card
 * matched ₹4,839 while the new taxonomy card matched ₹4,919 after an
 * ₹80 dinner), so one card looked stale. The merged group unions the
 * matched entries once; every duplicate card displays that union and
 * the summed limit. Recomputed from current expenses on every render
 * memo, so expense save/delete refreshes all cards together.
 */
export function withMergedDuplicateDisplay<
  T extends BudgetPeriodFields & { category: string; limit_amount: number; spent?: number; matchedEntries?: MatchedEntry[] },
>(rows: T[], fallback?: { year: number; month: number; week?: number }): Array<T & MergedDuplicateDisplay> {
  const groups = new Map(mergedBudgetGroups(rows, fallback).map((group) => [group.key, group]));
  return rows.map((row) => {
    const group = groups.get(duplicateBudgetKey(row, fallback));
    return {
      ...row,
      displaySpent: group ? group.spent : Number(row.spent || 0),
      displayLimit: group ? group.limit : Number(row.limit_amount || 0),
      duplicateCount: group ? group.rows.length : 1,
    };
  });
}
