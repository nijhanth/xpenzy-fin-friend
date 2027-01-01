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
  /** Shown separately only: friend money is not cash in accounts,
   *  so it must never raise Money now or Free to spend. */
  toReceive?: number;
  toPay?: number;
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

export interface MonthLendBorrowFlow {
  /** Cash given to friends in the month (not an expense). */
  lent: number;
  /** Cash borrowed in the month (not income). */
  borrowed: number;
  /** Lent money friends returned in the month. */
  returned: number;
  /** Borrowed money paid back in the month. */
  paidBack: number;
  /** -lent + borrowed + returned - paidBack: effect on month Left. */
  net: number;
}

export interface MonthFlowBreakdown {
  income: number;
  expenses: number;
  savingsAdded: number;
  investmentsAdded: number;
  lendBorrow: MonthLendBorrowFlow;
  /** Savings added + investments added (net of withdrawals). */
  saved: number;
  /** Income - expenses - savings - investments + lend/borrow net. */
  left: number;
}

interface LendBorrowEntryLike {
  id: string;
  direction: 'lend' | 'borrow';
  person_name: string;
  principal: number;
  entry_date: string;
  due_date?: string | null;
}

interface LendBorrowPaymentLike {
  entry_id: string;
  amount: number;
  payment_date: string;
}

/**
 * Lend/borrow cash movement inside a month. Lending is not an
 * expense and borrowing is not income, but both move cash, so they
 * change month Left: lend ₹5,000 -> Left -₹5,000, friend returns it
 * next month -> that month Left +₹5,000.
 */
export function monthLendBorrowFlow(
  entries: LendBorrowEntryLike[] | null | undefined,
  payments: LendBorrowPaymentLike[] | null | undefined,
  start: string,
  end: string,
): MonthLendBorrowFlow {
  const inRange = (date: string | undefined) => Boolean(date && date >= start && date <= end);
  const directionById = new Map((entries || []).map((entry) => [entry.id, entry.direction]));
  let lent = 0; let borrowed = 0; let returned = 0; let paidBack = 0;
  (entries || []).forEach((entry) => {
    if (!inRange(entry.entry_date)) return;
    if (entry.direction === 'lend') lent += num(entry.principal);
    else borrowed += num(entry.principal);
  });
  (payments || []).forEach((payment) => {
    if (!inRange(payment.payment_date)) return;
    const direction = directionById.get(payment.entry_id);
    if (direction === 'lend') returned += num(payment.amount);
    else if (direction === 'borrow') paidBack += num(payment.amount);
  });
  const flow = {
    lent: roundPaise(lent),
    borrowed: roundPaise(borrowed),
    returned: roundPaise(returned),
    paidBack: roundPaise(paidBack),
  };
  return { ...flow, net: roundPaise(-flow.lent + flow.borrowed + flow.returned - flow.paidBack) };
}

export interface LendBorrowPersonRow {
  direction: 'lend' | 'borrow';
  personName: string;
  /** Still outstanding today: principal - payments, never below 0. */
  outstanding: number;
  /** Latest entry date for this person/direction (yyyy-mm-dd). */
  latestDate: string;
  /** Earliest unpaid due date, when set. */
  dueDate: string | null;
}

/**
 * Current To receive / To pay per friend, any month: lend ₹5,000 not
 * yet returned shows Friend ₹5,000 under To receive even though the
 * wallet balance already dropped. Settled people drop out.
 */
export function currentLendBorrowRows(
  entries: LendBorrowEntryLike[] | null | undefined,
  payments: LendBorrowPaymentLike[] | null | undefined,
): { toReceive: LendBorrowPersonRow[]; toPay: LendBorrowPersonRow[]; totalToReceive: number; totalToPay: number } {
  const paidByEntry = new Map<string, number>();
  (payments || []).forEach((payment) => {
    paidByEntry.set(payment.entry_id, (paidByEntry.get(payment.entry_id) || 0) + num(payment.amount));
  });
  const byPerson = new Map<string, LendBorrowPersonRow>();
  (entries || []).forEach((entry) => {
    const outstanding = Math.max(0, num(entry.principal) - (paidByEntry.get(entry.id) || 0));
    if (outstanding <= 0.005) return;
    const personName = (entry.person_name || '').trim() || 'Friend';
    const key = `${entry.direction}:${personName.toLowerCase()}`;
    const row = byPerson.get(key) || {
      direction: entry.direction, personName, outstanding: 0, latestDate: '', dueDate: null,
    };
    row.outstanding = roundPaise(row.outstanding + outstanding);
    if (entry.entry_date > row.latestDate) row.latestDate = entry.entry_date;
    if (entry.due_date && (!row.dueDate || entry.due_date < row.dueDate)) row.dueDate = entry.due_date;
    byPerson.set(key, row);
  });
  const rows = [...byPerson.values()].sort((a, b) => b.outstanding - a.outstanding);
  const toReceive = rows.filter((row) => row.direction === 'lend');
  const toPay = rows.filter((row) => row.direction === 'borrow');
  return {
    toReceive,
    toPay,
    totalToReceive: roundPaise(toReceive.reduce((total, row) => total + row.outstanding, 0)),
    totalToPay: roundPaise(toPay.reduce((total, row) => total + row.outstanding, 0)),
  };
}

