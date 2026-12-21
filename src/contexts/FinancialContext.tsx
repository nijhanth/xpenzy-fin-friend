import React, { createContext, useContext, useState, ReactNode } from 'react';
import { FinancialData, IncomeEntry, ExpenseEntry, SavingsGoal, InvestmentEntry, InvestmentAssetDetails, InvestmentAssetEvent, BudgetCategory, SavingsTransaction, InvestmentTransaction, FinancialAccount, AccountTransfer } from '@/types/financial';
import { incomeService, expenseService, savingsService, investmentService, investmentAssetDetailsService, investmentAssetEventService, budgetService, investmentTransactionService, savingsTransactionService, financialAccountService, accountTransferService } from '@/lib/database';
import { calculateInvestmentAssetMetrics } from '@/lib/investmentCalculations';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';

interface FinancialContextType {
  data: FinancialData;
  isLoading: boolean;
  accountFeaturesAvailable: boolean;
  resetFinancialData: () => void;
  refreshAccounts: () => Promise<void>;
  addAccount: (account: Omit<FinancialAccount, 'id'>) => Promise<void>;
  updateAccount: (id: string, account: Omit<FinancialAccount, 'id'>) => Promise<void>;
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
  addSavingsGoal: (savings: Omit<SavingsGoal, 'id'>) => Promise<boolean>;
  addInvestment: (investment: Omit<InvestmentEntry, 'id'>, showToast?: boolean) => Promise<InvestmentEntry | undefined>;
  addInvestmentAssetDetails: (details: Omit<InvestmentAssetDetails, 'user_id'>) => Promise<boolean>;
  updateInvestmentAssetDetails: (investmentId: string, fields: Partial<Pick<InvestmentAssetDetails, 'unit_label' | 'purity'>>) => Promise<boolean>;
  addInvestmentAssetEvent: (event: Omit<InvestmentAssetEvent, 'id' | 'user_id' | 'created_at'>) => Promise<boolean>;
  updateInvestmentAssetEvent: (eventId: string, event: Omit<InvestmentAssetEvent, 'id' | 'user_id' | 'created_at'>) => Promise<boolean>;
  deleteInvestmentAssetEvent: (eventId: string) => Promise<boolean>;
  withdrawFromInvestment: (investmentId: string, proceeds: number, date: string, accountId?: string | null, investedAmount?: number | null) => Promise<number | undefined>;
  addInvestmentTransaction: (transaction: Omit<InvestmentTransaction, 'id'>, showToast?: boolean) => Promise<void>;
  updateInvestmentTransaction: (id: string, transaction: Partial<InvestmentTransaction>, showToast?: boolean) => Promise<boolean>;
  deleteInvestmentTransaction: (id: string) => Promise<void>;
  getInvestmentTransactions: (investmentId: string) => InvestmentTransaction[];
  addSavingsTransaction: (transaction: Omit<SavingsTransaction, 'id'>) => Promise<boolean>;
  allocateExistingSavingsBalance: (goalId: string, amount: number, date: string) => Promise<boolean>;
  withdrawFromSavingsGoal: (goalId: string, amount: number, date: string, notes?: string) => Promise<boolean>;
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

const showMonthlyLimitReached = (feature: string, limit: number, toast: ReturnType<typeof useToast>['toast']) => {
  const quantity = feature === 'income entry'
    ? `${limit} ${limit === 1 ? 'income entry' : 'income entries'}`
    : `${limit} ${limit === 1 ? 'expense' : 'expenses'}`;
  toast({
    variant: 'destructive',
    title: 'Monthly limit reached',
    description: `You’ve reached your monthly limit of ${quantity}. You can add more next month.`,
  });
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
    return null;
  }

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const { count, error: countError } = await supabase
    .from('expense_entries')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', authData.user.id)
    .gte('created_at', monthStart);

  if (countError) throw countError;
  return (count ?? 0) >= limit ? limit : null;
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
  if (!enabled) return 0;
  const unlimited = override?.is_unlimited ?? assignment?.is_unlimited ?? false;
  const limit = override?.record_limit ?? assignment?.record_limit ?? null;
  if (assignment?.counting_method !== 'active' || unlimited || limit === null) return null;

