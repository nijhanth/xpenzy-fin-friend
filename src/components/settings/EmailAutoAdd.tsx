import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check, Copy, Inbox, Landmark, Mail, Pencil, Plus, RefreshCw, Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormDialog } from '@/components/ui/form-dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import {
  BankMapping, EmailConnection, GMAIL_FILTER_QUERY, GMAIL_FILTER_STEPS,
  GMAIL_REMOVE_STEPS, addEmailConnection, bankLabel, deleteBankMapping,
  fetchEmailConnections, fetchGmailConfirmCode, forwardAddress, isValidEmail,
  loadEmailConnections, loadBankMappings, loadMerchantRules,
  mappingsForConnection, normalizeEmail, regenerateEmailAddress,
  removeEmailConnection, saveBankMapping, setMerchantTrusted,
  syncPendingEmailChanges, updateEmailConnection, visibleConnections,
} from '@/lib/emailForward';

/**
 * Settings -> Email auto-add.
 * Connected emails list: each Gmail has its OWN private forwarding
 * address, Active/Paused status and bank mappings (bank + last 4 ->
 * Xpenzy account). Removing an email rejects future mail to its address
 * but keeps old entries/history. Trusted auto-save is OFF by default.
 */
export const EmailAutoAdd = ({ onOpenWaiting }: { onOpenWaiting?: () => void }) => {
  const { toast } = useToast();
  const { data } = useFinancial();
  const accounts = useMemo(
    () => data.accounts.filter((a) => a.isActive),
    [data.accounts],
  );
  const [open, setOpen] = useState(false);
  const [connections, setConnections] = useState<EmailConnection[]>(
    () => loadEmailConnections(),
  );
  const [mappings, setMappings] = useState<BankMapping[]>(() => loadBankMappings());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rules = loadMerchantRules();
  const visible = visibleConnections(connections);
  const activeCount = visible.filter((c) => c.status === 'active').length;

  // Dialogs
  const [emailDialog, setEmailDialog] = useState<
    { mode: 'add' } | { mode: 'label'; token: string } | null
  >(null);
  const [emailInput, setEmailInput] = useState('');
  const [emailError, setEmailError] = useState('');
  const [bankDialog, setBankDialog] = useState<{
    connection: EmailConnection; mapping?: BankMapping;
  } | null>(null);
  const [bankName, setBankName] = useState('');
  const [bankLastFour, setBankLastFour] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [bankError, setBankError] = useState('');
  const [removeTarget, setRemoveTarget] = useState<EmailConnection | null>(null);
  const [regenTarget, setRegenTarget] = useState<EmailConnection | null>(null);

  const refreshLocal = useCallback(() => {
    setConnections(loadEmailConnections());
    setMappings(loadBankMappings());
  }, []);

  const refresh = useCallback(async () => {
    const first = await fetchEmailConnections();
    setConnections(first.connections);
    setMappings(first.mappings);
    if (first.connections.some((c) => !c.synced)
      || first.mappings.some((m) => !m.synced)) {
      await syncPendingEmailChanges();
      const second = await fetchEmailConnections();
      setConnections(second.connections);
      setMappings(second.mappings);
    }
  }, []);

  useEffect(() => { if (open) void refresh(); }, [open, refresh]);

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      toast({ title: 'Copy failed', description: text });
    }
  };

  const syncedToast = (synced: boolean, title: string) => toast({
    title,
    description: synced
      ? undefined
      : 'Saved on this phone. It will sync when you are online.',
  });

  const submitEmail = async () => {
    if (!emailDialog) return;
    const email = normalizeEmail(emailInput);
    if (!isValidEmail(email)) { setEmailError('Enter a valid Gmail address.'); return; }
    setBusy(true);
    try {
      if (emailDialog.mode === 'label') {
        if (visible.some((c) => c.token !== emailDialog.token
          && normalizeEmail(c.sourceEmail) === email)) {
          setEmailError('This email is already connected.');
          return;
        }
        const synced = await updateEmailConnection(
          emailDialog.token, { sourceEmail: email },
        );
        syncedToast(synced, 'Email address saved');
      } else {
        const result = await addEmailConnection(email);
        if ('error' in result) { setEmailError(result.error); return; }
        setExpanded(result.connection.token);
        syncedToast(result.synced, `${email} connected`);
      }
      setEmailDialog(null);
      setEmailInput('');
      setEmailError('');
      refreshLocal();
      void refresh();
    } finally { setBusy(false); }
  };

  const openBankDialog = (connection: EmailConnection, mapping?: BankMapping) => {
    setBankDialog({ connection, mapping });
    setBankName(mapping?.bankName ?? '');
    setBankLastFour(mapping?.lastFour ?? '');
    setBankAccountId(mapping?.accountId ?? accounts[0]?.id ?? '');
    setBankError('');
  };

  const submitBank = async () => {
    if (!bankDialog) return;
    if (!bankName.trim()) { setBankError('Enter the bank name, like ICICI.'); return; }
    if (bankLastFour && !/^\d{4}$/.test(bankLastFour)) {
      setBankError('Last 4 must be 4 digits, or leave it empty.');
      return;
    }
    if (!bankAccountId) { setBankError('Select the Xpenzy account.'); return; }
    setBusy(true);
    try {
      const synced = await saveBankMapping({
        id: bankDialog.mapping?.id,
        emailConfigId: bankDialog.connection.id,
        connectionToken: bankDialog.connection.token,
        bankName: bankName.trim(),
        lastFour: bankLastFour || null,
        accountId: bankAccountId,
        detected: false,
      });
      syncedToast(synced, `${bankLabel(bankName.trim(), bankLastFour || null)} mapped`);
      setBankDialog(null);
      refreshLocal();
      void refresh();
    } finally { setBusy(false); }
  };

  const togglePause = async (connection: EmailConnection) => {
    setBusy(true);
    try {
      const status = connection.status === 'active' ? 'paused' : 'active';
      const synced = await updateEmailConnection(connection.token, { status });
      syncedToast(
        synced,
        status === 'paused' ? 'Paused — new mail will not come in' : 'Active again',
      );
      refreshLocal();
    } finally { setBusy(false); }
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    setBusy(true);
    try {
      const synced = await removeEmailConnection(removeTarget.token);
      toast({
        title: 'Email removed',
        description: synced
          ? 'Future mail to its private address will be rejected. Old entries stay. Please delete the Gmail filter too.'
          : 'Saved on this phone; rejection starts once it syncs. Old entries stay. Please delete the Gmail filter too.',
      });
      setRemoveTarget(null);
      refreshLocal();
    } finally { setBusy(false); }
  };

  const confirmRegen = async () => {
    if (!regenTarget) return;
    setBusy(true);
    try {
      const result = await regenerateEmailAddress(regenTarget.token);
      if (result) {
        setExpanded(result.connection.token);
        toast({
          title: 'New private address created',
          description: result.synced
            ? 'Old address stopped working. Update the Gmail forwarding address and filter to the new one.'
            : 'Saved on this phone; old address stops once it syncs. Update Gmail to the new address.',
        });
      }
      setRegenTarget(null);
      refreshLocal();
    } finally { setBusy(false); }
  };

  const accountName = (id: string | null) =>
    accounts.find((a) => a.id === id)?.name ?? 'Account removed';

  return (
    <div className="overflow-hidden rounded-[24px] border border-border/70 bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-4 text-left active:scale-[0.99]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Mail className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="font-medium">Email auto-add</p>
            <p className="truncate text-sm text-muted-foreground">
              {visible.length === 0
                ? 'Bank/UPI mail → Waiting Approvals'
                : `${visible.length} connected · ${activeCount} active`}
            </p>
          </div>
        </div>
        <span className="shrink-0 text-lg text-muted-foreground">{open ? '⌃' : '›'}</span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-border/60 p-4">
          <p className="text-xs text-muted-foreground">
            Nothing saves without your Confirm. Each Gmail gets its own
            private address, so you can see which email a bank mail came from.
          </p>

          <p className="text-sm font-medium">Connected emails</p>
          {visible.map((connection) => {
            const own = mappingsForConnection(connection, mappings);
            const mapped = own.filter((m) => m.accountId);
            const needsMap = own.filter((m) => !m.accountId);
            const address = forwardAddress(connection.token);
            const isExpanded = expanded === connection.token;
            const label = connection.sourceEmail || 'Your Gmail';
            return (
              <div
                key={connection.token}
                className="min-w-0 rounded-2xl border border-border/70 p-3"
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-all text-sm font-semibold">{label}</p>
                    <p className="text-xs text-muted-foreground">
                      {mapped.length} {mapped.length === 1 ? 'bank' : 'banks'} mapped
                      {needsMap.length > 0 && (
                        <span className="font-medium text-amber-600 dark:text-amber-400">
                          {' '}· {needsMap.length} need mapping
                        </span>
                      )}
                      {!connection.synced && ' · not synced yet'}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                    connection.status === 'active'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-muted text-muted-foreground'
                  }`}>
                    {connection.status === 'active' ? 'Active' : 'Paused'}
                  </span>
                </div>

                <div className="mt-2 flex min-w-0 items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-xl bg-muted px-3 py-2.5 text-xs">
                    {address}
                  </code>
                  <Button
                    variant="outline" className="h-11 shrink-0 rounded-full"
                    onClick={() => copy(address, connection.token)}
                    aria-label={`Copy private address for ${label}`}
                  >
                    {copied === connection.token
                      ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    <span className="ml-1">Copy</span>
                  </Button>
                </div>
                {connection.gmailConfirmCode && (
                  <p className="mt-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-sm">
                    Gmail confirmation code:{' '}
                    <span className="font-bold tracking-widest">
                      {connection.gmailConfirmCode}
                    </span>
                  </p>
                )}
                {!connection.sourceEmail && (
                  <button
                    type="button"
                    className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-primary underline"
                    onClick={() => {
                      setEmailDialog({ mode: 'label', token: connection.token });
                      setEmailInput('');
                      setEmailError('');
                    }}
                  >
                    Add its Gmail address (same private address stays)
                  </button>
                )}

                <div className="mt-1 flex flex-wrap gap-2">
                  <Button
                    variant="outline" className="h-11 rounded-full"
                    onClick={() => {
                      setExpanded(isExpanded ? null : connection.token);
                      if (!isExpanded) {
                        void fetchGmailConfirmCode(connection).then(() => refresh());
                      }
                    }}
                    aria-expanded={isExpanded}
                  >
                    <Landmark className="mr-1 h-4 w-4" />
                    Banks &amp; setup {isExpanded ? '⌃' : '›'}
                  </Button>
                  <Button
                    variant="outline" className="h-11 rounded-full" disabled={busy}
                    onClick={() => togglePause(connection)}
                  >
                    {connection.status === 'active' ? 'Pause' : 'Resume'}
                  </Button>
                  <Button
                    variant="outline" className="h-11 rounded-full text-destructive"
                    disabled={busy} onClick={() => setRemoveTarget(connection)}
                  >
                    <Trash2 className="mr-1 h-4 w-4" /> Remove
                  </Button>
                </div>

                {isExpanded && (
                  <div className="mt-3 space-y-4 border-t border-border/60 pt-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">Banks for this email</p>
                        <Button
                          variant="outline" className="h-11 shrink-0 rounded-full"
                          onClick={() => openBankDialog(connection)}
                        >
                          <Plus className="mr-1 h-4 w-4" /> Add bank
                        </Button>
                      </div>
                      {own.length === 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          No banks yet. Add one, or Xpenzy will detect it from
                          the first bank mail and ask you to map it.
                        </p>
                      ) : (
                        <div className="mt-2 space-y-1.5">
                          {own.map((mapping) => (
                            <div
                              key={mapping.id ?? `${mapping.bankName}-${mapping.lastFour ?? ''}`}
                              className="flex min-w-0 items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-1.5"
                            >
                              <p className="min-w-0 break-words text-sm">
                                <span className="font-medium">
                                  {bankLabel(mapping.bankName, mapping.lastFour)}
                                </span>
                                {mapping.accountId ? (
                                  <span className="text-muted-foreground">
                                    {' '}→ {accountName(mapping.accountId)}
                                  </span>
                                ) : (
                                  <span className="font-medium text-amber-600 dark:text-amber-400">
                                    {' '}· needs account
                                  </span>
                                )}
                              </p>
                              <span className="flex shrink-0 gap-1">
                                <Button
                                  variant="ghost" size="icon" className="h-11 w-11"
                                  onClick={() => openBankDialog(connection, mapping)}
                                  aria-label={`Edit ${bankLabel(mapping.bankName, mapping.lastFour)}`}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost" size="icon"
                                  className="h-11 w-11 text-destructive"
                                  disabled={busy}
                                  onClick={async () => {
                                    await deleteBankMapping(mapping);
                                    refreshLocal();
                                  }}
                                  aria-label={`Remove ${bankLabel(mapping.bankName, mapping.lastFour)} mapping`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <p className="text-sm font-medium">
                        Gmail setup for {label} (one time)
                      </p>
                      <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                        {GMAIL_FILTER_STEPS.map((step) => <li key={step}>{step}</li>)}
                      </ol>
                      <div className="mt-2 flex min-w-0 items-center gap-2">
                        <code className="min-w-0 flex-1 break-all rounded-xl bg-muted px-3 py-2.5 text-xs">
                          {GMAIL_FILTER_QUERY}
                        </code>
                        <Button
                          variant="outline" className="h-11 shrink-0 rounded-full"
                          onClick={() => copy(GMAIL_FILTER_QUERY, 'filter')}
                        >
                          {copied === 'filter'
                            ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                          <span className="ml-1">Copy filter</span>
                        </Button>
                      </div>
                      <button
                        type="button"
                        className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs text-muted-foreground underline"
                        onClick={() => setRegenTarget(connection)}
                      >
                        <RefreshCw className="h-3 w-3" />
                        New private address (old one stops working)
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">Trusted shops auto-save</p>
                        <p className="text-xs text-muted-foreground">
                          Off by default. Only shops you mark Trusted, with a
                          mapped bank, save without Confirm.
                        </p>
                      </div>
                      <Switch
                        checked={connection.trustedAutoEnabled}
                        disabled={busy}
                        onCheckedChange={async (on) => {
                          await updateEmailConnection(connection.token, {
                            trustedAutoEnabled: on,
                          });
                          refreshLocal();
                        }}
                        aria-label={`Trusted shops auto-save for ${label}`}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <Button
            className="h-11 w-full rounded-full font-semibold"
            onClick={() => {
              setEmailDialog({ mode: 'add' });
              setEmailInput('');
              setEmailError('');
            }}
          >
            <Plus className="mr-2 h-4 w-4" /> Add email
          </Button>

          {rules.length > 0 && (
            <div>
              <p className="text-sm font-medium">Learned shops</p>
              <div className="mt-1 space-y-1">
                {rules.slice(0, 10).map((rule) => (
                  <div
                    key={rule.merchantKey}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-muted/60 px-3 py-1.5"
                  >
                    <p className="min-w-0 truncate text-sm">
                      {rule.merchant}{' '}
                      <span className="text-muted-foreground">→ {rule.category}</span>
                    </p>
                    <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                      Trusted
                      <Switch
                        checked={rule.trusted}
                        onCheckedChange={(on) => {
                          setMerchantTrusted(rule.merchant, on);
                          refreshLocal();
                        }}
                        aria-label={`Trust ${rule.merchant}`}
                      />
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}

          {onOpenWaiting && (
            <Button
              variant="outline" className="h-11 w-full rounded-full font-semibold"
              onClick={onOpenWaiting}
            >
              <Inbox className="mr-2 h-4 w-4" /> Open Waiting Approvals
            </Button>
          )}
        </div>
      )}

      <FormDialog
        open={Boolean(emailDialog)}
        onClose={() => setEmailDialog(null)}
        title={emailDialog?.mode === 'label' ? 'Gmail address' : 'Add email'}
        description="Enter the Gmail address bank mails come to. It gets its own private Xpenzy address."
        onSave={submitEmail}
        saveLabel={emailDialog?.mode === 'label' ? 'Save address' : 'Add email'}
        saving={busy}
        dirty={Boolean(emailInput)}
      >
        <label className="block text-sm font-medium">
          Gmail address
          <Input
            type="email" inputMode="email" autoComplete="email"
            value={emailInput}
            onChange={(e) => { setEmailInput(e.target.value); setEmailError(''); }}
            placeholder="you@gmail.com"
            className="mt-1 h-11"
            aria-label="Gmail address"
          />
        </label>
        {emailError && <p className="mt-2 text-sm text-destructive">{emailError}</p>}
        <p className="mt-2 text-xs text-muted-foreground">
          After adding, copy its private address and set up the Gmail filter
          shown under that email.
        </p>
      </FormDialog>

      <FormDialog
        open={Boolean(bankDialog)}
        onClose={() => setBankDialog(null)}
        title={bankDialog?.mapping ? 'Edit bank mapping' : 'Add bank'}
        description={bankDialog
          ? `For ${bankDialog.connection.sourceEmail || 'Your Gmail'} — mail from this bank goes to the selected account.`
          : undefined}
        onSave={submitBank}
        saveLabel="Save mapping"
        saving={busy}
        dirty={bankName !== (bankDialog?.mapping?.bankName ?? '')
          || bankLastFour !== (bankDialog?.mapping?.lastFour ?? '')
          || bankAccountId !== (bankDialog?.mapping?.accountId ?? accounts[0]?.id ?? '')}
      >
        <div className="space-y-3">
          <label className="block text-sm font-medium">
            Bank name
            <Input
              value={bankName}
              onChange={(e) => { setBankName(e.target.value); setBankError(''); }}
              placeholder="ICICI"
              className="mt-1 h-11"
              aria-label="Bank name"
            />
          </label>
          <label className="block text-sm font-medium">
            Account last 4 digits <span className="font-normal text-muted-foreground">(optional)</span>
            <Input
              inputMode="numeric" maxLength={4}
              value={bankLastFour}
              onChange={(e) => {
                setBankLastFour(e.target.value.replace(/\D/g, ''));
                setBankError('');
              }}
              placeholder="1234"
              className="mt-1 h-11"
              aria-label="Account last 4 digits"
            />
          </label>
          <label className="block text-sm font-medium">
            Xpenzy account
            <select
              value={bankAccountId}
              onChange={(e) => { setBankAccountId(e.target.value); setBankError(''); }}
              className="mt-1 h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
              aria-label="Xpenzy account"
            >
              <option value="">Select account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}{a.bankName ? ` · ${a.bankName}` : ''}
                  {a.lastFour ? ` ••${a.lastFour}` : ''}
                </option>
              ))}
            </select>
          </label>
          {accounts.length === 0 && (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              Add a bank, cash or wallet account first, then map this bank.
            </p>
          )}
          {bankError && <p className="text-sm text-destructive">{bankError}</p>}
        </div>
      </FormDialog>

      <FormDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title="Remove this email?"
        description={removeTarget
          ? `${removeTarget.sourceEmail || 'Your Gmail'} · ${forwardAddress(removeTarget.token)}`
          : undefined}
        onSave={confirmRemove}
        saveLabel="Remove email"
        saving={busy}
        saveClassName="bg-destructive text-destructive-foreground hover:bg-destructive/90"
      >
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            Future mail to this private address will be rejected. Entries
            already added and waiting history stay as they are.
          </p>
          <p className="font-medium text-foreground">Also remove it in Gmail:</p>
          <ol className="list-decimal space-y-1 pl-5">
            {GMAIL_REMOVE_STEPS.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </div>
      </FormDialog>

      <FormDialog
        open={Boolean(regenTarget)}
        onClose={() => setRegenTarget(null)}
        title="New private address?"
        description={regenTarget
          ? `For ${regenTarget.sourceEmail || 'Your Gmail'}`
          : undefined}
        onSave={confirmRegen}
        saveLabel="Create new address"
        saving={busy}
      >
        <p className="text-sm text-muted-foreground">
          The old address {regenTarget && forwardAddress(regenTarget.token)}{' '}
          stops working. Bank mappings and old entries stay. Update the
          Gmail forwarding address and filter to the new address shown after.
        </p>
      </FormDialog>
    </div>
  );
};
