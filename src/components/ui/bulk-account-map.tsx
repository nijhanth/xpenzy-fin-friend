import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { getDefaultAccountId } from '@/lib/financialAccounts';

export const BulkAccountMap = ({ type }: { type: 'expense' | 'income' }) => {
  const { data, updateExpense, updateIncome } = useFinancial();
  const { toast } = useToast();
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [payment, setPayment] = useState('all');
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const unmapped = useMemo(
    () => (type === 'expense' ? data.expenses : data.income).filter((e) => !e.accountId),
    [data, type],
  );
  const payments = useMemo(() => [...new Set(unmapped.map((e) => e.paymentMode))], [unmapped]);
  const visible = unmapped.filter((e) =>
    (payment === 'all' || e.paymentMode === payment) &&
    (!query || `${e.category} ${e.notes}`.toLowerCase().includes(query.toLowerCase())));
  if (unmapped.length === 0 || data.accounts.length === 0) return null;
  const selected = accountId || getDefaultAccountId(data.accounts) || data.accounts[0]?.id || '';
  const toggle = (id: string) => setChecked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const mapEntries = async (entries: typeof unmapped) => {
    if (busy) return;
    if (entries.length === 0) {
      toast({ title: 'Nothing selected', description: 'Tick at least one entry, then tap Map selected.', variant: 'destructive' });
      return;
    }
    if (!selected) {
      toast({ title: 'Choose an account', description: 'Pick the account these entries belong to.', variant: 'destructive' });
      return;
    }
    setBusy(true); let done = 0;
    for (const entry of entries) {
      try {
        if (type === 'expense') { if (await updateExpense(entry.id, { accountId: selected })) done += 1; }
        else { await updateIncome(entry.id, { accountId: selected }); done += 1; }
      } catch { /* keep going */ }
    }
    setBusy(false); setChecked(new Set());
    toast({ title: `Mapped ${done} ${type} entries`, description: 'Account name will now show in each row.' });
  };
  return (
    <div className="rounded-2xl border border-primary/25 bg-primary/5 p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <p className="flex-1 text-sm font-medium">{unmapped.length} old {type} entries have no account</p>
        <Button variant="outline" className="h-11" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Select & map'}</Button>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            {['all', ...payments].map((p) => (
              <Button key={p} size="sm" variant={payment === p ? 'default' : 'outline'} className="h-9"
                onClick={() => { setPayment(p); setChecked(new Set(unmapped.filter((e) => p === 'all' || e.paymentMode === p).map((e) => e.id))); }}>
                {p === 'all' ? 'All' : p} ({p === 'all' ? unmapped.length : unmapped.filter((e) => e.paymentMode === p).length})
              </Button>
            ))}
          </div>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or category" className="h-11" />
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="h-9" onClick={() => setChecked(new Set(visible.map((e) => e.id)))}>Select shown ({visible.length})</Button>
            <Button size="sm" variant="outline" className="h-9" onClick={() => setChecked(new Set())}>Clear</Button>
          </div>
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {visible.map((e) => (
              <label key={e.id} className="flex cursor-pointer items-center gap-3 rounded-xl bg-background px-3 py-2.5 text-sm">
                <input type="checkbox" className="h-5 w-5 shrink-0" checked={checked.has(e.id)} onChange={() => toggle(e.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.notes || e.category}</span>
                  <span className="block text-xs text-muted-foreground">{e.category} · {e.paymentMode} · {e.date}</span>
                </span>
                <span className="font-semibold">₹{Math.round(e.amount).toLocaleString('en-IN')}</span>
              </label>
            ))}
            {visible.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">No entries match.</p>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select value={selected} onChange={(e) => setAccountId(e.target.value)} aria-label="Map to account"
              className="h-11 flex-1 rounded-md border border-input bg-background px-3 text-sm">
              {data.accounts.filter((a) => a.isActive).map((a) => (
                <option key={a.id} value={a.id}>{a.name}{a.isDefault ? ' (default)' : ''}</option>
              ))}
            </select>
            <Button variant="outline" className="h-11" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
            <Button className="h-11" disabled={busy} aria-busy={busy}
              onClick={() => void mapEntries(unmapped.filter((e) => checked.has(e.id)))}>
              {busy ? 'Mapping…' : `Map selected (${checked.size})`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
