/**
 * Account common history: one timeline for every account change.
 *
 * Server truth is the account_history table, written by a database
 * trigger (see supabase/migrations/20261222235900_account_history.sql),
 * so online saves, offline-queue replay, set-default and backup
 * restore inserts are all recorded the same way.
 *
 * This module is the client mirror of that logic:
 * - diffAccountEvents() builds the same events locally, so history
 *   still shows offline and before the migration has run. Local rows
 *   carry the client event id the RPCs pass to the server, and
 *   mergeAccountHistory() dedupes local vs server by that id.
 * - synthesizedAccountHistory() covers accounts that predate any
 *   history (created + opening balance), without duplicates once a
 *   real created row exists.
 */
import type {
  AccountHistoryChange,
  AccountHistoryEvent,
  FinancialAccount,
  FinancialData,
} from '@/types/financial';

export type AccountHistoryFilter = 'all' | 'balance' | 'edit' | 'deleted';

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  savings: 'Savings account',
  current: 'Current account',
  salary: 'Salary account',
  cash: 'Cash',
  wallet: 'Wallet',
  other: 'Other',
};

export const accountTypeLabel = (value: unknown): string =>
  ACCOUNT_TYPE_LABELS[String(value || '')] || String(value || '—');

const inr = (amount: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
}).format(amount);

const clean = (value: unknown): string | null => {
  const text = typeof value === 'string' ? value.trim() : value;
  return text === '' || text === null || text === undefined ? null : String(text);
};

export const accountSnapshot = (account: FinancialAccount): Record<string, unknown> => ({
  name: account.name,
  bankName: account.bankName,
  accountType: account.accountType,
  branchName: account.branchName ?? null,
  ifscCode: account.ifscCode ?? null,
  lastFour: account.lastFour ?? null,
  openingBalance: Number(account.openingBalance || 0),
  openingBalanceDate: account.openingBalanceDate,
  isActive: account.isActive,
  isDefault: account.isDefault,
});

export interface DiffAccountOptions {
  clientEventId?: string | null;
  reason?: string | null;
  at?: string;
  linkedEntries?: number | null;
  hardDeleted?: boolean;
  idFactory?: () => string;
}

let localSeq = 0;
const defaultId = () => `local-history-${Date.now()}-${(localSeq += 1)}`;

/**
 * Events for one account change, mirroring the database trigger:
 * one row per changed aspect (balance / edit / archived / restored /
 * default), so each history filter shows exactly its own changes.
 * before=null is a create; after=null is a hard delete.
 */
