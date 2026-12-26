import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Repeat, Users, Trash2, Loader2, Pencil, Pause, Play, Plus, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { SubscriptionBrandIcon } from '@/components/ui/subscription-brand-icon';
import { findSubscriptionBrand } from '@/lib/subscriptionBrands';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { mergeExpenseCategories, PAYMENT_MODES } from '@/lib/expenseCategories';
import {
  istTodayKey, isDateKey, recurringLabel,
  type RecurringExpenseRule, type RecurringFrequency, type RecurringPaymentMode,
} from '@/lib/recurringExpenses';
import {
  deleteRecurringRule, loadRecurringRules, processDueRecurring, saveRecurringRule,
} from '@/lib/recurringExpenseService';
import { database } from '@/lib/database';
import { findManualDuplicate } from '@/lib/recurringReminderMerge';
import { formatDisplayDate } from '@/lib/dateFormat';
import {
  clearPendingRecurringRule, OPEN_RECURRING_EVENT, readPendingRecurringRule,
} from '@/lib/recurringNavigation';

const FREQUENCIES: Array<{ value: RecurringFrequency; label: string }> = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

export const RecurringSplit: React.FC = () => {
  const { addExpense, data, refreshExpenses } = useFinancial();
  const { toast } = useToast();
  const [open, setOpen] = useState<'recurring' | 'split' | null>(null);
  // Existing list first; the Add/Edit form is a separate view reached
  // only from "Add new" or Edit, never shown under the list.
  const [recurringView, setRecurringView] = useState<'list' | 'form'>('list');
  const [focusRuleId, setFocusRuleId] = useState<string | null>(null);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [rules, setRules] = useState<RecurringExpenseRule[]>([]);
  const [databaseReady, setDatabaseReady] = useState(false);
  const [loadingRules, setLoadingRules] = useState(true);
  const [editing, setEditing] = useState<RecurringExpenseRule | null>(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Bills');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [startDate, setStartDate] = useState(istTodayKey());
  const [paymentMode, setPaymentMode] = useState<RecurringPaymentMode>('UPI');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [splitTotal, setSplitTotal] = useState('');
  const [people, setPeople] = useState('2');
  const [splitName, setSplitName] = useState('');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RecurringExpenseRule | null>(null);
  const [duplicateManual, setDuplicateManual] = useState<{ id: string; title: string } | null>(null);
  const draftRuleIdRef = useRef<string>('');
  const [deletingRule, setDeletingRule] = useState(false);
  const [addingShare, setAddingShare] = useState(false);
  const addingShareRef = useRef(false);
  const ranDueRef = useRef(false);

  const categories = useMemo(() => mergeExpenseCategories(
    data.expenses.map((expense) => expense.category),
    data.budgets.map((budget) => budget.category),
    20,
  ), [data.expenses, data.budgets]);

  useEffect(() => {
    if (!accountId) setAccountId(getDefaultAccountId(data.accounts));
  }, [data.accounts, accountId]);

  const reloadRules = useCallback(async () => {
    try {
      const result = await loadRecurringRules();
      setRules(result.rules);
      setDatabaseReady(result.databaseReady);
      setRulesError(null);
      return result;
    } catch (error) {
      // Never read a load failure as "no recurring yet" — that is how
      // an existing Netflix rule looked missing behind the Add form.
      setRulesError(error instanceof Error ? error.message : 'Could not load recurring expenses.');
      throw error;
    }
  }, []);

  /**
   * Repair due rules and surface the outcome. A rule due today must
   * become an expense immediately — on save/edit/resume, on Expenses
   * open, and on opening Existing recurring (an existing due rule
   * whose earlier auto-add hiccuped repairs here instead of sitting
   * at "Next date: today" with no expense in the list).
   */
  const runDueRepair = useCallback(async () => {
    const result = await processDueRecurring(addExpense);
    const added = [...result.created, ...result.existing];
    if (added.length) {
      await refreshExpenses();
      toast({
        title: 'Recurring expense added',
        description: added.map((item) =>
          `${item.name}${item.amount ? ` ₹${item.amount.toLocaleString('en-IN')}` : ''} · ${formatDisplayDate(item.occurrenceDate)}`,
        ).join(', '),
      });
    }
    if (result.failed.length) {
      toast({
        variant: 'destructive',
        title: 'Recurring expense could not be added',
        description: result.failed.map((item) =>
          `${item.name} is still due${item.error ? `: ${item.error}` : '.'}`).join(' '),
      });
    } else if (result.deferred) {
      toast({
        title: 'Recurring auto-add pending',
        description: 'Connection issue — due expenses will auto-add when the connection returns.',
      });
    }
    return result;
  }, [addExpense, refreshExpenses, toast]);

  const openRecurring = useCallback((ruleId?: string | null) => {
    setRecurringView('list');
    setFocusRuleId(ruleId || null);
    setOpen('recurring');
    setLoadingRules(true);
    // Repair due rules first, then reload: the list must show the
    // advanced next date, not a stale "due today" with no expense.
    (async () => {
      try {
        await runDueRepair();
      } catch (error) {
        toast({
          variant: 'destructive',
          title: 'Could not auto-add due recurring',
          description: error instanceof Error ? error.message : 'Please try again.',
        });
      }
      await reloadRules().catch(() => undefined);
    })().finally(() => setLoadingRules(false));
  }, [reloadRules, runDueRepair, toast]);

  // "View recurring" on a reminder card lands on the exact rule.
  useEffect(() => {
    const pending = readPendingRecurringRule();
    if (pending) {
      clearPendingRecurringRule();
      openRecurring(pending);
    }
    const onOpenRecurring = (event: Event) => {
      const ruleId = (event as CustomEvent<{ ruleId?: string | null }>).detail?.ruleId;
      clearPendingRecurringRule();
      openRecurring(ruleId || null);
    };
    window.addEventListener(OPEN_RECURRING_EVENT, onOpenRecurring);
    return () => window.removeEventListener(OPEN_RECURRING_EVENT, onOpenRecurring);
  }, [openRecurring]);

  useEffect(() => {
    if (open !== 'recurring' || recurringView !== 'list' || !focusRuleId || loadingRules) return;
    document.querySelector(`[data-recurring-rule="${CSS.escape(focusRuleId)}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [open, recurringView, focusRuleId, loadingRules, rules]);

  // Auto-create due occurrences when Expenses opens. The database RPC is
  // atomic and occurrence-unique, so another device cannot duplicate.
  useEffect(() => {
    if (ranDueRef.current) return;
    ranDueRef.current = true;
    (async () => {
      try {
        await runDueRepair();
      } catch (error) {
        console.error('Recurring expenses could not run', error);
      } finally {
        // Load the list even when auto-add hiccuped, so existing
        // rules still show instead of an empty Add form.
        await reloadRules().catch(() => undefined);
        setLoadingRules(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetForm = () => {
    draftRuleIdRef.current = '';
    setDuplicateManual(null);
    setEditing(null); setName(''); setAmount(''); setCategory('Bills');
    setFrequency('monthly'); setStartDate(istTodayKey());
    setPaymentMode('UPI'); setReminderEnabled(true); setRuleError(null);
    setAccountId(getDefaultAccountId(data.accounts));
  };

  const startAdd = () => {
    resetForm();
    setFocusRuleId(null);
    setRecurringView('form');
  };

  const startEdit = (rule: RecurringExpenseRule) => {
    setRecurringView('form');
    setEditing(rule); setName(rule.name); setAmount(String(rule.amount));
    setCategory(rule.category); setFrequency(rule.frequency);
    // Editing shows the next occurrence date: changing it reschedules
    // from that date; leaving it keeps the current schedule.
    setStartDate(rule.nextDate); setPaymentMode(rule.paymentMode);
    setReminderEnabled(rule.reminderEnabled); setAccountId(rule.accountId);
    setRuleError(null);
  };

  const saveRule = async (manualReminderMode?: 'merge' | 'keep_both') => {
    if (savingRule) return;
    if (!name.trim()) return setRuleError('Enter a name, e.g. Rent.');
    if (!(Number(amount) > 0)) return setRuleError('Enter an amount greater than ₹0.');
    if (!category.trim()) return setRuleError('Choose a category.');
    if (!isDateKey(startDate)) return setRuleError('Choose the first / next date.');
    if (!accountId) return setRuleError('Select an account. Add a bank, cash or wallet account first.');
    setRuleError(null);
    // Same bill already has a Manual reminder? Ask merge vs keep both
    // instead of silently showing Netflix twice.
    if (!manualReminderMode && reminderEnabled && editing?.manualReminderMode !== 'keep_both') {
      try {
        const notes = await database.notes.getAll();
        const duplicate = findManualDuplicate(notes, {
          title: name.trim(), amount: Number(amount), dueDate: startDate,
        }, editing?.reminderId);
        if (duplicate) {
          setDuplicateManual({ id: duplicate.id, title: duplicate.title });
          return;
        }
      } catch { /* offline: database sync merges on save */ }
    }
    setDuplicateManual(null);
    setSavingRule(true);
    try {
      const [, month, day] = startDate.split('-').map(Number);
      const scheduleChanged = !editing || editing.nextDate !== startDate ||
        editing.frequency !== frequency;
      if (!editing && !draftRuleIdRef.current) draftRuleIdRef.current = crypto.randomUUID();
      const saved = await saveRecurringRule({
        id: editing?.id || draftRuleIdRef.current,
        name: name.trim(),
        amount: Math.round(Number(amount) * 100) / 100,
        category: category.trim(),
        subcategory: editing?.subcategory || '',
        frequency,
        startDate: editing && !scheduleChanged ? editing.startDate : startDate,
        nextDate: startDate,
        anchorDay: scheduleChanged ? day : editing.anchorDay,
        anchorMonth: scheduleChanged ? month : editing.anchorMonth,
        accountId,
        paymentMode,
        reminderEnabled,
        reminderId: editing?.reminderId ?? null,
        manualReminderMode: manualReminderMode || editing?.manualReminderMode || 'merge',
        isActive: editing?.isActive ?? true,
        lastRunDate: editing?.lastRunDate ?? null,
        source: editing?.source || 'database',
      }, databaseReady);
      setRules((current) => {
        const without = current.filter((rule) => rule.id !== saved.id && rule.id !== editing?.id);
        return [...without, saved].sort((a, b) => a.nextDate.localeCompare(b.nextDate));
      });
      toast({
        title: editing ? 'Recurring expense updated' : 'Recurring expense saved',
        description: `${recurringLabel(saved)} · auto-adds from the chosen account.`,
      });
      resetForm();
      setRecurringView('list');
      setFocusRuleId(saved.id);
      // Reload from the account so what shows is what actually saved.
      await reloadRules().catch(() => undefined);
      // A start date today / in the past is due now. Auto-add runs once
      // (occurrence-unique); if it hiccups the rule is still saved.
      if (saved.isActive && saved.nextDate <= istTodayKey()) {
        try {
          await runDueRepair();
          // Refresh even when the occurrence already existed in the
          // database, so the expense is visible in the list now.
          await refreshExpenses();
          await reloadRules();
        } catch {
          toast({
            title: 'Recurring saved',
            description: 'Auto-add will run when you reopen the app.',
          });
        }
      }
    } catch (error) {
      setRuleError(error instanceof Error ? error.message : 'Could not save. Please try again.');
    } finally {
      setSavingRule(false);
    }
  };

  const togglePause = async (rule: RecurringExpenseRule) => {
    if (busyRuleId) return;
    setBusyRuleId(rule.id);
    try {
      const saved = await saveRecurringRule({ ...rule, isActive: !rule.isActive }, databaseReady);
      setRules((current) => current.map((item) => item.id === saved.id ? saved : item));
      toast({ title: saved.isActive ? 'Recurring resumed' : 'Recurring paused', description: saved.name });
      if (saved.isActive && saved.nextDate <= istTodayKey()) {
        await runDueRepair();
        await refreshExpenses();
        await reloadRules();
      }
    } catch (error) {
      toast({ variant: 'destructive', title: 'Could not update', description: error instanceof Error ? error.message : 'Please try again.' });
    } finally {
      setBusyRuleId(null);
    }
  };

  const removeRule = async (keepManual: boolean) => {
    if (!deleteTarget || deletingRule) return;
    setDeletingRule(true);
    try {
      await deleteRecurringRule(deleteTarget, keepManual);
      setRules((current) => current.filter((rule) => rule.id !== deleteTarget.id));
      if (editing?.id === deleteTarget.id) resetForm();
      toast({
        title: keepManual ? 'Recurring deleted, manual reminder kept' : 'Recurring and reminder deleted',
        description: keepManual
          ? `“${deleteTarget.name}” stays as a Manual reminder. It will no longer auto-add.`
          : `“${deleteTarget.name}” will no longer auto-add. Expenses already added stay.`,
      });
      setDeleteTarget(null);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Could not delete', description: error instanceof Error ? error.message : 'Please try again.' });
    } finally {
      setDeletingRule(false);
    }
  };

  const share = Number(splitTotal) > 0 && Number(people) > 0 ? Number(splitTotal) / Number(people) : 0;
  const addShare = async () => {
    if (addingShareRef.current) return;
    if (!(Number(splitTotal) > 0)) return setSplitError('Enter the total bill amount.');
    if (!(Number(people) >= 1)) return setSplitError('Enter how many people are splitting (at least 1).');
    if (!accountId) return setSplitError('Select an account. Add a bank, cash or wallet account first.');
    addingShareRef.current = true;
    setAddingShare(true); setSplitError(null);
    try {
      const added = await addExpense({ amount: Math.round(share * 100) / 100, category: splitName.trim() || 'Split bill', subcategory: '', notes: `Split ₹${splitTotal} / ${people} people`, date: istTodayKey(), paymentMode: 'UPI', accountId });
      if (!added) return setSplitError('Could not add your share. Please try again.');
      setOpen(null); toast({ title: 'Your share added', description: `₹${share.toFixed(2)} expense recorded.` });
    } finally {
      addingShareRef.current = false;
      setAddingShare(false);
    }
  };

  const accountName = (id: string | null) =>
    data.accounts.find((account) => account.id === id)?.name || 'No account';

  return (
    <>
      <div className="flex gap-2">
        <Button variant="outline" className="h-11 flex-1 rounded-full" onClick={() => openRecurring()}><Repeat className="mr-2 h-4 w-4" />Recurring{rules.length ? ` (${rules.length})` : ''}</Button>
        <Button variant="outline" className="h-11 flex-1 rounded-full" onClick={() => setOpen('split')}><Users className="mr-2 h-4 w-4" />Split bill</Button>
      </div>
      <Dialog open={open === 'recurring'} onOpenChange={(next) => { if (!next && !deleteTarget && !savingRule) { setOpen(null); resetForm(); setRecurringView('list'); setFocusRuleId(null); } }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{recurringView === 'list' ? 'Existing recurring' : editing ? 'Edit recurring' : 'Add new recurring'}</DialogTitle></DialogHeader>
          {recurringView === 'list' ? (
            <>
              <p className="text-sm text-muted-foreground">These auto-add on their next date from the chosen account, and show in Reminders. Tap Edit, Pause or Delete on any one.</p>
              {loadingRules && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading your recurring…</p>}
              {!loadingRules && rulesError && (
                <div role="alert" className="space-y-2 rounded-2xl border border-destructive/40 bg-destructive/5 p-3">
                  <p className="text-sm text-destructive">Could not load your recurring expenses. They are not deleted — please retry.</p>
                  <Button variant="outline" className="h-11 rounded-full" onClick={() => openRecurring(focusRuleId)}>Retry</Button>
                </div>
              )}
              {!loadingRules && !rulesError && rules.length === 0 && (
                <p className="rounded-2xl bg-muted p-3 text-sm text-muted-foreground">No recurring expenses yet.</p>
              )}
              {rules.map((rule) => (
                <div key={`${rule.source}-${rule.id}`} data-recurring-rule={rule.id}
                  className={`rounded-2xl border p-3 ${focusRuleId === rule.id ? 'border-primary ring-2 ring-primary/30' : ''}`}>
                  <div className="flex items-start gap-3">
                    {findSubscriptionBrand(rule.name)
                      ? <span className={rule.isActive ? '' : 'opacity-60 saturate-50'}><SubscriptionBrandIcon title={rule.name} /></span>
                      : <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${rule.isActive ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`} aria-hidden><Repeat className="h-5 w-5" /></span>}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{rule.name}{rule.isActive ? '' : ' · Paused'}</p>
                      <p className="text-sm text-muted-foreground">
                        ₹{rule.amount.toLocaleString('en-IN')} · {rule.category} · {accountName(rule.accountId)}
                      </p>
                      <p className="text-sm font-medium text-foreground">
                        Next date: {formatDisplayDate(rule.nextDate)} · {rule.frequency === 'weekly' ? 'Every week' : rule.frequency === 'yearly' ? 'Every year' : 'Every month'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <Button variant="outline" className="h-11 rounded-full px-2 text-xs" aria-label={`Edit ${rule.name}`} onClick={() => startEdit(rule)}><Pencil className="mr-1 h-4 w-4" />Edit</Button>
                    <Button variant="outline" className="h-11 rounded-full px-2 text-xs" disabled={busyRuleId === rule.id}
                      aria-label={`${rule.isActive ? 'Pause' : 'Resume'} ${rule.name}`} onClick={() => togglePause(rule)}>
                      {busyRuleId === rule.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : rule.isActive ? <Pause className="mr-1 h-4 w-4" /> : <Play className="mr-1 h-4 w-4" />}
                      {rule.isActive ? 'Pause' : 'Resume'}
                    </Button>
                    <Button variant="outline" className="h-11 rounded-full px-2 text-xs text-destructive" aria-label={`Delete ${rule.name}`} onClick={() => setDeleteTarget(rule)}><Trash2 className="mr-1 h-4 w-4" />Delete</Button>
                  </div>
                </div>
              ))}
              <Button className="h-12 w-full rounded-full" onClick={startAdd}><Plus className="mr-1 h-4 w-4" />Add new recurring</Button>
            </>
          ) : (
          <div className="space-y-3">
            <Button variant="ghost" className="h-11 px-2" disabled={savingRule} onClick={() => { resetForm(); setRecurringView('list'); }}><ArrowLeft className="mr-1 h-4 w-4" />Existing recurring</Button>
            <p className="font-medium">{editing ? `Edit “${editing.name}”` : 'Add new recurring expense'}</p>
            <Input placeholder="Name (e.g. Rent)" value={name} onChange={(e) => setName(e.target.value)} className="h-12 text-base" />
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="recurring-amount">Amount ₹</Label>
                <Input id="recurring-amount" placeholder="Amount ₹" calculator inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-12 text-base" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="recurring-category">Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger id="recurring-category" className="h-12"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[...new Set([category, ...categories])].filter(Boolean).map((item) => (
                      <SelectItem key={item} value={item}>{item}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>How often?</Label>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Recurring frequency">
                {FREQUENCIES.map((item) => (
                  <Button key={item.value} type="button" role="radio" aria-checked={frequency === item.value}
                    variant={frequency === item.value ? 'default' : 'outline'} className="h-11 rounded-full"
                    onClick={() => setFrequency(item.value)}>{item.label}</Button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="recurring-date">{editing ? 'Next date' : 'Start date'}</Label>
                <Input id="recurring-date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-12 text-base" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="recurring-payment">Payment mode</Label>
                <Select value={paymentMode} onValueChange={(value) => setPaymentMode(value as RecurringPaymentMode)}>
                  <SelectTrigger id="recurring-payment" className="h-12"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAYMENT_MODES.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <AccountPicker id="recurring-account" accounts={data.accounts} value={accountId} onChange={setAccountId} required showWhenEmpty />
            <div className="flex items-center justify-between gap-3 rounded-2xl border p-3">
              <div>
                <p className="text-sm font-medium">Reminder</p>
                <p className="text-xs text-muted-foreground">Shows in Reminders before each due date.</p>
              </div>
              <Switch checked={reminderEnabled} onCheckedChange={setReminderEnabled} aria-label="Recurring reminder" />
            </div>
            {ruleError && <p role="alert" className="text-sm text-destructive">{ruleError}</p>}
            <div className="flex gap-2">
              <Button variant="outline" className="h-12 flex-1 rounded-full" disabled={savingRule}
                onClick={() => { resetForm(); setRecurringView('list'); }}>
                Cancel
              </Button>
              <Button className="h-12 flex-[1.4] rounded-full" disabled={savingRule} aria-busy={savingRule} onClick={() => saveRule()}>
                {savingRule ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Saving…</> : editing ? 'Save changes' : 'Save recurring'}
              </Button>
            </div>
          </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={open === 'split'} onOpenChange={(next) => { if (!next && !addingShareRef.current) { setOpen(null); setSplitError(null); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Split bill</DialogTitle></DialogHeader>
          <Input placeholder="Bill name (e.g. Dinner)" value={splitName} onChange={(e) => setSplitName(e.target.value)} className="h-12 text-base" />
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Total ₹" calculator inputMode="decimal" value={splitTotal} onChange={(e) => setSplitTotal(e.target.value)} className="h-12 text-base" />
            <Input placeholder="People" inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value)} className="h-12 text-base" />
          </div>
          <AccountPicker id="split-account" accounts={data.accounts} value={accountId} onChange={setAccountId} required showWhenEmpty />
          {share > 0 && <p className="rounded-2xl bg-muted p-4 text-center text-lg font-bold">Each person: ₹{share.toFixed(2)}</p>}
          {splitError && <p role="alert" className="text-sm text-destructive">{splitError}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="h-12 flex-1 rounded-full" disabled={addingShare} onClick={() => { setOpen(null); setSplitError(null); }}>Cancel</Button>
            <Button className="h-12 flex-[1.4] rounded-full" disabled={addingShare} aria-busy={addingShare} onClick={addShare}>
              {addingShare ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Adding…</> : 'Add my share'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(duplicateManual)} onOpenChange={(next) => { if (!next) setDuplicateManual(null); }}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Same bill already has a Manual reminder</AlertDialogTitle>
            <AlertDialogDescription>
              {duplicateManual ? `“${duplicateManual.title}” · ₹${Number(amount).toLocaleString('en-IN')} · due ${startDate} is already a Manual reminder. Merge it into this Auto recurring reminder so it shows as one card, or keep both cards?` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <AlertDialogAction className="h-11 w-full" onClick={() => saveRule('merge')}>
              Merge — one card
            </AlertDialogAction>
            <Button variant="outline" className="h-11 w-full" onClick={() => saveRule('keep_both')}>
              Keep both reminders
            </Button>
            <AlertDialogCancel className="mt-0 h-11 w-full">Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(next) => { if (!next && !deletingRule) setDeleteTarget(null); }}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this recurring expense?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget ? `“${deleteTarget.name}” · ₹${deleteTarget.amount.toLocaleString('en-IN')} · ${recurringLabel(deleteTarget)}. Expenses already added stay. This cannot be undone.` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <Button variant="outline" className="h-11 w-full" disabled={deletingRule} aria-busy={deletingRule}
              onClick={() => removeRule(true)}>
              {deletingRule ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Deleting…</> : 'Delete recurring, keep Manual reminder'}
            </Button>
            <AlertDialogAction onClick={(event) => { event.preventDefault(); void removeRule(false); }} disabled={deletingRule} aria-busy={deletingRule}
              className="h-11 w-full bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deletingRule ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Deleting…</> : 'Delete recurring + reminder'}
            </AlertDialogAction>
            <AlertDialogCancel className="mt-0 h-11 w-full" disabled={deletingRule}>Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
