import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Building2, History, Info, Pencil, Plus, RotateCcw, Star, Trash2, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormDialog } from '@/components/ui/form-dialog';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useFinancial } from '@/contexts/FinancialContext';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getAccountBalances, resolveAccountBalanceInput, type AccountBalanceMode } from '@/lib/financialAccounts';
import { linkedAccountEntryCount } from '@/lib/accountHistory';
import { goalAllocationsInAccount } from '@/lib/overspend';
import { allocatedByAccount } from '@/lib/moneySelectors';
import { AccountHistoryDialog } from '@/components/settings/AccountHistoryDialog';
import type { FinancialAccount, FinancialAccountType } from '@/types/financial';

const banks = [
  'State Bank of India', 'HDFC Bank', 'ICICI Bank', 'Punjab National Bank', 'Bank of Baroda',
  'Canara Bank', 'Union Bank of India', 'Axis Bank', 'Kotak Mahindra Bank', 'IndusInd Bank',
  'IDFC FIRST Bank', 'Yes Bank', 'Federal Bank', 'Bank of India', 'Central Bank of India',
  'Indian Bank', 'UCO Bank', 'Indian Overseas Bank', 'Bank of Maharashtra', 'IDBI Bank',
  'AU Small Finance Bank', 'Bandhan Bank', 'RBL Bank', 'Karnataka Bank', 'South Indian Bank',
  'City Union Bank', 'DBS Bank India', 'HSBC India', 'Standard Chartered India',
];

const wallets = ['Paytm', 'PhonePe', 'Amazon Pay', 'MobiKwik', 'Google Pay', 'Other wallet'];

const accountTypes: Array<{ value: FinancialAccountType; label: string }> = [
  { value: 'savings', label: 'Savings account' },
  { value: 'current', label: 'Current account' },
  { value: 'salary', label: 'Salary account' },
  { value: 'cash', label: 'Cash' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'other', label: 'Other' },
];

const currency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(amount);

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

const today = istToday;

const emptyAccount = (): Omit<FinancialAccount, 'id'> => ({
  name: '',
  bankName: '',
  accountType: 'savings',
  branchName: '',
  ifscCode: '',
  lastFour: '',
  openingBalance: 0,
  openingBalanceDate: today(),
  isActive: true,
  isDefault: false,
});