/** Exact month flow shown in My accounts; no returned-cash adjustment. */
export function monthFlowBreakdown(input: {
  income: number;
  expenses: number;
  savingsAdded: number;
  investmentsAdded: number;
  lendBorrow?: MonthLendBorrowFlow;
}): MonthFlowBreakdown {
  const income = roundPaise(input.income);
  const expenses = roundPaise(input.expenses);
  const savingsAdded = roundPaise(input.savingsAdded);
  const investmentsAdded = roundPaise(input.investmentsAdded);
  const lendBorrow = input.lendBorrow || { lent: 0, borrowed: 0, returned: 0, paidBack: 0, net: 0 };
  return {
    income,
    expenses,
    savingsAdded,
    investmentsAdded,
    lendBorrow,
    saved: roundPaise(savingsAdded + investmentsAdded),
    left: roundPaise(income - expenses - savingsAdded - investmentsAdded + lendBorrow.net),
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

export interface AccountExtraRow {
  id: string;
  name: string;
  /** Balance - goals kept in this account; extra never uses goal money. */
  free: number;
  /** Suggested part of the extra to adjust from this account. */
  amount: number;
}

/**
 * Account-wise breakup of budget extra from old balance, so the user
 * can adjust easily: take from the account with the most free balance
 * first, never more than that account's free (goal money stays), then
 * the next account. Rows + shortfall always reconcile to the extra:
 * plan ₹40,333, income ₹38,250, extra ₹2,083, ICICI free ₹29,576 ->
 * ICICI ₹2,083, shortfall ₹0. Extra ₹5,000 with free ₹3,137 total ->
 * rows ₹3,137 + shortfall ₹1,863 still to arrange.
 * availableTotal caps allocation when unassigned goals / money with
 * friends make true free-to-spend lower than per-account free sums.
 */
export function accountExtraBreakup(
  extra: number,
  accounts: { id: string; name: string; free: number }[],
  availableTotal?: number,
): { rows: AccountExtraRow[]; allocated: number; shortfall: number } {
  const target = Math.max(0, roundPaise(extra));
  const sorted = (accounts || [])
    .map((a) => ({ id: a.id, name: a.name, free: roundPaise(a.free) }))
    .filter((a) => a.free > 0.005)
    .sort((a, b) => b.free - a.free);
  const cap = availableTotal === undefined
    ? target
    : Math.min(target, Math.max(0, roundPaise(availableTotal)));
  let remaining = cap;
  const rows: AccountExtraRow[] = [];
  for (const account of sorted) {
    if (remaining <= 0.005) break;
    const amount = roundPaise(Math.min(account.free, remaining));
    if (amount <= 0.005) continue;
    rows.push({ ...account, amount });
    remaining = roundPaise(remaining - amount);
  }
  const allocated = roundPaise(rows.reduce((t, r) => t + r.amount, 0));
  return { rows, allocated, shortfall: roundPaise(target - allocated) };
}

export interface LendBorrowAccountLike {
  id: string;
  isActive?: boolean;
  openingBalanceDate?: string;
}
export interface LendBorrowEntryAdjustmentLike extends LendBorrowEntryLike {
  account_id?: string | null;
  created_at?: string | null;
}
export interface LendBorrowPaymentAdjustmentLike extends LendBorrowPaymentLike {
  account_id?: string | null;
}

/**
 * Cash adjustment for lend/borrow rows that never moved an account
 * balance (no/inactive account, or entered after the account reset
 * with an entry date before that reset, so the balance rule skipped
 * it). Example: accounts show ₹29,237 but ₹2,100 is with a friend,
 * so Money now is ₹27,137 and Free excludes the receivable.
 * A lend already deducted from its account, or entered before a
 * later current-balance reset (already inside the reset amount),
 * needs no adjustment and is never subtracted twice.
 */
export function unappliedLendBorrowAdjustment(
  entries: LendBorrowEntryAdjustmentLike[] | null | undefined,
  payments: LendBorrowPaymentAdjustmentLike[] | null | undefined,
  accounts: LendBorrowAccountLike[] | null | undefined,
): { adjustment: number; withFriends: number; borrowedCash: number } {
  const accountById = new Map((accounts || []).map((a) => [a.id, a]));
  const appliedToBalance = (accountId: string | null | undefined, date: string) => {
    const account = accountId ? accountById.get(accountId) : undefined;
    return Boolean(account?.isActive && date >= String(account.openingBalanceDate || ''));
  };
  let withFriends = 0;
  let borrowedCash = 0;
  (entries || []).forEach((entry) => {
    if (appliedToBalance(entry.account_id, entry.entry_date)) return;
    const account = entry.account_id ? accountById.get(entry.account_id) : undefined;
    const openingDate = String(account?.openingBalanceDate || '');
    const createdDate = String(entry.created_at || '').slice(0, 10);
    // Entered before/on the reset day with an older entry date: the
    // reset current balance already reflects the cash being gone.
    if (account?.isActive && openingDate && entry.entry_date < openingDate
      && createdDate && createdDate <= openingDate) return;
    const entryPayments = (payments || []).filter((p) => p.entry_id === entry.id);
    const paidTotal = entryPayments.reduce((t, p) => t + num(p.amount), 0);
    const paidApplied = entryPayments
      .filter((p) => appliedToBalance(p.account_id, p.payment_date))
      .reduce((t, p) => t + num(p.amount), 0);
    const outstanding = Math.max(0, num(entry.principal) - paidTotal);
    if (entry.direction === 'lend') withFriends += outstanding + paidApplied;
    else borrowedCash += outstanding + paidApplied;
  });
  withFriends = roundPaise(withFriends);
  borrowedCash = roundPaise(borrowedCash);
  return { adjustment: roundPaise(borrowedCash - withFriends), withFriends, borrowedCash };
}
