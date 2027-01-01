import {
  budgetInterval,
  roundToPaise,
  duplicateBudgetKey,
  isDateInInterval,
  normalizeBudgetName,
  normalizeLinkedType,
  uniqueMatchedTotal,
  type MatchedEntry,
} from './budgetTotals.ts';
import { assetEventAddedAmount, assetEventReturnedAmount, investmentTransactionReturnedAmount, investmentsAddedInRange, savingsAddedInRange } from './addedMoney.ts';
import { canonicalCategoryKey, categoryMatchesBudget } from './categoryTaxonomy.ts';

/**
 * Budget carry-forward planning numbers.
 *
 * Two different balances must never be mixed:
 * - Budget plan left = plan limit - budgeted used (plan only, not cash)
 * - Actual cash left = income - expenses - savings added (net of
 *   withdrawals, see addedMoney) - investments added (net of
 *   redemption/sale money returned). Calculated in
 *   hand is CUMULATIVE from the first
 *   record / account-opening anchor: Nov left ₹80k and Dec left ₹80k
 *   means January opens with ₹160k, and a month with no income does
 *   not reset it. A negative cumulative is overspent, never clamped
 *   to ₹0.
 * - Account balance is separate: opening balances + entries mapped to
 *   an account. It may differ from calculated in hand when entries are
 *   unmapped, and the two must never be added together. Opening
 *   balances enter calculated in hand once, at their opening date, as
 *   the starting cash; entries mapped to an account but dated before
 *   that account opened are already reflected in its opening balance
 *   and are not counted again.
 * Next month's opening balance is the cumulative cash left through the
 * previous month. Carrying an unused
 * category amount into next month only allocates that opening balance to
 * the category — it is not extra money on top of it.
 */

export interface CarryBudget {
  id: string;
  category: string;
  limit_amount: number;
  current?: number;
  period: 'monthly' | 'weekly' | 'yearly';
  year?: number | null;
  month?: number | null;
  week?: number | null;
  linked_type?: string | null;
  linked_id?: string | null;
}

export interface CarryData {
  income: { amount: number; date: string; accountId?: string | null }[];
  expenses: { id: string; amount: number; date: string; category: string; customCategory?: string; accountId?: string | null; goalId?: string | null }[];
  savingsTransactions: { id: string; savings_goal_id: string; amount: number; date: string; notes?: string; account_id?: string | null; destination_account_id?: string | null }[];
  investmentTransactions: { id: string; investment_id: string; amount: number; date: string; notes?: string; account_id?: string | null }[];
  investmentAssetEvents: {
    id: string; investment_id: string; event_type: string; date: string;
    quantity?: number | null; unit_price?: number | null;
    total_value?: number | null; fees?: number; taxes?: number; notes?: string;
    account_id?: string | null;
  }[];
  savings?: { id: string; name?: string; current?: number; date?: string; created_at?: string | null }[];
  investments?: { id: string; name?: string; type?: string; customType?: string; invested?: number; initial_invested?: number; date?: string; notes?: string }[];
  accounts?: { id: string; openingBalance?: number; openingBalanceDate?: string; isActive?: boolean }[];
  budgets: CarryBudget[];
}

/** Absolute month number, for comparing / shifting year+month pairs. */
export const monthIndex = (year: number, month: number) => year * 12 + month;

/** Shift a year+month pair by whole months, rolling the year correctly
 *  (Dec 2026 + 1 = Jan 2027, never Jan 2026). */
export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const index = monthIndex(year, month) + delta;
  return { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 };
}

const monthKey = (year: number, month: number) => `${year}-${String(month + 1).padStart(2, '0')}`;
const inMonth = (date: string | undefined, key: string) => Boolean(date?.startsWith(key));

/**
 * Investment cash returned to hand in [start, end]: redemption
 * proceeds (the amount actually received, from the redemption note
 * when present), detailed asset sales and dividends. This is the
 * gross returned amount for display; investmentsAddedInRange is
 * already NET of it, so callers must not add it back again.
 */
export function returnedCashInRange(data: CarryData, start: string, end: string): number {
  const inRange = (date?: string) => Boolean(date && date >= start && date <= end);
  let total = data.investmentTransactions
    .filter((entry) => inRange(entry.date))
    .reduce((sum, entry) => sum + investmentTransactionReturnedAmount(entry), 0);
  total += (data.investmentAssetEvents || [])
    .filter((event) => inRange(event.date))
    .reduce((sum, event) => sum + assetEventReturnedAmount(event), 0);
  return total;
}

export interface MonthCashFlow {
  income: number;
  expenses: number;
  savingsAdded: number;
  investmentsAdded: number;
  /** Investment redemption proceeds / asset sales back in hand.
   *  Savings withdrawals are already netted in savingsAdded. */
  returned: number;
  /** Actual cash left this month alone (not cumulative). */
  left: number;
}