export function diffAccountEvents(
  before: FinancialAccount | null,
  after: FinancialAccount | null,
  options: DiffAccountOptions = {},
): AccountHistoryEvent[] {
  const anchor = after || before;
  if (!anchor) return [];
  const at = options.at || new Date().toISOString();
  const base = {
    accountId: anchor.id,
    accountName: anchor.name,
    bankName: anchor.bankName ?? null,
    lastFour: anchor.lastFour ?? null,
    reason: clean(options.reason),
    clientEventId: options.clientEventId ?? null,
    source: 'local' as const,
    createdAt: at,
    pending: true,
  };
  const make = (
    eventType: AccountHistoryEvent['eventType'],
    category: AccountHistoryEvent['category'],
    details: AccountHistoryEvent['details'],
  ): AccountHistoryEvent => ({
    ...base,
    id: (options.idFactory || defaultId)(),
    eventType,
    category,
    details,
  });

  if (!before && after) {
    return [make('created', 'edit', {
      snapshot: accountSnapshot(after),
      openingBalance: { oldValue: null, newValue: Number(after.openingBalance || 0) },
      openingBalanceDate: { oldValue: null, newValue: after.openingBalanceDate },
    })];
  }
  if (before && !after) {
    return [make('deleted', 'deleted', {
      snapshot: accountSnapshot(before),
      hardDeleted: options.hardDeleted !== false,
      linkedEntries: options.linkedEntries ?? 0,
    })];
  }
  if (!before || !after) return [];

  const events: AccountHistoryEvent[] = [];
  if (Number(before.openingBalance || 0) !== Number(after.openingBalance || 0)
    || before.openingBalanceDate !== after.openingBalanceDate) {
    events.push(make('balance_changed', 'balance', {
      openingBalance: {
        oldValue: Number(before.openingBalance || 0),
        newValue: Number(after.openingBalance || 0),
      },
      openingBalanceDate: {
        oldValue: before.openingBalanceDate,
        newValue: after.openingBalanceDate,
      },
      // Restart = balance date moved forward ("Restart today"): older
      // entries become history already inside the new balance.
      restart: after.openingBalanceDate > before.openingBalanceDate,
    }));
  }

  const fields: Array<[keyof FinancialAccount, string]> = [
    ['name', 'Name'],
    ['bankName', 'Bank / provider'],
    ['accountType', 'Account type'],
    ['branchName', 'Branch'],
    ['ifscCode', 'IFSC'],
    ['lastFour', 'Last 4 digits'],
  ];
  const changes: AccountHistoryChange[] = [];
  for (const [field, label] of fields) {
    const oldValue = clean(before[field]);
    const newValue = clean(after[field]);
    if (oldValue !== newValue) {
      changes.push({ field: String(field), label, oldValue, newValue });
    }
  }
  if (changes.length) events.push(make('edited', 'edit', { changes }));

  if (before.isActive && !after.isActive) {
    events.push(make('archived', 'deleted', {
      snapshot: accountSnapshot(after),
      hardDeleted: false,
      linkedEntries: options.linkedEntries ?? null,
    }));
  } else if (!before.isActive && after.isActive) {
    events.push(make('restored', 'edit', { snapshot: accountSnapshot(after) }));
  }

  if (!before.isDefault && after.isDefault) {
    events.push(make('default_set', 'edit', {}));
  } else if (before.isDefault && !after.isDefault) {
    events.push(make('default_removed', 'edit', {}));
  }
  return events;
}

/**
 * Entries linked to an account in the loaded data. The server recounts
 * across every table before a hard delete, so this is the honest
 * local estimate for the confirm dialog (recurring rules / email
 * mappings live outside FinancialData and only the server sees them).
 */
export function linkedAccountEntryCount(
  data: Pick<FinancialData, 'income' | 'expenses' | 'savings' | 'savingsTransactions'
    | 'investmentTransactions' | 'investmentAssetEvents' | 'transfers'>,
  accountId: string,
): number {
  const count = (
    rows: unknown[] | undefined,
    match: (row: Record<string, unknown>) => boolean,
  ) => (rows || []).filter(
    (row) => match((row || {}) as Record<string, unknown>),
  ).length;
  return count(data.income, (row) => row.accountId === accountId)
    + count(data.expenses, (row) => row.accountId === accountId)
    + count(data.savings, (row) => row.kept_account_id === accountId)
    + count(data.savingsTransactions, (row) =>
      row.account_id === accountId
      || row.from_account_id === accountId
      || row.destination_account_id === accountId)
    + count(data.investmentTransactions, (row) => row.account_id === accountId)
    + count(data.investmentAssetEvents, (row) => row.account_id === accountId)
    + count(data.transfers, (row) =>
      row.from_account_id === accountId || row.to_account_id === accountId);
}

/** Created/opening rows for accounts with no recorded history yet. */
export function synthesizedAccountHistory(
  accounts: FinancialAccount[] | null | undefined,
): AccountHistoryEvent[] {
  return (accounts || []).filter(Boolean).map((account) => ({
    id: `synthesized-created-${account.id}`,
    accountId: account.id,
    accountName: account.name,
    bankName: account.bankName ?? null,
    lastFour: account.lastFour ?? null,
    eventType: 'created' as const,
    category: 'edit' as const,
    details: {
      snapshot: accountSnapshot(account),
      openingBalance: { oldValue: null, newValue: Number(account.openingBalance || 0) },
      openingBalanceDate: { oldValue: null, newValue: account.openingBalanceDate },
      backfilled: true,
    },
    reason: null,
    clientEventId: null,
    source: 'synthesized' as const,
    createdAt: account.createdAt || `${account.openingBalanceDate}T00:00:00.000Z`,
  }));
}

