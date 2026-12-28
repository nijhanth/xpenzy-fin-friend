import React, { useMemo, useState } from 'react';
import { Sparkles, Loader2, RefreshCw, TrendingUp, AlertTriangle, CheckCircle, ChevronDown, ArrowRight, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';
import { useFinancial } from '@/contexts/FinancialContext';
import { getNearestSavingsGoals, isSavingsContribution } from '@/lib/nearestSavingsGoal';
import { formatDisplayDate } from '@/lib/dateFormat';
import { canonicalCategoryKey } from '@/lib/categoryTaxonomy';
import { duplicateBudgetTipText } from '@/lib/budgetTotals';

const CHAT_URL = `${SUPABASE_URL}/functions/v1/ai-assistant`;

type Focus = 'expenses' | 'budget' | 'income' | 'savings' | 'investments' | 'notes';
export interface BudgetTipInput {
  rows: { category: string; used: number; limit: number; period: string; linkedType: string; isDuplicate?: boolean; duplicateCount?: number }[];
  totalLimit: number;
  totalUsed: number;
  remaining: number;
  safePerDay: number | null;
  safeLabel: string;
  /** Plain cap formula from the Budgets header, e.g.
   *  "Plan left ₹X · Cash left ₹Y · Bills due ₹Z => Safe ₹A/day". */
  safeFormula?: string;
  /** Days the safe/day figure is divided by (left incl. today, or period days). */
  daysLeft?: number | null;
  periodLabel: string;
  unbudgeted?: { name: string; total: number };
}
export interface ReminderTipInput {
  title: string;
  amount?: number | string;
  due_date?: string;
  category?: string;
  priority?: string;
  is_completed?: boolean;
}
interface Tip {
  icon: string;
  title: string;
  body: string;
  detail: string;
  actionLabel: string;
  screen: string;
  tone: 'rose' | 'amber' | 'emerald' | 'sky' | 'violet' | 'teal';
  priority: number;
}

const inr = (value: number) => `₹${Math.round(Math.abs(value)).toLocaleString('en-IN')}`;
const norm = (value?: string | null) => (value || '').trim().toLowerCase().replace(/s$/, '');
const dayMs = 86400000;
const parseDay = (value?: string) => {
  if (!value) return null;
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
};
const sameMonth = (value: string, ref: Date) => {
  const date = parseDay(value);
  return Boolean(date && date.getFullYear() === ref.getFullYear() && date.getMonth() === ref.getMonth());
};
const sumBy = <T,>(items: T[], key: (item: T) => string, amount: (item: T) => number) => {
  const map = new Map<string, { total: number; count: number }>();
  items.forEach((item) => {
    const name = key(item) || 'Other';
    const row = map.get(name) || { total: 0, count: 0 };
    row.total += amount(item);
    row.count += 1;
    map.set(name, row);
  });
  return [...map.entries()].map(([name, row]) => ({ name, ...row })).sort((a, b) => b.total - a.total);
};

const toneStyles: Record<Tip['tone'], string> = {
  rose: 'border-l-rose-500 bg-rose-500/10',
  amber: 'border-l-amber-500 bg-amber-500/10',
  emerald: 'border-l-emerald-500 bg-emerald-500/10',
  sky: 'border-l-sky-500 bg-sky-500/10',
  violet: 'border-l-violet-500 bg-violet-500/10',
  teal: 'border-l-teal-500 bg-teal-500/10',
};
const focusGlow: Record<Focus, string> = {
  expenses: 'from-rose-500/15',
  budget: 'from-amber-500/15',
  income: 'from-emerald-500/15',
  savings: 'from-sky-500/15',
  investments: 'from-violet-500/15',
  notes: 'from-teal-500/15',
};

/**
 * Personal tips only: every tip is calculated from the signed-in user's own
 * records for this page. No weekly/monthly recap, no generic advice.
 * Tap a tip to expand it, then tap its action to open the related page.
 */
export const AIInsightsCard: React.FC<{
  title?: string;
  focus?: Focus;
  autoGenerate?: boolean;
  isDataLoading?: boolean;
  showLanguageSelector?: boolean;
  reminders?: ReminderTipInput[];
  budgetView?: BudgetTipInput;
  /** Screen the card is shown on; actions pointing there are hidden. */
  currentScreen?: string;
}> = ({ title = 'AI tips for you', focus = 'expenses', isDataLoading = false, reminders = [], budgetView, currentScreen }) => {
  const { data } = useFinancial();
  const [expanded, setExpanded] = useState<number | null>(0);
  const [isDismissed, setIsDismissed] = useState(false);

  const tips = useMemo<Tip[]>(() => {
    const now = new Date();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const monthName = now.toLocaleString('en-IN', { month: 'long' });
    const daysLeft = Math.max(1, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1);
    const out: Tip[] = [];

    const monthExpenses = data.expenses.filter((e) => sameMonth(e.date, now));
    const prevExpenses = data.expenses.filter((e) => sameMonth(e.date, lastMonth));
    const monthIncome = data.income.filter((e) => sameMonth(e.date, now));
    const prevIncome = data.income.filter((e) => sameMonth(e.date, lastMonth));
    const expenseTotal = monthExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
    const incomeTotal = monthIncome.reduce((s, e) => s + Number(e.amount || 0), 0);
    const byCategory = sumBy(monthExpenses, (e) => e.customCategory || e.category, (e) => Number(e.amount || 0));
    const prevByCategory = sumBy(prevExpenses, (e) => e.customCategory || e.category, (e) => Number(e.amount || 0));

    // Current-month budget usage, calculated from records (not cached values).
    const budgetRows = data.budgets
      .filter((b) => b.period === 'monthly' && Number(b.limit_amount || 0) > 0 && (b.year == null || b.year === now.getFullYear()) && (b.month == null || b.month === now.getMonth()))
      .map((budget) => {
        let used = 0;
        if (budget.linked_type === 'savings' && budget.linked_id) {
          used = data.savingsTransactions.filter((t) => t.savings_goal_id === budget.linked_id && sameMonth(t.date, now)).reduce((s, t) => s + Number(t.amount || 0), 0);
        } else if (budget.linked_type === 'investment' && budget.linked_id) {
          used = data.investmentTransactions.filter((t) => t.investment_id === budget.linked_id && sameMonth(t.date, now)).reduce((s, t) => s + Number(t.amount || 0), 0);
        } else {
          used = monthExpenses.filter((e) => norm(e.customCategory || e.category) === norm(budget.category)).reduce((s, e) => s + Number(e.amount || 0), 0);
        }
        const limit = Number(budget.limit_amount || 0);
        return { budget, used, limit, pct: limit ? (used / limit) * 100 : 0 };
      })
      .sort((a, b) => b.pct - a.pct);
    // Duplicate budgets merged before any over/near judgement: limits
    // summed, spend counted once (same grouping as Home/Budgets
    // header). Food ₹300 + ₹1,500 with ₹1,000 spent is safe, not over.
    const mergedBudgetRows = (() => {
      const groups = new Map<string, { budget: (typeof budgetRows)[number]['budget']; used: number; limit: number; count: number }>();
      budgetRows.forEach((row) => {
        const linkedType = row.budget.linked_type || 'expenses';
        const key = linkedType === 'expenses'
          ? `expenses:${canonicalCategoryKey(row.budget.category)}`
          : `${linkedType}:${row.budget.linked_id || norm(row.budget.category)}`;
        const existing = groups.get(key);
        if (existing) {
          existing.limit += row.limit;
          existing.used = Math.max(existing.used, row.used);
          existing.count += 1;
        } else {
          groups.set(key, { budget: row.budget, used: row.used, limit: row.limit, count: 1 });
        }
      });
      return [...groups.values()]
        .map((row) => ({ ...row, pct: row.limit ? (row.used / row.limit) * 100 : 0, isDuplicate: row.count > 1 }))
        .sort((a, b) => b.pct - a.pct);
    })();
    const overBudget = mergedBudgetRows.find((row) => row.pct >= 100 && row.budget.linked_type !== 'savings' && row.budget.linked_type !== 'investment');
    const nearBudget = mergedBudgetRows.find((row) => row.pct >= 80 && row.pct < 100 && row.budget.linked_type !== 'savings' && row.budget.linked_type !== 'investment');

    if (focus === 'expenses') {
      if (overBudget) out.push({
        icon: '🚨', tone: 'rose', priority: 100,
        title: `${overBudget.budget.category} is over budget`,
        body: `${inr(overBudget.used)} spent of ${inr(overBudget.limit)} — ${inr(overBudget.used - overBudget.limit)} over (${Math.round(overBudget.pct)}% used).`,
        detail: `Pause new ${overBudget.budget.category} spending for the remaining ${daysLeft} day${daysLeft === 1 ? '' : 's'} of ${monthName}, or raise this budget if the cost is fixed.`,
        actionLabel: 'Open Budgets', screen: 'budget',
      });
      const top = byCategory[0];
      if (top && expenseTotal > 0) {
        const prev = prevByCategory.find((row) => norm(row.name) === norm(top.name))?.total || 0;
        const change = prev > 0 ? Math.round(((top.total - prev) / prev) * 100) : null;
        out.push({
          icon: '🧾', tone: 'amber', priority: 80,
          title: `${top.name} is your biggest spend`,
          body: `${inr(top.total)} in ${monthName} · ${Math.round((top.total / expenseTotal) * 100)}% of all spending · ${top.count} ${top.count === 1 ? 'entry' : 'entries'}${change !== null ? ` · ${change >= 0 ? '+' : ''}${change}% vs last month` : ''}.`,
          detail: change !== null && change > 15
            ? `${top.name} grew ${change}% over last month (${inr(prev)} → ${inr(top.total)}). Cutting it by 10% saves about ${inr(top.total * 0.1)}.`
            : `A 10% cut in ${top.name} saves about ${inr(top.total * 0.1)} this month.`,
          actionLabel: 'View Expenses', screen: 'expenses',
        });
      }
      const biggest = [...monthExpenses].sort((a, b) => Number(b.amount) - Number(a.amount))[0];
      if (biggest && expenseTotal > 0 && Number(biggest.amount) / expenseTotal >= 0.2) out.push({
        icon: '💸', tone: 'sky', priority: 60,
        title: `One entry is ${Math.round((Number(biggest.amount) / expenseTotal) * 100)}% of spending`,
        body: `${biggest.notes?.trim() || biggest.category} · ${inr(Number(biggest.amount))} · ${biggest.date.slice(0, 10)}.`,
        detail: 'Check this entry is correct and in the right category — one wrong big entry changes every total and budget.',
        actionLabel: 'Check Expenses', screen: 'expenses',
      });
      const budgetedNames = new Set(budgetRows.map((row) => norm(row.budget.category)));
      const unbudgeted = byCategory.find((row) => !budgetedNames.has(norm(row.name)));
      if (unbudgeted && budgetRows.length) out.push({
        icon: '🎯', tone: 'violet', priority: 50,
        title: `No budget for ${unbudgeted.name}`,
        body: `${inr(unbudgeted.total)} spent in ${monthName} with no budget watching it.`,
        detail: `Create a ${unbudgeted.name} budget near ${inr(unbudgeted.total)} so next month you get warned before it grows.`,
        actionLabel: 'Create Budget', screen: 'budget',
      });
      if (incomeTotal > 0 && expenseTotal > 0) out.push({
        icon: expenseTotal > incomeTotal ? '⚠️' : '💚', tone: expenseTotal > incomeTotal ? 'rose' : 'emerald', priority: 40,
        title: expenseTotal > incomeTotal ? 'Spending is above income' : 'You are spending within income',
        body: `${inr(expenseTotal)} spent vs ${inr(incomeTotal)} income in ${monthName} (${Math.round((expenseTotal / incomeTotal) * 100)}% of income).`,
        detail: expenseTotal > incomeTotal
          ? `You are ${inr(expenseTotal - incomeTotal)} over income with ${daysLeft} days left. Your biggest category above is the fastest place to slow down.`
          : `${inr(incomeTotal - expenseTotal)} of income is still unspent with ${daysLeft} days left — safe to spend about ${inr((incomeTotal - expenseTotal) / daysLeft)}/day.`,
        actionLabel: 'See Reports', screen: 'reports',
      });
    }

    if (focus === 'budget') {
      // When the Budget page passes its filtered view, tips use exactly the
      // header numbers for that period/month/year selection.
      const rows = (budgetView?.rows ?? mergedBudgetRows.map((row) => ({
        category: row.budget.category,
        used: row.used,
        limit: row.limit,
        period: row.budget.period,
        linkedType: row.budget.linked_type || 'expenses',
        isDuplicate: row.isDuplicate,
        duplicateCount: row.count,
      }))).map((row) => ({ ...row, pct: row.limit ? (row.used / row.limit) * 100 : 0 }))
        .sort((a, b) => b.pct - a.pct);
      const viewLabel = budgetView?.periodLabel ?? monthName;
      const viewOver = rows.find((row) => row.pct >= 100 && row.linkedType === 'expenses');
      const viewNear = rows.find((row) => row.pct >= 80 && row.pct < 100 && row.linkedType === 'expenses');
      // Canonical merged count per duplicate group (4 Groceries rows
      // merged = 4, never a hardcoded "two").
      const duplicateGroups = [...new Map(
        rows.filter((row) => row.isDuplicate)
          .map((row) => [row.category, { category: row.category, count: row.duplicateCount || 2 }]),
      ).values()];
      const duplicateCategories = duplicateGroups.map((group) => group.category);
      if (duplicateCategories.length > 0) out.push({
        icon: '⚠️', tone: 'amber', priority: 95,
        title: duplicateCategories.length === 1
          ? `Duplicate ${duplicateCategories[0]} budget`
          : `Duplicate budgets: ${duplicateCategories.join(', ')}`,
        body: duplicateBudgetTipText(duplicateGroups, viewLabel),
        detail: 'Edit or delete the duplicates so each category has one clear limit. Nothing was deleted automatically.',
        actionLabel: 'Open Budgets', screen: 'budget',
      });
      if (viewOver) out.push({
        icon: '🚨', tone: 'rose', priority: 100,
        title: `${viewOver.category} over by ${inr(viewOver.used - viewOver.limit)}`,
        body: `${inr(viewOver.used)} of ${inr(viewOver.limit)} used (${Math.round(viewOver.pct)}%) in ${viewLabel}.`,
        detail: 'Either stop this category for the rest of the period, or edit the budget if this amount is your new normal — an always-red budget stops warning you.',
        actionLabel: 'Open Budgets', screen: 'budget',
      });
      if (viewNear) out.push({
        icon: '⏳', tone: 'amber', priority: 85,
        title: `${viewNear.category} has only ${inr(viewNear.limit - viewNear.used)} left`,
        body: `${Math.round(viewNear.pct)}% used in ${viewLabel}${budgetView?.daysLeft ? ` · about ${inr(Math.max(0, viewNear.limit - viewNear.used) / Math.max(1, budgetView.daysLeft))}/day for this category` : ''}.`,
        detail: `Keep ${viewNear.category} inside the remaining ${inr(viewNear.limit - viewNear.used)} and this budget finishes green.`,
        actionLabel: 'Open Budgets', screen: 'budget',
      });
      // Merged duplicate groups: limit summed, spend once — same totals
      // as the Budgets header when a view is passed.
      const totalLimit = budgetView?.totalLimit
        ?? mergedBudgetRows.reduce((sum, r) => sum + r.limit, 0);
      const totalUsed = budgetView?.totalUsed
        ?? mergedBudgetRows.reduce((sum, r) => sum + r.used, 0);
      if (totalLimit > 0) out.push({
        icon: '🛡️', tone: totalUsed > totalLimit ? 'rose' : 'emerald', priority: 70,
        title: totalUsed > totalLimit
          ? 'All budgets together are over'
          : budgetView
            ? (budgetView.safePerDay != null ? `${budgetView.safeLabel} ${inr(budgetView.safePerDay)}/day` : `${inr(budgetView.remaining)} remaining`)
            : `Safe to spend ${inr(Math.max(0, totalLimit - totalUsed) / daysLeft)}/day`,
        body: `${inr(totalUsed)} used of ${inr(totalLimit)} total budget · ${inr(Math.abs(totalLimit - totalUsed))} ${totalUsed > totalLimit ? 'over' : 'left'} · ${viewLabel}.`,
        detail: `This matches the Budgets header for the selected filter.${budgetView?.safeFormula ? ` ${budgetView.safeFormula}.` : ''} Spending outside a budget is shown as Unbudgeted.`,
        actionLabel: 'View Expenses', screen: 'expenses',
      });
      const unbudgeted = budgetView?.unbudgeted ?? (() => {
        const budgetedNames = new Set(budgetRows.map((row) => norm(row.budget.category)));
        const found = byCategory.find((row) => !budgetedNames.has(norm(row.name)));
        return found ? { name: found.name, total: found.total } : undefined;
      })();
      if (unbudgeted) out.push({
        icon: '🎯', tone: 'violet', priority: 55,
        title: `${unbudgeted.name} (${inr(unbudgeted.total)}) has no budget`,
        body: `${inr(unbudgeted.total)} spent in ${viewLabel} with no budget watching it.`,
        detail: `Add a ${unbudgeted.name} budget around ${inr(unbudgeted.total)} so you get warned at 80% next time.`,
        actionLabel: 'Create Budget', screen: 'budget',
      });
    }

    if (focus === 'income') {
      const bySource = sumBy(monthIncome, (e) => e.customCategory || e.category, (e) => Number(e.amount || 0));
      const prevTotal = prevIncome.reduce((s, e) => s + Number(e.amount || 0), 0);
      if (incomeTotal > 0 && prevTotal > 0) {
        const change = Math.round(((incomeTotal - prevTotal) / prevTotal) * 100);
        out.push({
          icon: change >= 0 ? '📈' : '📉', tone: change >= 0 ? 'emerald' : 'rose', priority: 80,
          title: `Income ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}% vs last month`,
          body: `${inr(incomeTotal)} in ${monthName} vs ${inr(prevTotal)} last month.`,
          detail: change < 0
            ? 'If a regular payment is still pending, add it when it arrives. If income really dropped, trim the biggest budget first.'
            : `That is ${inr(incomeTotal - prevTotal)} extra — moving it to savings now keeps it from quietly becoming spending.`,
          actionLabel: change < 0 ? 'Open Budgets' : 'Open Savings', screen: change < 0 ? 'budget' : 'savings',
        });
      }
      const topSource = bySource[0];
      if (topSource && incomeTotal > 0) out.push({
        icon: '💼', tone: 'sky', priority: 65,
        title: `${topSource.name} is ${Math.round((topSource.total / incomeTotal) * 100)}% of income`,
        body: `${inr(topSource.total)} from ${topSource.name} · ${bySource.length} source${bySource.length === 1 ? '' : 's'} in ${monthName}.`,
        detail: bySource.length === 1
          ? 'All income comes from one source. A small second source or a bigger emergency goal protects you if this payment is delayed.'
          : `Other sources add ${inr(incomeTotal - topSource.total)}. Keeping them recorded separately shows which income is regular and which is one-time.`,
        actionLabel: 'See Reports', screen: 'reports',
      });
      const lastIncome = [...data.income].sort((a, b) => b.date.localeCompare(a.date))[0];
      if (lastIncome) {
        const days = Math.floor((new Date(now.toDateString()).getTime() - (parseDay(lastIncome.date)?.getTime() || 0)) / dayMs);
        if (days >= 20) out.push({
          icon: '🗓️', tone: 'amber', priority: 90,
          title: `No income added for ${days} days`,
          body: `Last income: ${lastIncome.customCategory || lastIncome.category} ${inr(Number(lastIncome.amount))} on ${lastIncome.date.slice(0, 10)}.`,
          detail: 'If salary or another payment arrived, add it so budgets, savings rate and reports stay correct.',
          actionLabel: 'Open Income', screen: 'income',
        });
      }
      if (incomeTotal > 0 && expenseTotal > 0) out.push({
        icon: '💚', tone: 'emerald', priority: 50,
        title: `You kept ${Math.max(0, Math.round(((incomeTotal - expenseTotal) / incomeTotal) * 100))}% of income`,
        body: `${inr(incomeTotal)} in · ${inr(expenseTotal)} spent · ${inr(incomeTotal - expenseTotal)} left in ${monthName}.`,
        detail: incomeTotal > expenseTotal
          ? `Moving even half of the ${inr(incomeTotal - expenseTotal)} left into a goal today locks it away from daily spending.`
          : 'Spending passed income this month — check the biggest expense category before adding new commitments.',
        actionLabel: incomeTotal > expenseTotal ? 'Open Savings' : 'View Expenses', screen: incomeTotal > expenseTotal ? 'savings' : 'expenses',
      });
    }

    if (focus === 'savings') {
      const active = data.savings.filter((g) => g.status !== 'completed' && Number(g.target || 0) > 0);
      const available = (g: (typeof active)[number]) => Math.max(0, Number(g.current || 0) - data.expenses.filter((e) => e.goalId === g.id).reduce((sum, e) => sum + Number(e.amount || 0), 0));
      // Same shared selection as the Savings nearest-goal card, tie included.
      const nearestGoals = getNearestSavingsGoals(data, now).filter((entry) => entry.remaining > 0);
      if (nearestGoals.length) {
        const names = nearestGoals.map((entry) => entry.goal.name).join(' and ');
        const estimateLine = (entry: (typeof nearestGoals)[number]) => {
          const { estimate } = entry;
          if (!estimate.months) return `${entry.goal.name}: add money regularly to see a finish estimate.`;
          const months = `${estimate.months} month${estimate.months === 1 ? '' : 's'}`;
          return estimate.basis === 'recurring'
            ? `At ${inr(estimate.monthlyRate)} a month for this goal, ${entry.goal.name} finishes in about ${months}.`
            : `Based on the last addition of ${inr(estimate.monthlyRate)}, ${entry.goal.name} finishes in about ${months}.`;
        };
        out.push({
          icon: '🎯', tone: 'sky', priority: 90,
          title: nearestGoals.length > 1
            ? `${nearestGoals.length} nearest goals: ${names}`
            : `${nearestGoals[0].goal.name} needs only ${inr(nearestGoals[0].remaining)} more`,
          body: nearestGoals.map((entry) =>
            `${entry.goal.name}: ${inr(entry.net)} of ${inr(Number(entry.goal.target))} saved (${Math.round(entry.pct)}%) · ${inr(entry.remaining)} left${entry.targetDate ? ` · target ${formatDisplayDate(entry.targetDate)}` : ''}`,
          ).join(' · '),
          detail: nearestGoals.map(estimateLine).join(' '),
          actionLabel: 'Add money', screen: 'savings',
        });
      }
      const addedTotal = data.savingsTransactions.filter((t) => sameMonth(t.date, now) && isSavingsContribution(t)).reduce((s, t) => s + Number(t.amount || 0), 0);
      if (active.length && addedTotal === 0) out.push({
        icon: '🐷', tone: 'amber', priority: 80,
        title: `No savings added in ${monthName}`,
        body: `${active.length} active goal${active.length === 1 ? '' : 's'} waiting · total saved ${inr(active.reduce((s, g) => s + available(g), 0))}.`,
        detail: incomeTotal > expenseTotal
          ? `You have ${inr(incomeTotal - expenseTotal)} of income unspent — even ${inr(Math.max(500, (incomeTotal - expenseTotal) * 0.25))} into a goal keeps the habit alive.`
          : 'Even a small fixed amount on salary day works better than saving whatever is left at month end.',
        actionLabel: 'Add Savings', screen: 'savings',
      });
      const nearestIds = new Set(nearestGoals.map((entry) => entry.goal.id));
      const idle = active.find((g) => !data.savingsTransactions.some((t) => t.savings_goal_id === g.id && sameMonth(t.date, now) && isSavingsContribution(t)) && !nearestIds.has(g.id));
      if (idle) out.push({
        icon: '⏸️', tone: 'violet', priority: 55,
        title: `${idle.name} got nothing in ${monthName}`,
        body: `${inr(available(idle))} of ${inr(Number(idle.target))} saved (${Math.round((available(idle) / Number(idle.target)) * 100)}%).`,
        detail: 'Too many goals split the same money thin. Finish your nearest goal first, then redirect that amount here.',
        actionLabel: 'Open Savings', screen: 'savings',
      });
    }

    if (focus === 'investments') {
      const holdings = data.investments.filter((i) => Number(i.current || 0) > 0 || Number(i.invested || 0) > 0);
      const invested = holdings.reduce((s, i) => s + Number(i.invested || 0), 0);
      const current = holdings.reduce((s, i) => s + Number(i.current || 0), 0);
      if (invested > 0) {
        const gain = current - invested;
        out.push({
          icon: gain >= 0 ? '📈' : '📉', tone: gain >= 0 ? 'emerald' : 'rose', priority: 80,
          title: gain >= 0 ? `Portfolio up ${inr(gain)}` : `Portfolio down ${inr(gain)}`,
          body: `${inr(current)} current vs ${inr(invested)} invested (${gain >= 0 ? '+' : '−'}${Math.abs((gain / invested) * 100).toFixed(1)}%) across ${holdings.length} holding${holdings.length === 1 ? '' : 's'}.`,
          detail: 'This includes money you added, not only market growth. Check each holding below for its own gain or loss.',
          actionLabel: 'Open Investments', screen: 'investments',
        });
      }
      const topHolding = [...holdings].sort((a, b) => Number(b.current || 0) - Number(a.current || 0))[0];
      if (topHolding && current > 0 && Number(topHolding.current) / current >= 0.5 && holdings.length > 1) out.push({
        icon: '⚖️', tone: 'amber', priority: 85,
        title: `${topHolding.name} is ${Math.round((Number(topHolding.current) / current) * 100)}% of your portfolio`,
        body: `${inr(Number(topHolding.current))} of ${inr(current)} sits in one holding.`,
        detail: 'One holding carrying most of the portfolio means its ups and downs decide your result. New money into a different type balances this slowly.',
        actionLabel: 'Open Investments', screen: 'investments',
      });
      const lossHolding = [...holdings].filter((i) => Number(i.invested || 0) > 0 && Number(i.current || 0) < Number(i.invested || 0))
        .sort((a, b) => (Number(a.current) - Number(a.invested)) - (Number(b.current) - Number(b.invested)))[0];
      if (lossHolding) out.push({
        icon: '🔍', tone: 'sky', priority: 65,
        title: `${lossHolding.name} is below invested amount`,
        body: `${inr(Number(lossHolding.current))} current vs ${inr(Number(lossHolding.invested))} invested · down ${inr(Number(lossHolding.invested) - Number(lossHolding.current))}.`,
        detail: 'A fall alone is not a reason to sell. Check whether the reason you bought it still holds, and whether its current value is updated.',
        actionLabel: 'Review Holding', screen: 'investments',
      });
      const addedThisMonth = data.investmentTransactions.filter((t) => sameMonth(t.date, now)).reduce((s, t) => s + Number(t.amount || 0), 0);
      if (holdings.length && addedThisMonth === 0) out.push({
        icon: '🌱', tone: 'violet', priority: 55,
        title: `No investment added in ${monthName}`,
        body: `${holdings.length} holding${holdings.length === 1 ? '' : 's'} · ${inr(current)} current value.`,
        detail: 'Regular small additions usually beat waiting for the perfect day. Add what fits after budgets and savings.',
        actionLabel: 'Add Investment', screen: 'investments',
      });
    }

    if (focus === 'notes') {
      const today = new Date(now.toDateString()).getTime();
      const open = reminders.filter((r) => !r.is_completed && r.due_date);
      const overdue = open.filter((r) => (parseDay(r.due_date)?.getTime() || 0) < today)
        .sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));
      const dueSoon = open.filter((r) => {
        const due = parseDay(r.due_date)?.getTime() || 0;
        return due >= today && due <= today + 7 * dayMs;
      }).sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));
      if (overdue[0]) {
        const days = Math.floor((today - (parseDay(overdue[0].due_date)?.getTime() || today)) / dayMs);
        out.push({
          icon: '🚨', tone: 'rose', priority: 100,
          title: `${overdue[0].title} is ${days} day${days === 1 ? '' : 's'} overdue`,
          body: `${inr(Number(overdue[0].amount || 0))} · was due ${(overdue[0].due_date || '').slice(0, 10)}${overdue.length > 1 ? ` · ${overdue.length} overdue in total` : ''}.`,
          detail: 'Pay it and mark it complete, or edit the due date if the bill moved — overdue reminders keep alerting until one of those happens.',
          actionLabel: 'Open Reminders', screen: 'notes',
        });
      }
      if (dueSoon.length) {
        const total = dueSoon.reduce((s, r) => s + Number(r.amount || 0), 0);
        out.push({
          icon: '🔔', tone: 'amber', priority: 85,
          title: `${dueSoon.length} payment${dueSoon.length === 1 ? '' : 's'} due in 7 days · ${inr(total)}`,
          body: `Next: ${dueSoon[0].title} ${inr(Number(dueSoon[0].amount || 0))} on ${(dueSoon[0].due_date || '').slice(0, 10)}.`,
          detail: incomeTotal > 0
            ? `That is ${Math.round((total / incomeTotal) * 100)}% of ${monthName} income (${inr(incomeTotal)}). Keep this amount aside so daily spending does not eat it.`
            : 'Keep this amount aside in your account so daily spending does not eat it before the due dates.',
          actionLabel: 'Open Reminders', screen: 'notes',
        });
      }
      if (!overdue.length && !dueSoon.length && open.length) {
        const next = [...open].sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''))[0];
        out.push({
          icon: '✅', tone: 'emerald', priority: 60,
          title: 'Nothing due in the next 7 days',
          body: `Next payment: ${next.title} ${inr(Number(next.amount || 0))} on ${(next.due_date || '').slice(0, 10)}.`,
          detail: 'All clear for this week. Adding bills as soon as they arrive keeps this list trustworthy.',
          actionLabel: 'Open Reminders', screen: 'notes',
        });
      }
    }

    return out.sort((a, b) => b.priority - a.priority).slice(0, 3);
  }, [data, focus, reminders, budgetView]);

  if (isDismissed) {
    return (
      <Card className="rounded-[24px]">
        <CardContent className="flex items-center justify-between gap-4 py-4">
          <p className="text-sm text-muted-foreground">AI tips hidden.</p>
          <Button variant="ghost" size="sm" onClick={() => setIsDismissed(false)}>Show tips</Button>
        </CardContent>
      </Card>
    );
  }

  const emptyAction: Record<Focus, { text: string; label: string; screen: string }> = {
    expenses: { text: 'Add a few expenses and your biggest category, budget risk and safe-to-spend will appear here.', label: 'Open Expenses', screen: 'expenses' },
    budget: { text: 'Create a budget and you will see over-limit, near-limit and safe-to-spend tips from your own numbers.', label: 'Create Budget', screen: 'budget' },
    income: { text: 'Add income and you will see source, change and kept-percentage tips from your own records.', label: 'Open Income', screen: 'income' },
    savings: { text: 'Create a savings goal and your nearest-goal tip will appear here.', label: 'Open Savings', screen: 'savings' },
    investments: { text: 'Add an investment and gain, concentration and addition tips will appear here.', label: 'Open Investments', screen: 'investments' },
    notes: { text: 'Add a reminder with a due date and overdue / due-soon tips will appear here.', label: 'Add Reminder', screen: 'notes' },
  };

  return (
    <Card className={`overflow-hidden rounded-[24px] border border-[#e3e8e3] bg-gradient-to-br ${focusGlow[focus]} via-transparent to-transparent shadow-[0_18px_40px_rgba(0,0,0,0.10)] dark:border-white/10 dark:shadow-[0_18px_40px_rgba(0,0,0,0.45)]`}>
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.25em] text-[#b8860b] dark:text-[#d4af37]">AI Tips · For You</p>
            <h3 className="mt-0.5 flex items-center gap-2 text-[20px] font-black leading-tight text-foreground">
              <Sparkles className="h-5 w-5 text-[#b8860b] dark:text-[#d4af37]" /> {title}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">From your own records · tap a tip for detail</p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Hide AI tips" className="shrink-0" onClick={() => setIsDismissed(true)}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {isDataLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="mr-2 h-6 w-6 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Reading your records...</span>
          </div>
        ) : tips.length ? (
          <div className="mt-3 space-y-2.5">
            {tips.map((tip, index) => {
              const isOpen = expanded === index;
              return (
                <div key={`${tip.title}-${index}`} className={`rounded-2xl border border-border/60 border-l-4 ${toneStyles[tip.tone]} bg-white/70 shadow-sm dark:bg-white/5`}>
                  <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : index)} className="w-full px-3.5 py-3 text-left">
                    <span className="flex items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-lg shadow-sm dark:bg-zinc-100" aria-hidden>{tip.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-foreground">{tip.title}</span>
                        <span className={`mt-0.5 block text-[13px] leading-relaxed text-muted-foreground ${isOpen ? '' : 'line-clamp-2'}`}>{tip.body}</span>
                        {isOpen && <span className="mt-1.5 block text-[13px] leading-relaxed text-foreground/80">{tip.detail}</span>}
                      </span>
                      <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </span>
                  </button>
                  {isOpen && tip.screen !== currentScreen && (
                    <div className="px-3.5 pb-3 pl-[4.25rem]">
                      <Button size="sm" className="h-9 rounded-full px-4 text-[13px] font-bold"
                        onClick={() => window.dispatchEvent(new CustomEvent('xpenzy:navigate', { detail: tip.screen }))}>
                        {tip.actionLabel} <ArrowRight className="ml-1 h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-6 text-center">
            <Sparkles className="mx-auto mb-3 h-10 w-10 text-primary/50" />
            <p className="mx-auto max-w-sm text-sm text-muted-foreground">{emptyAction[focus].text}</p>
            {emptyAction[focus].screen !== currentScreen && <Button size="sm" className="mt-4 h-10 rounded-full px-5 font-bold"
              onClick={() => window.dispatchEvent(new CustomEvent('xpenzy:navigate', { detail: emptyAction[focus].screen }))}>
              {emptyAction[focus].label} <ArrowRight className="ml-1 h-4 w-4" />
            </Button>}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

interface Prediction {
  predicted_total: number;
  budget_total: number;
  risk_level: 'low' | 'medium' | 'high';
  summary: string;
  top_categories?: { category: string; predicted: number }[];
}

export const ExpensePredictionCard: React.FC = () => {
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorState, setErrorState] = useState<'none' | 'error'>('none');

  const fetchPrediction = async () => {
    if (isLoading) return;
    setIsLoading(true);
    setErrorState('none');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (!accessToken) throw new Error('Please sign in');

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      const resp = await fetch(CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ action: 'predict' }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!resp.ok) {
        console.error('Predict error:', resp.status);
        throw new Error('Failed');
      }
      const data: Prediction = await resp.json();
      console.log('Predict response:', data);
      setPrediction(data);
    } catch (e: any) {
      console.error('Predict fetch error:', e);
      setPrediction(null);
      setErrorState('error');
    } finally {
      setIsLoading(false);
    }
  };

  const riskConfig = {
    low: { color: 'text-green-600', bg: 'bg-green-100 dark:bg-green-900/30', icon: CheckCircle, label: 'On Track' },
    medium: { color: 'text-yellow-600', bg: 'bg-yellow-100 dark:bg-yellow-900/30', icon: AlertTriangle, label: 'Watch Out' },
    high: { color: 'text-red-600', bg: 'bg-red-100 dark:bg-red-900/30', icon: AlertTriangle, label: 'Overspending' },
  };

  return (
    <Card className="glass-card bg-gradient-card border-border shadow-elevated backdrop-blur-xl overflow-hidden">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-primary" />
            Expense Prediction
            <Badge variant="secondary" className="text-xs">AI</Badge>
          </CardTitle>
          <Button variant="ghost" size="sm" onClick={fetchPrediction} disabled={isLoading}>
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {!prediction && !isLoading && errorState === 'none' && (
          <div className="text-center py-6">
            <TrendingUp className="w-10 h-10 mx-auto mb-3 text-primary/50" />
            <p className="text-sm text-muted-foreground mb-3">Predict your month-end spending</p>
            <Button onClick={fetchPrediction} className="bg-gradient-primary" disabled={isLoading}>
              <Sparkles className="w-4 h-4 mr-2" /> Predict Spending
            </Button>
          </div>
        )}
        {!prediction && !isLoading && errorState === 'error' && (
          <div className="text-center py-6">
            <AlertTriangle className="w-10 h-10 mx-auto mb-3 text-yellow-500/60" />
            <p className="text-sm text-muted-foreground mb-3">Unable to generate prediction. Please try again.</p>
            <Button onClick={fetchPrediction} variant="outline" size="sm" disabled={isLoading}>
              <RefreshCw className="w-4 h-4 mr-2" /> Retry
            </Button>
          </div>
        )}
        {isLoading && (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-primary mr-2" />
            <span className="text-sm text-muted-foreground">Predicting...</span>
          </div>
        )}
        {prediction && !isLoading && (
          <div className="space-y-4">
            {/* Risk badge */}
            {(() => {
              const rc = riskConfig[prediction.risk_level];
              const Icon = rc.icon;
              return (
                <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${rc.bg}`}>
                  <Icon className={`w-5 h-5 ${rc.color}`} />
                  <span className={`font-semibold text-sm ${rc.color}`}>{rc.label}</span>
                </div>
              );
            })()}
            
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-muted rounded-lg text-center">
                <p className="text-xs text-muted-foreground">Predicted</p>
                <p className="text-lg font-bold text-foreground">₹{prediction.predicted_total.toLocaleString()}</p>
              </div>
              <div className="p-3 bg-muted rounded-lg text-center">
                <p className="text-xs text-muted-foreground">Budget</p>
                <p className="text-lg font-bold text-foreground">₹{prediction.budget_total.toLocaleString()}</p>
              </div>
            </div>
            
            <p className="text-sm text-muted-foreground">{prediction.summary}</p>

            {prediction.top_categories?.length ? (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Top predicted categories:</p>
                {prediction.top_categories.map((c, i) => (
                  <div key={i} className="flex justify-between text-sm">
                    <span>{c.category}</span>
                    <span className="font-mono font-medium">₹{c.predicted.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
