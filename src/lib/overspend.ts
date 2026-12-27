import { getAccountBalances } from './financialAccounts.ts';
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
    if (goal.kept_account_id) return sum + (goal.kept_account_id === accountId ? available : 0);
    let assigned = 0;
    for (const tx of data.savingsTransactions || []) {
      if (tx.savings_goal_id !== goal.id) continue;
      const kept = tx.destination_account_id || tx.account_id;
      if (kept === accountId) assigned += Number(tx.amount || 0);
    }
    return sum + Math.max(0, Math.min(available, assigned));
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
  for (const t of data.transfers.filter(t => hasOverspendMarker(t.notes, expenseId))) {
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
  for (const t of (data.savingsTransactions || []).filter(t => hasOverspendMarker(t.notes, expenseId))) {
    out.push({ kind: 'savings_goal', amount: Math.abs(Number(t.amount)), goalId: t.savings_goal_id });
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

export function goalAllocationsInAccount(data: FinancialData, accountId: string) {
  return data.savings.map(goal => {
    const used = data.expenses.filter(e => e.goalId === goal.id).reduce((s,e)=>s+Number(e.amount||0),0);
    const available = Math.max(0, Number(goal.current||0)-used);
    let allocated = 0;
    if (goal.kept_account_id) allocated = goal.kept_account_id === accountId ? available : 0;
    else {
      for (const tx of data.savingsTransactions || []) {
        if (tx.savings_goal_id !== goal.id) continue;
        if ((tx.destination_account_id || tx.account_id) === accountId) allocated += Number(tx.amount||0);
      }
      allocated = Math.max(0, Math.min(available, allocated));
    }
    return { goal, allocated: round2(allocated), available: round2(available) };
  }).filter(item => item.allocated > 0);
}

export function projectedAccountBalance(data: FinancialData, accountId: string, openingBalance: number, openingBalanceDate: string) {
  const projected = { ...data, accounts: data.accounts.map(a => a.id === accountId ? { ...a, openingBalance, openingBalanceDate } : a) };
  return round2(getAccountBalances(projected).get(accountId) || 0);
}
