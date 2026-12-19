import React, { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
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
  accountId: z.string().nullable().optional(),
  notes: z.string().optional().default(''),
  customCategory: z.string().optional()
});

type IncomeFormData = z.infer<typeof incomeSchema>;

interface IncomeFormProps {
  open: boolean;
  onClose: () => void;
  editingId?: string | null;
}

export const IncomeForm: React.FC<IncomeFormProps> = ({ open, onClose, editingId }) => {
  const { addIncome, updateIncome, data } = useFinancial();
  const { toast } = useToast();
  const isEditing = !!editingId;
  const submitLock = useRef(false);

  const form = useForm<IncomeFormData>({
    resolver: zodResolver(incomeSchema),
    defaultValues: {
      amount: 0,
      date: new Date().toISOString().split('T')[0],
      category: 'Salary',
      paymentMode: 'UPI',
      accountId: null,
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
          accountId: existingEntry.accountId ?? null,
          notes: existingEntry.notes,
          customCategory: existingEntry.customCategory || ''
        });
      }
    } else if (!editingId) {
      form.reset({
        amount: 0,
        date: new Date().toISOString().split('T')[0],
        category: 'Salary',
        paymentMode: 'UPI',
        accountId: getDefaultAccountId(data.accounts),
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
      accountId: formData.accountId ?? null,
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

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Income' : 'Add Income'}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Amount (₹)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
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
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Category</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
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
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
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
                    <AccountPicker id="income-account" accounts={data.accounts} value={field.value} onChange={field.onChange} />
                  </FormControl>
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
                    <Textarea placeholder="Add any notes..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex justify-end space-x-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" className="bg-gradient-income" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? 'Saving…' : isEditing ? 'Update Income' : 'Add Income'}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};
