import type { PendingApproval } from './waitingApprovals.ts';
import { parseSms } from './waitingApprovals.ts';

/**
 * Email-forward automatic entry.
 *
 * Flow: bank/UPI email -> user's Gmail filter forwards ONLY debit/credit
 * alerts -> that Gmail's OWN private address u-<token>@add.xpenzy.in ->
 * Cloudflare Email Worker (subdomain only, Zoho MX on xpenzy.in untouched)
 * -> Supabase edge function `email-inbound` -> row in
 * email_pending_approvals -> user taps Confirm in Waiting Approvals.
 * Trusted merchants may auto-save, but that is OFF by default and only
 * after the user turns it on per merchant.
 *
 * Multi-email: each connected Gmail gets a separate token/address, its
 * own Active/Paused/Removed status and its own bank mappings
 * (bank name + last 4 -> Xpenzy account). The original single config is
 * preserved as the first connection with the same address; its
 * sourceEmail stays empty until the user labels it. Removing an email
 * only marks it removed: future mail to its address is rejected by the
 * edge function, old entries/history/mappings stay.
 *
 * Everything degrades gracefully before the SQL migrations are run:
 * connections + bank mappings + smart-learn rules live in localStorage,
 * paste-test works, and DB calls fail soft (return null / false). No
 * secrets on the client: the token is the private address itself, and
 * the edge function secret never leaves the server.
 */

export const EMAIL_FORWARD_DOMAIN = 'add.xpenzy.in';

export type EmailConnectionStatus = 'active' | 'paused' | 'removed';

/** Legacy single-config shape, kept for back-compat callers. */
export interface EmailForwardConfig {
  /** Local part token, e.g. "u-7f3ka9x2" -> u-7f3ka9x2@add.xpenzy.in */
  token: string;
  enabled: boolean;
  /** Master switch for trusted-merchant auto-save. Default OFF. */
  trustedAutoEnabled: boolean;
  /** True once the row exists in Supabase (migration run + synced). */
  synced: boolean;
}

/** One connected Gmail with its own private forwarding address. */
export interface EmailConnection extends EmailForwardConfig {
  /** email_forward_configs row id; absent until first DB sync. */
  id?: string;
  /** Gmail address the user entered (exact source shown in the app). */
  sourceEmail: string;
  status: EmailConnectionStatus;
  gmailConfirmCode?: string | null;
  lastReceivedAt?: string | null;
  createdAt?: string;
}

/** Per-email bank mapping: bank name + last 4 -> Xpenzy account. */
export interface BankMapping {
  id?: string;
  /** Connection row id (absent pre-sync; token identifies it locally). */
  emailConfigId?: string;
  /** Connection token, so local/pre-sync mappings stay attached. */
  connectionToken?: string;
  bankName: string;
  /** Null = bank known, mail had no last 4; remembered account choice. */
  lastFour: string | null;
  /** Null while detected from inbound mail but not mapped yet. */
  accountId: string | null;
  detected: boolean;
  synced?: boolean;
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
const CONNECTIONS_KEY = 'xpenzy-email-connections';
const MAPPINGS_KEY = 'xpenzy-email-bank-mappings';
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

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const isValidEmail = (email: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(email));

/** Normalized bank name for matching: "ICICI Bank" -> "icici bank". */
export const bankKey = (bankName: string) =>
  bankName.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+bank$/, '');

/** "ICICI ••1234", or just "ICICI" when the mail had no last 4. */
export function bankLabel(bankName?: string | null, lastFour?: string | null): string {
  const bank = (bankName || 'Bank').trim() || 'Bank';
  return lastFour ? `${bank} ••${lastFour}` : bank;
}

const toConnection = (raw: Record<string, unknown>): EmailConnection | null => {
  if (!raw?.token) return null;
  const status: EmailConnectionStatus =
    raw.status === 'paused' || raw.status === 'removed' ? raw.status : 'active';
  return {
    id: (raw.id as string) || undefined,
    token: String(raw.token),
    sourceEmail: typeof raw.sourceEmail === 'string' ? raw.sourceEmail : '',
    status,
    enabled: status === 'active',
    trustedAutoEnabled: raw.trustedAutoEnabled === true,
    synced: raw.synced === true,
    gmailConfirmCode: (raw.gmailConfirmCode as string) ?? null,
    lastReceivedAt: (raw.lastReceivedAt as string) ?? null,
    createdAt: (raw.createdAt as string) || undefined,
  };
};

