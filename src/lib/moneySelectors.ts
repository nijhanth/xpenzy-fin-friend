/**
 * Shared money definitions for Home, Calendar and Reports, so the same
 * period always shows the same numbers on every page.
 *
 * Actual cash left (a period/flow number):
 *   income - expenses - savings added - investments added
 * Savings rate (same period):
 *   (savings added + investments added) / income
 *   It is NOT (income - expenses) / income: cash still sitting unspent
 *   is not counted as saved until it is actually moved to a goal or a
 *   holding. With no income in the period the rate is null ("—").
 *
 * Net worth (a current snapshot, not a period number):
 *   accounts balance + investments current value
 * Savings goals are an allocation INSIDE accounts (salary transferred
 * to a savings account is still in accounts), so goals are never
 * added again. Free balance = accounts - goal allocation. If goals
 * exceed accounts, the excess is unmapped and the UI warns.
 *
 * "Added" reuses addedMoney.ts, the one definition shared with the
 * Home tiles, Monthly Flow and budget carry-forward.
 */
import {
  investmentsAddedInRange,
  savingsAddedInRange,
  type AddedMoneyData,
} from './addedMoney';
import { getAccountBalances, isPreOpeningHistory } from './financialAccounts';
import type { FinancialData } from '@/types/financial';

export const ACTUAL_CASH_LEFT_LABEL = 'Actual cash left';
export const ACTUAL_CASH_LEFT_FORMULA =
  'Income − Expenses − Savings added − Investments added';
export const SAVINGS_RATE_FORMULA =
  '(Savings added + Investments added) ÷ Income';
export const NET_WORTH_FORMULA =
  'Accounts + Investments + To receive − To pay (savings goals are inside accounts)';

export interface MoneyTotalsInput {
  income: number;
  expenses: number;
  savingsAdded: number;
  investmentsAdded: number;
}

export interface MoneyPeriod extends MoneyTotalsInput {
  /** savingsAdded + investmentsAdded */
  setAside: number;
  /** income - expenses - savingsAdded - investmentsAdded */
  cashLeft: number;
  /** Percent with one decimal, or null when income is 0. */
  savingsRatePercent: number | null;
}

