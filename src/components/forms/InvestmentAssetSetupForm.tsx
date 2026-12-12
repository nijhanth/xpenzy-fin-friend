import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import type { InvestmentAssetDetails, InvestmentAssetEventType, InvestmentCompoundingFrequency, InvestmentEntry } from '@/types/financial';

interface InvestmentAssetSetupFormProps {
  open: boolean;
  onClose: () => void;
  onSelectMutualFund: () => void;
  existingInvestment?: InvestmentEntry | null;
  initialType?: InvestmentEntry['type'];
}

const today = () => new Date().toISOString().slice(0, 10);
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
  const [fees, setFees] = useState('0');
  const [taxes, setTaxes] = useState('0');
  const [annualRate, setAnnualRate] = useState('');
  const [frequency, setFrequency] = useState<InvestmentCompoundingFrequency>('quarterly');
  const [maturityDate, setMaturityDate] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const category = existingInvestment?.type ?? type;
  const existingId = existingInvestment?.id ?? null;
  const existingType = existingInvestment?.type ?? null;
  const existingDetails = existingInvestment
    ? data.investmentAssetDetails.find(item => item.investment_id === existingInvestment.id)
    : undefined;
  const hasExistingDetails = existingDetails !== undefined;
  const existingUnitLabel = existingDetails?.unit_label ?? unitForType(existingType ?? 'Stocks');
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
    setFees('0');
    setTaxes('0');
    setAnnualRate('');
    setFrequency('quarterly');
    setMaturityDate('');
    setNotes('');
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

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage('');
    const enteredQuantity = toNumber(quantity);
    const enteredBasis = toNumber(basis);
    const enteredCurrent = toNumber(currentValue);
    const enteredRate = annualRate.trim() === '' ? NaN : Number(annualRate);
    const enteredFees = toNumber(fees);
    const enteredTaxes = toNumber(taxes);
    const enteredUnitPrice = toNumber(unitPrice);
    const effectiveUnitPrice = category === 'FD' ? 1 : enteredUnitPrice;
    if ((!isLegacySetup && !name.trim()) || !date || !unitLabel.trim()) {
      setErrorMessage('Enter the investment name, date, and unit.');
      return;
    }
    if (!isLegacySetup && category === 'Custom' && !customType.trim()) {
      setErrorMessage('Enter the custom investment category.');
      return;
    }
    if (!Number.isFinite(enteredQuantity) || enteredQuantity <= 0) {
      setErrorMessage('Quantity or weight must be greater than zero.');
      return;
    }
    if (category === 'FD' && (!isLegacySetup || !hasOpeningBalance)) {
      if (!Number.isFinite(enteredRate) || enteredRate < 0 || !maturityDate || maturityDate < date) {
        setErrorMessage('Enter a valid annual interest rate and maturity date.');
        return;
      }
    }
    if (category === 'Gold' && !['24K', '22K', '18K', '14K'].includes(purity)) {
      setErrorMessage('Select the actual gold purity.');
      return;
    }
    if (isLegacySetup) {
      if (!Number.isFinite(enteredBasis) || enteredBasis <= 0 || !Number.isFinite(enteredCurrent) || enteredCurrent < 0) {
        setErrorMessage('Enter the opening cost basis and current value from your records.');
        return;
      }
    } else if (!Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice <= 0) {
      setErrorMessage('Purchase price per unit must be greater than zero.');
      return;
    } else if (!Number.isFinite(enteredFees) || enteredFees < 0 || !Number.isFinite(enteredTaxes) || enteredTaxes < 0) {
      setErrorMessage('Fees and taxes must be valid non-negative amounts.');
      return;
    }
    if (category === 'Silver' && purity.trim() !== '') {
      const purityValue = Number(purity);
      if (!Number.isFinite(purityValue) || purityValue <= 0 || purityValue > 1000) {
        setErrorMessage('Silver purity must be between 1 and 1000, or left blank for an unclassified purity.');
        return;
      }
    }

    setSaving(true);
    let createdInvestment: InvestmentEntry | undefined;
    try {
      if (!existingInvestment) {
        createdInvestment = await addInvestment({
          type,
          name: name.trim(),
          initial_invested: 0,
          invested: 0,
          current: 0,
          date,
          notes: notes.trim(),
          customType: type === 'Custom' ? customType.trim() : undefined,
          linked_note_id: null,
        }, false);
        if (!createdInvestment) throw new Error('Investment could not be created.');
      }

      const investmentId = existingInvestment?.id ?? createdInvestment?.id;
      if (!investmentId) throw new Error('Investment could not be created.');
      const details: Omit<InvestmentAssetDetails, 'user_id'> = {
        investment_id: investmentId,
        unit_label: unitLabel.trim(),
        purity: purity.trim() || null,
        is_legacy_tracking: isLegacySetup,
      };
      if (!existingDetails && !await addInvestmentAssetDetails(details)) {
        if (createdInvestment) await deleteInvestment(createdInvestment.id);
        return;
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
      } as const;
      if (isLegacySetup) {
        if (!hasOpeningBalance) {
          const openingSaved = await addInvestmentAssetEvent({
            ...common,
            event_type: 'opening' as InvestmentAssetEventType,
            quantity: enteredQuantity,
            unit_price: enteredBasis / enteredQuantity,
            total_value: enteredBasis,
          });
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
        });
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
        });
        if (!purchaseSaved) {
          if (createdInvestment) await deleteInvestment(createdInvestment.id);
          return;
        }
      }

      toast({
        title: isLegacySetup ? 'Detailed tracking enabled' : 'Investment added',
        description: isLegacySetup
          ? 'Your existing balances and transaction history were preserved.'
          : `${name.trim()} is now tracked with purchase, fees, and valuation details.`,
      });
      onClose();
    } catch (error) {
      if (createdInvestment) await deleteInvestment(createdInvestment.id);
      const message = error instanceof Error ? error.message : 'Could not save this investment.';
      setErrorMessage(message);
      console.error('Investment setup failed:', error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen && !saving) onClose(); }}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="shrink-0 px-5 pt-5">
          <DialogTitle>{isLegacySetup ? `Set up tracking · ${existingInvestment.name}` : 'Add detailed investment'}</DialogTitle>
          <p className="text-sm text-muted-foreground">
            {isLegacySetup
              ? 'Enter the actual opening quantity, cost basis, and current value from your records. Existing history is not removed.'
              : 'Record the actual purchase terms. Market prices are never fetched or estimated.'}
          </p>
        </DialogHeader>
        <form onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!isLegacySetup && <>
            <div className="space-y-2">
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
            <div className="space-y-2">
              <Label htmlFor="asset-name">Investment name</Label>
              <Input id="asset-name" value={name} onChange={event => setName(event.target.value)} placeholder="e.g. ACME shares or home property" maxLength={120} />
            </div>
            {type === 'Custom' && <div className="space-y-2">
              <Label htmlFor="asset-custom-type">Custom category label</Label>
              <Input id="asset-custom-type" value={customType} onChange={event => setCustomType(event.target.value)} placeholder="e.g. Private equity" maxLength={60} />
            </div>}
          </>}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="asset-date">{isLegacySetup ? 'Opening balance date' : 'Purchase date'}</Label>
              <Input id="asset-date" type="date" max={today()} value={date} onChange={event => setDate(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="asset-unit">{category === 'Gold' || category === 'Silver' ? 'Weight unit' : 'Quantity unit'}</Label>
              <Input id="asset-unit" value={unitLabel} onChange={event => setUnitLabel(event.target.value)} maxLength={40} />
            </div>
          </div>

          {category === 'Gold' && <div className="space-y-2">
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
          </div>}
          {category === 'Silver' && <div className="space-y-2">
            <Label htmlFor="silver-purity">Silver purity (optional)</Label>
            <Input id="silver-purity" value={purity} onChange={event => setPurity(event.target.value)} placeholder="999, 925, or another purity" inputMode="decimal" />
          </div>}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="asset-quantity">{isLegacySetup ? 'Opening quantity' : category === 'Gold' || category === 'Silver' ? 'Weight' : category === 'FD' ? 'Principal (₹)' : 'Quantity'}</Label>
              <Input id="asset-quantity" type="number" min="0.00000001" step="any" value={quantity} onChange={event => setQuantity(event.target.value)} />
            </div>
            {isLegacySetup ? <div className="space-y-2">
              <Label htmlFor="asset-basis">Opening cost basis (₹)</Label>
              <Input id="asset-basis" type="number" min="0.01" step="0.01" value={basis} onChange={event => setBasis(event.target.value)} />
            </div> : <div className="space-y-2">
              <Label htmlFor="asset-unit-price">{category === 'FD' ? 'Principal per rupee (₹)' : 'Purchase price per unit (₹)'}</Label>
              <Input id="asset-unit-price" type="number" min="0.01" step="any" value={category === 'FD' ? '1' : unitPrice} onChange={event => setUnitPrice(event.target.value)} disabled={category === 'FD'} />
            </div>}
          </div>

          {isLegacySetup ? <div className="space-y-2">
            <Label htmlFor="asset-current-value">Current value (₹)</Label>
            <Input id="asset-current-value" type="number" min="0" step="0.01" value={currentValue} onChange={event => setCurrentValue(event.target.value)} />
          </div> : <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="asset-fees">Purchase fees / charges (₹)</Label>
              <Input id="asset-fees" type="number" min="0" step="0.01" value={fees} onChange={event => setFees(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="asset-taxes">Purchase taxes (₹)</Label>
              <Input id="asset-taxes" type="number" min="0" step="0.01" value={taxes} onChange={event => setTaxes(event.target.value)} />
            </div>
          </div>}

          {category === 'FD' && <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="fd-rate">Annual interest rate (%)</Label>
              <Input id="fd-rate" type="number" min="0" step="0.001" value={annualRate} onChange={event => setAnnualRate(event.target.value)} placeholder="Enter the bank's rate" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="fd-frequency">Compounding frequency</Label>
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
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="fd-maturity">Maturity date</Label>
              <Input id="fd-maturity" type="date" min={date} value={maturityDate} onChange={event => setMaturityDate(event.target.value)} />
            </div>
          </div>}

          {!isLegacySetup && <div className="space-y-2">
            <Label htmlFor="asset-notes">Notes (optional)</Label>
            <Textarea id="asset-notes" value={notes} onChange={event => setNotes(event.target.value)} maxLength={500} />
          </div>}
          {isLegacySetup && hasOpeningBalance && <p className="text-sm text-muted-foreground">An opening balance is already recorded. Save will add a new manual valuation only.</p>}
          {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
          <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border/70 bg-background/95 py-3">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" className="bg-investment text-white" disabled={saving}>{saving ? 'Saving…' : isLegacySetup ? 'Save opening balance' : 'Add investment'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
