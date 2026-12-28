import { getAccountBalances } from './financialAccounts.ts';
import { goalKeptByAccount } from './moneySelectors.ts';
import type { FinancialData, OverspendAllocation } from '@/types/financial';

export const overspendMarker = (expenseId: string) => `[xpenzy-overspend:${expenseId}]`;
export const hasOverspendMarker = (notes: string | null | undefined, expenseId: string) =>
  Boolean(notes?.includes(overspendMarker(expenseId)));

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Data as it would look with one expense and its linked overspend
 * source records removed. Edit calculations use this so the old
 * expense/mapping never funds itself twice. */
export function dataWithoutExpenseMapping(data: FinancialData, expenseId?: string | null): FinancialData {
  if (!expenseId) return data;
  const savingsTx = (data.savingsTransactions || []).filter(t => hasOverspendMarker(t.notes, expenseId));
  const investmentTx = (data.investmentTransactions || []).filter(t => hasOverspendMarker(t.notes, expenseId));
  const linkedTransferIds = new Set(savingsTx.map(t => t.account_transfer_id).filter(Boolean));
  return {
    ...data,
    expenses: data.expenses.filter(e => e.id !== expenseId),
    transfers: data.transfers.filter(t => !hasOverspendMarker(t.notes, expenseId) && !linkedTransferIds.has(t.id)),
    lendBorrowEntries: (data.lendBorrowEntries || []).filter(e => !hasOverspendMarker(e.note, expenseId)),
    savingsTransactions: (data.savingsTransactions || []).filter(t => !hasOverspendMarker(t.notes, expenseId)),
    savings: data.savings.map(goal => ({
      ...goal,
      current: Number(goal.current || 0) - savingsTx
        .filter(t => t.savings_goal_id === goal.id)
        .reduce((sum, t) => sum + Number(t.amount || 0), 0),
    })),
    investmentTransactions: (data.investmentTransactions || []).filter(t => !hasOverspendMarker(t.notes, expenseId)),
    investments: data.investments.map(inv => {
      const tx = investmentTx.filter(t => t.investment_id === inv.id);
      if (!tx.length) return inv;
      const proceeds = tx.reduce((sum, t) => sum + Number(t.notes?.match(/proceeds=([0-9.]+)/)?.[1] || 0), 0);
      const investedPart = tx.reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0);
      return { ...inv, current: Number(inv.current || 0) + proceeds, invested: Number(inv.invested || 0) + investedPart };
    }),
  };
}

/** Free money in one account: balance minus goal money kept there. */
export function accountFreeBalance(data: FinancialData, accountId: string): number {
  const balance = getAccountBalances(data).get(accountId) || 0;
  const allocated = data.savings.reduce((sum, goal) => {
    const used = data.expenses.filter(e => e.goalId === goal.id).reduce((x, e) => x + Number(e.amount || 0), 0);
    const available = Math.max(0, Number(goal.current || 0) - used);
    return sum + (goalKeptByAccount(goal, data.savingsTransactions, available, data.transfers).get(accountId) || 0);
  }, 0);
  return round2(balance - allocated);
}

export function expenseAvailableBalance(
  data: FinancialData,
  accountId: string,
  date: string,
  editingId?: string | null,
): number {
  const account = data.accounts.find(a => a.id === accountId);
  if (!account) return 0;
  // Old history is already inside the opening balance; it must not
  // trigger a mapping prompt or move today's balance.
  if (date && account.openingBalanceDate && date < account.openingBalanceDate) return Number.POSITIVE_INFINITY;
  return Math.max(0, accountFreeBalance(dataWithoutExpenseMapping(data, editingId), accountId));
}

export function goalAvailable(data: FinancialData, goalId: string, editingId?: string | null): number {
  const clean = dataWithoutExpenseMapping(data, editingId);
  const goal = clean.savings.find(g => g.id === goalId);
  if (!goal) return 0;
  const used = clean.expenses.filter(e => e.goalId === goalId).reduce((s, e) => s + Number(e.amount || 0), 0);
  return Math.max(0, round2(Number(goal.current || 0) - used));
}

