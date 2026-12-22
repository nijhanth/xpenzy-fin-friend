import { useEffect, useState } from 'react';
import { Check, Copy, Inbox, Mail, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import {
  EmailForwardConfig, GMAIL_FILTER_QUERY, GMAIL_FILTER_STEPS,
  forwardAddress, generateToken, loadEmailConfig, loadMerchantRules,
  fetchGmailConfirmCode, saveEmailConfig, setMerchantTrusted, syncEmailConfig,
} from '@/lib/emailForward';

/**
 * Settings -> Email auto-add. Private forward address + Gmail filter steps.
 * Trusted auto-save is OFF by default; user turns it on per merchant.
 */
export const EmailAutoAdd = ({ onOpenWaiting }: { onOpenWaiting?: () => void }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<EmailForwardConfig>(() => loadEmailConfig());
  const [copied, setCopied] = useState<string | null>(null);
  const [gmailCode, setGmailCode] = useState<string | null>(null);
  const rules = loadMerchantRules();
  const address = forwardAddress(config.token);

  useEffect(() => { void syncEmailConfig(config); }, [config]);
  useEffect(() => { if (open) void fetchGmailConfirmCode().then(setGmailCode); }, [open]);

  const update = (patch: Partial<EmailForwardConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    saveEmailConfig(next);
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      toast({ title: 'Copy failed', description: text });
    }
  };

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
            <p className="text-sm text-muted-foreground">Bank/UPI mail → Waiting Approvals</p>
          </div>
        </div>
        <span className="shrink-0 text-lg text-muted-foreground">{open ? '⌃' : '›'}</span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-border/60 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Email auto-add</p>
              <p className="text-xs text-muted-foreground">Nothing saves without your Confirm.</p>
            </div>
            <Switch
              checked={config.enabled}
              onCheckedChange={(on) => update({ enabled: on })}
              aria-label="Email auto-add"
            />
          </div>

          <div>
            <p className="text-sm font-medium">Your private Xpenzy address</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-muted px-3 py-2.5 text-sm">{address}</code>
              <Button variant="outline" className="h-11 shrink-0 rounded-full" onClick={() => copy(address, 'address')}>
                {copied === 'address' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span className="ml-1">Copy</span>
              </Button>
            </div>
            <button
              type="button"
              className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs text-muted-foreground underline"
              onClick={() => update({ token: generateToken(), synced: false })}
            >
              <RefreshCw className="h-3 w-3" /> New address (old one stops working)
            </button>
            {gmailCode && (
              <p className="mt-1 rounded-xl bg-emerald-500/10 px-3 py-2 text-sm">
                Gmail confirmation code: <span className="font-bold tracking-widest">{gmailCode}</span>
              </p>
            )}
            {!config.synced && (
              <p className="text-xs text-muted-foreground">
                Address saved in this phone. It starts receiving after the email setup is switched on for Xpenzy.
              </p>
            )}
          </div>

          <div>
            <p className="text-sm font-medium">Gmail setup (one time)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              {GMAIL_FILTER_STEPS.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-muted px-3 py-2.5 text-xs">{GMAIL_FILTER_QUERY}</code>
              <Button variant="outline" className="h-11 shrink-0 rounded-full" onClick={() => copy(GMAIL_FILTER_QUERY, 'filter')}>
                {copied === 'filter' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span className="ml-1">Copy filter</span>
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Trusted shops auto-save</p>
              <p className="text-xs text-muted-foreground">
                Off by default. When on, only shops you mark Trusted below save without Confirm.
              </p>
            </div>
            <Switch
              checked={config.trustedAutoEnabled}
              onCheckedChange={(on) => update({ trustedAutoEnabled: on })}
              aria-label="Trusted shops auto-save"
            />
          </div>

          {rules.length > 0 && (
            <div>
              <p className="text-sm font-medium">Learned shops</p>
              <div className="mt-1 space-y-1">
                {rules.slice(0, 10).map((rule) => (
                  <div key={rule.merchantKey} className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-muted/60 px-3 py-1.5">
                    <p className="min-w-0 truncate text-sm">
                      {rule.merchant} <span className="text-muted-foreground">→ {rule.category}</span>
                    </p>
                    <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                      Trusted
                      <Switch
                        checked={rule.trusted}
                        onCheckedChange={(on) => setMerchantTrusted(rule.merchant, on)}
                        aria-label={`Trust ${rule.merchant}`}
                      />
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}

          {onOpenWaiting && (
            <Button className="h-11 w-full rounded-full font-semibold" onClick={onOpenWaiting}>
              <Inbox className="mr-2 h-4 w-4" /> Open Waiting Approvals
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