/**
 * All connections incl. removed tombstones (UI filters removed out).
 * Migrates the legacy single config into the first connection, keeping
 * its exact token/address, the first time this runs.
 */
export function loadEmailConnections(): EmailConnection[] {
  try {
    const raw = localStorage.getItem(CONNECTIONS_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        const connections = list.map(toConnection).filter(Boolean) as EmailConnection[];
        if (connections.length) return connections;
      }
    }
  } catch { /* fall through to legacy migration */ }
  let legacy: EmailConnection | null = null;
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) {
        legacy = toConnection({
          token: parsed.token,
          status: parsed.enabled === false ? 'paused' : 'active',
          trustedAutoEnabled: parsed.trustedAutoEnabled === true,
          synced: parsed.synced === true,
        });
      }
    }
  } catch { /* fresh below */ }
  const connections = [legacy ?? {
    token: generateToken(), sourceEmail: '', status: 'active' as const,
    enabled: true, trustedAutoEnabled: false, synced: false,
  }];
  saveEmailConnections(connections);
  return connections;
}

export function saveEmailConnections(connections: EmailConnection[]) {
  localStorage.setItem(CONNECTIONS_KEY, JSON.stringify(connections));
  // Keep the legacy single-config key mirroring the first live connection
  // so older screens (and a rollback) still see the original address.
  const first = connections.find((c) => c.status !== 'removed') ?? connections[0];
  if (first) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({
      token: first.token, enabled: first.status === 'active',
      trustedAutoEnabled: first.trustedAutoEnabled, synced: first.synced,
    }));
  }
  emit();
}

/** Live connections for the Settings list (removed ones stay hidden). */
export const visibleConnections = (list: EmailConnection[]) =>
  list.filter((c) => c.status !== 'removed');

/** Legacy accessor: the first live connection as a single config. */
export function loadEmailConfig(): EmailForwardConfig {
  const first = visibleConnections(loadEmailConnections())[0]
    ?? loadEmailConnections()[0];
  return {
    token: first.token,
    enabled: first.status === 'active',
    trustedAutoEnabled: first.trustedAutoEnabled,
    synced: first.synced,
  };
}

export function saveEmailConfig(config: EmailForwardConfig) {
  const connections = loadEmailConnections();
  const idx = connections.findIndex((c) => c.token === config.token);
  const patch = {
    enabled: config.enabled,
    status: (config.enabled ? 'active' : 'paused') as EmailConnectionStatus,
    trustedAutoEnabled: config.trustedAutoEnabled,
    synced: config.synced,
  };
  if (idx >= 0) connections[idx] = { ...connections[idx], ...patch };
  else connections.unshift({ sourceEmail: '', ...patch, token: config.token });
  saveEmailConnections(connections);
}

/** Gmail search that matches bank/UPI debit-credit alerts, not all mail. */
export const GMAIL_FILTER_QUERY =
  'subject:(debited OR credited OR "UPI" OR "transaction alert" OR "payment successful") ' +
  'OR (debited OR credited) (Rs OR INR OR ₹)';

export const GMAIL_FILTER_STEPS = [
  'Open this Gmail account on a computer → Settings → See all settings → Forwarding and POP/IMAP → Add a forwarding address → paste THIS email\'s private Xpenzy address below → enter the confirmation code Xpenzy shows under this email.',
  'Settings → Filters and Blocked Addresses → Create a new filter → paste the filter text below in "Includes the words".',
  'Tick "Forward it to" and choose this email\'s private Xpenzy address. Create filter.',
  'Each Gmail you connect has its own private address — repeat with that email\'s address so Xpenzy knows which email each bank mail came from.',
  'Only bank/UPI debit-credit mails forward. Personal mail stays in Gmail.',
];

