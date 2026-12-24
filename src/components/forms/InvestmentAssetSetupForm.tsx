import React, { useEffect, useRef, useState } from 'react';
import { FormDialog } from '@/components/ui/form-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import type { InvestmentAssetDetails, InvestmentAssetEventType, InvestmentCompoundingFrequency, InvestmentEntry } from '@/types/financial';
import { encodeRealEstateDetails } from '@/lib/realEstateDetails';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { newClientId } from '@/lib/offlineQueue';
import { plainSaveError } from '@/lib/plainError';

interface InvestmentAssetSetupFormProps {
  open: boolean;
  onClose: () => void;
  onSelectMutualFund: () => void;
  existingInvestment?: InvestmentEntry | null;
  initialType?: InvestmentEntry['type'];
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
const unitForType = (type: string) => {
  if (type === 'Gold' || type === 'Silver') return 'g';
  if (type === 'Crypto') return 'coins';
  if (type === 'FD') return '₹ principal';
  if (type === 'Stocks') return 'shares';
  if (type === 'Real Estate') return 'units';
  return 'units';
};

export const InvestmentAssetSetupForm: React.FC<InvestmentAssetSetupFormProps> = ({
  open,
  onClose,
  onSelectMutualFund,
  existingInvestment = null,
  initialType = 'Stocks',
}) => {
  const { data, addInvestment, addInvestmentAssetDetails, addInvestmentAssetEvent, deleteInvestment } = useFinancial();
  const { toast } = useToast();
  const isLegacySetup = !!existingInvestment;
  const [type, setType] = useState<InvestmentEntry['type']>(initialType);
  const [name, setName] = useState('');
  const [customType, setCustomType] = useState('');
  const [date, setDate] = useState(today());
  const [unitLabel, setUnitLabel] = useState('shares');
  const [purity, setPurity] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [basis, setBasis] = useState('');
  const [currentValue, setCurrentValue] = useState('');
  const [fees, setFees] = useState('');
  const [priceMode, setPriceMode] = useState<'total' | 'perGram'>('total');
  const [totalAmount, setTotalAmount] = useState('');
  const [taxes, setTaxes] = useState('');
  const [annualRate, setAnnualRate] = useState('');
  const [frequency, setFrequency] = useState<InvestmentCompoundingFrequency>('quarterly');
  const [maturityDate, setMaturityDate] = useState('');
  const [notes, setNotes] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [propertyType, setPropertyType] = useState('Plot');
  const [propertyLocation, setPropertyLocation] = useState('');
  const [propertyArea, setPropertyArea] = useState('');
  const [propertyAreaUnit, setPropertyAreaUnit] = useState('Sq.ft');
  const [errorMessage, setErrorMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const category = existingInvestment?.type ?? type;
  const existingId = existingInvestment?.id ?? null;
  const existingType = existingInvestment?.type ?? null;
  const existingDetails = existingInvestment
    ? data.investmentAssetDetails.find(item => item.investment_id === existingInvestment.id)
    : undefined;
  const hasExistingDetails = existingDetails !== undefined;
  const existingUnitLabel = existingDetails?.unit_label ?? unitForType(existingType ?? initialType);
  const existingPurity = existingDetails?.purity ?? '';
  const existingName = existingInvestment?.name ?? '';
  const existingDate = existingInvestment?.date ?? today();
  const existingInvested = existingInvestment?.invested ?? 0;
  const existingCurrent = existingInvestment?.current ?? 0;
  const hasOpeningBalance = existingInvestment && data.investmentAssetEvents.some(
    event => event.investment_id === existingInvestment.id && event.event_type === 'opening',
  );
  const existingQuantity = existingInvestment
    ? data.investmentAssetEvents.filter(event => event.investment_id === existingInvestment.id)
      .reduce((sum, event) => sum + (event.event_type === 'sale' ? -Number(event.quantity || 0)
        : event.event_type === 'opening' || event.event_type === 'purchase' ? Number(event.quantity || 0) : 0), 0)
    : 0;

  useEffect(() => {
    if (!open) return;
    setType(existingType ?? initialType);
    setName(existingName);
    setDate(hasExistingDetails && hasOpeningBalance ? today() : existingDate);
    setUnitLabel(existingUnitLabel);
    setPurity(existingPurity);
    setQuantity(hasExistingDetails && hasOpeningBalance ? String(existingQuantity) : '');
    setUnitPrice('');
    setBasis(existingId ? String(existingInvested || 0) : '');
    setCurrentValue(existingId ? String(existingCurrent || 0) : '');
    setFees('');
    setTaxes('');
    setPriceMode('total');
    setTotalAmount('');
    setAnnualRate('');
    setFrequency('quarterly');
    setMaturityDate('');
    setNotes('');
    setAccountId(existingInvestment ? null : getDefaultAccountId(data.accounts));
    setPropertyType('Plot');
    setPropertyLocation('');
    setPropertyArea('');
    setPropertyAreaUnit('Sq.ft');
    setErrorMessage('');
  }, [open, initialType, existingId, existingType, existingName, existingDate, existingInvested, existingCurrent, hasExistingDetails, existingUnitLabel, existingPurity, hasOpeningBalance, existingQuantity]);

  const updateType = (newType: InvestmentEntry['type']) => {
    if (newType === 'Mutual Fund') {
      onSelectMutualFund();
      return;
    }
    setType(newType);
    setUnitLabel(unitForType(newType));
    setPurity('');
  };


  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const savingLockRef = useRef(false);
  // One save attempt = one created investment + stable operation ids.
  // A retry with the same values resumes it instead of creating a
  // duplicate empty investment / purchase; changed values first remove
  // the incomplete attempt. Cleanup is time-bounded so the Saving
  // button always resets even if the delete request hangs.
  const attemptRef = useRef<{
    snapshot: string;
    operationIds: Record<string, string>;
    createdInvestment?: InvestmentEntry;
    detailsCreated: boolean;
  } | null>(null);
  const cleanupRef = useRef<{ promise: Promise<boolean>; settled: boolean } | null>(null);
  const initialSnapshotRef = useRef('');
  const latestSnapshotRef = useRef('');
  const snapshot = JSON.stringify([type, name, customType, date, unitLabel, purity, quantity, unitPrice, basis, currentValue, fees, priceMode, totalAmount, taxes, annualRate, frequency, maturityDate, notes, accountId, propertyType, propertyLocation, propertyArea, propertyAreaUnit]);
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
    if (errorMessage) document.getElementById('asset-setup-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
    const enteredQuantity = category === 'Real Estate' && !isLegacySetup ? (propertyArea.trim() ? Number(propertyArea) : 1) : toNumber(quantity);
    const enteredBasis = toNumber(basis);
    const enteredCurrent = toNumber(currentValue);
    const enteredRate = annualRate.trim() === '' ? NaN : Number(annualRate);
    const enteredFees = fees.trim() === '' ? 0 : toNumber(fees);
    const enteredTaxes = taxes.trim() === '' ? 0 : toNumber(taxes);
    const enteredUnitPrice = toNumber(unitPrice);
    const isMetal = category === 'Gold' || category === 'Silver';
    const enteredTotal = toNumber(totalAmount);
    const metalUnitPrice = isMetal && priceMode === 'total' && enteredQuantity > 0
      ? (enteredTotal - enteredFees - enteredTaxes) / enteredQuantity
      : enteredUnitPrice;
    const effectiveUnitPrice = category === 'FD' ? 1 : category === 'Real Estate' && !isLegacySetup ? enteredUnitPrice / enteredQuantity : metalUnitPrice;
    if ((!isLegacySetup && !name.trim()) || !date || !unitLabel.trim()) {
      fail(!isLegacySetup && !name.trim() ? 'asset-name' : !date ? 'asset-date' : 'asset-unit', 'Enter the investment name, date, and unit.');
      return;
    }
    if (!isLegacySetup && category === 'Custom' && !customType.trim()) {
      fail('asset-custom-type', 'Enter the custom investment category.');
      return;
    }
    if (!Number.isFinite(enteredQuantity) || enteredQuantity <= 0) {
      fail(category === 'Real Estate' && !isLegacySetup ? 'property-area' : 'asset-quantity', 'Quantity or weight must be greater than zero.');
      return;
    }
    if (category === 'FD' && (!isLegacySetup || !hasOpeningBalance)) {
      if (!Number.isFinite(enteredRate) || enteredRate < 0 || !maturityDate || maturityDate < date) {
        fail(!Number.isFinite(enteredRate) || enteredRate < 0 ? 'fd-rate' : 'fd-maturity', 'Enter a valid annual interest rate and maturity date.');
        return;
      }
    }
    if (category === 'Gold' && !['24K', '22K', '18K', '14K'].includes(purity)) {
      fail('gold-purity', 'Select the actual gold purity.');
      return;
    }
    if (isLegacySetup) {
      if (!Number.isFinite(enteredBasis) || enteredBasis <= 0 || !Number.isFinite(enteredCurrent) || enteredCurrent < 0) {
        fail(!Number.isFinite(enteredBasis) || enteredBasis <= 0 ? 'asset-basis' : 'asset-current-value', 'Enter the opening cost basis and current value from your records.');
        return;
      }
    } else if (!Number.isFinite(enteredFees) || enteredFees < 0 || !Number.isFinite(enteredTaxes) || enteredTaxes < 0) {
      fail(!Number.isFinite(enteredFees) || enteredFees < 0 ? 'asset-fees' : 'asset-taxes', 'Making charges and GST must be valid amounts, or left blank.');
      return;
    } else if (isMetal && priceMode === 'total' && (!Number.isFinite(enteredTotal) || enteredTotal <= 0)) {
      fail('asset-total', 'Enter the total amount you paid (full bill amount).');
      return;
    } else if (isMetal && priceMode === 'total' && enteredFees + enteredTaxes >= enteredTotal) {
      fail('asset-fees', 'Making charges + GST cannot be more than the total amount paid.');
      return;
    } else if (!Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice <= 0) {
      fail('asset-unit-price', isMetal ? 'Enter the price per gram.' : 'Purchase price per unit must be greater than zero.');
      return;
    }
    const enteredPropertyArea = propertyArea.trim() === '' ? undefined : Number(propertyArea);
    if (category === 'Real Estate' && enteredPropertyArea !== undefined
      && (!Number.isFinite(enteredPropertyArea) || enteredPropertyArea <= 0)) {
      fail('property-area', 'Area must be greater than zero, or left blank.');
      return;
    }
    if (category === 'Silver' && purity.trim() !== '') {
      const purityValue = Number(purity);
      if (!Number.isFinite(purityValue) || purityValue <= 0 || purityValue > 1000) {
        fail('silver-purity', 'Silver purity must be between 1 and 1000, or left blank for an unclassified purity.');
        return;
      }
    }

    if (!isLegacySetup && !accountId) { fail('asset-account', 'Select Paid from account. Existing/old holding: use detailed tracking setup so today\'s balance is not reduced again.'); return; }
    if (savingLockRef.current) return;
    savingLockRef.current = true;
    setSaving(true);
    let createdInvestment: InvestmentEntry | undefined;
    // Remove an incomplete attempt, but never let a hanging delete keep
    // the button on "Saving…" forever. Returns true only when the row
    // is confirmed gone; while cleanup is still in flight a retry waits
    // instead of resuming a row that may be deleted underneath it.
    const rollbackAttempt = async (): Promise<boolean> => {
      const attempt = attemptRef.current;
      if (!attempt?.createdInvestment) { attemptRef.current = null; return true; }
      if (!cleanupRef.current) {
        const id = attempt.createdInvestment.id;
        const entry = { settled: false, promise: Promise.resolve(false) };
        entry.promise = deleteInvestment(id)
          .catch(() => false)
          .then(removed => { entry.settled = true; return removed; });
        cleanupRef.current = entry;
      }
      const entry = cleanupRef.current;
      const removed = await Promise.race([
        entry.promise,
        new Promise<boolean>(resolve => { window.setTimeout(() => resolve(false), 8000); }),
      ]);
      if (removed) { attemptRef.current = null; cleanupRef.current = null; }
      // Delete finished but failed: keep the attempt so a same-values
      // retry resumes it (no duplicate); only a still-running delete
      // blocks the retry.
      else if (entry.settled) cleanupRef.current = null;
      return removed;
    };
    try {
      // A previous attempt whose cleanup is still running: wait for it
      // (bounded) before touching anything, same or changed values.
      if (cleanupRef.current && !await rollbackAttempt()) {
        setErrorMessage('Previous attempt is still being cleaned up. Tap again in a moment — nothing will be duplicated.');
        return;
      }
      if (attemptRef.current && attemptRef.current.snapshot !== snapshot) {
        if (!await rollbackAttempt()) {
          setErrorMessage('Previous attempt could not be cleaned up yet. Tap again in a moment — nothing will be duplicated.');
          return;
        }
      }
      if (!attemptRef.current) {
        attemptRef.current = { snapshot, operationIds: {}, detailsCreated: false };
      }
      const attempt = attemptRef.current;
      const operationIdFor = (kind: string) => attempt.operationIds[kind] ??= newClientId();
      createdInvestment = attempt.createdInvestment;
      if (!existingInvestment && !createdInvestment) {
        createdInvestment = await addInvestment({
          type,
          name: name.trim(),
          initial_invested: 0,
          invested: 0,
          current: 0,
          date,
          notes: category === 'Real Estate'
            ? encodeRealEstateDetails(notes, {
                propertyType,
                location: propertyLocation.trim() || undefined,
                area: enteredPropertyArea,
                areaUnit: enteredPropertyArea ? propertyAreaUnit : undefined,
              })
            : notes.trim(),
          customType: type === 'Custom' ? customType.trim() : undefined,
          linked_note_id: null,
        }, false);
        if (!createdInvestment) throw new Error('Investment could not be created.');
        attempt.createdInvestment = createdInvestment;
      }

      const investmentId = existingInvestment?.id ?? createdInvestment?.id;
      if (!investmentId) throw new Error('Investment could not be created.');
      const details: Omit<InvestmentAssetDetails, 'user_id'> = {
        investment_id: investmentId,
        unit_label: category === 'Gold' || category === 'Silver' ? 'g' : category === 'Real Estate' ? (propertyArea.trim() ? propertyAreaUnit : 'property') : category === 'Custom' ? unitLabel.trim() : unitForType(category),
        purity: purity.trim() || null,
        is_legacy_tracking: isLegacySetup,
      };
      if (!existingDetails && !attempt.detailsCreated) {
        if (!await addInvestmentAssetDetails(details)) {
          if (createdInvestment && !await rollbackAttempt()) {
            setErrorMessage('Save did not finish. Tap again to retry — it will not create a duplicate.');
          }
          return;
        }
        attempt.detailsCreated = true;
      }

      const common = {
        investment_id: investmentId,
        date,
        fees: 0,
        taxes: 0,
        annual_interest_rate: category === 'FD' ? enteredRate : null,
        compounding_frequency: category === 'FD' ? frequency : null,
        maturity_date: category === 'FD' ? maturityDate : null,
        notes: notes.trim() || null,
        account_id: isLegacySetup ? null : accountId,
      } as const;
      if (isLegacySetup) {
        if (!hasOpeningBalance) {
          const openingSaved = await addInvestmentAssetEvent({
            ...common,
            event_type: 'opening' as InvestmentAssetEventType,
            quantity: enteredQuantity,
            unit_price: enteredBasis / enteredQuantity,
            total_value: enteredBasis,
          }, operationIdFor('opening'));
          if (!openingSaved) return;
        }
        const valuationSaved = await addInvestmentAssetEvent({
          ...common,
          event_type: 'valuation',
          quantity: null,
          unit_price: enteredCurrent / enteredQuantity,
          total_value: null,
          annual_interest_rate: null,
          compounding_frequency: null,
          maturity_date: null,
        }, operationIdFor('valuation'));
        if (!valuationSaved) return;
      } else {
        const purchaseSaved = await addInvestmentAssetEvent({
          ...common,
          event_type: 'purchase',
          quantity: enteredQuantity,
          unit_price: effectiveUnitPrice,
          total_value: null,
          fees: enteredFees,
          taxes: enteredTaxes,
        }, operationIdFor('purchase'));
        if (!purchaseSaved) {
          if (createdInvestment && !await rollbackAttempt()) {
            setErrorMessage('Save did not finish. Tap again to retry — it will not create a duplicate.');
          }
          return;
        }
      }

      toast({
        title: isLegacySetup ? 'Detailed tracking enabled' : 'Investment added',
        description: isLegacySetup
          ? 'Your existing balances and transaction history were preserved.'
          : `${name.trim()} is now tracked with purchase, fees, and valuation details.`,
      });
      attemptRef.current = null;
      cleanupRef.current = null;
      onClose();
    } catch (error) {
      if (createdInvestment) await rollbackAttempt();
      setErrorMessage(plainSaveError(error, 'Could not save this investment. Please try again.'));
      console.error('Investment setup failed:', error);
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={isLegacySetup ? `Set up tracking · ${existingInvestment.name}` : 'Add detailed investment'}
      description={isLegacySetup
        ? 'Enter the actual opening quantity, cost basis, and current value from your records. Existing history is not removed.'
        : 'Record the actual purchase terms. Market prices are never fetched or estimated.'}
      onSubmit={submit}
      saveLabel={isLegacySetup ? 'Save opening balance' : 'Add investment'}
      saveClassName="bg-investment text-white"
      saving={saving}
      dirty={isDirty}
      size="md"
    >
      <div className="space-y-4" onChangeCapture={clearFieldError}>
          {!isLegacySetup && <>
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-type">Category</Label>
              <Select value={type} onValueChange={value => updateType(value as InvestmentEntry['type'])}>
                <SelectTrigger id="asset-type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Mutual Fund">Mutual Fund</SelectItem>
                  <SelectItem value="Stocks">Stocks</SelectItem>
                  <SelectItem value="Gold">Gold</SelectItem>
                  <SelectItem value="Silver">Silver</SelectItem>
                  <SelectItem value="Crypto">Cryptocurrency</SelectItem>
                  <SelectItem value="Real Estate">Real Estate</SelectItem>
                  <SelectItem value="FD">Fixed Deposit</SelectItem>
                  <SelectItem value="Custom">Custom Investment</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-name">Investment name</Label>
              <Input id="asset-name" value={name} onChange={event => setName(event.target.value)} placeholder={category === 'Gold' ? 'e.g. Gold chain, Gold coin' : category === 'Silver' ? 'e.g. Silver coin, Silver anklet' : category === 'Real Estate' ? 'e.g. Chennai flat or village land' : 'e.g. ACME shares'} maxLength={120} />
              {fieldError('asset-name')}
            </div>
            {type === 'Real Estate' && <>
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
                <div className="min-w-0 max-w-full space-y-2">
                  <Label htmlFor="property-type">Property type</Label>
                  <Select value={propertyType} onValueChange={setPropertyType}>
                    <SelectTrigger id="property-type" className="h-12 text-base"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Plot">Plot</SelectItem>
                      <SelectItem value="Flat">Flat</SelectItem>
                      <SelectItem value="House">House</SelectItem>
                      <SelectItem value="Commercial">Commercial</SelectItem>
                      <SelectItem value="Agricultural land">Agricultural land</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="min-w-0 max-w-full space-y-2">
                  <Label htmlFor="property-location">Location (optional)</Label>
                  <Input id="property-location" className="h-12 text-base" value={propertyLocation} onChange={event => setPropertyLocation(event.target.value)} placeholder="e.g. Madurai" maxLength={80} />
                </div>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-3">
                <div className="min-w-0 max-w-full space-y-2">
                  <Label htmlFor="property-area">Area (optional)</Label>
                  <Input id="property-area" className="h-12 text-base" type="number" min="0.0001" step="any" inputMode="decimal" value={propertyArea} onChange={event => setPropertyArea(event.target.value)} placeholder="e.g. 2.5" />
                  {fieldError('property-area')}
                </div>
                <div className="min-w-0 max-w-full space-y-2">
                  <Label htmlFor="property-area-unit">Unit</Label>
                  <Select value={propertyAreaUnit} onValueChange={setPropertyAreaUnit}>
                    <SelectTrigger id="property-area-unit" className="h-12 text-base"><SelectValue /></SelectTrigger>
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
              </div>
            </>}
            {type === 'Custom' && <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-custom-type">Custom category label</Label>
              <Input id="asset-custom-type" value={customType} onChange={event => setCustomType(event.target.value)} placeholder="e.g. Private equity" maxLength={60} />
              {fieldError('asset-custom-type')}
            </div>}
          </>}

          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-date">{isLegacySetup ? 'Opening balance date' : 'Purchase date'}</Label>
              <Input id="asset-date" type="date" max={today()} value={date} onChange={event => setDate(event.target.value)} />
              {fieldError('asset-date')}
            </div>
            {category === 'Custom' && <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-unit">Quantity unit</Label>
              <Input id="asset-unit" value={unitLabel} onChange={event => setUnitLabel(event.target.value)} maxLength={40} />
              {fieldError('asset-unit')}
            </div>}
          </div>

          {category === 'Gold' && <div className="min-w-0 max-w-full space-y-2">
            <Label htmlFor="gold-purity">Gold purity</Label>
            <Select value={purity} onValueChange={setPurity}>
              <SelectTrigger id="gold-purity"><SelectValue placeholder="Select purity" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="24K">24K</SelectItem>
                <SelectItem value="22K">22K</SelectItem>
                <SelectItem value="18K">18K</SelectItem>
                <SelectItem value="14K">14K</SelectItem>
              </SelectContent>
            </Select>
            {fieldError('gold-purity')}
          </div>}
          {category === 'Silver' && <div className="min-w-0 max-w-full space-y-2">
            <Label htmlFor="silver-purity">Silver purity (optional)</Label>
            <Input id="silver-purity" value={purity} onChange={event => setPurity(event.target.value)} placeholder="999, 925, or another purity" inputMode="decimal" />
            {fieldError('silver-purity')}
          </div>}

          {(category === 'Gold' || category === 'Silver') && !isLegacySetup ? <>
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-quantity">Weight (grams)</Label>
              <Input id="asset-quantity" className="h-12 text-base" type="number" min="0.001" step="any" inputMode="decimal" placeholder={category === 'Gold' ? 'e.g. 8' : 'e.g. 100'} value={quantity} onChange={event => setQuantity(event.target.value)} />
              {fieldError('asset-quantity')}
              <p className="text-xs text-muted-foreground">Weight printed on your bill. 1 sovereign / 1 pavan = 8 grams.</p>
            </div>
            <div className="grid min-w-0 grid-cols-[repeat(2,minmax(0,1fr))] gap-2" role="group" aria-label="How do you want to enter the price?">
              <Button type="button" variant={priceMode === 'total' ? 'default' : 'outline'} className="h-11" aria-pressed={priceMode === 'total'} onClick={() => setPriceMode('total')}>Total bill amount</Button>
              <Button type="button" variant={priceMode === 'perGram' ? 'default' : 'outline'} className="h-11" aria-pressed={priceMode === 'perGram'} onClick={() => setPriceMode('perGram')}>Price per gram</Button>
            </div>
            {priceMode === 'total' ? <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-total">Total amount paid (₹)</Label>
              <Input id="asset-total" className="h-12 text-base" type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="e.g. 65000" value={totalAmount} onChange={event => setTotalAmount(event.target.value)} />
              {fieldError('asset-total')}
              <p className="text-xs text-muted-foreground">Full amount on your bill — including making charges and GST. We calculate the per-gram rate for you.</p>
            </div> : <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-unit-price">{category} rate per gram (₹/g)</Label>
              <Input id="asset-unit-price" className="h-12 text-base" type="number" min="0.01" step="any" inputMode="decimal" placeholder={category === 'Gold' ? 'e.g. 7500' : 'e.g. 95'} value={unitPrice} onChange={event => setUnitPrice(event.target.value)} />
              {fieldError('asset-unit-price')}
              <p className="text-xs text-muted-foreground">Rate for 1 gram on the day you bought it (shown on your bill).</p>
            </div>}
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
              <div className="min-w-0 max-w-full space-y-2">
                <Label htmlFor="asset-fees">Making charges (₹) — optional</Label>
                <Input id="asset-fees" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="Leave blank if not known" value={fees} onChange={event => setFees(event.target.value)} />
                {fieldError('asset-fees')}
              </div>
              <div className="min-w-0 max-w-full space-y-2">
                <Label htmlFor="asset-taxes">GST / tax (₹) — optional</Label>
                <Input id="asset-taxes" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="Leave blank if not known" value={taxes} onChange={event => setTaxes(event.target.value)} />
                {fieldError('asset-taxes')}
              </div>
            </div>
            {(() => {
              const weight = Number(quantity) || 0;
              const charges = (Number(fees) || 0) + (Number(taxes) || 0);
              const total = priceMode === 'total' ? (Number(totalAmount) || 0) : weight * (Number(unitPrice) || 0) + charges;
              if (!(weight > 0 && total > 0)) return null;
              return <div className="rounded-xl bg-muted/60 p-3 text-sm" role="status">
                <p className="font-medium text-foreground">Total invested: ₹{total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{weight} g · effective ₹{(total / weight).toLocaleString('en-IN', { maximumFractionDigits: 2 })} per gram including charges</p>
              </div>;
            })()}
          </> : <>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            {category !== 'Real Estate' && <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-quantity">{isLegacySetup ? 'Opening quantity' : category === 'FD' ? 'Deposit amount (₹)' : category === 'Crypto' ? 'How many coins?' : category === 'Stocks' ? 'How many shares?' : 'Quantity'}</Label>
              <Input id="asset-quantity" className="h-12 text-base" type="number" min="0.00000001" step="any" inputMode="decimal" placeholder={category === 'FD' ? 'e.g. 100000' : category === 'Crypto' ? 'e.g. 0.05' : category === 'Stocks' ? 'e.g. 10' : undefined} value={quantity} onChange={event => setQuantity(event.target.value)} />
              {fieldError('asset-quantity')}
              {category === 'Crypto' && <p className="text-xs text-muted-foreground">Fraction is fine — e.g. 0.05 Bitcoin.</p>}
            </div>}
            {isLegacySetup ? <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-basis">Opening cost basis (₹)</Label>
              <Input id="asset-basis" type="number" inputMode="decimal" min="0.01" step="0.01" value={basis} onChange={event => setBasis(event.target.value)} />
              {fieldError('asset-basis')}
            </div> : category !== 'FD' && <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-unit-price">{category === 'Real Estate' ? 'Property price (₹)' : category === 'Crypto' ? 'Price per coin when you bought (₹)' : category === 'Stocks' ? 'Price per share when you bought (₹)' : 'Price per unit (₹)'}</Label>
              <Input id="asset-unit-price" className="h-12 text-base" type="number" min="0.01" step="any" inputMode="decimal" placeholder={category === 'Real Estate' ? 'e.g. 5000000' : undefined} value={unitPrice} onChange={event => setUnitPrice(event.target.value)} />
              {fieldError('asset-unit-price')}
              {category === 'Real Estate' && <p className="text-xs text-muted-foreground">Full price of the property. Registration charges can go below.</p>}
            </div>}
          </div>
          {isLegacySetup ? <div className="min-w-0 max-w-full space-y-2">
            <Label htmlFor="asset-current-value">Current value (₹)</Label>
            <Input id="asset-current-value" type="number" inputMode="decimal" min="0" step="0.01" value={currentValue} onChange={event => setCurrentValue(event.target.value)} />
            {fieldError('asset-current-value')}
          </div> : category !== 'FD' && <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-fees">{category === 'Real Estate' ? 'Registration / stamp duty (₹) — optional' : category === 'Crypto' ? 'Exchange fees (₹) — optional' : 'Brokerage / charges (₹) — optional'}</Label>
              <Input id="asset-fees" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="Leave blank if none" value={fees} onChange={event => setFees(event.target.value)} />
              {fieldError('asset-fees')}
            </div>
            {category !== 'Real Estate' && <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="asset-taxes">Taxes paid (₹) — optional</Label>
              <Input id="asset-taxes" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="Leave blank if none" value={taxes} onChange={event => setTaxes(event.target.value)} />
              {fieldError('asset-taxes')}
            </div>}
          </div>}
          {!isLegacySetup && (() => {
            const qty = category === 'Real Estate' ? 1 : Number(quantity) || 0; // unitPrice holds full property price
            const total = category === 'FD' ? qty : qty * (Number(unitPrice) || 0) + (Number(fees) || 0) + (Number(taxes) || 0);
            if (!(total > 0)) return null;
            return <div className="rounded-xl bg-muted/60 p-3 text-sm" role="status">
              <p className="font-medium text-foreground">Total invested: ₹{total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</p>
              {category === 'FD' && Number(annualRate) > 0 && <p className="mt-0.5 text-xs text-muted-foreground">At {annualRate}% interest, about ₹{(total * Number(annualRate) / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })} interest per year before tax.</p>}
            </div>;
          })()}
          </>}

          {category === 'FD' && <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="fd-rate">Interest rate per year (%)</Label>
              <Input id="fd-rate" type="number" inputMode="decimal" min="0" step="0.001" value={annualRate} onChange={event => setAnnualRate(event.target.value)} placeholder="e.g. 7.1" />
              {fieldError('fd-rate')}
            </div>
            <div className="min-w-0 max-w-full space-y-2">
              <Label htmlFor="fd-frequency">Interest calculated</Label>
              <Select value={frequency} onValueChange={value => setFrequency(value as InvestmentCompoundingFrequency)}>
                <SelectTrigger id="fd-frequency"><SelectValue /></SelectTrigger>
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
              <Label htmlFor="fd-maturity">Maturity date</Label>
              <Input id="fd-maturity" type="date" min={date} value={maturityDate} onChange={event => setMaturityDate(event.target.value)} />
              {fieldError('fd-maturity')}
            </div>
          </div>}

          {!isLegacySetup && <div className="min-w-0 max-w-full space-y-2">
            {!isLegacySetup && <AccountPicker id="asset-account" accounts={data.accounts} value={accountId} onChange={setAccountId} label="Paid from account (required)" required showWhenEmpty />}
            <Label htmlFor="asset-notes">Notes (optional)</Label>
            <Textarea id="asset-notes" value={notes} onChange={event => setNotes(event.target.value)} maxLength={500} />
          </div>}
          {isLegacySetup && hasOpeningBalance && <p className="text-sm text-muted-foreground">An opening balance is already recorded. Save will add a new manual valuation only.</p>}
          {errorMessage && <p id="asset-setup-error" role="alert" className="text-sm text-destructive">{errorMessage}</p>}
      </div>
    </FormDialog>
  );
};
