import React, { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FormDialog } from '@/components/ui/form-dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';

const savingsSchema = z.object({
  name: z.string().min(1, 'Goal name is required'),
  target: z.number().min(1, 'Target amount must be greater than 0'),
  date: z.string().min(1, 'Date is required'),
  notes: z.string().optional().default('')
});

type SavingsFormData = z.infer<typeof savingsSchema>;

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};



interface SavingsFormProps {
  open: boolean;
  onClose: () => void;
  editingId?: string | null;
}

export const SavingsForm: React.FC<SavingsFormProps> = ({ open, onClose, editingId }) => {
  const { addSavingsGoal, updateSavings, data } = useFinancial();
  const { toast } = useToast();
  const isEditing = !!editingId;
  const submitLock = useRef(false);

  const form = useForm<SavingsFormData>({
    resolver: zodResolver(savingsSchema),
    defaultValues: {
      name: '',
      target: 0,
      date: istToday(),
      notes: ''
    }
  });

  // Load existing data when editing
  useEffect(() => {
    if (editingId && open) {
      const existingEntry = data.savings.find(entry => entry.id === editingId);
      if (existingEntry) {
        form.reset({
          name: existingEntry.name,
          target: existingEntry.target,
          date: existingEntry.date,
          notes: existingEntry.notes
        });
      }
    } else if (!editingId && open) {
      form.reset({ name: '', target: 0, date: istToday(), notes: '' });
    }
  }, [editingId, open, data.savings, form]);

  const onSubmit = async (formData: SavingsFormData) => {
    if (submitLock.current) return;
    submitLock.current = true;
    try {
      await saveGoal(formData);
    } finally {
      submitLock.current = false;
    }
  };

  const saveGoal = async (formData: SavingsFormData) => {
    const normalizedName = formData.name.trim().toLocaleLowerCase();
    const duplicateActiveGoal = data.savings.some(entry =>
      entry.id !== editingId &&
      entry.name.trim().toLocaleLowerCase() === normalizedName &&
      ((entry.status ?? 'active') === 'active' || Number(entry.current || 0) > data.expenses
        .filter(expense => expense.goalId === entry.id)
        .reduce((total, expense) => total + Number(expense.amount || 0), 0))
    );
    if (duplicateActiveGoal) {
      form.setError('name', { message: 'This name belongs to an active goal or one with money remaining. Close it and withdraw or spend the remaining amount before reusing the name.' });
      form.setFocus('name');
      return;
    }
    const savingsData = {
      name: formData.name,
      target: formData.target,
      date: formData.date,
      notes: formData.notes || ''
    };

    if (isEditing && editingId) {
      const updated = await updateSavings(editingId, savingsData);
      if (!updated) return;
      toast({
        title: "Savings Goal Updated",
        description: `Goal "${formData.name}" updated successfully!`
      });
    } else {
      const added = await addSavingsGoal({ ...savingsData, current: 0 });
      if (!added) return;
      toast({
        title: "Savings Goal Added",
        description: `Goal "${formData.name}" with target ₹${formData.target.toLocaleString()} created successfully!`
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
      title={isEditing ? 'Edit Savings Goal' : 'Add Savings Goal'}
      onSubmit={form.handleSubmit(onSubmit, focusFirstError)}
      saveLabel={isEditing ? 'Update Goal' : 'Add Goal'}
      saveClassName="bg-savings text-white"
      saving={isSaving}
      dirty={form.formState.isDirty}
      size="sm"
    >
      <Form {...form}>
        <div className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Goal Name</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., Emergency Fund, Vacation" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="target"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Target Amount (₹)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      inputMode="decimal"
                      placeholder="Enter target amount"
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
                  <FormLabel>Target Date</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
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
                    <Textarea placeholder="Add any notes about this goal..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <p className="text-xs text-muted-foreground">
              After creating the goal, use Add Money to record contributions and select the account the money comes from. Existing bank funds can be assigned from the goal’s actions.
            </p>

        </div>
      </Form>
    </FormDialog>
  );
};
