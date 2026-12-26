import { useEffect, useRef, useState } from 'react';
import { FormDialog } from '@/components/ui/form-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useFinancial } from '@/contexts/FinancialContext';


// India-only app: "today" is the IST calendar day, never the UTC day.
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

type GoalWithdrawalFormProps = {
  open: boolean;
  onClose: () => void;
  goalId: string;
};

export const GoalWithdrawalForm = ({ open, onClose, goalId }: GoalWithdrawalFormProps) => {
  const { data, withdrawFromSavingsGoal } = useFinancial();
  const goal = data.savings.find(item => item.id === goalId);
  const usedAmount = goal ? data.expenses
    .filter(expense => expense.goalId === goal.id)
    .reduce((total, expense) => total + Number(expense.amount || 0), 0) : 0;
  const available = goal ? Math.max(0, Number(goal.current || 0) - usedAmount) : 0;
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(istToday());
  const [notes, setNotes] = useState('');
  const [destinationId, setDestinationId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const savingLockRef = useRef(false);
  const initialSnapshotRef = useRef('');
  const latestSnapshotRef = useRef('');
  const snapshot = JSON.stringify([amount, date, notes, destinationId]);
  latestSnapshotRef.current = snapshot;
  const isDirty = Boolean(initialSnapshotRef.current) && snapshot !== initialSnapshotRef.current;
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => { initialSnapshotRef.current = latestSnapshotRef.current; }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setAmount('');
    setDate(istToday());
    setNotes('');
    setDestinationId(goal?.kept_account_id ?? data.accounts.find(a => a.isActive && a.isDefault)?.id ?? null);
    setAttempted(false);
  }, [open, goalId]);

  const numericAmount = Number(amount);
  const invalidAmount = !Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > available;
  const submit = async () => {
    if (savingLockRef.current) return;
    setAttempted(true);
    if (!goal || invalidAmount || !date || !destinationId) {
      const fieldId = !date && !invalidAmount ? 'goal-withdrawal-date' : 'goal-withdrawal-amount';
      window.setTimeout(() => document.getElementById(fieldId)?.focus(), 50);
      return;
    }
    savingLockRef.current = true;
    setSaving(true);
    try {
      const success = await withdrawFromSavingsGoal(goal.id, numericAmount, date, notes, destinationId);
      if (success) onClose();
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`Withdraw from ${goal?.name ?? 'savings goal'}`}
      description="This removes the goal allocation. Same kept-in account: balance unchanged. Different account: money transfers there. Not an expense."
      onSubmit={() => submit()}
      saveLabel="Withdraw to bank"
      saveClassName="bg-savings text-white"
      saveDisabled={!goal}
      saving={saving}
      dirty={isDirty}
      size="sm"
    >
      <div className="space-y-4">
          <div className="rounded-lg bg-muted/50 p-3 text-sm">
            <p className="font-medium">Available to withdraw: {formatAmount(available)}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal-withdrawal-amount">Withdrawal amount</Label>
            <Input id="goal-withdrawal-amount" type="number" inputMode="decimal" min="1" max={available} step="1" value={amount} onChange={event => setAmount(event.target.value)} />
            {(amount || attempted) && invalidAmount && <p role="alert" className="text-xs font-medium text-destructive">Enter an amount up to {formatAmount(available)}.</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal-withdrawal-date">Date</Label>
            <Input id="goal-withdrawal-date" type="date" max={istToday()} value={date} onChange={event => setDate(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal-withdrawal-account">Destination account (required)</Label>
            <select id="goal-withdrawal-account" value={destinationId || ''}
              onChange={event => setDestinationId(event.target.value || null)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              <option value="">Select destination account</option>
              {data.accounts.filter(a => a.isActive).map(account => (
                <option key={account.id} value={account.id}>{account.name} · {account.bankName}</option>
              ))}
            </select>
            {attempted && !destinationId && <p role="alert" className="text-xs font-medium text-destructive">Choose the destination account.</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal-withdrawal-notes">Notes (optional)</Label>
            <Textarea id="goal-withdrawal-notes" value={notes} onChange={event => setNotes(event.target.value)} placeholder="For example, returned to bank balance" />
          </div>
      </div>
    </FormDialog>
  );
};

const formatAmount = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
}).format(amount);
