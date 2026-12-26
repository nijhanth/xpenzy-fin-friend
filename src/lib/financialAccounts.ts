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
