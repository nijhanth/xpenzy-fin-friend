
import { useLanguage } from '@/i18n/language';
import React, { useEffect, useMemo, useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Badge } from '@/components/ui/badge';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { ReminderCompletionField } from '@/components/forms/ReminderCompletionField';
import { completeLinkedReminder } from '@/lib/reminderCompletion';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getAccountBalances, getDefaultAccountId } from '@/lib/financialAccounts';
import { CategoryPicker } from '@/components/forms/CategoryPicker';
import { categoryMatchesBudget, resolveCategory } from '@/lib/categoryTaxonomy';
import { accountFreeBalance, adjustAllocationsForExtraChange, allocationsForExpense, dataWithoutExpenseMapping, expenseAvailableBalance, goalAllocationPortions, goalAvailable, goalKeptAllocations, createOverspendSplitSnapshot, overspendSplitDisplay, validateAllocations } from '@/lib/overspend';
import type { OverspendAllocation, OverspendSourceKind } from '@/types/financial';

const expenseSchema = z.object({
  amount: z.number().min(1, 'Amount must be greater than 0'),
  date: z.string().min(1, 'Date is required'),
  category: z.string().min(1, 'Category is required'),
  paymentMode: z.enum(['Cash', 'UPI', 'Card', 'Bank Transfer', 'Net Banking']),
  accountId: z.string({ required_error: 'Select an account. Create a bank, cash or wallet account first if needed.' }).min(1, 'Select an account. Create a bank, cash or wallet account first if needed.'),
  notes: z.string().optional().default(''),
  customCategory: z.string().optional().default(''),
  subcategory: z.string().optional().default(''),
  goalId: z.string().nullable().optional()
}).superRefine((values, context) => {
  if (values.category === 'Custom' && !values.customCategory.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['customCategory'], message: 'Enter a name for this category.' });
  }
});

type ExpenseFormData = z.infer<typeof expenseSchema>;

interface ExpenseFormProps {
  open: boolean;
  onClose: () => void;
  editingId?: string | null;
}


