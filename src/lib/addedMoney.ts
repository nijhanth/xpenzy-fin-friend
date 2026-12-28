/**
 * One definition of "added" money, shared by Home tiles, Home formula,
 * Monthly Flow and budget carry-forward so they always reconcile.
 *
 * Savings added (NET) = savings additions − savings withdrawals
 * (existing-balance bookkeeping excluded) + a goal's starting balance
 * in the month the goal was created / first transacted — never its
 * target date. Because Home cash-left subtracts savings added, a
 * withdrawal in the period adds the money back to cash left.
 * Existing-balance assignment (earmarking money already in the bank)
 * is excluded from added but included in the saved-in-goals total.
 * Investments added (NET) = positive investment transactions
 * (statement contributions count; statement snapshots excluded — they
 * are valuations, not cash added) + detailed asset-event purchases
 * (opening/old holdings excluded — no cash moved) + a holding's
 * starting invested amount in its start month when it has no buy
 * records (e.g. Digi Gold added as a simple holding), minus
 * redemption/sale/dividend cash returned in the period. Counting the
 * starting amount everywhere is what makes Added-in-month match
 * Monthly Flow Saved.
 */

import { isPreOpeningHistory, type OpeningCutoffAccount } from './financialAccounts.ts';

export interface AddedMoneyData {
  accounts?: OpeningCutoffAccount[];
  savings?: { id: string; current?: number; date?: string; created_at?: string | null }[];
  savingsTransactions?: { savings_goal_id: string; amount: number; date: string; notes?: string; account_id?: string | null; destination_account_id?: string | null }[];
  /** Goal-linked spending (expenses with goalId) reduces saved-in-goals. */
  expenses?: { amount: number; goalId?: string | null }[];
  investments?: { id: string; invested?: number; initial_invested?: number; date?: string; notes?: string }[];
  investmentTransactions?: { investment_id: string; amount: number; date: string; notes?: string; account_id?: string | null }[];
  investmentAssetEvents?: {
    investment_id: string; event_type: string; date: string;
    quantity?: number | null; unit_price?: number | null;
    total_value?: number | null; fees?: number; taxes?: number; notes?: string; account_id?: string | null;
  }[];
}

const isExistingBalanceAdjustment = (notes?: string) =>
  Boolean(notes?.startsWith('Existing balance adjustment:'));
const isExistingBalanceAllocation = (notes?: string) =>
  Boolean(notes?.startsWith('Existing balance allocation:'));
const isGoalAllocationMove = (notes?: string) =>
  Boolean(notes?.startsWith('Goal allocation moved:'));
const isExistingBalanceNote = (notes?: string) =>
  isExistingBalanceAdjustment(notes) || isExistingBalanceAllocation(notes) || isGoalAllocationMove(notes);

export function assetEventAddedAmount(event: NonNullable<AddedMoneyData['investmentAssetEvents']>[number]): number {
  // Opening = old/existing holding already owned; no cash left the
  // account in this period, so it is never "added" / budget flow.
  if (event.event_type === 'opening') return 0;
  if (event.event_type !== 'purchase') return 0;
  // Amount-only property spending records the amount in fees.
  if (Number(event.quantity || 0) === 0
    && (event.notes || '').includes('__xpenzy_property_spending__:')) {
    return Math.max(0, Number(event.fees || 0));
  }
  const gross = Number(event.quantity || 0) * Number(event.unit_price || 0);
  // Amount-only purchase records (import/detail variants) carry the
  // cost in total_value with no quantity × unit price.
  const cost = gross > 0 ? gross : Math.max(0, Number(event.total_value || 0));
  return Math.max(0, cost + Number(event.fees || 0) + Number(event.taxes || 0));
}

/** Cash returned by an asset sale/dividend (proceeds actually received). */
export function assetEventReturnedAmount(event: NonNullable<AddedMoneyData['investmentAssetEvents']>[number]): number {
  if (event.event_type === 'dividend') return Math.max(0, Number(event.total_value || 0));
  if (event.event_type !== 'sale') return 0;
  const gross = Number(event.quantity || 0) * Number(event.unit_price || 0);
  const proceeds = gross > 0 ? gross : Math.max(0, Number(event.total_value || 0));
  return Math.max(0, proceeds - Number(event.fees || 0) - Number(event.taxes || 0));
}

/** Cash returned by a redemption transaction (proceeds, not basis). */
export function investmentTransactionReturnedAmount(entry: NonNullable<AddedMoneyData['investmentTransactions']>[number]): number {
  if (Number(entry.amount || 0) >= 0 || entry.notes?.startsWith('Statement snapshot:')) return 0;
  const proceeds = entry.notes?.match(/Manual redemption: proceeds=([0-9.]+)/)?.[1];
  return proceeds ? Number(proceeds) : Math.abs(Number(entry.amount || 0));
}

/**
 * Total still saved in goals: sum of goal current balances minus
 * goal-linked spending, per goal never below zero. Includes
 * existing-balance assignments and completed goals (their money is
 * still saved until withdrawn/spent). This is the one "Saved in
 * goals" definition; callers wanting active-only pass active goals.
 */
