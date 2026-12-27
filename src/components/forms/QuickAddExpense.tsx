import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useFinancial } from '@/contexts/FinancialContext';
import { supabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { ReminderCompletionField } from '@/components/forms/ReminderCompletionField';
import { completeLinkedReminder } from '@/lib/reminderCompletion';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { mergeExpenseCategories, PAYMENT_MODES, type PaymentMode } from '@/lib/expenseCategories';
import { resolveCategory } from '@/lib/categoryTaxonomy';

const CHAT_URL = `${SUPABASE_URL}/functions/v1/ai-assistant`;
const LAST_CAT_KEY = 'xpenzy:last-category';
const LAST_PAYMENT_KEY = 'xpenzy:last-payment-mode';
const toDateInputValue = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const today = () => toDateInputValue(new Date());

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

export const QuickAddExpense = ({ open, onOpenChange }: Props) => {
  const { data, addExpense, deleteExpense } = useFinancial();
  const [text, setText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [relatedReminderId, setRelatedReminderId] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');

  // Recent categories first, then budgets, then defaults
  const categories = useMemo(() => {
    const recent = [...data.expenses]
      .sort((a: any, b: any) => (b.date > a.date ? 1 : -1))
      .map((e: any) => e.category);
    return mergeExpenseCategories(recent, data.budgets.map((b: any) => b.category));
  }, [data.expenses, data.budgets]);

  useEffect(() => {
    if (open) {
      setText(''); setAmount(''); setNote(''); setDate(today()); setError(null); setAiNote(null); setRelatedReminderId(''); setAccountId(getDefaultAccountId(data.accounts));
      setCategory(localStorage.getItem(LAST_CAT_KEY) || '');
      const lastPayment = localStorage.getItem(LAST_PAYMENT_KEY);
      setPaymentMode((PAYMENT_MODES as readonly string[]).includes(lastPayment || '') ? (lastPayment as PaymentMode) : 'UPI');
    }
  }, [open, data.accounts]);

  const readText = async () => {
    if (aiBusy) return;
    if (!text.trim()) return setAiNote('Type the expense first, e.g. “₹250 lunch today”, then tap Fill in.');
    setAiBusy(true); setAiNote(null);
    try {
      const { data: s } = await supabase.auth.getSession();
      const token = s?.session?.access_token;
      if (!token) throw new Error('signin');
      const r = await fetch(CHAT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'categorize', input: text.trim() }),
      });
      if (!r.ok) {
        const response = await r.json().catch(() => ({}));
        if (r.status === 402 || String(response.error || '').includes('LOVABLE_API_KEY')) {
          setAiNote('AI entry is unavailable. You can still enter the amount, category, and date manually.');
          return;
        }
        if (r.status === 429) {
          setAiNote('AI is temporarily busy. You can still enter the expense manually.');
          return;
        }
        const detail = typeof response.error === 'string' ? response.error : `Request failed (${r.status})`;
        throw new Error(detail);
      }
      const res = await r.json();
      if (res.amount) setAmount(String(res.amount));
      if (res.category) setCategory(res.category);
      if (res.note) setNote(res.note);
      if (/\byesterday\b/i.test(text)) {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        setDate(toDateInputValue(yesterday));
      } else if (/\btoday\b/i.test(text)) {
        setDate(today());
      }
      const explanation = typeof res.explanation === 'string' ? ` ${res.explanation}` : '';
      setAiNote(`AI suggests ${res.category || 'a category'}.${explanation} Review or change it before saving.`);
    } catch (cause) {
      console.error('AI expense entry failed:', cause);
      const detail = cause instanceof Error && cause.message !== 'Failed to fetch' ? ` (${cause.message})` : '';
      setAiNote(`Could not read that right now${detail}. Fill in the details below instead.`);
    } finally {
      setAiBusy(false);
    }
  };

  const save = async () => {
    if (saveLock.current) return;
    const value = Number(amount);
    if (!value || value <= 0) return setError('Enter an amount greater than 0.');
    if (!category.trim()) return setError('Pick a category.');
    if (!accountId) return setError('Select an account. Create a bank, cash or wallet account first if needed.');
    if (!date || date > today()) return setError('Choose today or an earlier date.');
    saveLock.current = true;
    setError(null); setSaving(true);
    try {
      const added = await addExpense({
        amount: value,
        date,
        category: resolveCategory(category.trim()).value,
        subcategory: resolveCategory(category.trim()).sub,
        paymentMode,
        notes: note.trim(),
        accountId,
        linkedNoteId: relatedReminderId || null,
      });
      if (!added) {
        return;
      }
      if (relatedReminderId) await completeLinkedReminder(relatedReminderId);
      localStorage.setItem(LAST_CAT_KEY, category.trim());
      localStorage.setItem(LAST_PAYMENT_KEY, paymentMode);
      onOpenChange(false);
      toast.success(`Saved ₹${value.toLocaleString('en-IN')} for ${category}`, {
        duration: 3000,
        action: added ? { label: 'Undo', onClick: () => deleteExpense(added.id) } : undefined,
      });
    } finally {
      setSaving(false);
      saveLock.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="max-h-[100dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add expense</DialogTitle>
          <DialogDescription>Amount, category and account. Account balance will reduce.</DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="qa-text" className="flex items-center gap-1.5 text-muted-foreground">
            <Sparkles className="w-3.5 h-3.5" /> Type it (optional)
          </Label>
          <div className="flex gap-2">
            <Input id="qa-text" placeholder='e.g. "₹250 lunch today"' value={text}
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && readText()} />
            <Button variant="secondary" className="h-11 shrink-0" onClick={readText} disabled={aiBusy} aria-busy={aiBusy}>
              {aiBusy ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />Reading…</> : 'Fill in'}
            </Button>
          </div>
          {aiNote && <p className="text-xs text-muted-foreground">{aiNote}</p>}
        </div>

        <div className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label htmlFor="qa-amount">Amount (₹)</Label>
            <Input id="qa-amount" type="number" inputMode="decimal" min="0" autoFocus className="text-2xl h-14 font-semibold"
              value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
          </div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
                  className={cn('px-3 py-1.5 rounded-full text-sm border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    category === c ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border hover:bg-secondary')}>
                  {c}
                </button>
              ))}
            </div>
            {category && !categories.includes(category) && (
              <p className="text-xs text-muted-foreground">New category: {category}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Paid by</Label>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Payment mode">
              {PAYMENT_MODES.map((mode) => (
                <button key={mode} type="button" aria-pressed={paymentMode === mode} onClick={() => setPaymentMode(mode)}
                  className={cn('px-3 py-1.5 rounded-full text-sm border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    paymentMode === mode ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border hover:bg-secondary')}>
                  {mode}
                </button>
              ))}
            </div>
          </div>
          <AccountPicker id="quick-expense-account" accounts={data.accounts} value={accountId} onChange={setAccountId} required showWhenEmpty />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qa-date">Date</Label>
              <Input id="qa-date" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qa-note">Note (optional)</Label>
              <Input id="qa-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Shop or detail" />
            </div>
          </div>
          <ReminderCompletionField value={relatedReminderId} onChange={setRelatedReminderId} disabled={saving} refreshKey={open} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="h-12 flex-1 text-base" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
            <Button className="h-12 flex-[1.4] text-base" onClick={save} disabled={saving} aria-busy={saving}>
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Saving…</> : 'Save expense'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
