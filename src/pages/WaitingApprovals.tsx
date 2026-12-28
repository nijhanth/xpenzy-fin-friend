import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ClipboardPaste, Inbox, Mail, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { formatDisplayDate } from '@/lib/dateFormat';
import { DEFAULT_EXPENSE_CATEGORIES } from '@/lib/expenseCategories';
import { resolveCategory } from '@/lib/categoryTaxonomy';
import {
  PendingApproval, isWaitingEnabled, loadPending, parseSmsBatch, savePending,
} from '@/lib/waitingApprovals';
import {
  EmailConnection, approvalFingerprint, bankLabel, fetchEmailConnections,
  fetchRemotePending, forwardAddress, learnFromConfirm, loadBankMappings,
  loadEmailConnections,
  looksDuplicate, parseBankEmail, pullMerchantRules, resolveRemotePending,
  ruleForMerchant, setMerchantTrusted, visibleConnections,
} from '@/lib/emailForward';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Gift', 'Investment', 'Business', 'Custom'];
const EXPENSE_CATEGORIES = [...DEFAULT_EXPENSE_CATEGORIES, 'Petrol', 'Groceries', 'Rent', 'Gym', 'EMI', 'Insurance'];

/**
 * Waiting Approvals: bank/UPI entries from forwarded email (DB) and pasted
 * SMS/email (this phone). Nothing saves until Confirm, except trusted
 * merchants when the user turned trusted auto-save ON in Settings.
 */
