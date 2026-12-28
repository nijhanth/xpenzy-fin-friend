import React, { createContext, useContext, useState, ReactNode } from 'react';
import { FinancialData, IncomeEntry, ExpenseEntry, OverspendAllocation, SavingsGoal, InvestmentEntry, InvestmentAssetDetails, InvestmentAssetEvent, BudgetCategory, SavingsTransaction, InvestmentTransaction, FinancialAccount, AccountTransfer } from '@/types/financial';
import { incomeService, expenseService, savingsService, investmentService, investmentAssetDetailsService, investmentAssetEventService, budgetService, investmentTransactionService, savingsTransactionService, financialAccountService, accountTransferService, lendBorrowService, database, currentUserId } from '@/lib/database';
import { getOnline, getConnectivityState, subscribeOnline, isNetworkError, markOnline } from '@/lib/connectivity';
import { enqueueOp, loadQueue, loadQueueForUser, updateOp, markOpUncertain, loadIdMap, rememberIdMapping, rewriteRefs, newClientId, tempIdFor, isTempId, discardOp, editOpPayload, clearOpError, runOfflineSyncPass, describeOfflineOp, plainSyncError, type OfflineEntity, type OfflineOp } from '@/lib/offlineQueue';
import { loadCachedNotes, saveCachedNotes } from '@/lib/notesCache';
import { currentStoredUserId, financeCacheKey } from '@/lib/userIsolation';
import { callIdempotentRpc } from '@/lib/idempotentRpc';
import { plainSaveError } from '@/lib/plainError';
import { describeLoadError, recordLoadDiagnostic, markCacheFresh, cacheAgeMs, shouldToastLoadFailure, isAuthLoadError, type LoadFailure } from '@/lib/loadDiagnostics';
import { suspiciousEmptyKeys, mergeLoadedCollections, keepRowsIfEmptyRefresh, guardCachePersist, financialLoadStateAfterAttempt, type FinancialLoadState } from '@/lib/financialLoadGuard';
import { calculateInvestmentAssetMetrics } from '@/lib/investmentCalculations';
import { appendLocalAccountHistory, diffAccountEvents, linkedAccountEntryCount, removeLocalAccountHistory } from '@/lib/accountHistory';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { PlanLimitDialogHost, planLimitHeadline, showPlanLimitReached } from '@/components/subscriptions/PlanLimitDialog';
import { allocationsForExpense, expenseAvailableBalance, goalAllocationPortions, hasOverspendMarker, overspendMarker } from '@/lib/overspend';
import { PAID_PLANS_NOT_OPEN, READ_ONLY_INVESTMENTS_COPY, READ_ONLY_SAVINGS_COPY, istMonthKey, istMonthRange, nextIstMonthStartLabel, pendingCreateCount } from '@/lib/planLimits';

interface FinancialContextType {
  data: FinancialData;
  isLoading: boolean;
  loadState: FinancialLoadState;
  hasCompleteSnapshot: boolean;
  isRefreshingData: boolean;
  retryLoad: () => void;
  accountFeaturesAvailable: boolean;
  resetFinancialData: () => void;
  refreshAccounts: () => Promise<void>;
  refreshLendBorrow: () => Promise<void>;
  addAccount: (account: Omit<FinancialAccount, 'id'>) => Promise<FinancialAccount | undefined>;
  updateAccount: (id: string, account: Omit<FinancialAccount, 'id'>, options?: { reason?: string | null }) => Promise<void>;
  /** Archive when entries are linked; hard-delete only when none are. */
  deleteAccount: (id: string, reason?: string | null) => Promise<'archived' | 'deleted'>;
  setDefaultAccount: (id: string | null) => Promise<void>;
  addAccountTransfer: (transfer: Omit<AccountTransfer, 'id'>) => Promise<void>;
  deleteAccountTransfer: (id: string) => Promise<void>;
  refreshBudgets: () => Promise<void>;
  refreshExpenses: () => Promise<void>;
  refreshIncome: () => Promise<void>;
  refreshSavings: () => Promise<void>;
  refreshSavingsTransactions: () => Promise<void>;
  refreshInvestmentTransactions: () => Promise<void>;
  addIncome: (income: Omit<IncomeEntry, 'id'>) => Promise<boolean>;
  addExpense: (expense: Omit<ExpenseEntry, 'id'>) => Promise<ExpenseEntry | undefined> | void;
  getMonthlyExpenseLimitReached: () => Promise<number | null>;
  getActiveSavingsGoalLimitReached: () => Promise<number | null>;
  getSavingsGoalLimit: () => Promise<number | null>;
  getInvestmentLimit: () => Promise<number | null>;
  addSavingsGoal: (savings: Omit<SavingsGoal, 'id'>) => Promise<boolean | SavingsGoal>;
  addInvestment: (investment: Omit<InvestmentEntry, 'id'>, showToast?: boolean) => Promise<InvestmentEntry | undefined>;
  addInvestmentAssetDetails: (details: Omit<InvestmentAssetDetails, 'user_id'>) => Promise<boolean>;
  updateInvestmentAssetDetails: (investmentId: string, fields: Partial<Omit<InvestmentAssetDetails, 'investment_id' | 'user_id'>>) => Promise<boolean>;
  addInvestmentAssetEvent: (event: Omit<InvestmentAssetEvent, 'id' | 'user_id' | 'created_at'>, operationId?: string) => Promise<boolean>;
  updateInvestmentAssetEvent: (eventId: string, event: Omit<InvestmentAssetEvent, 'id' | 'user_id' | 'created_at'>) => Promise<boolean>;
  deleteInvestmentAssetEvent: (eventId: string) => Promise<boolean>;
  withdrawFromInvestment: (investmentId: string, proceeds: number, date: string, accountId?: string | null, investedAmount?: number | null) => Promise<number | undefined>;
  addInvestmentTransaction: (transaction: Omit<InvestmentTransaction, 'id'>, showToast?: boolean) => Promise<void>;
  updateInvestmentTransaction: (id: string, transaction: Partial<InvestmentTransaction>, showToast?: boolean) => Promise<boolean>;
  deleteInvestmentTransaction: (id: string) => Promise<void>;
  getInvestmentTransactions: (investmentId: string) => InvestmentTransaction[];
  addSavingsTransaction: (transaction: Omit<SavingsTransaction, 'id'>) => Promise<boolean>;
  allocateExistingSavingsBalance: (goalId: string, amount: number, date: string, destinationAccountId?: string | null) => Promise<boolean>;
  withdrawFromSavingsGoal: (goalId: string, amount: number, date: string, notes?: string, accountId?: string | null) => Promise<boolean>;
  adjustSavingsGoalForAccountBalance: (goalId: string, amount: number, date: string, accountId: string) => Promise<string | false>;
  moveSavingsGoalAllocation: (goalId: string, amount: number, date: string, fromAccountId: string, toAccountId: string) => Promise<string[] | false>;
  updateSavingsTransaction: (id: string, transaction: Partial<SavingsTransaction>, showToast?: boolean) => Promise<boolean>;
  deleteSavingsTransaction: (id: string) => Promise<void>;
  getSavingsTransactions: (savingsGoalId: string) => SavingsTransaction[];
  addBudget: (budget: Omit<BudgetCategory, 'id'>) => Promise<BudgetCategory | undefined>;
  updateSavingsGoal: (id: string, current: number) => void;
  updateInvestment: (id: string, current: number) => void;
  addMoneyToInvestment: (investmentId: string, amount: number, date: string) => void;
  updateIncome: (id: string, income: Partial<Omit<IncomeEntry, 'id'>>) => void;
  updateExpense: (id: string, expense: Partial<Omit<ExpenseEntry, 'id'>>) => Promise<boolean>;
  updateSavings: (id: string, savings: Partial<Omit<SavingsGoal, 'id'>>) => Promise<boolean>;
  updateInvestmentEntry: (id: string, investment: Partial<Omit<InvestmentEntry, 'id'>>, showToast?: boolean) => Promise<boolean>;
  updateBudget: (id: string, budget: Partial<Omit<BudgetCategory, 'id'>>) => Promise<boolean>;
  deleteIncome: (id: string) => Promise<boolean>;
  deleteExpense: (id: string) => Promise<boolean>;
  deleteSavings: (id: string) => Promise<boolean>;
  deleteInvestment: (id: string) => Promise<boolean>;
  deleteBudget: (id: string) => Promise<boolean>;
  markGoalCompleted: (id: string) => Promise<void>;
  restoreGoal: (id: string) => Promise<void>;
  /** Pending sync list actions (banner tap). Retry one op or all. */
  retryPendingSync: (opId?: string) => void;
  /** Edit a queued op's fields; optimistic row follows. */
  editPendingSync: (opId: string, patch: Record<string, unknown>) => boolean;
  /** Discard a queued op (+ linked dependents), reverting local rows.
   *  Returns how many queued changes were removed (0 = sync running). */
  discardPendingSync: (opId: string) => Promise<number>;
}

const FinancialContext = createContext<FinancialContextType | undefined>(undefined);

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return 'Unexpected database error.';
};

const getMonthlyLimitReached = (error: unknown) => {
  const match = getErrorMessage(error).match(/monthly\s+(expenses|income)\s+limit reached\s*\((\d+)\s+records?\)/i);
  if (!match) return null;
  return {
    feature: match[1].toLowerCase() === 'expenses' ? 'expense' : 'income entry',
    limit: Number(match[2]),
  };
};

const getSavingsGoalLimitReached = (error: unknown) => {
  const match = getErrorMessage(error).match(/active savings goals limit reached\s*\((\d+)\s+records?\)/i);
  return match ? Number(match[1]) : null;
};

const isRestrictedSavingsGoalError = (error: unknown) =>
  /savings goal is read-only on your current plan|transaction history for a restricted savings goal is read-only/i.test(getErrorMessage(error));

const getInvestmentLimitReached = (error: unknown) => {
  const match = getErrorMessage(error).match(/investment limit reached\s*\((\d+)\s+records?\)/i);
  return match ? Number(match[1]) : null;
};

const isRestrictedInvestmentError = (error: unknown) =>
  /investment is read-only on your current plan|transaction history for a restricted investment is read-only/i.test(getErrorMessage(error));

const showMonthlyLimitReached = (feature: string, limit: number) => {
  showPlanLimitReached({ feature: feature === 'income entry' ? 'income' : 'expenses', limit });
};

// Last plan limits learned while online, cached so an OFFLINE save can
// warn "this may not sync, your plan looks full" at save time instead of
// silently queueing a change the server will reject later. The server
// trigger stays authoritative; this cache only drives the warning.
const planLimitCacheKey = () => `xpenzy-plan-limits-cache:${currentStoredUserId() ?? 'signed-out'}`;
type CachedPlanLimits = Partial<Record<'expenses' | 'income' | 'savingsGoals' | 'investments', number>>;
const cachePlanLimit = (key: keyof CachedPlanLimits, limit: number | null) => {
  try {
    const current = JSON.parse(localStorage.getItem(planLimitCacheKey()) || '{}') as CachedPlanLimits;
    if (limit === null) delete current[key]; else current[key] = limit;
    localStorage.setItem(planLimitCacheKey(), JSON.stringify(current));
  } catch { /* ignore */ }
};
const readCachedPlanLimits = (): CachedPlanLimits => {
  try {
    const parsed = JSON.parse(localStorage.getItem(planLimitCacheKey()) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
};

// Server count + pending offline creates the server has not seen yet,
// so a queued entry already uses its plan slot. A queued create whose
// client id is already on the server (uncertain sync that landed) is
// in the server count and must not be counted twice.
const countWithPending = async (
  table: 'expense_entries' | 'savings_goals' | 'investment_entries',
  entity: OfflineEntity,
  userId: string,
  serverCount: number,
  options: { monthly?: boolean; activeOnly?: boolean } = {},
): Promise<number> => {
  const ops = loadQueueForUser(userId);
  const ids = ops
    .filter((op) => op.entity === entity && op.action === 'create' && op.clientId)
    .map((op) => op.clientId as string);
  let existingIds = new Set<string>();
  if (ids.length) {
    const { data: existing } = await supabase.from(table).select('id').in('id', ids);
    existingIds = new Set((existing ?? []).map((row) => row.id));
  }
  return serverCount + pendingCreateCount(ops, entity, { ...options, existingIds });
};

// Limit checks are several Supabase round trips with no built-in timeout.
// If one hangs (network/auth lock), every caller awaiting it stalls forever
// — e.g. the AI chat never showed its confirmation card and isLoading stuck.
// Cap the wait: on timeout treat as "no limit reached"; the database
// trigger remains authoritative when the record is actually saved.
const withLimitTimeout = (check: Promise<number | null>): Promise<number | null> =>
  Promise.race([
    check,
    new Promise<null>((resolve) => { setTimeout(() => resolve(null), 6000); }),
  ]);

const getMonthlyExpenseLimitReached = (): Promise<number | null> =>
  withLimitTimeout(getMonthlyExpenseLimitReachedUnchecked());

const getMonthlyExpenseLimitReachedUnchecked = async (): Promise<number | null> => {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) return null;

  const [{ data: subscription, error: subscriptionError }, { data: features, error: featuresError }] = await Promise.all([
    supabase
      .from('user_subscriptions')
      .select('plan')
      .eq('user_id', authData.user.id)
      .maybeSingle(),
    supabase
      .from('subscription_features')
      .select('feature_key')
      .eq('is_active', true)
      .in('feature_key', ['expenses', 'transaction-tracking'])
      .order('sort_order')
      .order('name'),
  ]);

  if (subscriptionError) throw subscriptionError;
  if (featuresError) throw featuresError;

  const plan = subscription?.plan ?? 'free';
  const featureKey = features?.[0]?.feature_key;
  if (!featureKey) return null;

  const { data: assignment, error: assignmentError } = await supabase
    .from('subscription_plan_features')
    .select('is_enabled, is_included, counting_method, monthly_limit, is_unlimited')
    .eq('plan', plan)
    .eq('feature_key', featureKey)
    .maybeSingle();

  if (assignmentError) throw assignmentError;
  const isEnabled = assignment?.is_enabled ?? assignment?.is_included ?? false;
  const limit = assignment?.monthly_limit;
  if (!isEnabled || assignment?.counting_method !== 'monthly' || assignment.is_unlimited || limit === null || limit === undefined) {
    cachePlanLimit('expenses', null);
    return null;
  }
  cachePlanLimit('expenses', limit);

  const { startIso: monthStart, endIso: monthEnd } = istMonthRange();
  const { count, error: countError } = await supabase
    .from('expense_entries')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', authData.user.id)
    .gte('created_at', monthStart)
    .lt('created_at', monthEnd);

  if (countError) throw countError;
  const used = await countWithPending('expense_entries', 'expense', authData.user.id, count ?? 0, { monthly: true });
  return used >= limit ? limit : null;
};

const getActiveSavingsGoalLimitReached = (): Promise<number | null> =>
  withLimitTimeout(getActiveSavingsGoalLimitReachedUnchecked());

const getActiveSavingsGoalLimitReachedUnchecked = async (): Promise<number | null> => {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) return null;

  const [{ data: subscription, error: subscriptionError }, { data: override, error: overrideError }] = await Promise.all([
    supabase.from('user_subscriptions').select('plan').eq('user_id', authData.user.id).maybeSingle(),
    supabase.from('user_feature_overrides').select('is_enabled,record_limit,is_unlimited')
      .eq('user_id', authData.user.id).eq('feature_key', 'savings-goals').maybeSingle(),
  ]);
  if (subscriptionError) throw subscriptionError;
  if (overrideError) throw overrideError;

  const { data: assignment, error: assignmentError } = await supabase.from('subscription_plan_features')
    .select('is_enabled,is_included,counting_method,record_limit,is_unlimited')
    .eq('plan', subscription?.plan ?? 'free').eq('feature_key', 'savings-goals').maybeSingle();
  if (assignmentError) throw assignmentError;

  const enabled = override?.is_enabled ?? assignment?.is_enabled ?? assignment?.is_included ?? false;
  if (!enabled) { cachePlanLimit('savingsGoals', 0); return 0; }
  const unlimited = override?.is_unlimited ?? assignment?.is_unlimited ?? false;
  const limit = override?.record_limit ?? assignment?.record_limit ?? null;
  if (assignment?.counting_method !== 'active' || unlimited || limit === null) {
    cachePlanLimit('savingsGoals', null);
    return null;
  }
  cachePlanLimit('savingsGoals', limit);

  const { count, error: countError } = await supabase.from('savings_goals')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', authData.user.id)
    .eq('status', 'active');
  if (countError) throw countError;
  const used = await countWithPending('savings_goals', 'savingsGoal', authData.user.id, count ?? 0, { activeOnly: true });
  return used >= limit ? limit : null;
};

const getSavingsGoalLimit = async (): Promise<number | null> => {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) return null;

  const [{ data: subscription, error: subscriptionError }, { data: override, error: overrideError }] = await Promise.all([
    supabase.from('user_subscriptions').select('plan').eq('user_id', authData.user.id).maybeSingle(),
    supabase.from('user_feature_overrides').select('is_enabled,record_limit,is_unlimited')
      .eq('user_id', authData.user.id).eq('feature_key', 'savings-goals').maybeSingle(),
  ]);
  if (subscriptionError) throw subscriptionError;
  if (overrideError) throw overrideError;
  const { data: assignment, error: assignmentError } = await supabase.from('subscription_plan_features')
    .select('is_enabled,is_included,counting_method,record_limit,is_unlimited')
    .eq('plan', subscription?.plan ?? 'free').eq('feature_key', 'savings-goals').maybeSingle();
  if (assignmentError) throw assignmentError;

  const enabled = override?.is_enabled ?? assignment?.is_enabled ?? assignment?.is_included ?? false;
  if (!enabled) { cachePlanLimit('savingsGoals', 0); return 0; }
  const unlimited = override?.is_unlimited ?? assignment?.is_unlimited ?? false;
  const limit = override?.record_limit ?? assignment?.record_limit ?? null;
  const effective = assignment?.counting_method !== 'active' || unlimited || limit === null ? null : limit;
  cachePlanLimit('savingsGoals', effective);
  return effective;
};

const getInvestmentLimit = async (): Promise<number | null> => {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) return null;

  const [{ data: subscription, error: subscriptionError }, { data: override, error: overrideError }] = await Promise.all([
    supabase.from('user_subscriptions').select('plan').eq('user_id', authData.user.id).maybeSingle(),
    supabase.from('user_feature_overrides').select('is_enabled,record_limit,is_unlimited')
      .eq('user_id', authData.user.id).eq('feature_key', 'investment-tracking').maybeSingle(),
  ]);
  if (subscriptionError) throw subscriptionError;
  if (overrideError) throw overrideError;
  const { data: assignment, error: assignmentError } = await supabase.from('subscription_plan_features')
    .select('is_enabled,is_included,counting_method,record_limit,is_unlimited')
    .eq('plan', subscription?.plan ?? 'free').eq('feature_key', 'investment-tracking').maybeSingle();
  if (assignmentError) throw assignmentError;

  const enabled = override?.is_enabled ?? assignment?.is_enabled ?? assignment?.is_included ?? false;
  if (!enabled) { cachePlanLimit('investments', 0); return 0; }
  const unlimited = override?.is_unlimited ?? assignment?.is_unlimited ?? false;
  const limit = override?.record_limit ?? assignment?.record_limit ?? null;
  const effective = !['active', 'total'].includes(assignment?.counting_method ?? '') || unlimited || limit === null
    ? null
    : limit;
  cachePlanLimit('investments', effective);
  return effective;
};

const getInvestmentLimitReachedForUser = async (): Promise<number | null> => {
  const limit = await getInvestmentLimit();
  if (limit === null) return null;

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) return null;
  const { count, error: countError } = await supabase.from('investment_entries')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', authData.user.id);
  if (countError) throw countError;
  const used = await countWithPending('investment_entries', 'investment', authData.user.id, count ?? 0);
  return used >= limit ? limit : null;
};

export const useFinancial = () => {
  const context = useContext(FinancialContext);
  if (!context) {
    throw new Error('useFinancial must be used within a FinancialProvider');
  }
  return context;
};

// The offline finance cache is per account: only the signed-in user's
// own cache may be shown. The old single unscoped key let the next
// user on a shared phone see the previous user's balances, so it is
// deleted unread (its owner is unknown) rather than migrated.
const EMPTY_FINANCIAL_DATA: FinancialData = {
  income: [], expenses: [], savings: [], investments: [],
  investmentTransactions: [], investmentAssetDetails: [], investmentAssetEvents: [],
  savingsTransactions: [], budgets: [], accounts: [], transfers: [], lendBorrowEntries: [], lendBorrowPayments: [],
};
// Shape-checked: a corrupt/old cache (non-array fields) must fall back to
// empty lists, never crash a page render into a white screen.
const loadOfflineCache = (
  userId: string | null | undefined = currentStoredUserId(),
): FinancialData | null => {
  try { localStorage.removeItem('xpenzy-offline-financial-data'); } catch { /* ignore */ }
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(financeCacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Record<keyof FinancialData, unknown>> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const list = (value: unknown) => (Array.isArray(value) ? value : []);
    return {
      income: list(parsed.income), expenses: list(parsed.expenses),
      savings: list(parsed.savings), investments: list(parsed.investments),
      investmentTransactions: list(parsed.investmentTransactions),
      investmentAssetDetails: list(parsed.investmentAssetDetails),
      investmentAssetEvents: list(parsed.investmentAssetEvents),
      savingsTransactions: list(parsed.savingsTransactions),
      budgets: list(parsed.budgets), accounts: list(parsed.accounts),
      transfers: list(parsed.transfers),
      lendBorrowEntries: list(parsed.lendBorrowEntries),
      lendBorrowPayments: list(parsed.lendBorrowPayments),
    } as FinancialData;
  } catch { return null; }
};
// Completeness is stored beside the cache, per owner. A bare cache
// object cannot prove every collection was loaded: the partial-load
// screenshot had expenses but empty income/savings/investments/budgets.
// Only a load that verified every collection (or an explicit reset)
// may set this marker; legacy caches without it are treated as
// unverified and stay behind the loading gate until a full load lands.
const financeCacheCompleteKey = (userId: string) => `${financeCacheKey(userId)}:complete`;
const hasCompleteOfflineCache = (userId: string | null | undefined): boolean => {
  if (!userId) return false;
  try {
    const parsed = JSON.parse(localStorage.getItem(financeCacheCompleteKey(userId)) || 'null');
    return parsed?.complete === true && parsed?.ownerId === userId;
  } catch { return false; }
};
const markOfflineCacheComplete = (userId: string) => {
  try {
    localStorage.setItem(financeCacheCompleteKey(userId), JSON.stringify({
      complete: true, ownerId: userId, savedAt: Date.now(),
    }));
  } catch { /* storage unavailable */ }
};
const hasCachedAuthSession = (): boolean => {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token') && localStorage.getItem(key)) return true;
    }
  } catch { /* ignore */ }
  return false;
};