export function monthCashFlow(data: CarryData, year: number, month: number): MonthCashFlow {
  const key = monthKey(year, month);
  // Period flow: entries dated in the month count even if an account
  // was later reset to current balance (see moneyForRange).
  const income = data.income
    .filter((entry) => inMonth(entry.date, key))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const expenses = data.expenses
    .filter((entry) => inMonth(entry.date, key))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  // Shared "added" definition with Home (incl. starting holdings like
  // Digi Gold and detailed asset events) so in-hand reconciles.
  const monthStart = `${key}-01`;
  const monthEnd = `${key}-${String(new Date(year, month + 1, 0).getDate()).padStart(2, '0')}`;
  const savingsAdded = savingsAddedInRange(data, monthStart, monthEnd, true);
  const investmentsAdded = investmentsAddedInRange(data, monthStart, monthEnd, true);
  const returned = returnedCashInRange(data, monthStart, monthEnd);
  return {
    income,
    expenses,
    savingsAdded,
    investmentsAdded,
    returned,
    left: income - expenses - savingsAdded - investmentsAdded, // investmentsAdded is net of returned
  };
}

const validDateKey = (value?: string | null): string | null => {
  const key = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const parsed = new Date(`${key}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : key;
};

export interface CumulativeCash {
  /** Cumulative calculated in hand through `throughDate`. May be
   *  negative — that is overspent, and is never clamped to ₹0. */
  amount: number;
  /** First record / account-opening date the cumulative starts from. */
  anchorDate: string | null;
  anchorKind: 'account' | 'record' | null;
  /** False when there are no records and no accounts: cash is unknown,
   *  not ₹0. */
  hasAnchor: boolean;
  /** Account opening balances included (opened on/before the cutoff). */
  openingBalances: number;
  income: number;
  expenses: number;
  savingsAdded: number;
  investmentsAdded: number;
  returned: number;
}

/**
 * Cumulative calculated in hand from the anchor (earliest account
 * opening or first cash record) through a cutoff date, inclusive.
 * Opening balances count once as starting cash; flows mapped to an
 * account but dated before it opened are already inside that opening
 * balance and are skipped (same rule as account balances). Unmapped
 * flows count from the anchor. Otherwise this is exactly the shared
 * actual-cash-left formula summed from the anchor, so it reconciles
 * with Home's monthly figures.
 */
export function cumulativeCashLeft(data: CarryData, throughDate: string): CumulativeCash {
  const through = validDateKey(throughDate) || throughDate.slice(0, 10);
  const accounts = (data.accounts || []).filter((account) => account.isActive !== false);
  const accountDates = accounts
    .map((account) => validDateKey(account.openingBalanceDate))
    .filter((date): date is string => Boolean(date));
  const recordDates = [
    ...data.income.map((entry) => entry.date),
    ...data.expenses.map((entry) => entry.date),
    ...data.savingsTransactions.map((entry) => entry.date),
    ...data.investmentTransactions.map((entry) => entry.date),
    ...(data.investmentAssetEvents || []).map((entry) => entry.date),
    // Goal creation, never its target date (savings.date).
    ...(data.savings || []).map((entry) => entry.created_at || undefined),
    ...(data.investments || []).map((entry) => entry.date),
  ].map((date) => validDateKey(date)).filter((date): date is string => Boolean(date));
  const anchorDate = [...accountDates, ...recordDates].sort()[0] ?? null;
  const empty: CumulativeCash = {
    amount: 0, anchorDate, anchorKind: null, hasAnchor: Boolean(anchorDate),
    openingBalances: 0, income: 0, expenses: 0, savingsAdded: 0, investmentsAdded: 0, returned: 0,
  };
  if (!anchorDate || through < anchorDate) return empty;
  empty.anchorKind = accountDates.includes(anchorDate) ? 'account' : 'record';

  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const countsFromOpening = (accountId: string | null | undefined, date: string) => {
    const account = accountId ? accountsById.get(accountId) : undefined;
    const opening = account ? validDateKey(account.openingBalanceDate) : null;
    return !opening || date >= opening;
  };
  const inWindow = (date?: string) => {
    const key = validDateKey(date);
    return Boolean(key && key >= anchorDate && key <= through);
  };
  // Filtered copy for the shared "added" helpers: pre-opening mapped
  // flows are inside the opening balance, so they must not subtract again.
  const filtered: CarryData = {
    ...data,
    savingsTransactions: data.savingsTransactions.filter((entry) => countsFromOpening(entry.account_id, entry.date)),
    investmentTransactions: data.investmentTransactions.filter((entry) => countsFromOpening(entry.account_id, entry.date)),
    investmentAssetEvents: (data.investmentAssetEvents || []).filter((entry) => countsFromOpening(entry.account_id, entry.date)),
  };
  const openingBalances = accounts
    .filter((account) => {
      const opening = validDateKey(account.openingBalanceDate);
      return opening && opening <= through;
    })
    .reduce((sum, account) => sum + Number(account.openingBalance || 0), 0);
  const income = data.income
    .filter((entry) => inWindow(entry.date) && countsFromOpening(entry.accountId, entry.date))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const expenses = data.expenses
    .filter((entry) => inWindow(entry.date)
      && countsFromOpening(entry.accountId, entry.date))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const savingsAdded = savingsAddedInRange(filtered, anchorDate, through);
  const investmentsAdded = investmentsAddedInRange(filtered, anchorDate, through);
  const returned = returnedCashInRange(filtered, anchorDate, through);
  return {
    amount: openingBalances + income - expenses - savingsAdded - investmentsAdded, // net of returned
    anchorDate,
    anchorKind: empty.anchorKind,
    hasAnchor: true,
    openingBalances,
    income,
    expenses,
    savingsAdded,
    investmentsAdded,
    returned,
  };
}

/** Cumulative in hand right now (through today, local date). */
export function cumulativeCashNow(data: CarryData, now: Date = new Date()): CumulativeCash {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return cumulativeCashLeft(data, today);
}

/** Normalized name for matching a budget to an investment/goal the
 *  user named it after. "Other & Emergency › Digi Gold", "Digi-Gold"
 *  and "digital gold" are the same name; "Nippon India Mutual Fund"
 *  matches "Nippon India Large Cap Fund" on its significant tokens. */
const MATCH_STOP_WORDS = new Set([
  'fund', 'mutual', 'scheme', 'plan', 'growth', 'direct', 'regular',
  'investment', 'investments', 'savings', 'saving', 'goal', 'the', 'and',
]);
const matchTokens = (value?: string | null): string[] => (value || '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()
  .split(/\s+/)
  .filter(Boolean)
  .flatMap((token) => {
    if (token === 'digi') return ['digital'];
    if (token === 'mf') return ['mutual', 'fund'];
    return [token.replace(/s$/, '')];
  });
const significantTokens = (value?: string | null): string[] =>
  matchTokens(value).filter((token) => !MATCH_STOP_WORDS.has(token));

/** Budget display names to match against: the full category and its
 *  leaf after "Main › Sub" (the leaf is what the card title shows). */
const budgetMatchNames = (category?: string | null): string[] => {
  const full = (category || '').trim();
  const leaf = full.split(/[›>]/).map((part) => part.trim()).filter(Boolean).pop() || full;
  return [...new Set([leaf, full].filter(Boolean))];
};

export function budgetNameMatchesRecord(budgetCategory: string, recordName?: string | null): boolean {
  if (!recordName) return false;
  const recordSignificant = significantTokens(recordName);
  if (recordSignificant.length === 0) return false;
  return budgetMatchNames(budgetCategory).some((budgetName) => {
    if (matchTokens(budgetName).join(' ') === matchTokens(recordName).join(' ')) return true;
    const budgetSignificant = significantTokens(budgetName);
    if (budgetSignificant.length === 0) return false;
    const overlap = budgetSignificant.filter((token) => recordSignificant.includes(token)).length;
    if (overlap === 0) return false;
    // One shared significant word only matches when it is the whole
    // budget name ("Gold" budget -> "Digi Gold" holding), never when
    // it is one word of a longer different name ("ICICI Prudential"
    // must not match "ICICI Bank").
    if (budgetSignificant.length === 1) return overlap === 1;
    return overlap >= 2 && overlap / Math.min(budgetSignificant.length, recordSignificant.length) >= 2 / 3;
  });
}

const INVESTMENT_TYPE_ALIASES: Record<string, string[]> = {
  'mutual fund': ['mutual fund', 'mf'],
  gold: ['gold'],
  silver: ['silver'],
  rd: ['rd', 'recurring deposit'],
  fd: ['fd', 'fixed deposit'],
  equity: ['equity', 'stocks', 'stock', 'shares'],
  stocks: ['stocks', 'stock', 'equity', 'shares'],
  etf: ['etf'],
  crypto: ['crypto'],
  'real estate': ['real estate', 'property'],
};
const budgetMatchesInvestmentType = (budgetCategory: string, investment: NonNullable<CarryData['investments']>[number]): boolean => {
  const types = [investment.type, investment.customType].filter(Boolean) as string[];
  return budgetMatchNames(budgetCategory).some((budgetName) => {
    const normalized = matchTokens(budgetName).join(' ');
    return types.some((type) => {
      const aliases = INVESTMENT_TYPE_ALIASES[matchTokens(type).join(' ')] || [matchTokens(type).join(' ')];
      return aliases.includes(normalized);
    });
  });
};

/** Buy/add entries for investments in the interval. Sells/redemptions
 *  never add to budget used and never make it negative: selling an
 *  old holding is money back, not this period's investing. A simple
 *  holding with no transactions/events (e.g. Digi Gold added with a
 *  starting amount) counts its starting invested amount in its start
 *  period, same as Home "investments added".
 *
 *  No pre-opening-history exclusion here: resetting an account to its
 *  current balance on 28 Dec moves the balance date to 28 Dec, but a
 *  Digi Gold purchase on 5 Dec and statement SIP contributions on
 *  18 Dec are still December investing and must fill the December
 *  budget. The opening cutoff governs account balances / cash flow
 *  (old entries must not deduct again), not whether this period's
 *  budget was used. Statement snapshot rows stay excluded — they are
 *  valuation/invested-change bookkeeping; the separate "Statement
 *  contribution:" row is the actual money added. */
function investmentEntriesForBudget(
  investmentIds: Set<string>,
  data: CarryData,
  interval: DateInterval,
): MatchedEntry[] {
  if (investmentIds.size === 0) return [];
  const entries: MatchedEntry[] = [
    ...data.investmentTransactions
      .filter((transaction) => investmentIds.has(transaction.investment_id)
        && Number(transaction.amount || 0) > 0
        && !transaction.notes?.startsWith('Statement snapshot:')
        && isDateInInterval(transaction.date, interval))
      .map((transaction) => ({ id: `investment-transaction:${transaction.id}`, amount: Number(transaction.amount || 0), date: transaction.date })),
    ...(data.investmentAssetEvents || [])
      .filter((event) => investmentIds.has(event.investment_id)
        && event.event_type === 'purchase'
        && isDateInInterval(event.date, interval))
      .map((event) => ({
        id: `investment-event:${event.id}`,
        date: event.date,
        amount: assetEventAddedAmount(event),
      }))
      .filter((entry) => entry.amount > 0),
  ];
  for (const investment of data.investments || []) {
    if (!investmentIds.has(investment.id) || !investment.date) continue;
    if (investment.notes?.startsWith('Imported from mutual fund statement snapshots.')
      || investment.notes?.startsWith('Imported from Angel One statement snapshots.')) continue;
    // Starting amount is represented by a transaction/event when one
    // exists up to this period's end; counting both would double it.
    const represented = data.investmentTransactions.some((entry) =>
      entry.investment_id === investment.id && entry.date <= `${interval.end.getFullYear()}-${String(interval.end.getMonth() + 1).padStart(2, '0')}-${String(interval.end.getDate()).padStart(2, '0')}`)
      || (data.investmentAssetEvents || []).some((event) =>
        event.investment_id === investment.id && event.date <= `${interval.end.getFullYear()}-${String(interval.end.getMonth() + 1).padStart(2, '0')}-${String(interval.end.getDate()).padStart(2, '0')}`);
    const starting = Number(investment.initial_invested || investment.invested || 0);
    if (!represented && starting > 0
      && isDateInInterval(investment.date, interval)) {
      entries.push({ id: `investment-starting:${investment.id}`, amount: starting, date: investment.date });
    }
  }
  return entries;
}

const isSavingsBookkeeping = (notes?: string) => Boolean(
  notes?.startsWith('Existing balance adjustment:')
  || notes?.startsWith('Existing balance allocation:')
  || notes?.startsWith('Goal allocation moved:'),
);

/** Net savings added for goals in the interval: deposits minus
 *  withdrawals, existing-balance/allocation bookkeeping excluded.
 *  A goal with a starting balance and no transactions counts that
 *  starting amount in its creation period. */
function savingsEntriesForBudget(
  goalIds: Set<string>,
  data: CarryData,
  interval: DateInterval,
): MatchedEntry[] {
  if (goalIds.size === 0) return [];
  const entries: MatchedEntry[] = data.savingsTransactions
    .filter((transaction) => goalIds.has(transaction.savings_goal_id)
      && !isSavingsBookkeeping(transaction.notes)
      && isDateInInterval(transaction.date, interval))
    .map((transaction) => ({ id: `savings-transaction:${transaction.id}`, amount: Number(transaction.amount || 0), date: transaction.date }));
  for (const goal of data.savings || []) {
    if (!goalIds.has(goal.id)) continue;
    const hasTransactions = data.savingsTransactions.some((entry) => entry.savings_goal_id === goal.id);
    const created = goal.created_at ? goal.created_at.slice(0, 10) : undefined;
    if (!hasTransactions && Number(goal.current || 0) > 0 && created
      && isDateInInterval(created, interval)) {
      entries.push({ id: `savings-starting:${goal.id}`, amount: Number(goal.current || 0), date: created });
    }
  }
  return entries;
}

/** Matched spend entries for one budget inside its own period.
 *  Same matching rules as the Budget page cards.
 *
 *  A budget the user named after an investment or savings goal
 *  counts money added to that investment/goal in the period, even
 *  when the budget itself was created as an expense-category budget
 *  (e.g. "Other & Emergency › Digi Gold" ₹1,000 with ₹1,000 invested
 *  in Digi Gold this month is 100% used, not 0%). An expense entry
 *  recording the same purchase again (same date + amount) is counted
 *  once, as the investment/savings entry. */
/** Yearly savings-goal budget progress entries.
 *
 *  A yearly goal budget is target progress for its year (Star Health
 *  ₹8,000 of ₹11,000), so existing money assigned to the goal inside
 *  that year counts, deposits count, and withdrawals subtract.
 *  "Goal allocation moved:" rows never count: moving goal money
 *  ICICI -> SBI only changes where it is kept, it is not new saving
 *  (counting only the +₹1,000 destination leg showed ₹9,000).
 *  Monthly matching (matchedEntriesForBudget) is unchanged: existing
 *  assignment is not this month's cash out. Returns null when the
 *  budget is not a yearly savings-goal budget. */
export function yearlySavingsBudgetEntries(
  budget: CarryBudget,
  data: CarryData,
  fallback: { year: number; month: number },
): MatchedEntry[] | null {
  if (budget.period !== 'yearly') return null;
  let goalIds: Set<string>;
  if (budget.linked_type === 'savings' && budget.linked_id) {
    goalIds = new Set([budget.linked_id]);
  } else if (budget.linked_type === 'savings' || !budget.linked_type || budget.linked_type === 'expenses') {
    goalIds = new Set((data.savings || [])
      .filter((goal) => budgetNameMatchesRecord(budget.category, goal.name))
      .map((goal) => goal.id));
    if (goalIds.size === 0) return null;
  } else {
    return null;
  }
  const interval = budgetInterval(budget, fallback);
  const entries: MatchedEntry[] = data.savingsTransactions
    .filter((transaction) => goalIds.has(transaction.savings_goal_id)
      && !transaction.notes?.startsWith('Goal allocation moved:')
      && isDateInInterval(transaction.date, interval))
    .map((transaction) => ({ id: `savings-transaction:${transaction.id}`, amount: Number(transaction.amount || 0), date: transaction.date }));
  for (const goal of data.savings || []) {
    if (!goalIds.has(goal.id)) continue;
    const hasTransactions = data.savingsTransactions.some((entry) => entry.savings_goal_id === goal.id);
    const created = goal.created_at ? goal.created_at.slice(0, 10) : undefined;
    if (!hasTransactions && Number(goal.current || 0) > 0 && created
      && isDateInInterval(created, interval)) {
      entries.push({ id: `savings-starting:${goal.id}`, amount: Number(goal.current || 0), date: created });
    }
  }
  return entries;
}

export function matchedEntriesForBudget(
  budget: CarryBudget,
  data: CarryData,
  fallback: { year: number; month: number },
): MatchedEntry[] {
  const interval = budgetInterval(budget, fallback);
  if (budget.linked_type === 'investment' && budget.linked_id) {
    return investmentEntriesForBudget(new Set([budget.linked_id]), data, interval);
  }
  if (budget.linked_type === 'savings' && budget.linked_id) {
    const goalTransactions = data.savingsTransactions
      .filter((transaction) => transaction.savings_goal_id === budget.linked_id);
    const entries = savingsEntriesForBudget(new Set([budget.linked_id]), data, interval);
    if (entries.length > 0 || goalTransactions.length > 0) return entries;
    return budget.current ? [{
      id: `savings-current:${budget.linked_id || budget.id}:${interval.start.toISOString().slice(0, 10)}`,
      amount: Number(budget.current || 0),
      date: `${interval.start.getFullYear()}-${String(interval.start.getMonth() + 1).padStart(2, '0')}-${String(interval.start.getDate()).padStart(2, '0')}`,
    }] : [];
  }
  if (budget.linked_type === 'savings' || budget.linked_type === 'investment') {
    // Linked type without a linked record: match by name below, but
    // never fall through to expense matching for the wrong record.
    const ids = budget.linked_type === 'investment'
      ? new Set((data.investments || [])
        .filter((investment) => budgetNameMatchesRecord(budget.category, investment.name)
          || budgetMatchesInvestmentType(budget.category, investment))
        .map((investment) => investment.id))
      : new Set((data.savings || [])
        .filter((goal) => budgetNameMatchesRecord(budget.category, goal.name))
        .map((goal) => goal.id));
    return budget.linked_type === 'investment'
      ? investmentEntriesForBudget(ids, data, interval)
      : savingsEntriesForBudget(ids, data, interval);
  }
  const expenseEntries = data.expenses
    .filter((expense) => isDateInInterval(expense.date, interval)
      && categoryMatchesBudget(expense.category, (expense as any).subcategory, expense.customCategory, budget.category))
    .map((expense) => ({ id: `expense:${expense.id}`, amount: Number(expense.amount || 0), date: expense.date }));
  const investmentIds = new Set((data.investments || [])
    .filter((investment) => budgetNameMatchesRecord(budget.category, investment.name)
      || budgetMatchesInvestmentType(budget.category, investment))
    .map((investment) => investment.id));
  const goalIds = new Set((data.savings || [])
    .filter((goal) => budgetNameMatchesRecord(budget.category, goal.name))
    .map((goal) => goal.id));
  const moneyEntries = [
    ...investmentEntriesForBudget(investmentIds, data, interval),
    ...savingsEntriesForBudget(goalIds, data, interval),
  ];
  if (moneyEntries.length === 0) return expenseEntries;
  // No double count: an expense that records the same investment /
  // savings purchase again (same date and amount) is dropped; the
  // investment/savings entry is the one that stays.
  const unmatchedMoney = [...moneyEntries];
  const dedupedExpenses = expenseEntries.filter((expense) => {
    const index = unmatchedMoney.findIndex((entry) => entry.date === expense.date
      && Math.round(entry.amount * 100) === Math.round(expense.amount * 100));
    if (index === -1) return true;
    unmatchedMoney.splice(index, 1);
    return false;
  });
  return [...dedupedExpenses, ...moneyEntries];
}

export interface MonthBudgetRow<T extends CarryBudget = CarryBudget> {
  budget: T;
  spent: number;
  matchedEntries: MatchedEntry[];
  /** limit - spent for this card alone (duplicates share the same spend). */
  unused: number;
  isLegacy: boolean;
}

/** Monthly budgets effective in a month: dated for that month plus legacy
 *  undated budgets, which apply to every month. */
export function monthlyBudgetsForMonth<T extends CarryBudget>(
  budgets: T[],
  year: number,
  month: number,
): T[] {
  return budgets.filter((budget) => budget.period === 'monthly'
    && ((budget.year === year && budget.month === month)
      || (budget.year == null && budget.month == null)));
}

export function monthBudgetRows<T extends CarryBudget>(
  data: CarryData & { budgets: T[] },
  year: number,
  month: number,
): MonthBudgetRow<T>[] {
  return monthlyBudgetsForMonth(data.budgets, year, month).map((budget) => {
    const matchedEntries = matchedEntriesForBudget(budget, data, { year, month });
    const spent = matchedEntries.reduce((sum, entry) => sum + entry.amount, 0);
    return {
      budget,
      spent,
      matchedEntries,
      unused: Number(budget.limit_amount || 0) - spent,
      isLegacy: budget.year == null && budget.month == null,
    };
  });
}

export interface MonthAllocationRow {
  key: string;
  category: string;
  linkedType: string;
  /** Period whose limit supplies this month's allocation. */
  period: 'monthly' | 'weekly' | 'yearly';
  /** Monthly share: monthly limit, weekly limits in month, or yearly / 12. */
  allocation: number;
  /** Same category/goal also had another period budget, skipped here. */
  skippedPeriods: Array<'monthly' | 'weekly' | 'yearly'>;
}

export interface MonthAllocationSummary {
  year: number;
  month: number;
  income: number;
  expenses: number;
  savingsAdded: number;
  investmentsAdded: number;
  returned: number;
  /** All money out this month: expenses + savings + investments - returned. */
  used: number;
  /** Portion of used matched to a weekly/monthly/yearly budget, once. */
  budgetedUsed: number;
  /** used - budgetedUsed; shown in detail, never hidden from used. */
  unbudgetedUsed: number;
  /** This month's allocation from weekly + monthly + yearly budgets. */
  allocation: number;
  allocationByPeriod: Record<'monthly' | 'weekly' | 'yearly', number>;
  planLeft: number;
  /** Income - used. Example: 38250 - 35445 = 2805 in hand. */
  cashLeft: number;
  rows: MonthAllocationRow[];
}

const budgetCoversMonth = (budget: CarryBudget, year: number, month: number): boolean => {
  if (budget.period === 'monthly') {
    return (budget.year == null && budget.month == null)
      || ((budget.year == null || budget.year === year)
        && (budget.month == null || budget.month === month));
  }
  if (budget.period === 'weekly') {
    return (budget.year == null || budget.year === year)
      && (budget.month == null || budget.month === month);
  }
  const interval = budgetInterval(budget, { year: budget.year ?? year, month: budget.month ?? 0 });
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999);
  return interval.start <= monthEnd && interval.end >= monthStart;
};

const allocationIdentity = (budget: CarryBudget): string => {
  const linkedType = normalizeLinkedType(budget.linked_type);
  // Expense budgets: old Food and new Food & Groceries › Groceries are
  // one allocation identity, never two allocations for the same spend.
  const identity = linkedType !== 'expenses' && budget.linked_id
    ? budget.linked_id
    : linkedType === 'expenses'
      ? canonicalCategoryKey(budget.category)
      : normalizeBudgetName(budget.category);
  return `${linkedType}|${identity}`;
};

/**
 * One month's budget allocation and actual use, shared by Home and
 * Budgets. A yearly budget contributes limit / 12 to this month and
 * weekly budgets in the month contribute their limits, so money added
 * in December to a yearly Star Health/HDFC goal is December use, not
 * invisible until the yearly view. If the same category/goal has
 * budgets in more than one period (e.g. Emergency monthly + yearly),
 * only one supplies the allocation (monthly, then weekly, then
 * yearly) — the same allocation is never counted twice. Actual use
 * is every expense/saving/investment added in the month, matched or
 * not, so it reconciles with cash flow: income - used = cash left.
 */
export function monthAllocationSummary(
  data: CarryData,
  year: number,
  month: number,
): MonthAllocationSummary {
  const cash = monthCashFlow(data, year, month);
  const used = roundToPaise(cash.expenses + cash.savingsAdded + cash.investmentsAdded); // net of returned
  const relevant = data.budgets.filter((budget) => budgetCoversMonth(budget, year, month));

  const monthInterval = {
    start: new Date(year, month, 1),
    end: new Date(year, month + 1, 0, 23, 59, 59, 999),
  };
  const budgetedUsed = roundToPaise(uniqueMatchedTotal(relevant.map((budget) => ({
    matchedEntries: matchedEntriesForBudget(budget, data, { year, month })
      .filter((entry) => !entry.date || isDateInInterval(entry.date, monthInterval)),
  }))));

  const groups = new Map<string, CarryBudget[]>();
  relevant.forEach((budget) => {
    const key = allocationIdentity(budget);
    groups.set(key, [...(groups.get(key) || []), budget]);
  });
  const allocationByPeriod: Record<'monthly' | 'weekly' | 'yearly', number> = {
    monthly: 0, weekly: 0, yearly: 0,
  };
  const rows: MonthAllocationRow[] = [...groups.entries()].map(([key, budgets]) => {
    const period = (['monthly', 'weekly', 'yearly'] as const)
      .find((candidate) => budgets.some((budget) => budget.period === candidate)) || 'monthly';
    const chosen = budgets.filter((budget) => budget.period === period);
    const limit = chosen.reduce((sum, budget) => sum + Number(budget.limit_amount || 0), 0);
    // Yearly share quantized to paise (₹10,000/12 = ₹833.33) so
    // allocation - used = plan left exactly as displayed.
    const allocation = roundToPaise(period === 'yearly' ? limit / 12 : limit);
    allocationByPeriod[period] += allocation;
    return {
      key,
      category: chosen[0].category,
      linkedType: normalizeLinkedType(chosen[0].linked_type),
      period,
      allocation,
      skippedPeriods: (['monthly', 'weekly', 'yearly'] as const)
        .filter((candidate) => candidate !== period
          && budgets.some((budget) => budget.period === candidate)),
    };
  });
  const allocation = roundToPaise(rows.reduce((sum, row) => sum + row.allocation, 0));
  return {
    year,
    month,
    income: roundToPaise(cash.income),
    expenses: roundToPaise(cash.expenses),
    savingsAdded: roundToPaise(cash.savingsAdded),
    investmentsAdded: roundToPaise(cash.investmentsAdded),
    returned: roundToPaise(cash.returned),
    used,
    budgetedUsed,
    unbudgetedUsed: roundToPaise(used - budgetedUsed),
    allocation,
    allocationByPeriod: {
      monthly: roundToPaise(allocationByPeriod.monthly),
      weekly: roundToPaise(allocationByPeriod.weekly),
      yearly: roundToPaise(allocationByPeriod.yearly),
    },
    planLeft: roundToPaise(allocation - used),
    cashLeft: roundToPaise(cash.income - used),
    rows,
  };
}

export interface CarryForwardSummary {
  previousYear: number;
  previousMonth: number;
  previous: MonthCashFlow;
  /** Cumulative calculated in hand through the previous month (from the
   *  anchor), carried into the target month. Negative = overspent. */
  openingBalance: number;
  anchorDate: string | null;
  anchorKind: 'account' | 'record' | null;
  hasCashAnchor: boolean;
  /** Actual income received in the target month (income entries only).
   *  Never an estimate: no entries means ₹0 / "Income not added yet". */
  actualIncome: number;
  hasActualIncome: boolean;
  totalAvailable: number;
  previousBudgetTotal: number;
  previousBudgetUsed: number;
  /** Plan balance last month — NOT cash in hand. */
  previousBudgetRemaining: number;
  /** previousBudgetRemaining - openingBalance. Positive means some plan
   *  balance was already used outside the budget (or income < budget). */
  difference: number;
}

export function carryForwardSummary(
  data: CarryData,
  targetYear: number,
  targetMonth: number,
): CarryForwardSummary {
  const prev = new Date(targetYear, targetMonth - 1, 1);
  const previousYear = prev.getFullYear();
  const previousMonth = prev.getMonth();
  const previous = monthCashFlow(data, previousYear, previousMonth);
  const rows = monthBudgetRows(data, previousYear, previousMonth);
  const previousBudgetTotal = rows.reduce((sum, row) => sum + Number(row.budget.limit_amount || 0), 0);
  // Unique matched spend so duplicate cards cannot double-count used.
  const previousBudgetUsed = uniqueMatchedTotal(rows);
  const previousBudgetRemaining = previousBudgetTotal - previousBudgetUsed;
  // Actual income only: entries recorded in the target month itself.
  const actualIncome = monthCashFlow(data, targetYear, targetMonth).income;
  // Cumulative in hand through the previous month-end, from the first
  // record / account anchor. A no-income month does not reset it, and
  // a negative result is overspent — shown as such, never clamped.
  const previousMonthEnd = `${monthKey(previousYear, previousMonth)}-${String(new Date(previousYear, previousMonth + 1, 0).getDate()).padStart(2, '0')}`;
  const cumulative = cumulativeCashLeft(data, previousMonthEnd);
  const openingBalance = cumulative.amount;
  return {
    previousYear,
    previousMonth,
    previous,
    openingBalance,
    anchorDate: cumulative.anchorDate,
    anchorKind: cumulative.anchorKind,
    hasCashAnchor: cumulative.hasAnchor,
    actualIncome,
    hasActualIncome: actualIncome > 0,
    totalAvailable: openingBalance + actualIncome,
    previousBudgetTotal,
    previousBudgetUsed,
    previousBudgetRemaining,
    difference: previousBudgetRemaining - openingBalance,
  };
}

export interface CopyCarryRow<T extends CarryBudget = CarryBudget> extends MonthBudgetRow<T> {
  /** True when an earlier source row already covers this category. */
  isSourceDuplicate: boolean;
  /** True when the target month already has this category (incl. legacy). */
  isTargetDuplicate: boolean;
  /** Savings/investment money is already moved — it cannot carry as cash. */
  canCarryCash: boolean;
  /** Carry amount for this row. Duplicate groups carry once, on the first
   *  row, using combined limit - unique spend so spend is not double-used. */
  carryAmount: number;
  overAmount: number;
}

export function copyCarryRows<T extends CarryBudget>(
  data: CarryData & { budgets: T[] },
  sourceYear: number,
  sourceMonth: number,
  target?: { year: number; month: number },
): CopyCarryRow<T>[] {
  const targetKeys = new Set(
    (target ? monthlyBudgetsForMonth(data.budgets, target.year, target.month) : [])
      .map((budget) => duplicateBudgetKey(budget, target)),
  );
  const rows = monthBudgetRows(data, sourceYear, sourceMonth);
  const groups = new Map<string, MonthBudgetRow<T>[]>();
  rows.forEach((row) => {
    const key = duplicateBudgetKey(row.budget, { year: sourceYear, month: sourceMonth });
    groups.set(key, [...(groups.get(key) || []), row]);
  });
  const seen = new Set<string>();
  const carryAssigned = new Set<string>();
  return rows.map((row) => {
    const key = duplicateBudgetKey(row.budget, { year: sourceYear, month: sourceMonth });
    const isSourceDuplicate = seen.has(key);
    seen.add(key);
    // Key the source row AS IF it were in the target month: a dated
    // December Food budget must match the January Food budget, so the
    // row's own year/month cannot be used here.
    const isTargetDuplicate = target
      ? targetKeys.has(duplicateBudgetKey({ ...row.budget, year: target.year, month: target.month }))
      : false;
    // Carry goes to the first row that can actually be copied, so a legacy
    // row already covering the target does not swallow the group's carry.
    const getsCarry = !isTargetDuplicate && !carryAssigned.has(key);
    if (getsCarry) carryAssigned.add(key);
    const group = groups.get(key) || [row];
    const combinedLimit = group.reduce((sum, item) => sum + Number(item.budget.limit_amount || 0), 0);
    const combinedUnused = combinedLimit - uniqueMatchedTotal(group);
    const canCarryCash = normalizeLinkedType(row.budget.linked_type) === 'expenses';
    return {
      ...row,
      isSourceDuplicate,
      isTargetDuplicate,
      canCarryCash,
      carryAmount: getsCarry && canCarryCash ? Math.max(0, combinedUnused) : 0,
      overAmount: Math.max(0, -combinedUnused),
    };
  });
}

/** Existing monthly budget total already planned for the target month. */
export function plannedMonthlyTotal(data: CarryData, year: number, month: number): number {
  return monthlyBudgetsForMonth(data.budgets, year, month)
    .reduce((sum, budget) => sum + Number(budget.limit_amount || 0), 0);
}

export interface YearlyCarrySummary {
  startYear: number;
  startMonth: number;
  endYear: number;
  endMonth: number;
  /** Month before the yearly period starts — cumulative in hand through
   *  that month is the money in hand at the start, counted once. */
  previousYear: number;
  previousMonth: number;
  openingBalance: number;
  anchorDate: string | null;
  anchorKind: 'account' | 'record' | null;
  hasCashAnchor: boolean;
  /** Actual income received during the 12-month period so far
   *  (months up to the current month only). */
  actualIncome: number;
  hasActualIncome: boolean;
  totalAvailable: number;
}

export function yearlyCarrySummary(
  data: CarryData,
  startYear: number,
  startMonth: number,
  now: Date = new Date(),
): YearlyCarrySummary {
  const prev = addMonths(startYear, startMonth, -1);
  const previousMonthEnd = `${monthKey(prev.year, prev.month)}-${String(new Date(prev.year, prev.month + 1, 0).getDate()).padStart(2, '0')}`;
  const cumulative = cumulativeCashLeft(data, previousMonthEnd);
  const openingBalance = cumulative.amount;
  const end = addMonths(startYear, startMonth, 11);
  const nowIndex = monthIndex(now.getFullYear(), now.getMonth());
  let actualIncome = 0;
  for (let i = 0; i < 12; i++) {
    const m = addMonths(startYear, startMonth, i);
    if (monthIndex(m.year, m.month) > nowIndex) break;
    actualIncome += monthCashFlow(data, m.year, m.month).income;
  }
  return {
    startYear,
    startMonth,
    endYear: end.year,
    endMonth: end.month,
    previousYear: prev.year,
    previousMonth: prev.month,
    openingBalance,
    anchorDate: cumulative.anchorDate,
    anchorKind: cumulative.anchorKind,
    hasCashAnchor: cumulative.hasAnchor,
    actualIncome,
    hasActualIncome: actualIncome > 0,
    totalAvailable: openingBalance + actualIncome,
  };
}

/** Existing yearly budget total for one yearly period (same start). */
export function plannedYearlyTotal(data: CarryData, startYear: number, startMonth: number): number {
  return data.budgets
    .filter((budget) => budget.period === 'yearly'
      && budget.year === startYear && (budget.month ?? 0) === startMonth)
    .reduce((sum, budget) => sum + Number(budget.limit_amount || 0), 0);
}