const num = (value: unknown) => {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Savings rate as a percent (one decimal); null when there is no income. */
export function savingsRatePercent(income: number, setAside: number): number | null {
  if (!(income > 0)) return null;
  return Math.round((setAside / income) * 1000) / 10;
}

/** "26.1%" / "—" when the rate cannot be computed (no income). */
export function formatSavingsRate(ratePercent: number | null): string {
  return ratePercent === null ? '—' : `${ratePercent.toFixed(1)}%`;
}

/** Pure arithmetic core, so every page derives cash left the same way. */
export function moneyFromTotals(input: MoneyTotalsInput): MoneyPeriod {
  const income = num(input.income);
  const expenses = num(input.expenses);
  const savingsAdded = num(input.savingsAdded);
  const investmentsAdded = num(input.investmentsAdded);
  const setAside = savingsAdded + investmentsAdded;
  return {
    income,
    expenses,
    savingsAdded,
    investmentsAdded,
    setAside,
    cashLeft: income - expenses - savingsAdded - investmentsAdded,
    savingsRatePercent: savingsRatePercent(income, setAside),
  };
}

export type MoneyData = AddedMoneyData & {
  income?: { amount: number; date: string; accountId?: string | null }[];
  expenses?: { amount: number; date: string; accountId?: string | null }[];
};

const dateKey = (date?: string) => String(date || '').slice(0, 10);
const inRange = (date: string | undefined, start: string, end: string) => {
  const key = dateKey(date);
  return key >= start && key <= end;
};

/**
 * Money for one period. Dates are yyyy-mm-dd, inclusive both ends.
 * Income/expenses are summed by entry date; savings/investments
 * "added" comes from addedMoney.ts.
 */
export function moneyForRange(data: MoneyData, start: string, end: string): MoneyPeriod {
  const sumInRange = (entries?: { amount: number; date: string; accountId?: string | null }[]) =>
    (entries || [])
      // Pre-opening entries are old history inside the opening
      // balance: shown in lists, never in period flow again.
      .filter((entry) => inRange(entry.date, start, end)
        && !isPreOpeningHistory(data.accounts, entry.accountId, entry.date))
      .reduce((total, entry) => total + num(entry.amount), 0);
  return moneyFromTotals({
    income: sumInRange(data.income),
    expenses: sumInRange(data.expenses),
    savingsAdded: savingsAddedInRange(data, start, end),
    investmentsAdded: investmentsAddedInRange(data, start, end),
  });
}

/**
 * Savings + investments added per day in [start, end], keyed by
 * yyyy-mm-dd. A day with a SIP/savings transfer is a set-aside day,
 * not a no-spend day. Each day is computed with the same addedMoney
 * helpers (one call per day, at most a month at a time in the UI), so
 * the daily amounts always add up to moneyForRange().setAside.
 */
export function setAsideByDate(
  data: AddedMoneyData,
  start: string,
  end: string,
): Map<string, number> {
  const byDate = new Map<string, number>();
  const cursor = new Date(`${start}T12:00:00Z`);
  const last = new Date(`${end}T12:00:00Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(last.getTime())) return byDate;
  while (cursor <= last) {
    const key = cursor.toISOString().slice(0, 10);
    const amount = savingsAddedInRange(data, key, key)
      + investmentsAddedInRange(data, key, key);
    if (amount > 0) byDate.set(key, amount);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return byDate;
}

/** Money still available in savings goals: saved minus goal spending. */
export function currentSavingsInGoals(
  savings?: { id?: string; current?: number; used_amount?: number }[],
  expenses?: { goalId?: string | null; amount: number }[],
): number {
  return (savings || []).reduce((total, goal) => {
    const used = expenses
      ? expenses.filter((e) => e.goalId === goal.id).reduce((sum, e) => sum + num(e.amount), 0)
      : num(goal.used_amount);
    return total + Math.max(0, num(goal.current) - used);
  }, 0);
}

/** Current value of all investment holdings. */
export function currentInvestmentsValue(
  investments?: { current?: number }[],
): number {
  return (investments || []).reduce((total, item) => total + num(item.current), 0);
}


export interface GoalAllocation {
  goalId: string;
  available: number;
  /** accountId -> allocated amount kept in that account */
  byAccount: Map<string, number>;
  /** Available amount not yet assigned to any account. */
  unmapped: number;
  keptAccountId: string | null;
}

/**
 * Where each goal's money is kept. A goal with kept_account_id keeps
 * its whole available amount there; otherwise destination-account
 * rows allocate what they name and the rest is unmapped (existing
 * goals prompt the user to assign an account, balance unchanged).
 */
export function goalAllocations(
  data: Pick<FinancialData, 'savings' | 'savingsTransactions' | 'expenses'>,
): GoalAllocation[] {
  return (data.savings || []).map((goal) => {
    const used = (data.expenses || [])
      .filter((expense) => expense.goalId === goal.id)
      .reduce((total, expense) => total + num(expense.amount), 0);
    const available = Math.max(0, num(goal.current) - used);
    const byAccount = new Map<string, number>();
    if (goal.kept_account_id && available > 0) {
      byAccount.set(goal.kept_account_id, available);
    } else {
      let allocated = 0;
      for (const tx of data.savingsTransactions || []) {
        // Legacy rows only have account_id (the account chosen when
        // saving); treat it as where kept so per-account allocation
        // reconciles with the summary instead of showing ₹0.
        const accountId = tx.destination_account_id || tx.account_id;
        if (tx.savings_goal_id !== goal.id || !accountId) continue;
        const next = Math.max(0, Math.min(available - allocated,
          (byAccount.get(accountId) || 0) + num(tx.amount)));
        allocated += next - (byAccount.get(accountId) || 0);
        if (next > 0) byAccount.set(accountId, next);
        else byAccount.delete(accountId);
      }
    }
    const allocatedTotal = [...byAccount.values()].reduce((a, b) => a + b, 0);
    return {
      goalId: goal.id,
      available,
      byAccount,
      unmapped: Math.max(0, available - allocatedTotal),
      keptAccountId: goal.kept_account_id
        ?? ([...byAccount.keys()].length === 1 ? [...byAccount.keys()][0] : null),
    };
  });
}

/** accountId -> goal money allocated inside that account. */
export function allocatedByAccount(
  data: Pick<FinancialData, 'savings' | 'savingsTransactions' | 'expenses'>,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const allocation of goalAllocations(data)) {
    for (const [accountId, amount] of allocation.byAccount) {
      totals.set(accountId, (totals.get(accountId) || 0) + amount);
    }
  }
  return totals;
}

export interface NetWorthSnapshot {
  /** Active bank/cash/wallet balances. Goal money kept in these
   *  accounts is already inside this total. */
  accountsBalance: number;
  /** Available money allocated to savings goals (inside accounts). */
  savingsInGoals: number;
  /** accountsBalance - savingsInGoals: cash not allocated to a goal.
   *  Negative means goals exceed accounts (unmapped goal money). */
  freeBalance: number;
  /** Goal money not assigned to any account yet. */
  unmappedGoalMoney: number;
  /** True when goal allocation exceeds account balances. */
  goalsExceedAccounts: boolean;
  /** Current value of investment holdings. */
  investmentsValue: number;
  /** Total amount invested (cost), for profit/loss. */
  investmentsInvested: number;
  /** investmentsValue - investmentsInvested */
  investmentsProfit: number;
  receivable: number;
  payable: number;
  /** accounts + investments + receivable - payable */
  netWorth: number;
}

/**
 * Current snapshot (today), never a period total. Goals are an
 * allocation inside accounts and are not added again.
 */
export function netWorthSnapshot(
  data: Pick<FinancialData, 'accounts' | 'income' | 'expenses'
    | 'savings' | 'investments' | 'savingsTransactions'
    | 'investmentTransactions' | 'investmentAssetEvents' | 'transfers' | 'lendBorrowEntries' | 'lendBorrowPayments'>,
): NetWorthSnapshot {
  const balances = getAccountBalances(data);
  const accountsBalance = (data.accounts || [])
    .filter((account) => account.isActive)
    .reduce((total, account) => total + num(balances.get(account.id)), 0);
  const savingsInGoals = currentSavingsInGoals(data.savings, data.expenses);
  const unmappedGoalMoney = goalAllocations(data)
    .reduce((total, allocation) => total + allocation.unmapped, 0);
  const freeBalance = accountsBalance - savingsInGoals;
  const investmentsValue = currentInvestmentsValue(data.investments);
  const paidByEntry = new Map<string, number>();
  (data.lendBorrowPayments || []).forEach(p => paidByEntry.set(p.entry_id, (paidByEntry.get(p.entry_id) || 0) + num(p.amount)));
  let receivable = 0; let payable = 0;
  (data.lendBorrowEntries || []).forEach(e => {
    const outstanding = Math.max(0, num(e.principal) - (paidByEntry.get(e.id) || 0));
    if (e.direction === 'lend') receivable += outstanding; else payable += outstanding;
  });
  const investmentsInvested = (data.investments || [])
    .reduce((total, item) => total + num(item.invested), 0);
  return {
    accountsBalance,
    savingsInGoals,
    freeBalance,
    unmappedGoalMoney,
    goalsExceedAccounts: freeBalance < -0.005,
    investmentsValue,
    investmentsInvested,
    investmentsProfit: investmentsValue - investmentsInvested,
    receivable,
    payable,
    netWorth: accountsBalance + investmentsValue + receivable - payable,
  };
}

export interface UnmappedMoneySummary {
  incomeCount: number; expenseCount: number; savingsCount: number; investmentCount: number;
  totalCount: number;
  /** Signed effect missing from account balances: +income -expense -savings -investments. */
  missingAccountEffect: number;
  hasActiveAccount: boolean;
  /** Brand-new user: no account and no money records yet. */
  needsAccountOnboarding: boolean;
}

/** Old entries stay readable; this only drives warning/mapping UI. */
export function unmappedMoneySummary(data: FinancialData): UnmappedMoneySummary {
  const income = (data.income || []).filter(e => !e.accountId);
  const expenses = (data.expenses || []).filter(e => !e.accountId);
  const savings = (data.savingsTransactions || []).filter(e => !e.destination_account_id && !e.account_id);
  const investments = [
    ...(data.investmentTransactions || []).filter(e => Number(e.amount || 0) > 0 && !e.account_id && !String(e.notes || '').startsWith('Statement snapshot:')),
    ...(data.investmentAssetEvents || []).filter(e => (e.event_type === 'purchase' || e.event_type === 'sale') && !e.account_id),
  ];
  const sum = (rows: { amount?: number }[]) => rows.reduce((s, e) => s + num(e.amount), 0);
  const hasActiveAccount = (data.accounts || []).some(a => a.isActive);
  const recordCount = (data.income?.length || 0) + (data.expenses?.length || 0)
    + (data.savings?.length || 0) + (data.investments?.length || 0)
    + (data.savingsTransactions?.length || 0) + (data.investmentTransactions?.length || 0);
  return {
    incomeCount: income.length, expenseCount: expenses.length,
    savingsCount: savings.length, investmentCount: investments.length,
    totalCount: income.length + expenses.length + savings.length + investments.length,
    missingAccountEffect: sum(income) - sum(expenses) - sum(savings) - sum(investments as { amount?: number }[]),
    hasActiveAccount,
    needsAccountOnboarding: !hasActiveAccount && recordCount === 0,
  };
}

/**
 * Account-first cash left (today): opening balances (existing money,
 * never income) + mapped income - mapped expenses - investment money
 * out + sale/withdrawal money in, minus goal allocation inside
 * accounts. That is exactly freeBalance from netWorthSnapshot.
 */
export function accountCashLeft(data: Parameters<typeof netWorthSnapshot>[0]): number {
  return netWorthSnapshot(data).freeBalance;
}
