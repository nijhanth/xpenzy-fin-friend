import type { FinancialAccount, FinancialData } from '@/types/financial';

export const getDefaultAccountId = (accounts: FinancialAccount[] | null | undefined) =>
  (Array.isArray(accounts) ? accounts : []).find(account => account?.isActive && account?.isDefault)?.id ?? null;

export const getAccountBalances = (
  data: Pick<FinancialData, 'accounts' | 'income' | 'expenses' | 'savingsTransactions' | 'investmentTransactions' | 'investmentAssetEvents' | 'transfers' | 'lendBorrowEntries' | 'lendBorrowPayments'>,
) => {
  const balances = new Map(data.accounts.map(account => [account.id, Number(account.openingBalance || 0)]));
  const accountsById = new Map(data.accounts.map(account => [account.id, account]));
  const applyTransaction = (accountId: string | null | undefined, amount: number, date: string) => {
    const account = accountId ? accountsById.get(accountId) : undefined;
    if (account && date >= account.openingBalanceDate) {
      balances.set(account.id, (balances.get(account.id) || 0) + amount);
    }
  };

  data.income.forEach(entry => applyTransaction(entry.accountId, Number(entry.amount || 0), entry.date));
  data.expenses.forEach(entry => applyTransaction(entry.accountId, -Number(entry.amount || 0), entry.date));
  // New-model savings rows name a destination account: the goal is an
  // allocation inside accounts, so the row itself moves no balance
  // (an account transfer row moves money between accounts). Legacy
  // rows have no destination: account_id was the source account the
  // money left, so keep subtracting those exactly as before.
  data.savingsTransactions.forEach(entry => {
    if (!entry.destination_account_id) applyTransaction(entry.account_id, -Number(entry.amount || 0), entry.date);
  });
  data.investmentTransactions.forEach(entry => {
    const proceeds = entry.notes?.match(/Manual redemption: proceeds=([0-9.]+)/)?.[1];
    applyTransaction(entry.account_id, proceeds ? Number(proceeds) : -Number(entry.amount || 0), entry.date);
  });
  (data.investmentAssetEvents || []).forEach(entry => {
    if (!entry.account_id || entry.event_type === 'valuation') return;
    const amount = entry.event_type === 'opening' || entry.event_type === 'dividend'
      ? Number(entry.total_value || 0)
      : (Number(entry.quantity || 0) * Number(entry.unit_price || 0))
        + (entry.event_type === 'purchase' ? Number(entry.fees || 0) + Number(entry.taxes || 0) : -Number(entry.fees || 0) - Number(entry.taxes || 0));
    applyTransaction(entry.account_id, entry.event_type === 'sale' || entry.event_type === 'dividend' ? amount : -amount, entry.date);
  });
  (data.lendBorrowEntries || []).forEach(entry => {
    applyTransaction(entry.account_id, entry.direction === 'lend' ? -Number(entry.principal || 0) : Number(entry.principal || 0), entry.entry_date);
  });
  const lendDirection = new Map((data.lendBorrowEntries || []).map(e => [e.id, e.direction]));
  (data.lendBorrowPayments || []).forEach(payment => {
    const direction = lendDirection.get(payment.entry_id);
    if (direction) applyTransaction(payment.account_id, direction === 'lend' ? Number(payment.amount || 0) : -Number(payment.amount || 0), payment.payment_date);
  });
  data.transfers.forEach(transfer => {
    applyTransaction(transfer.from_account_id, -Number(transfer.amount || 0), transfer.date);
    applyTransaction(transfer.to_account_id, Number(transfer.amount || 0), transfer.date);
  });

  return balances;
};

export type AccountBalanceMode = 'current' | 'beforeEntries';

const round2 = (amount: number) => Math.round((Number(amount) || 0) * 100) / 100;

/**
 * Resolve what the user typed in Edit account into the stored
 * start-of-day opening/restart baseline.
 *
 * - beforeEntries: typed amount is the balance before entries dated
 *   on/after the balance date, so it is stored as-is and those entries
 *   still add/deduct.
 * - current: typed amount is the balance now, after those entries.
 *   Store typed - entryNet as the baseline, so applying the same
 *   entries (nothing deleted) lands exactly on the typed amount.
 *   Example: typed ₹25,140 with today's transfers netting -₹6,000
 *   stores a ₹31,140 baseline and tracked balance ₹25,140.
 */
export function resolveAccountBalanceInput(
  data: Parameters<typeof getAccountBalances>[0],
  accountId: string,
  enteredAmount: number,
  balanceDate: string,
  mode: AccountBalanceMode,
) {
  const entered = round2(enteredAmount);
  const projected = {
    ...data,
    accounts: data.accounts.map(account => account.id === accountId
      ? { ...account, openingBalance: 0, openingBalanceDate: balanceDate }
      : account),
  };
  const entryNet = round2(getAccountBalances(projected).get(accountId) || 0);
  const openingBalance = mode === 'current' ? round2(entered - entryNet) : entered;
  const trackedBalance = mode === 'current' ? entered : round2(entered + entryNet);
  return { enteredAmount: entered, entryNet, openingBalance, trackedBalance };
}

export interface OpeningCutoffAccount { id: string; openingBalanceDate?: string; isActive?: boolean }

/**
 * Old-history rule (one definition everywhere): an entry dated before
 * its linked account's opening-balance date is already inside that
 * opening balance, so it must not move today's bank, month flow or
 * budget again. Unmapped entries use the earliest account opening as
 * cutoff (pre-account history, e.g. statement import). No accounts =
 * nothing is old history (legacy flow unchanged). Opening date itself
 * counts (balance is start-of-day).
 */
export function isPreOpeningHistory(
  accounts: OpeningCutoffAccount[] | undefined,
  accountId: string | null | undefined,
  date: string | undefined,
): boolean {
  if (!accounts?.length || !date) return false;
  const key = String(date).slice(0, 10);
  const linked = accountId ? accounts.find(a => a.id === accountId) : undefined;
  const cutoff = linked?.openingBalanceDate
    || accounts.map(a => a.openingBalanceDate).filter(Boolean).sort()[0];
  return Boolean(cutoff && key < String(cutoff).slice(0, 10));
}
