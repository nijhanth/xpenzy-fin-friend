import React, { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useFinancial } from '@/contexts/FinancialContext';
import { calculateInvestmentAssetMetrics } from '@/lib/investmentCalculations';
import type { InvestmentAssetEventType, InvestmentCompoundingFrequency, InvestmentEntry } from '@/types/financial';

type EditableEventType = 'purchase' | 'sale' | 'valuation';

interface InvestmentAssetEventFormProps {
  open: boolean;
  onClose: () => void;
  investment: InvestmentEntry;
  eventType: EditableEventType;
}

const today = () => new Date().toISOString().slice(0, 10);
const toNumber = (value: string) => value.trim() === '' ? NaN : Number(value);
const titles: Record<EditableEventType, string> = {
  purchase: 'Add purchase',
  sale: 'Record sale or withdrawal',
  valuation: 'Update manual valuation',
};

export const InvestmentAssetEventForm: React.FC<InvestmentAssetEventFormProps> = ({
  open,
  onClose,
  investment,
  eventType,
}) => {
  const { data, addInvestmentAssetEvent } = useFinancial();
  const details = data.investmentAssetDetails.find(item => item.investment_id === investment.id);
  const events = useMemo(
    () => data.investmentAssetEvents.filter(item => item.investment_id === investment.id),
    [data.investmentAssetEvents, investment.id],
  );
  const metrics = details ? calculateInvestmentAssetMetrics(investment, details, events) : null;
  const isFd = investment.type === 'FD';
  const [date, setDate] = useState(today());
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [fees, setFees] = useState('0');
  const [taxes, setTaxes] = useState('0');
  const [annualRate, setAnnualRate] = useState('');
  const [frequency, setFrequency] = useState<InvestmentCompoundingFrequency>('quarterly');
  const [maturityDate, setMaturityDate] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDate(today());
    setQuantity('');
    setUnitPrice(eventType === 'sale' && metrics?.currentUnitPrice !== null && metrics?.currentUnitPrice !== undefined
      ? String(metrics.currentUnitPrice)
      : '');
    setFees('0');
    setTaxes('0');
    setAnnualRate('');
    setFrequency('quarterly');
    setMaturityDate('');
    setNotes('');
    setErrorMessage('');
  }, [open, eventType, investment.id, metrics?.currentUnitPrice]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage('');
    if (!details || !metrics) {
      setErrorMessage('Detailed investment data is unavailable. Refresh and try again.');
      return;
    }

    const enteredQuantity = toNumber(quantity);
    const enteredUnitPrice = toNumber(unitPrice);
    const enteredFees = toNumber(fees);
    const enteredTaxes = toNumber(taxes);
    const enteredRate = annualRate.trim() === '' ? NaN : Number(annualRate);
    const effectiveUnitPrice = isFd && eventType === 'purchase' ? 1 : enteredUnitPrice;
    if (!date || date < investment.date || date > today()) {
      setErrorMessage('Choose a transaction date on or after the investment start date and not in the future.');
      return;
    }
    if (eventType === 'valuation') {
      if (!Number.isFinite(enteredUnitPrice) || enteredUnitPrice < 0) {
        setErrorMessage('Enter the actual market price or current value per unit.');
        return;
      }
    } else {
      if (!Number.isFinite(enteredQuantity) || enteredQuantity <= 0) {
        setErrorMessage('Quantity or weight must be greater than zero.');
        return;
      }
      if (eventType === 'sale' && enteredQuantity > metrics.remainingQuantity + 1e-8) {
        setErrorMessage(`You can sell or withdraw up to ${metrics.remainingQuantity} ${details.unit_label}.`);
        return;
      }
      if (!Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice < 0
        || !Number.isFinite(enteredFees) || enteredFees < 0
        || !Number.isFinite(enteredTaxes) || enteredTaxes < 0) {
        setErrorMessage('Enter a valid unit price, fees, and taxes.');
        return;
      }
      if (eventType === 'purchase' && effectiveUnitPrice <= 0) {
        setErrorMessage('Purchase price per unit must be greater than zero.');
        return;
      }
      if (eventType === 'purchase' && isFd
        && (!Number.isFinite(enteredRate) || enteredRate < 0 || !maturityDate || maturityDate < date)) {
        setErrorMessage('Enter a valid FD interest rate and maturity date.');
        return;
      }
    }

    const type: InvestmentAssetEventType = eventType;
    setSaving(true);
    try {
      const saved = await addInvestmentAssetEvent({
        investment_id: investment.id,
        event_type: type,
        date,
        quantity: eventType === 'valuation' ? null : enteredQuantity,
        unit_price: eventType === 'valuation' || eventType === 'sale' ? enteredUnitPrice : effectiveUnitPrice,
        total_value: null,
        fees: eventType === 'valuation' ? 0 : enteredFees,
        taxes: eventType === 'valuation' ? 0 : enteredTaxes,
        annual_interest_rate: eventType === 'purchase' && isFd ? enteredRate : null,
        compounding_frequency: eventType === 'purchase' && isFd ? frequency : null,
        maturity_date: eventType === 'purchase' && isFd ? maturityDate : null,
        notes: notes.trim() || null,
      });
      if (saved) onClose();
      else setErrorMessage('The transaction was not saved. Review the investment access and try again.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save this transaction.');
    } finally {
      setSaving(false);
    }
  };

  const isValuation = eventType === 'valuation';
  return (
    <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen && !saving) onClose(); }}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="shrink-0 px-5 pt-5">
          <DialogTitle>{titles[eventType]} · {investment.name}</DialogTitle>
          <p className="text-sm text-muted-foreground">
            {isValuation
              ? 'Enter a real market price or value and its effective date. No prices are estimated.'
              : `Available: ${metrics?.remainingQuantity ?? 0} ${details?.unit_label ?? 'units'}. Fees and taxes use amounts you enter.`}
          </p>
        </DialogHeader>
        <form onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="asset-event-date">{isValuation ? 'Valuation date' : eventType === 'sale' ? 'Sale / withdrawal date' : 'Purchase date'}</Label>
              <Input id="asset-event-date" type="date" min={investment.date} max={today()} value={date} onChange={event => setDate(event.target.value)} />
            </div>
            {!isValuation && <div className="space-y-2">
              <Label htmlFor="asset-event-quantity">{isFd ? 'Principal amount (₹)' : details?.unit_label ?? 'Quantity'}</Label>
              <Input id="asset-event-quantity" type="number" min="0.00000001" step="any" value={quantity} onChange={event => setQuantity(event.target.value)} />
            </div>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="asset-event-price">
              {isValuation
                ? isFd ? 'Current value per ₹1 principal' : `Current market price per ${details?.unit_label ?? 'unit'} (₹)`
                : isFd && eventType === 'purchase'
                  ? 'Purchase price per ₹1 principal'
                  : isFd ? 'Proceeds per ₹1 principal' : eventType === 'sale' ? 'Sale price per unit (₹)' : 'Purchase price per unit (₹)'}
            </Label>
            <Input
              id="asset-event-price"
              type="number"
              min="0"
              step="any"
              value={isFd && eventType === 'purchase' ? '1' : unitPrice}
              onChange={event => setUnitPrice(event.target.value)}
              disabled={isFd && eventType === 'purchase'}
            />
          </div>
          {!isValuation && <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="asset-event-fees">{eventType === 'sale' ? 'Sale fees / charges (₹)' : 'Purchase fees / charges (₹)'}</Label>
              <Input id="asset-event-fees" type="number" min="0" step="0.01" value={fees} onChange={event => setFees(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="asset-event-taxes">{eventType === 'sale' ? 'Sale taxes (₹)' : 'Purchase taxes (₹)'}</Label>
              <Input id="asset-event-taxes" type="number" min="0" step="0.01" value={taxes} onChange={event => setTaxes(event.target.value)} />
            </div>
          </div>}
          {isFd && eventType === 'purchase' && <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="asset-event-rate">Annual interest rate (%)</Label>
              <Input id="asset-event-rate" type="number" min="0" step="0.001" value={annualRate} onChange={event => setAnnualRate(event.target.value)} />
            </div>
            <div className="space-y-2">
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
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="asset-event-maturity">Maturity date</Label>
              <Input id="asset-event-maturity" type="date" min={date} value={maturityDate} onChange={event => setMaturityDate(event.target.value)} />
            </div>
          </div>}
          <div className="space-y-2">
            <Label htmlFor="asset-event-notes">Notes (optional)</Label>
            <Textarea id="asset-event-notes" value={notes} onChange={event => setNotes(event.target.value)} maxLength={500} />
          </div>
          {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
          <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border/70 bg-background/95 py-3">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" className="bg-investment text-white" disabled={saving}>{saving ? 'Saving…' : titles[eventType]}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
