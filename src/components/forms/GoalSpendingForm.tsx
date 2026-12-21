import { useEffect, useRef, useState } from 'react';
import { FormDialog } from '@/components/ui/form-dialog';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';

type GoalSpendingFormProps = {
  open: boolean;
  onClose: () => void;
  goalId: string;
};

const paymentModes = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Net Banking'] as const;

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};



export const GoalSpendingForm = ({ open, onClose, goalId }: GoalSpendingFormProps) => {
  const { data, addExpense } = useFinancial();
  const { toast } = useToast();
  const goal = data.savings.find((item) => item.id === goalId);
  const usedAmount = goal ? data.expenses
    .filter((expense) => expense.goalId === goal.id)
    .reduce((total, expense) => total + Number(expense.amount || 0), 0) : 0;
  const available = goal ? Math.max(0, Number(goal.current || 0) - usedAmount) : 0;
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(istToday());
  const [paymentMode, setPaymentMode] = useState<(typeof paymentModes)[number]>('UPI');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const savingLockRef = useRef(false);
  const initialSnapshotRef = useRef('');
  const latestSnapshotRef = useRef('');
  const snapshot = JSON.stringify([amount, date, paymentMode, notes]);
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
    setPaymentMode('UPI');
    setNotes('');
    setAttempted(false);
  }, [open, goalId]);

  const submit = async () => {
    if (savingLockRef.current) return;
    setAttempted(true);
    const numericAmount = Number(amount);
    if (!goal || !Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > available || !date) {
      const fieldId = !date && Number.isFinite(numericAmount) && numericAmount > 0 && numericAmount <= available
        ? 'goal-spending-date' : 'goal-spending-amount';
      window.setTimeout(() => {
        const element = document.getElementById(fieldId);
        element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        element?.focus({ preventScroll: true });
      }, 50);
      return;
    }
    savingLockRef.current = true;
    setSaving(true);
    try {
    const saved = await addExpense({
      amount: numericAmount,
      date,
      category: 'Savings Goal Spending',
      subcategory: goal.name,
      paymentMode,
      notes: notes.trim() || `Spent from ${goal.name}`,
      goalId: goal.id,
    });
    if (!saved) return;

    toast({ title: 'Goal spending recorded', description: `${numericAmount.toLocaleString('en-IN')} recorded from ${goal.name}.` });
    onClose();
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  const numericAmount = Number(amount);
  const isInvalidAmount = !Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > available;

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`Spend from ${goal?.name ?? 'savings goal'}`}
      description="Record a purchase paid from this goal. The amount will count as an expense and reduce the goal’s remaining savings."
      onSubmit={() => submit()}
      saveLabel="Record spending"
      saveDisabled={!goal}
      saving={saving}
      dirty={isDirty}
      size="sm"
    >
      <div className="space-y-4">
          <div className="rounded-lg bg-muted/50 p-3 text-sm">
            <p className="font-medium">Available in this goal: ₹{available.toLocaleString('en-IN')}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal-spending-amount">Amount (₹)</Label>
            <Input id="goal-spending-amount" type="number" inputMode="decimal" min="1" max={available} step="1" value={amount} onChange={(event) => setAmount(event.target.value)} />
            {(amount || attempted) && isInvalidAmount && <p role="alert" className="text-xs font-medium text-destructive">Enter an amount up to ₹{available.toLocaleString('en-IN')}.</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal-spending-date">Date</Label>
            <Input id="goal-spending-date" type="date" max={istToday()} value={date} onChange={(event) => setDate(event.target.value)} />
            {attempted && !date && <p role="alert" className="text-xs font-medium text-destructive">Date is required.</p>}
          </div>
          <div className="space-y-2">
            <Label>Payment mode</Label>
            <Select value={paymentMode} onValueChange={(value) => setPaymentMode(value as (typeof paymentModes)[number])}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{paymentModes.map((mode) => <SelectItem key={mode} value={mode}>{mode}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal-spending-notes">Notes (optional)</Label>
            <Textarea id="goal-spending-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="For example, bike purchase" />
          </div>
      </div>
    </FormDialog>
  );
};
