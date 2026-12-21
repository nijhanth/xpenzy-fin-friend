/**
 * One definition of "added" money, shared by Home tiles, Home formula,
 * Monthly Flow and budget carry-forward so they always reconcile.
 *
 * Savings added = positive savings transactions (existing-balance
 * bookkeeping excluded) + a goal's starting balance in its start month.
 * Investments added = positive investment transactions (statement
 * snapshots excluded — they are valuations, not cash added) + detailed
 * asset-event purchases/openings + a holding's starting invested amount
 * in its start month when it has no transactions/events (e.g. Digi Gold
 * added as a simple holding). Counting the starting amount everywhere
 * is what makes Added-in-month match Monthly Flow Saved.
 */

export interface AddedMoneyData {
  savings?: { id: string; current?: number; date?: string }[];
  savingsTransactions?: { savings_goal_id: string; amount: number; date: string; notes?: string }[];
  investments?: { id: string; invested?: number; initial_invested?: number; date?: string; notes?: string }[];
  investmentTransactions?: { investment_id: string; amount: number; date: string; notes?: string }[];
  investmentAssetEvents?: {
    investment_id: string; event_type: string; date: string;
    quantity?: number | null; unit_price?: number | null;
    total_value?: number | null; fees?: number; taxes?: number; notes?: string;
  }[];
}

const isExistingBalanceNote = (notes?: string) =>
  Boolean(notes?.startsWith('Existing balance adjustment:')
    || notes?.startsWith('Existing balance allocation:'));

export function assetEventAddedAmount(event: NonNullable<AddedMoneyData['investmentAssetEvents']>[number]): number {
  if (event.event_type === 'opening') {
    return Math.max(0, Number(event.total_value || 0)
      + Number(event.fees || 0) + Number(event.taxes || 0));
  }
  if (event.event_type !== 'purchase') return 0;
  // Amount-only property spending records the amount in fees.
  if (Number(event.quantity || 0) === 0
    && (event.notes || '').includes('__xpenzy_property_spending__:')) {
    return Math.max(0, Number(event.fees || 0));
  }
  return Math.max(0, Number(event.quantity || 0) * Number(event.unit_price || 0)
    + Number(event.fees || 0) + Number(event.taxes || 0));
}

/** Savings added with date in [start, end] (yyyy-mm-dd, inclusive). */
export function savingsAddedInRange(data: AddedMoneyData, start: string, end: string): number {
  const inRange = (date?: string) => Boolean(date && date >= start && date <= end);
  let total = (data.savingsTransactions || [])
    .filter((entry) => inRange(entry.date) && Number(entry.amount || 0) > 0
      && !isExistingBalanceNote(entry.notes))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  for (const goal of data.savings || []) {
    const transactionTotal = (data.savingsTransactions || [])
      .filter((entry) => entry.savings_goal_id === goal.id)
      .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
    const startingBalance = Math.max(0, Number(goal.current || 0) - transactionTotal);
    if (startingBalance > 0 && inRange(goal.date)) total += startingBalance;
  }
  return total;
}

/** Investments added with date in [start, end] (yyyy-mm-dd, inclusive). */
export function investmentsAddedInRange(data: AddedMoneyData, start: string, end: string): number {
  const inRange = (date?: string) => Boolean(date && date >= start && date <= end);
  let total = (data.investmentTransactions || [])
    .filter((entry) => inRange(entry.date) && Number(entry.amount || 0) > 0
      && !entry.notes?.startsWith('Statement snapshot:'))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  total += (data.investmentAssetEvents || [])
    .filter((event) => inRange(event.date))
    .reduce((sum, event) => sum + assetEventAddedAmount(event), 0);
  for (const investment of data.investments || []) {
    if (investment.notes?.startsWith('Imported from mutual fund statement snapshots.')
      || investment.notes?.startsWith('Imported from Angel One statement snapshots.')) continue;
    const hasTransactions = (data.investmentTransactions || [])
      .some((entry) => entry.investment_id === investment.id);
    const hasEvents = (data.investmentAssetEvents || [])
      .some((event) => event.investment_id === investment.id);
    if (hasTransactions || hasEvents) continue;
    const startingInvestment = Number(investment.initial_invested || investment.invested || 0);
    if (startingInvestment > 0 && inRange(investment.date)) total += startingInvestment;
  }
  return total;
}