export function validateAllocations(
  allocations: OverspendAllocation[],
  extra: number,
): string | null {
  const total = round2(allocations.reduce((s, a) => s + Number(a.amount || 0), 0));
  if (Math.abs(total - round2(extra)) > 0.005) return `Map exactly ₹${round2(extra).toLocaleString('en-IN')} from other sources.`;
  if (allocations.some(a => !(Number(a.amount) > 0))) return 'Every mapped amount must be above ₹0.';
  return null;
}

/** Rebuild the mapping shown when editing an expense. */
export function allocationsForExpense(data: FinancialData, expenseId: string): OverspendAllocation[] {
  const out: OverspendAllocation[] = [];
  // Goal-money transfers are part of the savings-goal allocation below,
  // not a second account allocation (that would double-count on edit).
  const goalTransferIds = new Set((data.savingsTransactions || [])
    .filter(t => hasOverspendMarker(t.notes, expenseId))
    .map(t => t.account_transfer_id).filter(Boolean));
  for (const t of data.transfers.filter(t => hasOverspendMarker(t.notes, expenseId)
    && !goalTransferIds.has(t.id) && !String(t.notes || '').startsWith('Goal money for expense'))) {
    out.push({ kind: 'account', amount: Number(t.amount), accountId: t.from_account_id });
  }
  for (const e of (data.lendBorrowEntries || []).filter(e => hasOverspendMarker(e.note, expenseId))) {
    const isCard = e.person_name.startsWith('Credit Card');
    out.push({
      kind: isCard ? 'credit_card' : 'borrowed',
      amount: Number(e.principal),
      personName: isCard ? e.person_name.replace(/^Credit Card\s*·?\s*/, '') : e.person_name,
    });
  }
  // One deduction row per kept-account portion; merge back into a
  // single goal allocation for the edit form.
  for (const t of (data.savingsTransactions || []).filter(t => hasOverspendMarker(t.notes, expenseId))) {
    const existing = out.find(a => a.kind === 'savings_goal' && a.goalId === t.savings_goal_id);
    if (existing) existing.amount = round2(existing.amount + Math.abs(Number(t.amount)));
    else out.push({ kind: 'savings_goal', amount: Math.abs(Number(t.amount)), goalId: t.savings_goal_id });
  }
  for (const t of (data.investmentTransactions || []).filter(t => hasOverspendMarker(t.notes, expenseId))) {
    out.push({
      kind: 'investment',
      amount: Number(t.notes?.match(/proceeds=([0-9.]+)/)?.[1] || Math.abs(Number(t.amount || 0))),
      investmentId: t.investment_id,
    });
  }
  return out;
}

/** Display maths for the edit/add split summary. The paid-account part
 * is only its free balance; mapped sources make up the extra. The
 * summary total is the sum of the shown parts, so an over/under-mapped
 * split can never render a false equation. */
export function overspendSplitDisplay(
  amount: number,
  availableBalance: number,
  allocations: OverspendAllocation[],
) {
  const total = round2(Math.max(0, Number(amount || 0)));
  const available = Number.isFinite(availableBalance)
    ? Math.max(0, round2(availableBalance)) : total;
  const extraNeeded = round2(Math.max(0, total - available));
  const paidPart = round2(Math.min(total, available));
  const mappedTotal = round2(allocations.reduce((sum, a) => sum + Number(a.amount || 0), 0));
  return {
    extraNeeded,
    paidPart,
    mappedTotal,
    remaining: round2(extraNeeded - mappedTotal),
    summaryTotal: round2(paidPart + mappedTotal),
  };
}

/** Immutable split shown while an expense is saving/closing. A data
 * refresh during save can briefly make the paid account look empty
 * (Wallet ₹0), which would otherwise recalculate the extra as the
 * full expense and inflate the goal allocation in the summary. */
