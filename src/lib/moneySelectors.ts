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
 *   accounts balance + savings in goals + investments current value
 * Account balances (see financialAccounts.ts) already subtract mapped
 * savings/investment transactions, so money moved from a bank/cash
 * account into a goal or holding leaves the account balance and is
 * counted once, in the goal/holding. Accounts here are therefore the
 * bank/cash/wallet balances kept separate from goals and investments.
 * Unmapped entries cannot be reconciled against an account, which the
 * UI copy states instead of silently double-counting.
 *
 * "Added" reuses addedMoney.ts, the one definition shared with the
 * Home tiles, Monthly Flow and budget carry-forward.
 */
import {
  investmentsAddedInRange,
  savingsAddedInRange,
  type AddedMoneyData,
} from './addedMoney';
import { getAccountBalances } from './financialAccounts';
import type { FinancialData } from '@/types/financial';

export const ACTUAL_CASH_LEFT_LABEL = 'Actual cash left';
export const ACTUAL_CASH_LEFT_FORMULA =
  'Income − Expenses − Savings added − Investments added';
export const SAVINGS_RATE_FORMULA =
  '(Savings added + Investments added) ÷ Income';
export const NET_WORTH_FORMULA =
  'Accounts balance + Savings in goals + Investments value';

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
  income?: { amount: number; date: string }[];
  expenses?: { amount: number; date: string }[];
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
  const sumInRange = (entries?: { amount: number; date: string }[]) =>
    (entries || [])
      .filter((entry) => inRange(entry.date, start, end))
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
  savings?: { current?: number; used_amount?: number }[],
): number {
  return (savings || []).reduce(
    (total, goal) => total + Math.max(0, num(goal.current) - num(goal.used_amount)),
    0,
  );
}

/** Current value of all investment holdings. */
export function currentInvestmentsValue(
  investments?: { current?: number }[],
): number {
  return (investments || []).reduce((total, item) => total + num(item.current), 0);
}

export interface NetWorthSnapshot {
  /** Active bank/cash/wallet account balances, separate from goals/holdings. */
  accountsBalance: number;
  /** Available money in savings goals (current - used, per goal). */
  savingsInGoals: number;
  /** Current value of investment holdings. */
  investmentsValue: number;
  /** Total amount invested (cost), for profit/loss. */
  investmentsInvested: number;
  /** investmentsValue - investmentsInvested */
  investmentsProfit: number;
  /** accountsBalance + savingsInGoals + investmentsValue */
  netWorth: number;
}

/**
 * Current snapshot (today), never a period total. See the header note
 * on why adding the three parts does not double-count mapped
 * savings/investment transfers.
 */
export function netWorthSnapshot(
  data: Pick<FinancialData, 'accounts' | 'income' | 'expenses'
    | 'savings' | 'investments' | 'savingsTransactions'
    | 'investmentTransactions' | 'investmentAssetEvents' | 'transfers'>,
): NetWorthSnapshot {
  const balances = getAccountBalances(data);
  const accountsBalance = (data.accounts || [])
    .filter((account) => account.isActive)
    .reduce((total, account) => total + num(balances.get(account.id)), 0);
  const savingsInGoals = currentSavingsInGoals(data.savings);
  const investmentsValue = currentInvestmentsValue(data.investments);
  const investmentsInvested = (data.investments || [])
    .reduce((total, item) => total + num(item.invested), 0);
  return {
    accountsBalance,
    savingsInGoals,
    investmentsValue,
    investmentsInvested,
    investmentsProfit: investmentsValue - investmentsInvested,
    netWorth: accountsBalance + savingsInGoals + investmentsValue,
  };
}