export const AccountManagement = () => {
  const { data, isLoading, accountFeaturesAvailable, addAccount, updateAccount, deleteAccount, setDefaultAccount, addAccountTransfer, deleteAccountTransfer, adjustSavingsGoalForAccountBalance, moveSavingsGoalAllocation, deleteSavingsTransaction } = useFinancial();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [account, setAccount] = useState<Omit<FinancialAccount, 'id'>>(emptyAccount());
  const [bankChoice, setBankChoice] = useState('');
  const [otherBank, setOtherBank] = useState('');
  const [fromAccountId, setFromAccountId] = useState<string | null>(null);
  const [toAccountId, setToAccountId] = useState<string | null>(null);
  const [transferGoalId, setTransferGoalId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState(today());
  const [transferNotes, setTransferNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FinancialAccount | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [balanceReason, setBalanceReason] = useState('');
  const [originalBalance, setOriginalBalance] = useState<{ amount: number; date: string } | null>(null);
  const [showBalanceHelp, setShowBalanceHelp] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [goalAdjustments, setGoalAdjustments] = useState<Array<{goalId:string;amount:number;action:'move'|'reduce';toAccountId:string}>>([]);
  const [balanceMode, setBalanceMode] = useState<AccountBalanceMode>('beforeEntries');
  const savingLockRef = useRef(false);
  const accountSnapshotRef = useRef('');
  const latestAccountSnapshotRef = useRef('');
  const transferSnapshotRef = useRef('');
  const latestTransferSnapshotRef = useRef('');
  latestAccountSnapshotRef.current = JSON.stringify([account, bankChoice, otherBank, editingId, balanceMode, goalAdjustments]);
  latestTransferSnapshotRef.current = JSON.stringify([fromAccountId, toAccountId, transferGoalId, transferAmount, transferDate, transferNotes]);
  const isAccountDirty = Boolean(accountSnapshotRef.current) && latestAccountSnapshotRef.current !== accountSnapshotRef.current;
  const isTransferDirty = Boolean(transferSnapshotRef.current) && latestTransferSnapshotRef.current !== transferSnapshotRef.current;
  // Snapshot opened values so closing with unsaved edits asks first.
  useEffect(() => {
    if (!dialogOpen) return;
    setFieldErrors({});
    const timer = window.setTimeout(() => { accountSnapshotRef.current = latestAccountSnapshotRef.current; }, 0);
    return () => window.clearTimeout(timer);
  }, [dialogOpen]);
  useEffect(() => {
    if (!transferOpen) return;
    setFieldErrors({});
    const timer = window.setTimeout(() => { transferSnapshotRef.current = latestTransferSnapshotRef.current; }, 0);
    return () => window.clearTimeout(timer);
  }, [transferOpen]);
  const fail = (fieldId: string, message: string) => {
    setFieldErrors({ [fieldId]: message });
    window.setTimeout(() => {
      const element = document.getElementById(fieldId);
      element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      element?.focus({ preventScroll: true });
    }, 50);
  };
  const fieldError = (fieldId: string) => fieldErrors[fieldId]
    ? <p role="alert" className="col-span-2 text-xs font-medium text-destructive">{fieldErrors[fieldId]}</p>
    : null;
  const clearFieldError = (event: React.FormEvent) => {
    const id = (event.target as HTMLElement).id;
    if (id && fieldErrors[id]) setFieldErrors(previous => ({ ...previous, [id]: '' }));
  };

  const balances = useMemo(() => getAccountBalances(data), [data]);
  const allocatedGoals = editingId ? goalAllocationsInAccount(data, editingId) : [];
  const allocatedTotal = allocatedGoals.reduce((sum,item)=>sum+item.allocated,0);
  const balanceResolution = editingId
    ? resolveAccountBalanceInput(data, editingId, account.openingBalance, account.openingBalanceDate, balanceMode)
    : { enteredAmount: account.openingBalance, entryNet: 0, openingBalance: account.openingBalance, trackedBalance: account.openingBalance };
  const projectedBalance = balanceResolution.trackedBalance;
  const balanceDateIsToday = account.openingBalanceDate === today();
  const entriesLabel = balanceDateIsToday ? "today's entries" : `entries from ${account.openingBalanceDate}`;
  const balanceShortfall = editingId ? Math.max(0, Math.round((allocatedTotal-projectedBalance)*100)/100) : 0;
  const adjustmentTotal = goalAdjustments.reduce((sum,item)=>sum+Number(item.amount||0),0);

  const beginAdd = () => {
    setShowBalanceHelp(false);
    setBalanceReason('');
    setOriginalBalance(null);
    setGoalAdjustments([]);
    setBalanceMode('current');
    setEditingId(null);
    setAccount(emptyAccount());
    setBankChoice('');
    setOtherBank('');
    setDialogOpen(true);
  };

  const beginEdit = (selected: FinancialAccount) => {
    setShowBalanceHelp(false);
    setBalanceReason('');
    setOriginalBalance({ amount: selected.openingBalance, date: selected.openingBalanceDate });
    setGoalAdjustments([]);
    // Stored amount is the start-of-day baseline; preserve that meaning
    // on open so editing only the name never changes the balance.
    setBalanceMode('beforeEntries');
    setEditingId(selected.id);
    setAccount({
      name: selected.name,
      bankName: selected.bankName,
      accountType: selected.accountType,
      branchName: selected.branchName || '',
      ifscCode: selected.ifscCode || '',
      lastFour: selected.lastFour || '',
      openingBalance: selected.openingBalance,
      openingBalanceDate: selected.openingBalanceDate,
      isActive: selected.isActive,
      isDefault: selected.isDefault,
    });
    const providerList = selected.accountType === 'wallet' ? wallets : banks;
    const knownProvider = providerList.includes(selected.bankName);
    setBankChoice(selected.accountType === 'cash' ? '' : knownProvider ? selected.bankName : 'Other');
    setOtherBank(knownProvider || selected.accountType === 'cash' ? '' : selected.bankName);
    setDialogOpen(true);
  };

  const saveAccount = async () => {
    const isBankAccount = ['savings', 'current', 'salary'].includes(account.accountType);
    const isCash = account.accountType === 'cash';
    const bankName = isCash ? 'Cash' : bankChoice === 'Other' ? otherBank.trim() : bankChoice;
    const lastFour = account.lastFour?.trim() || '';
    const ifscCode = account.ifscCode?.trim().toUpperCase() || '';
    setFieldErrors({});
    if (!account.name.trim()) {
      fail('account-name', isCash ? 'A nickname is required.' : 'Account name is required.');
      return;
    }
    if (!isCash && !bankName) {
      fail(bankChoice === 'Other' ? 'account-bank-other' : 'account-bank', 'Select the provider.');
      return;
    }
    if (isBankAccount && lastFour && !/^\d{4}$/.test(lastFour)) {
      fail('account-last-four', 'Enter only the last four account digits.');
      return;
    }
    if (isBankAccount && ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode)) {
      fail('account-ifsc', 'Enter a valid-format IFSC code or leave it blank.');
      return;
    }
    if (!Number.isFinite(account.openingBalance) || (['cash', 'wallet'].includes(account.accountType) && account.openingBalance < 0)) {
      fail('account-opening-balance', balanceMode === 'current' ? 'Enter a valid current balance.' : 'Enter a valid balance before entries.');
      return;
    }
    if (!account.openingBalanceDate || account.openingBalanceDate > today()) {
      fail('account-opening-date', 'Choose a balance date that is not in the future.');
      return;
    }
    if (balanceShortfall > 0 && Math.abs(adjustmentTotal-balanceShortfall) > 0.005) {
      toast({variant:'destructive',title:'Map goal adjustment',description:`Select goal(s) for exactly ${currency(balanceShortfall)}.`});
      return;
    }
    if (goalAdjustments.some(item=>!item.goalId || !(item.amount>0) || item.amount > (allocatedGoals.find(g=>g.goal.id===item.goalId)?.allocated || 0))) {
      toast({variant:'destructive',title:'Check goal adjustment',description:'Each selected goal amount must be within money kept in this account.'});
      return;
    }
    const allocatedTotals = allocatedByAccount(data);
    for (const item of goalAdjustments.filter(row=>row.action==='move')) {
      const destination = data.accounts.find(a=>a.id===item.toAccountId && a.isActive);
      if (!destination || destination.id===editingId) {
        toast({variant:'destructive',title:'Choose account to move goal to',description:'Select another account where this goal money is actually kept. Goal total will not change.'});
        return;
      }
      const destinationFree = (balances.get(destination.id)||0) - (allocatedTotals.get(destination.id)||0);
      const movingToDestination = goalAdjustments.filter(row=>row.action==='move' && row.toAccountId===destination.id).reduce((sum,row)=>sum+row.amount,0);
      if (movingToDestination > destinationFree + 0.005) {
        toast({variant:'destructive',title:`Not enough free balance in ${destination.name}`,description:`${destination.name} free balance is ${currency(Math.max(0,destinationFree))}. Reset its current balance first, choose another account, or reduce the goal.`});
        return;
      }
    }
    if (savingLockRef.current) return;
    savingLockRef.current = true;
    setIsSaving(true);
    try {
      const savedAccount = {
        ...account,
        // Form amount is what the user typed; stored opening balance is
        // the resolved start-of-day baseline for the chosen meaning.
        openingBalance: balanceResolution.openingBalance,
        name: account.name.trim(),
        bankName,
        branchName: isBankAccount ? account.branchName : '',
        lastFour: isBankAccount ? lastFour : '',
        ifscCode: isBankAccount ? ifscCode : '',
        isDefault: editingId
          ? account.isDefault
          : account.isActive && (account.isDefault || !data.accounts.some(item => item.isDefault && item.isActive)),
      };
      if (editingId) {
        const balanceChanged = originalBalance
          && (originalBalance.amount !== savedAccount.openingBalance
            || originalBalance.date !== savedAccount.openingBalanceDate);
        const adjustmentDate = savedAccount.openingBalanceDate > today() ? savedAccount.openingBalanceDate : today();
        const adjustmentTxIds: string[] = [];
        try {
          for (const adjustment of goalAdjustments.filter(item=>item.amount>0)) {
            if (adjustment.action === 'move') {
              const txIds = await moveSavingsGoalAllocation(adjustment.goalId, adjustment.amount, adjustmentDate, editingId, adjustment.toAccountId);
              if (!txIds) throw new Error('Could not move selected savings goal allocation.');
              adjustmentTxIds.push(...txIds);
            } else {
              const txId = await adjustSavingsGoalForAccountBalance(adjustment.goalId, adjustment.amount, adjustmentDate, editingId);
              if (!txId) throw new Error('Could not adjust selected savings goal.');
              adjustmentTxIds.push(txId);
            }
          }
          await updateAccount(editingId, savedAccount, {
            reason: balanceChanged
              ? balanceReason.trim() || (balanceMode === 'current'
                ? `Current balance now ${currency(balanceResolution.enteredAmount)} after ${entriesLabel}`
                : `Balance before ${entriesLabel}: ${currency(balanceResolution.enteredAmount)}`)
              : null,
          });
        } catch (adjustmentError) {
          for (const txId of adjustmentTxIds.reverse()) {
            await deleteSavingsTransaction(txId).catch(()=>undefined);
          }
          throw adjustmentError;
        }
      }
      else await addAccount(savedAccount);
      if (editingId && account.isDefault && !account.isActive) {
        const replacement = data.accounts.find(item => item.id !== editingId && item.isActive);
        await setDefaultAccount(replacement?.id ?? null);
      }
      setDialogOpen(false);
      toast({ title: editingId ? 'Account updated' : 'Account added', description: editingId ? `Tracked balance: ${currency(balanceResolution.trackedBalance)}` : undefined });
    } catch (error) {
      toast({
        title: 'Could not save account',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  const saveTransfer = async () => {
    const amount = Number(transferAmount);
    setFieldErrors({});
    if (!fromAccountId || !activeAccounts.some(item => item.id === fromAccountId)) {
      fail('transfer-from', 'Select the account money comes from.');
      return;
    }
    if (!toAccountId || !activeAccounts.some(item => item.id === toAccountId)) {
      fail('transfer-to', 'Select the account money goes to.');
      return;
    }
    if (fromAccountId === toAccountId) {
      fail('transfer-to', 'Choose a different account to transfer to.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      fail('transfer-amount', 'Enter a valid transfer amount.');
      return;
    }
    if (!transferDate || transferDate > today()) {
      fail('transfer-date', 'Choose a date that is not in the future.');
      return;
    }
    if (savingLockRef.current) return;
    savingLockRef.current = true;
    setIsSaving(true);
    try {
      await addAccountTransfer({
        from_account_id: fromAccountId,
        to_account_id: toAccountId,
        savings_goal_id: transferGoalId || null,
        amount,
        date: transferDate,
        notes: transferNotes.trim(),
      });
      setTransferOpen(false);
      setTransferAmount('');
      setTransferNotes('');
      setTransferDate(today());
      setTransferGoalId('');
      toast({ title: 'Transfer recorded', description: 'Account balances updated; this was not counted as income or an expense.' });
    } catch (error) {
      toast({
        title: 'Could not record transfer',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  const activeAccounts = data.accounts.filter(item => item.isActive);
  const accountLabel = (id: string) => {
    const item = data.accounts.find(accountItem => accountItem.id === id);
    return item ? `${item.name} · ${item.bankName}` : 'Archived account';
  };

  const deleteLinkedCount = deleteTarget
    ? linkedAccountEntryCount(data, deleteTarget.id)
    : 0;

  const confirmDeleteAccount = async () => {
    if (!deleteTarget || isDeleting) return;
    const item = deleteTarget;
    setIsDeleting(true);
    try {
      const outcome = await deleteAccount(item.id, deleteReason.trim() || null);
      if (item.isDefault) {
        const replacement = data.accounts.find((accountItem) => accountItem.id !== item.id && accountItem.isActive);
        await setDefaultAccount(replacement?.id ?? null);
      }
      setDeleteTarget(null);
      setDeleteReason('');
      toast(outcome === 'archived'
        ? { title: 'Account deleted', description: `${item.name} is archived. Past entries remain in history and you can restore it.` }
        : { title: 'Account deleted', description: `${item.name} had no linked entries, so it was permanently deleted. Its history remains in Accounts History.` });
    } catch (error) {
      toast({ title: 'Could not delete account', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreAccount = async (item: FinancialAccount) => {
    try {
      const { id: _id, ...rest } = item;
      await updateAccount(item.id, { ...rest, isActive: true });
      toast({ title: 'Account restored', description: `${item.name} is available for new transactions again.` });
    } catch (error) {
      toast({ title: 'Could not restore account', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    }
  };

  const handleSetDefault = async (id: string) => {
    try {
      await setDefaultAccount(id);
      toast({ title: 'Default account updated', description: 'New transactions will use this account by default.' });
    } catch (error) {
      toast({
        title: 'Could not set default account',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  return (
    <>
      <Card className="bg-gradient-card border-border shadow-card">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-lg font-semibold">
            <Building2 className="h-5 w-5" /> Accounts
          </CardTitle>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setHistoryOpen(true)} disabled={isLoading}>
              <History className="mr-1 h-4 w-4" /> History
            </Button>
            <Button variant="outline" size="sm" onClick={() => setTransferOpen(true)} disabled={isLoading || !accountFeaturesAvailable || activeAccounts.length < 2}>
              <ArrowDownUp className="mr-1 h-4 w-4" /> Transfer
            </Button>
            <Button size="sm" data-tour="add-account" onClick={beginAdd} disabled={isLoading || !accountFeaturesAvailable}>
              <Plus className="mr-1 h-4 w-4" /> Add
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Add accounts from an Indian bank, cash, or wallet. Mark one as default to preselect it for new transactions; you can choose a different account each time. IFSC and branch are optional; branch details are entered manually. This is for tracking only and does not connect to your bank or initiate payments. Never enter a full account number.
          </p>
          {!isLoading && !accountFeaturesAvailable ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-muted-foreground">Apply the latest Supabase database migration to enable account management. Your existing financial records are still available.</p>
          ) : isLoading ? (
            <p className="py-5 text-center text-sm text-muted-foreground">Loading accounts…</p>
          ) : data.accounts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-5 text-center">
              <Wallet className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
              <p className="text-sm font-medium">No accounts added yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Existing transactions remain available and can stay unassigned.</p>
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {data.accounts.map(item => (
                <div key={item.id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate font-medium">
                      <span className="truncate">{item.name}{item.lastFour ? ` · ••${item.lastFour}` : ''}</span>
                      {item.isDefault && <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">Default</span>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{item.bankName} · {accountTypes.find(type => type.value === item.accountType)?.label}{item.branchName ? ` · ${item.branchName}` : ''}{!item.isActive ? ' · Archived' : ''}</p>
                    <p className="mt-1 text-sm font-semibold">Tracked balance: {currency(balances.get(item.id) || 0)}</p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    {!item.isDefault && item.isActive && (
                      <Button variant="ghost" size="icon" aria-label={`Set ${item.name} as default`} onClick={() => { void handleSetDefault(item.id); }}>
                        <Star className="h-4 w-4" />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" aria-label={`Edit ${item.name}`} onClick={() => beginEdit(item)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    {item.isActive ? (
                      <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" aria-label={`Delete ${item.name}`} title="Delete account" onClick={() => { setDeleteReason(''); setDeleteTarget(item); }}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    ) : (
                      <>
                        <Button variant="ghost" size="sm" aria-label={`Restore ${item.name}`} onClick={() => { void handleRestoreAccount(item); }}>
                          Restore
                        </Button>
                        {linkedAccountEntryCount(data, item.id) === 0 && (
                          <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" aria-label={`Permanently delete ${item.name}`} title="Delete permanently" onClick={() => { setDeleteReason(''); setDeleteTarget(item); }}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {data.transfers.length > 0 && (
            <div className="pt-2">
              <h3 className="mb-2 text-sm font-semibold">Recent transfers</h3>
              <div className="space-y-2">
                {data.transfers.slice(0, 5).map(transfer => (
                  <div key={transfer.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate">{accountLabel(transfer.from_account_id)} → {accountLabel(transfer.to_account_id)}</p>
                      <p className="text-muted-foreground">{transfer.date}{transfer.notes ? ` · ${transfer.notes}` : ''}</p>
                      {transfer.savings_goal_id && <p className="text-muted-foreground">Savings goal: {data.savings.find(goal => goal.id === transfer.savings_goal_id)?.name || 'Archived goal'}</p>}
                    </div>
                    <span className="shrink-0 font-medium">{currency(Number(transfer.amount))}</span>
                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Delete transfer" onClick={async () => {
                      if (!window.confirm('Delete this transfer? Both account balances will be recalculated.')) return;
                      try {
                        await deleteAccountTransfer(transfer.id);
                        toast({ title: 'Transfer deleted' });
                      } catch (error) {
                        toast({ title: 'Could not delete transfer', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
                      }
                    }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <FormDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editingId ? `Edit ${account.name || 'account'}` : 'Add account'}
        description={account.accountType === 'cash' ? 'Track physical cash you keep on hand.' : account.accountType === 'wallet' ? 'Track a digital wallet balance.' : 'Add a bank or other account to track its balance.'}
        onSubmit={() => saveAccount()}
        saveLabel="Save account"
        saving={isSaving}
        dirty={isAccountDirty}
        size="md"
      >
        <div className="space-y-4" onChangeCapture={clearFieldError}>
            <div className="space-y-2">
              <Label htmlFor="account-name">{account.accountType === 'cash' ? 'Cash location name' : account.accountType === 'wallet' ? 'Wallet name' : 'Account nickname'}</Label>
              <Input id="account-name" maxLength={60} placeholder={account.accountType === 'cash' ? 'e.g. Home cash' : account.accountType === 'wallet' ? 'e.g. Personal PhonePe' : 'e.g. Salary account'} value={account.name} onChange={event => setAccount({ ...account, name: event.target.value })} />
              {fieldError('account-name')}
            </div>
            {account.accountType !== 'cash' && <div className="space-y-2">
              <Label htmlFor="account-bank">{account.accountType === 'wallet' ? 'Wallet provider' : ['savings', 'current', 'salary'].includes(account.accountType) ? 'Bank' : 'Provider / institution'}</Label>
              <select id="account-bank" value={bankChoice} onChange={event => {
                setBankChoice(event.target.value);
                if (event.target.value !== 'Other') setAccount({
                  ...account,
                  bankName: event.target.value,
                  ...(event.target.value === 'Cash' ? { accountType: 'cash' as const } : {}),
                  ...(wallets.includes(event.target.value) ? { accountType: 'wallet' as const } : {}),
                });
              }} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">Select {account.accountType === 'wallet' ? 'a wallet' : 'a bank or provider'}</option>
                {(account.accountType === 'wallet' ? wallets : ['savings', 'current', 'salary'].includes(account.accountType) ? banks : []).map(bank => <option key={bank} value={bank}>{bank}</option>)}
                <option value="Other">Other / enter manually</option>
              </select>
              {fieldError('account-bank')}
              {bankChoice === 'Other' && <Input id="account-bank-other" maxLength={80} aria-label={account.accountType === 'wallet' ? 'Wallet provider name' : 'Provider or institution name'} placeholder={account.accountType === 'wallet' ? 'Enter wallet provider' : 'Enter provider or institution'} value={otherBank} onChange={event => setOtherBank(event.target.value)} />}
              {fieldError('account-bank-other')}
            </div>}
            <div className="space-y-2">
              <Label htmlFor="account-type">Account type</Label>
              <select id="account-type" value={account.accountType} onChange={event => {
                const nextType = event.target.value as FinancialAccountType;
                setAccount({ ...account, accountType: nextType, bankName: nextType === 'cash' ? 'Cash' : '' });
                setBankChoice('');
                setOtherBank('');
              }} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                {accountTypes.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
            </div>
            {['savings', 'current', 'salary'].includes(account.accountType) && <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="account-branch">Branch (optional)</Label>
                <Input id="account-branch" maxLength={80} value={account.branchName || ''} onChange={event => setAccount({ ...account, branchName: event.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-ifsc">IFSC (optional)</Label>
                <Input id="account-ifsc" maxLength={11} autoCapitalize="characters" placeholder="e.g. SBIN0000001" value={account.ifscCode || ''} onChange={event => setAccount({ ...account, ifscCode: event.target.value.toUpperCase() })} />
                {fieldError('account-ifsc')}
              </div>
            </div>}
            {['savings', 'current', 'salary'].includes(account.accountType) && <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="account-last-four">Last four account digits (optional)</Label>
                <Input id="account-last-four" inputMode="numeric" maxLength={4} value={account.lastFour || ''} onChange={event => setAccount({ ...account, lastFour: event.target.value.replace(/\D/g, '').slice(0, 4) })} />
                {fieldError('account-last-four')}
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-opening-balance">{editingId && balanceMode === 'beforeEntries' ? `Balance before ${entriesLabel} (₹)` : 'Current balance now (₹)'}</Label>
                <Input id="account-opening-balance" type="number" inputMode="decimal" step="0.01" value={account.openingBalance || ''} onChange={event => setAccount({ ...account, openingBalance: event.target.value === '' ? 0 : Number(event.target.value) })} />
                {fieldError('account-opening-balance')}
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-opening-date">Balance date</Label>
                <Input id="account-opening-date" type="date" max={today()} value={account.openingBalanceDate} onChange={event => setAccount({ ...account, openingBalanceDate: event.target.value })} />
                {fieldError('account-opening-date')}
              </div>
            </div>}
            {['cash', 'wallet', 'other'].includes(account.accountType) && <div className="space-y-2">
              <Label htmlFor="account-opening-balance">{editingId && balanceMode === 'beforeEntries' ? `Balance before ${entriesLabel} (₹)` : account.accountType === 'cash' ? 'Cash in hand now (₹)' : account.accountType === 'wallet' ? 'Money in wallet now (₹)' : 'Current balance now (₹)'}</Label>
              <Input id="account-opening-balance" type="number" inputMode="decimal" step="0.01" value={account.openingBalance || ''} onChange={event => setAccount({ ...account, openingBalance: event.target.value === '' ? 0 : Number(event.target.value) })} />
              {fieldError('account-opening-balance')}
              <Label htmlFor="account-opening-date">Balance date</Label>
              <Input id="account-opening-date" type="date" max={today()} value={account.openingBalanceDate} onChange={event => setAccount({ ...account, openingBalanceDate: event.target.value })} />
              {fieldError('account-opening-date')}
            </div>}
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold">
                    <RotateCcw className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                    {editingId ? 'Balance mismatch? Restart here' : 'Start with today’s balance'}
                    <button
                      type="button"
                      onClick={() => setShowBalanceHelp(value => !value)}
                      aria-expanded={showBalanceHelp}
                      aria-controls="account-balance-help"
                      aria-label="How account balance restart works"
                      title="How this works"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-primary transition hover:bg-primary/10 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    >
                      <Info className="h-4 w-4" aria-hidden />
                    </button>
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    Choose what the amount above means. “Current balance now” is after {entriesLabel}; tracked balance will match it. This money is not income.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    setBalanceMode('current');
                    setAccount(previous => ({
                      ...previous,
                      openingBalanceDate: today(),
                      // Start from the tracked balance now; user edits it
                      // to the real bank balance if it differs.
                      openingBalance: editingId ? Math.round((balances.get(editingId) || 0) * 100) / 100 : previous.openingBalance,
                    }));
                    window.setTimeout(() => {
                      const input = document.getElementById('account-opening-balance') as HTMLInputElement | null;
                      input?.focus(); input?.select();
                    }, 50);
                  }}
                >
                  Restart today
                </Button>
              </div>
              {showBalanceHelp && (
                <div id="account-balance-help" className="mt-3 space-y-2 border-t border-primary/15 pt-3 text-xs leading-5 text-muted-foreground">
                  <p><b className="text-foreground">Old entries:</b> Anything before the balance date stays as history. It will not add or deduct again.</p>
                  <p><b className="text-foreground">New entries:</b> From tomorrow, income adds to this account. Expense, savings and investment deduct from this account.</p>
                  <p><b className="text-foreground">Example:</b> Bank balance today is ₹35,000. Tomorrow you spend ₹500, so the account becomes ₹34,500. Last month’s SIP stays history and does not deduct again.</p>
                  <p><b className="text-foreground">Current balance now:</b> Entries dated on the balance date are already included. Example: bank shows ₹25,140 after today’s ₹6,000 transfers out — enter ₹25,140 and tracked balance stays ₹25,140; transfers are not deleted.</p>
                  <p><b className="text-foreground">Balance before entries:</b> Start-of-day balance. Entries dated on the balance date add/deduct after save, so ₹25,140 before ₹6,000 transfers out becomes ₹19,140.</p>
                </div>
              )}
            </div>

            {editingId && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">This amount is</legend>
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Balance amount meaning">
                  <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${balanceMode === 'current' ? 'border-primary bg-primary/5 font-semibold' : 'border-border'}`}>
                    <input type="radio" name="account-balance-mode" className="mt-0.5" checked={balanceMode === 'current'} onChange={() => setBalanceMode('current')} />
                    <span>Current balance now
                      <span className="mt-0.5 block text-xs font-normal text-muted-foreground">After {entriesLabel}. Tracked balance will match this amount.</span>
                    </span>
                  </label>
                  <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${balanceMode === 'beforeEntries' ? 'border-primary bg-primary/5 font-semibold' : 'border-border'}`}>
                    <input type="radio" name="account-balance-mode" className="mt-0.5" checked={balanceMode === 'beforeEntries'} onChange={() => setBalanceMode('beforeEntries')} />
                    <span>Balance before {entriesLabel}
                      <span className="mt-0.5 block text-xs font-normal text-muted-foreground">Start-of-day balance. {balanceDateIsToday ? "Today's" : 'Those'} entries add/deduct after save.</span>
                    </span>
                  </label>
                </div>
                <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm" aria-live="polite">
                  <p className="font-bold">After save tracked balance: {currency(balanceResolution.trackedBalance)}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {balanceMode === 'current'
                      ? <>Entered {currency(balanceResolution.enteredAmount)} already includes {entriesLabel} net {currency(balanceResolution.entryNet)}. Restart baseline saved as {currency(balanceResolution.openingBalance)} so those entries are not counted again and are not deleted.</>
                      : <>Entered {currency(balanceResolution.enteredAmount)} {balanceResolution.entryNet >= 0 ? '+' : '−'} {entriesLabel} net {currency(Math.abs(balanceResolution.entryNet))} = {currency(balanceResolution.trackedBalance)}.</>}
                  </p>
                </div>
              </fieldset>
            )}

            {editingId && allocatedTotal > 0 && (
              <section className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3" aria-label="Savings goal balance adjustment">
                <div>
                  <p className="text-sm font-bold">Savings goals kept here: {currency(allocatedTotal)}</p>
                  <p className="text-xs text-muted-foreground">New account balance will be {currency(projectedBalance)}. {balanceShortfall>0
                    ? `Map ${currency(balanceShortfall)}: move goal allocation to the account where money is actually kept (goal unchanged), or reduce selected goal(s).`
                    : 'Free money increases or stays enough. Goals stay unchanged unless you allocate separately.'}</p>
                </div>
                {balanceShortfall > 0 && <>
                  {(goalAdjustments.length ? goalAdjustments : [{goalId:'',amount:balanceShortfall,action:'move' as const,toAccountId:''}]).map((item,index)=>{
                    const updateRow=(patch:Partial<typeof item>)=>setGoalAdjustments(prev=>{const base=prev.length?prev:[{goalId:'',amount:balanceShortfall,action:'move' as const,toAccountId:''}];return base.map((x,i)=>i===index?{...x,...patch}:x);});
                    return <div key={index} className="space-y-2 rounded-lg border border-amber-500/30 bg-background/60 p-2">
                      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Goal shortfall action">
                        <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs ${item.action==='move'?'border-primary bg-primary/5 font-semibold':'border-border'}`}>
                          <input type="radio" className="mt-0.5" checked={item.action==='move'} onChange={()=>updateRow({action:'move'})} />
                          <span>Move goal to another account<span className="block font-normal text-muted-foreground">Goal total unchanged. Nothing taken from savings.</span></span>
                        </label>
                        <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs ${item.action==='reduce'?'border-primary bg-primary/5 font-semibold':'border-border'}`}>
                          <input type="radio" className="mt-0.5" checked={item.action==='reduce'} onChange={()=>updateRow({action:'reduce'})} />
                          <span>Reduce goal<span className="block font-normal text-muted-foreground">Goal saved amount will reduce.</span></span>
                        </label>
                      </div>
                      <div className="grid grid-cols-[1fr_110px] gap-2">
                        <select aria-label="Goal to adjust" className="h-11 min-w-0 rounded-md border bg-background px-2 text-sm" value={item.goalId} onChange={e=>updateRow({goalId:e.target.value})}>
                          <option value="">Select goal</option>
                          {allocatedGoals.map(({goal,allocated})=><option key={goal.id} value={goal.id}>{goal.name} · kept {currency(allocated)} / target {currency(goal.target)}</option>)}
                        </select>
                        <Input aria-label="Goal adjustment amount" className="h-11" type="number" min="0" step="0.01" value={item.amount||''} onChange={e=>updateRow({amount:Number(e.target.value)})} />
                      </div>
                      {item.action==='move' && <select aria-label="Move goal allocation to account" className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={item.toAccountId} onChange={e=>updateRow({toAccountId:e.target.value})}>
                        <option value="">Move to which account?</option>
                        {data.accounts.filter(a=>a.isActive && a.id!==editingId).map(a=>{
                          const free=(balances.get(a.id)||0)-(allocatedByAccount(data).get(a.id)||0);
                          return <option key={a.id} value={a.id}>{a.name} · balance {currency(balances.get(a.id)||0)} · free {currency(free)}</option>;
                        })}
                      </select>}
                    </div>;
                  })}
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" className="h-11" onClick={()=>setGoalAdjustments(prev=>[...(prev.length?prev:[{goalId:'',amount:balanceShortfall,action:'move' as const,toAccountId:''}]),{goalId:'',amount:Math.max(0,balanceShortfall-adjustmentTotal),action:'move' as const,toAccountId:''}])}>+ Split goal</Button>
                    <Button type="button" variant="outline" className="h-11" onClick={()=>setGoalAdjustments(prev=>{const base=prev.length?prev:[{goalId:'',amount:balanceShortfall,action:'move' as const,toAccountId:''}];return base.map((x,i)=>i===base.length-1?{...x,amount:Math.max(0,Math.round((x.amount+balanceShortfall-adjustmentTotal)*100)/100)}:x);})}>Fill remaining</Button>
                  </div>
                  <p className={Math.abs(adjustmentTotal-balanceShortfall)<0.005?'text-xs text-green-600':'text-xs text-destructive'}>
                    Mapped {currency(adjustmentTotal)} of {currency(balanceShortfall)}. Move keeps goal total unchanged; reduce lowers it. Saved in goal history.
                  </p>
                </>}
              </section>
            )}

            {editingId && originalBalance
              && (originalBalance.amount !== balanceResolution.openingBalance
                || originalBalance.date !== account.openingBalanceDate) && (
              <div className="space-y-2">
                <Label htmlFor="account-balance-reason">Reason for balance change (optional)</Label>
                <Input
                  id="account-balance-reason"
                  maxLength={240}
                  placeholder="e.g. Bank balance did not match"
                  value={balanceReason}
                  onChange={event => setBalanceReason(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">Saved in Accounts History with the old and new balance.</p>
              </div>
            )}
            {editingId && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={account.isActive} onChange={event => setAccount({ ...account, isActive: event.target.checked })} />
                Available for new transactions
              </label>
            )}
        </div>
      </FormDialog>

      <FormDialog
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Transfer between accounts"
        description="Record a transfer between your accounts. It updates tracked balances, is excluded from income and expenses, and does not initiate a real bank payment."
        onSubmit={() => saveTransfer()}
        saveLabel="Record transfer"
        saving={isSaving}
        dirty={isTransferDirty}
        size="sm"
      >
        <div className="space-y-4" onChangeCapture={clearFieldError}>
            <div>
              <AccountPicker id="transfer-from" label="From account" accounts={activeAccounts} value={fromAccountId} onChange={setFromAccountId} />
              {fieldError('transfer-from')}
            </div>
            <div>
              <AccountPicker id="transfer-to" label="To account" accounts={activeAccounts} value={toAccountId} onChange={setToAccountId} />
              {fieldError('transfer-to')}
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-savings-goal">Link to savings goal (optional)</Label>
              <select id="transfer-savings-goal" value={transferGoalId} onChange={event => setTransferGoalId(event.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="">No savings goal</option>
                {data.savings.filter(goal => (goal.status ?? 'active') === 'active').map(goal => <option key={goal.id} value={goal.id}>{goal.name}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">Linking the transfer records goal progress without counting the transfer as an expense.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-amount">Amount (₹)</Label>
              <Input id="transfer-amount" type="number" inputMode="decimal" min="0.01" step="0.01" value={transferAmount} onChange={event => setTransferAmount(event.target.value)} />
              {fieldError('transfer-amount')}
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-date">Date</Label>
              <Input id="transfer-date" type="date" max={today()} value={transferDate} onChange={event => setTransferDate(event.target.value)} />
              {fieldError('transfer-date')}
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-notes">Note (optional)</Label>
              <Input id="transfer-notes" maxLength={240} value={transferNotes} onChange={event => setTransferNotes(event.target.value)} />
            </div>
        </div>
      </FormDialog>

      <AccountHistoryDialog
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        accounts={data.accounts}
        onRestore={handleRestoreAccount}
      />

      <FormDialog
        open={Boolean(deleteTarget)}
        onClose={() => { if (!isDeleting) setDeleteTarget(null); }}
        title={deleteTarget ? `Delete ${deleteTarget.name}?` : 'Delete account?'}
        description={deleteLinkedCount > 0
          ? `${deleteLinkedCount} ${deleteLinkedCount === 1 ? 'entry is' : 'entries are'} linked to this account. It will be archived: entries and history stay, the amount is removed from totals, and you can restore it anytime.`
          : 'No entries are linked to this account, so it will be permanently deleted. Its history will remain in Accounts History.'}
        size="sm"
        saving={isDeleting}
        footer={(
          <>
            <Button type="button" variant="outline" className="h-11 flex-1 rounded-xl" disabled={isDeleting} onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="h-11 flex-1 rounded-xl"
              disabled={isDeleting}
              onClick={() => { void confirmDeleteAccount(); }}
            >
              {isDeleting ? 'Deleting…' : deleteLinkedCount > 0 ? 'Delete (archive)' : 'Delete permanently'}
            </Button>
          </>
        )}
      >
        <div className="space-y-2">
          <Label htmlFor="account-delete-reason">Reason (optional)</Label>
          <Input
            id="account-delete-reason"
            maxLength={240}
            placeholder="e.g. Account closed"
            value={deleteReason}
            onChange={event => setDeleteReason(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">Saved in Accounts History.</p>
        </div>
      </FormDialog>
    </>
  );
};