/** Steps to stop forwarding after Remove / Pause / Regenerate. */
export const GMAIL_REMOVE_STEPS = [
  'In that Gmail (computer): Settings → See all settings → Filters and Blocked Addresses → delete the Xpenzy filter.',
  'Settings → Forwarding and POP/IMAP → remove the old private Xpenzy address.',
  'Old entries already in Xpenzy stay as they are.',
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
  rememberBankMappingFromConfirm(item);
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

/**
 * Select-once-remember: confirming an entry whose bank+last4 was unmapped
 * (or whose mail had no last 4) saves that bank -> account choice for the
 * email it arrived through, so the next mail preselects the account.
 */
export function rememberBankMappingFromConfirm(item: PendingApproval) {
  if (!item.accountId || !item.bankHint) return;
  if (!item.needsBankMap && item.lastFour) return; // already mapped exactly
  const connections = loadEmailConnections();
  const visible = visibleConnections(connections);
  const connection = connections.find((c) => c.id && c.id === item.emailConfigId)
    ?? (item.sourceEmail
      ? connections.find(
        (c) => normalizeEmail(c.sourceEmail) === normalizeEmail(item.sourceEmail!),
      )
      : undefined)
    ?? (visible.length === 1 ? visible[0] : undefined);
  if (!connection) return; // several emails + unknown source: don't guess
  void saveBankMapping({
    emailConfigId: connection.id,
    connectionToken: connection.token,
    bankName: item.bankHint,
    lastFour: item.lastFour ?? null,
    accountId: item.accountId,
    detected: false,
  });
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

export interface ParseBankEmailOptions {
  /** Bank mappings for the email this arrived through (preselect account). */
  mappings?: BankMapping[];
  sourceEmail?: string;
  emailConfigId?: string;
}

/**
 * Parse a forwarded bank/UPI email (subject + body) into a pending approval.
 * Rule-based first (free); no AI call. Returns null when no amount/direction
 * is found, so non-transaction mail is dropped, never guessed. When bank
 * mappings are given, bank+last4 preselects the mapped account; an
 * unmapped bank is flagged needsBankMap so the user picks once.
 */
export function parseBankEmail(
  subject: string, body: string, options: ParseBankEmailOptions = {},
): PendingApproval | null {
  const text = `${subject}\n${body}`.replace(/\s+/g, ' ').trim();
  if (!/debit|credit|upi|paid|received|spent|withdrawn|deposited/i.test(text)) return null;
  const parsed = parseSms(text);
  if (!parsed) return null;
  const rule = ruleForMerchant(parsed.merchant);
  const mapping = matchBankMapping(options.mappings ?? [], parsed.bankHint, parsed.lastFour);
  const needsBankMap = Boolean(
    (parsed.bankHint || parsed.lastFour) && !mapping?.accountId,
  );
  return {
    ...parsed,
    channel: 'email',
    source: parsed.bankHint ? `${parsed.bankHint} email` : 'Email',
    sourceEmail: options.sourceEmail,
    emailConfigId: options.emailConfigId,
    bankMappingId: mapping?.id,
    needsBankMap,
    category: rule?.category ?? parsed.category,
    // Bank mapping wins over the learned merchant account: it is the
    // account the money actually moved in.
    accountId: mapping?.accountId ?? rule?.accountId ?? null,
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

/** Legacy sync: syncs the connection carrying this token. */
export async function syncEmailConfig(config: EmailForwardConfig): Promise<boolean> {
  const connection = loadEmailConnections().find((c) => c.token === config.token);
  if (!connection) return false;
  return syncEmailConnection({
    ...connection,
    status: config.enabled ? 'active' : 'paused',
    enabled: config.enabled,
    trustedAutoEnabled: config.trustedAutoEnabled,
  });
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
  email_config_id?: string | null;
  source_email?: string | null;
  bank_mapping_id?: string | null;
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
  sourceEmail: r.source_email ?? undefined,
  emailConfigId: r.email_config_id ?? undefined,
  bankMappingId: r.bank_mapping_id ?? undefined,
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
    const mappings = loadBankMappings();
    return (data as unknown as PendingRow[]).map((row) => {
      const item = rowToApproval(row);
      const own = mappings.filter((m) =>
        !item.emailConfigId || m.emailConfigId === item.emailConfigId);
      const mapping = matchBankMapping(own, item.bankHint, item.lastFour);
      return {
        ...item,
        bankMappingId: item.bankMappingId ?? mapping?.id,
        needsBankMap: Boolean(
          (item.bankHint || item.lastFour) && !mapping?.accountId,
        ),
        accountId: mapping?.accountId ?? item.accountId ?? null,
      };
    });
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

/** Gmail forwarding confirmation code for one connection (default: first). */
export async function fetchGmailConfirmCode(
  connection?: EmailConnection,
): Promise<string | null> {
  const target = connection ?? visibleConnections(loadEmailConnections())[0];
  if (target?.gmailConfirmCode) return target.gmailConfirmCode;
  const userId = await currentUserId();
  if (!userId || !target) return null;
  try {
    const supabase = await db();
    let query = supabase
      .from('email_forward_configs' as never)
      .select('gmail_confirm_code')
      .eq('user_id', userId);
    query = target.id
      ? query.eq('id', target.id)
      : query.eq('token', target.token);
    const { data, error } = await query.maybeSingle();
    if (error || !data) return null;
    return (data as { gmail_confirm_code?: string }).gmail_confirm_code ?? null;
  } catch { return null; }
}

/* ---------------- bank mappings (local cache + matching) ---------------- */

export function loadBankMappings(): BankMapping[] {
  try {
    const list = JSON.parse(localStorage.getItem(MAPPINGS_KEY) || '[]');
    return Array.isArray(list) ? list.filter((m) => m?.bankName) : [];
  } catch { return []; }
}

export function saveBankMappings(mappings: BankMapping[]) {
  localStorage.setItem(MAPPINGS_KEY, JSON.stringify(mappings));
  emit();
}

export const mappingBelongsTo = (m: BankMapping, c: EmailConnection) =>
  Boolean((m.emailConfigId && c.id && m.emailConfigId === c.id)
    || (m.connectionToken && m.connectionToken === c.token));

export const mappingsForConnection = (c: EmailConnection, all = loadBankMappings()) =>
  all.filter((m) => mappingBelongsTo(m, c));

const sameBankSlot = (a: BankMapping, b: BankMapping) =>
  bankKey(a.bankName) === bankKey(b.bankName)
  && (a.lastFour ?? null) === (b.lastFour ?? null)
  && Boolean(
    (a.emailConfigId && b.emailConfigId && a.emailConfigId === b.emailConfigId)
    || (a.connectionToken && b.connectionToken
      && a.connectionToken === b.connectionToken),
  );

/**
 * Match inbound bank+last4 to a mapping for that email.
 * Exact bank+last4 wins. A bank-only mapping (lastFour null, remembered
 * when a mail had no last 4) applies only to mails with no last 4 — it
 * must never swallow a different card/account of the same bank.
 */
export function matchBankMapping(
  mappings: BankMapping[],
  bankHint?: string | null,
  lastFour?: string | null,
): BankMapping | undefined {
  if (!bankHint && !lastFour) return undefined;
  const key = bankHint ? bankKey(bankHint) : null;
  if (key && lastFour) {
    const exact = mappings.find(
      (m) => bankKey(m.bankName) === key && m.lastFour === lastFour,
    );
    if (exact) return exact;
  }
  if (key && !lastFour) {
    return mappings.find((m) => bankKey(m.bankName) === key && !m.lastFour);
  }
  if (!key && lastFour) {
    const byLastFour = mappings.filter((m) => m.lastFour === lastFour);
    return byLastFour.length === 1 ? byLastFour[0] : undefined;
  }
  return undefined;
}

/* ---------------- connections + mappings: DB sync (soft-fail) ---------------- */

interface ConnectionRow {
  id?: string;
  token: string;
  source_email?: string | null;
  status?: string | null;
  enabled: boolean;
  trusted_auto_enabled: boolean;
  gmail_confirm_code?: string | null;
  last_received_at?: string | null;
  created_at?: string;
}

const rowToConnection = (r: ConnectionRow): EmailConnection => {
  const status: EmailConnectionStatus =
    r.status === 'paused' || r.status === 'removed'
      ? r.status
      : r.enabled ? 'active' : 'paused';
  return {
    id: r.id,
    token: r.token,
    sourceEmail: r.source_email ?? '',
    status,
    enabled: status === 'active',
    trustedAutoEnabled: r.trusted_auto_enabled === true,
    synced: true,
    gmailConfirmCode: r.gmail_confirm_code ?? null,
    lastReceivedAt: r.last_received_at ?? null,
    createdAt: r.created_at,
  };
};

interface MappingRow {
  id: string;
  email_config_id: string;
  bank_name: string;
  last_four: string | null;
  account_id: string | null;
  detected: boolean;
}

const rowToMapping = (r: MappingRow, connections: EmailConnection[]): BankMapping => ({
  id: r.id,
  emailConfigId: r.email_config_id,
  connectionToken: connections.find((c) => c.id === r.email_config_id)?.token,
  bankName: r.bank_name,
  lastFour: r.last_four ?? null,
  accountId: r.account_id ?? null,
  detected: r.detected === true,
  synced: true,
});

const patchLocalConnection = (token: string, patch: Partial<EmailConnection>) => {
  saveEmailConnections(loadEmailConnections().map(
    (c) => (c.token === token ? { ...c, ...patch } : c),
  ));
};

/**
 * Insert/update one connection row. True = stored in Supabase (edge
 * function will honour its status/token); false = saved on this phone
 * only (offline or migration pending) and retried on next open.
 */
export async function syncEmailConnection(
  connection: EmailConnection,
): Promise<boolean> {
  const userId = await currentUserId();
  if (!userId) return false;
  const row = {
    user_id: userId,
    token: connection.token,
    source_email: connection.sourceEmail || null,
    status: connection.status,
    enabled: connection.status === 'active',
    trusted_auto_enabled: connection.trustedAutoEnabled,
  };
  try {
    const supabase = await db();
    const table = supabase.from('email_forward_configs' as never);
    const query = connection.id
      ? table.update(row as never).eq('id', connection.id).eq('user_id', userId)
      : table.insert(row as never);
    const { data, error } = await query.select('*').maybeSingle();
    if (error) {
      // Row may already exist under this token (synced on another phone,
      // or the legacy single config): adopt it instead of duplicating.
      if (!connection.id) {
        const { data: existing } = await supabase
          .from('email_forward_configs' as never)
          .select('*').eq('user_id', userId).eq('token', connection.token)
          .maybeSingle();
        if (existing) {
          const adopted = rowToConnection(existing as unknown as ConnectionRow);
          patchLocalConnection(connection.token, { ...connection, id: adopted.id, synced: true });
          return syncEmailConnection({ ...connection, id: adopted.id });
        }
      }
      return false;
    }
    const saved = data ? rowToConnection(data as unknown as ConnectionRow) : null;
    patchLocalConnection(connection.token, {
      id: saved?.id ?? connection.id,
      synced: true,
      gmailConfirmCode: saved?.gmailConfirmCode ?? connection.gmailConfirmCode,
    });
    return true;
  } catch { return false; }
}

/**
 * Load connections + bank mappings from Supabase, merged with anything
 * saved locally but not yet synced. Falls back to the local cache
 * (legacy single config included) when offline / pre-migration.
 */
export async function fetchEmailConnections(): Promise<{
  connections: EmailConnection[];
  mappings: BankMapping[];
  fromDb: boolean;
}> {
  const local = loadEmailConnections();
  const userId = await currentUserId();
  if (!userId) return { connections: local, mappings: loadBankMappings(), fromDb: false };
  try {
    const supabase = await db();
    const { data, error } = await supabase
      .from('email_forward_configs' as never)
      .select('*').eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error || !Array.isArray(data)) {
      return { connections: local, mappings: loadBankMappings(), fromDb: false };
    }
    const remote = (data as unknown as ConnectionRow[]).map(rowToConnection);
    // Local rows the DB has never seen (added offline / pre-migration)
    // stay, marked unsynced so the UI can retry; DB rows win otherwise.
    const localOnly = local.filter(
      (c) => !remote.some((r) => r.token === c.token || (c.id && r.id === c.id)),
    ).filter((c) => remote.length === 0 || c.sourceEmail || c.synced
      || loadBankMappings().some((m) => m.connectionToken === c.token));
    // A local edit not yet synced (pause/remove/regenerate) must not be
    // overwritten by the older DB row before its retry succeeds.
    const merged = remote.map((r) => {
      const pending = local.find((c) => c.token === r.token && !c.synced);
      return pending ? { ...pending, id: r.id } : r;
    });
    const connections = [...merged, ...localOnly];
    saveEmailConnections(connections);

    let mappings = loadBankMappings();
    const { data: mappingRows, error: mappingError } = await supabase
      .from('email_bank_mappings' as never)
      .select('*').eq('user_id', userId);
    if (!mappingError && Array.isArray(mappingRows)) {
      const remoteMappings = (mappingRows as unknown as MappingRow[])
        .map((r) => rowToMapping(r, connections));
      const localOnlyMappings = mappings.filter(
        (m) => !m.synced && !remoteMappings.some((r) => sameBankSlot(r, m)),
      );
      mappings = [...remoteMappings, ...localOnlyMappings];
      saveBankMappings(mappings);
    }
    return { connections, mappings, fromDb: true };
  } catch {
    return { connections: local, mappings: loadBankMappings(), fromDb: false };
  }
}

/** Retry every locally-saved connection/mapping change. */
export async function syncPendingEmailChanges(): Promise<void> {
  for (const connection of loadEmailConnections()) {
    if (!connection.synced) {
      // Sequential: a mapping needs its connection row id first.
      // eslint-disable-next-line no-await-in-loop
      await syncEmailConnection(connection);
    }
  }
  for (const mapping of loadBankMappings()) {
    if (!mapping.synced) {
      // eslint-disable-next-line no-await-in-loop
      await saveBankMapping(mapping);
    }
  }
}

/** Add a connected Gmail with its own private forwarding address. */
export async function addEmailConnection(
  sourceEmail: string,
): Promise<{ connection: EmailConnection; synced: boolean } | { error: string }> {
  const email = normalizeEmail(sourceEmail);
  if (!isValidEmail(email)) return { error: 'Enter a valid Gmail address.' };
  const connections = loadEmailConnections();
  if (visibleConnections(connections).some(
    (c) => normalizeEmail(c.sourceEmail) === email,
  )) {
    return { error: 'This email is already connected.' };
  }
  // First connection with no label yet (legacy address): labelling it
  // keeps the existing private address instead of creating a second one.
  const legacy = visibleConnections(connections).find((c) => !c.sourceEmail);
  if (legacy && visibleConnections(connections).length === 1) {
    const labelled = { ...legacy, sourceEmail: email, synced: false };
    saveEmailConnections(connections.map(
      (c) => (c.token === legacy.token ? labelled : c),
    ));
    return { connection: labelled, synced: await syncEmailConnection(labelled) };
  }
  const connection: EmailConnection = {
    token: generateToken(), sourceEmail: email, status: 'active',
    enabled: true, trustedAutoEnabled: false, synced: false,
  };
  saveEmailConnections([...connections, connection]);
  return { connection, synced: await syncEmailConnection(connection) };
}

/** Pause / resume / label / trusted-auto for one connection. */
export async function updateEmailConnection(
  token: string, patch: Partial<EmailConnection>,
): Promise<boolean> {
  const connections = loadEmailConnections();
  const current = connections.find((c) => c.token === token);
  if (!current) return false;
  const next: EmailConnection = {
    ...current, ...patch,
    enabled: (patch.status ?? current.status) === 'active',
    synced: false,
  };
  saveEmailConnections(connections.map((c) => (c.token === token ? next : c)));
  return syncEmailConnection(next);
}

/**
 * Remove a connected email: status=removed so the edge function rejects
 * future mail to its private address. Old entries, history and bank
 * mappings are kept. The user should also delete the Gmail filter.
 */
export const removeEmailConnection = (token: string) =>
  updateEmailConnection(token, { status: 'removed', gmailConfirmCode: null });

/** New private address for one email; the old address stops working. */
export async function regenerateEmailAddress(
  token: string,
): Promise<{ connection: EmailConnection; synced: boolean } | null> {
  const connections = loadEmailConnections();
  const current = connections.find((c) => c.token === token);
  if (!current) return null;
  const next: EmailConnection = {
    ...current, token: generateToken(), gmailConfirmCode: null, synced: false,
  };
  saveEmailConnections(connections.map((c) => (c.token === token ? next : c)));
  // Mappings follow the connection, not the token text.
  saveBankMappings(loadBankMappings().map((m) => (
    m.connectionToken === token ? { ...m, connectionToken: next.token } : m
  )));
  return { connection: next, synced: await syncEmailConnection(next) };
}

/** Create/update a bank mapping (add, edit, or remember-on-confirm). */
export async function saveBankMapping(mapping: BankMapping): Promise<boolean> {
  const clean: BankMapping = {
    ...mapping,
    bankName: mapping.bankName.trim(),
    lastFour: mapping.lastFour?.replace(/\D/g, '').slice(-4) || null,
    synced: false,
  };
  if (!clean.bankName) return false;
  if (clean.lastFour && !/^\d{4}$/.test(clean.lastFour)) return false;
  const local = loadBankMappings();
  const existingLocal = local.find((m) => sameBankSlot(m, clean)
    || (clean.id && m.id === clean.id));
  const merged = { ...existingLocal, ...clean, id: clean.id ?? existingLocal?.id };
  saveBankMappings([
    merged,
    ...local.filter((m) => m !== existingLocal && !sameBankSlot(m, merged)),
  ]);

  const userId = await currentUserId();
  if (!userId) return false;
  // Mapping row needs the connection row id; sync the connection first.
  let configId = merged.emailConfigId;
  if (!configId && merged.connectionToken) {
    const connection = loadEmailConnections()
      .find((c) => c.token === merged.connectionToken);
    if (connection && await syncEmailConnection(connection)) {
      configId = loadEmailConnections()
        .find((c) => c.token === merged.connectionToken)?.id;
    }
  }
  if (!configId) return false;
  try {
    const supabase = await db();
    const row = {
      user_id: userId,
      email_config_id: configId,
      bank_name: merged.bankName,
      bank_key: bankKey(merged.bankName),
      last_four: merged.lastFour,
      account_id: merged.accountId,
      detected: merged.detected && !merged.accountId,
    };
    let existingId = merged.id;
    if (!existingId) {
      let query = supabase.from('email_bank_mappings' as never)
        .select('id').eq('user_id', userId)
        .eq('email_config_id', configId).eq('bank_key', row.bank_key);
      query = merged.lastFour
        ? query.eq('last_four', merged.lastFour)
        : query.is('last_four', null);
      const { data } = await query.maybeSingle();
      existingId = (data as { id?: string } | null)?.id;
    }
    const table = supabase.from('email_bank_mappings' as never);
    const { data, error } = await (existingId
      ? table.update(row as never).eq('id', existingId).eq('user_id', userId)
      : table.insert(row as never)
    ).select('id').maybeSingle();
    if (error) return false;
    saveBankMappings(loadBankMappings().map((m) => (
      sameBankSlot(m, merged)
        ? { ...m, id: (data as { id?: string } | null)?.id ?? existingId, emailConfigId: configId, synced: true }
        : m
    )));
    return true;
  } catch { return false; }
}

/** Remove one bank mapping; past entries keep their account. */
export async function deleteBankMapping(mapping: BankMapping): Promise<boolean> {
  saveBankMappings(loadBankMappings().filter(
    (m) => !(mapping.id && m.id === mapping.id) && !sameBankSlot(m, mapping),
  ));
  if (!mapping.id) return true;
  const userId = await currentUserId();
  if (!userId) return false;
  try {
    const supabase = await db();
    const { error } = await supabase.from('email_bank_mappings' as never)
      .delete().eq('id', mapping.id).eq('user_id', userId);
    return !error;
  } catch { return false; }
}