  const { count, error: countError } = await supabase.from('savings_goals')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', authData.user.id)
    .eq('status', 'active');
  if (countError) throw countError;
  return (count ?? 0) >= limit ? limit : null;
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
  if (!enabled) return 0;
  const unlimited = override?.is_unlimited ?? assignment?.is_unlimited ?? false;
  const limit = override?.record_limit ?? assignment?.record_limit ?? null;
  return assignment?.counting_method !== 'active' || unlimited || limit === null ? null : limit;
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
  if (!enabled) return 0;
  const unlimited = override?.is_unlimited ?? assignment?.is_unlimited ?? false;
  const limit = override?.record_limit ?? assignment?.record_limit ?? null;
  return !['active', 'total'].includes(assignment?.counting_method ?? '') || unlimited || limit === null
    ? null
    : limit;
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
  return (count ?? 0) >= limit ? limit : null;
};

export const useFinancial = () => {
  const context = useContext(FinancialContext);
  if (!context) {
    throw new Error('useFinancial must be used within a FinancialProvider');
  }
  return context;
};

const OFFLINE_CACHE_KEY = 'xpenzy-offline-financial-data';
const OFFLINE_QUEUE_KEY = 'xpenzy-offline-queue';
const EMPTY_FINANCIAL_DATA: FinancialData = {
  income: [], expenses: [], savings: [], investments: [],
  investmentTransactions: [], investmentAssetDetails: [], investmentAssetEvents: [],
  savingsTransactions: [], budgets: [], accounts: [], transfers: [],
};
// Shape-checked: a corrupt/old cache (non-array fields) must fall back to
// empty lists, never crash a page render into a white screen.
const loadOfflineCache = (): FinancialData | null => {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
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
    } as FinancialData;
  } catch { return null; }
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

