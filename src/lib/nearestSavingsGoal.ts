/**
 * Shared nearest-savings-goal logic for the Savings page and AI tips.
 *
 * Nearest = least money remaining, then earliest target date, then highest
 * percentage complete, then name. Goals tied on both remaining amount and
 * target date are returned together so the UI can say "2 nearest goals"
 * instead of silently picking one (and the card and AI tip disagreeing).
 *
 * Finish estimates use only that goal's own additions. Existing-balance
 * assignments/reconciliations are bookkeeping, not monthly saving, and are
 * excluded. With additions in 2+ recent months the rate is the median of
 * the last three active months ("recurring"); with a single recent active
 * month the estimate is labelled as based on the last addition.
 */

export interface NearestGoalInput {
  savings?: {
    id: string;
    name: string;
    target?: number;
    current?: number;
    /** Target date (yyyy-mm-dd). */
    date?: string;
    status?: string;
    used_amount?: number;
  }[];
  savingsTransactions?: {
    savings_goal_id: string;
    amount: number;
    date: string;
    notes?: string;
  }[];
  expenses?: { goalId?: string | null; amount?: number }[];
}

export interface GoalEstimate {
  /** Rupees per month used for the estimate (0 = no estimate). */
  monthlyRate: number;
  /** Whole months to finish at that rate (null = no estimate). */
  months: number | null;
  basis: 'recurring' | 'last-addition' | 'none';
  lastAdditionDate: string | null;
}

export interface NearestSavingsGoal<G = NonNullable<NearestGoalInput['savings']>[number]> {
  goal: G;
  /** Saved minus spent-from-goal, never below zero. */
  net: number;
  pct: number;
  remaining: number;
  targetDate: string | null;
  estimate: GoalEstimate;
}

const isExistingBalanceNote = (notes?: string) =>
  Boolean(notes?.startsWith('Existing balance adjustment:')
    || notes?.startsWith('Existing balance allocation:'));

/** A real contribution to a goal (not existing-balance bookkeeping). */
export const isSavingsContribution = (transaction: { amount?: number; notes?: string }) =>
  Number(transaction.amount || 0) > 0 && !isExistingBalanceNote(transaction.notes);

const validDateKey = (value?: string | null): string | null => {
  if (!value) return null;
  const key = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && !Number.isNaN(new Date(`${key}T12:00:00`).getTime())
    ? key
    : null;
};

const monthIndex = (dateKey: string) =>
  Number(dateKey.slice(0, 4)) * 12 + Number(dateKey.slice(5, 7)) - 1;

function estimateForGoal(
  goalId: string,
  remaining: number,
  transactions: NonNullable<NearestGoalInput['savingsTransactions']>,
  now: Date,
): GoalEstimate {
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const currentMonth = monthIndex(todayKey);
  const own = transactions
    .filter((t) => t.savings_goal_id === goalId && isSavingsContribution(t))
    .map((t) => ({ amount: Number(t.amount), date: validDateKey(t.date) }))
    .filter((t): t is { amount: number; date: string } => Boolean(t.date) && t.date <= todayKey)
    .sort((a, b) => b.date.localeCompare(a.date));

  if (!own.length || remaining <= 0) {
    return { monthlyRate: 0, months: remaining <= 0 ? 0 : null, basis: 'none', lastAdditionDate: own[0]?.date ?? null };
  }

  // Monthly totals for recent active months only (last 6 calendar months),
  // so a stale one-off from long ago does not become a monthly rate.
  const byMonth = new Map<number, number>();
  for (const entry of own) {
    const idx = monthIndex(entry.date);
    if (currentMonth - idx > 5) continue;
    byMonth.set(idx, (byMonth.get(idx) || 0) + entry.amount);
  }
  const activeMonths = [...byMonth.entries()].sort((a, b) => b[0] - a[0]);
  if (!activeMonths.length) {
    return { monthlyRate: 0, months: null, basis: 'none', lastAdditionDate: own[0].date };
  }

  if (activeMonths.length >= 2) {
    const recent = activeMonths.slice(0, 3).map(([, total]) => total).sort((a, b) => a - b);
    const median = recent[Math.floor(recent.length / 2)];
    return {
      monthlyRate: median,
      months: Math.max(1, Math.ceil(remaining / median)),
      basis: 'recurring',
      lastAdditionDate: own[0].date,
    };
  }

  const lastMonthTotal = activeMonths[0][1];
  return {
    monthlyRate: lastMonthTotal,
    months: Math.max(1, Math.ceil(remaining / lastMonthTotal)),
    basis: 'last-addition',
    lastAdditionDate: own[0].date,
  };
}

/**
 * The nearest incomplete goal(s). Returns more than one entry only for a
 * true tie on remaining amount + target date. When every goal is complete,
 * returns the completed goal(s) nearest by the same ordering.
 */
export function getNearestSavingsGoals<G extends NonNullable<NearestGoalInput['savings']>[number]>(
  data: { savings?: G[]; savingsTransactions?: NearestGoalInput['savingsTransactions']; expenses?: NearestGoalInput['expenses'] },
  now: Date = new Date(),
): NearestSavingsGoal<G>[] {
  const transactions = data.savingsTransactions || [];
  const usedByGoal = new Map<string, number>();
  for (const expense of data.expenses || []) {
    if (!expense.goalId) continue;
    usedByGoal.set(expense.goalId, (usedByGoal.get(expense.goalId) || 0) + Number(expense.amount || 0));
  }

  const seen = new Set<string>();
  const entries: NearestSavingsGoal<G>[] = [];
  for (const goal of data.savings || []) {
    if (seen.has(goal.id)) continue;
    seen.add(goal.id);
    if ((goal.status ?? 'active') === 'completed') continue;
    const target = Number(goal.target || 0);
    if (target <= 0) continue;
    const used = usedByGoal.has(goal.id) ? usedByGoal.get(goal.id)! : Number(goal.used_amount || 0);
    const net = Math.max(0, Number(goal.current || 0) - used);
    const remaining = Math.max(0, target - net);
    entries.push({
      goal,
      net,
      pct: Math.min(100, (net / target) * 100),
      remaining,
      targetDate: validDateKey(goal.date),
      estimate: estimateForGoal(goal.id, remaining, transactions, now),
    });
  }
  if (!entries.length) return [];

  const incomplete = entries.filter((entry) => entry.remaining > 0);
  const pool = incomplete.length ? incomplete : entries;
  const sorted = [...pool].sort((a, b) =>
    a.remaining - b.remaining
    || (a.targetDate ?? '9999-12-31').localeCompare(b.targetDate ?? '9999-12-31')
    || b.pct - a.pct
    || a.goal.name.localeCompare(b.goal.name)
    || a.goal.id.localeCompare(b.goal.id));

  const first = sorted[0];
  return sorted.filter((entry) =>
    Math.abs(entry.remaining - first.remaining) < 0.005
    && entry.targetDate === first.targetDate);
}