export function createOverspendSplitSnapshot(input: {
  amount: number;
  availableBalance: number;
  allocations: OverspendAllocation[];
  accountName?: string;
  sourceLabels?: string[];
}) {
  return {
    ...overspendSplitDisplay(input.amount, input.availableBalance, input.allocations),
    amount: round2(Math.max(0, Number(input.amount || 0))),
    availableBalance: Number.isFinite(input.availableBalance)
      ? Math.max(0, round2(input.availableBalance)) : round2(Math.max(0, Number(input.amount || 0))),
    accountName: input.accountName || 'Account',
    allocations: input.allocations.map(allocation => ({ ...allocation })),
    sourceLabels: [...(input.sourceLabels || [])],
  };
}

/** Auto-adjust mapped sources when the user changes amount/account/date
 * after the form has opened. `previousExtra === null` is the opening
 * baseline: existing allocations are the actual saved extra and must
 * be shown unchanged, never inflated by a stale baseline from a
 * previous dialog open. */
export function adjustAllocationsForExtraChange(
  allocations: OverspendAllocation[],
  previousExtra: number | null,
  extraNeeded: number,
  capacityFor: (allocation: OverspendAllocation) => number = () => Number.POSITIVE_INFINITY,
): OverspendAllocation[] {
  if (previousExtra === null || previousExtra === extraNeeded || !allocations.length) {
    return allocations;
  }
  if (extraNeeded <= 0) return [];
  const delta = round2(extraNeeded - previousExtra);
  const next = allocations.map((a, i) => {
    if (i !== allocations.length - 1) return a;
    const capacity = capacityFor(a);
    const wanted = Math.max(0, round2(Number(a.amount || 0) + delta));
    return {
      ...a,
      amount: Number.isFinite(capacity) ? Math.min(wanted, Math.max(0, capacity)) : wanted,
    };
  }).filter(a => Number(a.amount) > 0);
  return next.length ? next : allocations;
}

/** Goal name(s) for expense details. Overspend expenses store the goal
 * in linked source records, not expense.goalId, so derive it from the
 * mapping; a direct goal link is shown by name only. */
export function linkedGoalSummary(
  data: FinancialData,
  expense: { id: string; goalId?: string | null },
): string {
  const parts: string[] = [];
  const mappedGoalIds = new Set<string>();
  for (const allocation of allocationsForExpense(data, expense.id)) {
    if (allocation.kind !== 'savings_goal' || !allocation.goalId) continue;
    mappedGoalIds.add(allocation.goalId);
    const name = data.savings.find(goal => goal.id === allocation.goalId)?.name;
    if (name) parts.push(`${name} · ₹${round2(allocation.amount).toLocaleString('en-IN')} extra`);
  }
  if (expense.goalId && !mappedGoalIds.has(expense.goalId)) {
    const name = data.savings.find(goal => goal.id === expense.goalId)?.name;
    if (name) parts.push(name);
  }
  return parts.join(', ');
}

export function goalAllocationsInAccount(data: FinancialData, accountId: string) {
  return data.savings.map(goal => {
    const used = data.expenses.filter(e => e.goalId === goal.id).reduce((s,e)=>s+Number(e.amount||0),0);
    const available = Math.max(0, Number(goal.current||0)-used);
    const allocated = goalKeptByAccount(goal, data.savingsTransactions, available, data.transfers).get(accountId) || 0;
    return { goal, allocated: round2(allocated), available: round2(available) };
  }).filter(item => item.allocated > 0);
}

export function projectedAccountBalance(data: FinancialData, accountId: string, openingBalance: number, openingBalanceDate: string) {
  const projected = { ...data, accounts: data.accounts.map(a => a.id === accountId ? { ...a, openingBalance, openingBalanceDate } : a) };
  return round2(getAccountBalances(projected).get(accountId) || 0);
}