/**
 * Server + local + synthesized, newest first, no duplicates:
 * - a local row whose client event id reached the server is dropped
 *   (the server row wins, with its real timestamp);
 * - one 'created' row per account (server/backfill over local over
 *   synthesized), so backfill never doubles a real create;
 * - remaining local rows are marked pending (saved in phone).
 */
export function mergeAccountHistory(
  server: AccountHistoryEvent[],
  local: AccountHistoryEvent[],
  accounts: FinancialAccount[] | null | undefined,
): AccountHistoryEvent[] {
  const serverClientKeys = new Set(
    server
      .filter((event) => event.clientEventId)
      .map((event) => `${event.clientEventId}:${event.eventType}`),
  );
  const createdAccountIds = new Set(
    [...server, ...local]
      .filter((event) => event.eventType === 'created' && event.accountId)
      .map((event) => event.accountId as string),
  );
  const synthesized = synthesizedAccountHistory(accounts)
    .filter((event) => !event.accountId || !createdAccountIds.has(event.accountId));

  const keptLocal = local.filter((event) =>
    !(event.clientEventId
      && serverClientKeys.has(`${event.clientEventId}:${event.eventType}`)));

  const merged = [
    ...server,
    ...keptLocal.map((event) => ({ ...event, pending: true })),
    ...synthesized,
  ];

  // One created row per account: keep the most trustworthy source.
  const rank = (event: AccountHistoryEvent) =>
    event.source === 'app' || event.source === 'backfill' ? 0
      : event.source === 'local' ? 1 : 2;
  const bestCreated = new Map<string, AccountHistoryEvent>();
  for (const event of merged) {
    if (event.eventType !== 'created' || !event.accountId) continue;
    const current = bestCreated.get(event.accountId);
    if (!current || rank(event) < rank(current)) bestCreated.set(event.accountId, event);
  }
  const deduped = merged.filter((event) =>
    event.eventType !== 'created' || !event.accountId
    || bestCreated.get(event.accountId) === event);

  return deduped.sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

export function accountHistoryTitle(event: AccountHistoryEvent): string {
  switch (event.eventType) {
    case 'created': return 'Account created';
    case 'balance_changed': return event.details.restart ? 'Balance restarted' : 'Balance changed';
    case 'edited': return 'Account edited';
    case 'archived': return 'Account deleted (archived)';
    case 'deleted': return 'Account deleted';
    case 'restored': return 'Account restored';
    case 'default_set': return 'Set as default';
    case 'default_removed': return 'Removed as default';
    default: return 'Account change';
  }
}

const displayValue = (field: string, value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'accountType') return accountTypeLabel(value);
  if (field === 'lastFour') return `••${value}`;
  return String(value);
};

/** Plain old → new lines for one history row. */
export function accountHistoryLines(event: AccountHistoryEvent): string[] {
  const lines: string[] = [];
  const { details } = event;
  if (event.eventType === 'created') {
    const snapshot = details.snapshot || {};
    lines.push(`${accountTypeLabel(snapshot.accountType)}${event.bankName ? ` · ${event.bankName}` : ''}${event.lastFour ? ` · ••${event.lastFour}` : ''}`);
    if (details.openingBalance?.newValue !== null && details.openingBalance?.newValue !== undefined) {
      lines.push(`Opening balance ${inr(Number(details.openingBalance.newValue))}${details.openingBalanceDate?.newValue ? ` on ${details.openingBalanceDate.newValue}` : ''}`);
    }
    if (snapshot.isDefault) lines.push('Default account');
    if (snapshot.isActive === false) lines.push('Archived');
  }
  if (event.eventType === 'balance_changed') {
    const amount = details.openingBalance;
    const date = details.openingBalanceDate;
    if (amount && amount.oldValue !== amount.newValue) {
      lines.push(`Money in account ${inr(Number(amount.oldValue || 0))} → ${inr(Number(amount.newValue || 0))}`);
    }
    if (date && date.oldValue !== date.newValue) {
      lines.push(`Balance date ${date.oldValue || '—'} → ${date.newValue || '—'}`);
    }
    if (details.restart) {
      lines.push('Entries before the new balance date are old history and will not add or deduct again.');
    }
  }
  for (const change of details.changes || []) {
    lines.push(`${change.label}: ${displayValue(change.field, change.oldValue)} → ${displayValue(change.field, change.newValue)}`);
  }
  if (event.eventType === 'archived') {
    lines.push(details.linkedEntries
      ? `${details.linkedEntries} linked ${details.linkedEntries === 1 ? 'entry stays' : 'entries stay'} in history. Amount removed from totals. Restore anytime.`
      : 'Entries stay in history. Amount removed from totals. Restore anytime.');
  }
  if (event.eventType === 'deleted') {
    lines.push('No linked entries, so the account was permanently deleted. This history remains.');
  }
  if (event.eventType === 'restored') {
    lines.push('Available for new transactions again. Amount is back in totals.');
  }
  return lines;
}

