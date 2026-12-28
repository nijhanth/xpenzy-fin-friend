import React, { useState, useMemo, useEffect } from 'react';
import { useCardGradient } from '@/lib/cardColors';
import { Target, Plus, Award, Wallet, History, WalletCards, Trash2, MoreHorizontal, ArrowDownToLine, ArrowUpFromLine, CircleCheck, Pencil } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { FormDialog } from '@/components/ui/form-dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { useFinancial } from '@/contexts/FinancialContext';
import { getAccountBalances } from '@/lib/financialAccounts';
import { formatDisplayDate } from '@/lib/dateFormat';
import { useAuth } from '@/contexts/AuthContext';
import { SavingsForm } from '@/components/forms/SavingsForm';
import { SavingsTransactionForm } from '@/components/forms/SavingsTransactionForm';
import { GoalSpendingForm } from '@/components/forms/GoalSpendingForm';
import { ExpenseForm } from '@/components/forms/ExpenseForm';
import { AIInsightsCard } from '@/components/ai/AIInsights';
import { EditDeleteMenu } from '@/components/ui/edit-delete-menu';
import { useToast } from '@/hooks/use-toast';
import { getNearestSavingsGoals } from '@/lib/nearestSavingsGoal';
import { PAID_PLANS_NOT_OPEN, READ_ONLY_SAVINGS_COPY } from '@/lib/planLimits';
import { savedInGoalsTotal, savingsAddedInRange } from '@/lib/addedMoney';
import { goalAllocations, netWorthSnapshot } from '@/lib/moneySelectors';

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

// On touch devices the keyboard covers the lower half of the dialog;
// keep the focused field visible inside the scrollable body.
const scrollFocusedFieldIntoView = (event: React.FocusEvent) => {
  const target = event.target as HTMLElement;
  if (!target.matches('input, textarea, select')) return;
  if (!window.matchMedia?.('(pointer: coarse)').matches) return;
  window.setTimeout(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
};
const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
}).format(amount);
const isBalanceReconciliation = (notes?: string) => notes?.startsWith('Existing balance adjustment:') ?? false;
const isExistingBalanceAllocation = (notes?: string) => notes?.startsWith('Existing balance allocation:') ?? false;
const isGoalAllocationMove = (notes?: string) => notes?.startsWith('Goal allocation moved:') ?? false;
type GoalActivityType = 'contribution' | 'withdrawal' | 'adjustment' | 'allocation' | 'spending';
const goalActivityLabel = (type: GoalActivityType) => ({
  contribution: 'Added to goal',
  withdrawal: 'Withdrawn to account',
  adjustment: 'Existing balance recorded',
  allocation: 'Existing savings assigned',
  spending: 'Spent from goal',
})[type];
const goalActivityTone = (type: GoalActivityType, amount = 0) => type === 'adjustment' ? 'text-muted-foreground' : type === 'allocation' ? (amount >= 0 ? 'text-savings' : 'text-expense') : type === 'contribution' ? 'text-savings' : 'text-expense';
const goalActivitySign = (type: GoalActivityType) => type === 'adjustment' || type === 'allocation' ? '' : type === 'contribution' ? '+' : '−';