/** Where a goal's available money is kept, per account. Legacy goals
 * may have no kept_account_id; infer from savings history rows. */
export function goalKeptAllocations(data: FinancialData, goalId: string, editingId?: string | null) {
  const clean = dataWithoutExpenseMapping(data, editingId);
  const goal = clean.savings.find(g => g.id === goalId);
  if (!goal) return [] as { accountId: string; allocated: number }[];
  const available = goalAvailable(data, goalId, editingId);
  return [...goalKeptByAccount(goal, clean.savingsTransactions, available, clean.transfers).entries()]
    .map(([accountId, allocated]) => ({ accountId, allocated }));
}

/** Split a goal allocation into kept-account portions. Same-account
 * portion needs no transfer (expense itself deducts it); other-account
 * portions must transfer into the paid account. Any unresolved part
 * means the kept account is unknown and must be chosen before save,
 * otherwise the paid account would wrongly go negative. */
export function goalAllocationPortions(
  data: FinancialData,
  allocation: OverspendAllocation,
  paidAccountId: string,
  editingId?: string | null,
) {
  const amount = round2(Number(allocation.amount || 0));
  const kept = goalKeptAllocations(data, allocation.goalId || '', editingId)
    .sort((a, b) => Number(b.accountId === paidAccountId) - Number(a.accountId === paidAccountId));
  let remaining = amount;
  const portions: { accountId: string; amount: number }[] = [];
  for (const item of kept) {
    const portion = round2(Math.min(item.allocated, remaining));
    if (portion > 0) { portions.push({ accountId: item.accountId, amount: portion }); remaining = round2(remaining - portion); }
    if (remaining <= 0) break;
  }
  // Assigned kept portions are used first; a user-chosen kept
  // account only covers the still-unassigned remainder.
  if (remaining > 0 && allocation.keptAccountId) {
    const existing = portions.find(part => part.accountId === allocation.keptAccountId);
    if (existing) existing.amount = round2(existing.amount + remaining);
    else portions.push({ accountId: allocation.keptAccountId, amount: round2(remaining) });
    remaining = 0;
  }
  return { portions, unresolved: Math.max(0, remaining) };
}

/** Pure accounting check: balances/goals/investments/To Pay after an
 * expense plus its extra-source allocations. Paid account is credited
 * by every external source, so it deducts only its free part. */
export function simulateOverspend(
  data: FinancialData,
  expense: { amount: number; accountId: string },
  allocations: OverspendAllocation[],
  editingId?: string | null,
) {
  const clean = dataWithoutExpenseMapping(data, editingId);
  const balances = getAccountBalances(clean);
  const add = (id: string | null | undefined, delta: number) => {
    if (id) balances.set(id, round2((balances.get(id) || 0) + delta));
  };
  add(expense.accountId, -Number(expense.amount || 0));
  const goals = new Map(clean.savings.map(g => [g.id, Number(g.current || 0)]));
  const investments = new Map(clean.investments.map(i => [i.id, Number(i.current || 0)]));
  let toPay = 0;
  for (const a of allocations) {
    const amount = Number(a.amount || 0);
    if (a.kind === 'account') { add(a.accountId, -amount); add(expense.accountId, amount); }
    else if (a.kind === 'borrowed' || a.kind === 'credit_card') { add(expense.accountId, amount); toPay = round2(toPay + amount); }
    else if (a.kind === 'investment') {
      add(expense.accountId, amount);
      if (a.investmentId) investments.set(a.investmentId, round2((investments.get(a.investmentId) || 0) - amount));
    } else if (a.kind === 'savings_goal') {
      if (a.goalId) goals.set(a.goalId, round2((goals.get(a.goalId) || 0) - amount));
      for (const portion of goalAllocationPortions(data, a, expense.accountId, editingId).portions) {
        if (portion.accountId !== expense.accountId) { add(portion.accountId, -portion.amount); add(expense.accountId, portion.amount); }
      }
    }
  }
  return { balances, goals, investments, toPay };
}