export const WaitingApprovals = () => {
  const { addExpense, addIncome, data } = useFinancial();
  const { toast } = useToast();
  const [localPending, setLocalPending] = useState<PendingApproval[]>(() => loadPending());
  const [remotePending, setRemotePending] = useState<PendingApproval[]>([]);
  const [paste, setPaste] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const enabled = isWaitingEnabled();
  const [connections, setConnections] = useState<EmailConnection[]>(
    () => visibleConnections(loadEmailConnections()),
  );
  const accounts = useMemo(() => data.accounts.filter((a) => a.isActive), [data.accounts]);

  useEffect(() => { savePending(localPending); }, [localPending]);

  const refreshRemote = useCallback(async () => {
    setRefreshing(true);
    try {
      await pullMerchantRules();
      const { connections: loaded } = await fetchEmailConnections();
      setConnections(visibleConnections(loaded));
      setRemotePending(await fetchRemotePending());
    } finally { setRefreshing(false); }
  }, []);

  useEffect(() => { void refreshRemote(); }, [refreshRemote]);

  /** Guess account: learned rule, then last-4 match, then bank name, then default. */
  const guessAccountId = useCallback((item: PendingApproval): string | null => {
    if (item.accountId && accounts.some((a) => a.id === item.accountId)) return item.accountId;
    const rule = ruleForMerchant(item.merchant);
    if (rule?.accountId && accounts.some((a) => a.id === rule.accountId)) return rule.accountId;
    if (item.lastFour) {
      const byLastFour = accounts.find((a) => a.lastFour === item.lastFour);
      if (byLastFour) return byLastFour.id;
    }
    if (item.needsBankMap) return null; // user selects once; we remember it
    if (item.bankHint) {
      const byBank = accounts.find((a) =>
        `${a.bankName} ${a.name}`.toLowerCase().includes(item.bankHint!.toLowerCase()));
      if (byBank) return byBank.id;
    }
    return accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? null;
  }, [accounts]);

  const pending = useMemo(() => {
    const seen = new Set<string>();
    return [...remotePending, ...localPending]
      .map((item) => ({ ...item, accountId: guessAccountId(item), fingerprint: item.fingerprint || approvalFingerprint(item) }))
      .filter((item) => {
        if (seen.has(item.fingerprint!)) return false;
        seen.add(item.fingerprint!);
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [remotePending, localPending, guessAccountId]);

  const isDuplicate = useCallback((item: PendingApproval) =>
    looksDuplicate(item, item.type === 'income' ? data.income : data.expenses),
  [data.income, data.expenses]);

  const importPaste = () => {
    const fromEmail = parseBankEmail('', paste, { mappings: loadBankMappings() });
    const parsed = fromEmail && !paste.includes('\n\n') ? [fromEmail] : parseSmsBatch(paste);
    if (!parsed.length) {
      toast({ title: 'No amount found', description: 'Paste a bank SMS/email with an amount like Rs.500 debited.' });
      return;
    }
    const fresh = parsed.filter((p) =>
      !pending.some((existing) => existing.fingerprint === approvalFingerprint(p)));
    setLocalPending((prev) => [...fresh, ...prev]);
    setPaste('');
    toast({
      title: `${fresh.length} waiting`,
      description: fresh.length < parsed.length ? 'Duplicate skipped. Check and Confirm below.' : 'Check and Confirm below.',
    });
  };

  const approveOne = async (item: PendingApproval): Promise<boolean> => {
    if (!item.accountId) { toast({ title: 'Select an account', description: 'Add a bank, cash or wallet account first, then Confirm.', variant: 'destructive' }); return false; }
    const notes = [item.merchant || item.note, item.source].filter(Boolean).join(' · ');
    if (item.type === 'income') {
      const ok = await addIncome({
        amount: item.amount,
        date: item.date,
        accountId: item.accountId ?? null,
        category: (INCOME_CATEGORIES.includes(item.category) ? item.category : 'Custom') as never,
        paymentMode: item.paymentMode,
        notes,
      });
      return ok !== false;
    }
    const result = await addExpense({
      amount: item.amount,
      date: item.date,
      accountId: item.accountId ?? null,
      category: resolveCategory(item.category).value,
      subcategory: resolveCategory(item.category).sub,
      paymentMode: item.paymentMode,
      notes,
    });
    return result !== undefined;
  };

  const removeItem = (item: PendingApproval) => {
    if (item.remote) setRemotePending((prev) => prev.filter((p) => p.id !== item.id));
    else setLocalPending((prev) => prev.filter((p) => p.id !== item.id));
  };

  const handleConfirm = async (item: PendingApproval) => {
    setBusy(true);
    try {
      const ok = await approveOne(item);
      if (!ok) return;
      learnFromConfirm(item);
      if (item.remote) await resolveRemotePending(item.id, 'approved', item);
      removeItem(item);
      toast({
        title: 'Added',
        description: item.needsBankMap && item.bankHint
          ? `${item.merchant || item.note} ${inr(item.amount)} recorded. ${bankLabel(item.bankHint, item.lastFour)} mapped to this account for next time.`
          : `${item.merchant || item.note} ${inr(item.amount)} recorded.`,
      });
    } finally { setBusy(false); }
  };

  const handleReject = async (item: PendingApproval) => {
    if (item.remote) await resolveRemotePending(item.id, 'rejected');
    removeItem(item);
  };

  const handleApproveAll = async () => {
    setBusy(true);
    let added = 0;
    try {
      for (const item of pending) {
        if (isDuplicate(item)) continue; // never bulk-save a likely duplicate
        if (!item.accountId) continue; // unmapped bank: select account first
        // Sequential so account balances/limits stay correct.
        // eslint-disable-next-line no-await-in-loop
        const ok = await approveOne(item);
        if (ok) {
          added += 1;
          learnFromConfirm(item);
          // eslint-disable-next-line no-await-in-loop
          if (item.remote) await resolveRemotePending(item.id, 'approved', item);
          removeItem(item);
        }
      }
      toast({ title: `${added} added`, description: 'Duplicates, if any, are still waiting for your check.' });
    } finally { setBusy(false); }
  };

  const updateItem = (id: string, patch: Partial<PendingApproval>) => {
    setLocalPending((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    setRemotePending((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-28 pt-4 lg:max-w-6xl lg:px-6 lg:pb-10 lg:pt-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">📩 Waiting Approvals</h1>
          <p className="text-sm text-muted-foreground">Email, SMS and UPI entries waiting for your Confirm.</p>
        </div>
        <div className="flex items-center gap-2">
          {pending.length > 0 && (
            <span className="rounded-full bg-amber-500 px-3 py-1 text-sm font-bold text-black">
              {pending.length} pending
            </span>
          )}
          <Button variant="outline" size="icon" className="h-11 w-11 rounded-full" onClick={refreshRemote} disabled={refreshing} aria-label="Refresh email entries">
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {!enabled && (
        <p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          Waiting Approvals is OFF in Settings. Turn it on to use this page.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <section className="rounded-[24px] border border-border/70 bg-card p-4 shadow-sm lg:p-5">
        <p className="flex items-center gap-2 font-medium"><Mail className="h-4 w-4" /> Email auto-add</p>
        {connections.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Connect your Gmail in Settings → Email auto-add. Bank/UPI mails
            will wait here for your Confirm.
          </p>
        ) : (
          <div className="mt-2 space-y-1.5">
            {connections.map((connection) => (
              <p key={connection.token} className="min-w-0 break-all text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  {connection.sourceEmail || 'Your Gmail'}
                </span>
                {' '}({connection.status === 'active' ? 'Active' : 'Paused'})
                {' → '}{forwardAddress(connection.token)}
                {connection.trustedAutoEnabled
                  ? ' · trusted shops auto-save'
                  : ''}
              </p>
            ))}
            <p className="text-xs text-muted-foreground">
              Setup steps are in Settings → Email auto-add.
            </p>
          </div>
        )}
      </section>

      <section className="rounded-[24px] border border-border/70 bg-card p-4 shadow-sm lg:p-5">
        <p className="font-medium">Paste bank SMS or email</p>
        <p className="mt-1 text-sm text-muted-foreground">
          No email setup yet? Copy the bank SMS/email and paste here — amount, shop,
          debit/credit and category are filled for you.
        </p>
        <Textarea
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder="Example: Rs.254 debited from ICICI Bank via UPI to ZEPTO on 22-12-2026"
          className="mt-3 min-h-24"
          aria-label="Paste bank SMS or email"
        />
        <Button className="mt-3 h-11 w-full rounded-full font-semibold" onClick={importPaste} disabled={!paste.trim()}>
          <ClipboardPaste className="mr-2 h-4 w-4" /> Add to waiting list
        </Button>
      </section>
      </div>

      {pending.length === 0 ? (
        <div className="rounded-[24px] border border-border/70 bg-card p-8 text-center shadow-sm">
          <Inbox className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Nothing waiting</p>
          <p className="text-sm text-muted-foreground">Forwarded bank/UPI mails will wait here.</p>
        </div>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
            {pending.map((item) => {
              const duplicate = isDuplicate(item);
              const account = accounts.find((a) => a.id === item.accountId);
              return (
                <article key={item.id} className="rounded-[24px] border border-border/70 bg-card p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{item.merchant || item.note} · {item.category}</p>
                      <p className="break-words text-sm text-muted-foreground">
                        {(item.bankHint || item.lastFour)
                          ? `${bankLabel(item.bankHint, item.lastFour)} · `
                          : ''}
                        {item.source} · {item.paymentMode} · {formatDisplayDate(item.date)}
                        {account ? ` · ${account.name}` : ''}
                      </p>
                      <p className="break-all text-xs text-muted-foreground">
                        via {item.sourceEmail || (item.channel === 'email' ? 'email' : item.source)}
                      </p>
                      {duplicate && (
                        <p className="mt-1 text-sm font-medium text-amber-600 dark:text-amber-400">
                          ⚠️ Looks already added — check before Confirm.
                        </p>
                      )}
                    </div>
                    <p className={`text-lg font-bold tabular-nums ${item.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {item.type === 'income' ? '+' : '−'}{inr(item.amount)}
                    </p>
                  </div>

                  {item.needsBankMap && (
                    <div className="mt-3 rounded-2xl bg-amber-500/10 p-3">
                      <p className="text-sm font-medium">
                        {bankLabel(item.bankHint, item.lastFour)} is not mapped yet
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Select its account once — next mail from this bank
                        {item.lastFour ? '' : ' (no last 4 in mail)'} will use it
                        automatically.
                      </p>
                      <select
                        value={item.accountId ?? ''}
                        onChange={(e) => updateItem(item.id, {
                          accountId: e.target.value || null,
                        })}
                        className="mt-2 h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
                        aria-label={`Account for ${bankLabel(item.bankHint, item.lastFour)}`}
                      >
                        <option value="">Select account (required)</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}{a.bankName ? ` · ${a.bankName}` : ''}
                            {a.lastFour ? ` ••${a.lastFour}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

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
                      <label className="col-span-2 text-xs text-muted-foreground">
                        Account
                        <select
                          value={item.accountId ?? ''}
                          onChange={(e) => updateItem(item.id, { accountId: e.target.value || null })}
                          className="mt-1 h-11 w-full rounded-md border border-input bg-background px-2 text-sm"
                          aria-label="Account"
                        >
                          <option value="">Select account (required)</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>{a.name}{a.bankName ? ` · ${a.bankName}` : ''}</option>
                          ))}
                        </select>
                      </label>
                      {item.merchant && (
                        <label className="col-span-2 flex min-h-11 items-center justify-between gap-3 text-sm">
                          <span>Trust {item.merchant} <span className="text-muted-foreground">(auto-save next time, if turned on in Settings)</span></span>
                          <Switch
                            checked={ruleForMerchant(item.merchant)?.trusted ?? false}
                            onCheckedChange={(on) => setMerchantTrusted(item.merchant!, on)}
                            aria-label={`Trust ${item.merchant}`}
                          />
                        </label>
                      )}
                    </div>
                  )}

                  <div className="mt-3 flex gap-2">
                    <Button className="h-11 flex-1 rounded-full font-semibold" disabled={busy || !(item.amount > 0) || !item.accountId} onClick={() => handleConfirm(item)}>
                      <Check className="mr-1 h-4 w-4" /> Confirm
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
                      onClick={() => handleReject(item)}
                    >
                      <Trash2 className="mr-1 h-4 w-4" /> Reject
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>

          <Button
            className="mx-auto block h-12 w-full rounded-full bg-gradient-to-r lg:w-96 from-emerald-600 to-amber-500 text-base font-bold text-white"
            disabled={busy}
            onClick={handleApproveAll}
          >
            Confirm All ({pending.length})
          </Button>
        </>
      )}
    </div>
  );
};
