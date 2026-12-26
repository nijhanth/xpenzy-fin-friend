import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { FormDialog } from '@/components/ui/form-dialog';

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


type MapKind = 'expense' | 'income' | 'savings' | 'investment';
interface MapRow {
  key: string; kind: MapKind; id: string; title: string; detail: string; date: string; amount: number;
  apply: (accountId: string) => Promise<boolean>;
}
const KIND_LABEL: Record<MapKind, string> = {
  expense: 'Expense', income: 'Income', savings: 'Savings', investment: 'Investment',
};

/**
 * Unified bulk mapping for every old entry with no account — the
 * dialog behind the banner "Map entries" button. Same unmapped
 * definition as unmappedMoneySummary, so the count always matches
 * the banner. Savings rows map to where the money is kept
 * (destination account, allocation only); expense/investment deduct
 * and income adds once mapped, per account-first balances.
 */
export const MapEntriesDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { data, updateExpense, updateIncome, updateSavingsTransaction, updateInvestmentTransaction, updateInvestmentAssetEvent } = useFinancial();
  const { toast } = useToast();
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | MapKind>('all');
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());

  const rows = useMemo<MapRow[]>(() => {
    const goalName = (id: string) => data.savings.find((g) => g.id === id)?.name || 'Savings goal';
    const invName = (id: string) => data.investments.find((i) => i.id === id)?.name || 'Investment';
    const list: MapRow[] = [
      ...data.expenses.filter((e) => !e.accountId).map((e) => ({
        key: `expense:${e.id}`, kind: 'expense' as const, id: e.id,
        title: e.notes || e.category, detail: `${e.category} · ${e.paymentMode}`,
        date: e.date, amount: Number(e.amount || 0),
        apply: async (account: string) => updateExpense(e.id, { accountId: account }),
      })),
      ...data.income.filter((e) => !e.accountId).map((e) => ({
        key: `income:${e.id}`, kind: 'income' as const, id: e.id,
        title: e.notes || e.category, detail: `${e.category} · ${e.paymentMode}`,
        date: e.date, amount: Number(e.amount || 0),
        apply: async (account: string) => (await updateIncome(e.id, { accountId: account })) !== false,
      })),
      ...(data.savingsTransactions || [])
        .filter((e) => !e.destination_account_id && !e.account_id)
        .map((e) => ({
          key: `savings:${e.id}`, kind: 'savings' as const, id: e.id,
          title: goalName(e.savings_goal_id),
          detail: Number(e.amount || 0) < 0 ? 'Savings withdrawn' : 'Savings added',
          date: e.date, amount: Math.abs(Number(e.amount || 0)),
          apply: async (account: string) => updateSavingsTransaction(
            e.id, { account_id: account, destination_account_id: account }, false),
        })),
      ...(data.investmentTransactions || [])
        .filter((e) => Number(e.amount || 0) > 0 && !e.account_id
          && !String(e.notes || '').startsWith('Statement snapshot:'))
        .map((e) => ({
          key: `investment:${e.id}`, kind: 'investment' as const, id: e.id,
          title: invName(e.investment_id), detail: 'Investment added',
          date: e.date, amount: Number(e.amount || 0),
          apply: async (account: string) => updateInvestmentTransaction(e.id, { account_id: account }, false),
        })),
      ...(data.investmentAssetEvents || [])
        .filter((e) => (e.event_type === 'purchase' || e.event_type === 'sale') && !e.account_id)
        .map((e) => {
          const gross = Number(e.quantity || 0) * Number(e.unit_price || 0);
          const amount = e.event_type === 'purchase'
            ? gross + Number(e.fees || 0) + Number(e.taxes || 0)
            : gross - Number(e.fees || 0) - Number(e.taxes || 0);
          const { id: _id, user_id: _user, created_at: _created, ...rest } = e;
          return {
            key: `investment-event:${e.id}`, kind: 'investment' as const, id: e.id,
            title: invName(e.investment_id),
            detail: e.event_type === 'purchase' ? 'Investment purchase' : 'Investment sale',
            date: e.date, amount,
            apply: async (account: string) => updateInvestmentAssetEvent(e.id, { ...rest, account_id: account }),
          };
        }),
    ];
    return list.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [data, updateExpense, updateIncome, updateSavingsTransaction, updateInvestmentTransaction, updateInvestmentAssetEvent]);

  // Opening the dialog pre-selects everything, so Apply works in
  // two taps: choose account, tap Map.
  useEffect(() => {
    if (open) {
      setChecked(new Set(rows.map((r) => r.key)));
      setFilter('all');
      setQuery('');
    }
    // Only on open, not on every data refresh while mapping.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const activeAccounts = data.accounts.filter((a) => a.isActive);
  const selected = accountId || getDefaultAccountId(data.accounts) || activeAccounts[0]?.id || '';
  const visible = rows.filter((r) =>
    (filter === 'all' || r.kind === filter)
    && (!query || `${r.title} ${r.detail}`.toLowerCase().includes(query.toLowerCase())));
  const countFor = (kind: 'all' | MapKind) => kind === 'all' ? rows.length : rows.filter((r) => r.kind === kind).length;
  const toggle = (key: string) => setChecked((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const applySelected = async () => {
    if (busy) return;
    const targets = rows.filter((r) => checked.has(r.key));
    if (targets.length === 0) {
      toast({ title: 'Nothing selected', description: 'Tick at least one entry, then tap Map selected.', variant: 'destructive' });
      return;
    }
    if (!selected) {
      toast({ title: 'Choose an account', description: 'Add a bank, cash or wallet account first.', variant: 'destructive' });
      return;
    }
    setBusy(true);
    let done = 0;
    const failed = new Set<string>();
    for (const row of targets) {
      try {
        if (await row.apply(selected)) done += 1;
        else failed.add(row.key);
      } catch { failed.add(row.key); }
    }
    setBusy(false);
    setChecked(failed);
    toast({
      title: failed.size === 0 ? `Mapped ${done} entries` : `Mapped ${done}, ${failed.size} could not map`,
      description: failed.size === 0
        ? 'Account balances now include these entries.'
        : 'The failed entries stay selected — check the account and try again.',
      variant: failed.size === 0 ? undefined : 'destructive',
    });
    if (failed.size === 0) onClose();
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title="Map old entries"
      description={rows.length > 0
        ? `${rows.length} old ${rows.length === 1 ? 'entry has' : 'entries have'} no account. Select entries and the account they belong to.`
        : 'All entries have an account.'}
      size="lg"
      saving={busy}
      savingLabel="Mapping…"
      saveLabel={`Map selected (${checked.size})`}
      saveDisabled={rows.length === 0 || checked.size === 0 || !selected}
      onSave={() => void applySelected()}
    >
      <div className="space-y-3">
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing to map. Every entry already has an account.</p>
        ) : (<>
          <div className="flex flex-wrap gap-2">
            {(['all', 'expense', 'income', 'savings', 'investment'] as const).map((kind) => (
              <Button key={kind} type="button" size="sm" className="h-9"
                variant={filter === kind ? 'default' : 'outline'}
                onClick={() => setFilter(kind)}>
                {kind === 'all' ? 'All' : KIND_LABEL[kind]} ({countFor(kind)})
              </Button>
            ))}
          </div>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or category" className="h-11" />
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" className="h-9"
              onClick={() => setChecked(new Set(visible.map((r) => r.key)))}>
              Select shown ({visible.length})
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-9" onClick={() => setChecked(new Set())}>Clear</Button>
          </div>
          <div className="space-y-1">
            {visible.map((row) => (
              <label key={row.key} className="flex cursor-pointer items-center gap-3 rounded-xl bg-muted/50 px-3 py-2.5 text-sm">
                <input type="checkbox" className="h-5 w-5 shrink-0" checked={checked.has(row.key)} onChange={() => toggle(row.key)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{row.title}</span>
                  <span className="block text-xs text-muted-foreground">{KIND_LABEL[row.kind]} · {row.detail} · {row.date}</span>
                </span>
                <span className="shrink-0 font-semibold">₹{Math.round(row.amount).toLocaleString('en-IN')}</span>
              </label>
            ))}
            {visible.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">No entries match.</p>}
          </div>
          <div>
            <label htmlFor="map-entries-account" className="mb-1.5 block text-sm font-medium">Map to account</label>
            <select id="map-entries-account" value={selected} onChange={(e) => setAccountId(e.target.value)}
              className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm">
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}{a.isDefault ? ' (default)' : ''}</option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Expense and investment will deduct from this account, income will add, savings will show as kept in it.
            </p>
          </div>
        </>)}
      </div>
    </FormDialog>
  );
};
