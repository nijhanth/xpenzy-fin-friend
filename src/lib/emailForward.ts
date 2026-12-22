import type { PendingApproval } from '@/lib/waitingApprovals';
import { parseSms } from '@/lib/waitingApprovals';

/**
 * Email-forward automatic entry (Phase 1).
 *
 * Flow: bank/UPI email -> user's Gmail filter forwards ONLY debit/credit
 * alerts -> private address u-<token>@add.xpenzy.in -> Cloudflare Email
 * Worker (subdomain only, Zoho MX on xpenzy.in untouched) -> Supabase edge
 * function `email-inbound` -> row in email_pending_approvals -> user taps
 * Confirm in Waiting Approvals. Trusted merchants may auto-save, but that
 * is OFF by default and only after the user turns it on per merchant.
 *
 * Everything degrades gracefully before the SQL migration is run: the
 * private address + smart-learn rules live in localStorage, paste-test
 * works, and DB calls fail soft (return null / false).
 */

export const EMAIL_FORWARD_DOMAIN = 'add.xpenzy.in';

export interface EmailForwardConfig {
  /** Local part token, e.g. "u-7f3ka9x2" -> u-7f3ka9x2@add.xpenzy.in */
  token: string;
  enabled: boolean;
  /** Master switch for trusted-merchant auto-save. Default OFF. */
  trustedAutoEnabled: boolean;
  /** True once the row exists in Supabase (migration run + synced). */
  synced: boolean;
}

export interface MerchantRule {
  merchantKey: string;
  merchant: string;
  category: string;
  accountId: string | null;
  paymentMode: PendingApproval['paymentMode'];
  trusted: boolean;
  confirmCount: number;
}

const CONFIG_KEY = 'xpenzy-email-forward-config';
const RULES_KEY = 'xpenzy-email-merchant-rules';
export const EMAIL_FORWARD_EVENT = 'xpenzy-email-forward-changed';

const emit = () => window.dispatchEvent(new Event(EMAIL_FORWARD_EVENT));

export function generateToken(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `u-${[...bytes].map((b) => alphabet[b % alphabet.length]).join('')}`;
}

export function forwardAddress(token: string): string {
  return `${token}@${EMAIL_FORWARD_DOMAIN}`;
}

export function loadEmailConfig(): EmailForwardConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) {
        return {
          token: parsed.token,
          enabled: parsed.enabled !== false,
          trustedAutoEnabled: parsed.trustedAutoEnabled === true,
          synced: parsed.synced === true,
        };
      }
    }
  } catch { /* fall through to fresh config */ }
  const fresh: EmailForwardConfig = {
    token: generateToken(), enabled: true, trustedAutoEnabled: false, synced: false,
  };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(fresh));
  return fresh;
}

export function saveEmailConfig(config: EmailForwardConfig) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  emit();
}

/** Gmail search that matches bank/UPI debit-credit alerts, not all mail. */
export const GMAIL_FILTER_QUERY =
  'subject:(debited OR credited OR "UPI" OR "transaction alert" OR "payment successful") ' +
  'OR (debited OR credited) (Rs OR INR OR ₹)';

export const GMAIL_FILTER_STEPS = [
  'Gmail (computer) → Settings → See all settings → Forwarding and POP/IMAP → Add a forwarding address → paste your private Xpenzy address → confirm the code Xpenzy shows in Waiting Approvals.',
  'Settings → Filters and Blocked Addresses → Create a new filter → paste the filter text below in "Has the words".',
  'Tick "Forward it to" and choose your private Xpenzy address. Create filter.',
  'Repeat in each Gmail account you use — all forward to the same private address, one Waiting list.',
  'Only bank/UPI debit-credit mails forward. Personal mail stays in Gmail.',
];

/* ---------------- smart learn (merchant -> category/account) ---------------- */

