import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { FormDialog } from '@/components/ui/form-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useFinancial } from '@/contexts/FinancialContext';
import { ReminderCompletionField } from '@/components/forms/ReminderCompletionField';
import { offerReminderCompletion } from '@/lib/reminderCompletion';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';

const transactionSchema = z.object({
  amount: z.number().min(1, 'Amount must be greater than 0'),
  date: z.string().min(1, 'Date is required'),
  notes: z.string().optional(),
  account_id: z.string().nullable().optional()
});

type TransactionFormData = z.infer<typeof transactionSchema>;

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};



interface SavingsTransactionFormProps {
  open: boolean;
  onClose: () => void;
  editingId?: string | null;
  savingsGoalId: string;
  savingsGoalName: string;
  /** Add mode: bank balance available to add. Withdraw: goal balance available. */
  availableBalance: number;
  mode?: 'add' | 'withdraw';
}

export const SavingsTransactionForm: React.FC<SavingsTransactionFormProps> = ({
  open,
  onClose,
  editingId,
  savingsGoalId,
  savingsGoalName,
  availableBalance,
  mode = 'add'
}) => {
  const isWithdraw = mode === 'withdraw';
  const { data, addSavingsTransaction, updateSavingsTransaction, withdrawFromSavingsGoal } = useFinancial();
  const activeAccounts = data.accounts.filter(account => account.isActive);
  const [relatedReminderId, setRelatedReminderId] = useState('');
  const initialReminderIdRef = useRef('');
  const submitLock = useRef(false);
  const remindersUsedElsewhere = useMemo(() => new Set([
    ...data.expenses.filter(item => item.id !== editingId && item.linkedNoteId).map(item => item.linkedNoteId as string),
    ...data.savingsTransactions.filter(item => item.id !== editingId && item.linked_note_id).map(item => item.linked_note_id as string),
    ...data.investmentTransactions.filter(item => item.linked_note_id).map(item => item.linked_note_id as string),
    ...data.investments.filter(item => item.linked_note_id).map(item => item.linked_note_id as string),
  ]), [data.expenses, data.savingsTransactions, data.investmentTransactions, data.investments, editingId]);

  const form = useForm<TransactionFormData>({
    resolver: zodResolver(transactionSchema),
    defaultValues: {
      amount: 0,
      date: istToday(),
      notes: '',
      account_id: getDefaultAccountId(data.accounts)
    }
  });

  useEffect(() => {
    if (open && !editingId) { setRelatedReminderId(''); initialReminderIdRef.current = ''; }
    if (editingId && open) {
      const transaction = data.savingsTransactions.find(t => t.id === editingId);
      if (transaction) {
        setRelatedReminderId(transaction.linked_note_id || '');
        initialReminderIdRef.current = transaction.linked_note_id || '';
        form.reset({
          amount: transaction.amount,
          date: transaction.date,
          notes: transaction.notes || '',
          account_id: transaction.account_id ?? null
        });
      }
    } else if (open && !editingId) {
      form.reset({
        amount: 0,
        date: istToday(),
        notes: '',
        account_id: getDefaultAccountId(data.accounts)
      });
    }
  }, [editingId, open, form, data.savingsTransactions, data.accounts, mode]);

  const onSubmit = async (formData: TransactionFormData) => {
    if (submitLock.current) return;
    submitLock.current = true;
    try {
      if (isWithdraw) {
        if (formData.amount > availableBalance) {
          form.setError('amount', { message: `You can withdraw up to ${formatCurrency(availableBalance)} from this goal.` });
          form.setFocus('amount');
          return;
        }
        const destination = activeAccounts.find(account => account.id === formData.account_id);
        if (!destination) {
          form.setError('account_id', { message: 'Select the destination account for this withdrawal.' });
          document.getElementById('savings-withdrawal-account')?.focus();
          return;
        }
        if (destination.openingBalanceDate && formData.date < destination.openingBalanceDate) {
          form.setError('date', { message: `${destination.name} opening balance starts ${destination.openingBalanceDate}. Choose that date or later, or another account.` });
          form.setFocus('date');
          return;
        }
        const saved = await withdrawFromSavingsGoal(
          savingsGoalId, formData.amount, formData.date, formData.notes, destination.id,
        );
        if (!saved) return;
        onClose();
        return;
      }
      if (formData.amount > availableBalance) {
        form.setError('amount', { message: `You can add up to ${formatCurrency(availableBalance)} from your estimated bank balance.` });
        form.setFocus('amount');
        return;
      }

      if (editingId) {
        const existingTransaction = data.savingsTransactions.find(transaction => transaction.id === editingId);
        const autoGeneratedNote = existingTransaction?.notes?.startsWith('Added ') && existingTransaction.notes.endsWith(` to ${savingsGoalName}`);
        const saved = await updateSavingsTransaction(editingId, {
          ...formData,
          linked_note_id: relatedReminderId || null,
          account_id: formData.account_id ?? null,
          notes: autoGeneratedNote ? `Added ₹${formData.amount.toLocaleString('en-IN')} to ${savingsGoalName}` : formData.notes,
        });
        if (!saved) return;
        if (relatedReminderId && relatedReminderId !== existingTransaction?.linked_note_id) {
          void offerReminderCompletion(relatedReminderId);
        }
      } else {
        const saved = await addSavingsTransaction({
          savings_goal_id: savingsGoalId,
          amount: formData.amount,
          date: formData.date,
          account_id: formData.account_id ?? null,
          linked_note_id: relatedReminderId || null,
          notes: formData.notes || `Added ₹${formData.amount.toLocaleString('en-IN')} to ${savingsGoalName}`
        });
        if (!saved) return;
        void offerReminderCompletion(relatedReminderId);
      }
      onClose();
    } catch (error) {
      console.error('Savings transaction form error:', error);
    } finally {
      submitLock.current = false;
    }
  };

  const remainingBalance = Math.max(0, availableBalance - Number(form.watch('amount') || 0));

  const isSaving = form.formState.isSubmitting;
  const focusFirstError = () => {
    window.setTimeout(() => {
      const firstInvalid = document.querySelector<HTMLElement>('[role="dialog"] [aria-invalid="true"]');
      firstInvalid?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      firstInvalid?.focus({ preventScroll: true });
    }, 50);
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={isWithdraw ? `Withdraw from ${savingsGoalName}` : editingId ? 'Edit Transaction' : `Add Money to ${savingsGoalName}`}
      onSubmit={form.handleSubmit(onSubmit, focusFirstError)}
      saveLabel={isWithdraw ? 'Withdraw to account' : editingId ? 'Update Transaction' : 'Add Money'}
      saveClassName="bg-savings text-white"
      saveDisabled={isWithdraw && activeAccounts.length === 0}
      saving={isSaving}
      dirty={form.formState.isDirty || relatedReminderId !== initialReminderIdRef.current}
      size="sm"
    >
      <Form {...form}>
        <div className="space-y-4">
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center justify-between gap-2">
                    <FormLabel>Amount (₹)</FormLabel>
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0 text-xs"
                      disabled={availableBalance < 1}
                      onClick={() => form.setValue('amount', availableBalance, { shouldDirty: true, shouldValidate: true })}
                    >
                      {isWithdraw ? 'Withdraw all' : 'Use all available'}
                    </Button>
                  </div>
                  <FormControl>
                    <Input
                      type="number"
                      inputMode="decimal"
                      placeholder="Enter amount"
                      {...field}
                      value={field.value || ''}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                      min="1"
                      max={availableBalance}
                      step="1"
                    />
                  </FormControl>
                  {isWithdraw ? (
                    <p className="text-xs text-muted-foreground">
                      Available to withdraw: {formatCurrency(availableBalance)}. Goal balance after withdrawal: {formatCurrency(remainingBalance)}. The destination account balance will increase by the withdrawal amount.
                    </p>
                  ) : (
                    <p className={`text-xs ${availableBalance < 1 ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>
                      {availableBalance < 1 ? 'No available bank balance yet. Add an account opening balance or income first, then add money to this goal. ' : ''}Available to add: {formatCurrency(availableBalance)}. Estimated bank balance after transfer: {formatCurrency(remainingBalance)}.
                    </p>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Date</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="account_id"
              render={({ field }) => (
                <FormItem>
                  {isWithdraw ? (
                    <>
                      <FormLabel htmlFor="savings-withdrawal-account">Destination account (required)</FormLabel>
                      <FormControl>
                        <select
                          id="savings-withdrawal-account"
                          value={field.value || ''}
                          onChange={(event) => field.onChange(event.target.value || null)}
                          disabled={activeAccounts.length === 0}
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <option value="">Select destination account</option>
                          {activeAccounts.map(account => (
                            <option key={account.id} value={account.id}>
                              {account.name} · {account.bankName}{account.lastFour ? ` · ••${account.lastFour}` : ''}{account.isDefault ? ' (default)' : ''}
                            </option>
                          ))}
                        </select>
                      </FormControl>
                      {activeAccounts.length === 0 && (
                        <p className="text-xs font-semibold text-destructive">Add an account in Settings → Accounts first, then withdraw to it.</p>
                      )}
                    </>
                  ) : (
                    <>
                      <FormControl>
                        <AccountPicker id="savings-transaction-account" accounts={data.accounts} value={field.value} onChange={field.onChange} />
                      </FormControl>
                      {data.accounts.length > 0 && <p className="text-xs text-muted-foreground">For a transfer between your own accounts, use Settings → Accounts and link the savings goal there instead.</p>}
                    </>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes (Optional)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={isWithdraw ? 'For example, returned to bank balance' : 'Add any notes about this transaction...'}
                      className="resize-none"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {!isWithdraw && <ReminderCompletionField value={relatedReminderId} onChange={setRelatedReminderId} refreshKey={open} excludedReminderIds={remindersUsedElsewhere} />}

        </div>
      </Form>
    </FormDialog>
  );
};

const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
}).format(amount);
