import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FormDialog } from '@/components/ui/form-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useFinancial } from '@/contexts/FinancialContext';
import { calculateInvestmentAssetMetrics } from '@/lib/investmentCalculations';
import type { InvestmentAssetEvent, InvestmentAssetEventType, InvestmentCompoundingFrequency, InvestmentEntry } from '@/types/financial';
import { AREA_UNIT_TO_SQFT, parseRealEstateDetails, stripPropertyMarkers } from '@/lib/realEstateDetails';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { newClientId } from '@/lib/offlineQueue';
import { plainSaveError } from '@/lib/plainError';

type EditableEventType = 'opening' | 'purchase' | 'sale' | 'valuation' | 'dividend';

interface InvestmentAssetEventFormProps {
  open: boolean;
  onClose: () => void;
  investment: InvestmentEntry;
  eventType: EditableEventType;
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
const toNumber = (value: string) => value.trim() === '' ? NaN : Number(value);
const titles: Record<EditableEventType, string> = {
  opening: 'Edit opening balance',
  purchase: 'Add purchase',
  sale: 'Record sale or withdrawal',
  valuation: 'Update manual valuation',
  dividend: 'Dividend',
};

export const InvestmentAssetEventForm: React.FC<InvestmentAssetEventFormProps> = ({
  open,
  onClose,
  investment,
  eventType,
  editingEvent,
}) => {
  const { data, addInvestmentAssetEvent, updateInvestmentAssetEvent } = useFinancial();
  const details = data.investmentAssetDetails.find(item => item.investment_id === investment.id);
  const events = useMemo(
    () => data.investmentAssetEvents.filter(item => item.investment_id === investment.id),
    [data.investmentAssetEvents, investment.id],
  );
  const metrics = details ? calculateInvestmentAssetMetrics(investment, details, events) : null;
  const isFd = investment.type === 'FD' || investment.type === 'RD';
  const isMetal = investment.type === 'Gold' || investment.type === 'Silver';
  const isRealEstate = investment.type === 'Real Estate';
  const propertyDetails = parseRealEstateDetails(investment.notes);
  const areaUnit = propertyDetails.areaUnit || (details && ['Sq.ft', 'Cent', 'Acre', 'Sq.yard', 'Ground', 'Hectare'].includes(details.unit_label) ? details.unit_label : '');
  // Edited area/unit is the display basis for the whole original property.
  // Scale it to the tracked quantity from the first purchase, so changing
  // 1 Acre to 43,560 Sq.ft (or correcting it to a 1,200 Sq.ft flat) keeps
  // partial-sale fractions correct.
  const originalQuantity = events.find(item => item.event_type === 'opening' || item.event_type === 'purchase')?.quantity || 0;
  const legacyAreaScale = isRealEstate && propertyDetails.area && originalQuantity > 0
    ? propertyDetails.area / originalQuantity : 1;
  const remainingAreaDisplay = metrics ? metrics.remainingQuantity * legacyAreaScale : 0;
  const eventTitle = isRealEstate
    ? eventType === 'purchase' ? 'Add area'
      : eventType === 'sale' ? 'Record property sale' : 'Update property value'
    : titles[eventType];
  const [date, setDate] = useState(today());
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [fees, setFees] = useState('');
  const [priceMode, setPriceMode] = useState<'total' | 'perGram'>('total');
  const [totalAmount, setTotalAmount] = useState('');
  const [taxes, setTaxes] = useState('');
  const [annualRate, setAnnualRate] = useState('');
  const [frequency, setFrequency] = useState<InvestmentCompoundingFrequency>('quarterly');
  const [maturityDate, setMaturityDate] = useState('');
  const [notes, setNotes] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [selectedAreaUnit, setSelectedAreaUnit] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [autoFilledRate, setAutoFilledRate] = useState('');
  const [rateClearedForPastDate, setRateClearedForPastDate] = useState(false);
  const [saving, setSaving] = useState(false);
  const enteredUnit = selectedAreaUnit || areaUnit;
  const enteredToPropertyUnit = areaUnit && enteredUnit && AREA_UNIT_TO_SQFT[areaUnit] && AREA_UNIT_TO_SQFT[enteredUnit]
    ? AREA_UNIT_TO_SQFT[enteredUnit] / AREA_UNIT_TO_SQFT[areaUnit] : 1;

  useEffect(() => {
    if (!open) return;
    setDate(today());
    setQuantity(investment.type === 'Real Estate' && eventType === 'sale' && metrics
      ? String(metrics.remainingQuantity * (() => {
          const prop = parseRealEstateDetails(investment.notes);
          const original = events.find(item => item.event_type === 'opening' || item.event_type === 'purchase')?.quantity || 0;
          return prop.area && original > 0 ? prop.area / original : 1;
        })())
      : '');
    let prefilledRate = '';
    if (eventType === 'valuation' && (investment.type === 'Gold' || investment.type === 'Silver')) {
      try {
        const cached = JSON.parse(window.sessionStorage.getItem('xpenzy-market-rates-v2') || 'null');
        const cacheIsFresh = typeof cached?.cachedAt === 'number'
          && Date.now() - cached.cachedAt < 15 * 60 * 1000;
        const purity = details?.purity || '';
        const rate = !cacheIsFresh ? null
          : investment.type === 'Silver' ? cached?.silverPerGram
          : purity === '22K' ? cached?.goldPerGram22k
          : purity === '18K' ? cached?.goldPerGram18k
          : cached?.goldPerGram24k;
        if (typeof rate === 'number' && rate > 0) prefilledRate = String(Math.round(rate));
      } catch { /* Manual entry still works. */ }
    }
    setAutoFilledRate(prefilledRate);
    setRateClearedForPastDate(false);
    setUnitPrice(prefilledRate || (investment.type === 'Real Estate' && eventType !== 'purchase' && metrics
      ? String(Math.round(metrics.currentValue))
      : eventType === 'sale' && metrics?.currentUnitPrice !== null && metrics?.currentUnitPrice !== undefined
        ? String(metrics.currentUnitPrice)
        : ''));
    setFees('');
    setTaxes('');
    setPriceMode('total');
    setTotalAmount('');
    setAnnualRate('');
    setFrequency('quarterly');
    setMaturityDate('');
    setNotes('');
    setAccountId(getDefaultAccountId(data.accounts));
    setSelectedAreaUnit(parseRealEstateDetails(investment.notes).areaUnit || '');
    setErrorMessage('');
    if (editingEvent) {
      setAccountId(editingEvent.account_id ?? null);
      const prop = parseRealEstateDetails(investment.notes);
      const original = events.find(item => item.event_type === 'opening' || item.event_type === 'purchase')?.quantity || 0;
      const scale = investment.type === 'Real Estate' && prop.area && original > 0 ? prop.area / original : 1;
      setDate(editingEvent.date);
      setQuantity(editingEvent.event_type === 'dividend' ? String(editingEvent.total_value || '') : editingEvent.quantity !== null ? String(editingEvent.quantity * scale) : '');
      setUnitPrice(editingEvent.unit_price !== null
        ? String(investment.type === 'Real Estate'
            ? eventType === 'valuation'
              ? Math.round(editingEvent.unit_price * (metrics?.remainingQuantity || 1))
              : Math.round((editingEvent.quantity || 0) * editingEvent.unit_price)
            : editingEvent.unit_price)
        : '');
      setPriceMode('perGram');
      setFees(editingEvent.fees ? String(editingEvent.fees) : '');
      setAnnualRate(editingEvent.annual_interest_rate !== null && editingEvent.annual_interest_rate !== undefined ? String(editingEvent.annual_interest_rate) : '');
      setFrequency(editingEvent.compounding_frequency || 'quarterly');
      setMaturityDate(editingEvent.maturity_date || '');
      setTaxes(editingEvent.taxes ? String(editingEvent.taxes) : '');
      setNotes(stripPropertyMarkers(editingEvent.notes));
      setAutoFilledRate('');
    }
  }, [open, eventType, investment.id, investment.type, investment.notes, editingEvent, events, metrics?.currentUnitPrice, metrics?.currentValue, metrics?.remainingQuantity]);


  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const savingLockRef = useRef(false);
  // Stable operation id per unchanged attempt: retrying after a failure
  // replays the same server operation instead of duplicating the event.
  const attemptRef = useRef<{ key: string; operationId: string } | null>(null);
  const initialSnapshotRef = useRef('');
  const latestSnapshotRef = useRef('');
  const snapshot = JSON.stringify([date, quantity, unitPrice, fees, priceMode, totalAmount, taxes, annualRate, frequency, maturityDate, notes, accountId, selectedAreaUnit]);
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
    if (errorMessage) document.getElementById('asset-event-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
    if (!details || !metrics) {
      setErrorMessage('Detailed investment data is unavailable. Refresh and try again.');
      return;
    }

    const enteredQuantity = isRealEstate ? toNumber(quantity) * enteredToPropertyUnit / legacyAreaScale : toNumber(quantity);
    const enteredFees = fees.trim() === '' ? 0 : toNumber(fees);
    const enteredTaxes = isRealEstate || taxes.trim() === '' ? 0 : toNumber(taxes);
    const enteredTotal = toNumber(totalAmount);
    const enteredUnitPrice = isRealEstate
      ? eventType === 'valuation'
        ? metrics.remainingQuantity > 0 ? toNumber(unitPrice) / metrics.remainingQuantity : NaN
        : enteredQuantity > 0 ? toNumber(unitPrice) / enteredQuantity : NaN
      : isMetal && eventType !== 'valuation' && priceMode === 'total' && enteredQuantity > 0
        ? (eventType === 'sale'
          ? (enteredTotal + enteredFees + enteredTaxes) / enteredQuantity
          : (enteredTotal - enteredFees - enteredTaxes) / enteredQuantity)
        : toNumber(unitPrice);
    const enteredRate = annualRate.trim() === '' ? NaN : Number(annualRate);
    const effectiveUnitPrice = isFd && eventType === 'purchase' ? 1 : enteredUnitPrice;
    if (!date || date < investment.date || date > today()) {
      fail('asset-event-date', 'Choose a transaction date on or after the investment start date and not in the future.');
      return;
    }
    if (eventType === 'valuation') {
      if (!Number.isFinite(enteredUnitPrice) || enteredUnitPrice < 0) {
        fail('asset-event-price', isMetal ? `Enter today's ${investment.type.toLowerCase()} rate per gram.` : isRealEstate ? 'Enter the current property value.' : 'Enter the actual market price or current value per unit.');
        return;
      }
    } else {
      if (!Number.isFinite(enteredQuantity) || enteredQuantity <= 0) {
        fail('asset-event-quantity', isRealEstate ? `Enter the area ${eventType === 'sale' ? 'sold' : 'added'}${enteredUnit ? ` in ${enteredUnit}` : ''}.` : 'Quantity or weight must be greater than zero.');
        return;
      }
      if (eventType === 'sale' && enteredQuantity > metrics.remainingQuantity + (editingEvent?.quantity || 0) + 1e-8) {
        fail('asset-event-quantity', isRealEstate ? `You can sell up to ${remainingAreaDisplay} ${areaUnit || details.unit_label}.` : `You can sell or withdraw up to ${metrics.remainingQuantity} ${details.unit_label}.`);
        return;
      }
      if (!Number.isFinite(enteredFees) || enteredFees < 0
        || !Number.isFinite(enteredTaxes) || enteredTaxes < 0) {
        fail(!Number.isFinite(enteredFees) || enteredFees < 0 ? 'asset-event-fees' : 'asset-event-taxes', 'Making charges and GST must be valid amounts, or left blank.');
        return;
      }
      if (isMetal && priceMode === 'total' && (!Number.isFinite(enteredTotal) || enteredTotal <= 0)) {
        fail('asset-event-total', eventType === 'sale' ? 'Enter the total amount you received.' : 'Enter the total amount you paid (full bill amount).');
        return;
      }
      if (isMetal && priceMode === 'total' && eventType === 'purchase' && enteredFees + enteredTaxes >= enteredTotal) {
        fail('asset-event-fees', 'Making charges + GST cannot be more than the total amount paid.');
        return;
      }
      if (eventType !== 'dividend' && (!Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice < 0)) {
        fail('asset-event-price', isMetal ? 'Enter the price per gram.' : isRealEstate ? 'Enter a valid property amount.' : 'Enter a valid unit price, fees, and taxes.');
        return;
      }
      if (eventType === 'purchase' && effectiveUnitPrice <= 0) {
        fail('asset-event-price', isMetal ? 'Enter the price per gram.' : isRealEstate ? 'Total amount paid must be greater than zero.' : 'Purchase price per unit must be greater than zero.');
        return;
      }
      if ((eventType === 'purchase' || eventType === 'opening') && isFd
        && (!Number.isFinite(enteredRate) || enteredRate < 0 || !maturityDate || maturityDate < date)) {
        fail(!Number.isFinite(enteredRate) || enteredRate < 0 ? 'asset-event-rate' : 'asset-event-maturity', 'Enter a valid FD interest rate and maturity date.');
        return;
      }
    }

    if ((eventType === 'purchase' || eventType === 'sale' || eventType === 'dividend') && !accountId) { fail('asset-event-account', eventType === 'sale' ? 'Select Received in account.' : 'Select Paid from account.'); return; }
    const type: InvestmentAssetEventType = eventType;
    if (savingLockRef.current) return;
    savingLockRef.current = true;
    setSaving(true);
    const attemptKey = `${investment.id}:${eventType}:${snapshot}`;
    if (attemptRef.current?.key !== attemptKey) {
      attemptRef.current = { key: attemptKey, operationId: newClientId() };
    }
    try {
      const eventData = {
        investment_id: investment.id,
        event_type: type,
        date,
        quantity: eventType === 'valuation' || eventType === 'dividend' ? null : enteredQuantity,
        unit_price: eventType === 'dividend' ? null : eventType === 'valuation' || eventType === 'sale' ? enteredUnitPrice : effectiveUnitPrice,
        total_value: eventType === 'opening' ? enteredQuantity * enteredUnitPrice : eventType === 'dividend' ? enteredQuantity : null,
        fees: eventType === 'valuation' || eventType === 'opening' || eventType === 'dividend' ? 0 : enteredFees,
        taxes: eventType === 'valuation' || eventType === 'opening' || eventType === 'dividend' ? 0 : enteredTaxes,
        annual_interest_rate: (eventType === 'purchase' || eventType === 'opening') && isFd ? enteredRate : null,
        compounding_frequency: (eventType === 'purchase' || eventType === 'opening') && isFd ? frequency : null,
        maturity_date: (eventType === 'purchase' || eventType === 'opening') && isFd ? maturityDate : null,
        notes: notes.trim() || null,
        account_id: eventType === 'valuation' ? null : accountId,
      };
      const saved = editingEvent
        ? await updateInvestmentAssetEvent(editingEvent.id, isFd && (eventType === 'purchase' || eventType === 'opening') ? eventData : {
            ...eventData,
            annual_interest_rate: editingEvent.annual_interest_rate,
            compounding_frequency: editingEvent.compounding_frequency,
            maturity_date: editingEvent.maturity_date,
          })
        : await addInvestmentAssetEvent(eventData, attemptRef.current.operationId);
      if (saved) { attemptRef.current = null; onClose(); }
      else setErrorMessage('The transaction was not saved. Review the investment access and try again.');
    } catch (error) {
      setErrorMessage(plainSaveError(error, 'Could not save this transaction. Please try again.'));
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  const isValuation = eventType === 'valuation';
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`${editingEvent ? 'Edit' : eventTitle} · ${investment.name}`}
      description={isRealEstate
        ? eventType === 'purchase'
          ? 'Add more area bought for this property.'
          : eventType === 'sale'
            ? `You have ${remainingAreaDisplay.toLocaleString('en-IN', { maximumFractionDigits: 4 })} ${areaUnit || 'property'} available. Sell full or part of it.`
            : 'Enter the latest estimated value of the remaining property.'
        : isValuation
          ? isMetal
            ? "Today's rate is auto-filled when available. You can change it before saving."
            : 'Enter a real market price or value and its effective date. No prices are estimated.'
          : `Available: ${metrics?.remainingQuantity ?? 0} ${details?.unit_label ?? 'units'}. Fees and taxes use amounts you enter.`}
      onSubmit={submit}
      saveLabel={editingEvent ? 'Save changes' : eventTitle}
      saveClassName="bg-investment text-white"
      saving={saving}
      dirty={isDirty}
      size="md"
    >
      <div className="space-y-4" onChangeCapture={clearFieldError}>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-event-date">{isRealEstate ? eventType === 'sale' ? 'Sale date' : eventType === 'purchase' ? 'Purchase date' : 'Value date' : isValuation ? 'Valuation date' : eventType === 'sale' ? 'Sale / withdrawal date' : 'Purchase date'}</Label>
              <Input id="asset-event-date" type="date" min={investment.date} max={today()} value={date} onChange={event => {
                const nextDate = event.target.value;
                setDate(nextDate);
                if (isValuation && isMetal && autoFilledRate && unitPrice === autoFilledRate && nextDate !== today()) {
                  setUnitPrice('');
                  setRateClearedForPastDate(true);
                } else if (isValuation && isMetal && rateClearedForPastDate && nextDate === today() && unitPrice === '') {
                  setUnitPrice(autoFilledRate);
                  setRateClearedForPastDate(false);
                }
              }} />
              {fieldError('asset-event-date')}
            </div>
            {!isValuation && <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-event-quantity">{eventType === 'dividend' ? 'Dividend amount (₹)' : isRealEstate ? (eventType === 'sale' ? 'Area sold' : 'Area added') : isFd ? 'Deposit amount (₹)' : isMetal ? (eventType === 'sale' ? 'Weight sold (grams)' : 'Weight (grams)') : investment.type === 'Crypto' ? 'How many coins?' : ['Stocks','Equity','ETF'].includes(investment.type) ? 'How many shares?' : details?.unit_label ?? 'Quantity'}</Label>
              {isRealEstate && areaUnit ? (
                <div className="grid grid-cols-[1fr_120px] gap-2">
                  <Input id="asset-event-quantity" className="h-12 text-base" type="number" min="0.00000001" step="any" inputMode="decimal" placeholder={enteredUnit === 'Cent' ? 'e.g. 3' : undefined} value={quantity} onChange={event => setQuantity(event.target.value)} />
                  <Select value={enteredUnit} onValueChange={nextUnit => {
                    const current = Number(quantity);
                    if (current > 0 && AREA_UNIT_TO_SQFT[enteredUnit] && AREA_UNIT_TO_SQFT[nextUnit]) {
                      setQuantity(String(Math.round(current * AREA_UNIT_TO_SQFT[enteredUnit] / AREA_UNIT_TO_SQFT[nextUnit] * 1000000) / 1000000));
                    }
                    setSelectedAreaUnit(nextUnit);
                  }}>
                    <SelectTrigger className="h-12" aria-label="Area unit"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Sq.ft">Sq.ft</SelectItem>
                      <SelectItem value="Cent">Cent</SelectItem>
                      <SelectItem value="Acre">Acre</SelectItem>
                      <SelectItem value="Sq.yard">Sq.yard</SelectItem>
                      <SelectItem value="Ground">Ground</SelectItem>
                      <SelectItem value="Hectare">Hectare</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <Input id="asset-event-quantity" type="number" inputMode="decimal" min="0.00000001" step="any" value={quantity} onChange={event => setQuantity(event.target.value)} />
              )}
              {fieldError('asset-event-quantity')}
            </div>}
          </div>
          {isMetal && !isValuation ? <>
            <div className="grid min-w-0 grid-cols-[repeat(2,minmax(0,1fr))] gap-2" role="group" aria-label="How do you want to enter the price?">
              <Button type="button" variant={priceMode === 'total' ? 'default' : 'outline'} className="h-11" aria-pressed={priceMode === 'total'} onClick={() => setPriceMode('total')}>{eventType === 'sale' ? 'Total received' : 'Total bill amount'}</Button>
              <Button type="button" variant={priceMode === 'perGram' ? 'default' : 'outline'} className="h-11" aria-pressed={priceMode === 'perGram'} onClick={() => setPriceMode('perGram')}>Price per gram</Button>
            </div>
            {priceMode === 'total' ? <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-event-total">{eventType === 'sale' ? 'Total amount received (₹)' : 'Total amount paid (₹)'}</Label>
              <Input id="asset-event-total" className="h-12 text-base" type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="e.g. 65000" value={totalAmount} onChange={event => setTotalAmount(event.target.value)} />
              {fieldError('asset-event-total')}
              <p className="text-xs text-muted-foreground">{eventType === 'sale' ? 'Full amount you got in hand. We calculate the per-gram rate for you.' : 'Full amount on your bill — including making charges and GST. We calculate the per-gram rate for you.'}</p>
            </div> : <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-event-price">{investment.type} rate per gram (₹/g)</Label>
              <Input id="asset-event-price" className="h-12 text-base" type="number" min="0" step="any" inputMode="decimal" placeholder={investment.type === 'Gold' ? 'e.g. 7500' : 'e.g. 95'} value={unitPrice} onChange={event => setUnitPrice(event.target.value)} />
              {fieldError('asset-event-price')}
            </div>}
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
              <div className="min-w-0 max-w-full space-y-2">
                <Label htmlFor="asset-event-fees">Making charges (₹) — optional</Label>
                <Input id="asset-event-fees" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="Leave blank if not known" value={fees} onChange={event => setFees(event.target.value)} />
                {fieldError('asset-event-fees')}
              </div>
              <div className="min-w-0 max-w-full space-y-2">
                <Label htmlFor="asset-event-taxes">GST / tax (₹) — optional</Label>
                <Input id="asset-event-taxes" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="Leave blank if not known" value={taxes} onChange={event => setTaxes(event.target.value)} />
                {fieldError('asset-event-taxes')}
              </div>
            </div>
            {(() => {
              const weight = Number(quantity) || 0;
              const charges = (Number(fees) || 0) + (Number(taxes) || 0);
              const total = priceMode === 'total' ? (Number(totalAmount) || 0)
                : eventType === 'sale' ? weight * (Number(unitPrice) || 0) - charges
                : weight * (Number(unitPrice) || 0) + charges;
              if (!(weight > 0 && total > 0)) return null;
              return <div className="rounded-xl bg-muted/60 p-3 text-sm" role="status">
                <p className="font-medium text-foreground">{eventType === 'sale' ? 'You receive' : 'Total invested'}: ₹{total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{weight} g · ₹{(total / weight).toLocaleString('en-IN', { maximumFractionDigits: 2 })} per gram</p>
              </div>;
            })()}
          </> : <>
          <div className={eventType === 'dividend' ? 'hidden' : 'space-y-2'}>
            <Label htmlFor="asset-event-price">
              {isValuation
                ? isFd ? 'Value for every ₹1 deposited (e.g. 1.05 = 5% growth)' : isMetal ? `Today's ${investment.type.toLowerCase()} rate per gram (₹/g)` : investment.type === 'Real Estate' ? 'Current property value (₹)' : investment.type === 'Crypto' ? "Today's price per coin (₹)" : ['Stocks','Equity','ETF'].includes(investment.type) ? "Today's price per share (₹)" : `Current price per ${details?.unit_label ?? 'unit'} (₹)`
                : isFd && eventType === 'purchase'
                  ? 'Deposit value per ₹1'
                  : isFd ? 'Amount received per ₹1 deposited' : investment.type === 'Real Estate' ? (eventType === 'sale' ? 'Total sale price (₹)' : 'Total amount paid (₹)') : investment.type === 'Crypto' ? (eventType === 'sale' ? 'Sale price per coin (₹)' : 'Price per coin (₹)') : eventType === 'sale' ? 'Sale price per unit (₹)' : 'Purchase price per unit (₹)'}
            </Label>
            <Input
              id="asset-event-price"
              className={isMetal ? 'h-12 text-base' : undefined}
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              placeholder={isMetal ? (investment.type === 'Gold' ? 'e.g. 7800' : 'e.g. 98') : undefined}
              value={isFd && eventType === 'purchase' ? '1' : unitPrice}
              onChange={event => setUnitPrice(event.target.value)}
              disabled={isFd && eventType === 'purchase'}
            />
            {fieldError('asset-event-price')}
            {isRealEstate && Number(unitPrice) > 0 && (isValuation || Number(quantity) > 0) && (
              <p className="text-xs text-muted-foreground" role="status">
                {eventType === 'sale' && metrics
                  ? `Remaining after sale: ${Math.max(0, remainingAreaDisplay - (Number(quantity) || 0) * enteredToPropertyUnit).toLocaleString('en-IN', { maximumFractionDigits: 4 })} ${areaUnit}`
                  : areaUnit
                    ? `Rate: ₹${Math.round(Number(unitPrice) / (isValuation ? (metrics?.remainingQuantity || 1) : Number(quantity))).toLocaleString('en-IN')} per ${enteredUnit}`
                    : ''}
              </p>
            )}
            {isMetal && isValuation && autoFilledRate && unitPrice === autoFilledRate && (
              <p className="text-xs text-muted-foreground">Auto-filled from today's market rate. Tap the field to change it to your jeweller's rate.</p>
            )}
            {isMetal && isValuation && rateClearedForPastDate && (
              <p className="text-xs text-muted-foreground">Today's market rate was removed because you chose an older date. Enter that date's rate manually.</p>
            )}
            {isMetal && isValuation && (Number(unitPrice) > 0) && (metrics?.remainingQuantity ?? 0) > 0 && (
              <p className="text-xs text-muted-foreground" role="status">Current value: ₹{((metrics?.remainingQuantity ?? 0) * Number(unitPrice)).toLocaleString('en-IN', { maximumFractionDigits: 2 })} for {metrics?.remainingQuantity} g</p>
            )}
          </div>
          {!isValuation && eventType !== 'dividend' && <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-event-fees">{isRealEstate ? eventType === 'sale' ? 'Sale charges (₹) — optional' : 'Registration / other charges (₹) — optional' : eventType === 'sale' ? 'Sale fees / charges (₹) — optional' : 'Purchase fees / charges (₹) — optional'}</Label>
              <Input id="asset-event-fees" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Leave blank if none" value={fees} onChange={event => setFees(event.target.value)} />
              {fieldError('asset-event-fees')}
            </div>
            {!isRealEstate && <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-event-taxes">{eventType === 'sale' ? 'Sale taxes (₹) — optional' : 'Purchase taxes (₹) — optional'}</Label>
              <Input id="asset-event-taxes" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Leave blank if none" value={taxes} onChange={event => setTaxes(event.target.value)} />
              {fieldError('asset-event-taxes')}
            </div>}
          </div>}
          </>}
          {isFd && (eventType === 'purchase' || eventType === 'opening') && <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-event-rate">Annual interest rate (%)</Label>
              <Input id="asset-event-rate" type="number" inputMode="decimal" min="0" step="0.001" value={annualRate} onChange={event => setAnnualRate(event.target.value)} />
              {fieldError('asset-event-rate')}
            </div>
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-event-frequency">Compounding frequency</Label>
              <Select value={frequency} onValueChange={value => setFrequency(value as InvestmentCompoundingFrequency)}>
                <SelectTrigger id="asset-event-frequency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="quarterly">Quarterly</SelectItem>
                  <SelectItem value="semiannual">Semi-annually</SelectItem>
                  <SelectItem value="annual">Annually</SelectItem>
                  <SelectItem value="at_maturity">Simple interest at maturity</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 max-w-full space-y-2 sm:col-span-2">
              <Label htmlFor="asset-event-maturity">Maturity date</Label>
              <Input id="asset-event-maturity" type="date" min={date} value={maturityDate} onChange={event => setMaturityDate(event.target.value)} />
              {fieldError('asset-event-maturity')}
            </div>
          </div>}
          {!isValuation && <AccountPicker id="asset-event-account" accounts={data.accounts} value={accountId} onChange={setAccountId} label={eventType === 'sale' || eventType === 'dividend' ? 'Received in account (required)' : 'Paid from account (required)'} required showWhenEmpty />}
          <div className="min-w-0 max-w-full space-y-2">
            <Label htmlFor="asset-event-notes">Notes (optional)</Label>
            <Textarea id="asset-event-notes" value={notes} onChange={event => setNotes(event.target.value)} maxLength={500} />
          </div>
          {errorMessage && <p id="asset-event-error" role="alert" className="text-sm text-destructive">{errorMessage}</p>}
      </div>
    </FormDialog>
  );
};
