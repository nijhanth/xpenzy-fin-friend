import { useEffect, useState } from 'react';
import { Check, ClipboardPaste, Inbox, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { formatDisplayDate } from '@/lib/dateFormat';
import { DEFAULT_EXPENSE_CATEGORIES } from '@/lib/expenseCategories';
import {
  PendingApproval, isWaitingEnabled, loadPending, parseSmsBatch, savePending,
} from '@/lib/waitingApprovals';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Gift', 'Investment', 'Business', 'Custom'];
const EXPENSE_CATEGORIES = [...DEFAULT_EXPENSE_CATEGORIES, 'Petrol', 'Groceries', 'Rent', 'Gym', 'EMI', 'Insurance'];

export const WaitingApprovals = () => {
  const { addExpense, addIncome } = useFinancial();
  const { toast } = useToast();
  const [pending, setPending] = useState<PendingApproval[]>(() => loadPending());
  const [paste, setPaste] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const enabled = isWaitingEnabled();

  useEffect(() => { savePending(pending); }, [pending]);

  const importSms = () => {
    const parsed = parseSmsBatch(paste);
    if (!parsed.length) {
      toast({ title: 'No amount found', description: 'Paste a bank SMS with an amount like Rs.500 debited.' });
      return;
    }
    setPending((prev) => [...parsed, ...prev]);
    setPaste('');
    toast({ title: `${parsed.length} waiting`, description: 'Check and approve below.' });
  };

  const approveOne = async (item: PendingApproval): Promise<boolean> => {
    if (item.type === 'income') {
      const ok = await addIncome({
        amount: item.amount,
        date: item.date,
        category: (INCOME_CATEGORIES.includes(item.category) ? item.category : 'Custom') as never,
        paymentMode: item.paymentMode,
        notes: `${item.note} · ${item.source}`,
      });
      return ok !== false;
    }
    const result = await addExpense({
      amount: item.amount,
      date: item.date,
      category: item.category,
      subcategory: '',
      paymentMode: item.paymentMode,
      notes: `${item.note} · ${item.source}`,
    });
    return result !== undefined;
  };

  const handleAdd = async (item: PendingApproval) => {
    setBusy(true);
    try {
      const ok = await approveOne(item);
      if (ok) {
        setPending((prev) => prev.filter((p) => p.id !== item.id));
        toast({ title: 'Added', description: `${item.note} ${inr(item.amount)} recorded.` });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAll = async () => {
    setBusy(true);
    const remaining: PendingApproval[] = [];
    let added = 0;
    try {
      for (const item of pending) {
        // Sequential so account balances/limits stay correct.
        // eslint-disable-next-line no-await-in-loop
        const ok = await approveOne(item);
        if (ok) added += 1;
        else remaining.push(item);
      }
      setPending(remaining);
      toast({
        title: `${added} added`,
        description: remaining.length ? `${remaining.length} could not be added.` : 'Waiting list clear.',
      });
    } finally {
      setBusy(false);
    }
  };

  const updateItem = (id: string, patch: Partial<PendingApproval>) =>
    setPending((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-28 pt-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">📩 Waiting Approvals</h1>
          <p className="text-sm text-muted-foreground">SMS, GPay and PhonePe entries waiting for your OK.</p>
        </div>
        {pending.length > 0 && (
          <span className="rounded-full bg-amber-500 px-3 py-1 text-sm font-bold text-black">
            {pending.length} pending
          </span>
        )}
      </div>

      {!enabled && (
        <p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          Waiting Approvals is OFF in Settings. Turn it on to use this page.
        </p>
      )}

      <section className="rounded-[24px] border border-border/70 bg-card p-4 shadow-sm">
        <p className="font-medium">Paste bank SMS</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Web app cannot read your SMS automatically. Copy the bank SMS and paste here — amount,
          debit/credit and category are filled for you. Paste many SMS with a blank line between each.
        </p>
        <Textarea
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder="Example: Rs.500 debited from ICICI Bank via UPI to Petrol Pump on 20-12-2026"
          className="mt-3 min-h-24"
          aria-label="Paste bank SMS"
        />
        <Button className="mt-3 h-11 w-full rounded-full font-semibold" onClick={importSms} disabled={!paste.trim()}>
          <ClipboardPaste className="mr-2 h-4 w-4" /> Add to waiting list
        </Button>
      </section>

      {pending.length === 0 ? (
        <div className="rounded-[24px] border border-border/70 bg-card p-8 text-center shadow-sm">
          <Inbox className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Nothing waiting</p>
          <p className="text-sm text-muted-foreground">Paste a bank SMS above when a payment happens.</p>
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {pending.map((item) => (
              <article key={item.id} className="rounded-[24px] border border-border/70 bg-card p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{item.note} · {item.category}</p>
                    <p className="text-sm text-muted-foreground">
                      {item.source} · {item.paymentMode} · {formatDisplayDate(item.date)}
                    </p>
                  </div>
                  <p className={`text-lg font-bold tabular-nums ${item.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {item.type === 'income' ? '+' : '−'}{inr(item.amount)}
                  </p>
                </div>

                {editingId === item.id && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <label className="text-xs text-muted-foreground">
                      Amount
                      <Input
                        type="number" inputMode="decimal" value={item.amount}
                        onChange={(e) => updateItem(item.id, { amount: Number(e.target.value) || 0 })}
                        className="mt-1 h-11" aria-label="Amount"
                      />
                    </label>
                    <label className="text-xs text-muted-foreground">
                      Category
                      <select
                        value={item.category}
                        onChange={(e) => updateItem(item.id, { category: e.target.value })}
                        className="mt-1 h-11 w-full rounded-md border border-input bg-background px-2 text-sm"
                        aria-label="Category"
                      >
                        {(item.type === 'income' ? INCOME_CATEGORIES : [...new Set([item.category, ...EXPENSE_CATEGORIES])]).map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs text-muted-foreground">
                      Type
                      <select
                        value={item.type}
                        onChange={(e) => updateItem(item.id, { type: e.target.value as PendingApproval['type'] })}
                        className="mt-1 h-11 w-full rounded-md border border-input bg-background px-2 text-sm"
                        aria-label="Type"
                      >
                        <option value="expense">Expense</option>
                        <option value="income">Income</option>
                      </select>
                    </label>
                    <label className="text-xs text-muted-foreground">
                      Date
                      <Input
                        type="date" value={item.date}
                        onChange={(e) => updateItem(item.id, { date: e.target.value })}
                        className="mt-1 h-11" aria-label="Date"
                      />
                    </label>
                  </div>
                )}

                <div className="mt-3 flex gap-2">
                  <Button className="h-11 flex-1 rounded-full font-semibold" disabled={busy || !(item.amount > 0)} onClick={() => handleAdd(item)}>
                    <Check className="mr-1 h-4 w-4" /> Add
                  </Button>
                  <Button
                    variant="outline" className="h-11 flex-1 rounded-full"
                    onClick={() => setEditingId(editingId === item.id ? null : item.id)}
                  >
                    <Pencil className="mr-1 h-4 w-4" /> {editingId === item.id ? 'Done' : 'Edit'}
                  </Button>
                  <Button
                    variant="outline" className="h-11 flex-1 rounded-full"
                    disabled={busy}
                    onClick={() => setPending((prev) => prev.filter((p) => p.id !== item.id))}
                  >
                    <Trash2 className="mr-1 h-4 w-4" /> Ignore
                  </Button>
                </div>
              </article>
            ))}
          </div>

          <Button
            className="h-12 w-full rounded-full bg-gradient-to-r from-emerald-600 to-amber-500 text-base font-bold text-white"
            disabled={busy}
            onClick={handleApproveAll}
          >
            Approve All ({pending.length})
          </Button>
        </>
      )}
    </div>
  );
};
