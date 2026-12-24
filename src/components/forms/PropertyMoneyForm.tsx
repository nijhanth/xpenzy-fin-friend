import React, { useEffect, useRef, useState } from 'react';
import { FormDialog } from '@/components/ui/form-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useFinancial } from '@/contexts/FinancialContext';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { PROPERTY_RENT_MARKER, PROPERTY_SPENDING_MARKER, propertySpendingLabel, stripPropertyMarkers } from '@/lib/realEstateDetails';
import type { InvestmentAssetEvent, InvestmentEntry } from '@/types/financial';

interface PropertyMoneyFormProps {
  open: boolean;
  onClose: () => void;
  investment: InvestmentEntry;
  mode: 'spending' | 'rent';
  editingEvent?: InvestmentAssetEvent | null;
}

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
const spendingTypes = [
  { label: 'Construction', kind: 'improvement' },
  { label: 'Renovation', kind: 'improvement' },
  { label: 'Improvement', kind: 'improvement' },
  { label: 'Maintenance', kind: 'expense' },
  { label: 'Property tax', kind: 'expense' },
  { label: 'Insurance', kind: 'expense' },
  { label: 'Other expense', kind: 'expense' },
] as const;

export const PropertyMoneyForm: React.FC<PropertyMoneyFormProps> = ({ open, onClose, investment, mode, editingEvent }) => {
  const { data, addIncome, addInvestmentAssetEvent, updateInvestmentAssetEvent } = useFinancial();
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [spendingType, setSpendingType] = useState<string>('Renovation');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Net Banking'>('UPI');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDate(today());
    setAmount('');
    setSpendingType('Renovation');
    setPaymentMode('UPI');
    setAccountId(getDefaultAccountId(data.accounts));
    setNotes('');
    setErrorMessage('');
    if (editingEvent && mode === 'spending') {
      setDate(editingEvent.date);
      setAmount(String(editingEvent.fees));
      setSpendingType(propertySpendingLabel(editingEvent.notes));
      setNotes(stripPropertyMarkers(editingEvent.notes));
      setAccountId(editingEvent.account_id ?? null);
    }
  }, [open, data.accounts, editingEvent, mode]);

  const selectedSpending = spendingTypes.find(item => item.label === spendingType) || spendingTypes[1];


  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const savingLockRef = useRef(false);
  const initialSnapshotRef = useRef('');
  const latestSnapshotRef = useRef('');
  const snapshot = JSON.stringify([date, amount, spendingType, paymentMode, accountId, notes]);
  latestSnapshotRef.current = snapshot;
  const isDirty = Boolean(initialSnapshotRef.current) && snapshot !== initialSnapshotRef.current;
  // Snapshot the values the dialog opened with (after the open effect
  // prefills them) so closing with unsaved edits asks before discarding.
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => { initialSnapshotRef.current = latestSnapshotRef.current; }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);
  useEffect(() => {
    if (errorMessage) document.getElementById('property-money-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [errorMessage]);
  // Inline field error + focus/scroll to the first invalid field.
  const fail = (fieldId: string, message: string) => {
    setErrorMessage('');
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

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage('');
    setFieldErrors({});
    const enteredAmount = Number(amount);
    if (!date || date > today()) {
      fail('property-money-date', 'Choose a date that is not in the future.');
      return;
    }
    if (!Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      fail('property-money-amount', mode === 'rent' ? 'Enter the rent amount received.' : 'Enter the amount spent.');
      return;
    }
    if (!accountId) { fail(mode === 'rent' ? 'property-rent-account' : 'property-spending-account', mode === 'rent' ? 'Select Received in account.' : 'Select Paid from account.'); return; }
    if (savingLockRef.current) return;
    savingLockRef.current = true;
    setSaving(true);
    try {
      const saved = mode === 'rent'
        ? await addIncome({
            amount: enteredAmount,
            date,
            category: 'Custom' as never,
            customCategory: 'Rent',
            paymentMode,
            accountId,
            notes: [`Rent from ${investment.name}`, notes.trim(), `${PROPERTY_RENT_MARKER}${investment.id}`].filter(Boolean).join('\n'),
          })
        : editingEvent
          ? await updateInvestmentAssetEvent(editingEvent.id, {
              investment_id: investment.id,
              event_type: 'purchase',
              date,
              quantity: 0,
              unit_price: 0,
              total_value: null,
              fees: enteredAmount,
              taxes: 0,
              annual_interest_rate: null,
              compounding_frequency: null,
              maturity_date: null,
              notes: [`${PROPERTY_SPENDING_MARKER}${selectedSpending.kind}:${selectedSpending.label}`, notes.trim()].filter(Boolean).join('\n'),
              account_id: accountId,
            })
          : await addInvestmentAssetEvent({
            investment_id: investment.id,
            event_type: 'purchase',
            date,
            quantity: 0,
            unit_price: 0,
            total_value: null,
            fees: enteredAmount,
            taxes: 0,
            annual_interest_rate: null,
            compounding_frequency: null,
            maturity_date: null,
            notes: [`${PROPERTY_SPENDING_MARKER}${selectedSpending.kind}:${selectedSpending.label}`, notes.trim()].filter(Boolean).join('\n'),
            account_id: accountId,
          });
      if (saved) onClose();
      else setErrorMessage('Could not save. Refresh and try again.');
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`${editingEvent ? 'Edit amount spent' : mode === 'rent' ? 'Add rent received' : 'Add amount spent'} · ${investment.name}`}
      description={mode === 'rent'
        ? 'This also appears in Income as Rent.'
        : selectedSpending.kind === 'improvement'
          ? 'Area stays the same. Invested and current value increase by this amount.'
          : 'Area and invested stay the same. This counts as a property expense in total profit.'}
      onSubmit={submit}
      saveLabel={editingEvent ? 'Save changes' : mode === 'rent' ? 'Add rent' : 'Add spending'}
      saveClassName="bg-investment text-white"
      saving={saving}
      dirty={isDirty}
      size="md"
    >
      <div className="space-y-4" onChangeCapture={clearFieldError}>
          {mode === 'spending' && (
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="property-spending-type">Spent for</Label>
              <Select value={spendingType} onValueChange={setSpendingType}>
                <SelectTrigger id="property-spending-type" className="h-12"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {spendingTypes.map(item => <SelectItem key={item.label} value={item.label}>{item.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="property-money-date">{mode === 'rent' ? 'Rent received date' : 'Date spent'}</Label>
              <Input id="property-money-date" className="h-12 text-base" type="date" max={today()} value={date} onChange={event => setDate(event.target.value)} />
              {fieldError('property-money-date')}
            </div>
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="property-money-amount">{mode === 'rent' ? 'Rent amount (₹)' : 'Amount spent (₹)'}</Label>
              <Input id="property-money-amount" className="h-12 text-base" type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="e.g. 25000" value={amount} onChange={event => setAmount(event.target.value)} />
              {fieldError('property-money-amount')}
            </div>
          </div>
          {mode === 'rent' && (
            <>
              <div className="min-w-0 max-w-full space-y-2">
                <Label htmlFor="property-rent-mode">Received by</Label>
                <Select value={paymentMode} onValueChange={value => setPaymentMode(value as typeof paymentMode)}>
                  <SelectTrigger id="property-rent-mode" className="h-12"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UPI">UPI</SelectItem>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="Card">Card</SelectItem>
                    <SelectItem value="Net Banking">Net Banking</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <AccountPicker id="property-rent-account" accounts={data.accounts} value={accountId} onChange={setAccountId} label="Received in account (required)" required showWhenEmpty />
            </>
          )}
          {mode === 'spending' && <AccountPicker id="property-spending-account" accounts={data.accounts} value={accountId} onChange={setAccountId} label="Paid from account (required)" required showWhenEmpty />}
          <div className="min-w-0 max-w-full space-y-2">
            <Label htmlFor="property-money-notes">Notes (optional)</Label>
            <Textarea id="property-money-notes" value={notes} onChange={event => setNotes(event.target.value)} maxLength={400} />
          </div>
          {errorMessage && <p id="property-money-error" role="alert" className="text-sm text-destructive">{errorMessage}</p>}
      </div>
    </FormDialog>
  );
};