export function savedInGoalsTotal(data: AddedMoneyData): number {
  const usedByGoal = new Map<string, number>();
  for (const expense of data.expenses || []) {
    if (!expense.goalId) continue;
    usedByGoal.set(expense.goalId, (usedByGoal.get(expense.goalId) || 0) + Number(expense.amount || 0));
  }
  return (data.savings || []).reduce(
    (sum, goal) => sum + Math.max(0, Number(goal.current || 0) - (usedByGoal.get(goal.id) || 0)),
    0,
  );
}

/** yyyy-mm-dd for a created_at timestamp, in local time when parseable. */
const createdDateKey = (createdAt?: string | null): string | undefined => {
  if (!createdAt) return undefined;
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) {
    return /^\d{4}-\d{2}-\d{2}/.test(createdAt) ? createdAt.slice(0, 10) : undefined;
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
};

/**
 * A goal's starting balance: current not explained by recorded
 * additions/withdrawals/assignments. "Existing balance adjustment"
 * rows are that starting balance materialised (e.g. inserted by the
 * withdrawal RPC before withdrawing), so they do not reduce it;
 * "Existing balance allocation" rows do, because assigned existing
 * money is not new saving. Dated to the earlier of goal creation and
 * its first real (non-bookkeeping) transaction — never target date.
 */
function goalStartingBalance(
  data: AddedMoneyData,
  goal: NonNullable<AddedMoneyData['savings']>[number],
): { amount: number; date?: string } {
  const goalTransactions = (data.savingsTransactions || [])
    .filter((entry) => entry.savings_goal_id === goal.id);
  const recordedAmount = goalTransactions
    .filter((entry) => !isExistingBalanceAdjustment(entry.notes))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const amount = Math.max(0, Number(goal.current || 0) - recordedAmount);
  if (amount <= 0) return { amount: 0 };
  const firstTransactionDate = goalTransactions
    .filter((entry) => !isExistingBalanceNote(entry.notes) && entry.date)
    .map((entry) => entry.date)
    .sort()[0];
  const dates = [createdDateKey(goal.created_at), firstTransactionDate]
    .filter((date): date is string => Boolean(date))
    .sort();
  return { amount, date: dates[0] };
}

/**
 * Net savings added with date in [start, end] (yyyy-mm-dd, inclusive):
 * additions − withdrawals + starting balances dated in range.
 * Existing-balance adjustment/allocation bookkeeping never counts.
 * Can be negative in a withdrawal-only period — that is what adds
 * the withdrawn money back to Home actual cash left.
 */
export function savingsAddedInRange(data: AddedMoneyData, start: string, end: string, includePreOpeningHistory = false): number {
  const inRange = (date?: string) => Boolean(date && date >= start && date <= end);
  let total = (data.savingsTransactions || [])
    .filter((entry) => inRange(entry.date) && !isExistingBalanceNote(entry.notes)
      && (includePreOpeningHistory || !isPreOpeningHistory(data.accounts, entry.destination_account_id || entry.account_id, entry.date)))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  for (const goal of data.savings || []) {
    const starting = goalStartingBalance(data, goal);
    if (starting.amount > 0 && inRange(starting.date) && (includePreOpeningHistory || !isPreOpeningHistory(data.accounts, null, starting.date))) total += starting.amount;
  }
  return total;
}

/** Net investments added with date in [start, end] (yyyy-mm-dd, inclusive). */
export function investmentsAddedInRange(data: AddedMoneyData, start: string, end: string, includePreOpeningHistory = false): number {
  const inRange = (date?: string) => Boolean(date && date >= start && date <= end);
  const counts = (accountId: string | null | undefined, date?: string) =>
    includePreOpeningHistory || !isPreOpeningHistory(data.accounts, accountId, date);
  let total = (data.investmentTransactions || [])
    .filter((entry) => inRange(entry.date) && counts(entry.account_id, entry.date)
      && !entry.notes?.startsWith('Statement snapshot:'))
    .reduce((sum, entry) => sum + (Number(entry.amount || 0) > 0
      ? Number(entry.amount || 0)
      : -investmentTransactionReturnedAmount(entry)), 0);
  total += (data.investmentAssetEvents || [])
    .filter((event) => inRange(event.date) && counts(event.account_id, event.date))
    .reduce((sum, event) => sum + assetEventAddedAmount(event) - assetEventReturnedAmount(event), 0);
  for (const investment of data.investments || []) {
    if (investment.notes?.startsWith('Imported from mutual fund statement snapshots.')
      || investment.notes?.startsWith('Imported from Angel One statement snapshots.')) continue;
    const hasBuyRecords = (data.investmentTransactions || [])
      .some((entry) => entry.investment_id === investment.id && Number(entry.amount || 0) > 0
        && !entry.notes?.startsWith('Statement snapshot:'))
      || (data.investmentAssetEvents || [])
        .some((event) => event.investment_id === investment.id
          && (event.event_type === 'purchase' || event.event_type === 'opening'));
    if (hasBuyRecords) continue;
    const startingInvestment = Number(investment.initial_invested || investment.invested || 0);
    if (startingInvestment > 0 && inRange(investment.date) && counts(null, investment.date)) total += startingInvestment;
  }
  return total;
}