export const merchantKey = (merchant: string) =>
  merchant.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function loadMerchantRules(): MerchantRule[] {
  try {
    const list = JSON.parse(localStorage.getItem(RULES_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

export function saveMerchantRules(rules: MerchantRule[]) {
  localStorage.setItem(RULES_KEY, JSON.stringify(rules));
  emit();
}

export function ruleForMerchant(merchant?: string | null): MerchantRule | undefined {
  if (!merchant) return undefined;
  const key = merchantKey(merchant);
  return loadMerchantRules().find((r) => r.merchantKey === key);
}

/** Learn from a confirmed entry: same merchant next time = same category/account. */
export function learnFromConfirm(item: PendingApproval) {
  if (!item.merchant) return;
  const key = merchantKey(item.merchant);
  const rules = loadMerchantRules();
  const existing = rules.find((r) => r.merchantKey === key);
  const next: MerchantRule = {
    merchantKey: key,
    merchant: item.merchant,
    category: item.category,
    accountId: item.accountId ?? existing?.accountId ?? null,
    paymentMode: item.paymentMode,
    trusted: existing?.trusted ?? false,
    confirmCount: (existing?.confirmCount ?? 0) + 1,
  };
  saveMerchantRules([next, ...rules.filter((r) => r.merchantKey !== key)]);
  void syncMerchantRule(next);
}

export function setMerchantTrusted(merchant: string, trusted: boolean) {
  const key = merchantKey(merchant);
  const rules = loadMerchantRules();
  const existing = rules.find((r) => r.merchantKey === key);
  const next: MerchantRule = existing
    ? { ...existing, trusted }
    : { merchantKey: key, merchant, category: 'Other', accountId: null, paymentMode: 'UPI', trusted, confirmCount: 0 };
  saveMerchantRules([next, ...rules.filter((r) => r.merchantKey !== key)]);
  void syncMerchantRule(next);
}

/* ---------------- parsing ---------------- */

/**
 * Parse a forwarded bank/UPI email (subject + body) into a pending approval.
 * Rule-based first (free); no AI call. Returns null when no amount/direction
 * is found, so non-transaction mail is dropped, never guessed.
 */
export function parseBankEmail(subject: string, body: string): PendingApproval | null {
  const text = `${subject}\n${body}`.replace(/\s+/g, ' ').trim();
  if (!/debit|credit|upi|paid|received|spent|withdrawn|deposited/i.test(text)) return null;
  const parsed = parseSms(text);
  if (!parsed) return null;
  const rule = ruleForMerchant(parsed.merchant);
  return {
    ...parsed,
    channel: 'email',
    source: parsed.bankHint ? `${parsed.bankHint} email` : 'Email',
    category: rule?.category ?? parsed.category,
    accountId: rule?.accountId ?? null,
    paymentMode: rule?.paymentMode ?? parsed.paymentMode,
    trusted: rule?.trusted ?? false,
  };
}

/** Stable fingerprint for duplicate detection (same money, same day, same shop). */
export function approvalFingerprint(item: Pick<PendingApproval, 'type' | 'amount' | 'date' | 'merchant' | 'reference'>): string {
  if (item.reference) return `ref:${item.reference.toLowerCase()}`;
  return [item.type, item.amount.toFixed(2), item.date, merchantKey(item.merchant || '')].join('|');
}

export interface ExistingEntryLike {
  amount: number;
  date: string;
  notes?: string;
  category?: string;
}

/** True when an already-saved entry looks like this pending one. */
export function looksDuplicate(item: PendingApproval, existing: ExistingEntryLike[]): boolean {
  const key = merchantKey(item.merchant || '');
  return existing.some((e) =>
    Math.abs(e.amount - item.amount) < 0.01
    && e.date === item.date
    && (!key || merchantKey(e.notes || '').includes(key) || merchantKey(e.category || '') === merchantKey(item.category)));
}

/* ---------------- Supabase sync (soft-fail before migration) ---------------- */

// Lazy import keeps the parser pure/testable outside Vite.
async function db() {
  const { supabase } = await import('@/integrations/supabase/client');
  return supabase;
}

async function currentUserId(): Promise<string | null> {
  try {
    const supabase = await db();
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  } catch { return null; }
}

/** Create/update the user's forward config row. False = migration not run yet. */
export async function syncEmailConfig(config: EmailForwardConfig): Promise<boolean> {
  const userId = await currentUserId();
  if (!userId) return false;
  try {
    const supabase = await db();
    const { error } = await supabase.from('email_forward_configs' as never).upsert({
      user_id: userId,
      token: config.token,
      enabled: config.enabled,
      trusted_auto_enabled: config.trustedAutoEnabled,
    } as never, { onConflict: 'user_id' } as never);
    if (error) return false;
    if (!config.synced) saveEmailConfig({ ...config, synced: true });
    return true;
  } catch { return false; }
}

async function syncMerchantRule(rule: MerchantRule): Promise<boolean> {
  const userId = await currentUserId();
  if (!userId) return false;
  try {
    const supabase = await db();
    const { error } = await supabase.from('email_merchant_rules' as never).upsert({
      user_id: userId,
      merchant_key: rule.merchantKey,
      merchant: rule.merchant,
      category: rule.category,
      account_id: rule.accountId,
      payment_mode: rule.paymentMode,
      trusted: rule.trusted,
      confirm_count: rule.confirmCount,
    } as never, { onConflict: 'user_id,merchant_key' } as never);
    return !error;
  } catch { return false; }
}

/** Pull DB merchant rules into local cache (edge function learns server-side too). */
export async function pullMerchantRules(): Promise<void> {
  const userId = await currentUserId();
  if (!userId) return;
  try {
    const supabase = await db();
    const { data, error } = await supabase
      .from('email_merchant_rules' as never)
      .select('*')
      .eq('user_id', userId);
    if (error || !Array.isArray(data)) return;
    const remote: MerchantRule[] = (data as Record<string, unknown>[]).map((r) => ({
      merchantKey: String(r.merchant_key),
      merchant: String(r.merchant),
      category: String(r.category || 'Other'),
      accountId: (r.account_id as string) ?? null,
      paymentMode: (r.payment_mode as PendingApproval['paymentMode']) || 'UPI',
      trusted: r.trusted === true,
      confirmCount: Number(r.confirm_count || 0),
    }));
    const local = loadMerchantRules().filter(
      (l) => !remote.some((r) => r.merchantKey === l.merchantKey),
    );
    saveMerchantRules([...remote, ...local]);
  } catch { /* offline / migration pending */ }
}

interface PendingRow {
  id: string;
  type: 'expense' | 'income';
  amount: number;
  category: string;
  payment_mode: PendingApproval['paymentMode'];
  entry_date: string;
  merchant: string | null;
  account_id: string | null;
  bank_hint: string | null;
  last_four: string | null;
  reference: string | null;
  fingerprint: string;
  source: string;
  raw_excerpt: string;
  status: string;
  created_at: string;
}

const rowToApproval = (r: PendingRow): PendingApproval => ({
  id: r.id,
  type: r.type,
  amount: Number(r.amount),
  category: r.category,
  paymentMode: r.payment_mode,
  date: r.entry_date,
  note: r.merchant || (r.type === 'income' ? '💰 Income' : '🧾 Expense'),
  merchant: r.merchant ?? undefined,
  accountId: r.account_id,
  bankHint: r.bank_hint ?? undefined,
  lastFour: r.last_four ?? undefined,
  reference: r.reference ?? undefined,
  fingerprint: r.fingerprint,
  channel: 'email',
  source: r.source || 'Email',
  raw: r.raw_excerpt || '',
  createdAt: new Date(r.created_at).getTime(),
  remote: true,
});

/** Email entries waiting in DB. Empty when migration not run / offline. */
export async function fetchRemotePending(): Promise<PendingApproval[]> {
  const userId = await currentUserId();
  if (!userId) return [];
  try {
    const supabase = await db();
    const { data, error } = await supabase
      .from('email_pending_approvals' as never)
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error || !Array.isArray(data)) return [];
    return (data as unknown as PendingRow[]).map(rowToApproval);
  } catch { return []; }
}

/** Mark a DB pending row approved/rejected after the user acts. */
export async function resolveRemotePending(
  id: string,
  status: 'approved' | 'rejected',
  patch?: Partial<PendingApproval>,
): Promise<boolean> {
  try {
    const supabase = await db();
    const { error } = await supabase
      .from('email_pending_approvals' as never)
      .update({
        status,
        resolved_at: new Date().toISOString(),
        ...(patch ? {
          amount: patch.amount,
          category: patch.category,
          account_id: patch.accountId ?? null,
          entry_date: patch.date,
          type: patch.type,
          payment_mode: patch.paymentMode,
        } : {}),
      } as never)
      .eq('id', id);
    return !error;
  } catch { return false; }
}

/** Gmail forwarding confirmation code captured by the inbound function. */
export async function fetchGmailConfirmCode(): Promise<string | null> {
  const userId = await currentUserId();
  if (!userId) return null;
  try {
    const supabase = await db();
    const { data, error } = await supabase
      .from('email_forward_configs' as never)
      .select('gmail_confirm_code')
      .eq('user_id', userId)
      .maybeSingle();
    if (error || !data) return null;
    return (data as { gmail_confirm_code?: string }).gmail_confirm_code ?? null;
  } catch { return null; }
}