const ENTITY_COLLECTION: Partial<Record<OfflineEntity, keyof FinancialData>> = {
  expense: 'expenses', income: 'income', account: 'accounts', transfer: 'transfers',
  budget: 'budgets', savingsGoal: 'savings', savingsTransaction: 'savingsTransactions',
  investment: 'investments', investmentTransaction: 'investmentTransactions',
  investmentAssetDetails: 'investmentAssetDetails', investmentAssetEvent: 'investmentAssetEvents',
};

// Re-apply still-queued ops on top of freshly loaded server data, so an
// online reload racing the sync never wipes offline saves from the UI.
const applyQueueToData = (
  server: FinancialData,
  userId: string | null | undefined = currentStoredUserId(),
): FinancialData => {
  let next = server;
  const map = loadIdMap();
  // Owner only: another account's queued rows never appear in this
  // account's lists or totals.
  for (const op of loadQueueForUser(userId)) {
    const key = ENTITY_COLLECTION[op.entity];
    if (!key) continue;
    const list = [...(next[key] as any[])];
    if (op.action === 'create' && op.tempId) {
      const serverId = op.clientId;
      if (!list.some((item) => item.id === op.tempId || item.id === serverId)) {
        list.unshift({ ...rewriteRefs(op.payload || {}, map), id: op.tempId });
      }
    } else if (op.action === 'update' && op.targetId) {
      const target = map[op.targetId] ?? op.targetId;
      const index = list.findIndex((item) => item.id === target || item.id === op.targetId);
      if (index >= 0) list[index] = { ...list[index], ...rewriteRefs(op.payload || {}, map) };
    } else if (op.action === 'rpc' && !op.uncertain && op.payload) {
      // Withdrawal queued offline (never sent): keep the optimistic
      // balance after a server reload. Uncertain ops are skipped: the
      // server data may already include them.
      const payload = rewriteRefs(op.payload, map) as Record<string, any>;
      if (op.entity === 'savingsGoal' && payload.goal_id && op.meta?.kind === 'add_savings_money') {
        const tempTransactionId = `temp-savings-add-${op.operationId ?? op.opId}`;
        if (!next.savingsTransactions.some((t: any) => t.id === tempTransactionId)) {
          const transfer = payload.from_account_id && payload.destination_account_id && payload.from_account_id !== payload.destination_account_id
            ? [{ id: `temp-savings-transfer-${op.operationId ?? op.opId}`, from_account_id: payload.from_account_id, to_account_id: payload.destination_account_id, savings_goal_id: null, amount: Number(payload.add_amount || 0), date: payload.add_date, notes: 'Transfer for savings goal' }]
            : [];
          next = {
            ...next,
            savings: next.savings.map((g: any) => g.id === payload.goal_id
              ? { ...g, current: Number(g.current || 0) + Number(payload.add_amount || 0), kept_account_id: payload.destination_account_id } : g),
            savingsTransactions: [{
              id: tempTransactionId, savings_goal_id: payload.goal_id,
              amount: Number(payload.add_amount || 0), date: payload.add_date,
              notes: payload.add_notes || 'Added to savings goal',
              account_id: payload.destination_account_id,
              from_account_id: payload.from_account_id ?? null,
              destination_account_id: payload.destination_account_id,
              linked_note_id: payload.linked_note_id ?? null,
            }, ...next.savingsTransactions],
            transfers: [...transfer, ...next.transfers],
          };
        }
      } else if (op.entity === 'savingsGoal' && payload.goal_id && op.meta?.kind === 'assign_existing_savings') {
        const tempTransactionId = `temp-savings-assign-${op.operationId ?? op.opId}`;
        if (!next.savingsTransactions.some((t: any) => t.id === tempTransactionId)) {
          const delta = Number(op.meta?.allocationDelta || 0);
          next = {
            ...next,
            savings: next.savings.map((g: any) => g.id === payload.goal_id
              ? { ...g, current: Number(g.current || 0) + delta, kept_account_id: payload.destination_account_id } : g),
            savingsTransactions: delta ? [{
              id: tempTransactionId, savings_goal_id: payload.goal_id, amount: delta,
              date: payload.assign_date,
              notes: `Existing balance allocation: set goal to ${payload.assigned_amount}`,
              account_id: payload.destination_account_id,
              destination_account_id: payload.destination_account_id,
            }, ...next.savingsTransactions] : next.savingsTransactions,
          };
        }
      } else if (op.entity === 'savingsGoal' && payload.goal_id) {
        // Goal down AND a negative transaction into the destination
        // account, so account balance and net savings added (hence
        // Home cash left) already reflect the queued withdrawal.
        // Legacy queued ops have no destination: goal-only, as before.
        const tempTransactionId = `temp-withdrawal-${op.operationId ?? op.opId}`;
        // Cache reopen already carries the optimistic row + reduced
        // goal; only apply on top of server data that lacks both.
        if (!next.savingsTransactions.some((t: any) => t.id === tempTransactionId)) {
          next = {
            ...next,
            savings: next.savings.map((g: any) => g.id === payload.goal_id
              ? { ...g, current: Math.max(0, Number(g.current || 0) - Number(payload.withdrawal_amount || 0)) } : g),
            savingsTransactions: [{
              id: tempTransactionId,
              savings_goal_id: payload.goal_id,
              amount: -Number(payload.withdrawal_amount || 0),
              date: payload.withdrawal_date,
              notes: payload.withdrawal_notes || 'Withdrawal to account',
              account_id: payload.destination_account_id ?? null,
              from_account_id: (op.meta as any)?.keptAccountId ?? null,
              destination_account_id: payload.destination_account_id ?? null,
            }, ...next.savingsTransactions],
            transfers: (op.meta as any)?.keptAccountId && payload.destination_account_id && (op.meta as any).keptAccountId !== payload.destination_account_id
              ? [{ id: `temp-withdrawal-transfer-${op.operationId ?? op.opId}`, from_account_id: (op.meta as any).keptAccountId, to_account_id: payload.destination_account_id, savings_goal_id: null, amount: Number(payload.withdrawal_amount || 0), date: payload.withdrawal_date, notes: 'Savings goal withdrawal transfer' }, ...next.transfers]
              : next.transfers,
          };
        }
      } else if (op.entity === 'account' && 'accountId' in payload) {
        // Queued set-default (e.g. after deleting the old default
        // offline): keep the optimistic default across a reload.
        next = { ...next, accounts: next.accounts.map((a: any) => ({ ...a, isDefault: a.id === payload.accountId })) };
      } else if (op.entity === 'investment' && payload.target_investment_id) {
        const investedPart = Number((op.meta as any)?.investedPart ?? payload.invested_amount ?? 0);
        next = { ...next, investments: next.investments.map((i: any) => i.id === payload.target_investment_id
          ? { ...i, invested: Math.max(0, Number(i.invested || 0) - investedPart), current: Math.max(0, Number(i.current || 0) - Number(payload.proceeds_amount || 0)) } : i) };
      }
      continue;
    } else if (op.action === 'delete' && op.targetId) {
      const target = map[op.targetId] ?? op.targetId;
      next = { ...next, [key]: list.filter((item) => item.id !== target && item.id !== op.targetId) };
      continue;
    } else {
      continue;
    }
    next = { ...next, [key]: list };
  }
  return next;
};

// Before re-sending a legacy (pre-migration) withdrawal/event whose first
// attempt outcome was lost, check whether the applied row already exists.
// Only rows created at/after the attempt start count, so an older identical
// transaction is never mistaken for this operation.
const attemptWindowStart = (op: OfflineOp): string =>
  new Date((op.attemptedAt ?? op.createdAt) - 120000).toISOString();

const verifySavingsWithdrawalApplied = async (op: OfflineOp, payload: Record<string, any>): Promise<boolean> => {
  let query = supabase
    .from('savings_transactions')
    .select('id')
    .eq('savings_goal_id', payload.goal_id)
    .eq('amount', -Number(payload.withdrawal_amount))
    .eq('date', payload.withdrawal_date)
    .gte('created_at', attemptWindowStart(op));
  // New withdrawals name their destination account; an identical
  // withdrawal to a different account is not this operation.
  if (payload.destination_account_id) query = query.eq('account_id', payload.destination_account_id);
  const { data, error } = await query.limit(1);
  if (error) throw error;
  return Boolean(data?.length);
};

const verifyInvestmentWithdrawalApplied = async (op: OfflineOp, payload: Record<string, any>): Promise<number | null> => {
  const { data, error } = await supabase
    .from('investment_transactions')
    .select('id, notes')
    .eq('investment_id', payload.target_investment_id)
    .eq('date', payload.withdrawal_date)
    .like('notes', `Manual redemption: proceeds=${payload.proceeds_amount}%`)
    .gte('created_at', attemptWindowStart(op))
    .limit(1);
  if (error) throw error;
  if (!data?.length) return null;
  const match = /realized=(-?[0-9.]+)/.exec(String(data[0].notes || ''));
  return match ? Number(match[1]) : 0;
};

const verifyAssetEventApplied = async (op: OfflineOp, payload: Record<string, any>): Promise<string | null> => {
  let query = supabase
    .from('investment_asset_events')
    .select('id')
    .eq('investment_id', payload.investment_id)
    .eq('event_type', payload.event_type)
    .eq('date', payload.date)
    .gte('created_at', attemptWindowStart(op));
  if (payload.quantity != null) query = query.eq('quantity', payload.quantity);
  if (payload.unit_price != null) query = query.eq('unit_price', payload.unit_price);
  const { data, error } = await query.limit(1);
  if (error) throw error;
  return data?.[0]?.id ?? null;
};

const executeOfflineOp = async (
  op: OfflineOp,
  payload: Record<string, any>,
  meta: Record<string, any>,
  targetId?: string,
): Promise<any> => {
  const withId = op.clientId ? { ...payload, id: op.clientId } : payload;
  try {
    switch (`${op.entity}:${op.action}`) {
      case 'expense:create': return await expenseService.create(withId as any);
      case 'expense:update': return await expenseService.update(targetId!, payload as any);
      case 'expense:delete': return await expenseService.delete(targetId!);
      case 'income:create': return await incomeService.create(withId as any);
      case 'income:update': return await incomeService.update(targetId!, payload as any);
      case 'income:delete': return await incomeService.delete(targetId!);
      case 'account:create': return await financialAccountService.create(withId as any);
      case 'account:update': return await financialAccountService.update(targetId!, payload as any, { reason: meta.reason ?? null, clientEventId: meta.clientEventId ?? null });
      case 'account:delete': return await financialAccountService.deleteAccount(targetId!, { reason: meta.reason ?? null, clientEventId: meta.clientEventId ?? null });
      case 'account:rpc': return await financialAccountService.setDefault(payload.accountId ?? null, payload.clientEventId ?? null);
      case 'transfer:create': return await accountTransferService.create(withId as any);
      case 'transfer:delete': return await accountTransferService.delete(targetId!);
      case 'budget:create': return await budgetService.create(withId as any);
      case 'budget:update': return await budgetService.update(targetId!, payload as any);
      case 'budget:delete': return await budgetService.delete(targetId!);
      case 'savingsGoal:create': return await savingsService.create(withId as any);
      case 'savingsGoal:update': return await savingsService.update(targetId!, payload as any);
      case 'savingsGoal:delete': return await savingsService.delete(targetId!);
      case 'savingsGoal:rpc': {
        const { operation_id: _ignored, ...args } = payload;
        if (op.meta?.kind === 'add_savings_money' || op.meta?.kind === 'assign_existing_savings') {
          return await callIdempotentRpc(op.meta.kind, args, op.operationId ?? op.opId);
        }
        await callIdempotentRpc('withdraw_from_savings_goal', args, op.operationId ?? op.opId, {
          verifyExisting: op.meta?.fallbackAttempted
            ? async () => ((await verifySavingsWithdrawalApplied(op, args)) ? true : undefined)
            : undefined,
          onFallbackAttempt: () => updateOp(op.opId, { uncertain: true, attemptedAt: Date.now(), meta: { ...(op.meta || {}), fallbackAttempted: true } }),
        });
        return null;
      }
      case 'savingsTransaction:create': return await savingsTransactionService.create(withId as any);
      case 'savingsTransaction:update': return await savingsTransactionService.update(targetId!, payload as any);
      case 'savingsTransaction:delete': return await savingsTransactionService.delete(targetId!);
      case 'investment:create': return await investmentService.create(withId as any);
      case 'investment:update': return await investmentService.update(targetId!, payload as any);
      case 'investment:delete': {
        const { error } = await supabase.rpc('delete_investment', { target_investment_id: targetId! });
        if (error) throw error;
        return null;
      }
      case 'investment:rpc': {
        const { operation_id: _ignored, ...args } = payload;
        return await callIdempotentRpc<number>('withdraw_from_investment', args, op.operationId ?? op.opId, {
          verifyExisting: op.meta?.fallbackAttempted
            ? () => verifyInvestmentWithdrawalApplied(op, args)
            : undefined,
          onFallbackAttempt: () => updateOp(op.opId, { uncertain: true, attemptedAt: Date.now(), meta: { ...(op.meta || {}), fallbackAttempted: true } }),
        });
      }
      case 'investmentTransaction:create': return await investmentTransactionService.create(withId as any);
      case 'investmentTransaction:update': return await investmentTransactionService.update(targetId!, payload as any);
      case 'investmentTransaction:delete': return await investmentTransactionService.delete(targetId!);
      case 'investmentAssetDetails:create': return await investmentAssetDetailsService.create(payload as any);
      case 'investmentAssetDetails:update': return await investmentAssetDetailsService.update(payload.investment_id, payload.fields);
      case 'investmentAssetEvent:create': return await investmentAssetEventService.create(
        payload as any, meta.invested, meta.current, op.operationId ?? op.clientId ?? op.opId, {
          verifyExisting: op.meta?.fallbackAttempted
            ? () => verifyAssetEventApplied(op, payload)
            : undefined,
          onFallbackAttempt: () => updateOp(op.opId, { uncertain: true, attemptedAt: Date.now(), meta: { ...(op.meta || {}), fallbackAttempted: true } }),
        });
      case 'investmentAssetEvent:update': return await investmentAssetEventService.update(targetId!, payload as any, meta.invested, meta.current);
      case 'investmentAssetEvent:delete': return await investmentAssetEventService.delete(targetId!);
      case 'note:create': return await database.notes.create(withId);
      case 'note:update': return await database.notes.update(targetId!, payload);
      case 'note:delete': return await database.notes.delete(targetId!);
      case 'preference:rpc': {
        if (meta?.kind === 'clearAiMemories') {
          const uid = await currentUserId();
          const { error } = await supabase.from('ai_user_memories').delete().eq('user_id', uid!);
          if (error) throw error;
          return null;
        }
        return await database.userPreferences.upsert(payload);
      }
      case 'profile:rpc': return await database.profile.update(payload.displayName);
      default: throw new Error(`Unsupported offline operation ${op.entity}:${op.action}`);
    }
  } catch (error: any) {
    // Create already landed before an ambiguous failure: the client UUID
    // primary key proves it. Treat as synced, return the existing row.
    if (op.action === 'create' && op.clientId && error?.code === '23505') {
      const getters: Partial<Record<OfflineEntity, () => Promise<any[]>>> = {
        expense: () => expenseService.getAll(), income: () => incomeService.getAll(),
        account: () => financialAccountService.getAll(), transfer: () => accountTransferService.getAll(),
        budget: () => budgetService.getAll(), savingsGoal: () => savingsService.getAll(),
        savingsTransaction: () => savingsTransactionService.getAll(),
        investment: () => investmentService.getAll(),
        investmentTransaction: () => investmentTransactionService.getAll(),
        note: () => database.notes.getAll(),
      };
      const getter = getters[op.entity];
      if (getter) {
        const existing = (await getter()).find((item) => item.id === op.clientId);
        if (existing) return existing;
      }
      return { id: op.clientId };
    }
    // Update target already gone on the server: nothing left to sync.
    if (op.action === 'update' && error?.code === 'PGRST116') return null;
    // Delete already applied before an ambiguous failure.
    if (op.action === 'delete' && (error?.code === 'P0002' || error?.code === 'PGRST116')) return null;
    throw error;
  }
};

