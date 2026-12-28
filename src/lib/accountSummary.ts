/** Short labels for My accounts: money now vs month flow vs budget plan. */
export interface BudgetExtraWarning {
  plan: number;
  income: number;
  extra: number;
  incomeMissing: boolean;
}

const num = (value: unknown) => {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundPaise = (value: number) => Math.round(num(value) * 100) / 100;

export interface AccountGoalReconciliation {
  moneyNow: number;
  totalGoals: number;
  /** Goal money assigned to the active accounts shown in the popup. */
  assignedGoals: number;
  /** Total goals not assigned to a shown active account. */
  unassignedGoals: number;
  /** Sum of the per-account Free amounts before unassigned goals. */
  accountFree: number;
  /** Money now - all goals, including unassigned goals. */
  freeToSpend: number;
}

/**
 * Reconcile the My accounts header with its account rows. Per-account
 * Free only subtracts goals assigned to those accounts, so goals with
 * no account must appear as their own deduction row; otherwise the
 * rows look ₹17,000 freer than the header in the test-account case
 * (money ₹36,208, goals ₹24,000, assigned ₹7,000, free ₹12,208).
 */
export function reconcileAccountGoals(input: {
  moneyNow: number;
  totalGoals: number;
  assignedGoals: number;
}): AccountGoalReconciliation {
  const moneyNow = roundPaise(input.moneyNow);
  const totalGoals = roundPaise(input.totalGoals);
  const assignedGoals = roundPaise(input.assignedGoals);
  return {
    moneyNow,
    totalGoals,
    assignedGoals,
    unassignedGoals: roundPaise(totalGoals - assignedGoals),
    accountFree: roundPaise(moneyNow - assignedGoals),
    freeToSpend: roundPaise(moneyNow - totalGoals),
  };
}

export interface MonthFlowBreakdown {
  income: number;
  expenses: number;
  savingsAdded: number;
  investmentsAdded: number;
  /** Savings added + investments added (net of withdrawals). */
  saved: number;
  /** Income - expenses - savings added - investments added. */
  left: number;
}

/** Exact month flow shown in My accounts; no returned-cash adjustment. */
export function monthFlowBreakdown(input: {
  income: number;
  expenses: number;
  savingsAdded: number;
  investmentsAdded: number;
}): MonthFlowBreakdown {
  const income = roundPaise(input.income);
  const expenses = roundPaise(input.expenses);
  const savingsAdded = roundPaise(input.savingsAdded);
  const investmentsAdded = roundPaise(input.investmentsAdded);
  return {
    income,
    expenses,
    savingsAdded,
    investmentsAdded,
    saved: roundPaise(savingsAdded + investmentsAdded),
    left: roundPaise(income - expenses - savingsAdded - investmentsAdded),
  };
}

export interface MonthSelection {
  year: number;
  /** 0 = January, 11 = December. */
  month: number;
}

/** Move a month selection by whole months, across year boundaries. */
export function shiftMonthSelection(selection: MonthSelection, delta: number): MonthSelection {
  const total = selection.year * 12 + selection.month + Math.trunc(delta);
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

/** Inclusive yyyy-mm-dd range for a selected month, any year. */
export function monthSelectionRange(selection: MonthSelection): { start: string; end: string } {
  const monthKey = `${selection.year}-${String(selection.month + 1).padStart(2, '0')}`;
  const lastDay = new Date(selection.year, selection.month + 1, 0).getDate();
  return { start: `${monthKey}-01`, end: `${monthKey}-${String(lastDay).padStart(2, '0')}` };
}

/** Budget plan above actual income received: extra comes from old balance. */
export function budgetExtraWarning(plan: number, income: number): BudgetExtraWarning | null {
  const safePlan = num(plan);
  const safeIncome = num(income);
  if (!(safePlan > safeIncome)) return null;
  return {
    plan: safePlan,
    income: safeIncome,
    extra: safePlan - safeIncome,
    incomeMissing: !(safeIncome > 0),
  };
}
