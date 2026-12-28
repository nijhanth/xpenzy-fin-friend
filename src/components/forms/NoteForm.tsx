import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { format } from 'date-fns';
import { formatDisplayDate } from '@/lib/dateFormat';
import { CalendarIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { reminderBrands, subscriptionBrands } from '@/lib/subscriptionBrands';
import { SubscriptionBrandIcon } from '@/components/ui/subscription-brand-icon';

interface NoteFormProps {
  onSubmit: (note: any) => void;
  onCancel: () => void;
  initialData?: any;
}

const categories = ['Bills', 'EMI', 'Subscription', 'Insurance', 'Investment', 'Tax', 'To receive', 'Other'];
const priorities = ['low', 'medium', 'high'];
const reminders = ['1 day before', '3 days before', '1 week before', '2 weeks before'];

export const NoteForm = ({ onSubmit, onCancel, initialData }: NoteFormProps) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    title: initialData?.title || '',
    amount: initialData?.amount || '',
    due_date: initialData?.due_date ? new Date(initialData.due_date) : new Date(),
    category: initialData?.category || 'Other',
    priority: initialData?.priority || 'medium',
    reminder: initialData?.reminder || '3 days before',
    repeat: initialData?.repeat_monthly === true ? 'monthly' : 'once',
    notes: initialData?.notes || '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!formData.title.trim()) return setError('Enter a title, e.g. Netflix or Electricity Bill.');
    const amount = Number(formData.amount);
    if (!Number.isFinite(amount) || amount <= 0) return setError('Enter an amount greater than ₹0.');
    if (!formData.category) return setError('Choose a category.');

    setError(null);
    setSaving(true);
    try {
      const { repeat, ...rest } = formData;
      const dueDate = format(formData.due_date, 'yyyy-MM-dd');
      // Only send repeat fields when monthly, or when turning an existing
      // monthly reminder off. One-time reminders omit them entirely, so
      // they save even before the repeat-monthly DB migration runs.
      const wasMonthly = initialData?.repeat_monthly === true;
      const repeatFields = repeat === 'monthly'
        ? {
            repeat_monthly: true,
            // Keep the original anchor day when the due date was not
            // changed (a clamped 28 Feb must still return to 31 Mar).
            repeat_anchor_day: wasMonthly && initialData?.due_date?.slice(0, 10) === dueDate
              ? (initialData.repeat_anchor_day ?? formData.due_date.getDate())
              : formData.due_date.getDate(),
          }
        : wasMonthly
          ? { repeat_monthly: false, repeat_anchor_day: null }
          : {};
      await onSubmit({
        ...rest,
        amount,
        due_date: dueDate,
        ...repeatFields,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-0 max-h-[calc(100dvh-6rem)] flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
      <div className="space-y-2">
        <Label htmlFor="title">Title</Label>
        <Input
          id="title"
          className="h-12 rounded-xl text-base"
          placeholder="e.g., Netflix, Electricity Bill, Receive from friend"
          value={formData.title}
          onChange={(e) => setFormData({ ...formData, title: e.target.value })}
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="amount">Amount (₹)</Label>
        <Input
          id="amount"
          type="number"
          step="0.01"
          min="0.01"
          className="h-12 rounded-xl text-base"
          placeholder="0.00"
          value={formData.amount}
          onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
          required
        />
      </div>

      <div className="space-y-2">
        <Label>Due Date</Label>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              className={cn(
                'min-h-11 w-full justify-start text-left font-normal',
                !formData.due_date && 'text-muted-foreground'
              )}
            >
              <CalendarIcon className="mr-2 h-4 w-4" />
              {formData.due_date ? formatDisplayDate(formData.due_date) : 'Pick a date'}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[calc(100vw-2rem)] max-w-[320px] p-0 sm:w-auto">
            <Calendar
              mode="single"
              selected={formData.due_date}
              onSelect={(date) => date && setFormData({ ...formData, due_date: date })}
              initialFocus
            />
          </PopoverContent>
        </Popover>
      </div>

      <div className="space-y-2">
        <Label htmlFor="category">Category</Label>
        <Select value={formData.category} onValueChange={(value) => setFormData({ ...formData, category: value })}>
          <SelectTrigger className="h-12 rounded-xl text-base">
            <SelectValue placeholder="Select category" />
          </SelectTrigger>
          <SelectContent>
            {categories.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {cat}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {(formData.category === 'Subscription' || reminderBrands[formData.category]) && (
        <div className="space-y-2">
          <Label>Choose {formData.category === 'Subscription' ? 'subscription' : formData.category.toLowerCase()}</Label>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {(formData.category === 'Subscription' ? subscriptionBrands : reminderBrands[formData.category] || []).map((brand) => {
              const selected = formData.title === brand.name;
              return (
                <button key={brand.name} type="button" onClick={() => setFormData({ ...formData, title: brand.name })}
                  className={`flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border p-2 text-center transition active:scale-[0.97] ${selected ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-600/20 dark:bg-emerald-950/40' : 'border-border bg-card hover:border-emerald-300'}`}
                  aria-pressed={selected}>
                  <SubscriptionBrandIcon brand={brand} size="sm" />
                  <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{brand.name}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">Tap a logo, or type your own title above.</p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="priority">Priority</Label>
        <Select value={formData.priority} onValueChange={(value) => setFormData({ ...formData, priority: value })}>
          <SelectTrigger className="h-12 rounded-xl text-base">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {priorities.map((priority) => (
              <SelectItem key={priority} value={priority}>
                {priority.charAt(0).toUpperCase() + priority.slice(1)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="reminder">Reminder</Label>
        <Select value={formData.reminder} onValueChange={(value) => setFormData({ ...formData, reminder: value })}>
          <SelectTrigger className="h-12 rounded-xl text-base">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {reminders.map((reminder) => (
              <SelectItem key={reminder} value={reminder}>
                {reminder}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label>Repeat</Label>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Repeat">
          {[
            { id: 'once', label: 'One time' },
            { id: 'monthly', label: 'Every month' },
          ].map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={formData.repeat === option.id}
              onClick={() => setFormData({ ...formData, repeat: option.id })}
              className={`min-h-11 rounded-xl border px-2 text-sm font-semibold transition-colors ${formData.repeat === option.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted/60'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {formData.repeat === 'monthly'
            ? 'For SIP, EMI, rent or monthly income. When you mark it done, the due date moves to next month.'
            : 'After you mark it done, this reminder is complete.'}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="notes">Notes (Optional)</Label>
        <Textarea
          id="notes"
          className="min-h-24"
          placeholder="Add any additional notes..."
          value={formData.notes}
          onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
          rows={3}
        />
      </div>
      </div>

      {error && <p role="alert" className="shrink-0 px-4 pt-2 text-sm text-destructive sm:px-5">{error}</p>}
      <div className="sticky bottom-0 flex shrink-0 gap-2 border-t border-border/70 bg-background/95 px-4 py-3 backdrop-blur sm:gap-3 sm:px-5">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving} className="h-12 flex-1 rounded-xl text-base font-bold">
          Cancel
        </Button>
        <Button type="submit" disabled={saving} aria-busy={saving} className="h-12 flex-1 rounded-xl bg-gradient-primary text-base font-bold">
          {saving ? 'Saving…' : initialData ? 'Save changes' : 'Save reminder'}
        </Button>
      </div>
    </form>
  );
};