export const FinancialProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Which account the in-memory data belongs to. This provider never
  // unmounts across sign-out/sign-in, so without an owner the previous
  // user's rows would stay on screen (and be persisted) for the next
  // user. Seeded from the stored session so an already-signed-in
  // offline reopen still shows that user's own cache immediately.
  const [initialOwnerId] = useState<string | null>(() => currentStoredUserId());
  const [ownerId, setOwnerId] = useState<string | null>(initialOwnerId);
  const dataOwnerRef = React.useRef<string | null>(initialOwnerId);
  // Set only by an explicit reset-all-data, so the persist guard lets
  // a genuine total wipe through.
  const allowEmptyCacheRef = React.useRef(false);
  const [data, setData] = useState<FinancialData>(() =>
    applyQueueToData(loadOfflineCache(initialOwnerId) || EMPTY_FINANCIAL_DATA, initialOwnerId));
  const [hasCompleteSnapshot, setHasCompleteSnapshot] = useState<boolean>(() =>
    hasCompleteOfflineCache(initialOwnerId));
  const completeSnapshotRef = React.useRef(hasCompleteOfflineCache(initialOwnerId));
  const [loadState, setLoadState] = useState<FinancialLoadState>(() =>
    initialOwnerId ? 'loading' : 'ready');
  const [isRefreshingData, setIsRefreshingData] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // isLoading means "no complete snapshot to show yet". A refresh over
  // a verified snapshot keeps that snapshot on screen instead of
  // replacing totals with skeletons or partial slices.
  const isLoading = Boolean(ownerId) && !hasCompleteSnapshot;

  // Follow sign-in/sign-out (including another tab, revoked device and
  // sign-out-all): swap to the new owner's own cache/queue, or to
  // empty when signed out. A null session on a slow check is NOT a
  // sign-out while a stored session still exists — keep the owner.
  React.useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const nextOwnerId = session?.user?.id
        ?? (event === 'SIGNED_OUT' ? null : currentStoredUserId());
      if (nextOwnerId === dataOwnerRef.current) return;
      dataOwnerRef.current = nextOwnerId;
      setOwnerId(nextOwnerId);
      allowEmptyCacheRef.current = false;
      setData(applyQueueToData(loadOfflineCache(nextOwnerId) || EMPTY_FINANCIAL_DATA, nextOwnerId));
      completeSnapshotRef.current = hasCompleteOfflineCache(nextOwnerId);
      setHasCompleteSnapshot(completeSnapshotRef.current);
      setLoadState(nextOwnerId ? 'loading' : 'ready');
    });
    return () => subscription.unsubscribe();
  }, []);
  const { toast } = useToast();
  const dataRef = React.useRef(data);
  dataRef.current = data;
  const syncingRef = React.useRef(false);
  const loadingRef = React.useRef(false);
  const persistPreventedRef = React.useRef('');

  // Persist every local change (including optimistic offline saves) so a
  // reload offline shows exactly what the user saved. Guarded: a
  // partial-empty state (several slices wiped at once by a bad load)
  // is never written over the cache, or the wipe becomes permanent.
  React.useEffect(() => {
    // Only ever persist the signed-in owner's own data, under their
    // own key. Stale rows from a previous account (sign-out/switch
    // racing a state change) are dropped, never written anywhere.
    const owner = dataOwnerRef.current;
    if (!owner || currentStoredUserId() !== owner) return;
    // Never persist an unverified partial load. Doing so made the
    // expenses-only state the new "last saved data" on next open.
    if (!completeSnapshotRef.current) return;
    try {
      const { toPersist, preventedKeys } = guardCachePersist(
        loadOfflineCache(owner), data, allowEmptyCacheRef.current,
      );
      if (preventedKeys.length) {
        const signature = preventedKeys.join(',');
        if (persistPreventedRef.current !== signature) {
          persistPreventedRef.current = signature;
          recordLoadDiagnostic(preventedKeys.map((key) => ({
            collection: key,
            code: 'EMPTY_OVERWRITE_PREVENTED',
            message: `Partial-empty state was not saved to the offline cache; cached ${key} rows kept.`,
          })), 1, getConnectivityState());
        }
      } else {
        persistPreventedRef.current = '';
      }
      localStorage.setItem(financeCacheKey(owner), JSON.stringify(toPersist));
      markOfflineCacheComplete(owner);
      if (Object.values(data).some((list) => list.length > 0)) {
        allowEmptyCacheRef.current = false;
      }
    } catch { /* storage full */ }
  }, [data]);

  const savedOfflineToast = (label: string, warning?: string) => toast(warning
    ? {
      title: 'Saved in phone — may not sync',
      description: warning,
    }
    : {
      title: 'Saved offline',
      description: `${label} saved on this device. It will sync automatically when internet returns.`,
    });

  // Warn at offline-save time when the cached plan limit looks full or
  // nearly full, using local rows (which already include earlier queued
  // saves). The save still happens — data is never lost — but the user
  // hears now that it may not sync, and the warning rides on the queued
  // op so the Pending sync list shows it too. Monthly limits count by
  // creation time in the IST calendar month on the server; locally an
  // entry counts when its date is in the current IST month or it is a
  // pending offline create made this IST month, hence "looks full";
  // the server decides at sync time.
  const planLimitWarningFor = (entity: OfflineEntity): string | undefined => {
    const limits = readCachedPlanLimits();
    const local = dataRef.current;
    const monthKey = istMonthKey();
    const pendingTempIds = new Set(
      loadQueueForUser(currentStoredUserId())
        .filter((op) => op.action === 'create' && op.tempId && istMonthKey(new Date(op.createdAt)) === monthKey)
        .map((op) => op.tempId as string),
    );
    const thisMonth = (entry: { id: string; date?: unknown }) =>
      (typeof entry.date === 'string' && entry.date.slice(0, 7) === monthKey)
      || pendingTempIds.has(entry.id);
    const check = (limit: number | undefined, used: number, what: string, period: string) => {
      if (limit === undefined) return undefined;
      if (used + 1 > limit) {
        return `Your plan limit of ${limit} ${what}${period} looks full, so this may not sync ${period ? `until ${nextIstMonthStartLabel()}` : 'until you close or delete an item to free a slot'}. ${PAID_PLANS_NOT_OPEN} It is saved in your phone and will stay in the Pending sync list — tap the top banner to see it.`;
      }
      if (limit - used <= 2) {
        return `You are close to your plan limit of ${limit} ${what}${period}. This is saved in your phone; if the limit fills first, it will wait in the Pending sync list — tap the top banner to see it.`;
      }
      return undefined;
    };
    switch (entity) {
      case 'expense': return check(limits.expenses, local.expenses.filter((e) => thisMonth(e)).length, 'expenses', ' a month');
      case 'income': return check(limits.income, local.income.filter((e) => thisMonth(e)).length, 'income entries', ' a month');
      case 'savingsGoal': return check(limits.savingsGoals, local.savings.filter((g) => (g.status ?? 'active') === 'active').length, 'active savings goals', '');
      case 'investment': return check(limits.investments, local.investments.length, 'investments', '');
      default: return undefined;
    }
  };

  const queueCreate = <T extends Record<string, any>>(entity: OfflineEntity, payload: T, label: string): T & { id: string } => {
    const clientId = newClientId();
    const tempId = tempIdFor(clientId);
    const saveWarning = planLimitWarningFor(entity);
    enqueueOp({ entity, action: 'create', tempId, clientId, payload: payload as Record<string, unknown>, saveWarning });
    const local = { ...payload, id: tempId } as T & { id: string };
    const key = ENTITY_COLLECTION[entity];
    if (key) setData(prev => ({ ...prev, [key]: [local, ...(prev[key] as any[]).filter((item: any) => item.id !== tempId)] }));
    savedOfflineToast(label, saveWarning);
    return local;
  };

  // Row as it is before a queued update/delete: names the change in the
  // Pending sync list and lets Discard put the row back exactly.
  const snapshotRow = (entity: OfflineEntity, targetId: string): Record<string, unknown> | undefined => {
    const key = ENTITY_COLLECTION[entity];
    if (!key) return undefined;
    const row = (dataRef.current[key] as any[]).find((item: any) => item.id === targetId);
    return row ? { ...row } : undefined;
  };

  const queueUpdate = (entity: OfflineEntity, targetId: string, payload: Record<string, unknown>, label: string, meta?: Record<string, unknown>) => {
    enqueueOp({ entity, action: 'update', targetId, payload, meta, before: snapshotRow(entity, targetId) });
    const key = ENTITY_COLLECTION[entity];
    if (key) {
      setData(prev => ({
        ...prev,
        [key]: (prev[key] as any[]).map((item: any) => item.id === targetId ? { ...item, ...payload } : item),
      }));
    }
    savedOfflineToast(label);
  };

  const queueDelete = (entity: OfflineEntity, targetId: string, label: string, meta?: Record<string, unknown>) => {
    enqueueOp({ entity, action: 'delete', targetId, meta, before: snapshotRow(entity, targetId) });
    const key = ENTITY_COLLECTION[entity];
    if (key) setData(prev => ({ ...prev, [key]: (prev[key] as any[]).filter((item: any) => item.id !== targetId) }));
    savedOfflineToast(label);
  };

  const queueRpc = (
    entity: OfflineEntity,
    payload: Record<string, unknown>,
    label: string,
    meta?: Record<string, unknown>,
    operationId?: string,
    uncertain = false,
  ) => {
    enqueueOp({
      entity, action: 'rpc', payload, meta,
      operationId, opId: operationId,
      uncertain: uncertain || undefined,
      attemptedAt: uncertain ? Date.now() : undefined,
      before: entity === 'account'
        ? { defaultAccountId: dataRef.current.accounts.find((a) => a.isDefault)?.id ?? null }
        : undefined,
    });
    savedOfflineToast(label);
  };

  // Replay queued writes. Temp ids are rewritten to server ids as
  // creates land, so linked records (expense->account, deposit->goal,
  // contribution->investment, budget->goal/investment, reminder links)
  // sync against the real rows. Creates use the client UUID as row id:
  // a retry after an ambiguous failure hits the PK and is treated as
  // already-synced, never a duplicate.
  //
  // A change the server rejects (plan limit, read-only, bad value) does
  // NOT block the queue: runOfflineSyncPass marks it, keeps it visible
  // in the Pending sync list with a plain-words reason, and continues
  // with independent later changes. Only changes that depend on the
  // rejected one wait with it. The user can retry, edit, or discard it
  // from the banner — it is never dropped silently.
  const syncOfflineQueue = React.useCallback(async (force = false, onlyOpId?: string) => {
    if (syncingRef.current) return;
    if (!loadQueueForUser(currentStoredUserId()).length) return;
    // No probe gate: the probe itself can fail/hang on iOS while real
    // Supabase traffic works, which left the banner offline and the
    // queue unsynced after data returned. Attempting the sync is the
    // proof; a network error below keeps the queue intact.
    const uid = await currentUserId().catch(() => null);
    // Owner only: another account's queued changes are neither sent
    // nor allowed to block this account's sync — they stay queued,
    // hidden, until their owner signs back in on this phone.
    if (!uid || !loadQueueForUser(uid).length) return;
    syncingRef.current = true;
    try {
      const result = await runOfflineSyncPass({
        force,
        onlyOpId,
        userId: uid,
        // Same network-vs-rejection split as before: a network failure
        // stops the pass (nothing can reach the server); anything else
        // is the server answering no, and later changes still sync.
        isNetworkFailure: (error) => (isNetworkError(error) && getOnline())
          || (!getOnline() && /failed to fetch|load failed|network timeout/i.test(getErrorMessage(error))),
        execute: async (op, payload, meta, targetId) => {
          if (op.action === 'rpc' || (op.entity === 'investmentAssetEvent' && op.action === 'create')) {
            markOpUncertain(op.opId);
          }
          const created = await Promise.race([
            executeOfflineOp(op, payload, meta, targetId),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('network timeout')), 20000)),
          ]);
          markOnline(); // real traffic succeeded: banner must clear
          return created;
        },
        onSynced: (op, created) => {
          if (op.action !== 'create' || !op.tempId) return;
          const serverId = created?.id ?? op.clientId;
          if (!serverId) return;
          rememberIdMapping(op.tempId, serverId);
          const key = ENTITY_COLLECTION[op.entity];
          if (key && created) {
            setData(prev => {
              const list = prev[key] as any[];
              // A racing server reload may have wiped the temp row;
              // insert the synced row instead of losing it from UI.
              const next = list.some((item: any) => item.id === op.tempId)
                ? list.map((item: any) => item.id === op.tempId ? created : item)
                : list.some((item: any) => item.id === serverId) ? list : [created, ...list];
              return { ...prev, [key]: next };
            });
          }
          // Rewrite temp references still sitting in local state.
          setData(prev => rewriteRefs(prev, { [op.tempId as string]: serverId }));
        },
      });

      if (result.failed.length) {
        markOnline(); // the server answered: never show "offline" for this
        // Learn the exact limit from a limit rejection, so the next
        // offline save can warn before queueing (income has no online
        // pre-check, so this is its only teacher).
        for (const op of result.failed) {
          const monthly = getMonthlyLimitReached(new Error(op.syncError || ''));
          if (monthly) cachePlanLimit(monthly.feature === 'income entry' ? 'income' : 'expenses', monthly.limit);
          const goalLimit = getSavingsGoalLimitReached(new Error(op.syncError || ''));
          if (goalLimit !== null) cachePlanLimit('savingsGoals', goalLimit);
          const investmentLimit = getInvestmentLimitReached(new Error(op.syncError || ''));
          if (investmentLimit !== null) cachePlanLimit('investments', investmentLimit);
          console.error('Offline sync rejected op', op.opId, op.entity, op.action, op.syncError);
        }
        const first = result.failed[0];
        const more = result.failed.length > 1 ? ` ${result.failed.length - 1} more also could not sync.` : '';
        const syncedNote = result.synced > 0
          ? `${result.synced} other change${result.synced === 1 ? '' : 's'} synced fine. `
          : '';
        toast({
          variant: 'destructive',
          title: result.failed.length === 1 ? 'One change could not sync yet' : 'Some changes could not sync yet',
          description: `${syncedNote}${describeOfflineOp(first)} — ${plainSyncError(first.syncError)}${more} Tap the top banner to retry, edit, or discard.`,
        });
      }
      if (result.synced > 0 && loadQueueForUser(uid).length === 0) {
        toast({ title: 'Back online', description: 'All offline changes synced to your account.' });
      }
      if (result.synced > 0) {
        window.dispatchEvent(new Event('xpenzy:offline-synced'));
      }
    } finally {
      syncingRef.current = false;
    }
  }, [toast]);

  React.useEffect(() => {
    const unsubscribe = subscribeOnline(() => { if (getOnline()) void syncOfflineQueue(true); });
    const onVisible = () => { if (document.visibilityState === 'visible') void syncOfflineQueue(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    const retry = window.setInterval(() => { void syncOfflineQueue(); }, 20000);
    void syncOfflineQueue(true);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.clearInterval(retry);
    };
  }, [syncOfflineQueue]);

  // --- Pending sync list actions (tap the top banner) ------------------
  const retryPendingSync = (opId?: string) => {
    if (opId) clearOpError(opId);
    else loadQueue().forEach((op) => { if (op.syncError) clearOpError(op.opId); });
    void syncOfflineQueue(true, opId);
  };

  const editPendingSync = (opId: string, patch: Record<string, unknown>): boolean => {
    const before = loadQueue().find((op) => op.opId === opId);
    if (!before) return false;
    const edited = editOpPayload(opId, patch);
    if (!edited) return false;
    // Keep the optimistic row in step with the edited queued change.
    const key = ENTITY_COLLECTION[edited.entity];
    const rowId = edited.tempId ?? edited.targetId;
    if (key && rowId) {
      setData(prev => ({
        ...prev,
        [key]: (prev[key] as any[]).map((item: any) => item.id === rowId ? { ...item, ...patch } : item),
      }));
    }
    // Amount edits on deposits/contributions move the parent total too.
    const amountDelta = patch.amount !== undefined
      ? Number(patch.amount || 0) - Number((before.payload as any)?.amount ?? (before.before as any)?.amount ?? 0)
      : 0;
    if (amountDelta !== 0 && edited.entity === 'savingsTransaction') {
      const goalId = (edited.payload as any)?.savings_goal_id ?? (edited.before as any)?.savings_goal_id;
      setData(prev => ({ ...prev, savings: prev.savings.map(g => g.id === goalId ? { ...g, current: Number(g.current || 0) + amountDelta } : g) }));
    }
    if (amountDelta !== 0 && edited.entity === 'investmentTransaction') {
      const investmentId = (edited.payload as any)?.investment_id ?? (edited.before as any)?.investment_id;
      setData(prev => ({ ...prev, investments: prev.investments.map(i => i.id === investmentId ? { ...i, invested: Number(i.invested || 0) + amountDelta, current: Number(i.current || 0) + amountDelta } : i) }));
    }
    window.dispatchEvent(new Event('xpenzy:pending-sync-changed'));
    return true;
  };

  // Undo one discarded op's optimistic local effect. Returns false when
  // the local state cannot be restored exactly (legacy op with no
  // before-snapshot); the caller then reloads from the server if online,
  // and the confirm dialog has already told the user the screen may
  // keep showing the change until the next refresh. Never silent.
  const revertDiscardedOp = (next: FinancialData, op: OfflineOp): { data: FinancialData; exact: boolean } => {
    const key = ENTITY_COLLECTION[op.entity];
    const payload = (op.payload || {}) as Record<string, any>;
    const before = op.before as Record<string, any> | undefined;
    let exact = true;
    let data = next;

    const adjustGoal = (goalId: unknown, delta: number) => {
      if (typeof goalId !== 'string' || !delta) return;
      data = { ...data, savings: data.savings.map(g => g.id === goalId ? { ...g, current: Number(g.current || 0) + delta } : g) };
    };
    const adjustInvestment = (investmentId: unknown, investedDelta: number, currentDelta: number) => {
      if (typeof investmentId !== 'string' || (!investedDelta && !currentDelta)) return;
      data = { ...data, investments: data.investments.map(i => i.id === investmentId
        ? { ...i, invested: Number(i.invested || 0) + investedDelta, current: Number(i.current || 0) + currentDelta } : i) };
    };

    if (op.action === 'create') {
      if (key) {
        data = { ...data, [key]: (data[key] as any[]).filter((item: any) => item.id !== op.tempId && item.id !== op.clientId) };
      }
      if (op.entity === 'savingsTransaction') adjustGoal(payload.savings_goal_id, -Number(payload.amount || 0));
      if (op.entity === 'investmentTransaction') adjustInvestment(payload.investment_id, -Number(payload.amount || 0), -Number(payload.amount || 0));
      if (op.entity === 'investmentAssetEvent') {
        if (op.meta?.beforeInvested !== undefined) {
          data = { ...data, investments: data.investments.map(i => i.id === payload.investment_id
            ? { ...i, invested: Number(op.meta?.beforeInvested), current: Number(op.meta?.beforeCurrent) } : i) };
        } else exact = false;
      }
      if (op.entity === 'investmentAssetDetails') {
        data = { ...data, investmentAssetDetails: data.investmentAssetDetails.filter(d => d.investment_id !== payload.investment_id) };
      }
      return { data, exact };
    }

    if (op.action === 'update') {
      if (op.entity === 'investmentAssetDetails') {
        if (before) {
          data = { ...data, investmentAssetDetails: data.investmentAssetDetails.map(d => d.investment_id === op.targetId ? { ...d, ...before } : d) };
        } else exact = false;
        return { data, exact };
      }
      if (key && op.targetId) {
        const list = data[key] as any[];
        if (before && list.some((item: any) => item.id === op.targetId)) {
          // Restore only the fields this change touched; later queued
          // changes to other fields stay as the user left them.
          const restored: Record<string, unknown> = {};
          for (const field of Object.keys(payload)) {
            if (field in before) restored[field] = before[field];
          }
          data = { ...data, [key]: list.map((item: any) => item.id === op.targetId ? { ...item, ...restored } : item) };
          if (op.entity === 'savingsTransaction' && payload.amount !== undefined) {
            adjustGoal(before.savings_goal_id, Number(before.amount || 0) - Number(payload.amount || 0));
          }
          if (op.entity === 'investmentTransaction' && payload.amount !== undefined) {
            const delta = Number(before.amount || 0) - Number(payload.amount || 0);
            adjustInvestment(before.investment_id, delta, delta);
          }
          if (op.entity === 'investmentAssetEvent' && op.meta?.beforeInvested !== undefined) {
            data = { ...data, investments: data.investments.map(i => i.id === payload.investment_id
              ? { ...i, invested: Number(op.meta?.beforeInvested), current: Number(op.meta?.beforeCurrent) } : i) };
          }
        } else {
          exact = false;
        }
      }
      return { data, exact };
    }

    if (op.action === 'delete') {
      if (key && before && !(data[key] as any[]).some((item: any) => item.id === before.id)) {
        data = { ...data, [key]: [before, ...(data[key] as any[])] };
        if (op.entity === 'savingsTransaction') adjustGoal(before.savings_goal_id, Number(before.amount || 0));
        if (op.entity === 'investmentTransaction') adjustInvestment(before.investment_id, Number(before.amount || 0), Number(before.amount || 0));
        if (op.entity === 'investmentAssetEvent') exact = false; // totals need server truth
      } else if (key && !before) {
        exact = false;
      }
      return { data, exact };
    }

    // rpc
    if (op.entity === 'savingsGoal' && op.meta?.kind === 'add_savings_money') {
      adjustGoal(payload.goal_id, -Number(payload.add_amount || 0));
      data = {
        ...data,
        savingsTransactions: data.savingsTransactions.filter(t => t.id !== `temp-savings-add-${op.operationId ?? op.opId}`),
        transfers: data.transfers.filter(t => t.id !== `temp-savings-transfer-${op.operationId ?? op.opId}`),
      };
    } else if (op.entity === 'savingsGoal' && op.meta?.kind === 'assign_existing_savings') {
      adjustGoal(payload.goal_id, -Number(op.meta?.allocationDelta || 0));
      data = { ...data, savingsTransactions: data.savingsTransactions.filter(t => t.id !== `temp-savings-assign-${op.operationId ?? op.opId}`) };
    } else if (op.entity === 'savingsGoal') {
      adjustGoal(payload.goal_id, Number(payload.withdrawal_amount || 0));
      const tempTransactionId = `temp-withdrawal-${op.operationId ?? op.opId}`;
      data = {
        ...data,
        savingsTransactions: data.savingsTransactions.filter(t => t.id !== tempTransactionId),
        transfers: data.transfers.filter(t => t.id !== `temp-withdrawal-transfer-${op.operationId ?? op.opId}`),
      };
    }
    else if (op.entity === 'investment') {
      adjustInvestment(payload.target_investment_id, Number(op.meta?.investedPart ?? payload.invested_amount ?? 0), Number(payload.proceeds_amount || 0));
    } else if (op.entity === 'account') {
      if (before && 'defaultAccountId' in before) {
        data = { ...data, accounts: data.accounts.map(a => ({ ...a, isDefault: a.id === before.defaultAccountId })) };
      } else exact = false;
    }
    // preference/profile: the setting stays as set on this phone; only
    // the waiting sync copy is discarded (confirm dialog says so).
    return { data, exact };
  };

  const discardPendingSync = async (opId: string): Promise<number> => {
    if (syncingRef.current) {
      toast({ title: 'Syncing now', description: 'Wait a moment for sync to finish, then discard.' });
      return 0;
    }
    const { removed } = discardOp(opId);
    if (!removed.length) return 0;
    // A discarded offline account change never happened: its local
    // history rows go with it (server rows were never written).
    for (const op of removed) {
      if (op.entity !== 'account') continue;
      const clientEventId = (op.meta?.clientEventId ?? op.payload?.clientEventId) as string | undefined;
      if (clientEventId) removeLocalAccountHistory(currentStoredUserId(), { clientEventIds: [clientEventId] });
      if (op.action === 'create' && op.clientId) {
        removeLocalAccountHistory(currentStoredUserId(), { accountIds: [op.clientId] });
      }
    }

    let exact = true;
    setData(prev => {
      let next = prev;
      // Dependents first, chosen op last, so parent-row removal does
      // not strand a dependent's revert.
      for (const op of [...removed].reverse()) {
        const reverted = revertDiscardedOp(next, op);
        next = reverted.data;
        if (!reverted.exact) exact = false;
      }
      return next;
    });

    // Reminders live outside FinancialData: fix their offline cache so
    // a discarded reminder does not reappear, then tell the page.
    for (const op of removed) {
      if (op.entity !== 'note') continue;
      const cached = loadCachedNotes();
      if (op.action === 'create') {
        saveCachedNotes(cached.filter((n) => n.id !== op.tempId && n.id !== op.clientId));
      } else if (op.action === 'update' && op.before) {
        saveCachedNotes(cached.map((n) => (n.id === op.targetId ? { ...n, ...(op.before as object) } : n)));
      } else if (op.action === 'delete' && op.before && !cached.some((n) => n.id === (op.before as any).id)) {
        saveCachedNotes([op.before as any, ...cached]);
      } else {
        // Update/delete with no before-snapshot: cache cannot be
        // restored exactly; server reload / next refresh settles it.
        exact = false;
      }
    }
    window.dispatchEvent(new Event('xpenzy:pending-sync-changed'));

    // Online: reload the touched collections from the server so the
    // screen shows server truth even when local revert was approximate
    // (legacy ops, asset-event totals, uncertain attempts). Remaining
    // queued changes are re-applied on top.
    if (getOnline()) {
      const getters: Partial<Record<keyof FinancialData, () => Promise<any[]>>> = {
        expenses: () => expenseService.getAll(), income: () => incomeService.getAll(),
        accounts: () => financialAccountService.getAll(), transfers: () => accountTransferService.getAll(),
        budgets: () => budgetService.getAll(), savings: () => savingsService.getAll(),
        savingsTransactions: () => savingsTransactionService.getAll(),
        investments: () => investmentService.getAll(),
        investmentTransactions: () => investmentTransactionService.getAll(),
        investmentAssetDetails: () => investmentAssetDetailsService.getAll(),
        investmentAssetEvents: () => investmentAssetEventService.getAll(),
      };
      const keys = new Set<keyof FinancialData>();
      for (const op of removed) {
        const key = ENTITY_COLLECTION[op.entity];
        if (key) keys.add(key);
        if (op.entity === 'savingsTransaction' || op.entity === 'savingsGoal') { keys.add('savings'); keys.add('savingsTransactions'); }
        if (op.entity.startsWith('investment')) { keys.add('investments'); keys.add('investmentTransactions'); keys.add('investmentAssetDetails'); keys.add('investmentAssetEvents'); }
      }
      try {
        const fetched: Partial<FinancialData> = {};
        await Promise.all([...keys].map(async (key) => {
          const getter = getters[key];
          if (getter) (fetched as any)[key] = await getter();
        }));
        if (Object.keys(fetched).length) {
          setData(prev => applyQueueToData({ ...prev, ...fetched }));
          exact = true;
        }
      } catch {
        // Local revert already applied; a failed refresh must not undo it.
      }
    }

    toast({
      title: removed.length === 1 ? 'Change discarded' : `${removed.length} linked changes discarded`,
      description: exact
        ? 'It will not sync. Your other data is unchanged.'
        : 'It will not sync. This screen will match your account after the next refresh.',
    });
    return removed.length;
  };

  const [accountFeaturesAvailable, setAccountFeaturesAvailable] = useState(false);

  const resetFinancialData = () => {
    removeLocalAccountHistory(currentStoredUserId(), {});
    allowEmptyCacheRef.current = true;
    completeSnapshotRef.current = true;
    setHasCompleteSnapshot(true);
    setLoadState('ready');
    setData({
      income: [],
      expenses: [],
      savings: [],
      investments: [],
      investmentTransactions: [],
      investmentAssetDetails: [],
      investmentAssetEvents: [],
      savingsTransactions: [],
      budgets: [],
      accounts: [],
      transfers: [],
      lendBorrowEntries: [],
      lendBorrowPayments: [],
    });
  };

  // An empty refresh result (expired token / RLS returning zero rows)
  // must never wipe rows already on screen; the next full load runs
  // the authenticated second verification before accepting a real empty.
  const acceptRefresh = <T,>(key: keyof FinancialData, rows: T[]): T[] => {
    const current = dataRef.current[key] as unknown as T[];
    const accepted = keepRowsIfEmptyRefresh(current, rows);
    if (accepted !== rows) {
      recordLoadDiagnostic([{
        collection: key,
        code: 'EMPTY_OVERWRITE_PREVENTED',
        message: `Empty ${key} refresh kept ${current.length} existing rows.`,
      }], 1, getConnectivityState());
    }
    return accepted;
  };

  const refreshBudgets = async () => {
    try {
      const budgets = acceptRefresh('budgets', await budgetService.getAll());
      setData(prev => applyQueueToData({ ...prev, budgets }));
    } catch (error) {
      console.error('Error refreshing budgets after AI update:', error);
      toast({
        variant: 'destructive',
        title: 'Budget saved, but refresh failed',
        description: 'Reload the page to see the latest budget.',
      });
    }
  };

  const refreshExpenses = async () => {
    try {
      const expenses = acceptRefresh('expenses', await expenseService.getAll());
      setData(prev => applyQueueToData({ ...prev, expenses }));
    } catch (error) {
      console.error('Error refreshing expenses after AI update:', error);
      toast({
        variant: 'destructive',
        title: 'Expense saved, but refresh failed',
        description: 'Reload the page to see the latest expense.',
      });
    }
  };

  const refreshIncome = async () => {
    try {
      const income = acceptRefresh('income', await incomeService.getAll());
      setData(prev => applyQueueToData({ ...prev, income }));
    } catch (error) {
      console.error('Error refreshing income after AI update:', error);
      toast({
        variant: 'destructive',
        title: 'Income saved, but refresh failed',
        description: 'Reload the page to see the latest income.',
      });
    }
  };

  const refreshSavings = async () => {
    try {
      // Transactions too: a queued withdrawal's optimistic row must be
      // replaced by server rows before applyQueueToData re-applies it,
      // or the fresh goal balance would lose the withdrawal.
      const savingsTransactions = acceptRefresh('savingsTransactions', await savingsTransactionService.getAll());
      setData(prev => ({ ...prev, savingsTransactions }));
      const savings = acceptRefresh('savings', await savingsService.getAll());
      setData(prev => applyQueueToData({ ...prev, savings }));
    } catch (error) {
      console.error('Error refreshing savings after AI update:', error);
      toast({
        variant: 'destructive',
        title: 'Savings goal saved, but refresh failed',
        description: 'Reload the page to see the latest savings goal.',
      });
    }
  };

  const refreshSavingsTransactions = async () => {
    try {
      const savingsTransactions = acceptRefresh('savingsTransactions', await savingsTransactionService.getAll());
      setData(prev => ({ ...prev, savingsTransactions }));
      const savings = acceptRefresh('savings', await savingsService.getAll());
      setData(prev => applyQueueToData({ ...prev, savings }));
    } catch (error) {
      console.error('Error refreshing savings transactions after AI update:', error);
      toast({
        variant: 'destructive',
        title: 'Savings saved, but refresh failed',
        description: 'Reload the page to see the latest savings transaction.',
      });
    }
  };

  const refreshInvestmentTransactions = async () => {
    try {
      const investmentTransactions = acceptRefresh('investmentTransactions', await investmentTransactionService.getAll());
      setData(prev => ({ ...prev, investmentTransactions }));
      const investments = acceptRefresh('investments', await investmentService.getAll());
      setData(prev => ({ ...prev, investments }));
    } catch (error) {
      console.error('Error refreshing investment transactions after AI update:', error);
      toast({
        variant: 'destructive',
        title: 'Investment saved, but refresh failed',
        description: 'Reload the page to see the latest investment transaction.',
      });
    }
  };

  const refreshAccounts = async () => {
    const [fetchedAccounts, fetchedTransfers] = await Promise.all([
      financialAccountService.getAll(),
      accountTransferService.getAll(),
    ]);
    const accounts = acceptRefresh('accounts', fetchedAccounts);
    const transfers = acceptRefresh('transfers', fetchedTransfers);
    setData(prev => applyQueueToData({ ...prev, accounts, transfers }));
    setAccountFeaturesAvailable(true);
  };

  const refreshLendBorrow = async () => {
    // Mutation-triggered refresh: an empty result here is real (e.g. the
    // last entry was just deleted), so accept it instead of keeping the
    // deleted card on screen until reopen.
    const loaded = await lendBorrowService.getAll();
    setData(prev => applyQueueToData({ ...prev, lendBorrowEntries: loaded.entries, lendBorrowPayments: loaded.payments }));
  };

  // Load all data on mount and whenever the signed-in account changes
  // (sign-out clears to empty via the owner listener above; the next
  // sign-in loads that account's own cache + server data).
  React.useEffect(() => {
    let cancelled = false;
    if (!ownerId) { setLoadState('ready'); setIsRefreshingData(false); return; }
    // Per slice, whichever of current UI state / offline cache still
    // has rows. A slice already wiped in one of them must not win.
    const richestBase = (cached: FinancialData | null): FinancialData => {
      // Current UI rows only count if they belong to this owner; after
      // an account switch they may still be the previous user's.
      const current = dataOwnerRef.current === ownerId
        ? dataRef.current : EMPTY_FINANCIAL_DATA;
      const base = { ...EMPTY_FINANCIAL_DATA } as FinancialData;
      (Object.keys(EMPTY_FINANCIAL_DATA) as Array<keyof FinancialData>).forEach((key) => {
        (base[key] as unknown[]) = (current[key] as unknown[]).length > 0
          ? current[key]
          : (cached?.[key] ?? []);
      });
      return base;
    };
    const loadAllData = async () => {
      // Connectivity flaps on iOS fired overlapping loads; one at a time.
      if (loadingRef.current) return;
      loadingRef.current = true;
      setIsRefreshingData(true);
      setLoadState('loading');
      // Outcome of THIS attempt. `finally` must not turn a partial or
      // failed load into "ready" (the old setIsLoading(false) there,
      // plus clearing loading as soon as any cache existed, rendered
      // expenses-only data with every other slice as ₹0).
      let outcome: FinancialLoadState = 'error';
      const cachedFirst = loadOfflineCache(ownerId);
      if (cachedFirst || loadQueueForUser(ownerId).length) {
        // Seed state for merging/queue replay. Pages render it only
        // when it is a verified complete snapshot; otherwise the
        // gate keeps a skeleton up until this load verifies all
        // collections.
        setData(applyQueueToData(cachedFirst || EMPTY_FINANCIAL_DATA, ownerId));
      }
      const watchdog = window.setTimeout(() => {
        // Slow load: surface partial/retry instead of pretending the
        // partial data is final. The load keeps running and can
        // still flip the state to ready when it completes.
        if (!cancelled && loadingRef.current) setLoadState('partial');
      }, 15000);
      const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
        Promise.race([promise, new Promise<T>((_resolve, reject) => {
          setTimeout(() => reject(Object.assign(new Error(`Load timed out after ${ms}ms`), { code: 'LOAD_TIMEOUT' })), ms);
        })]);
      try {
        const sessionResult = await Promise.race([
          supabase.auth.getSession(),
          new Promise<null>((resolve) => { setTimeout(() => resolve(null), 5000); }),
        ]);
        let session = sessionResult?.data?.session ?? null;
        // Refresh before loading when the access token is expired or
        // near expiry (iOS suspension): querying with a dead token
        // makes RLS return empty lists instead of an error, which
        // used to wipe Home totals to ₹0.
        const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : null;
        const tokenNearExpiry = !session || expiresAtMs === null
          || expiresAtMs - Date.now() < 120000;
        if (tokenNearExpiry && (session || hasCachedAuthSession())) {
          try {
            const { data: refreshed, error: refreshError } =
              await withTimeout(supabase.auth.refreshSession(), 8000);
            if (!refreshError && refreshed.session) session = refreshed.session;
            else if (refreshError) {
              recordLoadDiagnostic(
                [describeLoadError('auth_refresh', refreshError)], 1, getConnectivityState(),
              );
            }
          } catch (refreshError) {
            recordLoadDiagnostic(
              [describeLoadError('auth_refresh', refreshError)], 1, getConnectivityState(),
            );
          }
        }
        const user = session?.user ?? null;
        // Session now belongs to a different account than this load
        // started for: stop. The owner listener swaps the cache and
        // this effect re-runs for the new account; merging here would
        // mix the previous user's cached slices into their data.
        if (cancelled || (user && user.id !== ownerId)) return;
        if (!user) {
          // Never query collections unauthenticated: RLS answers with
          // empty lists, and merging those over the cache wipes the
          // user's data from Home and from the offline cache.
          if (hasCachedAuthSession()) {
            const cached = loadOfflineCache(ownerId);
            setData(applyQueueToData(richestBase(cached), ownerId));
            recordLoadDiagnostic([{
              collection: 'auth_session',
              code: 'EMPTY_OVERWRITE_PREVENTED',
              message: 'No authenticated session; collections were not queried and cached data was kept.',
            }], 1, getConnectivityState());
            if (shouldToastLoadFailure({
              successCount: 0, hasCache: Boolean(cached), cacheAge: cacheAgeMs(),
              verifiedOffline: getConnectivityState() === 'offline',
            })) {
              toast({
                title: 'Could not load latest data',
                description: completeSnapshotRef.current
                  ? 'Showing last saved data. Please try again in a moment.'
                  : 'Failed to load your financial data.',
              });
            }
          }
          outcome = completeSnapshotRef.current ? 'partial' : 'error';
          return;
        }

        // Per-collection load with timeout + retry. Previously one
        // Promise.all: a single slow/failed query (expired-token 401
        // after iOS suspension, one table timing out) rejected the
        // whole load and toasted "Could not load latest data" even
        // though cache and the other collections were fine.
        type CollectionKey = keyof FinancialData;
        const collections: Array<[CollectionKey, () => Promise<any[]>]> = [
          ['income', () => incomeService.getAll()],
          ['expenses', () => expenseService.getAll()],
          ['savings', () => savingsService.getAll()],
          ['investments', () => investmentService.getAll()],
          ['budgets', () => budgetService.getAll()],
          ['investmentTransactions', () => investmentTransactionService.getAll()],
          ['investmentAssetDetails', () => investmentAssetDetailsService.getAll()],
          ['investmentAssetEvents', () => investmentAssetEventService.getAll()],
          ['savingsTransactions', () => savingsTransactionService.getAll()],
          ['accounts', () => financialAccountService.getAll()],
          ['transfers', () => accountTransferService.getAll()],
          ['lendBorrowEntries', async () => (await lendBorrowService.getAll()).entries],
          ['lendBorrowPayments', async () => (await lendBorrowService.getAll()).payments],
        ];
        const loaded: Partial<Record<CollectionKey, any[]>> = {};
        let failures: LoadFailure[] = [];
        let attempts = 0;
        let pending = collections;
        let authRefreshed = false;
        while (pending.length && attempts < 3) {
          attempts += 1;
          const results = await Promise.allSettled(pending.map(([, fn]) => withTimeout(fn(), 10000)));
          const retry: typeof collections = [];
          failures = [];
          results.forEach((result, i) => {
            const [key] = pending[i];
            if (result.status === 'fulfilled') loaded[key] = result.value;
            else { failures.push(describeLoadError(key, result.reason)); retry.push(pending[i]); }
          });
          pending = retry;
          if (!pending.length || attempts >= 3) break;
          // Expired access token after iOS suspension: refresh once,
          // then retry only the failed collections.
          if (!authRefreshed && failures.some(isAuthLoadError)) {
            authRefreshed = true;
            try { await withTimeout(supabase.auth.refreshSession(), 8000); } catch { /* retry anyway */ }
          }
          await new Promise((resolve) => setTimeout(resolve, attempts === 1 ? 1200 : 3000));
        }
        // Empty-result guard: an empty list replacing cached rows is
        // accepted only after confirmed authenticated success
        // (getUser for the same account) plus a second fetch that
        // also returns empty. Otherwise the cached slice is kept —
        // failed collections likewise keep their cached slice, since
        // they are simply absent from `loaded`.
        const base = richestBase(cachedFirst);
        const suspicious = suspiciousEmptyKeys(base, loaded) as CollectionKey[];
        const verifiedEmpty = new Set<string>();
        const prevented: LoadFailure[] = [];
        if (suspicious.length) {
          let authConfirmed = false;
          try {
            const { data: userData, error: userError } =
              await withTimeout(supabase.auth.getUser(), 8000);
            authConfirmed = !userError && userData.user?.id === user.id;
          } catch { /* not confirmed: keep cached rows */ }
          if (authConfirmed) {
            const verifyEntries = collections.filter(([key]) => suspicious.includes(key));
            const verifyResults = await Promise.allSettled(
              verifyEntries.map(([, fn]) => withTimeout(fn(), 10000)),
            );
            verifyResults.forEach((result, i) => {
              const [key] = verifyEntries[i];
              if (result.status === 'fulfilled' && result.value.length > 0) {
                loaded[key] = result.value;
              } else if (result.status === 'fulfilled') {
                verifiedEmpty.add(key); // genuinely empty, confirmed twice
              } else {
                delete loaded[key];
                prevented.push({
                  collection: key,
                  code: 'EMPTY_OVERWRITE_PREVENTED',
                  message: `Empty ${key} result kept ${base[key].length} cached rows; second verification fetch failed.`,
                });
              }
            });
          } else {
            suspicious.forEach((key) => {
              delete loaded[key];
              prevented.push({
                collection: key,
                code: 'EMPTY_OVERWRITE_PREVENTED',
                message: `Empty ${key} result kept ${base[key].length} cached rows; authenticated verification did not confirm the account is empty.`,
              });
            });
          }
        }
        const { merged, preventedEmptyKeys } = mergeLoadedCollections(base, loaded, verifiedEmpty);
        preventedEmptyKeys.forEach((key) => {
          if (!prevented.some((failure) => failure.collection === key)) {
            prevented.push({
              collection: key,
              code: 'EMPTY_OVERWRITE_PREVENTED',
              message: `Empty ${key} result kept cached rows.`,
            });
          }
        });
        const successCount = Object.keys(loaded).length;
        const loadComplete = failures.length === 0 && prevented.length === 0
          && successCount === collections.length;
        if (failures.length || prevented.length) {
          recordLoadDiagnostic([...failures, ...prevented], attempts, getConnectivityState());
        }
        let currentInvestmentData = merged.investments;
        if (loaded.investments && loaded.investmentAssetDetails && merged.investmentAssetDetails.length > 0) {
          try {
            const { error: refreshError } = await withTimeout(supabase.rpc('refresh_investment_asset_totals'), 10000);
            if (refreshError) throw refreshError;
            currentInvestmentData = keepRowsIfEmptyRefresh(
              merged.investments,
              await withTimeout(investmentService.getAll(), 10000),
            );
          } catch (refreshError) {
            // Silent: local recalculation is shown; no toast on load.
            recordLoadDiagnostic([describeLoadError('refresh_investment_asset_totals', refreshError)], attempts, getConnectivityState());
            currentInvestmentData = merged.investments.map(investment => {
              const details = merged.investmentAssetDetails.find(item => item.investment_id === investment.id);
              if (!details) return investment;
              const events = merged.investmentAssetEvents.filter(item => item.investment_id === investment.id);
              const metrics = calculateInvestmentAssetMetrics(investment, details, events);
              return { ...investment, invested: metrics.invested, current: metrics.currentValue };
            });
          }
        }
        merged.investments = currentInvestmentData;

        // Orphan cleanup only when its inputs are fresh from server.
        if (loaded.investments && loaded.investmentTransactions && loaded.budgets) {
          const existingInvestmentIds = new Set(currentInvestmentData.map(investment => investment.id));
          const orphanedInvestmentIds = [...new Set(merged.investmentTransactions
            .filter(transaction => !existingInvestmentIds.has(transaction.investment_id))
            .map(transaction => transaction.investment_id))];
          if (orphanedInvestmentIds.length > 0) {
            try {
              await Promise.all(orphanedInvestmentIds.map(id => investmentTransactionService.deleteByInvestmentId(id)));
              await budgetService.resetInvestmentBudgets(orphanedInvestmentIds);
              merged.investmentTransactions = merged.investmentTransactions
                .filter(transaction => !orphanedInvestmentIds.includes(transaction.investment_id));
              merged.budgets = keepRowsIfEmptyRefresh(merged.budgets, await budgetService.getAll());
            } catch (cleanupError) {
              recordLoadDiagnostic([describeLoadError('orphan_cleanup', cleanupError)], attempts, getConnectivityState());
            }
          }
        }

        if (cancelled || dataOwnerRef.current !== ownerId) return;
        outcome = financialLoadStateAfterAttempt(loadComplete, successCount);
        if (loadComplete) {
          completeSnapshotRef.current = true;
          setHasCompleteSnapshot(true);
        }
        setData(applyQueueToData(merged, ownerId));
        setAccountFeaturesAvailable(Boolean(loaded.accounts) || merged.accounts.length > 0);
        if (successCount > 0) {
          markOnline();
          // Only a complete, verified load marks the cache fresh; a
          // partial/prevented load keeps last-saved slices that may
          // be stale, so the toast policy must still see the old age.
          if (loadComplete) markCacheFresh();
          if (!prevented.length && loadQueueForUser(ownerId).length) void syncOfflineQueue(true);
        }
        if ((failures.length || prevented.length) && shouldToastLoadFailure({
          successCount,
          hasCache: Boolean(cachedFirst),
          cacheAge: cacheAgeMs(),
          verifiedOffline: getConnectivityState() === 'offline',
        })) {
          toast({
            title: 'Could not load latest data',
            description: completeSnapshotRef.current
              ? 'Showing last saved data. Please try again in a moment.'
              : 'Failed to load your financial data.',
          });
        }
      } catch (error) {
        recordLoadDiagnostic([describeLoadError('load', error)], 1, getConnectivityState());
        if (hasCachedAuthSession() && !cancelled && dataOwnerRef.current === ownerId) {
          const cached = loadOfflineCache(ownerId);
          setData(applyQueueToData(richestBase(cached), ownerId));
          if (shouldToastLoadFailure({
            successCount: 0, hasCache: Boolean(cached), cacheAge: cacheAgeMs(),
            verifiedOffline: getConnectivityState() === 'offline',
          })) {
            toast({
              title: 'Could not load latest data',
              description: completeSnapshotRef.current ? 'Showing last saved data. Please try again in a moment.' : 'Failed to load your financial data.',
            });
          }
        }
      } finally {
        loadingRef.current = false;
        window.clearTimeout(watchdog);
        if (!cancelled && dataOwnerRef.current === ownerId) {
          setIsRefreshingData(false);
          setLoadState(outcome);
        }
      }
    };

    // If the previous account's load is still in flight, wait for it
    // to finish (it bails out via `cancelled`) instead of skipping
    // this account's load entirely.
    let startTimer = 0;
    const startLoad = () => {
      if (cancelled) return;
      if (loadingRef.current) { startTimer = window.setTimeout(startLoad, 500); return; }
      void loadAllData();
    };
    startLoad();
    let wasOnline = getOnline();
    const unsubscribe = subscribeOnline(() => {
      const nowOnline = getOnline();
      if (nowOnline && !wasOnline) {
        void (async () => { await syncOfflineQueue(); if (!cancelled) await loadAllData(); })();
      }
      wasOnline = nowOnline;
    });
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      unsubscribe();
    };
  }, [toast, syncOfflineQueue, ownerId, loadAttempt]);

  const retryLoad = () => {
    if (loadingRef.current || !dataOwnerRef.current) return;
    setLoadState('loading');
    setLoadAttempt((attempt) => attempt + 1);
  };

  // Local history copy: shows offline and before the history
  // migration runs; deduped against server rows by client event id.
  const recordLocalAccountHistory = (
    before: FinancialAccount | null,
    after: FinancialAccount | null,
    options: { clientEventId?: string | null; reason?: string | null; linkedEntries?: number | null } = {},
  ) => {
    appendLocalAccountHistory(
      currentStoredUserId(),
      diffAccountEvents(before, after, options),
    );
  };

  const addAccount = async (account: Omit<FinancialAccount, 'id'>) => {
    if (!getOnline()) {
      const local = queueCreate('account', account as any, 'Account');
      // The queued create lands under its client UUID, so record
      // history against that id (temp id is offline-<clientId>).
      const clientId = isTempId(local.id) ? local.id.slice('offline-'.length) : local.id;
      recordLocalAccountHistory(null, { ...account, id: clientId });
      return { ...account, id: local.id };
    }
    try {
      const saved = await financialAccountService.create(account);
      setData(prev => ({ ...prev, accounts: [...prev.accounts, saved] }));
      recordLocalAccountHistory(null, saved);
      return saved;
    } catch (error) {
      if (isNetworkError(error)) {
        const local = queueCreate('account', account as any, 'Account');
        const clientId = isTempId(local.id) ? local.id.slice('offline-'.length) : local.id;
        recordLocalAccountHistory(null, { ...account, id: clientId });
        return { ...account, id: local.id };
      }
      console.error('Error adding financial account:', error);
      throw error;
    }
  };

  const updateAccount = async (
    id: string,
    account: Omit<FinancialAccount, 'id'>,
    options: { reason?: string | null } = {},
  ) => {
    const before = dataRef.current.accounts.find(item => item.id === id) ?? null;
    const clientEventId = newClientId();
    // is_default is owned by setDefaultAccount (the update RPC/table
    // write ignores it), so it must not diff into history here.
    const after: FinancialAccount = {
      ...account, id, isDefault: before?.isDefault ?? account.isDefault,
    };
    const linkedEntries = before && before.isActive && !account.isActive
      ? linkedAccountEntryCount(dataRef.current, id)
      : null;
    const record = () => recordLocalAccountHistory(before, after, {
      clientEventId, reason: options.reason ?? null, linkedEntries,
    });
    if (!getOnline() || isTempId(id)) {
      queueUpdate('account', id, account as any, 'Account', {
        reason: options.reason ?? null, clientEventId,
      });
      record();
      return;
    }
    try {
      const saved = await financialAccountService.update(id, account, {
        reason: options.reason ?? null, clientEventId,
      });
      setData(prev => ({ ...prev, accounts: prev.accounts.map(item => item.id === id ? saved : item) }));
      record();
    } catch (error) {
      if (isNetworkError(error)) {
        queueUpdate('account', id, account as any, 'Account', {
          reason: options.reason ?? null, clientEventId,
        });
        record();
        return;
      }
      console.error('Error updating financial account:', error);
      throw error;
    }
  };

  const deleteAccount = async (
    id: string,
    reason?: string | null,
  ): Promise<'archived' | 'deleted'> => {
    const before = dataRef.current.accounts.find(item => item.id === id) ?? null;
    if (!before) return 'deleted';
    const linkedEntries = linkedAccountEntryCount(dataRef.current, id);
    const clientEventId = newClientId();

    // Linked entries: archive, never erase. Entries and history stay,
    // the amount leaves every total, Restore brings it back.
    if (linkedEntries > 0) {
      const { id: _id, ...rest } = before;
      await updateAccount(id, { ...rest, isActive: false, isDefault: false }, { reason });
      return 'archived';
    }

    const recordDeleted = () => recordLocalAccountHistory(before, null, {
      clientEventId, reason: reason ?? null, linkedEntries: 0,
    });
    if (!getOnline() || isTempId(id)) {
      queueDelete('account', id, 'Account', { reason: reason ?? null, clientEventId });
      recordDeleted();
      return 'deleted';
    }
    try {
      const outcome = await financialAccountService.deleteAccount(id, {
        reason: reason ?? null, clientEventId,
      });
      if (outcome === 'deleted') {
        setData(prev => ({ ...prev, accounts: prev.accounts.filter(item => item.id !== id) }));
        recordDeleted();
      } else {
        // Server found linked entries this phone cannot see (recurring
        // rule, email bank mapping): it archived instead of deleting.
        setData(prev => ({
          ...prev,
          accounts: prev.accounts.map(item => item.id === id
            ? { ...item, isActive: false, isDefault: false } : item),
        }));
        recordLocalAccountHistory(
          before,
          { ...before, isActive: false },
          { clientEventId, reason: reason ?? null, linkedEntries: null },
        );
      }
      return outcome;
    } catch (error) {
      if (isNetworkError(error)) {
        // Replay is idempotent server-side (already-gone = deleted).
        queueDelete('account', id, 'Account', { reason: reason ?? null, clientEventId });
        recordDeleted();
        return 'deleted';
      }
      console.error('Error deleting financial account:', error);
      throw error;
    }
  };

  const setDefaultAccount = async (id: string | null) => {
    const previousDefault = dataRef.current.accounts.find(item => item.isDefault) ?? null;
    const nextDefault = id
      ? dataRef.current.accounts.find(item => item.id === id) ?? null
      : null;
    const clientEventId = newClientId();
    const record = () => {
      if (previousDefault && previousDefault.id !== id) {
        recordLocalAccountHistory(
          previousDefault,
          { ...previousDefault, isDefault: false },
          { clientEventId },
        );
      }
      if (nextDefault && !nextDefault.isDefault) {
        recordLocalAccountHistory(
          nextDefault,
          { ...nextDefault, isDefault: true },
          { clientEventId },
        );
      }
    };
    if (!getOnline() || isTempId(id)) {
      queueRpc('account', { accountId: id, clientEventId }, 'Default account');
      setData(prev => ({ ...prev, accounts: prev.accounts.map(item => ({ ...item, isDefault: item.id === id })) }));
      record();
      return;
    }
    try {
      await financialAccountService.setDefault(id, clientEventId);
      setData(prev => ({
        ...prev,
        accounts: prev.accounts.map(item => ({ ...item, isDefault: item.id === id })),
      }));
      record();
    } catch (error) {
      if (isNetworkError(error)) {
        queueRpc('account', { accountId: id, clientEventId }, 'Default account');
        setData(prev => ({ ...prev, accounts: prev.accounts.map(item => ({ ...item, isDefault: item.id === id })) }));
        record();
        return;
      }
      console.error('Error setting default financial account:', error);
      throw error;
    }
  };

  const addAccountTransfer = async (transfer: Omit<AccountTransfer, 'id'>) => {
    if (!getOnline()) return queueCreate('transfer', transfer as any, 'Transfer');
    try {
      const saved = await accountTransferService.create(transfer);
      setData(prev => ({ ...prev, transfers: [saved, ...prev.transfers] }));
      // Returned so overspend goal mapping can link/roll back this transfer.
      const result = saved;
      try {
        const [savingsTransactions, savings] = await Promise.all([
          savingsTransactionService.getAll(),
          savingsService.getAll(),
        ]);
        setData(prev => ({ ...prev, savingsTransactions, savings }));
      } catch (refreshError) {
        console.error('Transfer saved, but linked savings progress refresh failed:', refreshError);
        toast({ variant: 'destructive', title: 'Transfer saved, but savings progress could not refresh', description: 'Reload the app to see updated goal totals.' });
      }
      return result;
    } catch (error) {
      if (isNetworkError(error)) return queueCreate('transfer', transfer as any, 'Transfer');
      console.error('Error adding account transfer:', error);
      throw error;
    }
  };

  const deleteAccountTransfer = async (id: string) => {
    if (!getOnline() || isTempId(id)) { queueDelete('transfer', id, 'Transfer'); return; }
    try {
      await accountTransferService.delete(id);
      setData(prev => ({ ...prev, transfers: prev.transfers.filter(item => item.id !== id) }));
      try {
        const [savingsTransactions, savings] = await Promise.all([
          savingsTransactionService.getAll(),
          savingsService.getAll(),
        ]);
        setData(prev => ({ ...prev, savingsTransactions, savings }));
      } catch (refreshError) {
        console.error('Transfer deleted, but linked savings progress refresh failed:', refreshError);
        toast({ variant: 'destructive', title: 'Transfer deleted, but savings progress could not refresh', description: 'Reload the app to see updated goal totals.' });
      }
    } catch (error) {
      if (isNetworkError(error)) { queueDelete('transfer', id, 'Transfer'); return; }
      console.error('Error deleting account transfer:', error);
      throw error;
    }
  };

  const addIncome = async (income: Omit<IncomeEntry, 'id'>): Promise<boolean> => {
    if (!getOnline()) { queueCreate('income', income as any, 'Income'); return true; }
    try {
      const newIncome = await incomeService.create(income);
      setData(prev => ({ ...prev, income: [newIncome, ...prev.income] }));
      return true;
    } catch (error) {
      const limitReached = getMonthlyLimitReached(error);
      if (limitReached) {
        showMonthlyLimitReached(limitReached.feature, limitReached.limit);
        return false;
      }
      if (isNetworkError(error)) { queueCreate('income', income as any, 'Income'); return true; }
      console.error('Error adding income:', error);
      toast({ variant: 'destructive', title: 'Error', description: `Failed to save income: ${plainSaveError(error)}` });
      return false;
    }
  };

  const refreshGoalAfterLinkedExpense = async (goalId: string | null | undefined) => {
    if (!goalId) return;
    try {
      const expenses = await expenseService.getAll();
      const usedAmount = expenses
        .filter(expense => expense.goalId === goalId)
        .reduce((total, expense) => total + Number(expense.amount || 0), 0);
      await savingsService.update(goalId, { used_amount: usedAmount });
      const refreshed = await savingsService.getAll();
      setData(prev => ({
        ...prev,
        expenses,
        savings: refreshed.map(goal => goal.id === goalId ? { ...goal, used_amount: usedAmount } : goal),
      }));
    } catch (e) {
      console.error('Failed to refresh goal after linked expense', e);
    }
  };

  const restoreGoal = async (id: string) => {
    if (!await canManageSavingsGoal(id)) {
      showRestrictedSavingsGoalMessage();
      return;
    }
    const goalToRestore = data.savings.find(goal => goal.id === id);
    if (goalToRestore && data.savings.some(goal => {
      if (goal.id === id || goal.name.trim().toLocaleLowerCase() !== goalToRestore.name.trim().toLocaleLowerCase()) return false;
      const usedAmount = data.expenses.filter(expense => expense.goalId === goal.id).reduce((total, expense) => total + Number(expense.amount || 0), 0);
      const remaining = Math.max(0, Number(goal.current || 0) - usedAmount);
      return (goal.status ?? 'active') === 'active' || remaining > 0;
    })) {
      toast({ variant: 'destructive', title: 'This goal name is still in use', description: 'Close the active goal or release its remaining saved amount before restoring this one.' });
      return;
    }
    if (!getOnline() || isTempId(id)) {
      queueUpdate('savingsGoal', id, { status: 'active', completed_date: null } as any, 'Savings goal');
      return;
    }
    try {
      let updated = await savingsService.update(id, { status: 'active' } as any);
      try {
        updated = await savingsService.update(id, { completed_date: null } as any);
      } catch (dateError) {
        console.warn('Could not clear completed date; apply the savings goal schema migration.', dateError);
        updated = { ...updated, completed_date: null };
      }
      setData(prev => ({
        ...prev,
        savings: prev.savings.map(g => (g.id === id ? updated : g)),
      }));
    } catch (error) {
      if (isNetworkError(error)) { queueUpdate('savingsGoal', id, { status: 'active', completed_date: null } as any, 'Savings goal'); return; }
      console.error('Error restoring goal:', error);
      const { toast: sonnerToast } = await import('sonner');
      sonnerToast.error('Failed to restore goal');
    }
  };

  const markGoalCompleted = async (id: string) => {
    if (!await canManageSavingsGoal(id)) {
      showRestrictedSavingsGoalMessage();
      return;
    }
    const goalToComplete = data.savings.find(goal => goal.id === id);
    if (!goalToComplete) return;
    if (!getOnline() || isTempId(id)) {
      queueUpdate('savingsGoal', id, { status: 'completed', completed_date: new Date().toISOString() } as any, 'Savings goal');
      return;
    }
    try {
      let updated = await savingsService.update(id, { status: 'completed' } as any);
      const completedAt = new Date().toISOString();
      try {
        updated = await savingsService.update(id, { completed_date: completedAt } as any);
      } catch (dateError) {
        console.warn('Could not save completed date; apply the savings goal schema migration.', dateError);
        updated = { ...updated, completed_date: completedAt };
      }
      setData(prev => ({
        ...prev,
        savings: prev.savings.map(g => (g.id === id ? updated : g)),
      }));
      toast({
        title: 'Goal closed',
        description: `${updated.name} moved to completed goals. You can restore it from the completed goals section.`,
      });
    } catch (error) {
      if (isNetworkError(error)) { queueUpdate('savingsGoal', id, { status: 'completed', completed_date: new Date().toISOString() } as any, 'Savings goal'); return; }
      console.error('Error marking goal completed:', error);
      toast({
        variant: 'destructive',
        title: 'Could not close goal',
        description: plainSaveError(error),
      });
    }
  };


  const overspendLockRef = React.useRef(new Set<string>());
  const refreshOverspendData = async () => {
    if (!getOnline()) return;
    try {
      const [expenses, savings, savingsTransactions, investments, investmentTransactions, transfers, lend] = await Promise.all([
        expenseService.getAll(), savingsService.getAll(), savingsTransactionService.getAll(),
        investmentService.getAll(), investmentTransactionService.getAll(), accountTransferService.getAll(),
        lendBorrowService.getAll(),
      ]);
      setData(prev => applyQueueToData({ ...prev, expenses, savings, savingsTransactions, investments, investmentTransactions, transfers, lendBorrowEntries: lend.entries, lendBorrowPayments: lend.payments }));
    } catch (error) { console.error('Overspend refresh failed:', error); }
  };
  const applyOverspendAllocations = async (expense: ExpenseEntry, allocations: OverspendAllocation[]) => {
    const markerId = isTempId(expense.id) ? expense.id.slice('offline-'.length) : expense.id;
    const marker = overspendMarker(markerId);
    for (const allocation of allocations) {
      if (allocation.kind === 'account') {
        if (!allocation.accountId || !expense.accountId) throw new Error('Choose another account for the extra amount.');
        await addAccountTransfer({ from_account_id: allocation.accountId, to_account_id: expense.accountId, amount: allocation.amount, date: expense.date, notes: `Extra amount for expense ${marker}` });
      } else if (allocation.kind === 'borrowed' || allocation.kind === 'credit_card') {
        if (!getOnline()) throw new Error('Borrowed/credit-card mapping needs internet. Connect and try again.');
        const name = allocation.personName?.trim();
        if (!name || !expense.accountId) throw new Error(allocation.kind === 'credit_card' ? 'Enter credit card name.' : 'Enter friend name.');
        await lendBorrowService.save(newClientId(), null, {
          direction: 'borrow', person_name: allocation.kind === 'credit_card' ? `Credit Card · ${name}` : name,
          principal: allocation.amount, account_id: expense.accountId, entry_date: expense.date,
          due_date: '', note: `Extra amount for expense ${marker}`, reminder_enabled: false,
        });
        await refreshLendBorrow();
      } else if (allocation.kind === 'savings_goal') {
        if (!allocation.goalId || !expense.accountId) throw new Error('Choose a savings goal for the extra amount.');
        const goal = dataRef.current.savings.find(g => g.id === allocation.goalId);
        const used = dataRef.current.expenses.filter(e => e.goalId === allocation.goalId && e.id !== expense.id).reduce((sum,e)=>sum+Number(e.amount||0),0);
        const available = goal ? Math.max(0, Number(goal.current||0)-used) : 0;
        if (!goal || !(allocation.amount>0) || allocation.amount > available + 0.005) throw new Error(`Selected savings goal has only ₹${available.toLocaleString('en-IN')} available.`);
        // Correct accounting: expense deducts full amount from paid
        // account, so other-account goal money must transfer INTO the
        // paid account first. Same-account goal money is already inside
        // it (free balance excluded it), so no transfer there. Legacy
        // goals: kept account inferred from history or chosen in form.
        const { portions, unresolved } = goalAllocationPortions(dataRef.current, allocation, expense.accountId, expense.id);
        if (unresolved > 0.005) throw new Error(`Choose which account ${goal.name} money is kept in, so the extra ₹${unresolved.toLocaleString('en-IN')} can move to the paid account. Nothing was saved.`);
        if ((!getOnline() || isTempId(allocation.goalId) || isTempId(expense.accountId)) && goal.kept_account_id && !allocation.keptAccountId) {
          const ok = await withdrawFromSavingsGoal(allocation.goalId, allocation.amount, expense.date, `Extra amount for expense ${marker}`, expense.accountId);
          if (!ok) throw new Error('Could not use the selected savings goal.');
        } else {
          const transferIds: string[] = [];
          const createdTransfers: any[] = [];
          const createdTxs: any[] = [];
          try {
            // One transfer + one deduction row per kept-account
            // portion, each naming its own from_account_id, so the
            // kept account's allocation drops by exactly its portion
            // (never the unassigned portion) and edit/delete reversal
            // restores each portion.
            for (const portion of portions) {
              let transferId: string | null = null;
              if (portion.accountId !== expense.accountId) {
                const transfer: any = await addAccountTransfer({ from_account_id: portion.accountId, to_account_id: expense.accountId, amount: portion.amount, date: expense.date, notes: `Goal money for expense ${marker}` });
                if (transfer?.id) { transferId = transfer.id; transferIds.push(transfer.id); createdTransfers.push(transfer); }
              }
              const txPayload = { savings_goal_id: allocation.goalId, amount: -portion.amount, date: expense.date, notes: `Extra amount for expense ${marker}`, account_id: expense.accountId, from_account_id: portion.accountId, destination_account_id: expense.accountId, account_transfer_id: transferId } as any;
              const tx: any = getOnline() && !isTempId(allocation.goalId)
                ? await savingsTransactionService.create(txPayload)
                : queueCreate('savingsTransaction', txPayload, 'Savings goal');
              createdTxs.push(tx);
            }
            setData(prev => ({ ...prev,
              savings: prev.savings.map(g=>g.id===allocation.goalId?{...g,current:Math.max(0,Number(g.current||0)-allocation.amount)}:g),
              savingsTransactions: [...createdTxs.filter(tx=>!prev.savingsTransactions.some(t=>t.id===tx.id)), ...prev.savingsTransactions],
              transfers: [...createdTransfers.filter(t=>!prev.transfers.some(x=>x.id===t.id)), ...prev.transfers],
            }));
          } catch (goalError) {
            for (const tx of createdTxs) await deleteSavingsTransaction(tx.id).catch(()=>undefined);
            for (const transferId of transferIds) await deleteAccountTransfer(transferId).catch(()=>undefined);
            throw new Error(`Could not use the selected savings goal. ${plainSaveError(goalError)}`);
          }
        }
      } else if (allocation.kind === 'investment') {
        if (!allocation.investmentId || !expense.accountId) throw new Error('Choose an investment for the extra amount.');
        const inv = dataRef.current.investments.find(i => i.id === allocation.investmentId);
        const investedPart = inv && Number(inv.current) > 0
          ? Math.min(Number(inv.invested || 0), allocation.amount * Number(inv.invested || 0) / Number(inv.current))
          : undefined;
        const result = await withdrawFromInvestment(allocation.investmentId, allocation.amount, expense.date, expense.accountId, investedPart);
        if (result === undefined) throw new Error('Could not sell the selected investment.');
        if (getOnline()) {
          const txs = await investmentTransactionService.getAll();
          const candidate = txs.find(t => t.investment_id === allocation.investmentId && t.date === expense.date
            && t.account_id === expense.accountId && !hasOverspendMarker(t.notes, markerId)
            && Math.abs(Number(t.notes?.match(/proceeds=([0-9.]+)/)?.[1] || 0) - allocation.amount) < 0.01);
          if (candidate) await investmentTransactionService.update(candidate.id, { notes: `${candidate.notes || ''} ${marker}`.trim() });
        }
      }
    }
    await refreshOverspendData();
  };
  const reverseOverspendAllocations = async (expenseId: string) => {
    const markerId = isTempId(expenseId) ? expenseId.slice('offline-'.length) : expenseId;
    const current = dataRef.current;
    for (const tx of (current.investmentTransactions || []).filter(t => hasOverspendMarker(t.notes, markerId))) {
      await deleteInvestmentTransaction(tx.id);
    }
    for (const tx of (current.savingsTransactions || []).filter(t => hasOverspendMarker(t.notes, markerId))) {
      if (tx.account_transfer_id) await deleteAccountTransfer(tx.account_transfer_id);
      await deleteSavingsTransaction(tx.id);
    }
    for (const entry of (current.lendBorrowEntries || []).filter(e => hasOverspendMarker(e.note, markerId))) {
      await lendBorrowService.remove(newClientId(), entry.id);
    }
    if ((current.lendBorrowEntries || []).some(e => hasOverspendMarker(e.note, markerId))) await refreshLendBorrow();
    for (const transfer of current.transfers.filter(t => hasOverspendMarker(t.notes, markerId))) {
      await deleteAccountTransfer(transfer.id);
    }
    await refreshOverspendData();
  };

  const addExpense = async (expense: Omit<ExpenseEntry, 'id'>) => {
    const { overspendAllocations = [], ...expenseOnly } = expense;
    // Every entry path (split, AI, Waiting Approval, quick add, local
    // recurring) stops here instead of silently going minus. The full
    // Add/Edit expense form is where the extra amount gets mapped.
    if (expense.accountId && !overspendAllocations.length) {
      const available = expenseAvailableBalance(dataRef.current, expense.accountId, expense.date);
      const extra = Math.round((Number(expense.amount || 0) - available) * 100) / 100;
      if (extra > 0.005) {
        toast({ variant: 'destructive', title: `Extra ₹${extra.toLocaleString('en-IN')} needs mapping`, description: 'This account does not have enough free money. Open Add expense and choose where the extra came from — nothing was saved.' });
        return undefined;
      }
    }
    if (overspendAllocations.some(a => !getOnline() && (a.kind === 'borrowed' || a.kind === 'credit_card'))) {
      toast({ variant: 'destructive', title: 'Internet needed', description: 'Borrowed/credit-card mapping needs internet. Connect and try again.' });
      return undefined;
    }
    const unresolvedGoal = expense.accountId ? overspendAllocations.find(a => a.kind === 'savings_goal'
      && goalAllocationPortions(dataRef.current, a, expense.accountId!).unresolved > 0.005) : undefined;
    if (unresolvedGoal) {
      const goalName = dataRef.current.savings.find(g => g.id === unresolvedGoal.goalId)?.name || 'Savings goal';
      toast({ variant: 'destructive', title: 'Choose goal kept account', description: `Choose which account ${goalName} money is kept in. Nothing was saved.` });
      return undefined;
    }
    const lockKey = `add:${expenseOnly.date}:${expenseOnly.amount}:${expenseOnly.accountId}:${expenseOnly.category}:${expenseOnly.notes}`;
    if (overspendLockRef.current.has(lockKey)) return undefined;
    overspendLockRef.current.add(lockKey);
    try {
      let newExpense: ExpenseEntry;
      if (!getOnline()) {
        newExpense = queueCreate('expense', expenseOnly as any, 'Expense') as ExpenseEntry;
      } else {
        const monthlyLimit = await getMonthlyExpenseLimitReached();
        if (monthlyLimit !== null) { showMonthlyLimitReached('transaction', monthlyLimit); return undefined; }
        newExpense = await expenseService.create(expenseOnly);
        setData(prev => ({ ...prev, expenses: [newExpense, ...prev.expenses] }));
      }
      try {
        if (overspendAllocations.length) await applyOverspendAllocations(newExpense, overspendAllocations);
      } catch (allocationError) {
        await reverseOverspendAllocations(newExpense.id).catch(() => undefined);
        if (getOnline() && !isTempId(newExpense.id)) await expenseService.delete(newExpense.id).catch(() => undefined);
        setData(prev => ({ ...prev, expenses: prev.expenses.filter(e => e.id !== newExpense.id) }));
        throw allocationError;
      }
      await refreshGoalAfterLinkedExpense(newExpense.goalId ?? null);
      return newExpense;
    } catch (error) {
      const limitReached = getMonthlyLimitReached(error);
      if (limitReached) { showMonthlyLimitReached(limitReached.feature, limitReached.limit); return undefined; }
      if (isNetworkError(error) && !overspendAllocations.length) return queueCreate('expense', expenseOnly as any, 'Expense') as ExpenseEntry;
      console.error('Error adding expense:', error);
      toast({ variant: 'destructive', title: 'Error', description: `Failed to save expense: ${plainSaveError(error)}` });
      return undefined;
    } finally { overspendLockRef.current.delete(lockKey); }
  };

  const addSavingsGoal = async (savings: Omit<SavingsGoal, 'id'>): Promise<boolean | SavingsGoal> => {
    if (!getOnline()) return queueCreate('savingsGoal', savings as any, 'Savings goal') as SavingsGoal;
    try {
      const limit = await getActiveSavingsGoalLimitReached();
      if (limit !== null) {
        showPlanLimitReached({ feature: 'savings-goals', limit });
        return false;
      }
    } catch (error) {
      if (!isNetworkError(error)) {
        console.error('Could not check savings goal limit:', error);
        toast({ variant: 'destructive', title: 'Could not check savings goal limit', description: 'Try again before creating this goal.' });
        return false;
      }
    }

    const nameStillInUse = data.savings.some(goal => {
      if (goal.name.trim().toLocaleLowerCase() !== savings.name.trim().toLocaleLowerCase()) return false;
      const usedAmount = data.expenses.filter(expense => expense.goalId === goal.id).reduce((total, expense) => total + Number(expense.amount || 0), 0);
      const remaining = Math.max(0, Number(goal.current || 0) - usedAmount);
      return (goal.status ?? 'active') === 'active' || remaining > 0;
    });
    if (nameStillInUse) {
      toast({ variant: 'destructive', title: 'Goal name still has an active balance', description: 'Close the active goal and withdraw or spend its remaining saved amount before reusing the name.' });
      return false;
    }
    try {
      const newSavings = await savingsService.create(savings);
      setData(prev => ({
        ...prev,
        savings: [newSavings, ...prev.savings]
      }));
      return newSavings;
    } catch (error) {
      console.error('Error adding savings goal:', error);
      const limitReached = getSavingsGoalLimitReached(error);
      if (limitReached !== null) {
        showPlanLimitReached({ feature: 'savings-goals', limit: limitReached });
        return false;
      }
      if (isNetworkError(error)) return queueCreate('savingsGoal', savings as any, 'Savings goal') as SavingsGoal;
      toast({ variant: 'destructive', title: 'Error', description: `Failed to save savings goal: ${plainSaveError(error)}` });
      return false;
    }
  };

  const canManageSavingsGoal = async (goalId: string): Promise<boolean> => {
    if (!getOnline() || isTempId(goalId)) return true;
    try {
      const limit = await getSavingsGoalLimit();
      if (limit === null) return true;
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) return false;
      const { data: goals, error } = await supabase.from('savings_goals')
        .select('id,created_at').eq('user_id', authData.user.id).eq('status', 'active')
        .order('created_at', { ascending: true }).order('id', { ascending: true });
      if (error) throw error;
      return (goals ?? []).slice(0, limit).some(goal => goal.id === goalId);
    } catch (error) {
      if (isNetworkError(error)) return true;
      console.error('Could not check savings goal access:', error);
      toast({ variant: 'destructive', title: 'Could not check goal access', description: 'Try again before changing this savings goal.' });
      return false;
    }
  };

  const showRestrictedSavingsGoalMessage = () => toast({
    variant: 'destructive',
    title: 'Savings goal is read-only',
    description: `${READ_ONLY_SAVINGS_COPY} ${PAID_PLANS_NOT_OPEN}`,
  });

  const canManageInvestment = async (investmentId: string): Promise<boolean> => {
    if (!getOnline() || isTempId(investmentId)) return true;
    try {
      const limit = await getInvestmentLimit();
      if (limit === null) return true;
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) return false;
      const { data: investments, error } = await supabase.from('investment_entries')
        .select('id,created_at').eq('user_id', authData.user.id)
        .order('created_at', { ascending: true, nullsFirst: true }).order('id', { ascending: true });
      if (error) throw error;
      return (investments ?? []).slice(0, limit).some(investment => investment.id === investmentId);
    } catch (error) {
      if (isNetworkError(error)) return true;
      console.error('Could not check investment access:', error);
      toast({ variant: 'destructive', title: 'Could not check investment access', description: 'Try again before changing this investment.' });
      return false;
    }
  };

  const showRestrictedInvestmentMessage = () => toast({
    variant: 'destructive',
    title: 'Investment is read-only',
    description: `${READ_ONLY_INVESTMENTS_COPY} ${PAID_PLANS_NOT_OPEN}`,
  });

  const addInvestment = async (investment: Omit<InvestmentEntry, 'id'>, showToast: boolean = true) => {
    if (!getOnline()) return queueCreate('investment', investment as any, 'Investment') as InvestmentEntry;
    try {
      const limit = await getInvestmentLimitReachedForUser();
      if (limit !== null) {
        if (!showToast) throw new Error(`Investment limit reached (${limit} records). ${planLimitHeadline({ feature: 'investments', limit })}. Existing data is safe.`);
        showPlanLimitReached({ feature: 'investments', limit });
        return undefined;
      }
    } catch (error) {
      if (isNetworkError(error)) return queueCreate('investment', investment as any, 'Investment') as InvestmentEntry;
      if (!showToast) throw error;
      console.error('Could not check investment limit:', error);
      toast({ variant: 'destructive', title: 'Could not check investment limit', description: 'Try again before creating this investment.' });
      return undefined;
    }

    try {
      const newInvestment = await investmentService.create(investment);
      
      // Add the new investment to local state
      setData(prev => ({
        ...prev,
        investments: [newInvestment, ...prev.investments]
      }));
      
      if (showToast) toast({
        title: "Success",
        description: "Investment created successfully. Use Monthly Update to record contributions and performance.",
      });
      return newInvestment;
    } catch (error) {
      console.error('Error adding investment:', error);
      const limitReached = getInvestmentLimitReached(error);
      if (limitReached !== null) {
        if (!showToast) throw error;
        showPlanLimitReached({ feature: 'investments', limit: limitReached });
        return undefined;
      }
      if (isNetworkError(error)) return queueCreate('investment', investment as any, 'Investment') as InvestmentEntry;
      if (!showToast) throw error;
      toast({ variant: 'destructive', title: 'Error', description: `Failed to save investment: ${plainSaveError(error)}` });
      return undefined;
    }
  };

  const addInvestmentAssetDetails = async (details: Omit<InvestmentAssetDetails, 'user_id'>): Promise<boolean> => {
    if (!getOnline() || isTempId(details.investment_id)) {
      enqueueOp({ entity: 'investmentAssetDetails', action: 'create', payload: details as any });
      setData(prev => ({ ...prev, investmentAssetDetails: [...prev.investmentAssetDetails.filter(d => d.investment_id !== details.investment_id), details as InvestmentAssetDetails] }));
      savedOfflineToast('Investment details');
      return true;
    }
    try {
      await investmentAssetDetailsService.create(details);
      const investmentAssetDetails = await investmentAssetDetailsService.getAll();
      setData(prev => ({ ...prev, investmentAssetDetails }));
      return true;
    } catch (error) {
      if (isNetworkError(error)) {
        enqueueOp({ entity: 'investmentAssetDetails', action: 'create', payload: details as any });
        setData(prev => ({ ...prev, investmentAssetDetails: [...prev.investmentAssetDetails.filter(d => d.investment_id !== details.investment_id), details as InvestmentAssetDetails] }));
        savedOfflineToast('Investment details');
        return true;
      }
      console.error('Error enabling detailed investment tracking:', error);
      toast({
        variant: 'destructive',
        title: 'Could not enable detailed tracking',
        description: plainSaveError(error),
      });
      return false;
    }
  };

  const updateInvestmentAssetDetails = async (
    investmentId: string,
    fields: Partial<Omit<InvestmentAssetDetails, 'investment_id' | 'user_id'>>,
  ): Promise<boolean> => {
    if (!getOnline() || isTempId(investmentId)) {
      enqueueOp({ entity: 'investmentAssetDetails', action: 'update', targetId: investmentId, payload: { investment_id: investmentId, fields }, before: dataRef.current.investmentAssetDetails.find((d) => d.investment_id === investmentId) as any });
      setData(prev => ({ ...prev, investmentAssetDetails: prev.investmentAssetDetails.map(d => d.investment_id === investmentId ? { ...d, ...fields } : d) }));
      savedOfflineToast('Investment details');
      return true;
    }
    try {
      await investmentAssetDetailsService.update(investmentId, fields);
      const investmentAssetDetails = await investmentAssetDetailsService.getAll();
      setData(prev => ({ ...prev, investmentAssetDetails }));
      return true;
    } catch (error) {
      if (isNetworkError(error)) {
        enqueueOp({ entity: 'investmentAssetDetails', action: 'update', targetId: investmentId, payload: { investment_id: investmentId, fields }, before: dataRef.current.investmentAssetDetails.find((d) => d.investment_id === investmentId) as any });
        setData(prev => ({ ...prev, investmentAssetDetails: prev.investmentAssetDetails.map(d => d.investment_id === investmentId ? { ...d, ...fields } : d) }));
        savedOfflineToast('Investment details');
        return true;
      }
      console.error('Error updating investment details:', error);
      toast({ variant: 'destructive', title: 'Could not update investment details', description: plainSaveError(error) });
      return false;
    }
  };

  const addInvestmentAssetEvent = async (
    event: Omit<InvestmentAssetEvent, 'id' | 'user_id' | 'created_at'>,
    providedOperationId?: string,
  ): Promise<boolean> => {
    let investment = data.investments.find(item => item.id === event.investment_id);
    let details = data.investmentAssetDetails.find(item => item.investment_id === event.investment_id);
    if ((!investment || !details) && getOnline()) {
      try {
        const [investments, assetDetails] = await Promise.all([
          investmentService.getAll(),
          investmentAssetDetailsService.getAll(),
        ]);
        investment = investment ?? investments.find(item => item.id === event.investment_id);
        details = details ?? assetDetails.find(item => item.investment_id === event.investment_id);
      } catch (error) {
        console.error('Could not refresh detailed investment setup:', error);
        toast({
          variant: 'destructive',
          title: 'Could not load detailed investment',
          description: plainSaveError(error),
        });
        return false;
      }
    }
    if (!investment || !details) {
      toast({
        variant: 'destructive',
        title: 'Detailed investment not found',
        description: 'The investment or its tracking details could not be found. Refresh the page and try again.',
      });
      return false;
    }
    if (event.event_type !== 'sale' && !await canManageInvestment(event.investment_id)) {
      showRestrictedInvestmentMessage();
      return false;
    }

    if (!getOnline() || isTempId(event.investment_id)) {
      const provisional = { ...event, id: 'pending', user_id: '', created_at: new Date().toISOString() } as InvestmentAssetEvent;
      const metrics = calculateInvestmentAssetMetrics(investment, details, [...data.investmentAssetEvents.filter(i => i.investment_id === event.investment_id), provisional]);
      const clientId = providedOperationId ?? newClientId(); const tempId = tempIdFor(clientId);
      enqueueOp({ entity: 'investmentAssetEvent', action: 'create', tempId, clientId, operationId: clientId, opId: clientId, payload: event as any, meta: { invested: metrics.invested, current: metrics.currentValue, beforeInvested: investment.invested, beforeCurrent: investment.current } });
      setData(prev => ({
        ...prev,
        investmentAssetEvents: [...prev.investmentAssetEvents, { ...provisional, id: tempId }],
        investments: prev.investments.map(i => i.id === investment.id ? { ...i, invested: metrics.invested, current: metrics.currentValue } : i),
      }));
      savedOfflineToast('Investment transaction');
      return true;
    }
    // Caller may pass a stable id so tapping Save again after a failure
    // replays the SAME operation server-side instead of duplicating it.
    const operationId = providedOperationId ?? newClientId();
    let fallbackAttempted = false;
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error('Authentication is required.');
      const currentAssetEvents = await investmentAssetEventService.getAll();
      const provisionalEvent: InvestmentAssetEvent = {
        ...event,
        id: `pending-${Date.now()}`,
        user_id: authData.user.id,
        created_at: new Date().toISOString(),
      };
      const relatedEvents = currentAssetEvents.filter(item => item.investment_id === event.investment_id);
      const metrics = calculateInvestmentAssetMetrics(investment, details, [...relatedEvents, provisionalEvent]);
      const savedEvent = await investmentAssetEventService.create(event, metrics.invested, metrics.currentValue, operationId, {
        onFallbackAttempt: () => { fallbackAttempted = true; },
      });
      setData(prev => ({
        ...prev,
        investmentAssetDetails: prev.investmentAssetDetails.some(item => item.investment_id === details.investment_id)
          ? prev.investmentAssetDetails
          : [...prev.investmentAssetDetails, details],
        investmentAssetEvents: [...prev.investmentAssetEvents.filter(item => item.id !== savedEvent.id), savedEvent],
        investments: prev.investments.some(item => item.id === investment?.id)
          ? prev.investments.map(item => item.id === investment?.id
            ? { ...item, invested: metrics.invested, current: metrics.currentValue }
            : item)
          : [{ ...investment, invested: metrics.invested, current: metrics.currentValue }, ...prev.investments],
      }));

      try {
        const [investments, investmentAssetDetails, investmentAssetEvents] = await Promise.all([
          investmentService.getAll(),
          investmentAssetDetailsService.getAll(),
          investmentAssetEventService.getAll(),
        ]);
        setData(prev => ({ ...prev, investments, investmentAssetDetails, investmentAssetEvents }));
      } catch (refreshError) {
        console.error('Investment transaction saved but refresh failed:', refreshError);
        toast({
          variant: 'destructive',
          title: 'Transaction saved, but refresh failed',
          description: 'Reload the page to see the latest investment totals and history.',
        });
      }
      return true;
    } catch (error) {
      if (isNetworkError(error)) {
        const provisional = { ...event, id: 'pending', user_id: '', created_at: new Date().toISOString() } as InvestmentAssetEvent;
        const metrics = calculateInvestmentAssetMetrics(investment, details, [...data.investmentAssetEvents.filter(i => i.investment_id === event.investment_id), provisional]);
        const clientId = operationId; const tempId = tempIdFor(clientId);
        enqueueOp({ entity: 'investmentAssetEvent', action: 'create', tempId, clientId, operationId, opId: operationId, uncertain: true, attemptedAt: Date.now(), payload: event as any, meta: { invested: metrics.invested, current: metrics.currentValue, beforeInvested: investment.invested, beforeCurrent: investment.current, fallbackAttempted } });
        setData(prev => ({
          ...prev,
          investmentAssetEvents: [...prev.investmentAssetEvents, { ...provisional, id: tempId }],
          investments: prev.investments.map(i => i.id === investment.id ? { ...i, invested: metrics.invested, current: metrics.currentValue } : i),
        }));
        savedOfflineToast('Investment transaction');
        return true;
      }
      console.error('Error recording detailed investment transaction:', error);
      if (isRestrictedInvestmentError(error)) showRestrictedInvestmentMessage();
      else toast({
        variant: 'destructive',
        title: 'Could not save investment transaction',
        description: plainSaveError(error),
      });
      return false;
    }
  };

  const refreshInvestmentAssetData = async () => {
    const [investments, investmentAssetDetails, investmentAssetEvents] = await Promise.all([
      investmentService.getAll(),
      investmentAssetDetailsService.getAll(),
      investmentAssetEventService.getAll(),
    ]);
    setData(prev => ({ ...prev, investments, investmentAssetDetails, investmentAssetEvents }));
  };

  const updateInvestmentAssetEvent = async (
    eventId: string,
    event: Omit<InvestmentAssetEvent, 'id' | 'user_id' | 'created_at'>,
  ): Promise<boolean> => {
    try {
      const investment = data.investments.find(item => item.id === event.investment_id);
      const details = data.investmentAssetDetails.find(item => item.investment_id === event.investment_id);
      if (!investment || !details) throw new Error('Detailed investment not found. Refresh and try again.');
      const relatedEvents = data.investmentAssetEvents
        .filter(item => item.investment_id === event.investment_id)
        .map(item => item.id === eventId ? { ...item, ...event } : item);
      const metrics = calculateInvestmentAssetMetrics(investment, details, relatedEvents);
      if (!getOnline() || isTempId(eventId) || isTempId(event.investment_id)) {
        enqueueOp({ entity: 'investmentAssetEvent', action: 'update', targetId: eventId, payload: event as any, before: snapshotRow('investmentAssetEvent', eventId), meta: { invested: metrics.invested, current: metrics.currentValue, beforeInvested: investment.invested, beforeCurrent: investment.current } });
        setData(prev => ({
          ...prev,
          investmentAssetEvents: prev.investmentAssetEvents.map(i => i.id === eventId ? { ...i, ...event } : i),
          investments: prev.investments.map(i => i.id === investment.id ? { ...i, invested: metrics.invested, current: metrics.currentValue } : i),
        }));
        savedOfflineToast('Investment transaction');
        return true;
      }
      await investmentAssetEventService.update(eventId, event, metrics.invested, metrics.currentValue);
      await refreshInvestmentAssetData();
      return true;
    } catch (error) {
      if (isNetworkError(error)) {
        const investment = data.investments.find(item => item.id === event.investment_id);
        const details = data.investmentAssetDetails.find(item => item.investment_id === event.investment_id);
        if (investment && details) {
          const related = data.investmentAssetEvents.filter(i => i.investment_id === event.investment_id).map(i => i.id === eventId ? { ...i, ...event } : i);
          const metrics = calculateInvestmentAssetMetrics(investment, details, related);
          enqueueOp({ entity: 'investmentAssetEvent', action: 'update', targetId: eventId, payload: event as any, before: snapshotRow('investmentAssetEvent', eventId), meta: { invested: metrics.invested, current: metrics.currentValue, beforeInvested: investment.invested, beforeCurrent: investment.current } });
          setData(prev => ({ ...prev, investmentAssetEvents: prev.investmentAssetEvents.map(i => i.id === eventId ? { ...i, ...event } : i), investments: prev.investments.map(i => i.id === investment.id ? { ...i, invested: metrics.invested, current: metrics.currentValue } : i) }));
          savedOfflineToast('Investment transaction');
          return true;
        }
      }
      console.error('Error updating investment transaction:', error);
      toast({ variant: 'destructive', title: 'Could not update transaction', description: plainSaveError(error) });
      return false;
    }
  };

  const deleteInvestmentAssetEvent = async (eventId: string): Promise<boolean> => {
    if (!getOnline() || isTempId(eventId)) {
      const existing = data.investmentAssetEvents.find(i => i.id === eventId);
      queueDelete('investmentAssetEvent', eventId, 'Investment transaction');
      if (existing) {
        const investment = data.investments.find(i => i.id === existing.investment_id);
        const details = data.investmentAssetDetails.find(d => d.investment_id === existing.investment_id);
        if (investment && details) {
          const metrics = calculateInvestmentAssetMetrics(investment, details, data.investmentAssetEvents.filter(i => i.investment_id === existing.investment_id && i.id !== eventId));
          setData(prev => ({ ...prev, investments: prev.investments.map(i => i.id === investment.id ? { ...i, invested: metrics.invested, current: metrics.currentValue } : i) }));
        }
      }
      return true;
    }
    try {
      await investmentAssetEventService.delete(eventId);
      await refreshInvestmentAssetData();
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueDelete('investmentAssetEvent', eventId, 'Investment transaction'); return true; }
      console.error('Error deleting investment transaction:', error);
      toast({ variant: 'destructive', title: 'Could not delete transaction', description: plainSaveError(error) });
      return false;
    }
  };

  const addInvestmentTransaction = async (transaction: Omit<InvestmentTransaction, 'id'>, showToast: boolean = true) => {
    if (data.investmentAssetDetails.some(details => details.investment_id === transaction.investment_id)) {
      const error = new Error('Use detailed purchase, sale, or valuation actions for this investment.');
      if (!showToast) throw error;
      toast({ variant: 'destructive', title: 'Use detailed investment actions', description: error.message });
      return;
    }
    if (!await canManageInvestment(transaction.investment_id)) {
      const error = new Error('Investment is read-only on your current plan.');
      showRestrictedInvestmentMessage();
      if (!showToast) throw error;
      return;
    }

    if (!getOnline() || isTempId(transaction.investment_id)) {
      const local = queueCreate('investmentTransaction', transaction as any, 'Investment contribution');
      setData(prev => ({ ...prev, investments: prev.investments.map(i => i.id === transaction.investment_id ? { ...i, invested: Number(i.invested || 0) + Number(transaction.amount || 0), current: Number(i.current || 0) + Number(transaction.amount || 0) } : i) }));
      return local as any;
    }
    try {
      const newTransaction = await investmentTransactionService.create(transaction);
      setData(prev => ({
        ...prev,
        investmentTransactions: [newTransaction, ...prev.investmentTransactions]
      }));
      
      // Batch callers (statement import) pass showToast=false and refresh
      // once at the end; refreshing all investments+budgets per row made
      // import take minutes and appear stuck.
      if (showToast) {
        try {
          const [updatedInvestments, updatedBudgets] = await Promise.all([
            investmentService.getAll(), budgetService.getAll(),
          ]);
          setData(prev => ({ ...prev, investments: updatedInvestments, budgets: updatedBudgets }));
        } catch (refreshError) {
          console.error('Error refreshing investment data:', refreshError);
        }
      }
      
      if (showToast) {
        toast({
          title: "Success",
          description: "Investment monthly update saved successfully",
        });
      }
    } catch (error) {
      if (isNetworkError(error)) {
        const local = queueCreate('investmentTransaction', transaction as any, 'Investment contribution');
        setData(prev => ({ ...prev, investments: prev.investments.map(i => i.id === transaction.investment_id ? { ...i, invested: Number(i.invested || 0) + Number(transaction.amount || 0), current: Number(i.current || 0) + Number(transaction.amount || 0) } : i) }));
        return local as any;
      }
      console.error('Error adding investment transaction:', error);
      if (!showToast) throw error;
      if (isRestrictedInvestmentError(error)) {
        showRestrictedInvestmentMessage();
        return;
      }
      toast({
        title: "Error",
        description: "Failed to add money to investment",
        variant: "destructive",
      });
    }
  };

  const updateInvestmentTransaction = async (id: string, transaction: Partial<InvestmentTransaction>, showToast: boolean = true) => {
    const existingTransaction = data.investmentTransactions.find(item => item.id === id);
    if (existingTransaction && data.investmentAssetDetails.some(details => details.investment_id === existingTransaction.investment_id)) {
      if (showToast) toast({
        variant: 'destructive',
        title: 'Detailed investment history is read-only',
        description: 'Record a new purchase, sale, or valuation instead of changing its preserved legacy history.',
      });
      return false;
    }
    if (!existingTransaction || !await canManageInvestment(existingTransaction.investment_id)
      || (transaction.investment_id !== undefined
        && transaction.investment_id !== existingTransaction.investment_id
        && !await canManageInvestment(transaction.investment_id))) {
      showRestrictedInvestmentMessage();
      return false;
    }

    if (!getOnline() || isTempId(id)) {
      queueUpdate('investmentTransaction', id, transaction as any, 'Investment contribution');
      const delta = Number(transaction.amount ?? existingTransaction.amount) - Number(existingTransaction.amount || 0);
      setData(prev => ({ ...prev, investments: prev.investments.map(i => i.id === existingTransaction.investment_id ? { ...i, invested: Number(i.invested || 0) + delta, current: Number(i.current || 0) + delta } : i) }));
      return true;
    }
    try {
      const updatedTransaction = await investmentTransactionService.update(id, transaction);
      setData(prev => ({
        ...prev,
        investmentTransactions: prev.investmentTransactions.map(t => 
          t.id === id ? updatedTransaction : t
        )
      }));
      
      // Batch callers (statement import) pass showToast=false and refresh
      // once at the end; refreshing all investments+budgets per row made
      // import take minutes and appear stuck.
      if (showToast) {
        try {
          const [updatedInvestments, updatedBudgets] = await Promise.all([
            investmentService.getAll(), budgetService.getAll(),
          ]);
          setData(prev => ({ ...prev, investments: updatedInvestments, budgets: updatedBudgets }));
        } catch (refreshError) {
          console.error('Error refreshing investment data:', refreshError);
        }
      }
      
      if (showToast) toast({
        title: "Success",
        description: "Investment monthly update updated successfully",
      });
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueUpdate('investmentTransaction', id, transaction as any, 'Investment contribution'); return true; }
      console.error('Error updating investment transaction:', error);
      if (!showToast) throw error;
      if (isRestrictedInvestmentError(error)) {
        showRestrictedInvestmentMessage();
        return false;
      }
      toast({
        title: "Error",
        description: "Failed to update investment transaction",
        variant: "destructive",
      });
      return false;
    }
  };

  const deleteInvestmentTransaction = async (id: string) => {
    const transaction = data.investmentTransactions.find(item => item.id === id);
    if (transaction && data.investmentAssetDetails.some(details => details.investment_id === transaction.investment_id)) {
      toast({
        variant: 'destructive',
        title: 'Detailed investment history is preserved',
        description: 'Delete the entire investment if you no longer want to keep its history.',
      });
      return;
    }
    if (!transaction || !await canManageInvestment(transaction.investment_id)) {
      showRestrictedInvestmentMessage();
      return;
    }

    if (!getOnline() || isTempId(id)) {
      queueDelete('investmentTransaction', id, 'Investment contribution');
      setData(prev => ({ ...prev, investments: prev.investments.map(i => i.id === transaction.investment_id ? { ...i, invested: Number(i.invested || 0) - Number(transaction.amount || 0), current: Number(i.current || 0) - Number(transaction.amount || 0) } : i) }));
      return;
    }
    try {
      await investmentTransactionService.delete(id);
      setData(prev => ({
        ...prev,
        investmentTransactions: prev.investmentTransactions.filter(t => t.id !== id)
      }));
      
      // Batch callers (statement import) pass showToast=false and refresh
      // once at the end; refreshing all investments+budgets per row made
      // import take minutes and appear stuck.
      if (showToast) {
        try {
          const [updatedInvestments, updatedBudgets] = await Promise.all([
            investmentService.getAll(), budgetService.getAll(),
          ]);
          setData(prev => ({ ...prev, investments: updatedInvestments, budgets: updatedBudgets }));
        } catch (refreshError) {
          console.error('Error refreshing investment data:', refreshError);
        }
      }
      
      toast({
        title: "Success",
        description: "Investment transaction deleted successfully",
      });
    } catch (error) {
      if (isNetworkError(error)) { queueDelete('investmentTransaction', id, 'Investment contribution'); return; }
      console.error('Error deleting investment transaction:', error);
      if (isRestrictedInvestmentError(error)) {
        showRestrictedInvestmentMessage();
        return;
      }
      toast({
        title: "Error",
        description: "Failed to delete investment transaction",
        variant: "destructive",
      });
    }
  };

  const getInvestmentTransactions = (investmentId: string): InvestmentTransaction[] => {
    return data.investmentTransactions.filter(t => t.investment_id === investmentId);
  };

  const withdrawFromInvestment = async (investmentId: string, proceeds: number, date: string, accountId?: string | null, investedAmount?: number | null): Promise<number | undefined> => {
    const operationId = newClientId();
    const rpcArgs = {
      target_investment_id: investmentId,
      proceeds_amount: proceeds,
      withdrawal_date: date,
      target_account_id: accountId ?? null,
      invested_amount: investedAmount ?? null,
    };
    const investment = data.investments.find(i => i.id === investmentId);
    const investedPart = investedAmount ?? Math.min(Number(investment?.invested || 0), proceeds);
    const applyLocally = () => setData(prev => ({ ...prev, investments: prev.investments.map(i => i.id === investmentId ? { ...i, invested: Math.max(0, Number(i.invested || 0) - investedPart), current: Math.max(0, Number(i.current || 0) - proceeds) } : i) }));
    if (!getOnline() || isTempId(investmentId)) {
      queueRpc('investment', rpcArgs, 'Investment withdrawal', { investedPart }, operationId);
      applyLocally();
      return proceeds - investedPart;
    }
    let fallbackAttempted = false;
    try {
      const realizedProfitLoss = await callIdempotentRpc<number>('withdraw_from_investment', rpcArgs, operationId, {
        onFallbackAttempt: () => { fallbackAttempted = true; },
      });

      try {
        const [investments, investmentTransactions, budgets] = await Promise.all([
          investmentService.getAll(),
          investmentTransactionService.getAll(),
          budgetService.getAll(),
        ]);
        setData(prev => ({ ...prev, investments, investmentTransactions, budgets }));
      } catch (refreshError) {
        console.error('Investment withdrawal saved but financial data refresh failed:', refreshError);
        toast({
          variant: 'destructive',
          title: 'Withdrawal saved, but refresh failed',
          description: 'Reload the page to see the updated investment balance and transaction history.',
        });
      }
      return Number(realizedProfitLoss);
    } catch (error) {
      if (isNetworkError(error)) {
        // Outcome unknown: queue with the SAME operation id. Replay hits
        // the idempotent wrapper (or verifies server state first), so a
        // withdrawal that already committed is never applied twice.
        queueRpc('investment', rpcArgs, 'Investment withdrawal', { investedPart, fallbackAttempted }, operationId, true);
        applyLocally();
        return proceeds - investedPart;
      }
      console.error('Error withdrawing from investment:', error);
      toast({
        variant: 'destructive',
        title: 'Could not withdraw from investment',
        description: plainSaveError(error),
      });
      return undefined;
    }
  };

  const addSavingsTransaction = async (transaction: Omit<SavingsTransaction, 'id'>) => {
    if (!await canManageSavingsGoal(transaction.savings_goal_id)) {
      showRestrictedSavingsGoalMessage();
      return false;
    }
    const destinationId = transaction.destination_account_id ?? null;
    // Legacy callers without a kept-in account keep the old direct row.
    if (!destinationId) {
      if (!getOnline() || isTempId(transaction.savings_goal_id)) {
        queueCreate('savingsTransaction', transaction as any, 'Savings deposit');
        setData(prev => ({ ...prev, savings: prev.savings.map(g => g.id === transaction.savings_goal_id ? { ...g, current: Number(g.current || 0) + Number(transaction.amount || 0) } : g) }));
        return true;
      }
      try {
        const newTransaction = await savingsTransactionService.create(transaction);
        setData(prev => ({ ...prev, savingsTransactions: [newTransaction, ...prev.savingsTransactions] }));
        const updatedSavings = await savingsService.getAll().catch(() => null);
        if (updatedSavings) setData(prev => ({ ...prev, savings: updatedSavings }));
        toast({ title: "Success", description: "Money added to savings goal successfully" });
        return true;
      } catch (error) {
        if (isNetworkError(error)) {
          queueCreate('savingsTransaction', transaction as any, 'Savings deposit');
          setData(prev => ({ ...prev, savings: prev.savings.map(g => g.id === transaction.savings_goal_id ? { ...g, current: Number(g.current || 0) + Number(transaction.amount || 0) } : g) }));
          return true;
        }
        if (isRestrictedSavingsGoalError(error)) { showRestrictedSavingsGoalMessage(); return false; }
        toast({ title: "Error", description: "Failed to add money to savings goal", variant: "destructive" });
        return false;
      }
    }
    // Where-kept flow: one atomic idempotent RPC (transfer + goal
    // allocation + kept account), queued as ONE op offline so a retry
    // can never create the transfer without the allocation or twice.
    const goal = data.savings.find(g => g.id === transaction.savings_goal_id);
    const destination = data.accounts.find(a => a.id === destinationId && a.isActive);
    const from = transaction.from_account_id
      ? data.accounts.find(a => a.id === transaction.from_account_id && a.isActive)
      : undefined;
    if (!goal || !destination || (transaction.from_account_id && !from)) {
      toast({ variant: 'destructive', title: 'Choose where it is kept', description: 'Select the account this savings money is kept in.' });
      return false;
    }
    const operationId = newClientId();
    const rpcArgs = {
      goal_id: transaction.savings_goal_id,
      add_amount: Number(transaction.amount || 0),
      add_date: transaction.date,
      add_notes: transaction.notes?.trim() || null,
      from_account_id: from?.id ?? null,
      destination_account_id: destination.id,
      linked_note_id: transaction.linked_note_id ?? null,
    };
    const applyLocally = () => setData(prev => ({
      ...prev,
      savings: prev.savings.map(g => g.id === goal.id
        ? { ...g, current: Number(g.current || 0) + rpcArgs.add_amount, kept_account_id: destination.id } : g),
      savingsTransactions: prev.savingsTransactions.some(t => t.id === `temp-savings-add-${operationId}`)
        ? prev.savingsTransactions
        : [{
          id: `temp-savings-add-${operationId}`,
          savings_goal_id: goal.id, amount: rpcArgs.add_amount, date: rpcArgs.add_date,
          notes: rpcArgs.add_notes || `Added to ${goal.name}`,
          account_id: destination.id, from_account_id: from?.id ?? null,
          destination_account_id: destination.id, linked_note_id: rpcArgs.linked_note_id,
        }, ...prev.savingsTransactions],
      transfers: from && from.id !== destination.id && !prev.transfers.some(t => t.id === `temp-savings-transfer-${operationId}`)
        ? [{ id: `temp-savings-transfer-${operationId}`, from_account_id: from.id, to_account_id: destination.id, savings_goal_id: null, amount: rpcArgs.add_amount, date: rpcArgs.add_date, notes: 'Transfer for savings goal' }, ...prev.transfers]
        : prev.transfers,
    }));
    const label = `₹${rpcArgs.add_amount.toLocaleString('en-IN')} to ${goal.name} kept in ${destination.name}`;
    if (!getOnline() || isTempId(goal.id) || isTempId(destination.id) || (from && isTempId(from.id))) {
      queueRpc('savingsGoal', rpcArgs, label, { kind: 'add_savings_money' }, operationId);
      applyLocally();
      return true;
    }
    try {
      await callIdempotentRpc('add_savings_money', rpcArgs, operationId);
      applyLocally();
      try {
        const [savings, savingsTransactions, transfers, budgets] = await Promise.all([
          savingsService.getAll(), savingsTransactionService.getAll(),
          accountTransferService.getAll(), budgetService.getAll(),
        ]);
        setData(prev => ({ ...prev, savings, savingsTransactions, transfers, budgets }));
      } catch (refreshError) {
        console.error('Savings add saved but refresh failed:', refreshError);
      }
      toast({ title: "Success", description: `Money added to ${goal.name}, kept in ${destination.name}.` });
      return true;
    } catch (error) {
      if (isNetworkError(error)) {
        queueRpc('savingsGoal', rpcArgs, label, { kind: 'add_savings_money' }, operationId, true);
        applyLocally();
        return true;
      }
      if (isRestrictedSavingsGoalError(error)) { showRestrictedSavingsGoalMessage(); return false; }
      console.error('Error adding savings transaction:', error);
      toast({ title: "Error", description: plainSaveError(error), variant: "destructive" });
      return false;
    }
  };

  const allocateExistingSavingsBalance = async (goalId: string, amount: number, date: string, destinationAccountId?: string | null): Promise<boolean> => {
    if (!await canManageSavingsGoal(goalId)) {
      showRestrictedSavingsGoalMessage();
      return false;
    }
    const goal = data.savings.find(item => item.id === goalId);
    if (!goal || !Number.isFinite(amount) || amount < 0 || !date) return false;
    const destination = destinationAccountId
      ? data.accounts.find(a => a.id === destinationAccountId && a.isActive)
      : undefined;
    if (!destination) {
      toast({ variant: 'destructive', title: 'Choose where it is kept', description: 'Select the account this existing savings money is kept in. Balances will not change.' });
      return false;
    }
    const currentAllocation = data.savingsTransactions
      .filter(t => t.savings_goal_id === goalId && t.notes?.startsWith('Existing balance allocation:'))
      .reduce((total, t) => total + Number(t.amount || 0), 0);
    const allocationDelta = amount - currentAllocation;
    const operationId = newClientId();
    const rpcArgs = {
      goal_id: goalId, assigned_amount: amount, assign_date: date,
      destination_account_id: destination.id,
    };
    const applyLocally = () => setData(prev => ({
      ...prev,
      savings: prev.savings.map(item => item.id === goalId
        ? { ...item, current: Number(item.current || 0) + allocationDelta, kept_account_id: destination.id } : item),
      savingsTransactions: allocationDelta && !prev.savingsTransactions.some(t => t.id === `temp-savings-assign-${operationId}`)
        ? [{
          id: `temp-savings-assign-${operationId}`, savings_goal_id: goalId,
          amount: allocationDelta, date,
          notes: `Existing balance allocation: set ${goal.name} to ${amount}`,
          account_id: destination.id, destination_account_id: destination.id,
        }, ...prev.savingsTransactions]
        : prev.savingsTransactions,
    }));
    const label = `${goal.name} kept in ${destination.name}`;
    if (!getOnline() || isTempId(goalId) || isTempId(destination.id)) {
      queueRpc('savingsGoal', rpcArgs, label, { kind: 'assign_existing_savings', allocationDelta }, operationId);
      applyLocally();
      return true;
    }
    try {
      await callIdempotentRpc('assign_existing_savings', rpcArgs, operationId);
      applyLocally();
      try {
        const [savings, savingsTransactions, budgets] = await Promise.all([
          savingsService.getAll(), savingsTransactionService.getAll(), budgetService.getAll(),
        ]);
        setData(prev => ({ ...prev, savings, savingsTransactions, budgets }));
      } catch (refreshError) {
        console.error('Allocation saved but refresh failed:', refreshError);
      }
      toast({ title: 'Existing savings assigned', description: `${amount.toLocaleString('en-IN')} in ${destination.name} assigned to ${goal.name}. Account balances unchanged.` });
      return true;
    } catch (error) {
      if (isNetworkError(error)) {
        queueRpc('savingsGoal', rpcArgs, label, { kind: 'assign_existing_savings', allocationDelta }, operationId, true);
        applyLocally();
        return true;
      }
      if (isRestrictedSavingsGoalError(error)) { showRestrictedSavingsGoalMessage(); return false; }
      console.error('Error allocating existing balance:', error);
      toast({ variant: 'destructive', title: 'Could not save assignment', description: plainSaveError(error) });
      return false;
    }
  };

  // Balance restart adjustment: allocation-only reduction in the same
  // account. Direct negative history row avoids withdrawal RPC
  // destination/transfer semantics; account cash stays at edited
  // balance and goal allocation drops by exactly the mapped amount.
  const adjustSavingsGoalForAccountBalance = async (goalId: string, amount: number, date: string, accountId: string): Promise<string | false> => {
    const goal = dataRef.current.savings.find(item => item.id === goalId);
    const used = dataRef.current.expenses.filter(e => e.goalId === goalId).reduce((sum,e)=>sum+Number(e.amount||0),0);
    const available = goal ? Math.max(0, Number(goal.current||0)-used) : 0;
    if (!goal || !(amount>0) || amount > available + 0.005 || !date || !accountId) {
      toast({ variant:'destructive', title:'Could not adjust selected savings goal', description:`Enter an amount up to ₹${available.toLocaleString('en-IN')}.` });
      return false;
    }
    const tx: Omit<SavingsTransaction,'id'> = {
      savings_goal_id: goalId, amount: -amount, date,
      notes: `Balance adjustment for account ${accountId} [xpenzy-balance-adjustment:${accountId}]`,
      account_id: accountId, from_account_id: accountId, destination_account_id: accountId,
    };
    const applyLocally = (id: string) => setData(prev => ({
      ...prev,
      savings: prev.savings.map(g=>g.id===goalId?{...g,current:Math.max(0,Number(g.current||0)-amount)}:g),
      savingsTransactions: prev.savingsTransactions.some(t=>t.id===id)?prev.savingsTransactions:[{...tx,id},...prev.savingsTransactions],
    }));
    if (!getOnline() || isTempId(goalId) || isTempId(accountId)) {
      const queued = queueCreate('savingsTransaction', tx as any, 'Savings goal adjustment');
      applyLocally(queued.id);
      return queued.id;
    }
    try {
      const created = await savingsTransactionService.create(tx);
      applyLocally(created.id);
      const [savings, savingsTransactions] = await Promise.all([
        savingsService.getAll().catch(()=>null), savingsTransactionService.getAll().catch(()=>null),
      ]);
      if (savings || savingsTransactions) setData(prev=>({...prev,...(savings?{savings}:{}),...(savingsTransactions?{savingsTransactions}:{})}));
      return created.id;
    } catch (error) {
      if (isNetworkError(error)) {
        const queued = queueCreate('savingsTransaction', tx as any, 'Savings goal adjustment');
        applyLocally(queued.id);
        return queued.id;
      }
      console.error('Balance goal adjustment failed:', error);
      toast({ variant:'destructive', title:'Could not adjust selected savings goal', description: plainSaveError(error) });
      return false;
    }
  };

  // Move where goal money is kept without changing goal total or
  // account balances: paired allocation-only history rows net to 0.
  const moveSavingsGoalAllocation = async (goalId: string, amount: number, date: string, fromAccountId: string, toAccountId: string): Promise<string[] | false> => {
    const goal = dataRef.current.savings.find(item => item.id === goalId);
    const from = dataRef.current.accounts.find(a => a.id === fromAccountId && a.isActive);
    const to = dataRef.current.accounts.find(a => a.id === toAccountId && a.isActive);
    if (!goal || !from || !to || from.id === to.id || !(amount > 0) || !date) {
      toast({ variant:'destructive', title:'Could not move goal allocation', description:'Choose a different account to move this goal money to.' });
      return false;
    }
    const moveId = newClientId();
    const rows: Array<Omit<SavingsTransaction,'id'>> = [
      { savings_goal_id: goalId, amount: -amount, date,
        notes: `Goal allocation moved: ${from.name} to ${to.name} [xpenzy-goal-allocation-move:${moveId}]`,
        account_id: from.id, from_account_id: from.id, destination_account_id: from.id },
      { savings_goal_id: goalId, amount, date,
        notes: `Goal allocation moved: ${from.name} to ${to.name} [xpenzy-goal-allocation-move:${moveId}]`,
        account_id: to.id, from_account_id: from.id, destination_account_id: to.id },
    ];
    const applyLocally = (ids: string[]) => setData(prev => ({
      ...prev,
      savings: prev.savings.map(g => g.id === goalId ? { ...g, kept_account_id: to.id } : g),
      savingsTransactions: [...rows.map((row,i)=>({ ...row, id: ids[i] })).filter(row=>!prev.savingsTransactions.some(t=>t.id===row.id)), ...prev.savingsTransactions],
    }));
    if (!getOnline() || isTempId(goalId) || isTempId(from.id) || isTempId(to.id)) {
      const ids = rows.map(row => queueCreate('savingsTransaction', row as any, 'Move goal allocation').id);
      applyLocally(ids); return ids;
    }
    const createdIds: string[] = [];
    try {
      for (const row of rows) createdIds.push((await savingsTransactionService.create(row)).id);
      await savingsService.update(goalId, { kept_account_id: to.id }).catch(()=>undefined);
      applyLocally(createdIds);
      const [savings, savingsTransactions] = await Promise.all([
        savingsService.getAll().catch(()=>null), savingsTransactionService.getAll().catch(()=>null),
      ]);
      if (savings || savingsTransactions) setData(prev=>({...prev,...(savings?{savings}:{}),...(savingsTransactions?{savingsTransactions}:{})}));
      return createdIds;
    } catch (error) {
      for (const id of createdIds.reverse()) await savingsTransactionService.delete(id).catch(()=>undefined);
      if (isNetworkError(error)) {
        const ids = rows.map(row => queueCreate('savingsTransaction', row as any, 'Move goal allocation').id);
        applyLocally(ids); return ids;
      }
      console.error('Move goal allocation failed:', error);
      toast({ variant:'destructive', title:'Could not move goal allocation', description: plainSaveError(error) });
      return false;
    }
  };

  const withdrawFromSavingsGoal = async (goalId: string, amount: number, date: string, notes?: string, accountId?: string | null): Promise<boolean> => {
    const goal = dataRef.current.savings.find(item => item.id === goalId);
    const usedAmount = dataRef.current.expenses
      .filter(expense => expense.goalId === goalId)
      .reduce((total, expense) => total + Number(expense.amount || 0), 0);
    const available = goal ? Math.max(0, Number(goal.current || 0) - usedAmount) : 0;
    if (!goal || !Number.isFinite(amount) || amount <= 0 || amount > available || !date) {
      toast({ variant: 'destructive', title: 'Invalid withdrawal', description: `Enter an amount up to ${available.toLocaleString('en-IN')}.` });
      return false;
    }
    // Destination account is required: without it the money would
    // leave the goal but never reach any account balance.
    const destination = accountId
      ? dataRef.current.accounts.find(account => account.id === accountId && account.isActive)
      : undefined;
    if (!destination) {
      toast({
        variant: 'destructive',
        title: 'Choose destination account',
        description: dataRef.current.accounts.some(account => account.isActive)
          ? 'Select the account this withdrawal should go to.'
          : 'Add an account in Settings → Accounts first, then withdraw to it.',
      });
      return false;
    }
    // Account balances ignore entries before the opening-balance
    // date, so a withdrawal dated earlier would never show there.
    if (destination.openingBalanceDate && date < destination.openingBalanceDate) {
      toast({
        variant: 'destructive',
        title: 'Withdrawal date is before this account opened',
        description: `${destination.name} opening balance starts ${destination.openingBalanceDate}. Choose that date or later, or another account.`,
      });
      return false;
    }

    const operationId = newClientId();
    const rpcArgs = {
      goal_id: goalId,
      withdrawal_amount: amount,
      withdrawal_date: date,
      withdrawal_notes: notes?.trim() || null,
      destination_account_id: destination.id,
    };
    const queueLabel = `₹${amount.toLocaleString('en-IN')} withdrawal from ${goal.name} to ${destination.name}`;
    // Allocation model: goal allocation down; balances move only via
    // a transfer when kept-in account differs from destination.
    const applyLocally = () => setData(prev => ({
      ...prev,
      savings: prev.savings.map(g => g.id === goalId ? { ...g, current: Math.max(0, Number(g.current || 0) - amount) } : g),
      savingsTransactions: prev.savingsTransactions.some(t => t.id === `temp-withdrawal-${operationId}`)
        ? prev.savingsTransactions
        : [{
          id: `temp-withdrawal-${operationId}`,
          savings_goal_id: goalId,
          amount: -amount,
          date,
          notes: notes?.trim() || 'Withdrawal to account',
          account_id: destination.id,
          from_account_id: goal.kept_account_id ?? null,
          destination_account_id: destination.id,
        }, ...prev.savingsTransactions],
      transfers: goal.kept_account_id && goal.kept_account_id !== destination.id
        && !prev.transfers.some(t => t.id === `temp-withdrawal-transfer-${operationId}`)
        ? [{ id: `temp-withdrawal-transfer-${operationId}`, from_account_id: goal.kept_account_id, to_account_id: destination.id, savings_goal_id: null, amount, date, notes: 'Savings goal withdrawal transfer' }, ...prev.transfers]
        : prev.transfers,
    }));
    if (!getOnline() || isTempId(goalId) || isTempId(destination.id)) {
      queueRpc('savingsGoal', rpcArgs, queueLabel, { keptAccountId: goal.kept_account_id ?? null }, operationId);
      applyLocally();
      return true;
    }
    let fallbackAttempted = false;
    try {
      await callIdempotentRpc('withdraw_from_savings_goal', rpcArgs, operationId, {
        onFallbackAttempt: () => { fallbackAttempted = true; },
      });
      applyLocally();

      try {
        const [savings, savingsTransactions, transfers, budgets] = await Promise.all([
          savingsService.getAll(),
          savingsTransactionService.getAll(),
          accountTransferService.getAll(),
          budgetService.getAll(),
        ]);
        setData(prev => ({ ...prev, savings, savingsTransactions, transfers, budgets }));
      } catch (refreshError) {
        console.error('Withdrawal saved but refresh failed:', refreshError);
      }
      toast({ title: 'Withdrawal recorded', description: `₹${amount.toLocaleString('en-IN')} withdrawn from ${goal.name} to ${destination.name}.` });
      return true;
    } catch (error) {
      if (isNetworkError(error)) {
        queueRpc('savingsGoal', rpcArgs, queueLabel, { fallbackAttempted, keptAccountId: goal.kept_account_id ?? null }, operationId, true);
        applyLocally();
        return true;
      }
      console.error('Error withdrawing from savings goal:', error);
      toast({ variant: 'destructive', title: 'Could not record withdrawal', description: plainSaveError(error) });
      return false;
    }
  };

  const updateSavingsTransaction = async (id: string, transaction: Partial<SavingsTransaction>, showToast: boolean = true) => {
    const existingTransaction = data.savingsTransactions.find(item => item.id === id);
    const targetGoalId = transaction.savings_goal_id ?? existingTransaction?.savings_goal_id;
    if (targetGoalId && !await canManageSavingsGoal(targetGoalId)) {
      showRestrictedSavingsGoalMessage();
      return false;
    }
    if (!getOnline() || isTempId(id)) {
      queueUpdate('savingsTransaction', id, transaction as any, 'Savings deposit');
      if (existingTransaction) {
        const delta = Number(transaction.amount ?? existingTransaction.amount) - Number(existingTransaction.amount || 0);
        setData(prev => ({ ...prev, savings: prev.savings.map(g => g.id === existingTransaction.savings_goal_id ? { ...g, current: Number(g.current || 0) + delta } : g) }));
      }
      return true;
    }
    try {
      const updatedTransaction = await savingsTransactionService.update(id, transaction);
      setData(prev => ({
        ...prev,
        savingsTransactions: prev.savingsTransactions.map(t => 
          t.id === id ? updatedTransaction : t
        )
      }));
      
      // Refresh savings data to get updated totals from the database trigger
      try {
        const updatedSavings = await savingsService.getAll();
        const updatedBudgets = await budgetService.getAll();
        setData(prev => ({
          ...prev,
          savings: updatedSavings,
          budgets: updatedBudgets
        }));
      } catch (refreshError) {
        console.error('Error refreshing savings data:', refreshError);
      }
      
      if (showToast) toast({
        title: "Success",
        description: "Savings transaction updated successfully",
      });
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueUpdate('savingsTransaction', id, transaction as any, 'Savings deposit'); return true; }
      console.error('Error updating savings transaction:', error);
      if (!showToast) throw error;
      toast({
        title: "Error",
        description: "Failed to update savings transaction",
        variant: "destructive",
      });
      return false;
    }
  };

  const deleteSavingsTransaction = async (id: string) => {
    const existing = data.savingsTransactions.find(t => t.id === id);
    const existingGoal = existing ? data.savings.find(g => g.id === existing.savings_goal_id) : undefined;
    const expectedGoalCurrent = existing && existingGoal
      ? Number(existingGoal.current || 0) - Number(existing.amount || 0)
      : undefined;
    const applyLocalDelete = () => setData(prev => ({
      ...prev,
      savingsTransactions: prev.savingsTransactions.filter(t => t.id !== id),
      // Goal totals update immediately, not only after server refresh.
      savings: existing ? prev.savings.map(g => g.id === existing.savings_goal_id
        ? { ...g, current: Number(g.current || 0) - Number(existing.amount || 0) }
        : g) : prev.savings,
    }));
    if (!getOnline() || isTempId(id)) {
      queueDelete('savingsTransaction', id, 'Savings deposit');
      applyLocalDelete();
      return;
    }
    try {
      await savingsTransactionService.delete(id);
      applyLocalDelete();
      
      // Refresh savings data to get updated totals from the database trigger.
      // If refresh is stale (still pre-delete total), keep optimistic total.
      try {
        const updatedSavings = await savingsService.getAll();
        const updatedBudgets = await budgetService.getAll();
        setData(prev => ({
          ...prev,
          savings: updatedSavings.map(g => (
            existing && expectedGoalCurrent !== undefined && g.id === existing.savings_goal_id
            && Number(g.current || 0) === Number(existingGoal?.current || 0)
              ? { ...g, current: expectedGoalCurrent }
              : g
          )),
          budgets: updatedBudgets
        }));
      } catch (refreshError) {
        console.error('Error refreshing savings data:', refreshError);
      }
      
      toast({
        title: "Success",
        description: "Savings transaction deleted successfully",
      });
    } catch (error) {
      if (isNetworkError(error)) { queueDelete('savingsTransaction', id, 'Savings deposit'); return; }
      console.error('Error deleting savings transaction:', error);
      toast({
        title: "Error",
        description: "Failed to delete savings transaction",
        variant: "destructive",
      });
    }
  };

  const getSavingsTransactions = (savingsGoalId: string): SavingsTransaction[] => {
    return data.savingsTransactions.filter(t => t.savings_goal_id === savingsGoalId);
  };

  const addMoneyToInvestment = async (investmentId: string, amount: number, date: string) => {
    // Add transaction record
    await addInvestmentTransaction({
      investment_id: investmentId,
      amount,
      date,
      notes: `Added ₹${amount.toLocaleString()} to investment`
    });
  };

  const updateSavingsGoal = (id: string, current: number) => {
    setData(prev => ({
      ...prev,
      savings: prev.savings.map(goal =>
        goal.id === id ? { ...goal, current } : goal
      )
    }));
  };

  const updateInvestment = (id: string, current: number) => {
    setData(prev => ({
      ...prev,
      investments: prev.investments.map(inv =>
        inv.id === id ? { ...inv, current } : inv
      )
    }));
  };

  const updateIncome = async (id: string, income: Partial<Omit<IncomeEntry, 'id'>>) => {
    if (!getOnline() || isTempId(id)) { queueUpdate('income', id, income as any, 'Income'); return true; }
    try {
      const updatedIncome = await incomeService.update(id, income);
      setData(prev => ({
        ...prev,
        income: prev.income.map(item =>
          item.id === id ? updatedIncome : item
        )
      }));
    } catch (error) {
      if (isNetworkError(error)) { queueUpdate('income', id, income as any, 'Income'); return true; }
      console.error('Error updating income:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update income in database."
      });
    }
  };

  const updateExpense = async (id: string, expense: Partial<Omit<ExpenseEntry, 'id'>>) => {
    const { overspendAllocations, ...expenseOnly } = expense;
    const oldExpense = dataRef.current.expenses.find(e => e.id === id);
    const unchangedOrLower = oldExpense && Number(expense.amount ?? oldExpense.amount) <= Number(oldExpense.amount)
      && (expense.accountId ?? oldExpense.accountId) === oldExpense.accountId;
    if (!unchangedOrLower && expense.accountId && !overspendAllocations?.length) {
      const available = expenseAvailableBalance(dataRef.current, expense.accountId, expense.date || oldExpense?.date || '', id);
      const extra = Math.round((Number(expense.amount || 0) - available) * 100) / 100;
      if (extra > 0.005) {
        toast({ variant: 'destructive', title: `Extra ₹${extra.toLocaleString('en-IN')} needs mapping`, description: 'Edit this expense in the full form and choose where the extra came from — nothing was changed.' });
        return undefined;
      }
    }
    const oldAllocations = allocationsForExpense(dataRef.current, isTempId(id) ? id.slice('offline-'.length) : id);
    const hasMappingChange = overspendAllocations !== undefined || oldAllocations.length > 0;
    if (overspendAllocations?.some(a => !getOnline() && (a.kind === 'borrowed' || a.kind === 'credit_card'))) {
      toast({ variant: 'destructive', title: 'Internet needed', description: 'Borrowed/credit-card mapping needs internet. Connect and try again.' });
      return false;
    }
    const unresolvedGoal = expense.accountId && overspendAllocations ? overspendAllocations.find(a => a.kind === 'savings_goal'
      && goalAllocationPortions(dataRef.current, a, expense.accountId!, id).unresolved > 0.005) : undefined;
    if (unresolvedGoal) {
      const goalName = dataRef.current.savings.find(g => g.id === unresolvedGoal.goalId)?.name || 'Savings goal';
      toast({ variant: 'destructive', title: 'Choose goal kept account', description: `Choose which account ${goalName} money is kept in. Nothing was changed.` });
      return false;
    }
    if (overspendLockRef.current.has(id)) return false;
    overspendLockRef.current.add(id);
    try {
      if (hasMappingChange) await reverseOverspendAllocations(id);
      let updatedExpense: ExpenseEntry;
      if (!getOnline() || isTempId(id)) {
        queueUpdate('expense', id, expenseOnly as any, 'Expense');
        updatedExpense = { ...(oldExpense as ExpenseEntry), ...expenseOnly, id };
        setData(prev => ({ ...prev, expenses: prev.expenses.map(item => item.id === id ? updatedExpense : item) }));
      } else {
        updatedExpense = await expenseService.update(id, expenseOnly);
        setData(prev => ({ ...prev, expenses: prev.expenses.map(item => item.id === id ? updatedExpense : item) }));
      }
      try {
        if (overspendAllocations?.length) await applyOverspendAllocations(updatedExpense, overspendAllocations);
      } catch (allocationError) {
        await reverseOverspendAllocations(id).catch(() => undefined);
        if (oldExpense) {
          if (getOnline() && !isTempId(id)) await expenseService.update(id, oldExpense).catch(() => undefined);
          setData(prev => ({ ...prev, expenses: prev.expenses.map(item => item.id === id ? oldExpense : item) }));
          if (oldAllocations.length) await applyOverspendAllocations(oldExpense, oldAllocations).catch(() => undefined);
        }
        throw allocationError;
      }
      const goalsToRefresh = new Set<string>();
      if (oldExpense?.goalId) goalsToRefresh.add(oldExpense.goalId);
      if (updatedExpense.goalId) goalsToRefresh.add(updatedExpense.goalId);
      for (const gid of goalsToRefresh) await refreshGoalAfterLinkedExpense(gid);
      return true;
    } catch (error) {
      if (isNetworkError(error) && !hasMappingChange) { queueUpdate('expense', id, expenseOnly as any, 'Expense'); return true; }
      console.error('Error updating expense:', error);
      toast({ variant: 'destructive', title: 'Error', description: `Failed to update expense: ${plainSaveError(error)}` });
      return false;
    } finally { overspendLockRef.current.delete(id); }
  };

  const updateSavings = async (id: string, savings: Partial<Omit<SavingsGoal, 'id'>>): Promise<boolean> => {
    if (!await canManageSavingsGoal(id)) {
      showRestrictedSavingsGoalMessage();
      return false;
    }
    if (!getOnline() || isTempId(id)) { queueUpdate('savingsGoal', id, savings as any, 'Savings goal'); return true; }
    try {
      const updatedSavings = await savingsService.update(id, savings);
      setData(prev => ({
        ...prev,
        savings: prev.savings.map(item =>
          item.id === id ? updatedSavings : item
        )
      }));
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueUpdate('savingsGoal', id, savings as any, 'Savings goal'); return true; }
      console.error('Error updating savings goal:', error);
      if (isRestrictedSavingsGoalError(error)) {
        showRestrictedSavingsGoalMessage();
        return false;
      }
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update savings goal in database."
      });
      return false;
    }
  };

  const updateInvestmentEntry = async (id: string, investment: Partial<Omit<InvestmentEntry, 'id'>>, showToast: boolean = true) => {
    if (!await canManageInvestment(id)) {
      if (!showToast) throw new Error('Investment is read-only on your current plan.');
      showRestrictedInvestmentMessage();
      return false;
    }

    if (!getOnline() || isTempId(id)) { queueUpdate('investment', id, investment as any, 'Investment'); return true; }
    try {
      const updatedInvestment = await investmentService.update(id, investment);
      setData(prev => ({
        ...prev,
        investments: prev.investments.map(item =>
          item.id === id ? updatedInvestment : item
        )
      }));
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueUpdate('investment', id, investment as any, 'Investment'); return true; }
      console.error('Error updating investment:', error);
      if (isRestrictedInvestmentError(error)) {
        showRestrictedInvestmentMessage();
        if (!showToast) throw error;
        return false;
      }
      if (!showToast) throw error;
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update investment in database."
      });
      return false;
    }
  };

  const updateBudget = async (id: string, budget: Partial<Omit<BudgetCategory, 'id'>>) => {
    if (!getOnline() || isTempId(id)) { queueUpdate('budget', id, budget as any, 'Budget'); return true; }
    try {
      const updatedBudget = await budgetService.update(id, budget);
      setData(prev => ({
        ...prev,
        budgets: prev.budgets.map(item =>
          item.id === id ? updatedBudget : item
        )
      }));
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueUpdate('budget', id, budget as any, 'Budget'); return true; }
      console.error('Error updating budget:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update budget in database."
      });
      return false;
    }
  };

  const deleteIncome = async (id: string) => {
    if (!getOnline() || isTempId(id)) { queueDelete('income', id, 'Income'); return true; }
    try {
      await incomeService.delete(id);
      setData(prev => ({
        ...prev,
        income: prev.income.filter(item => item.id !== id)
      }));
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueDelete('income', id, 'Income'); return true; }
      console.error('Error deleting income:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to delete income from database."
      });
      return false;
    }
  };

  const deleteExpense = async (id: string) => {
    if (overspendLockRef.current.has(id)) return false;
    overspendLockRef.current.add(id);
    const previousExpense = dataRef.current.expenses.find(item => item.id === id);
    const oldAllocations = allocationsForExpense(dataRef.current, isTempId(id) ? id.slice('offline-'.length) : id);
    try {
      if (oldAllocations.length) await reverseOverspendAllocations(id);
      if (!getOnline() || isTempId(id)) {
        queueDelete('expense', id, 'Expense');
        setData(prev => ({ ...prev, expenses: prev.expenses.filter(item => item.id !== id) }));
        return true;
      }
      await expenseService.delete(id);
      setData(prev => ({ ...prev, expenses: prev.expenses.filter(item => item.id !== id) }));
      await refreshGoalAfterLinkedExpense(previousExpense?.goalId);
      return true;
    } catch (error) {
      if (previousExpense && oldAllocations.length) await applyOverspendAllocations(previousExpense, oldAllocations).catch(() => undefined);
      if (isNetworkError(error) && !oldAllocations.length) { queueDelete('expense', id, 'Expense'); return true; }
      console.error('Error deleting expense:', error);
      toast({ variant: 'destructive', title: 'Error', description: `Failed to delete expense: ${plainSaveError(error)}` });
      return false;
    } finally { overspendLockRef.current.delete(id); }
  };

  const deleteSavings = async (id: string) => {
    if (!getOnline() || isTempId(id)) {
      queueDelete('savingsGoal', id, 'Savings goal');
      setData(prev => ({ ...prev, savingsTransactions: prev.savingsTransactions.filter(t => t.savings_goal_id !== id), expenses: prev.expenses.map(e => e.goalId === id ? { ...e, goalId: null } : e) }));
      return true;
    }
    try {
      await savingsService.delete(id);
      setData(prev => ({
        ...prev,
        savings: prev.savings.filter(item => item.id !== id),
        savingsTransactions: prev.savingsTransactions.filter(transaction => transaction.savings_goal_id !== id),
        expenses: prev.expenses.map(expense => expense.goalId === id ? { ...expense, goalId: null } : expense),
      }));
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueDelete('savingsGoal', id, 'Savings goal'); return true; }
      console.error('Error deleting savings goal:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to delete savings goal from database."
      });
      return false;
    }
  };

  const deleteInvestment = async (id: string): Promise<boolean> => {
    if (!getOnline() || isTempId(id)) {
      queueDelete('investment', id, 'Investment');
      setData(prev => ({ ...prev, investmentTransactions: prev.investmentTransactions.filter(t => t.investment_id !== id), investmentAssetDetails: prev.investmentAssetDetails.filter(d => d.investment_id !== id), investmentAssetEvents: prev.investmentAssetEvents.filter(e => e.investment_id !== id) }));
      return true;
    }
    try {
      const { error } = await supabase.rpc('delete_investment', { target_investment_id: id });
      if (error) throw error;
      setData(prev => ({
        ...prev,
        investments: prev.investments.filter(item => item.id !== id),
        investmentTransactions: prev.investmentTransactions.filter(transaction => transaction.investment_id !== id),
        investmentAssetDetails: prev.investmentAssetDetails.filter(details => details.investment_id !== id),
        investmentAssetEvents: prev.investmentAssetEvents.filter(event => event.investment_id !== id),
        budgets: prev.budgets.map(budget => budget.linked_type === 'investment' && budget.linked_id === id
          ? { ...budget, current: 0 }
          : budget),
      }));

      try {
        const [investments, investmentTransactions, refreshedBudgets] = await Promise.all([
          investmentService.getAll(),
          investmentTransactionService.getAll(),
          budgetService.getAll(),
        ]);
        setData(prev => ({ ...prev, investments, investmentTransactions, budgets: refreshedBudgets }));
      } catch (refreshError) {
        console.error('Investment deleted but financial data refresh failed:', refreshError);
        toast({
          variant: 'destructive',
          title: 'Investment deleted, but refresh failed',
          description: 'Reload the page to confirm the latest investment and budget totals.',
        });
      }
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueDelete('investment', id, 'Investment'); return true; }
      console.error('Error deleting investment:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: `Failed to delete investment and its history: ${plainSaveError(error)}`
      });
      return false;
    }
  };

  const addBudget = async (budget: Omit<BudgetCategory, 'id'>): Promise<BudgetCategory | undefined> => {
    if (!getOnline()) return queueCreate('budget', budget as any, 'Budget') as BudgetCategory;
    try {
      const newBudget = await budgetService.create(budget);
      setData(prev => ({
        ...prev,
        budgets: [newBudget, ...prev.budgets]
      }));
      if (!newBudget.year && !newBudget.month && !newBudget.week && !newBudget.linked_type) {
        toast({
          title: 'Budget saved with limited tracking',
          description: 'Apply the latest Supabase database migration to enable date-specific and linked budgets.'
        });
      }
      return newBudget;
    } catch (error) {
      if (isNetworkError(error)) return queueCreate('budget', budget as any, 'Budget') as BudgetCategory;
      console.error('Error adding budget:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: `Failed to save budget: ${plainSaveError(error)}`
      });
      return undefined;
    }
  };

  const deleteBudget = async (id: string) => {
    if (!getOnline() || isTempId(id)) { queueDelete('budget', id, 'Budget'); return true; }
    try {
      await budgetService.delete(id);
      setData(prev => ({
        ...prev,
        budgets: prev.budgets.filter(item => item.id !== id)
      }));
      return true;
    } catch (error) {
      if (isNetworkError(error)) { queueDelete('budget', id, 'Budget'); return true; }
      console.error('Error deleting budget:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to delete budget from database."
      });
      return false;
    }
  };

  console.log('FinancialProvider rendering, addBudget exists:', typeof addBudget);
  return (
    <FinancialContext.Provider value={{
      data,
      isLoading,
      loadState,
      hasCompleteSnapshot,
      isRefreshingData,
      retryLoad,
      accountFeaturesAvailable,
      resetFinancialData,
      refreshAccounts,
      refreshLendBorrow,
      addAccount,
      updateAccount,
      deleteAccount,
      setDefaultAccount,
      addAccountTransfer,
      deleteAccountTransfer,
      refreshBudgets,
      refreshExpenses,
      refreshIncome,
      refreshSavings,
      refreshSavingsTransactions,
      refreshInvestmentTransactions,
      addIncome,
      addExpense,
      getMonthlyExpenseLimitReached,
      getActiveSavingsGoalLimitReached,
      getSavingsGoalLimit,
      getInvestmentLimit,
      addSavingsGoal,
      addInvestment,
      addInvestmentAssetDetails,
      updateInvestmentAssetDetails,
      addInvestmentAssetEvent,
      updateInvestmentAssetEvent,
      deleteInvestmentAssetEvent,
      withdrawFromInvestment,
      addInvestmentTransaction,
      updateInvestmentTransaction,
      deleteInvestmentTransaction,
      getInvestmentTransactions,
      addSavingsTransaction,
      allocateExistingSavingsBalance,
      withdrawFromSavingsGoal,
      adjustSavingsGoalForAccountBalance,
      moveSavingsGoalAllocation,
      updateSavingsTransaction,
      deleteSavingsTransaction,
      getSavingsTransactions,
      addBudget,
      addMoneyToInvestment,
      updateSavingsGoal,
      updateInvestment,
      updateIncome,
      updateExpense,
      updateSavings,
      updateInvestmentEntry,
      updateBudget,
      deleteIncome,
      deleteExpense,
      deleteSavings,
      deleteInvestment,
      deleteBudget,
      markGoalCompleted,
      restoreGoal,
      retryPendingSync,
      editPendingSync,
      discardPendingSync
    }}>
      {children}
      <PlanLimitDialogHost />
    </FinancialContext.Provider>
  );
};
