import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { getDefaultAccountId } from '@/lib/financialAccounts';

export const BulkAccountMap = ({ type }: { type: 'expense' | 'income' }) => {
  const { data, updateExpense, updateIncome } = useFinancial();
  const { toast } = useToast();
  const [accountId, setAccountId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const unmapped = useMemo(
    () => (type === 'expense' ? data.expenses : data.income).filter((e) => !e.accountId),
    [data, type],
  );
  if (unmapped.length === 0 || data.accounts.length === 0) return null;
  const selected = accountId || getDefaultAccountId(data.accounts) || data.accounts[0]?.id || '';
  const mapAll = async () => {
    if (!selected || busy) return;
    setBusy(true);
    let done = 0;
    for (const entry of unmapped) {
      try {
        if (type === 'expense') { if (await updateExpense(entry.id, { accountId: selected })) done += 1; }
        else { await updateIncome(entry.id, { accountId: selected }); done += 1; }
      } catch { /* keep going */ }
    }
    setBusy(false);
    toast({ title: `Mapped ${done} ${type} entries`, description: 'Account name will now show in each row.' });
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-primary/25 bg-primary/5 p-3 sm:flex-row sm:items-center">
      <p className="flex-1 text-sm font-medium">{unmapped.length} old {type} entries have no account</p>
      <select value={selected} onChange={(e) => setAccountId(e.target.value)} aria-label="Map to account"
        className="h-11 rounded-md border border-input bg-background px-3 text-sm">
        {data.accounts.filter((a) => a.isActive).map((a) => (
          <option key={a.id} value={a.id}>{a.name}{a.isDefault ? ' (default)' : ''}</option>
        ))}
      </select>
      <Button className="h-11" onClick={() => void mapAll()} disabled={busy || !selected}>
        {busy ? 'Mapping…' : `Map all ${unmapped.length}`}
      </Button>
    </div>
  );
};
