import React, { useEffect, useRef, useState } from 'react';
import { Repeat, Users, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { getDefaultAccountId } from '@/lib/financialAccounts';

type Rule = { id: string; name: string; amount: number; category: string; day: number; lastRun: string; accountId?: string | null };
const KEY = 'xpenzy-recurring-expenses';
const load = (): Rule[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };

export const RecurringSplit: React.FC = () => {
  const { addExpense, data } = useFinancial();
  const [accountId, setAccountId] = useState<string | null>(null);
  useEffect(() => { if (!accountId) setAccountId(getDefaultAccountId(data.accounts)); }, [data.accounts, accountId]);
  const { toast } = useToast();
  const [open, setOpen] = useState<'recurring' | 'split' | null>(null);
  const [rules, setRules] = useState<Rule[]>(load);
  const [name, setName] = useState(''); const [amount, setAmount] = useState(''); const [day, setDay] = useState('1');
  const [splitTotal, setSplitTotal] = useState(''); const [people, setPeople] = useState('2'); const [splitName, setSplitName] = useState('');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Rule | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);
  const [addingShare, setAddingShare] = useState(false);
  const addingShareRef = useRef(false);

  useEffect(() => {
    const today = new Date(); const ym = `${today.getFullYear()}-${today.getMonth()}`;
    const due = load().filter(r => today.getDate() >= r.day && r.lastRun !== ym);
    if (!due.length) return;
    (async () => {
      for (const r of due) {
        const ruleAccountId = r.accountId || getDefaultAccountId(data.accounts);
        if (!ruleAccountId) continue;
        await addExpense({ amount: r.amount, category: r.category, subcategory: '', notes: r.name, date: today.toISOString().slice(0, 10), paymentMode: 'UPI', accountId: ruleAccountId });
      }
      const next = load().map(r => due.some(d => d.id === r.id) ? { ...r, lastRun: ym } : r);
      localStorage.setItem(KEY, JSON.stringify(next)); setRules(next);
      toast({ title: 'Recurring expense added', description: due.map(d => d.name).join(', ') });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveRule = () => {
    if (!name.trim()) return setRuleError('Enter a name, e.g. Rent.');
    if (!(Number(amount) > 0)) return setRuleError('Enter an amount greater than ₹0.');
    const dayNumber = Number(day);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 28) return setRuleError('Enter a day from 1 to 28.');
    if (!accountId) return setRuleError('Select an account. Add a bank, cash or wallet account first.');
    setRuleError(null);
    const next = [...rules, { id: crypto.randomUUID(), name: name.trim(), amount: Number(amount), category: name.trim(), day: dayNumber, lastRun: '', accountId }];
    localStorage.setItem(KEY, JSON.stringify(next)); setRules(next); setName(''); setAmount('');
    toast({ title: 'Recurring expense saved', description: 'It will auto-add every month on chosen day.' });
  };
  const removeRule = async (event: React.MouseEvent) => {
    event.preventDefault();
    if (!deleteTarget || deletingRule) return;
    setDeletingRule(true);
    try {
      const next = rules.filter(r => r.id !== deleteTarget.id);
      localStorage.setItem(KEY, JSON.stringify(next)); setRules(next);
      toast({ title: 'Recurring expense deleted', description: `“${deleteTarget.name}” will no longer auto-add.` });
      setDeleteTarget(null);
    } finally {
      setDeletingRule(false);
    }
  };
  const share = Number(splitTotal) > 0 && Number(people) > 0 ? Number(splitTotal) / Number(people) : 0;
  const addShare = async () => {
    if (addingShareRef.current) return;
    if (!(Number(splitTotal) > 0)) return setSplitError('Enter the total bill amount.');
    if (!(Number(people) >= 1)) return setSplitError('Enter how many people are splitting (at least 1).');
    if (!accountId) return setSplitError('Select an account. Add a bank, cash or wallet account first.');
    addingShareRef.current = true;
    setAddingShare(true); setSplitError(null);
    try {
      const added = await addExpense({ amount: Math.round(share * 100) / 100, category: splitName.trim() || 'Split bill', subcategory: '', notes: `Split ₹${splitTotal} / ${people} people`, date: new Date().toISOString().slice(0, 10), paymentMode: 'UPI', accountId });
      if (!added) return setSplitError('Could not add your share. Please try again.');
      setOpen(null); toast({ title: 'Your share added', description: `₹${share.toFixed(2)} expense recorded.` });
    } finally {
      addingShareRef.current = false;
      setAddingShare(false);
    }
  };

  return (
    <>
      <div className="flex gap-2">
        <Button variant="outline" className="h-11 flex-1 rounded-full" onClick={() => setOpen('recurring')}><Repeat className="mr-2 h-4 w-4" />Recurring{rules.length ? ` (${rules.length})` : ''}</Button>
        <Button variant="outline" className="h-11 flex-1 rounded-full" onClick={() => setOpen('split')}><Users className="mr-2 h-4 w-4" />Split bill</Button>
      </div>
      <Dialog open={open === 'recurring'} onOpenChange={(next) => { if (!next && !deleteTarget) { setOpen(null); setRuleError(null); } }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>Recurring expenses</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Rent, subscription, EMI — auto-adds every month when you open Expenses.</p>
          {rules.map(r => (
            <div key={r.id} className="flex items-center justify-between rounded-2xl border p-3">
              <div><p className="font-medium">{r.name}</p><p className="text-sm text-muted-foreground">₹{r.amount.toLocaleString('en-IN')} · day {r.day} monthly</p></div>
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label={`Delete ${r.name}`} onClick={() => setDeleteTarget(r)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </div>
          ))}
          <Input placeholder="Name (e.g. Rent)" value={name} onChange={e => setName(e.target.value)} className="h-12 text-base" />
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Amount ₹" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="h-12 text-base" />
            <Input placeholder="Day (1-28)" inputMode="numeric" value={day} onChange={e => setDay(e.target.value)} className="h-12 text-base" />
          </div>
          <AccountPicker id="recurring-account" accounts={data.accounts} value={accountId} onChange={setAccountId} required showWhenEmpty />
          {ruleError && <p role="alert" className="text-sm text-destructive">{ruleError}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="h-12 flex-1 rounded-full" onClick={() => { setOpen(null); setRuleError(null); }}>Cancel</Button>
            <Button className="h-12 flex-[1.4] rounded-full" onClick={saveRule}>Save recurring</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={open === 'split'} onOpenChange={(next) => { if (!next && !addingShareRef.current) { setOpen(null); setSplitError(null); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Split bill</DialogTitle></DialogHeader>
          <Input placeholder="Bill name (e.g. Dinner)" value={splitName} onChange={e => setSplitName(e.target.value)} className="h-12 text-base" />
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Total ₹" inputMode="decimal" value={splitTotal} onChange={e => setSplitTotal(e.target.value)} className="h-12 text-base" />
            <Input placeholder="People" inputMode="numeric" value={people} onChange={e => setPeople(e.target.value)} className="h-12 text-base" />
          </div>
          <AccountPicker id="split-account" accounts={data.accounts} value={accountId} onChange={setAccountId} required showWhenEmpty />
          {share > 0 && <p className="rounded-2xl bg-muted p-4 text-center text-lg font-bold">Each person: ₹{share.toFixed(2)}</p>}
          {splitError && <p role="alert" className="text-sm text-destructive">{splitError}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="h-12 flex-1 rounded-full" disabled={addingShare} onClick={() => { setOpen(null); setSplitError(null); }}>Cancel</Button>
            <Button className="h-12 flex-[1.4] rounded-full" disabled={addingShare} aria-busy={addingShare} onClick={addShare}>
              {addingShare ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Adding…</> : 'Add my share'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(next) => { if (!next && !deletingRule) setDeleteTarget(null); }}>
        <AlertDialogContent className="max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this recurring expense?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget ? `“${deleteTarget.name}” · ₹${deleteTarget.amount.toLocaleString('en-IN')} · day ${deleteTarget.day} every month. It will stop auto-adding. Expenses already added stay. This cannot be undone.` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row gap-2 sm:space-x-0">
            <AlertDialogCancel className="mt-0 h-11 flex-1" disabled={deletingRule}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={removeRule} disabled={deletingRule} aria-busy={deletingRule}
              className="h-11 flex-1 bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deletingRule ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />Deleting…</> : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
