import React, { useEffect, useState } from 'react';
import { Repeat, Users, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';

type Rule = { id: string; name: string; amount: number; category: string; day: number; lastRun: string };
const KEY = 'xpenzy-recurring-expenses';
const load = (): Rule[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };

export const RecurringSplit: React.FC = () => {
  const { addExpense } = useFinancial();
  const { toast } = useToast();
  const [open, setOpen] = useState<'recurring' | 'split' | null>(null);
  const [rules, setRules] = useState<Rule[]>(load);
  const [name, setName] = useState(''); const [amount, setAmount] = useState(''); const [day, setDay] = useState('1');
  const [splitTotal, setSplitTotal] = useState(''); const [people, setPeople] = useState('2'); const [splitName, setSplitName] = useState('');

  useEffect(() => {
    const today = new Date(); const ym = `${today.getFullYear()}-${today.getMonth()}`;
    const due = load().filter(r => today.getDate() >= r.day && r.lastRun !== ym);
    if (!due.length) return;
    (async () => {
      for (const r of due) {
        await addExpense({ amount: r.amount, category: r.category, subcategory: '', notes: r.name, date: today.toISOString().slice(0, 10), paymentMode: 'UPI' });
      }
      const next = load().map(r => due.some(d => d.id === r.id) ? { ...r, lastRun: ym } : r);
      localStorage.setItem(KEY, JSON.stringify(next)); setRules(next);
      toast({ title: 'Recurring expense added', description: due.map(d => d.name).join(', ') });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveRule = () => {
    if (!name.trim() || !(Number(amount) > 0)) return;
    const next = [...rules, { id: crypto.randomUUID(), name: name.trim(), amount: Number(amount), category: name.trim(), day: Math.min(28, Math.max(1, Number(day) || 1)), lastRun: '' }];
    localStorage.setItem(KEY, JSON.stringify(next)); setRules(next); setName(''); setAmount('');
    toast({ title: 'Recurring expense saved', description: 'It will auto-add every month on chosen day.' });
  };
  const removeRule = (id: string) => { const next = rules.filter(r => r.id !== id); localStorage.setItem(KEY, JSON.stringify(next)); setRules(next); };
  const share = Number(splitTotal) > 0 && Number(people) > 0 ? Number(splitTotal) / Number(people) : 0;
  const addShare = async () => {
    if (!share) return;
    await addExpense({ amount: Math.round(share * 100) / 100, category: splitName.trim() || 'Split bill', subcategory: '', notes: `Split ₹${splitTotal} / ${people} people`, date: new Date().toISOString().slice(0, 10), paymentMode: 'UPI' });
    setOpen(null); toast({ title: 'Your share added', description: `₹${share.toFixed(2)} expense recorded.` });
  };

  return (
    <>
      <div className="flex gap-2">
        <Button variant="outline" className="h-11 flex-1 rounded-full" onClick={() => setOpen('recurring')}><Repeat className="mr-2 h-4 w-4" />Recurring{rules.length ? ` (${rules.length})` : ''}</Button>
        <Button variant="outline" className="h-11 flex-1 rounded-full" onClick={() => setOpen('split')}><Users className="mr-2 h-4 w-4" />Split bill</Button>
      </div>
      <Dialog open={open === 'recurring'} onOpenChange={() => setOpen(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>Recurring expenses</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Rent, subscription, EMI — auto-adds every month when you open Expenses.</p>
          {rules.map(r => (
            <div key={r.id} className="flex items-center justify-between rounded-2xl border p-3">
              <div><p className="font-medium">{r.name}</p><p className="text-sm text-muted-foreground">₹{r.amount.toLocaleString('en-IN')} · day {r.day} monthly</p></div>
              <Button variant="ghost" size="icon" aria-label={`Delete ${r.name}`} onClick={() => removeRule(r.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </div>
          ))}
          <Input placeholder="Name (e.g. Rent)" value={name} onChange={e => setName(e.target.value)} className="h-12 text-base" />
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Amount ₹" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="h-12 text-base" />
            <Input placeholder="Day (1-28)" inputMode="numeric" value={day} onChange={e => setDay(e.target.value)} className="h-12 text-base" />
          </div>
          <Button className="h-12 w-full rounded-full" onClick={saveRule}>Save recurring</Button>
        </DialogContent>
      </Dialog>
      <Dialog open={open === 'split'} onOpenChange={() => setOpen(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Split bill</DialogTitle></DialogHeader>
          <Input placeholder="Bill name (e.g. Dinner)" value={splitName} onChange={e => setSplitName(e.target.value)} className="h-12 text-base" />
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Total ₹" inputMode="decimal" value={splitTotal} onChange={e => setSplitTotal(e.target.value)} className="h-12 text-base" />
            <Input placeholder="People" inputMode="numeric" value={people} onChange={e => setPeople(e.target.value)} className="h-12 text-base" />
          </div>
          {share > 0 && <p className="rounded-2xl bg-muted p-4 text-center text-lg font-bold">Each person: ₹{share.toFixed(2)}</p>}
          <Button className="h-12 w-full rounded-full" disabled={!share} onClick={addShare}>Add my share as expense</Button>
        </DialogContent>
      </Dialog>
    </>
  );
};
