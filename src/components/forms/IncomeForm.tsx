import React, { useEffect, useRef } from 'react';
import { useLanguage } from '@/i18n/language';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FormDialog } from '@/components/ui/form-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';

const incomeSchema = z.object({
  amount: z.number().min(1, 'Amount must be greater than 0'),
  date: z.string().min(1, 'Date is required'),
  category: z.enum(['Salary', 'Freelance', 'Gift', 'Investment', 'Business', 'Custom']),
  paymentMode: z.enum(['Cash', 'UPI', 'Card', 'Bank Transfer', 'Net Banking']),
  accountId: z.string({ required_error: 'Select an account. Create a bank, cash or wallet account first if needed.' }).min(1, 'Select an account. Create a bank, cash or wallet account first if needed.'),
  notes: z.string().optional().default(''),
  customCategory: z.string().optional()
}).superRefine((values, context) => {
  if (values.category === 'Custom' && !values.customCategory?.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['customCategory'], message: 'Enter a name for this category.' });
  }
});

type IncomeFormData = z.infer<typeof incomeSchema>;

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};



interface IncomeFormProps {
  open: boolean;
  onClose: () => void;
  editingId?: string | null;
}

export const IncomeForm: React.FC<IncomeFormProps> = ({ open, onClose, editingId }) => {
  const { t } = useLanguage();
  const { addIncome, updateIncome, data } = useFinancial();
  const { toast } = useToast();
  const isEditing = !!editingId;
  const submitLock = useRef(false);

  const form = useForm<IncomeFormData>({
    resolver: zodResolver(incomeSchema),
    defaultValues: {
      amount: 0,
      date: istToday(),
      category: 'Salary',
      paymentMode: 'UPI',
      accountId: '',
      notes: '',
      customCategory: ''
    }
  });

  // Load existing data when editing
  useEffect(() => {
    if (editingId && open) {
      const existingEntry = data.income.find(entry => entry.id === editingId);
      if (existingEntry) {
        form.reset({
          amount: existingEntry.amount,
          date: existingEntry.date,
          category: existingEntry.category as any,
          paymentMode: existingEntry.paymentMode as any,
          accountId: existingEntry.accountId ?? '',
          notes: existingEntry.notes,
          customCategory: existingEntry.customCategory || ''
        });
      }
    } else if (!editingId) {
      form.reset({
        amount: 0,
        date: istToday(),
        category: 'Salary',
        paymentMode: 'UPI',
        accountId: getDefaultAccountId(data.accounts) ?? '',
        notes: '',
        customCategory: '',
      });
    }
  }, [editingId, open, data.income, data.accounts, form]);

  const saveIncome = async (formData: IncomeFormData) => {
    const finalCategory = formData.category === 'Custom' && formData.customCategory 
      ? formData.customCategory as any
      : formData.category;
    
    const incomeData = {
      amount: formData.amount,
      date: formData.date,
      category: finalCategory,
      paymentMode: formData.paymentMode,
      accountId: formData.accountId,
      notes: formData.notes || '',
      customCategory: formData.category === 'Custom' ? formData.customCategory : undefined
    };

    if (isEditing && editingId) {
      await updateIncome(editingId, incomeData);
      toast({
        title: "Income Updated",
        description: `₹${formData.amount.toLocaleString()} income updated successfully!`
      });
    } else {
      const saved = await addIncome(incomeData);
      if (!saved) return;
      toast({
        title: "Income Added",
        description: `₹${formData.amount.toLocaleString()} income added successfully!`
      });
    }
    
    form.reset();
    onClose();
  };

  const onSubmit = async (formData: IncomeFormData) => {
    if (submitLock.current) return;
    submitLock.current = true;
    try {
      await saveIncome(formData);
    } finally {
      submitLock.current = false;
    }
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
      title={isEditing ? `${t('edit')} ${t('income')}` : t('addIncome')}
      onSubmit={form.handleSubmit(onSubmit, focusFirstError)}
      saveLabel={isEditing ? 'Update Income' : 'Add Income'}
      saveClassName="bg-gradient-income"
      saving={isSaving}
      dirty={form.formState.isDirty}
      size="sm"
    >
      <Form {...form}>
        <div className="space-y-4">
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('amount')} (₹)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      inputMode="decimal"
                      placeholder="Enter amount"
                      {...field}
                      value={field.value || ''}
                      onChange={e => field.onChange(Number(e.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('date')}</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('category')}</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="Salary">Salary</SelectItem>
                      <SelectItem value="Freelance">Freelance</SelectItem>
                      <SelectItem value="Gift">Gift</SelectItem>
                      <SelectItem value="Investment">Investment</SelectItem>
                      <SelectItem value="Business">Business</SelectItem>
                      <SelectItem value="Custom">Custom</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {form.watch('category') === 'Custom' && (
              <FormField
                control={form.control}
                name="customCategory"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Custom Category</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter custom category" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="paymentMode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Payment Mode</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Select payment mode" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="Cash">Cash</SelectItem>
                      <SelectItem value="UPI">UPI</SelectItem>
                      <SelectItem value="Card">Card</SelectItem>
                      <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                      <SelectItem value="Net Banking">Net Banking</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="accountId"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <AccountPicker id="income-account" accounts={data.accounts} value={field.value} onChange={field.onChange} required showWhenEmpty entryDate={form.watch('date')} />
                    <FormMessage />
                  </FormControl>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('notes')} ({t('optional')})</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Add any notes..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

        </div>
      </Form>
    </FormDialog>
  );
};
