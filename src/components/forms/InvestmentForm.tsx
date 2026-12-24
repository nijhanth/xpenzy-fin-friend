import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FormDialog } from '@/components/ui/form-dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { ReminderCompletionField } from '@/components/forms/ReminderCompletionField';
import { offerReminderCompletion } from '@/lib/reminderCompletion';
import { AREA_UNIT_TO_SQFT, encodeRealEstateDetails, parseRealEstateDetails, stripRealEstateDetails } from '@/lib/realEstateDetails';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';

const investmentSchema = z.object({
  type: z.enum(['Mutual Fund', 'Stocks', 'FD', 'Crypto', 'Gold', 'Silver', 'Real Estate', 'Custom']),
  name: z.string().min(1, 'Investment name is required'),
  date: z.string().min(1, 'Date is required'),
  notes: z.string().optional().default(''),
  customType: z.string().optional(),
  invested: z.coerce.number().min(0).optional().default(0),
  current: z.coerce.number().min(0).optional().default(0),
  propertyType: z.string().optional().default(''),
  propertyLocation: z.string().optional().default(''),
  propertyArea: z.string().optional().default(''),
  propertyAreaUnit: z.string().optional().default('Sq.ft'),
  purity: z.string().optional().default('22K'),
  customUnit: z.string().optional().default(''),
  fdRate: z.string().optional().default(''),
  fdFrequency: z.string().optional().default('quarterly'),
  fdMaturity: z.string().optional().default('')
});

type InvestmentFormData = z.infer<typeof investmentSchema>;

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};



interface InvestmentFormProps {
  open: boolean;
  onClose: () => void;
  editingId?: string | null;
}