export function filterAccountHistory(
  events: AccountHistoryEvent[],
  filter: AccountHistoryFilter,
  query: string,
): AccountHistoryEvent[] {
  const needle = query.trim().toLocaleLowerCase();
  return events.filter((event) => {
    // A created row carries the opening balance, so it belongs under
    // Balance too, not only under All/Edit.
    const inFilter = filter === 'all'
      || event.category === filter
      || (filter === 'balance' && event.eventType === 'created');
    if (!inFilter) return false;
    if (!needle) return true;
    const haystack = [
      event.accountName,
      event.bankName || '',
      event.lastFour || '',
      accountHistoryTitle(event),
      event.reason || '',
      ...accountHistoryLines(event),
    ].join(' ').toLocaleLowerCase();
    return haystack.includes(needle);
  });
}

// --- Local copy (offline + pre-migration fallback) -------------------

const localKey = (userId: string) => `xpenzy-account-history:${userId}`;
const LOCAL_CAP = 1000;

export function loadLocalAccountHistory(userId: string | null | undefined): AccountHistoryEvent[] {
  if (!userId) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(localKey(userId)) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((event) => event && typeof event.id === 'string' && event.eventType)
      : [];
  } catch {
    return [];
  }
}

export function appendLocalAccountHistory(
  userId: string | null | undefined,
  events: AccountHistoryEvent[],
): void {
  if (!userId || !events.length) return;
  try {
    const existing = loadLocalAccountHistory(userId);
    const ids = new Set(existing.map((event) => event.id));
    const next = [...events.filter((event) => !ids.has(event.id)), ...existing]
      .slice(0, LOCAL_CAP);
    localStorage.setItem(localKey(userId), JSON.stringify(next));
  } catch { /* storage full/unavailable: server history still records */ }
}

/** Drop local rows for a discarded offline change / reset. */
export function removeLocalAccountHistory(
  userId: string | null | undefined,
  match: { clientEventIds?: string[]; accountIds?: string[] },
): void {
  if (!userId) return;
  try {
    if (!match.clientEventIds?.length && !match.accountIds?.length) {
      localStorage.removeItem(localKey(userId));
      return;
    }
    const clientIds = new Set(match.clientEventIds || []);
    const accountIds = new Set(match.accountIds || []);
    const next = loadLocalAccountHistory(userId).filter((event) =>
      !(event.clientEventId && clientIds.has(event.clientEventId))
      && !(event.accountId && accountIds.has(event.accountId) && event.source === 'local'));
    localStorage.setItem(localKey(userId), JSON.stringify(next));
  } catch { /* ignore */ }
}

/** History table/RPC not migrated yet: fall back, never crash. */
export const isMissingHistorySchemaError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code || '');
  const message = String((error as { message?: unknown }).message || '');
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST202'
    || code === '42883'
    || /account_history|update_financial_account|delete_financial_account|clear_account_history/.test(message)
      && /does not exist|not find|schema cache/i.test(message);
};