export const FinancialProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [data, setData] = useState<FinancialData>(() => loadOfflineCache() || EMPTY_FINANCIAL_DATA);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  React.useEffect(() => {
    try {
      if (Object.values(data).some((list) => Array.isArray(list) && list.length > 0))
        localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(data));
    } catch { /* storage full */ }
  }, [data]);
  React.useEffect(() => {
    const syncOfflineQueue = async () => {
      if (!navigator.onLine) return;
      let queue: any[] = [];
      try { queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); } catch { queue = []; }
      if (!queue.length) return;
      const remaining: any[] = [];
      for (const item of queue) {
        try {
          if (item.type === 'expense') {
            const created = await expenseService.create(item.payload);
            setData(prev => ({ ...prev, expenses: prev.expenses.map(e => e.id === item.tempId ? created : e) }));
          } else if (item.type === 'income') {
            const created = await incomeService.create(item.payload);
            setData(prev => ({ ...prev, income: prev.income.map(e => e.id === item.tempId ? created : e) }));
          }
        } catch { remaining.push(item); }
      }
      if (remaining.length < queue.length) {
        try {
          const [expenses, income] = await Promise.all([expenseService.getAll(), incomeService.getAll()]);
          setData(prev => ({ ...prev, expenses, income }));
        } catch { /* keep local */ }
      }
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
      if (remaining.length < queue.length) toast({ title: 'Back online', description: 'Offline entries synced to your account.' });
    };
    window.addEventListener('online', syncOfflineQueue);
    void syncOfflineQueue();
    return () => window.removeEventListener('online', syncOfflineQueue);
  }, [toast]);
  const [accountFeaturesAvailable, setAccountFeaturesAvailable] = useState(false);

  const resetFinancialData = () => {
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
    });
  };

  const refreshBudgets = async () => {
    try {
      const budgets = await budgetService.getAll();
      setData(prev => ({ ...prev, budgets }));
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
      const expenses = await expenseService.getAll();
      setData(prev => ({ ...prev, expenses }));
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
      const income = await incomeService.getAll();
      setData(prev => ({ ...prev, income }));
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
      const savings = await savingsService.getAll();
      setData(prev => ({ ...prev, savings }));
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
      const savingsTransactions = await savingsTransactionService.getAll();
      setData(prev => ({ ...prev, savingsTransactions }));
      const savings = await savingsService.getAll();
      setData(prev => ({ ...prev, savings }));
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
      const investmentTransactions = await investmentTransactionService.getAll();
      setData(prev => ({ ...prev, investmentTransactions }));
      const investments = await investmentService.getAll();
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
    const [accounts, transfers] = await Promise.all([
      financialAccountService.getAll(),
      accountTransferService.getAll(),
    ]);
    setData(prev => ({ ...prev, accounts, transfers }));
    setAccountFeaturesAvailable(true);
  };

  // Load all data on component mount, but only if user is authenticated
  React.useEffect(() => {
    let cancelled = false;
    const loadAllData = async () => {
      // Offline open: show last saved data immediately, make no network
      // calls at all. Previously getUser() + 9 queries ran offline and the
      // error path awaited getUser() again, so loading could hang forever.
      if (!navigator.onLine) {
        const cached = loadOfflineCache();
        if (cached) setData(cached);
        setIsLoading(false);
        if (cached && hasCachedAuthSession()) {
          toast({
            title: 'You are offline',
            description: 'Showing last saved data. New expense/income will sync when internet returns.',
          });
        }
        return;
      }
      // Watchdog: skeletons must never spin forever on a hung request.
      const watchdog = window.setTimeout(() => { if (!cancelled) setIsLoading(false); }, 15000);
      try {
        // Local session check (no network), with timeout. getUser() is a
        // network round trip and must not gate startup.
        const sessionResult = await Promise.race([
          supabase.auth.getSession(),
          new Promise<null>((resolve) => { setTimeout(() => resolve(null), 5000); }),
        ]);
        const user = sessionResult?.data?.session?.user ?? null;
        if (!user) {
          // No local session: only block if truly signed out. A stored
          // session means keep cached data visible while auth settles.
          if (!hasCachedAuthSession()) {
            setIsLoading(false);
            return;
          }
        }

        const [incomeData, expenseData, savingsData, investmentData, budgetData, investmentTransactionData, investmentAssetDetailsData, investmentAssetEventData, savingsTransactionData] = await Promise.all([
          incomeService.getAll(),
          expenseService.getAll(),
          savingsService.getAll(),
          investmentService.getAll(),
          budgetService.getAll(),
          investmentTransactionService.getAll(),
          investmentAssetDetailsService.getAll(),
          investmentAssetEventService.getAll(),
          savingsTransactionService.getAll()
        ]);
        let currentInvestmentData = investmentData;
        if (investmentAssetDetailsData.length > 0) {
          try {
            const { error: refreshError } = await supabase.rpc('refresh_investment_asset_totals');
            if (refreshError) throw refreshError;
            currentInvestmentData = await investmentService.getAll();
          } catch (refreshError) {
            console.error('Automatic investment valuation refresh failed:', refreshError);
            currentInvestmentData = investmentData.map(investment => {
              const details = investmentAssetDetailsData.find(item => item.investment_id === investment.id);
              if (!details) return investment;
              const events = investmentAssetEventData.filter(item => item.investment_id === investment.id);
              const metrics = calculateInvestmentAssetMetrics(investment, details, events);
              return { ...investment, invested: metrics.invested, current: metrics.currentValue };
            });
            toast({
              variant: 'destructive',
              title: 'Investment values recalculated temporarily',
              description: 'Automatic values could not be saved. Current calculations are shown for this session.',
            });
          }
        }
        let accounts: FinancialAccount[] = [];
        let transfers: AccountTransfer[] = [];
        let accountSchemaAvailable = true;
        try {
          [accounts, transfers] = await Promise.all([
            financialAccountService.getAll(),
            accountTransferService.getAll(),
          ]);
        } catch (accountError) {
          accountSchemaAvailable = false;
          console.error('Account data could not be loaded:', accountError);
          toast({
            variant: 'destructive',
            title: 'Account features are unavailable',
            description: 'Apply the latest Supabase migration to enable account management. Existing finance records remain available.',
          });
        }

        const existingInvestmentIds = new Set(currentInvestmentData.map(investment => investment.id));
        const orphanedInvestmentIds = [...new Set(investmentTransactionData
          .filter(transaction => !existingInvestmentIds.has(transaction.investment_id))
          .map(transaction => transaction.investment_id))];
        let visibleInvestmentTransactions = investmentTransactionData;
        let visibleBudgets = budgetData;

        if (orphanedInvestmentIds.length > 0) {
          try {
            await Promise.all(orphanedInvestmentIds.map(id => investmentTransactionService.deleteByInvestmentId(id)));
            await budgetService.resetInvestmentBudgets(orphanedInvestmentIds);
            visibleInvestmentTransactions = investmentTransactionData
              .filter(transaction => !orphanedInvestmentIds.includes(transaction.investment_id));
            visibleBudgets = await budgetService.getAll();
            toast({
              title: 'Deleted investment history cleaned up',
              description: 'History and linked budget spending for removed holdings have been cleared.',
            });
          } catch (cleanupError) {
            console.error('Failed to clean up deleted investment history:', cleanupError);
            toast({
              variant: 'destructive',
              title: 'Could not clean up deleted investment history',
              description: 'Reload the app to retry clearing history and linked budget spending for removed holdings.',
            });
          }
        }

        setData({
          income: incomeData,
          expenses: expenseData,
          savings: savingsData,
          investments: currentInvestmentData,
          investmentTransactions: visibleInvestmentTransactions,
          investmentAssetDetails: investmentAssetDetailsData,
          investmentAssetEvents: investmentAssetEventData,
          savingsTransactions: savingsTransactionData,
          budgets: visibleBudgets,
          accounts,
          transfers
        });
        setAccountFeaturesAvailable(accountSchemaAvailable);
      } catch (error) {
        console.error('Error loading financial data:', error);
        // Never await a network call in the error path. Fall back to the
        // last saved data so the app shell always opens.
        if (hasCachedAuthSession()) {
          const cached = loadOfflineCache();
          if (cached) setData(cached);
          toast({
            title: cached ? 'You are offline' : 'Error',
            description: cached ? 'Showing last saved data. New expense/income will sync when internet returns.' : 'Failed to load your financial data.',
          });
        }
      } finally {
        window.clearTimeout(watchdog);
        if (!cancelled) setIsLoading(false);
      }
    };

    void loadAllData();
    const reloadWhenOnline = () => { void loadAllData(); };
    window.addEventListener('online', reloadWhenOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', reloadWhenOnline);
    };
  }, [toast]);

  const addAccount = async (account: Omit<FinancialAccount, 'id'>) => {
    try {
      const saved = await financialAccountService.create(account);
      setData(prev => ({ ...prev, accounts: [...prev.accounts, saved] }));
    } catch (error) {
      console.error('Error adding financial account:', error);
      throw error;
    }
  };

  const updateAccount = async (id: string, account: Omit<FinancialAccount, 'id'>) => {
    try {
      const saved = await financialAccountService.update(id, account);
      setData(prev => ({ ...prev, accounts: prev.accounts.map(item => item.id === id ? saved : item) }));
    } catch (error) {
      console.error('Error updating financial account:', error);
      throw error;
    }
  };

  const setDefaultAccount = async (id: string | null) => {
    try {
      await financialAccountService.setDefault(id);
      setData(prev => ({
        ...prev,
        accounts: prev.accounts.map(item => ({ ...item, isDefault: item.id === id })),
      }));
    } catch (error) {
      console.error('Error setting default financial account:', error);
      throw error;
    }
  };

  const addAccountTransfer = async (transfer: Omit<AccountTransfer, 'id'>) => {
    try {
      const saved = await accountTransferService.create(transfer);
      setData(prev => ({ ...prev, transfers: [saved, ...prev.transfers] }));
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
    } catch (error) {
      console.error('Error adding account transfer:', error);
      throw error;
    }
  };

  const deleteAccountTransfer = async (id: string) => {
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
      console.error('Error deleting account transfer:', error);
      throw error;
    }
  };

  const addIncome = async (income: Omit<IncomeEntry, 'id'>): Promise<boolean> => {
    try {
      const newIncome = await incomeService.create(income);
      setData(prev => ({
        ...prev,
        income: [newIncome, ...prev.income]
      }));
      return true;
    } catch (error) {
      console.error('Error adding income:', error);
      const limitReached = getMonthlyLimitReached(error);
      if (limitReached) {
        showMonthlyLimitReached(limitReached.feature, limitReached.limit, toast);
        return false;
      }
      const tempId = `offline-${Date.now()}`;
      if (!navigator.onLine) {
        try {
          const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
          queue.push({ type: 'income', payload: income, tempId });
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
        } catch { /* ignore */ }
      }
      const newIncome: IncomeEntry = { ...income, id: tempId };
    setData(prev => ({
      ...prev,
      income: [...prev.income, newIncome]
    }));
      toast({
        variant: "destructive",
        title: "Error",
        description: navigator.onLine ? "Failed to save income to database. Saved locally instead." : "Saved offline. Income will sync when internet returns."
      });
      return true;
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
      console.error('Error marking goal completed:', error);
      toast({
        variant: 'destructive',
        title: 'Could not close goal',
        description: getErrorMessage(error),
      });
    }
  };

  const addExpense = async (expense: Omit<ExpenseEntry, 'id'>) => {
    try {
      const monthlyLimit = await getMonthlyExpenseLimitReached();
      if (monthlyLimit !== null) {
        showMonthlyLimitReached('transaction', monthlyLimit, toast);
        return undefined;
      }

      const newExpense = await expenseService.create(expense);
      setData(prev => ({
        ...prev,
        expenses: [newExpense, ...prev.expenses]
      }));
      await refreshGoalAfterLinkedExpense(newExpense.goalId ?? null);
      return newExpense;
    } catch (error) {
      console.error('Error adding expense:', error);
      const limitReached = getMonthlyLimitReached(error);
      if (limitReached) {
        showMonthlyLimitReached(limitReached.feature, limitReached.limit, toast);
        return undefined;
      }
      if (!navigator.onLine) {
        const queued = { ...expense, id: `offline-${Date.now()}` } as ExpenseEntry;
        try {
          const queue = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
          queue.push({ type: 'expense', payload: expense, tempId: queued.id });
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
        } catch { /* ignore */ }
        setData(prev => ({ ...prev, expenses: [queued, ...prev.expenses] }));
        toast({ title: 'Saved offline', description: 'Expense will sync automatically when internet returns.' });
        return queued;
      }
      toast({
        variant: "destructive",
        title: "Error",
        description: `Failed to save expense: ${getErrorMessage(error)}`
      });
      return undefined;
    }
  };

  const addSavingsGoal = async (savings: Omit<SavingsGoal, 'id'>): Promise<boolean> => {
    try {
      const limit = await getActiveSavingsGoalLimitReached();
      if (limit !== null) {
        toast({ variant: 'destructive', title: 'Savings goal limit reached', description: `Your plan allows ${limit} active savings ${limit === 1 ? 'goal' : 'goals'}. Upgrade to Premium to create more goals.` });
        return false;
      }
    } catch (error) {
      console.error('Could not check savings goal limit:', error);
      toast({ variant: 'destructive', title: 'Could not check savings goal limit', description: 'Try again before creating this goal.' });
      return false;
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
      return true;
    } catch (error) {
      console.error('Error adding savings goal:', error);
      const limitReached = getSavingsGoalLimitReached(error);
      if (limitReached !== null) {
        toast({ variant: 'destructive', title: 'Savings goal limit reached', description: `Your plan allows ${limitReached} active savings ${limitReached === 1 ? 'goal' : 'goals'}. Upgrade to Premium to create more goals.` });
        return false;
      }
      const newSavings: SavingsGoal = {
      ...savings,
      id: Date.now().toString()
    };
    setData(prev => ({
      ...prev,
      savings: [...prev.savings, newSavings]
    }));
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to save savings goal to database. Saved locally instead."
      });
      return true;
    }
  };

  const canManageSavingsGoal = async (goalId: string): Promise<boolean> => {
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
      console.error('Could not check savings goal access:', error);
      toast({ variant: 'destructive', title: 'Could not check goal access', description: 'Try again before changing this savings goal.' });
      return false;
    }
  };

  const showRestrictedSavingsGoalMessage = () => toast({
    variant: 'destructive',
    title: 'Savings goal is read-only',
    description: 'Upgrade to Premium to manage this goal. You can still view its history, withdraw money, or delete it.',
  });

  const canManageInvestment = async (investmentId: string): Promise<boolean> => {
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
      console.error('Could not check investment access:', error);
      toast({ variant: 'destructive', title: 'Could not check investment access', description: 'Try again before changing this investment.' });
      return false;
    }
  };

  const showRestrictedInvestmentMessage = () => toast({
    variant: 'destructive',
    title: 'Investment is read-only',
    description: 'Upgrade to Premium to manage this investment. You can still view its history, withdraw it, or delete it.',
  });

  const addInvestment = async (investment: Omit<InvestmentEntry, 'id'>, showToast: boolean = true) => {
    try {
      const limit = await getInvestmentLimitReachedForUser();
      if (limit !== null) {
        const message = `Your plan allows ${limit} investments. Upgrade to Premium to create more investments.`;
        if (!showToast) throw new Error(`Investment limit reached (${limit} records). ${message}`);
        toast({ variant: 'destructive', title: 'Investment limit reached', description: message });
        return undefined;
      }
    } catch (error) {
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
        const message = `Your plan allows ${limitReached} investments. Upgrade to Premium to create more investments.`;
        if (!showToast) throw error;
        toast({ variant: 'destructive', title: 'Investment limit reached', description: message });
        return undefined;
      }
      if (!showToast) throw error;
      const newInvestment: InvestmentEntry = {
      ...investment,
      id: Date.now().toString()
    };
    
    setData(prev => ({
      ...prev,
      investments: [...prev.investments, newInvestment]
    }));
      if (showToast) toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to save investment to database. Saved locally instead."
      });
      return newInvestment;
    }
  };

  const addInvestmentAssetDetails = async (details: Omit<InvestmentAssetDetails, 'user_id'>): Promise<boolean> => {
    try {
      await investmentAssetDetailsService.create(details);
      const investmentAssetDetails = await investmentAssetDetailsService.getAll();
      setData(prev => ({ ...prev, investmentAssetDetails }));
      return true;
    } catch (error) {
      console.error('Error enabling detailed investment tracking:', error);
      toast({
        variant: 'destructive',
        title: 'Could not enable detailed tracking',
        description: getErrorMessage(error),
      });
      return false;
    }
  };

  const updateInvestmentAssetDetails = async (
    investmentId: string,
    fields: Partial<Pick<InvestmentAssetDetails, 'unit_label' | 'purity'>>,
  ): Promise<boolean> => {
    try {
      await investmentAssetDetailsService.update(investmentId, fields);
      const investmentAssetDetails = await investmentAssetDetailsService.getAll();
      setData(prev => ({ ...prev, investmentAssetDetails }));
      return true;
    } catch (error) {
      console.error('Error updating investment details:', error);
      toast({ variant: 'destructive', title: 'Could not update investment details', description: getErrorMessage(error) });
      return false;
    }
  };

  const addInvestmentAssetEvent = async (
    event: Omit<InvestmentAssetEvent, 'id' | 'user_id' | 'created_at'>,
  ): Promise<boolean> => {
    let investment = data.investments.find(item => item.id === event.investment_id);
    let details = data.investmentAssetDetails.find(item => item.investment_id === event.investment_id);
    if (!investment || !details) {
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
          description: getErrorMessage(error),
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
      const savedEvent = await investmentAssetEventService.create(event, metrics.invested, metrics.currentValue);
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
      console.error('Error recording detailed investment transaction:', error);
      if (isRestrictedInvestmentError(error)) showRestrictedInvestmentMessage();
      else toast({
        variant: 'destructive',
        title: 'Could not save investment transaction',
        description: getErrorMessage(error),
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
      await investmentAssetEventService.update(eventId, event, metrics.invested, metrics.currentValue);
      await refreshInvestmentAssetData();
      return true;
    } catch (error) {
      console.error('Error updating investment transaction:', error);
      toast({ variant: 'destructive', title: 'Could not update transaction', description: getErrorMessage(error) });
      return false;
    }
  };

  const deleteInvestmentAssetEvent = async (eventId: string): Promise<boolean> => {
    try {
      await investmentAssetEventService.delete(eventId);
      await refreshInvestmentAssetData();
      return true;
    } catch (error) {
      console.error('Error deleting investment transaction:', error);
      toast({ variant: 'destructive', title: 'Could not delete transaction', description: getErrorMessage(error) });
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
    try {
      const { data: realizedProfitLoss, error } = await (supabase.rpc as any)('withdraw_from_investment', {
        target_investment_id: investmentId,
        proceeds_amount: proceeds,
        withdrawal_date: date,
        target_account_id: accountId ?? null,
        invested_amount: investedAmount ?? null,
      });
      if (error) throw error;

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
      console.error('Error withdrawing from investment:', error);
      toast({
        variant: 'destructive',
        title: 'Could not withdraw from investment',
        description: getErrorMessage(error),
      });
      return undefined;
    }
  };

  const addSavingsTransaction = async (transaction: Omit<SavingsTransaction, 'id'>) => {
    if (!await canManageSavingsGoal(transaction.savings_goal_id)) {
      showRestrictedSavingsGoalMessage();
      return false;
    }
    try {
      const newTransaction = await savingsTransactionService.create(transaction);
      setData(prev => ({
        ...prev,
        savingsTransactions: [newTransaction, ...prev.savingsTransactions]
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
      
      toast({
        title: "Success",
        description: "Money added to savings goal successfully",
      });
      return true;
    } catch (error) {
      console.error('Error adding savings transaction:', error);
      if (isRestrictedSavingsGoalError(error)) {
        showRestrictedSavingsGoalMessage();
        return false;
      }
      toast({
        title: "Error",
        description: "Failed to add money to savings goal",
        variant: "destructive",
      });
      return false;
    }
  };

  const allocateExistingSavingsBalance = async (goalId: string, amount: number, date: string): Promise<boolean> => {
    if (!await canManageSavingsGoal(goalId)) {
      showRestrictedSavingsGoalMessage();
      return false;
    }
    const goal = data.savings.find(item => item.id === goalId);
    if (!goal || !Number.isFinite(amount) || amount < 0 || !date) return false;

    const recordedAmount = data.savingsTransactions
      .filter(transaction => transaction.savings_goal_id === goalId)
      .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);
    const currentAllocation = data.savingsTransactions
      .filter(transaction => transaction.savings_goal_id === goalId && transaction.notes?.startsWith('Existing balance allocation:'))
      .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);
    const reconciliation = Number(goal.current || 0) - recordedAmount;
    const allocationDelta = amount - currentAllocation;
    if (Math.abs(reconciliation) < 0.01 && Math.abs(allocationDelta) < 0.01) return true;

    try {
      const createdTransactions: SavingsTransaction[] = [];
      if (Math.abs(reconciliation) >= 0.01) {
        createdTransactions.push(await savingsTransactionService.create({
          savings_goal_id: goalId,
          amount: reconciliation,
          date,
          notes: `Existing balance adjustment: reconcile recorded transactions for ${goal.name}`,
        }));
      }
      if (Math.abs(allocationDelta) >= 0.01) {
        createdTransactions.push(await savingsTransactionService.create({
          savings_goal_id: goalId,
          amount: allocationDelta,
          date,
          notes: `Existing balance allocation: set ${goal.name} to ${amount}`,
        }));
      }
      setData(prev => ({
        ...prev,
        savingsTransactions: [...createdTransactions, ...prev.savingsTransactions],
        savings: prev.savings.map(item => item.id === goalId ? { ...item, current: Number(item.current || 0) + allocationDelta } : item),
      }));

      try {
        const [savings, savingsTransactions, budgets] = await Promise.all([
          savingsService.getAll(), savingsTransactionService.getAll(), budgetService.getAll(),
        ]);
        setData(prev => ({ ...prev, savings, savingsTransactions, budgets }));
      } catch (refreshError) {
        console.error('Allocation saved but refresh failed:', refreshError);
      }
      toast({ title: 'Existing balance allocated', description: `${amount.toLocaleString('en-IN')} allocated to ${goal.name}.` });
      return true;
    } catch (error) {
      console.error('Error allocating existing balance:', error);
      if (isRestrictedSavingsGoalError(error)) {
        showRestrictedSavingsGoalMessage();
        return false;
      }
      toast({ variant: 'destructive', title: 'Could not save allocation', description: getErrorMessage(error) });
      return false;
    }
  };

  const withdrawFromSavingsGoal = async (goalId: string, amount: number, date: string, notes?: string): Promise<boolean> => {
    const goal = data.savings.find(item => item.id === goalId);
    const usedAmount = data.expenses
      .filter(expense => expense.goalId === goalId)
      .reduce((total, expense) => total + Number(expense.amount || 0), 0);
    const available = goal ? Math.max(0, Number(goal.current || 0) - usedAmount) : 0;
    if (!goal || !Number.isFinite(amount) || amount <= 0 || amount > available || !date) {
      toast({ variant: 'destructive', title: 'Invalid withdrawal', description: `Enter an amount up to ${available.toLocaleString('en-IN')}.` });
      return false;
    }

    try {
      const { error } = await (supabase.rpc as any)('withdraw_from_savings_goal', {
        goal_id: goalId,
        withdrawal_amount: amount,
        withdrawal_date: date,
        withdrawal_notes: notes?.trim() || null,
      });
      if (error) throw error;

      try {
        const [savings, savingsTransactions, budgets] = await Promise.all([
          savingsService.getAll(),
          savingsTransactionService.getAll(),
          budgetService.getAll(),
        ]);
        setData(prev => ({ ...prev, savings, savingsTransactions, budgets }));
      } catch (refreshError) {
        console.error('Withdrawal saved but refresh failed:', refreshError);
      }
      toast({ title: 'Withdrawal recorded', description: `${amount.toLocaleString('en-IN')} withdrawn from ${goal.name} to your bank balance.` });
      return true;
    } catch (error) {
      console.error('Error withdrawing from savings goal:', error);
      toast({ variant: 'destructive', title: 'Could not record withdrawal', description: getErrorMessage(error) });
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
    try {
      await savingsTransactionService.delete(id);
      setData(prev => ({
        ...prev,
        savingsTransactions: prev.savingsTransactions.filter(t => t.id !== id)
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
      
      toast({
        title: "Success",
        description: "Savings transaction deleted successfully",
      });
    } catch (error) {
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
    if (id.startsWith('offline-')) {
      setData(prev => ({ ...prev, income: prev.income.map(item => item.id === id ? { ...item, ...income } : item) }));
      try { const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q.map((i: any) => i.tempId === id ? { ...i, payload: { ...i.payload, ...income } } : i))); } catch { /* ignore */ }
      return true;
    }
    try {
      const updatedIncome = await incomeService.update(id, income);
      setData(prev => ({
        ...prev,
        income: prev.income.map(item =>
          item.id === id ? updatedIncome : item
        )
      }));
    } catch (error) {
      console.error('Error updating income:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update income in database."
      });
    }
  };

  const updateExpense = async (id: string, expense: Partial<Omit<ExpenseEntry, 'id'>>) => {
    if (id.startsWith('offline-')) {
      setData(prev => ({ ...prev, expenses: prev.expenses.map(item => item.id === id ? { ...item, ...expense } : item) }));
      try { const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q.map((i: any) => i.tempId === id ? { ...i, payload: { ...i.payload, ...expense } } : i))); } catch { /* ignore */ }
      return true;
    }
    try {
      const prevExpense = data.expenses.find(e => e.id === id);
      const updatedExpense = await expenseService.update(id, expense);
      setData(prev => ({
        ...prev,
        expenses: prev.expenses.map(item =>
          item.id === id ? updatedExpense : item
        )
      }));
      const goalsToRefresh = new Set<string>();
      if (prevExpense?.goalId) goalsToRefresh.add(prevExpense.goalId);
      if (updatedExpense.goalId) goalsToRefresh.add(updatedExpense.goalId);
      for (const gid of goalsToRefresh) {
        await refreshGoalAfterLinkedExpense(gid);
      }
      return true;
    } catch (error) {
      console.error('Error updating expense:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to update expense in database."
      });
      return false;
    }
  };

  const updateSavings = async (id: string, savings: Partial<Omit<SavingsGoal, 'id'>>): Promise<boolean> => {
    if (!await canManageSavingsGoal(id)) {
      showRestrictedSavingsGoalMessage();
      return false;
    }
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
    if (id.startsWith('offline-')) {
      try { const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q.filter((i: any) => i.tempId !== id))); } catch { /* ignore */ }
      setData(prev => ({ ...prev, income: prev.income.filter(item => item.id !== id) }));
      try { const income = await incomeService.getAll(); setData(prev => ({ ...prev, income })); } catch { /* offline */ }
      return true;
    }
    try {
      await incomeService.delete(id);
      setData(prev => ({
        ...prev,
        income: prev.income.filter(item => item.id !== id)
      }));
      return true;
    } catch (error) {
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
    if (id.startsWith('offline-')) {
      try { const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q.filter((i: any) => i.tempId !== id))); } catch { /* ignore */ }
      setData(prev => ({ ...prev, expenses: prev.expenses.filter(item => item.id !== id) }));
      try { const expenses = await expenseService.getAll(); setData(prev => ({ ...prev, expenses })); } catch { /* offline */ }
      return true;
    }
    try {
      const previousExpense = data.expenses.find(item => item.id === id);
      await expenseService.delete(id);
      setData(prev => ({
        ...prev,
        expenses: prev.expenses.filter(item => item.id !== id)
      }));
      await refreshGoalAfterLinkedExpense(previousExpense?.goalId);
      return true;
    } catch (error) {
      console.error('Error deleting expense:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to delete expense from database."
      });
      return false;
    }
  };

  const deleteSavings = async (id: string) => {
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
      console.error('Error deleting investment:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: `Failed to delete investment and its history: ${getErrorMessage(error)}`
      });
      return false;
    }
  };

  const addBudget = async (budget: Omit<BudgetCategory, 'id'>): Promise<BudgetCategory | undefined> => {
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
      console.error('Error adding budget:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: `Failed to save budget: ${getErrorMessage(error)}`
      });
      return undefined;
    }
  };

  const deleteBudget = async (id: string) => {
    try {
      await budgetService.delete(id);
      setData(prev => ({
        ...prev,
        budgets: prev.budgets.filter(item => item.id !== id)
      }));
      return true;
    } catch (error) {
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
      accountFeaturesAvailable,
      resetFinancialData,
      refreshAccounts,
      addAccount,
      updateAccount,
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
      restoreGoal
    }}>
      {children}
    </FinancialContext.Provider>
  );
};