export const InvestmentForm: React.FC<InvestmentFormProps> = ({ open, onClose, editingId }) => {
  const { addInvestment, addInvestmentTransaction, updateInvestmentEntry, updateInvestmentAssetDetails, updateInvestmentAssetEvent, updateInvestmentTransaction, data } = useFinancial();
  const { toast } = useToast();
  const isEditing = !!editingId;
  const [relatedReminderId, setRelatedReminderId] = useState('');
  const initialReminderIdRef = useRef('');
  const submitLock = useRef(false);
  const [paidFromAccountId, setPaidFromAccountId] = useState<string | null>(null);
  const [initialPaidFromAccountId, setInitialPaidFromAccountId] = useState<string | null>(null);
  const [initialAmount, setInitialAmount] = useState('');
  const remindersUsedElsewhere = useMemo(() => new Set([
    ...data.expenses.filter(item => item.linkedNoteId).map(item => item.linkedNoteId as string),
    ...data.savingsTransactions.filter(item => item.linked_note_id).map(item => item.linked_note_id as string),
    ...data.investmentTransactions.filter(item => item.linked_note_id).map(item => item.linked_note_id as string),
    ...data.investments.filter(item => item.id !== editingId && item.linked_note_id).map(item => item.linked_note_id as string),
  ]), [data.expenses, data.savingsTransactions, data.investmentTransactions, data.investments, editingId]);

  const form = useForm<InvestmentFormData>({
    resolver: zodResolver(investmentSchema),
    defaultValues: {
      type: 'Mutual Fund',
      name: '',
      date: istToday(),
      notes: '',
      customType: '',
      invested: 0,
      current: 0,
      propertyType: '',
      propertyLocation: '',
      propertyArea: '',
      propertyAreaUnit: 'Sq.ft',
      purity: '22K',
      customUnit: '',
      fdRate: '',
      fdFrequency: 'quarterly',
      fdMaturity: ''
    }
  });

  // Load existing data when editing
  useEffect(() => {
    if (editingId && open) {
      const existingEntry = data.investments.find(entry => entry.id === editingId);
      if (existingEntry) {
        setRelatedReminderId(existingEntry.linked_note_id || '');
        initialReminderIdRef.current = existingEntry.linked_note_id || '';
        const linkedAccountId = data.investmentAssetEvents
          .filter(event => event.investment_id === editingId && (event.event_type === 'purchase' || event.event_type === 'opening') && event.account_id)
          .sort((a, b) => a.date.localeCompare(b.date))[0]?.account_id
          || data.investmentTransactions
            .filter(transaction => transaction.investment_id === editingId && transaction.amount > 0 && transaction.account_id)
            .sort((a, b) => a.date.localeCompare(b.date))[0]?.account_id
          || null;
        setPaidFromAccountId(linkedAccountId);
        setInitialPaidFromAccountId(linkedAccountId);
        const property = parseRealEstateDetails(existingEntry.notes);
        const assetDetails = data.investmentAssetDetails.find(item => item.investment_id === editingId);
        const fdEvent = data.investmentAssetEvents.find(event => event.investment_id === editingId && (event.annual_interest_rate !== null || event.maturity_date));
        form.reset({
          type: existingEntry.type as any,
          name: existingEntry.name,
          date: existingEntry.date,
          notes: stripRealEstateDetails(existingEntry.notes),
          customType: existingEntry.customType || '',
          invested: existingEntry.invested,
          current: existingEntry.current,
          propertyType: property.propertyType || '',
          propertyLocation: property.location || '',
          propertyArea: property.area ? String(property.area) : '',
          propertyAreaUnit: property.areaUnit || 'Sq.ft',
          purity: assetDetails?.purity || '22K',
          customUnit: assetDetails?.unit_label || '',
          fdRate: fdEvent?.annual_interest_rate !== null && fdEvent?.annual_interest_rate !== undefined ? String(fdEvent.annual_interest_rate) : '',
          fdFrequency: fdEvent?.compounding_frequency || 'quarterly',
          fdMaturity: fdEvent?.maturity_date || ''
        });
      }
    } else if (!editingId && open) {
      setRelatedReminderId('');
      initialReminderIdRef.current = '';
      setInitialAmount('');
      setPaidFromAccountId(getDefaultAccountId(data.accounts));
      setInitialPaidFromAccountId(getDefaultAccountId(data.accounts));
      form.reset({
        type: 'Mutual Fund', name: '', date: istToday(), notes: '', customType: '',
        invested: 0, current: 0, propertyType: '', propertyLocation: '', propertyArea: '',
        propertyAreaUnit: 'Sq.ft', purity: '22K', customUnit: '', fdRate: '',
        fdFrequency: 'quarterly', fdMaturity: '',
      });
    }
  }, [editingId, open, data.investments, data.investmentAssetDetails, data.investmentAssetEvents, data.investmentTransactions, data.accounts, form]);

  const onSubmit = async (formData: InvestmentFormData) => {
    if (submitLock.current) return;
    submitLock.current = true;
    try {
      await saveInvestment(formData);
    } finally {
      submitLock.current = false;
    }
  };

  const saveInvestment = async (formData: InvestmentFormData) => {
    const finalType = formData.type === 'Custom' && formData.customType 
      ? formData.customType as any
      : formData.type;
    if (!isEditing && formData.type !== 'Mutual Fund') {
      toast({
        variant: 'destructive',
        title: 'Use detailed asset tracking',
        description: 'Stocks, metals, crypto, real estate, fixed deposits, and custom assets need category-specific transaction details.',
      });
      return;
    }
    
    const existingForAmounts = isEditing && editingId ? data.investments.find(entry => entry.id === editingId) : undefined;
    const editedArea = formData.propertyArea?.trim() ? Number(formData.propertyArea) : undefined;
    if (existingForAmounts?.type === 'Real Estate' && editedArea !== undefined && (!Number.isFinite(editedArea) || editedArea <= 0)) {
      toast({ variant: 'destructive', title: 'Enter a valid area', description: 'Area must be greater than zero, or left blank.' });
      return;
    }
    const investmentData = {
      type: finalType,
      name: formData.name,
      initial_invested: existingForAmounts?.initial_invested ?? 0,
      invested: isEditing ? Number(formData.invested) || 0 : 0,
      current: isEditing ? Number(formData.current) || 0 : 0,
      date: formData.date,
      notes: existingForAmounts?.type === 'Real Estate'
        ? encodeRealEstateDetails(formData.notes || '', {
            propertyType: formData.propertyType || undefined,
            location: formData.propertyLocation?.trim() || undefined,
            area: editedArea,
            areaUnit: editedArea ? formData.propertyAreaUnit || 'Sq.ft' : undefined,
          })
        : formData.notes || '',
      customType: formData.type === 'Custom' ? formData.customType : undefined,
      linked_note_id: relatedReminderId || null
    };

    if (isEditing && editingId) {
      const existingEntry = data.investments.find(entry => entry.id === editingId);
      const compatibleTypes: Record<string, string[]> = {
        Gold: ['Gold', 'Silver'],
        Silver: ['Gold', 'Silver'],
        Stocks: ['Stocks', 'Crypto', 'Custom'],
        Crypto: ['Stocks', 'Crypto', 'Custom'],
        Custom: ['Stocks', 'Crypto', 'Custom'],
        FD: ['FD'],
        'Real Estate': ['Real Estate'],
        'Mutual Fund': ['Mutual Fund'],
      };
      if (existingEntry && !(compatibleTypes[existingEntry.type] || [existingEntry.type]).includes(formData.type)) {
        toast({
          variant: 'destructive',
          title: 'Type cannot be changed this way',
          description: 'This investment history uses different calculations. Create a new investment for a different type, or change only between Gold/Silver or Stocks/Crypto/Custom.',
        });
        return;
      }
      const saved = await updateInvestmentEntry(editingId, investmentData);
      if (saved === false) return;
      const assetDetails = data.investmentAssetDetails.find(item => item.investment_id === editingId);
      if (assetDetails) {
        const unitLabel = formData.type === 'Gold' || formData.type === 'Silver' ? 'g'
          : formData.type === 'Stocks' ? 'shares'
          : formData.type === 'Crypto' ? 'coins'
          : formData.type === 'Custom' ? formData.customUnit?.trim() || assetDetails.unit_label
          : formData.type === 'FD' ? 'rupees'
          : assetDetails.unit_label;
        await updateInvestmentAssetDetails(editingId, {
          unit_label: unitLabel,
          purity: formData.type === 'Gold' ? formData.purity || '22K' : null,
        });
      }
      if (formData.type === 'FD') {
        const fdEvent = data.investmentAssetEvents.find(event => event.investment_id === editingId && (event.event_type === 'purchase' || event.event_type === 'opening'));
        if (fdEvent) {
          const { id: _fdId, user_id: _fdUser, created_at: _fdCreated, ...fdEventData } = fdEvent;
          await updateInvestmentAssetEvent(fdEvent.id, {
            ...fdEventData,
            annual_interest_rate: formData.fdRate?.trim() ? Number(formData.fdRate) : null,
            compounding_frequency: (formData.fdFrequency || 'quarterly') as any,
            maturity_date: formData.fdMaturity || null,
          });
        }
      }
      let mappedCount = 0;
      if (paidFromAccountId !== initialPaidFromAccountId) {
        const eventsToMap = data.investmentAssetEvents.filter(event =>
          event.investment_id === editingId
          && (event.event_type === 'purchase' || event.event_type === 'opening')
          && (!event.account_id || event.account_id === initialPaidFromAccountId)
          && event.account_id !== paidFromAccountId);
        for (const event of eventsToMap) {
          const { id: _id, user_id: _userId, created_at: _createdAt, ...eventData } = event;
          if (await updateInvestmentAssetEvent(event.id, { ...eventData, account_id: paidFromAccountId })) mappedCount += 1;
        }
        const transactionsToMap = data.investmentTransactions.filter(transaction =>
          transaction.investment_id === editingId
          && transaction.amount > 0
          && !transaction.notes?.startsWith('Statement snapshot:')
          && !transaction.notes?.startsWith('Manual redemption:')
          && (!transaction.account_id || transaction.account_id === initialPaidFromAccountId)
          && transaction.account_id !== paidFromAccountId);
        for (const transaction of transactionsToMap) {
          if (await updateInvestmentTransaction(transaction.id, { account_id: paidFromAccountId }, false)) mappedCount += 1;
        }
      }
      if (relatedReminderId && relatedReminderId !== existingEntry?.linked_note_id) {
        void offerReminderCompletion(relatedReminderId);
      }
      toast({
        title: "Investment Updated",
        description: mappedCount > 0
          ? `${formData.name} updated and ${mappedCount} existing ${mappedCount === 1 ? 'entry' : 'entries'} mapped to the account.`
          : `${formData.name} investment updated successfully!`
      });
    } else {
      const amount = initialAmount.trim() === '' ? 0 : Number(initialAmount);
      if (!Number.isFinite(amount) || amount < 0) {
        toast({ variant: 'destructive', title: 'Enter a valid amount', description: 'Amount invested must be zero or more.' });
        return;
      }
      if (amount > 0 && !paidFromAccountId) {
        toast({ variant: 'destructive', title: 'Select Paid from account', description: 'New investment money must come from a bank, cash or wallet account. Leave amount blank only for an existing holding.' });
        return;
      }
      if (paidFromAccountId && amount <= 0) {
        toast({ variant: 'destructive', title: 'Enter amount invested', description: 'Paid from account needs an amount, so bank balance can reduce correctly.' });
        return;
      }
      const saved = await addInvestment(investmentData);
      if (!saved) return;
      if (amount > 0) {
        try {
          await addInvestmentTransaction({
            investment_id: saved.id,
            amount,
            date: formData.date,
            account_id: paidFromAccountId,
            linked_note_id: relatedReminderId || null,
            notes: `Initial investment in ${formData.name}`,
            profit_loss: 0,
          }, false);
        } catch {
          toast({ variant: 'destructive', title: 'Holding saved, amount not saved', description: 'Open Monthly Update and add the amount again.' });
          form.reset(); onClose(); return;
        }
      }
      if (relatedReminderId) void offerReminderCompletion(relatedReminderId);
      toast({
        title: "Investment Added",
        description: amount > 0 && paidFromAccountId
          ? `${formData.name} added. Bank balance reduced by ₹${amount.toLocaleString('en-IN')}.`
          : `${formData.name} investment added successfully!`
      });
    }
    
    form.reset();
    onClose();
  };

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
      title={isEditing ? 'Edit Investment' : 'Add Mutual Fund'}
      description={!isEditing ? 'Mutual Fund details only. Add amount and Paid from account if money is leaving your bank now. Leave amount blank for an existing holding.' : undefined}
      onSubmit={form.handleSubmit(onSubmit, focusFirstError)}
      saveLabel={isEditing ? 'Update Investment' : 'Add Mutual Fund'}
      saveClassName="bg-investment text-white"
      saving={isSaving}
      dirty={form.formState.isDirty || relatedReminderId !== initialReminderIdRef.current || paidFromAccountId !== initialPaidFromAccountId || initialAmount !== ''}
      size="sm"
    >
      <Form {...form}>
        <div className="space-y-4">
            {isEditing && (
            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Investment Type</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value} disabled={!isEditing}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select investment type" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="Mutual Fund">Mutual Fund</SelectItem>
                      {isEditing && (
                        <>
                          <SelectItem value="Stocks">Stocks</SelectItem>
                          <SelectItem value="FD">Fixed Deposit</SelectItem>
                          <SelectItem value="Crypto">Cryptocurrency</SelectItem>
                          <SelectItem value="Gold">Gold</SelectItem>
                          <SelectItem value="Silver">Silver</SelectItem>
                          <SelectItem value="Real Estate">Real Estate</SelectItem>
                          <SelectItem value="Custom">Custom</SelectItem>
                        </>
                      )}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            )}

            {form.watch('type') === 'Custom' && (
              <FormField
                control={form.control}
                name="customType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Custom Type</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter custom investment type" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {isEditing && form.watch('type') === 'Gold' && (
              <FormField control={form.control} name="purity" render={({ field }) => (
                <FormItem>
                  <FormLabel>Gold purity</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || '22K'}>
                    <FormControl><SelectTrigger className="h-12"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      <SelectItem value="24K">24K</SelectItem>
                      <SelectItem value="22K">22K</SelectItem>
                      <SelectItem value="18K">18K</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
            )}
            {isEditing && form.watch('type') === 'Custom' && (
              <FormField control={form.control} name="customUnit" render={({ field }) => (
                <FormItem>
                  <FormLabel>Quantity unit</FormLabel>
                  <FormControl><Input className="h-12 text-base" placeholder="e.g. bottles, plots, boxes" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            )}
            {isEditing && form.watch('type') === 'FD' && (
              <>
                <div className="grid min-w-0 grid-cols-[repeat(2,minmax(0,1fr))] gap-3">
                  <FormField control={form.control} name="fdRate" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Interest rate (% / year)</FormLabel>
                      <FormControl><Input className="h-12 text-base" type="number" min="0" step="any" inputMode="decimal" placeholder="e.g. 7.1" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="fdFrequency" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Interest calculated</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || 'quarterly'}>
                        <FormControl><SelectTrigger className="h-12"><SelectValue /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="monthly">Monthly</SelectItem>
                          <SelectItem value="quarterly">Quarterly</SelectItem>
                          <SelectItem value="semiannual">Half-yearly</SelectItem>
                          <SelectItem value="annual">Yearly</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <FormField control={form.control} name="fdMaturity" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Maturity date</FormLabel>
                    <FormControl><Input className="h-12 text-base" type="date" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </>
            )}

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Investment Name</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., HDFC Equity Fund, Apple Stock" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />


            {isEditing && form.watch('type') === 'Real Estate' && (
              <>
                <div className="grid min-w-0 grid-cols-[repeat(2,minmax(0,1fr))] gap-3">
                  <FormField control={form.control} name="propertyType" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Property type</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || undefined}>
                        <FormControl><SelectTrigger className="h-12"><SelectValue placeholder="Select type" /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="Plot">Plot</SelectItem>
                          <SelectItem value="Flat">Flat</SelectItem>
                          <SelectItem value="House">House</SelectItem>
                          <SelectItem value="Commercial">Commercial</SelectItem>
                          <SelectItem value="Agricultural land">Agricultural land</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="propertyLocation" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Location (optional)</FormLabel>
                      <FormControl><Input className="h-12 text-base" placeholder="e.g. Virudhunagar" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-[1fr_130px] gap-3">
                  <FormField control={form.control} name="propertyArea" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Area (optional)</FormLabel>
                      <FormControl><Input className="h-12 text-base" type="number" min="0" step="any" inputMode="decimal" placeholder="e.g. 1200" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="propertyAreaUnit" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Unit</FormLabel>
                      <Select
                        value={field.value || 'Sq.ft'}
                        onValueChange={nextUnit => {
                          const currentArea = Number(form.getValues('propertyArea'));
                          const currentUnit = field.value || 'Sq.ft';
                          if (currentArea > 0 && AREA_UNIT_TO_SQFT[currentUnit] && AREA_UNIT_TO_SQFT[nextUnit]) {
                            const converted = currentArea * AREA_UNIT_TO_SQFT[currentUnit] / AREA_UNIT_TO_SQFT[nextUnit];
                            form.setValue('propertyArea', String(Math.round(converted * 10000) / 10000));
                          }
                          field.onChange(nextUnit);
                        }}
                      >
                        <FormControl><SelectTrigger className="h-12"><SelectValue /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="Sq.ft">Sq.ft</SelectItem>
                          <SelectItem value="Cent">Cent</SelectItem>
                          <SelectItem value="Acre">Acre</SelectItem>
                          <SelectItem value="Sq.yard">Sq.yard</SelectItem>
                          <SelectItem value="Ground">Ground</SelectItem>
                          <SelectItem value="Hectare">Hectare</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <p className="text-xs text-muted-foreground">Changing the unit converts the area automatically. You can then edit the area number if needed.</p>
              </>
            )}

            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Investment Date</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {isEditing && (
              <div className="grid min-w-0 grid-cols-[repeat(2,minmax(0,1fr))] gap-3">
                <FormField control={form.control} name="invested" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Invested amount (₹)</FormLabel>
                    <FormControl><Input className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="current" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Current value (₹)</FormLabel>
                    <FormControl><Input className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            )}

            {!isEditing && (
              <div className="space-y-2">
                <label htmlFor="investment-initial-amount" className="text-sm font-medium leading-none">Amount invested now (₹) — optional</label>
                <Input id="investment-initial-amount" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" placeholder="e.g. 5000" value={initialAmount} onChange={event => setInitialAmount(event.target.value)} />
              </div>
            )}
            <div className="space-y-1">
              <AccountPicker id="investment-paid-from-account" accounts={data.accounts} value={paidFromAccountId} onChange={setPaidFromAccountId} label={isEditing ? "Paid from account" : "Paid from account (required with amount)"} required={!isEditing} showWhenEmpty />
              <p className="text-xs text-muted-foreground">{isEditing ? 'Changing this remaps existing purchases linked to the old account. Bank balance updates automatically.' : 'If selected with an amount, that bank balance reduces and investment increases. Leave amount blank for existing/old holding, so the bank balance today is not reduced again.'}</p>
            </div>

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes (Optional)</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Add any notes about this investment..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <ReminderCompletionField
              value={relatedReminderId}
              onChange={setRelatedReminderId}
              refreshKey={`${open}-${editingId ?? 'new'}`}
              excludedReminderIds={remindersUsedElsewhere}
            />

        </div>
      </Form>
    </FormDialog>
  );
};