export const ExpenseForm: React.FC<ExpenseFormProps> = ({ open, onClose, editingId }) => {
  const { t } = useLanguage();
  const { addExpense, updateExpense, updateBudget, data, markGoalCompleted, addAccount, addSavingsGoal } = useFinancial();
  const { toast } = useToast();
  const isEditing = !!editingId;
  const [completionPrompt, setCompletionPrompt] = React.useState<{ goalId: string; goalName: string } | null>(null);
  const [relatedReminderId, setRelatedReminderId] = React.useState('');
  const [completingGoal, setCompletingGoal] = React.useState(false);
  const [allocations, setAllocations] = React.useState<OverspendAllocation[]>([]);
  const [showMapping, setShowMapping] = React.useState(false);
  const [splitSelecting, setSplitSelecting] = React.useState(false);
  const [frozenSplit, setFrozenSplit] = React.useState<ReturnType<typeof createOverspendSplitSnapshot> | null>(null);
  const [newAccount, setNewAccount] = React.useState({ name: '', type: 'wallet' as 'savings'|'current'|'salary'|'cash'|'wallet'|'other', balance: '' });
  const [newGoal, setNewGoal] = React.useState({ name: '', target: '', current: '', keptAccountId: '' });
  const submitLock = useRef(false);
  const initializedForRef = useRef<string | null>(null);
  const [initializedKey, setInitializedKey] = React.useState<string | null>(null);
  const prevExtraRef = useRef<number | null>(null);

  const form = useForm<ExpenseFormData>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      amount: 0,
      date: new Date().toISOString().split('T')[0],
      category: undefined,
      paymentMode: 'UPI',
      accountId: getDefaultAccountId(data.accounts) ?? '',
      notes: '',
      customCategory: '',
      subcategory: '',
      goalId: null
    }
  });

  const selectedCategory = useWatch({ control: form.control, name: 'category' });
  const watchedAmount = useWatch({ control: form.control, name: 'amount' });
  const watchedAccountId = useWatch({ control: form.control, name: 'accountId' });
  const expenseDate = useWatch({ control: form.control, name: 'date' });

  // Budget info for the selected category in the expense date's period only,
  // so "remaining" is not distorted by spending from other months/years.
  const budgetInfo = useMemo(() => {
    if (!selectedCategory || !expenseDate) return null;

    const dateObj = new Date(`${expenseDate}T00:00:00`);
    const year = dateObj.getFullYear();
    const month = dateObj.getMonth();
    const week = Math.ceil(dateObj.getDate() / 7);
    const budget = data.budgets.find(b => {
      if (!categoryMatchesBudget(selectedCategory, form.getValues('subcategory'), undefined, b.category)) return false;
      if (b.linked_type && b.linked_type !== 'expenses') return false;
      if (!b.year && !b.month && !b.week) return true;
      if (b.period === 'yearly') return b.year === year;
      if (b.period === 'weekly') return b.year === year && b.month === month && b.week === week;
      return b.year === year && b.month === month;
    });
    if (!budget) return null;

    const inBudgetPeriod = (date: string) => {
      if (!date) return false;
      const d = new Date(`${date.slice(0, 10)}T00:00:00`);
      if (budget.period === 'yearly') return d.getFullYear() === year;
      if (budget.period === 'weekly') {
        return d.getFullYear() === year && d.getMonth() === month && Math.ceil(d.getDate() / 7) === week;
      }
      return d.getFullYear() === year && d.getMonth() === month;
    };
    const spent = data.expenses
      .filter(expense => categoryMatchesBudget(expense.category, expense.subcategory, expense.customCategory, selectedCategory) && inBudgetPeriod(expense.date))
      .reduce((sum, expense) => sum + expense.amount, 0);
    
    const remaining = budget.limit_amount - spent;
    
    return {
      limit: budget.limit_amount,
      spent,
      remaining,
      percentage: (spent / budget.limit_amount) * 100
    };
  }, [selectedCategory, expenseDate, data.budgets, data.expenses]);

  // Load existing data when editing
  useEffect(() => {
    if (!open) {
      // Keep initializedKey/frozenSplit during the close animation so
      // the summary cannot flip to Wallet ₹0 + Goal ₹1,500. The next
      // open re-initializes below and clears the frozen snapshot.
      initializedForRef.current = null;
      prevExtraRef.current = null;
      return;
    }
    const initKey = editingId || 'new';
    if (initializedForRef.current === initKey) return;
    if (editingId) {
      const existingEntry = data.expenses.find(entry => entry.id === editingId);
      // Wait for the saved expense + mapping records; rendering before
      // this shows a transient wrong split (e.g. Wallet ₹0 + Goal ₹1,500).
      if (!existingEntry) return;
      initializedForRef.current = initKey;
      prevExtraRef.current = null;
      setFrozenSplit(null);
      setRelatedReminderId(existingEntry.linkedNoteId ?? '');
      const existingAllocations = allocationsForExpense(data, editingId);
      setAllocations(existingAllocations); setShowMapping(existingAllocations.length > 0); setSplitSelecting(false);
      form.reset({
        amount: existingEntry.amount,
        date: existingEntry.date,
        category: resolveCategory(existingEntry.customCategory || existingEntry.category, existingEntry.subcategory).value,
        paymentMode: existingEntry.paymentMode as any,
        accountId: existingEntry.accountId ?? '',
        notes: existingEntry.notes,
        customCategory: '',
        subcategory: resolveCategory(existingEntry.customCategory || existingEntry.category, existingEntry.subcategory).sub,
        goalId: existingEntry.goalId ?? null
      });
      setInitializedKey(initKey);
    } else {
      initializedForRef.current = initKey;
      prevExtraRef.current = null;
      setFrozenSplit(null);
      form.reset({
        amount: 0,
        date: new Date().toISOString().split('T')[0],
        category: undefined,
        paymentMode: 'UPI',
        accountId: getDefaultAccountId(data.accounts) ?? '',
        notes: '',
        customCategory: '',
        subcategory: '',
        goalId: null
      });
      setRelatedReminderId(''); setAllocations([]); setShowMapping(false); setSplitSelecting(false);
      setInitializedKey(initKey);
    }
  }, [editingId, open, data]); // initialize once per open; data refresh/save errors must preserve typed fields

  // Active goals (status === 'active' OR no status set yet)
  const activeGoals = useMemo(
    () => data.savings.filter(g => (g.status ?? 'active') === 'active'),
    [data.savings]
  );
  const remindersUsedByOtherExpenses = useMemo(() => new Set(
    [
      ...data.expenses
        .filter(entry => entry.id !== editingId && entry.linkedNoteId)
        .map(entry => entry.linkedNoteId as string),
      ...data.savingsTransactions.map(transaction => transaction.linked_note_id).filter((id): id is string => !!id),
      ...data.investmentTransactions.map(transaction => transaction.linked_note_id).filter((id): id is string => !!id),
      ...data.investments.map(investment => investment.linked_note_id).filter((id): id is string => !!id),
    ]
  ), [data.expenses, data.savingsTransactions, data.investmentTransactions, data.investments, editingId]);

  // Smart suggestion: when category/notes match an active goal name
  const watchedCategory = form.watch('category');
  const watchedCustomCategory = form.watch('customCategory');
  const watchedNotes = form.watch('notes');
  const watchedGoalId = form.watch('goalId');

  const suggestedGoal = useMemo(() => {
    if (watchedGoalId) return null;
    const haystacks = [
      watchedCategory,
      watchedCustomCategory,
      watchedNotes
    ]
      .filter(Boolean)
      .map(s => String(s).toLowerCase());
    if (haystacks.length === 0) return null;
    return activeGoals.find(g => {
      const name = g.name.toLowerCase();
      return haystacks.some(h => h.includes(name) || name.includes(h));
    }) || null;
  }, [activeGoals, watchedCategory, watchedCustomCategory, watchedNotes, watchedGoalId]);


  const cleanData = React.useMemo(() => dataWithoutExpenseMapping(data, editingId), [data, editingId]);
  const availableBalance = watchedAccountId && expenseDate
    ? expenseAvailableBalance(data, watchedAccountId, expenseDate, editingId) : 0;
  const formReady = initializedKey === (editingId || 'new')
    && (!open || initializedForRef.current === (editingId || 'new'));
  const liveSplitDisplay = overspendSplitDisplay(Number(watchedAmount || 0), availableBalance, allocations);
  const splitDisplay = frozenSplit ?? liveSplitDisplay;
  const effectiveAllocations = frozenSplit?.allocations ?? allocations;
  const effectiveAvailableBalance = frozenSplit?.availableBalance ?? availableBalance;
  const extraNeeded = splitDisplay.extraNeeded;
  const mappingRemaining = splitDisplay.remaining;
  const selectedAccount = data.accounts.find(a => a.id === watchedAccountId);
  const capacityFor = (a: OverspendAllocation) => {
    if (a.kind === 'account' && a.accountId) return Math.max(0, accountFreeBalance(cleanData, a.accountId));
    if (a.kind === 'savings_goal' && a.goalId) return goalAvailable(data, a.goalId, editingId);
    if (a.kind === 'investment' && a.investmentId) return Number(cleanData.investments.find(i => i.id === a.investmentId)?.current || 0);
    return Number.POSITIVE_INFINITY;
  };
  const allocationError = frozenSplit ? null : extraNeeded > 0 ? validateAllocations(allocations, extraNeeded)
    || allocations.map(a => Number(a.amount) > capacityFor(a) + 0.005 ? 'One source does not have enough balance.' : null).find(Boolean)
    || allocations.map(a => a.kind === 'savings_goal' && watchedAccountId
      && goalAllocationPortions(data, a, watchedAccountId, editingId).unresolved > 0.005
      ? 'Choose which account this goal money is kept in.' : null).find(Boolean)
    || allocations.map(a => (a.kind === 'account' && !a.accountId) || (a.kind === 'savings_goal' && !a.goalId)
      || (a.kind === 'investment' && !a.investmentId)
      || ((a.kind === 'borrowed' || a.kind === 'credit_card') && !a.personName?.trim())
      ? 'Choose/name every extra-money source.' : null).find(Boolean)
    : null;
  // Editing amount/account/date after opening auto-adjusts the mapped
  // total. The first ready render only sets the baseline, so a saved
  // ₹500 extra stays ₹500 instead of being inflated by a stale baseline.
  useEffect(() => {
    if (frozenSplit) { prevExtraRef.current = frozenSplit.extraNeeded; return; }
    if (!formReady) { prevExtraRef.current = null; return; }
    const prev = prevExtraRef.current;
    prevExtraRef.current = extraNeeded;
    if (prev === null || prev === extraNeeded) return;
    setAllocations(current => adjustAllocationsForExtraChange(current, prev, extraNeeded, capacityFor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraNeeded, formReady, frozenSplit]);
  const openMapping = () => {
    if (frozenSplit) return;
    // No default source. Existing accounts/goals are shown first and
    // the user selects one; Borrowed is never pre-selected.
    setShowMapping(true);
  };
  const accountBalances = getAccountBalances(cleanData);
  const sourceCapacity = (allocation: OverspendAllocation) => capacityFor(allocation);
  const selectSource = (allocation: OverspendAllocation, split = false) => {
    if (frozenSplit) return;
    const capacity = sourceCapacity(allocation);
    const wanted = split ? Math.max(0, mappingRemaining) : extraNeeded;
    const amount = Number.isFinite(capacity) ? Math.min(wanted, Math.max(0, capacity)) : wanted;
    const next = { ...allocation, amount: Math.round(amount * 100) / 100 };
    setAllocations(prev => split ? (prev.some(a => a.kind === next.kind && (a.accountId||'') === (next.accountId||'') && (a.goalId||'') === (next.goalId||'') && (a.investmentId||'') === (next.investmentId||'')) ? prev : [...prev, next]) : [next]);
    setSplitSelecting(false);
  };
  const isSourceSelected = (allocation: OverspendAllocation) => allocations.some(a =>
    a.kind === allocation.kind
    && (a.accountId || '') === (allocation.accountId || '')
    && (a.goalId || '') === (allocation.goalId || '')
    && (a.investmentId || '') === (allocation.investmentId || ''));
  const renderSourceList = (split = false) => (
    <div className="space-y-2" role="radiogroup" aria-label={split ? 'Split extra amount source' : 'Extra amount source'}>
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Existing sources</p>
      {data.accounts.filter(a => a.isActive && a.id !== watchedAccountId && accountFreeBalance(cleanData, a.id) > 0).map(a => {
        const allocation: OverspendAllocation = { kind: 'account', amount: 0, accountId: a.id };
        const selected = isSourceSelected(allocation);
        if (split && selected) return null;
        return <button key={a.id} type="button" role="radio" aria-checked={selected} onClick={() => selectSource(allocation, split)} className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border bg-background px-3 py-2 text-left ${selected ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-primary' : 'border-muted-foreground'}`}>{selected && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}</span>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{a.name}</span><span className="block text-xs text-muted-foreground">Another account</span></span>
          <span className="shrink-0 text-right text-sm font-bold">₹{Math.max(0, accountFreeBalance(cleanData, a.id)).toLocaleString('en-IN')}<span className="block text-[11px] font-normal text-muted-foreground">free · balance ₹{Number(accountBalances.get(a.id) || 0).toLocaleString('en-IN')}</span></span>
        </button>;
      })}
      {activeGoals.filter(g => goalAvailable(data, g.id, editingId) > 0).map(g => {
        const allocation: OverspendAllocation = { kind: 'savings_goal', amount: 0, goalId: g.id };
        const selected = isSourceSelected(allocation);
        if (split && selected) return null;
        const keptAllocations = goalKeptAllocations(data, g.id, editingId);
        const kept = data.accounts.find(a => a.id === (g.kept_account_id || keptAllocations[0]?.accountId));
        return <button key={g.id} type="button" role="radio" aria-checked={selected} onClick={() => selectSource(allocation, split)} className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border bg-background px-3 py-2 text-left ${selected ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-primary' : 'border-muted-foreground'}`}>{selected && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}</span>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{g.name}</span><span className="block text-xs text-muted-foreground">Savings goal{kept ? ` · kept in ${kept.name}` : ' · kept account not set'}</span></span>
          <span className="shrink-0 text-right text-sm font-bold">₹{goalAvailable(data, g.id, editingId).toLocaleString('en-IN')}<span className="block text-[11px] font-normal text-muted-foreground">saved</span></span>
        </button>;
      })}
      {cleanData.investments.filter(inv => Number(inv.current) > 0 && !data.investmentAssetDetails.some(d => d.investment_id === inv.id)).map(inv => {
        const allocation: OverspendAllocation = { kind: 'investment', amount: 0, investmentId: inv.id };
        const selected = isSourceSelected(allocation);
        if (split && selected) return null;
        return <button key={inv.id} type="button" role="radio" aria-checked={selected} onClick={() => selectSource(allocation, split)} className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border bg-background px-3 py-2 text-left ${selected ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-primary' : 'border-muted-foreground'}`}>{selected && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}</span>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{inv.name}</span><span className="block text-xs text-muted-foreground">Investment sale</span></span>
          <span className="shrink-0 text-sm font-bold">₹{Number(inv.current).toLocaleString('en-IN')}</span>
        </button>;
      })}
      {(['credit_card', 'borrowed'] as const).map(kind => {
        const allocation: OverspendAllocation = { kind, amount: 0, personName: '' };
        const selected = isSourceSelected(allocation);
        if (split && selected) return null;
        return <button key={kind} type="button" role="radio" aria-checked={selected} onClick={() => selectSource(allocation, split)} className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl border bg-background px-3 py-2 text-left ${selected ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-primary' : 'border-muted-foreground'}`}>{selected && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}</span>
          <span className="flex-1 text-sm font-semibold">{kind === 'credit_card' ? 'Credit card' : 'Borrowed from friend'}</span>
          <span className="text-xs text-muted-foreground">To Pay</span>
        </button>;
      })}
    </div>
  );

  const saveExpense = async (formData: ExpenseFormData) => {
    if (formData.goalId && extraNeeded <= 0) {
      const linkedGoal = data.savings.find(goal => goal.id === formData.goalId);
      const previousExpense = editingId ? data.expenses.find(expense => expense.id === editingId) : undefined;
      const availableFromGoal = linkedGoal
        ? Math.max(0, Number(linkedGoal.current || 0) - Number(linkedGoal.used_amount || 0) + (previousExpense?.goalId === formData.goalId ? Number(previousExpense.amount || 0) : 0))
        : 0;
      if (formData.amount > availableFromGoal) {
        form.setError('amount', { message: `This goal has only ₹${availableFromGoal.toLocaleString()} available.` });
        return false;
      }
    }
    const expenseData = {
      amount: formData.amount,
      date: formData.date,
      category: resolveCategory(formData.category, formData.subcategory).value,
      subcategory: resolveCategory(formData.category, formData.subcategory).sub,
      paymentMode: formData.paymentMode,
      accountId: formData.accountId,
      notes: formData.notes || '',
      customCategory: undefined,
      goalId: extraNeeded > 0 ? null : formData.goalId || null,
      linkedNoteId: relatedReminderId || null,
      overspendAllocations: extraNeeded > 0 ? allocations : []
    };

    const previousLinkedNoteId = editingId
      ? data.expenses.find(entry => entry.id === editingId)?.linkedNoteId ?? null : null;
    if (isEditing && editingId) {
      const updated = await updateExpense(editingId, expenseData);
      if (!updated) return false;
    } else {
      const savedExpense = await addExpense(expenseData);
      if (!savedExpense) return false;
    }

    // If linked to an active goal, ask the user if they want to mark it completed
    const linkedGoal = expenseData.goalId
      ? data.savings.find(g => g.id === expenseData.goalId)
      : null;
    const previousLinkedAmount = editingId
      ? Number(data.expenses.find(e => e.id === editingId && e.goalId === expenseData.goalId)?.amount || 0) : 0;
    const usedAfter = linkedGoal
      ? Number(linkedGoal.used_amount || 0) - previousLinkedAmount + Number(expenseData.amount || 0) : 0;
    const completion = linkedGoal && (linkedGoal.status ?? 'active') === 'active'
      && Number(linkedGoal.target || 0) > 0 && usedAfter >= Number(linkedGoal.target || 0)
      ? { goalId: linkedGoal.id, goalName: linkedGoal.name } : null;

    // Close immediately after save, while frozenSplit still holds the
    // pre-save summary. Reminder/toast work happens after close so a
    // data refresh cannot repaint the closing dialog.
    onClose();
    if (relatedReminderId && relatedReminderId !== previousLinkedNoteId) {
      try { await completeLinkedReminder(relatedReminderId); } catch { /* expense already saved */ }
    }
    toast({
      title: isEditing ? "Expense Updated" : "Expense Added",
      description: `₹${formData.amount.toLocaleString()} expense ${isEditing ? 'updated' : 'added'} successfully!`
    });
    if (completion) setCompletionPrompt(completion);
    return true;
  };

  const onSubmit = async (formData: ExpenseFormData) => {
    if (submitLock.current) return;
    if (extraNeeded > 0 && allocationError) { openMapping(); return; }
    submitLock.current = true;
    // Freeze the split before saving: the save refresh can briefly
    // show the paid account at ₹0 and would otherwise inflate the
    // mapped goal from the extra (₹500) to the full expense (₹1,500).
    setFrozenSplit(createOverspendSplitSnapshot({
      amount: Number(formData.amount || 0),
      availableBalance,
      allocations,
      accountName: selectedAccount?.name,
      sourceLabels: allocations.map(a => a.kind === 'account'
        ? data.accounts.find(x => x.id === a.accountId)?.name || 'Account'
        : a.kind === 'savings_goal'
          ? activeGoals.find(g => g.id === a.goalId)?.name || 'Savings goal'
          : a.kind === 'investment'
            ? cleanData.investments.find(i => i.id === a.investmentId)?.name || 'Investment'
            : a.kind === 'credit_card'
              ? `Credit card${a.personName ? ' · ' + a.personName : ''}`
              : `Borrowed${a.personName ? ' · ' + a.personName : ''}`),
    }));
    let saved = false;
    try {
      saved = await saveExpense(formData);
    } finally {
      submitLock.current = false;
      // On failure unfreeze so the user can correct the form; on
      // success keep the snapshot through the close animation.
      if (!saved) setFrozenSplit(null);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (!next && !form.formState.isSubmitting) onClose(); }}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-0 sm:max-w-[425px]">
        <DialogHeader className="shrink-0 border-b border-border/70 px-5 py-4">
          <DialogTitle>{isEditing ? `${t('edit')} ${t('expense')}` : t('addExpense')}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {!formReady ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Loading expense…</p>
            ) : (<>
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('amount')} (₹)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      placeholder="Enter amount"
                      {...field}
                      value={field.value || ''}
                      onChange={e => field.onChange(Number(e.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('date')}</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('category')}</FormLabel>
                  <CategoryPicker
                    value={field.value}
                    subcategory={form.watch('subcategory')}
                    recentValues={[...data.budgets.map((b) => b.category), ...[...data.expenses].sort((a,b)=>(b.date>a.date?1:-1)).map((e)=>e.category)]}
                    onChange={(selection) => { field.onChange(selection.value); form.setValue('subcategory', selection.sub); form.setValue('customCategory', ''); }}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Budget Information Display */}
            {budgetInfo && (
              <div className="p-3 bg-muted rounded-lg">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-sm font-medium">Budget Status</span>
                  <Badge 
                    variant={budgetInfo.percentage >= 100 ? "destructive" : budgetInfo.percentage >= 80 ? "secondary" : "default"}
                  >
                    {budgetInfo.percentage.toFixed(0)}%
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground space-y-1">
                  <div>Limit: ₹{budgetInfo.limit.toLocaleString()}</div>
                  <div>Spent: ₹{budgetInfo.spent.toLocaleString()}</div>
                  <div className={budgetInfo.remaining >= 0 ? 'text-green-600' : 'text-red-600'}>
                    Remaining: ₹{budgetInfo.remaining.toLocaleString()}
                  </div>
                  {budgetInfo.remaining < 0 && (
                    <div className="pt-1">
                      Going over budget does not automatically use savings. Link a goal below to record this expense against it.
                    </div>
                  )}
                </div>
              </div>
            )}

            <FormField
              control={form.control}
              name="paymentMode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Payment Mode</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select payment mode" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent className="bg-background border-border z-50">
                      <SelectItem value="Cash">Cash</SelectItem>
                      <SelectItem value="UPI">UPI</SelectItem>
                      <SelectItem value="Card">Card</SelectItem>
                      <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                      <SelectItem value="Net Banking">Net Banking</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="accountId"
              render={({ field }) => (
                <FormItem>
                  <AccountPicker label="Paid from account" id="expense-account" accounts={data.accounts} value={field.value} onChange={field.onChange} required showWhenEmpty entryDate={expenseDate} />
                  <FormMessage />
                </FormItem>
              )}
            />


            {extraNeeded > 0 && (
              <section className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3" aria-label="Extra amount mapping">
                <div>
                  <p className="text-sm font-bold">Extra ₹{extraNeeded.toLocaleString('en-IN')} from where?</p>
                  <p className="text-xs text-muted-foreground">{frozenSplit?.accountName || selectedAccount?.name || 'Selected account'} free balance is ₹{effectiveAvailableBalance.toLocaleString('en-IN')}. Choose below where the extra money came from.</p>
                </div>
                {!showMapping && <Button type="button" className="h-11 w-full" onClick={openMapping}>Map extra amount</Button>}
                {showMapping && <>
                  {renderSourceList(false)}
                  {effectiveAllocations.map((allocation, index) => {
                    const capacity = capacityFor(allocation);
                    const label = allocation.kind === 'account' ? data.accounts.find(a => a.id === allocation.accountId)?.name
                      : allocation.kind === 'savings_goal' ? activeGoals.find(g => g.id === allocation.goalId)?.name
                      : allocation.kind === 'investment' ? cleanData.investments.find(i => i.id === allocation.investmentId)?.name
                      : allocation.kind === 'credit_card' ? 'Credit card' : 'Borrowed from friend';
                    return (
                    <div key={index} className="space-y-2 rounded-xl border border-primary/30 bg-background p-3">
                      <div className="flex items-center gap-2">
                        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{label || 'Selected source'}</p>
                        <Input aria-label="Mapped amount" className="h-11 w-32" type="number" min="0" step="0.01" disabled={!!frozenSplit} value={allocation.amount || ''}
                          onChange={e=>setAllocations(prev=>prev.map((a,i)=>{
                            if (i!==index) return a;
                            const raw = Number(e.target.value);
                            const capped = Number.isFinite(capacity) ? Math.min(raw, Math.max(0, capacity)) : raw;
                            return {...a, amount: Math.max(0, capped)};
                          }))} />
                      </div>
                      {Number.isFinite(capacity) && <p className="text-xs text-muted-foreground">Available ₹{Math.max(0, capacity).toLocaleString('en-IN')} · amount is capped to this balance.</p>}
                      {(allocation.kind === 'borrowed' || allocation.kind === 'credit_card') && <Input className="h-11" disabled={!!frozenSplit} placeholder={allocation.kind==='credit_card'?'Card name':'Friend name'} value={allocation.personName || ''}
                        onChange={e=>setAllocations(prev=>prev.map((a,i)=>i===index?{...a,personName:e.target.value}:a))} />}
                      {allocation.kind === 'savings_goal' && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">₹{Number(allocation.amount||0).toLocaleString('en-IN')} will reduce this savings goal.</p>}
                      {allocation.kind === 'savings_goal' && watchedAccountId && goalAllocationPortions(data, allocation, watchedAccountId, editingId).unresolved > 0.005 && (
                        <label className="block space-y-1 text-xs font-medium">Goal money kept in which account?
                          <select aria-label="Goal kept in account" className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={allocation.keptAccountId || ''}
                            onChange={e=>setAllocations(prev=>prev.map((a,i)=>i===index?{...a,keptAccountId:e.target.value || undefined}:a))}>
                            <option value="">Select account</option>
                            {data.accounts.filter(a=>a.isActive && a.id!==watchedAccountId).map(a=><option key={a.id} value={a.id}>{a.name} · balance ₹{Number(accountBalances.get(a.id)||0).toLocaleString('en-IN')}</option>)}
                          </select>
                          <span className="block font-normal text-muted-foreground">Extra amount will move from there to {selectedAccount?.name || 'paid account'}, so it does not go minus.</span>
                        </label>
                      )}
                      {effectiveAllocations.length > 1 && <Button type="button" variant="ghost" className="h-10 text-destructive" disabled={!!frozenSplit} onClick={()=>setAllocations(prev=>prev.filter((_,i)=>i!==index))}>Remove source</Button>}
                    </div>
                    );
                  })}
                  {splitSelecting && renderSourceList(true)}
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" className="h-11" disabled={!!frozenSplit || !effectiveAllocations.length || mappingRemaining <= 0} onClick={()=>setSplitSelecting(true)}>+ Use another source</Button>
                    <Button type="button" variant="outline" className="h-11" disabled={!!frozenSplit || !effectiveAllocations.length || mappingRemaining === 0} onClick={()=>setAllocations(prev=>prev.map((a,i)=>{
                      if (i!==prev.length-1) return a;
                      const capacity = capacityFor(a);
                      const wanted = Math.max(0, Math.round((a.amount+mappingRemaining)*100)/100);
                      return {...a, amount: Number.isFinite(capacity) ? Math.min(wanted, Math.max(0, capacity)) : wanted};
                    }))}>Use full remaining</Button>
                  </div>
                  <div className="rounded-xl bg-background p-3 text-sm">
                    <p className="font-semibold">Confirm split</p>
                    <p>{frozenSplit?.accountName || selectedAccount?.name || 'Account'} ₹{splitDisplay.paidPart.toLocaleString('en-IN')}{effectiveAllocations.map((a,index)=>{const n=frozenSplit?.sourceLabels[index] || (a.kind==='account'?data.accounts.find(x=>x.id===a.accountId)?.name:a.kind==='savings_goal'?activeGoals.find(g=>g.id===a.goalId)?.name:a.kind==='investment'?cleanData.investments.find(i=>i.id===a.investmentId)?.name:a.kind==='credit_card'?`Credit card${a.personName?' · '+a.personName:''}`:`Borrowed${a.personName?' · '+a.personName:''}`);return ` + ${n||'Source'} ₹${Number(a.amount||0).toLocaleString('en-IN')}`;}).join('')} = ₹{splitDisplay.summaryTotal.toLocaleString('en-IN')}</p>
                    <p className={mappingRemaining===0?'text-green-600':'text-destructive'}>{mappingRemaining===0?'Fully mapped. Bank will not go wrong minus.':`Remaining to map: ₹${mappingRemaining.toLocaleString('en-IN')}`}</p>
                    {allocationError && <p className="text-destructive">{allocationError}</p>}
                  </div>
                  <p className="text-xs text-muted-foreground">Source not available? Add account or goal below.</p>
                  <details className="rounded-xl bg-background p-3">
                    <summary className="min-h-11 cursor-pointer text-sm font-semibold">+ Add account</summary>
                    <div className="mt-2 space-y-2">
                      <Input className="h-11" placeholder="Account name" value={newAccount.name} onChange={e=>setNewAccount({...newAccount,name:e.target.value})} />
                      <div className="grid grid-cols-2 gap-2">
                        <select aria-label="New account type" className="h-11 rounded-md border bg-background px-2 text-sm" value={newAccount.type} onChange={e=>setNewAccount({...newAccount,type:e.target.value as typeof newAccount.type})}>
                          <option value="wallet">Wallet</option><option value="cash">Cash</option><option value="savings">Bank savings</option><option value="current">Current</option><option value="salary">Salary</option><option value="other">Other</option>
                        </select>
                        <Input className="h-11" type="number" min="0" placeholder="Opening balance" value={newAccount.balance} onChange={e=>setNewAccount({...newAccount,balance:e.target.value})} />
                      </div>
                      <Button type="button" className="h-11 w-full" disabled={!newAccount.name.trim() || !(Number(newAccount.balance)>0)} onClick={async()=>{
                        const created=await addAccount({name:newAccount.name.trim(),bankName:'',accountType:newAccount.type,openingBalance:Number(newAccount.balance),openingBalanceDate:expenseDate,isActive:true,isDefault:false});
                        if(created) setAllocations(prev=>prev.length?prev.map((a,i)=>i===0?{kind:'account',amount:Math.min(a.amount,Number(newAccount.balance)),accountId:created.id}:a):[{kind:'account',amount:Math.min(extraNeeded,Number(newAccount.balance)),accountId:created.id}]);
                      }}>Add and select account</Button>
                    </div>
                  </details>
                  <details className="rounded-xl bg-background p-3">
                    <summary className="min-h-11 cursor-pointer text-sm font-semibold">+ Add savings goal</summary>
                    <div className="mt-2 space-y-2">
                      <Input className="h-11" placeholder="Goal name" value={newGoal.name} onChange={e=>setNewGoal({...newGoal,name:e.target.value})} />
                      <div className="grid grid-cols-2 gap-2">
                        <Input className="h-11" type="number" min="0" placeholder="Target" value={newGoal.target} onChange={e=>setNewGoal({...newGoal,target:e.target.value})} />
                        <Input className="h-11" type="number" min="0" placeholder="Saved amount" value={newGoal.current} onChange={e=>setNewGoal({...newGoal,current:e.target.value})} />
                      </div>
                      <select aria-label="Goal kept in account" className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={newGoal.keptAccountId} onChange={e=>setNewGoal({...newGoal,keptAccountId:e.target.value})}>
                        <option value="">Money kept in which account?</option>
                        {data.accounts.filter(a=>a.isActive && a.id!==watchedAccountId).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                      <Button type="button" className="h-11 w-full" disabled={!newGoal.name.trim() || !newGoal.keptAccountId || !(Number(newGoal.current)>0)} onClick={async()=>{
                        const created=await addSavingsGoal({name:newGoal.name.trim(),target:Number(newGoal.target)||Number(newGoal.current),current:Number(newGoal.current),date:expenseDate,notes:'',kept_account_id:newGoal.keptAccountId,status:'active'});
                        if(created && typeof created==='object') setAllocations(prev=>prev.length?prev.map((a,i)=>i===0?{kind:'savings_goal',amount:Math.min(a.amount,Number(newGoal.current)),goalId:created.id}:a):[{kind:'savings_goal',amount:Math.min(extraNeeded,Number(newGoal.current)),goalId:created.id}]);
                      }}>Add and select goal</Button>
                    </div>
                  </details>
                </>}
              </section>
            )}

            {/credit card (bill|payment)|card bill/i.test(`${watchedCategory} ${watchedNotes}`) && (data.lendBorrowEntries || []).some(e => e.person_name.startsWith('Credit Card')) && (
              <p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                This looks like a credit-card bill payment. The card expense was already counted, so pay it from Lend &amp; Borrow → Paid back. Adding it here again will count the expense twice.
              </p>
            )}
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('notes')} ({t('optional')})</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Add any notes..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <ReminderCompletionField
              value={relatedReminderId}
              onChange={setRelatedReminderId}
              refreshKey={`${open}-${editingId ?? 'new'}`}
              completionMode="complete"
              excludedReminderIds={remindersUsedByOtherExpenses}
            />

            {isEditing && (
              <>
                {/* Keep existing goal links editable without showing this in Add Expense. */}
                <FormField
                  control={form.control}
                  name="goalId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Linked Goal (Optional)</FormLabel>
                      <Select
                        onValueChange={(val) => field.onChange(val === '__none__' ? null : val)}
                        value={field.value ?? '__none__'}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="No goal linked" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="bg-background border-border z-50">
                          <SelectItem value="__none__">No goal linked</SelectItem>
                          {activeGoals.filter(g => g.id).map(g => (
                            <SelectItem key={g.id} value={g.id}>
                              {g.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {suggestedGoal && (
                  <div className="p-3 rounded-lg border border-primary/30 bg-primary/5 flex items-center justify-between gap-3">
                    <p className="text-sm">
                      Link this expense to <span className="font-medium">'{suggestedGoal.name}'</span>?
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => form.setValue('goalId', suggestedGoal.id, { shouldDirty: true })}
                    >
                      Link
                    </Button>
                  </div>
                )}
              </>
            )}
            </>)}
            </div>

            <div className="sticky bottom-0 flex shrink-0 justify-end gap-2 border-t border-border/70 bg-background/95 px-5 py-3 backdrop-blur">
              <Button type="button" variant="outline" className="h-11 flex-1 sm:flex-none" onClick={onClose} disabled={form.formState.isSubmitting || !!frozenSplit}>
                Cancel
              </Button>
              <Button type="submit" className="h-11 flex-[1.4] bg-gradient-expense sm:flex-none" disabled={!formReady || form.formState.isSubmitting || !!frozenSplit} aria-busy={form.formState.isSubmitting || !!frozenSplit}>
                {form.formState.isSubmitting || frozenSplit ? 'Saving…' : isEditing ? 'Update Expense' : 'Add Expense'}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>

    {/* Goal completion prompt */}
    <Dialog
      open={!!completionPrompt}
      onOpenChange={(isOpen) => !isOpen && !completingGoal && setCompletionPrompt(null)}
    >
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>Did you complete this goal?</DialogTitle>
          <DialogDescription>
            You linked this expense to <span className="font-medium">'{completionPrompt?.goalName}'</span>. Mark it as completed?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11 flex-1" onClick={() => setCompletionPrompt(null)} disabled={completingGoal}>
            Cancel
          </Button>
          <Button
            className="h-11 flex-[1.4] bg-success text-white hover:bg-success/90"
            disabled={completingGoal}
            aria-busy={completingGoal}
            onClick={async () => {
              if (completingGoal) return;
              setCompletingGoal(true);
              try {
                if (completionPrompt) {
                  await markGoalCompleted(completionPrompt.goalId);
                }
                setCompletionPrompt(null);
              } finally {
                setCompletingGoal(false);
              }
            }}
          >
            {completingGoal ? 'Marking…' : 'Yes, mark completed'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
};