export const Savings = () => {
  const { data, isLoading: isFinancialLoading, getSavingsTransactions, deleteSavingsTransaction, deleteExpense, markGoalCompleted, restoreGoal, allocateExistingSavingsBalance, moveSavingsGoalAllocation, getSavingsGoalLimit } = useFinancial();
  const cardGradient = useCardGradient('savings');
  const { user } = useAuth();
  const [savingsGoalLimit, setSavingsGoalLimit] = useState<number | null>(null);
  const [savingsLimitLoaded, setSavingsLimitLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    setSavingsLimitLoaded(false);
    if (!user?.id) return () => { active = false; };
    void getSavingsGoalLimit().then(limit => {
      if (active) setSavingsGoalLimit(limit);
    }).catch(error => {
      console.error('Could not load savings goal limit:', error);
      if (active) setSavingsGoalLimit(0);
    }).finally(() => {
      if (active) setSavingsLimitLoaded(true);
    });
    return () => { active = false; };
  }, [user?.id, getSavingsGoalLimit]);
  useEffect(() => {
    if (!user?.id) return;
    try {
      localStorage.removeItem(`xpenzy-opening-balance-${user.id}`);
    } catch (error) {
      console.error('Unable to remove the unused legacy savings balance:', error);
    }
  }, [user?.id]);
  const [goalAmountTarget, setGoalAmountTarget] = useState<{ id: string; name: string; current: number } | null>(null);
  const [goalAmountDraft, setGoalAmountDraft] = useState('0');
  const [goalAmountInitial, setGoalAmountInitial] = useState('0');
  const [isSavingGoalAmount, setIsSavingGoalAmount] = useState(false);
  const [goalAmountError, setGoalAmountError] = useState('');
  const [goalAmountAccountId, setGoalAmountAccountId] = useState<string | null>(null);
  const goalAmountLockRef = React.useRef(false);
  const [moveGoalTarget, setMoveGoalTarget] = useState<{id:string;name:string}|null>(null);
  const [moveFromAccountId, setMoveFromAccountId] = useState('');
  const [moveToAccountId, setMoveToAccountId] = useState('');
  const [moveAmount, setMoveAmount] = useState('');
  const [moveError, setMoveError] = useState('');
  const [isMovingGoal, setIsMovingGoal] = useState(false);
  const [assignmentToRemove, setAssignmentToRemove] = useState<{ id: string; name: string; amount: number } | null>(null);
  const [spendingGoalId, setSpendingGoalId] = useState<string | null>(null);
  const [withdrawalGoalId, setWithdrawalGoalId] = useState<string | null>(null);
  const [editingGoalExpenseId, setEditingGoalExpenseId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<string | null>(null);
  const { deleteSavings } = useFinancial();
  const { toast } = useToast();
  const [transactionFormOpen, setTransactionFormOpen] = useState(false);
  const [currentSavingsGoal, setCurrentSavingsGoal] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<string | null>(null);
  const [expandedGoals, setExpandedGoals] = useState<Set<string>>(new Set());
  const [goalToClose, setGoalToClose] = useState<{ id: string; name: string; netSaved: number } | null>(null);
  const [goalToDelete, setGoalToDelete] = useState<{ id: string; name: string } | null>(null);
  const [targetReachedGoal, setTargetReachedGoal] = useState<{ id: string; name: string; netSaved: number; target: number } | null>(null);
  const promptedTargetGoalsRef = React.useRef(new Set<string>());
  const getGoalUsedAmount = (goalId: string) => data.expenses
    .filter(expense => expense.goalId === goalId)
    .reduce((total, expense) => total + Number(expense.amount || 0), 0);
  
  // Shared definition (addedMoney): goal current balances minus
  // goal-linked spending, incl. existing assignments + completed goals.
  const savingsBalance = savedInGoalsTotal(data);

  // Active-only buckets — KPI/circle should reflect only active goals
  const activeGoals = Array.from(new Map(data.savings.filter(g => (g.status ?? 'active') === 'active').map(goal => [goal.id, goal])).values());
  const manageableGoalIds = useMemo(() => {
    if (!savingsLimitLoaded || savingsGoalLimit === null) return new Set<string>();
    const orderedGoals = [...activeGoals].sort((a, b) => {
      const createdAtDifference = String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
      return createdAtDifference || a.id.localeCompare(b.id);
    });
    return new Set(orderedGoals.slice(0, savingsGoalLimit).map(goal => goal.id));
  }, [activeGoals, savingsGoalLimit, savingsLimitLoaded]);
  const hasRestrictedActiveGoals = savingsLimitLoaded && savingsGoalLimit !== null && activeGoals.length > savingsGoalLimit;
  const hasReachedSavingsGoalLimit = savingsLimitLoaded && savingsGoalLimit !== null && activeGoals.length >= savingsGoalLimit;
  const activeTargets = activeGoals.reduce((sum, g) => sum + g.target, 0);
  const activeRemainingSaved = savedInGoalsTotal({ savings: activeGoals, expenses: data.expenses });
  const overallProgress = activeTargets > 0 ? Math.min((activeRemainingSaved / activeTargets) * 100, 100) : 0;
  const hasActiveGoals = activeGoals.length > 0;
  const today = new Date();
  const currentMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const currentMonthEnd = `${currentMonthKey}-${String(new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()).padStart(2, '0')}`;
  // Net added (additions − withdrawals + starting balances), same
  // selector Home cash-left uses, so the two always reconcile.
  const monthlyContributions = savingsAddedInRange(data, `${currentMonthKey}-01`, currentMonthEnd);
  const completedGoalsCount = data.savings.filter(goal => (goal.status ?? 'active') === 'completed').length;

  // Account balances are the source of truth for available cash; goal assignments earmark part of it.
  const accountBalances = useMemo(() => getAccountBalances(data), [data]);
  const estimatedBankBalance = data.accounts
    .filter(account => account.isActive)
    .reduce((total, account) => total + (accountBalances.get(account.id) || 0), 0);
  const getExistingAllocationForGoal = (goalId: string) => data.savingsTransactions
    .filter(transaction => transaction.savings_goal_id === goalId && isExistingBalanceAllocation(transaction.notes))
    .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);
  const totalExistingBalanceAllocated = data.savingsTransactions
    .filter(transaction => isExistingBalanceAllocation(transaction.notes))
    .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);
  const snapshot = netWorthSnapshot(data);
  const allocations = goalAllocations(data);
  const allocationForGoal = (goalId: string) => allocations.find(a => a.goalId === goalId);
  // Free = accounts - all goal allocation (goals live inside accounts).
  const availableBankBalance = Math.max(0, snapshot.freeBalance);
  const editedSavingsTransaction = editingTransaction
    ? data.savingsTransactions.find(transaction => transaction.id === editingTransaction)
    : undefined;
  const editedTransactionAccountIsActive = editedSavingsTransaction?.account_id
    ? data.accounts.some(account => account.id === editedSavingsTransaction.account_id && account.isActive)
    : false;
  const availableBalanceForSavings = Math.max(
    0,
    availableBankBalance + (
      editedSavingsTransaction &&
      editedTransactionAccountIsActive &&
      editedSavingsTransaction.amount > 0 &&
      !isBalanceReconciliation(editedSavingsTransaction.notes) &&
      !isExistingBalanceAllocation(editedSavingsTransaction.notes)
        ? editedSavingsTransaction.amount
        : 0
    )
  );
  const currentGoalExistingAllocation = goalAmountTarget ? getExistingAllocationForGoal(goalAmountTarget.id) : 0;
  const goalAmountLimit = currentGoalExistingAllocation + availableBankBalance;

  const openGoalAmountDialog = (goal: { id: string; name: string; current: number; kept_account_id?: string | null }) => {
    setGoalAmountTarget(goal);
    setGoalAmountAccountId(goal.kept_account_id ?? allocationForGoal(goal.id)?.keptAccountId
      ?? data.accounts.find(a => a.isActive && a.isDefault)?.id ?? null);
    const existing = String(getExistingAllocationForGoal(goal.id));
    setGoalAmountDraft(existing);
    setGoalAmountInitial(existing);
    setGoalAmountError('');
  };
  const saveExistingGoalAmount = async () => {
    if (!goalAmountTarget || goalAmountLockRef.current) return;
    const amount = Number(goalAmountDraft);
    if (goalAmountDraft.trim() === '' || !Number.isFinite(amount) || amount < 0 || amount > goalAmountLimit) {
      setGoalAmountError(`Enter an amount between ₹0 and ${formatCurrency(goalAmountLimit)}.`);
      window.setTimeout(() => {
        const element = document.getElementById('existing-goal-amount');
        element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        element?.focus({ preventScroll: true });
      }, 50);
      return;
    }
    setGoalAmountError('');
    goalAmountLockRef.current = true;
    setIsSavingGoalAmount(true);
    try {
      if (!goalAmountAccountId) { setGoalAmountError('Choose where this savings money is kept.'); return; }
      const saved = await allocateExistingSavingsBalance(goalAmountTarget.id, amount, istToday(), goalAmountAccountId);
      if (!saved) return;
      setGoalAmountTarget(null);
    } finally {
      goalAmountLockRef.current = false;
      setIsSavingGoalAmount(false);
    }
  };

  useEffect(() => {
    if (targetReachedGoal || goalToClose) return;
    const reached = activeGoals.find(goal => {
      const netSaved = savedInGoalsTotal({ savings: [goal], expenses: data.expenses });
      return Number(goal.target || 0) > 0 && netSaved >= Number(goal.target || 0) && !promptedTargetGoalsRef.current.has(goal.id);
    });
    if (reached) {
      promptedTargetGoalsRef.current.add(reached.id);
      setTargetReachedGoal({ id: reached.id, name: reached.name, netSaved: savedInGoalsTotal({ savings: [reached], expenses: data.expenses }), target: Number(reached.target || 0) });
    }
  }, [activeGoals, data.expenses, targetReachedGoal, goalToClose]);

  // Circle displays active progress
  const totalSavings = activeRemainingSaved;
  const totalTargets = activeTargets;

  const handleEdit = (entryId: string) => {
    setEditingEntry(entryId);
    setIsFormOpen(true);
  };

  const handleDelete = async (entryId: string) => {
    const deleted = await deleteSavings(entryId);
    if (deleted) {
      toast({
        title: "Savings Goal Deleted",
        description: "Savings goal has been successfully deleted."
      });
    }
  };

  const handleAddMoney = (goalId: string, goalName: string) => {
    setCurrentSavingsGoal({ id: goalId, name: goalName });
    setEditingTransaction(null);
    setTransactionFormOpen(true);
  };

  const toggleGoalHistory = (goalId: string) => {
    const newExpanded = new Set(expandedGoals);
    if (newExpanded.has(goalId)) {
      newExpanded.delete(goalId);
    } else {
      newExpanded.add(goalId);
    }
    setExpandedGoals(newExpanded);
  };

  const handleEditTransaction = (transactionId: string, goal: any) => {
    setCurrentSavingsGoal({ id: goal.id, name: goal.name });
    setEditingTransaction(transactionId);
    setTransactionFormOpen(true);
  };

  const handleDeleteTransaction = async (transactionId: string) => {
    try {
      await deleteSavingsTransaction(transactionId);
      toast({
        title: "Success",
        description: "Savings transaction deleted successfully",
      });
    } catch (error) {
      console.error('Error deleting transaction:', error);
      toast({
        title: "Error",
        description: "Failed to delete savings transaction",
        variant: "destructive",
      });
    }
  };

  const handleDeleteGoalSpending = async (expenseId: string) => {
    try {
      const deleted = await deleteExpense(expenseId);
      if (!deleted) return;
      toast({ title: 'Goal spending deleted', description: 'The goal balance and spending history have been updated.' });
    } catch (error) {
      console.error('Error deleting goal spending:', error);
      toast({ title: 'Could not delete goal spending', description: 'Please try again.', variant: 'destructive' });
    }
  };

  // Combine contributions and linked expenses so the history explains goal spending.
  const getSavingsGoalActivity = (goalId: string) => {
    const goalTransactions = getSavingsTransactions(goalId);
    const allocationTransactions = goalTransactions.filter(transaction => isExistingBalanceAllocation(transaction.notes));
    const currentAllocation = allocationTransactions.reduce((total, transaction) => total + Number(transaction.amount || 0), 0);
    const latestAllocation = allocationTransactions[0];

    return [
      ...goalTransactions.filter(transaction => !isBalanceReconciliation(transaction.notes) && !isExistingBalanceAllocation(transaction.notes) && !(isGoalAllocationMove(transaction.notes) && Number(transaction.amount)<0)).map(transaction => ({
        id: transaction.id,
        date: transaction.date,
        amount: Math.abs(Number(transaction.amount || 0)),
        notes: transaction.notes,
        type: isGoalAllocationMove(transaction.notes) ? 'allocation' as const : Number(transaction.amount) < 0 ? 'withdrawal' as const : 'contribution' as const,
        transaction,
      })),
      ...(currentAllocation > 0 ? [{
        id: `allocation-${goalId}`,
        date: latestAllocation?.date ?? '',
        amount: currentAllocation,
        notes: null,
        type: 'allocation' as const,
        transaction: latestAllocation ?? null,
      }] : []),
      ...data.expenses.filter(expense => expense.goalId === goalId).map(expense => ({
        id: expense.id,
        date: expense.date,
        amount: Number(expense.amount || 0),
        notes: expense.notes,
        type: 'spending' as const,
        transaction: null,
      })),
    ].sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  };

  const openMoveGoalDialog = (goal:{id:string;name:string}) => {
    const allocation = allocationForGoal(goal.id);
    const first = allocation ? [...allocation.byAccount.entries()][0] : undefined;
    setMoveGoalTarget(goal);
    setMoveFromAccountId(first?.[0] || '');
    setMoveAmount(first ? String(first[1]) : '');
    setMoveToAccountId(data.accounts.find(a=>a.isActive && a.id!==first?.[0])?.id || '');
    setMoveError('');
  };
  const saveMoveGoalAllocation = async () => {
    if (!moveGoalTarget || isMovingGoal) return;
    const allocation = allocationForGoal(moveGoalTarget.id);
    const kept = allocation?.byAccount.get(moveFromAccountId) || 0;
    const amount = Number(moveAmount);
    if (!moveFromAccountId || !moveToAccountId || moveFromAccountId===moveToAccountId || !(amount>0) || amount>kept+0.005) {
      setMoveError(`Choose another account and amount up to ${formatCurrency(kept)} kept in the selected account. Goal total will not change.`);
      return;
    }
    setIsMovingGoal(true);
    try {
      const moved = await moveSavingsGoalAllocation(moveGoalTarget.id, amount, istToday(), moveFromAccountId, moveToAccountId);
      if (moved) { setMoveGoalTarget(null); toast({title:'Goal allocation moved',description:'Goal total unchanged. Account balances unchanged.'}); }
    } finally { setIsMovingGoal(false); }
  };
  const removeExistingAssignment = async () => {
    if (!assignmentToRemove) return;
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const keptId = data.savings.find(g => g.id === assignmentToRemove.id)?.kept_account_id
      ?? data.accounts.find(a => a.isActive && a.isDefault)?.id ?? null;
    const removed = await allocateExistingSavingsBalance(assignmentToRemove.id, 0, date, keptId);
    if (removed) setAssignmentToRemove(null);
  };

  // Shared with AI tips: least remaining, earliest target date, then %.
  // A tie on remaining + target date returns both goals.
  const nearestGoals = getNearestSavingsGoals(data, today);
  const nearestEstimateText = (entry: (typeof nearestGoals)[number]) => {
    if (entry.remaining <= 0) return 'Goal complete. Well done!';
    const base = `Only ${formatCurrency(entry.remaining)} left`;
    const { estimate } = entry;
    if (!estimate.months) return base;
    const months = `${estimate.months} month${estimate.months === 1 ? '' : 's'}`;
    return estimate.basis === 'recurring'
      ? `${base} · at ${formatCurrency(estimate.monthlyRate)}/month for this goal, about ${months}`
      : `${base} · based on additions in the last active month ${formatCurrency(estimate.monthlyRate)} total, about ${months}`;
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-2.5 overflow-x-clip p-3 pb-8 animate-fade-in sm:p-4">
      <section className="overflow-hidden rounded-[24px] p-4 text-white shadow-lg" style={cardGradient}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Savings</h1>
            <p className="mt-0.5 text-[13px] text-white/70">{activeGoals.length} active {activeGoals.length === 1 ? 'goal' : 'goals'} · {monthlyContributions >= 0 ? `${formatCurrency(monthlyContributions)} added this month` : `${formatCurrency(Math.abs(monthlyContributions))} withdrawn net this month`}</p>
          </div>
          <Button data-tour="add-goal" className="h-11 shrink-0 rounded-full bg-sky-500 px-4 font-semibold text-white hover:bg-sky-400" onClick={() => setIsFormOpen(true)} disabled={hasReachedSavingsGoalLimit}>
            <Plus className="mr-1 h-4 w-4" /> New goal
          </Button>
        </div>
        <p className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-white/60">Allocated to goals · inside accounts</p>
        <p className="mt-1 text-[28px] font-extrabold leading-tight tabular-nums">{formatCurrency(savingsBalance)}</p>
        <p className="mt-1 text-xs text-white/75">
          Accounts {formatCurrency(snapshot.accountsBalance)} · Free balance {formatCurrency(snapshot.freeBalance)}
          {snapshot.unmappedGoalMoney > 0 ? ` · ${formatCurrency(snapshot.unmappedGoalMoney)} not assigned to an account yet` : ''}
        </p>
        {snapshot.goalsExceedAccounts && (
          <p className="mt-1 text-xs font-semibold text-amber-200">Goals are more than account balances. Assign each goal to where it is kept, or add the missing account/opening balance.</p>
        )}
      </section>

      <FormDialog
        open={Boolean(goalAmountTarget)}
        onClose={() => setGoalAmountTarget(null)}
        title={`Assign existing savings${goalAmountTarget ? ` to ${goalAmountTarget.name}` : ''}`}
        onSave={() => saveExistingGoalAmount()}
        saveLabel="Save assignment"
        saveClassName="bg-savings text-white"
        saving={isSavingGoalAmount}
        dirty={goalAmountDraft !== goalAmountInitial}
        size="sm"
      >
        <div className="space-y-4">
            <div className="rounded-lg bg-muted/50 p-3 text-sm">
              <p className="font-medium">Free balance (accounts − goals): {formatCurrency(snapshot.freeBalance)}</p>
              <p className="mt-1 text-xs text-muted-foreground">Goal money is already inside your accounts. Assigning it only names where it is kept — account balances and net worth do not change.</p>
            </div>
            <div className="space-y-2">
              <label htmlFor="existing-goal-amount" className="text-sm font-medium">Existing savings assigned to this goal</label>
              <Input
                id="existing-goal-amount"
                type="number"
                inputMode="decimal"
                min="0"
                max={goalAmountLimit}
                step="1"
                value={goalAmountDraft === '0' ? '' : goalAmountDraft}
                onChange={(event) => { setGoalAmountDraft(event.target.value); setGoalAmountError(''); }}
              />
              {goalAmountError && <p role="alert" className="text-xs font-medium text-destructive">{goalAmountError}</p>}
              <p className="text-xs text-muted-foreground">Up to {formatCurrency(goalAmountLimit)} can be assigned to this goal.</p>
            </div>
            <div className="space-y-2">
              <label htmlFor="existing-goal-account" className="text-sm font-medium">Where is this money kept? (required)</label>
              <select id="existing-goal-account" value={goalAmountAccountId || ''}
                onChange={(event) => { setGoalAmountAccountId(event.target.value || null); setGoalAmountError(''); }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select kept-in account</option>
                {data.accounts.filter(a => a.isActive).map(account => (
                  <option key={account.id} value={account.id}>{account.name} · {account.bankName}{account.lastFour ? ` · ••${account.lastFour}` : ''}</option>
                ))}
              </select>
              {data.accounts.filter(a => a.isActive).length === 0 && (
                <p className="text-xs font-semibold text-destructive">Add a bank/cash account in Settings → Accounts first.</p>
              )}
            </div>
        </div>
      </FormDialog>

      <FormDialog
        open={Boolean(moveGoalTarget)}
        onClose={() => setMoveGoalTarget(null)}
        title={`Change kept account${moveGoalTarget ? ` · ${moveGoalTarget.name}` : ''}`}
        onSave={() => saveMoveGoalAllocation()}
        saveLabel="Move allocation"
        saveClassName="bg-savings text-white"
        saving={isMovingGoal}
        dirty={Boolean(moveGoalTarget)}
        size="sm"
      >
        <div className="space-y-4">
          <p className="rounded-lg bg-muted/50 p-3 text-sm">Move where this goal money is kept. <b>Goal total and account balances do not change.</b></p>
          <div className="space-y-2">
            <label htmlFor="move-goal-from" className="text-sm font-medium">Currently kept in</label>
            <select id="move-goal-from" value={moveFromAccountId} onChange={e=>{setMoveFromAccountId(e.target.value); const kept=moveGoalTarget?allocationForGoal(moveGoalTarget.id)?.byAccount.get(e.target.value)||0:0; setMoveAmount(String(kept)); setMoveError('');}} className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              <option value="">Select account</option>
              {moveGoalTarget && [...(allocationForGoal(moveGoalTarget.id)?.byAccount.entries()||[])].map(([id,amount])=>(
                <option key={id} value={id}>{data.accounts.find(a=>a.id===id)?.name || 'Archived account'} · {formatCurrency(amount)}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor="move-goal-amount" className="text-sm font-medium">Amount to move (₹)</label>
            <Input id="move-goal-amount" type="number" inputMode="decimal" min="0" step="0.01" value={moveAmount} onChange={e=>{setMoveAmount(e.target.value);setMoveError('');}} />
          </div>
          <div className="space-y-2">
            <label htmlFor="move-goal-to" className="text-sm font-medium">Move to account</label>
            <select id="move-goal-to" value={moveToAccountId} onChange={e=>{setMoveToAccountId(e.target.value);setMoveError('');}} className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              <option value="">Select account</option>
              {data.accounts.filter(a=>a.isActive && a.id!==moveFromAccountId).map(account=>(
                <option key={account.id} value={account.id}>{account.name} · balance {formatCurrency(accountBalances.get(account.id)||0)}</option>
              ))}
            </select>
          </div>
          {moveError && <p role="alert" className="text-xs font-medium text-destructive">{moveError}</p>}
        </div>
      </FormDialog>

      {nearestGoals.length > 0 && (
        <section className="overflow-hidden rounded-[24px] border border-amber-400/40 p-4 text-white shadow-lg" style={cardGradient}>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            🎯 {nearestGoals.length > 1 ? `${nearestGoals.length} nearest goals` : 'Nearest goal'}
          </p>
          <div className={nearestGoals.length > 1 ? 'mt-2 grid min-w-0 gap-4 sm:grid-cols-2' : 'mt-1 min-w-0'}>
            {nearestGoals.map((entry) => (
              <div key={entry.goal.id} className="min-w-0">
                <p className="break-words text-lg font-extrabold">{entry.goal.name} {Math.round(entry.pct)}% done</p>
                <div className="my-2.5 h-2.5 overflow-hidden rounded-full bg-white/20">
                  <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-400 transition-all duration-700" style={{ width: `${entry.pct}%` }} />
                </div>
                <p className="text-[13px] opacity-90">{nearestEstimateText(entry)}</p>
                {entry.targetDate && <p className="mt-0.5 text-xs opacity-75">Target date: {formatDisplayDate(entry.targetDate)}</p>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Savings Goals */}
      <Card className="border-border/80 bg-gradient-card shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between px-4 py-4 sm:px-6">
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            <Target className="w-5 h-5" />
            Savings Goals
          </CardTitle>
          <Badge variant="secondary">{activeGoals.length} active</Badge>
        </CardHeader>
        <CardContent className="px-3 pb-4 sm:px-6">
          {hasRestrictedActiveGoals && <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-foreground sm:p-4">
            <p className="font-semibold">Some savings goals are read-only on your current plan.</p>
            <p className="mt-1 text-muted-foreground">{READ_ONLY_SAVINGS_COPY} {PAID_PLANS_NOT_OPEN}</p>
          </div>}
          {hasReachedSavingsGoalLimit && !hasRestrictedActiveGoals && <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-foreground sm:p-4">
            <p className="font-semibold">You’ve reached your active savings goal limit of {savingsGoalLimit}.</p>
            <p className="mt-1 text-muted-foreground">{PAID_PLANS_NOT_OPEN} Close or delete an active goal to free a slot for a new one. Your existing goals stay fully editable.</p>
          </div>}
          {activeGoals.length > 0 ? (
            <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
              {activeGoals.map((goal) => {
                const canManageGoal = savingsLimitLoaded && (savingsGoalLimit === null || manageableGoalIds.has(goal.id));
                const used = getGoalUsedAmount(goal.id);
                const netSaved = savedInGoalsTotal({ savings: [goal], expenses: data.expenses });
                const progress = goal.target > 0 ? (netSaved / goal.target) * 100 : 0;
                const remaining = Math.max(0, goal.target - netSaved);

                return (
                  <div key={goal.id} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border/70 bg-background/60 p-3 shadow-sm transition-shadow hover:shadow-card sm:gap-4 sm:p-4">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2"><h3 className="break-words font-semibold leading-tight text-foreground">{goal.name}</h3>{!canManageGoal && savingsLimitLoaded && <Badge variant="outline" className="border-amber-500/40 text-amber-700">Read-only</Badge>}</div>
                        <p className="mt-1 text-sm text-muted-foreground">{formatCurrency(netSaved)} <span className="text-xs">of {formatCurrency(goal.target)} saved</span></p>
                        {goal.date && <p className="mt-0.5 text-xs text-muted-foreground">Target date: {formatDisplayDate(goal.date)}</p>}
                        {(() => {
                          const allocation = allocationForGoal(goal.id);
                          const keptNames = allocation ? [...allocation.byAccount.entries()]
                            .map(([id,amount]) => `${data.accounts.find(a => a.id === id)?.name || 'Archived account'} ${formatCurrency(amount)}`) : [];
                          return allocation && allocation.unmapped > 0 ? (
                            <p className="mt-0.5 text-xs font-semibold text-amber-600">
                              {formatCurrency(allocation.unmapped)} not assigned to an account yet.{' '}
                              <button type="button" className="underline" onClick={() => openGoalAmountDialog(goal)}>Assign where kept</button>
                            </p>
                          ) : keptNames.length ? (
                            <p className="mt-0.5 text-xs text-muted-foreground">Kept in {keptNames.join(', ')}{allocation && allocation.unmapped>0 ? ` · ${formatCurrency(allocation.unmapped)} unassigned` : ''}{' '}
                              {canManageGoal && <button type="button" className="font-semibold text-primary underline" onClick={() => openMoveGoalDialog(goal)}>Change kept account</button>}
                            </p>
                          ) : null;
                        })()}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {canManageGoal && <Button
                          variant="default"
                          onClick={() => handleAddMoney(goal.id, goal.name)}
                          className="h-11 bg-savings px-3 text-white hover:bg-savings/90" aria-label={`Add money to ${goal.name}`}
                        >
                          <Wallet className="h-4 w-4 sm:mr-1" />
                          <span>Add money</span>
                        </Button>}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="icon" className="h-11 w-11" aria-label={`Actions for ${goal.name}`}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuItem className="min-h-11" onSelect={() => toggleGoalHistory(goal.id)}>
                              <History className="mr-2 h-4 w-4" />{expandedGoals.has(goal.id) ? 'Hide history' : 'History'}
                            </DropdownMenuItem>
                            <DropdownMenuItem className="min-h-11" disabled={netSaved <= 0} onSelect={() => setWithdrawalGoalId(goal.id)}>
                              <ArrowUpFromLine className="mr-2 h-4 w-4" />Withdraw to account
                            </DropdownMenuItem>
                            {canManageGoal && <DropdownMenuItem className="min-h-11" onSelect={() => setSpendingGoalId(goal.id)}>
                              <ArrowDownToLine className="mr-2 h-4 w-4" />Spend from goal
                            </DropdownMenuItem>}
                            {canManageGoal && <DropdownMenuItem className="min-h-11" onSelect={() => openGoalAmountDialog(goal)}>
                              <WalletCards className="mr-2 h-4 w-4" />Assign existing savings
                            </DropdownMenuItem>}
                            {canManageGoal && <DropdownMenuItem className="min-h-11" onSelect={() => openMoveGoalDialog(goal)}>
                              <WalletCards className="mr-2 h-4 w-4" />Change kept account
                            </DropdownMenuItem>}
                            {canManageGoal && <DropdownMenuItem className="min-h-11" onSelect={() => handleEdit(goal.id)}>
                              <Pencil className="mr-2 h-4 w-4" />Edit goal
                            </DropdownMenuItem>}
                            {canManageGoal && progress >= 100 && <DropdownMenuItem className="min-h-11 text-success focus:text-success" onSelect={() => setGoalToClose({ id: goal.id, name: goal.name, netSaved })}>
                              <CircleCheck className="mr-2 h-4 w-4" />Close goal
                            </DropdownMenuItem>}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="min-h-11 text-destructive focus:text-destructive" onSelect={() => setGoalToDelete({ id: goal.id, name: goal.name })}>
                              <Trash2 className="mr-2 h-4 w-4" />Delete goal
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                    <Progress value={Math.min(progress, 100)} className="h-2.5" />
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                      <span className="font-medium text-muted-foreground">{Math.round(progress)}% complete</span>
                      <span className="text-muted-foreground">{formatCurrency(remaining)} remaining <span className="hidden sm:inline">• Used: {formatCurrency(used)}</span></span>
                    </div>

                    {/* Transaction History */}
                    {expandedGoals.has(goal.id) && (
                      <>
                        <Separator />
                        <div className="space-y-2">
                          <h4 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                            <History className="w-3 h-3" />
                            Transaction History
                          </h4>
                          {getSavingsGoalActivity(goal.id).length > 0 ? (
                            <div className="space-y-2 max-h-32 overflow-y-auto">
                              {getSavingsGoalActivity(goal.id).map((activity) => (
                                <div key={`${activity.type}-${activity.id}`} className="flex items-center justify-between text-xs p-2 bg-secondary/30 rounded">
                                  <div className="flex-1">
                                    <span className="font-medium">{goalActivityLabel(activity.type)}</span>
                                    <p className="text-muted-foreground">{formatDisplayDate(activity.date)}</p>
                                    {(activity.transaction?.destination_account_id || activity.transaction?.account_id) && <p className="text-muted-foreground">
                                      {activity.transaction?.from_account_id && activity.transaction.from_account_id !== activity.transaction.destination_account_id
                                        ? `${data.accounts.find(a => a.id === activity.transaction?.from_account_id)?.name || 'Account'} → `
                                        : 'Kept in '}
                                      {data.accounts.find(account => account.id === (activity.transaction?.destination_account_id || activity.transaction?.account_id))?.name || 'Archived account'}
                                    </p>}
                                    {activity.notes && (
                                      <p className="text-muted-foreground text-xs mt-1">{activity.notes}</p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <div className="text-right">
                                      <span className={`font-semibold ${goalActivityTone(activity.type, activity.amount)}`}>
                                        {goalActivitySign(activity.type)}{formatCurrency(activity.amount)}
                                      </span>
                                    </div>
                                    {canManageGoal && activity.type === 'contribution' && activity.transaction && <EditDeleteMenu
                                      onEdit={() => handleEditTransaction(activity.transaction.id, goal)}
                                      onDelete={() => handleDeleteTransaction(activity.transaction.id)}
                                      itemName="transaction"
                                      deleteTitle="Delete Contribution"
                                      deleteDescription="Are you sure you want to delete this contribution? This will affect the total saved amount."
                                    />}
                                    {canManageGoal && activity.type === 'allocation' && (
                                      <div className="flex items-center gap-1">
                                        <Button variant="ghost" className="h-11" onClick={() => openGoalAmountDialog(goal)} aria-label="Edit existing savings assignment">Edit assignment</Button>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          className="h-11 text-destructive hover:text-destructive"
                                          onClick={() => setAssignmentToRemove({ id: goal.id, name: goal.name, amount: activity.amount })}
                                          aria-label={`Remove existing savings assignment for ${goal.name}`}
                                        >
                                          <Trash2 className="mr-1 h-3.5 w-3.5" />
                                          Remove
                                        </Button>
                                      </div>
                                    )}
                                    {canManageGoal && activity.type === 'spending' && <EditDeleteMenu
                                      onEdit={() => setEditingGoalExpenseId(activity.id)}
                                      onDelete={() => handleDeleteGoalSpending(activity.id)}
                                      itemName="goal spending"
                                      deleteTitle="Delete Goal Spending"
                                      deleteDescription="This removes the linked expense and updates the amount used from this goal."
                                    />}
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">No transactions yet</p>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-muted-foreground">
              <Target className="w-16 h-16 mx-auto mb-4 opacity-50" />
              <h3 className="text-lg font-medium mb-2">No active savings goals</h3>
              <p className="mx-auto mb-4 max-w-md text-sm">Add your bank accounts and opening balances in Settings → Accounts. Create a savings goal whenever you want to set money aside for something specific.</p>
              <Button onClick={() => setIsFormOpen(true)} className="bg-savings text-white" disabled={hasReachedSavingsGoalLimit}>
                <Plus className="w-4 h-4 mr-2" />
                Create a savings goal
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Completed Goals (History) */}
      {data.savings.some(g => (g.status ?? 'active') === 'completed') && (
        <Card className="bg-gradient-card border-border shadow-card">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <Award className="w-5 h-5 text-success" />
              Completed Goals
            </CardTitle>
            <Badge variant="outline">{completedGoalsCount} completed</Badge>
          </CardHeader>
          <CardContent className="px-3 sm:px-6">
            <div className="space-y-3">
              {data.savings.filter(g => (g.status ?? 'active') === 'completed').map(goal => {
                const activity = getSavingsGoalActivity(goal.id);
                const withdrawable = savedInGoalsTotal({ savings: [goal], expenses: data.expenses });
                return (
                  <div key={goal.id} className="rounded-xl border border-success/20 bg-success/5 p-3 sm:p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-medium text-muted-foreground line-through">{goal.name}</h3>
                          <Badge variant="outline" className="text-success border-success">
                            <Award className="w-3 h-3 mr-1" /> Completed
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Saved {formatCurrency(goal.current)} • Used {formatCurrency(getGoalUsedAmount(goal.id))} • Target {formatCurrency(goal.target)}
                        </p>
                        {goal.completed_date && <p className="text-xs text-muted-foreground">Completed on {formatDisplayDate(goal.completed_date)}</p>}
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                        <Button variant="outline" className="h-11 w-full" onClick={() => toggleGoalHistory(goal.id)}>
                          <History className="mr-1 h-3.5 w-3.5" />
                          {expandedGoals.has(goal.id) ? 'Hide history' : 'View history'}
                        </Button>
                        <Button variant="outline" className="h-11 w-full" onClick={() => setWithdrawalGoalId(goal.id)} disabled={withdrawable <= 0}>
                          Withdraw to account
                        </Button>
                        <Button variant="outline" className="h-11 w-full" onClick={() => restoreGoal(goal.id)} disabled={hasReachedSavingsGoalLimit} title={hasReachedSavingsGoalLimit ? 'Close or delete an active goal to free a slot before restoring this goal. Upgrade in Subscription for more goals.' : undefined}>Restore goal</Button>
                        <EditDeleteMenu
                          onEdit={() => undefined}
                          onDelete={() => handleDelete(goal.id)}
                          canEdit={false}
                          itemName="savings goal"
                          deleteTitle="Delete Savings Goal"
                          deleteDescription="This permanently deletes the goal and its contribution history. Expenses linked to it remain in your expense records but are no longer counted toward this goal."
                        />
                      </div>
                    </div>
                    {expandedGoals.has(goal.id) && (
                      <div className="mt-4 space-y-2 border-t border-success/20 pt-3">
                        <h4 className="text-sm font-medium text-muted-foreground">Goal history</h4>
                        {activity.length > 0 ? activity.map(item => (
                          <div key={`${item.type}-${item.id}`} className="flex flex-col gap-2 rounded-lg bg-background/70 p-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <p className="font-medium">{goalActivityLabel(item.type)}</p>
                              <p className="text-xs text-muted-foreground">{formatDisplayDate(item.date)}</p>
                              {item.notes && <p className="mt-1 text-xs text-muted-foreground">{item.notes}</p>}
                            </div>
                            <div className="flex items-center justify-between gap-2 sm:justify-end">
                              <span className={`shrink-0 font-semibold ${goalActivityTone(item.type, item.amount)}`}>
                                {goalActivitySign(item.type)}{formatCurrency(item.amount)}
                              </span>
                              {item.type === 'allocation' && <Button variant="ghost" className="h-11" onClick={() => openGoalAmountDialog(goal)} aria-label="Edit existing savings assignment">Edit assignment</Button>}
                              {item.type === 'spending' && <EditDeleteMenu
                                onEdit={() => setEditingGoalExpenseId(item.id)}
                                onDelete={() => handleDeleteGoalSpending(item.id)}
                                itemName="goal spending"
                                deleteTitle="Delete Goal Spending"
                                deleteDescription="This removes the linked expense and updates the amount used from this goal."
                              />}
                            </div>
                          </div>
                        )) : <p className="text-xs text-muted-foreground">No contribution or spending history for this goal.</p>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
      <AIInsightsCard title="AI savings tips" focus="savings" autoGenerate isDataLoading={isFinancialLoading} currentScreen="savings" />
      <SavingsForm 
        open={isFormOpen} 
        onClose={() => {
          setIsFormOpen(false);
          setEditingEntry(null);
        }}
        editingId={editingEntry}
      />

      <AlertDialog open={Boolean(targetReachedGoal)} onOpenChange={(open) => { if (!open) setTargetReachedGoal(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Goal target reached</AlertDialogTitle>
            <AlertDialogDescription>
              {targetReachedGoal && `${targetReachedGoal.name} reached ${formatCurrency(targetReachedGoal.netSaved)} of ${formatCurrency(targetReachedGoal.target)}. Mark it completed, or keep it active.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep active</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (targetReachedGoal) void markGoalCompleted(targetReachedGoal.id); setTargetReachedGoal(null); }}>Mark completed</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(goalToClose)} onOpenChange={(open) => { if (!open) setGoalToClose(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close {goalToClose?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {goalToClose && (goalToClose.netSaved > 0
                ? `Closing archives this goal; ${formatCurrency(goalToClose.netSaved)} remains assigned. Withdraw or spend it before reusing this goal name. You can restore the goal later from Completed Goals.`
                : 'Closing archives this goal. You can restore it later from Completed Goals.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (goalToClose) void markGoalCompleted(goalToClose.id); setGoalToClose(null); }}>
              Close goal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(goalToDelete)} onOpenChange={(open) => { if (!open) setGoalToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Savings Goal</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes {goalToDelete?.name} and its contribution history. Expenses linked to it remain in your expense records but are no longer counted toward this goal. Goal totals and savings trends will change.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (goalToDelete) void handleDelete(goalToDelete.id); setGoalToDelete(null); }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(assignmentToRemove)} onOpenChange={(open) => { if (!open) setAssignmentToRemove(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove existing savings assignment?</AlertDialogTitle>
            <AlertDialogDescription>
              {assignmentToRemove && `${formatCurrency(assignmentToRemove.amount)} will be unassigned from ${assignmentToRemove.name} and returned to your unallocated bank balance. Your account balances will not change.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void removeExistingAssignment();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remove assignment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      
      {/* Savings Transaction Form */}
      {currentSavingsGoal && (
        <SavingsTransactionForm
          open={transactionFormOpen}
          onClose={() => {
            setTransactionFormOpen(false);
            setCurrentSavingsGoal(null);
            setEditingTransaction(null);
          }}
          savingsGoalId={currentSavingsGoal.id}
          savingsGoalName={currentSavingsGoal.name}
          editingId={editingTransaction}
          availableBalance={availableBalanceForSavings}
        />
      )}
      <GoalSpendingForm
        open={Boolean(spendingGoalId)}
        onClose={() => setSpendingGoalId(null)}
        goalId={spendingGoalId ?? ''}
      />
      {withdrawalGoalId && (() => {
        const withdrawalGoal = data.savings.find(goal => goal.id === withdrawalGoalId);
        if (!withdrawalGoal) return null;
        return (
          <SavingsTransactionForm
            open
            mode="withdraw"
            onClose={() => setWithdrawalGoalId(null)}
            savingsGoalId={withdrawalGoal.id}
            savingsGoalName={withdrawalGoal.name}
            availableBalance={savedInGoalsTotal({ savings: [withdrawalGoal], expenses: data.expenses })}
          />
        );
      })()}
      <ExpenseForm
        open={Boolean(editingGoalExpenseId)}
        onClose={() => setEditingGoalExpenseId(null)}
        editingId={editingGoalExpenseId}
      />
    </div>
  );
};
