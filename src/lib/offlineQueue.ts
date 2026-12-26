import { useMemo, useSyncExternalStore } from 'react';
import { currentStoredUserId, financeCacheKey, isOwnedByUser } from '@/lib/userIsolation';

// Generic offline write queue. Every finance create/update/delete that
// cannot reach the server is stored here (localStorage, survives reload),
// applied optimistically to local state by the caller, and replayed when
// connectivity returns. Replay is dependency-aware, not strict
// head-of-line: an op the server rejects stays queued and visible in the
// Pending sync list, but independent later ops still sync past it; only
// ops that depend on the rejected one (they reference its temp id, or
// change the same row) wait with it. Creates carry a client-generated
// UUID used as the row id, so a retry after an ambiguous failure cannot
// create a duplicate. Temp ids (offline-<uuid>) are mapped to server ids
// and every queued reference to them is rewritten before replay.

export type OfflineEntity =
  | 'expense' | 'income' | 'account' | 'transfer' | 'budget'
  | 'savingsGoal' | 'savingsTransaction' | 'investment'
  | 'investmentTransaction' | 'investmentAssetDetails' | 'investmentAssetEvent'
  | 'note' | 'preference' | 'profile';

export type OfflineAction = 'create' | 'update' | 'delete' | 'rpc';

export interface OfflineOp {
  opId: string;
  entity: OfflineEntity;
  action: OfflineAction;
  /** Local temp id for creates (offline-<uuid>). */
  tempId?: string;
  /** Client UUID used as the server row id for creates. */
  clientId?: string;
  /** Existing row id for update/delete (may be a temp id). */
  targetId?: string;
  payload?: Record<string, unknown>;
  /** Extra data the executor needs (e.g. invested/current after an event). */
  meta?: Record<string, unknown>;
  createdAt: number;
  userId?: string;
  /** Client operation UUID for idempotent RPCs; reused on every replay. */
  operationId?: string;
  /** An attempt was sent but its outcome is unknown (network cut). */
  uncertain?: boolean;
  /** When the uncertain attempt started (epoch ms). */
  attemptedAt?: number;
  /** Server rejected the last sync attempt; op is kept, never dropped.
   *  Raw message, for diagnostics only — the UI shows plainSyncError(). */
  syncError?: string;
  rejectedAt?: number;
  /** Snapshot of the row before an update/delete, captured at queue time
   *  so the Pending sync list can name it and Discard can put it back. */
  before?: Record<string, unknown>;
  /** Plain-words warning known at save time (e.g. plan limit may block
   *  this from syncing). Shown in the list before any rejection. */
  saveWarning?: string;
}

const QUEUE_KEY = 'xpenzy-offline-queue';
const ID_MAP_KEY = 'xpenzy-offline-id-map';

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const newClientId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });

export const tempIdFor = (clientId: string) => `offline-${clientId}`;
export const isTempId = (id: unknown): id is string =>
  typeof id === 'string' && id.startsWith('offline-');

// In-memory mirror: if localStorage is full/evicted the queue still
// survives for this session and can sync when network returns, instead
// of the save silently vanishing on close/open.
let memoryQueue: OfflineOp[] | null = null;

export const loadQueue = (): OfflineOp[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    if (!Array.isArray(parsed)) return memoryQueue ?? [];
    // Migrate the old expense/income-only shape {type,payload,tempId}.
    const stored = parsed.map((item: any) => {
      if (item && item.entity && item.action) return item as OfflineOp;
      if (item && (item.type === 'expense' || item.type === 'income')) {
        const clientId = newClientId();
        return {
          opId: newClientId(), entity: item.type, action: 'create',
          tempId: item.tempId, clientId, payload: item.payload, createdAt: Date.now(),
        } as OfflineOp;
      }
      return null;
    }).filter(Boolean) as OfflineOp[];
    // Storage lost ops the session still holds (quota/eviction): merge.
    if (memoryQueue?.length) {
      const ids = new Set(stored.map((op) => op.opId));
      return [...stored, ...memoryQueue.filter((op) => !ids.has(op.opId))];
    }
    return stored;
  } catch { return memoryQueue ?? []; }
};

const saveQueue = (queue: OfflineOp[]): boolean => {
  memoryQueue = queue;
  const write = () => {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    // Read back: iOS can silently drop writes under storage pressure.
    const check = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    return Array.isArray(check) && check.length === queue.length;
  };
  try {
    if (!write()) throw new Error('queue write lost');
  } catch {
    // Queue outranks the financial-data cache: free it and retry once.
    try {
      localStorage.removeItem('xpenzy-offline-financial-data');
      const ownerId = currentStoredUserId();
      if (ownerId) localStorage.removeItem(financeCacheKey(ownerId));
      write();
    } catch { /* memory mirror keeps it for this session */ }
  }
  emit();
  return true;
};

export const loadIdMap = (): Record<string, string> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(ID_MAP_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
};

export const rememberIdMapping = (tempId: string, serverId: string) => {
  const map = loadIdMap();
  map[tempId] = serverId;
  try { localStorage.setItem(ID_MAP_KEY, JSON.stringify(map)); } catch { /* ignore */ }
};

export const resolveId = (id: string): string => loadIdMap()[id] ?? id;

/** Rewrite any string value that references a temp id to its server id. */
export const rewriteRefs = <T,>(value: T, map: Record<string, string>): T => {
  if (typeof value === 'string') return (map[value] ?? value) as T;
  if (Array.isArray(value)) return value.map((item) => rewriteRefs(item, map)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = rewriteRefs(item, map);
    }
    return out as T;
  }
  return value;
};

/**
 * Add an op, coalescing with what is already queued:
 * - update of a queued create merges into the create payload
 * - delete of a queued create cancels it (and its updates)
 * - repeated updates of one row merge; delete drops earlier updates
 */
export const currentQueueUserId = (): string | undefined =>
  currentStoredUserId() ?? undefined;

/** Only the given user's queued ops. Another account's ops stay queued
 *  (they sync when their owner signs back in) but are never shown to,
 *  counted for, or synced under a different account. */
export const loadQueueForUser = (userId: string | null | undefined): OfflineOp[] =>
  loadQueue().filter((op) => isOwnedByUser(op, userId));

export const enqueueOp = (op: Omit<OfflineOp, 'createdAt' | 'opId'> & { opId?: string }): OfflineOp[] => {
  let queue = loadQueue();
  // Same operation queued twice (e.g. online attempt failed, then the
  // caller queued it): keep the first copy so replay sends it once.
  const ownerId = op.userId ?? currentQueueUserId();
  const dedupeId = op.operationId ?? op.opId;
  if (dedupeId && queue.some((item) => isOwnedByUser(item, ownerId)
    && (item.operationId === dedupeId || item.opId === dedupeId))) {
    return queue;
  }
  const full: OfflineOp = { ...op, userId: ownerId, opId: op.opId ?? op.operationId ?? newClientId(), createdAt: Date.now() };
  // Coalescing below must only merge into / cancel this owner's ops:
  // another account's queued rows on this phone are untouchable.
  const own = (item: OfflineOp) => isOwnedByUser(item, ownerId);

  if (op.action === 'update' && op.targetId) {
    const create = queue.find((item) => own(item) && item.action === 'create' && item.tempId === op.targetId);
    if (create) {
      create.payload = { ...(create.payload || {}), ...(op.payload || {}) };
      // The user changed a rejected op: it is a new attempt, not a
      // rejected one — clear the error so sync retries it promptly.
      delete create.syncError; delete create.rejectedAt;
      saveQueue(queue);
      return queue;
    }
    const prior = queue.find((item) => own(item) && item.action === 'update'
      && item.entity === op.entity && item.targetId === op.targetId);
    if (prior) {
      prior.payload = { ...(prior.payload || {}), ...(op.payload || {}) };
      prior.meta = { ...(prior.meta || {}), ...(op.meta || {}) };
      // Keep the earliest `before` snapshot: Discard must restore the
      // row as it was before the first queued change, not between them.
      if (!prior.before && op.before) prior.before = op.before;
      delete prior.syncError; delete prior.rejectedAt;
      saveQueue(queue);
      return queue;
    }
  }

  if (op.action === 'rpc' && (op.entity === 'preference' || op.entity === 'profile')) {
    const existing = queue.find((item) => own(item) && item.action === 'rpc' && item.entity === op.entity && item.meta?.kind === op.meta?.kind);
    if (existing) {
      existing.payload = { ...(existing.payload || {}), ...(op.payload || {}) };
      delete existing.syncError; delete existing.rejectedAt;
      saveQueue(queue);
      return queue;
    }
  }
  if (op.action === 'delete' && op.targetId) {
    const hadCreate = queue.some((item) => own(item) && item.action === 'create' && item.tempId === op.targetId);
    queue = queue.filter((item) => !(own(item) && (
      (item.action === 'create' && item.tempId === op.targetId)
      || (item.action === 'update' && item.entity === op.entity && item.targetId === op.targetId)
    )));
    if (hadCreate) {
      // Never reached the server: nothing to delete there. Also drop
      // dependent queued ops referencing the temp id (deposits into a
      // temp goal, contributions to a temp investment, linked reminder).
      queue = queue.filter((item) => !own(item) || (item.targetId !== op.targetId
        && !JSON.stringify(item.payload || {}).includes(op.targetId!)));
      saveQueue(queue);
      return queue;
    }
  }

  if (op.action === 'create' && op.tempId
    && queue.some((item) => own(item) && item.action === 'create' && item.tempId === op.tempId)) {
    return queue;
  }

  queue = [...queue, full];
  saveQueue(queue);
  return queue;
};

export const updateOp = (opId: string, patch: Partial<OfflineOp>) => {
  saveQueue(loadQueue().map((item) => (item.opId === opId ? { ...item, ...patch } : item)));
};

/** Persist that an attempt is being sent; if the app dies or the network
 *  cuts mid-request, the replay knows the outcome is uncertain and must
 *  verify / use the idempotent wrapper instead of blindly re-applying. */
export const markOpUncertain = (opId: string) => {
  updateOp(opId, { uncertain: true, attemptedAt: Date.now() });
};

// When the queue last drained to empty through a successful sync
// (removeOp is only called after the server accepts an op). The banner
// uses this to show a brief "Synced ✓" instead of silently vanishing,
// and a delete-cancelled queue (saveQueue) never triggers it.
let lastDrainedAt = 0;
export const useLastQueueDrainedAt = (): number =>
  useSyncExternalStore(subscribeQueue, () => lastDrainedAt, () => 0);

export const removeOp = (opId: string) => {
  const next = loadQueue().filter((item) => item.opId !== opId);
  // "Synced" is about the signed-in user's own queue draining; another
  // account's still-queued ops must not suppress (or fake) it.
  const ownerId = currentStoredUserId();
  if (ownerId && !next.some((item) => isOwnedByUser(item, ownerId))) lastDrainedAt = Date.now();
  saveQueue(next);
};

export const replaceQueue = (queue: OfflineOp[]) => saveQueue(queue);

export const pendingCount = () => loadQueueForUser(currentStoredUserId()).length;

export const subscribeQueue = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const usePendingSyncCount = (): number =>
  useSyncExternalStore(subscribeQueue, pendingCount, () => 0);

// 'error' = at least one op was rejected by the server and is kept for
// retry (not only the head: independent ops sync past a rejected one, so
// the rejected op can sit anywhere in the queue). The banner must say
// "could not sync yet", not "Syncing…" forever and never "offline" — a
// rejection proves the server was reachable.
export type QueueSyncState = 'none' | 'pending' | 'error';
const queueSyncState = (): QueueSyncState => {
  const queue = loadQueueForUser(currentStoredUserId());
  if (!queue.length) return 'none';
  return queue.some((op) => op.syncError) ? 'error' : 'pending';
};
export const useQueueSyncState = (): QueueSyncState =>
  useSyncExternalStore(subscribeQueue, queueSyncState, () => 'none' as QueueSyncState);

/**
 * Ids of rows of one entity that still have a queued change: the temp id
 * of a queued create, the target id of a queued update/delete, and the
 * client id a create will land as. List rows use this for the small
 * "saved in phone, will sync" clock; it clears by itself when the op is
 * removed after a successful sync. Snapshot is a joined string so
 * useSyncExternalStore sees a stable value between queue changes.
 */
const pendingEntryIdsKey = (entity: OfflineEntity): string => {
  const ids = new Set<string>();
  for (const op of loadQueueForUser(currentStoredUserId())) {
    if (op.entity !== entity) continue;
    if (op.tempId) ids.add(op.tempId);
    if (op.targetId) ids.add(op.targetId);
    if (op.clientId) ids.add(op.clientId);
  }
  return [...ids].sort().join('\n');
};
export const usePendingEntryIds = (entity: OfflineEntity): ReadonlySet<string> => {
  const key = useSyncExternalStore(
    subscribeQueue,
    () => pendingEntryIdsKey(entity),
    () => '',
  );
  return useMemo(() => new Set(key ? key.split('\n') : []), [key]);
};

// ---------------------------------------------------------------------
// Pending sync list: plain-words descriptions, edit/discard, and the
// dependency-aware sync engine. FinancialContext supplies the actual
// server executor; everything here is queue logic only, so it can be
// simulated without a server.
// ---------------------------------------------------------------------

const ENTITY_LABEL: Record<OfflineEntity, string> = {
  expense: 'Expense', income: 'Income', account: 'Account',
  transfer: 'Transfer', budget: 'Budget', savingsGoal: 'Savings goal',
  savingsTransaction: 'Savings deposit', investment: 'Investment',
  investmentTransaction: 'Investment contribution',
  investmentAssetDetails: 'Investment details',
  investmentAssetEvent: 'Investment transaction', note: 'Reminder',
  preference: 'Setting', profile: 'Profile name',
};

const firstText = (row: Record<string, unknown>, keys: string[]): string => {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
};

const firstAmount = (row: Record<string, unknown>, keys: string[]): number | null => {
  for (const key of keys) {
    const value = Number(row[key]);
    if (row[key] !== undefined && row[key] !== null && row[key] !== '' && Number.isFinite(value)) return value;
  }
  return null;
};

export const formatSyncAmount = (amount: number): string =>
  `₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * One plain line for the Pending sync list, e.g.
 * "Expense · Dinner · ₹100". Reads the payload for creates, payload over
 * the before-snapshot for updates, and the snapshot for deletes (a
 * delete payload is empty). Never shows ids or internal field names.
 */
export const describeOfflineOp = (op: OfflineOp): string => {
  const row: Record<string, unknown> = { ...(op.before || {}), ...(op.payload || {}) };
  let label = ENTITY_LABEL[op.entity] ?? 'Change';
  if (op.entity === 'savingsGoal' && op.action === 'rpc') label = op.meta?.kind === 'add_savings_money' ? 'Savings deposit' : op.meta?.kind === 'assign_existing_savings' ? 'Savings assignment' : 'Savings withdrawal';
  if (op.entity === 'investment' && op.action === 'rpc') label = 'Investment withdrawal';
  if (op.entity === 'account' && op.action === 'rpc') label = 'Default account';
  if (op.entity === 'preference' && op.meta?.kind === 'clearAiMemories') label = 'Clear AI memories';

  const name = firstText(row, [
    'notes', 'name', 'title', 'category', 'customCategory', 'subcategory',
    'bankName', 'type', 'displayName', 'unit_label',
  ]);
  // Notes like "Existing balance allocation: set X to 500" are internal
  // bookkeeping text; a short generic name reads better in the list.
  const cleanName = /^existing balance/i.test(name) ? '' : name.slice(0, 60);
  // Settings carry { theme: 'dark' }-style payloads: name the setting.
  const settingName = op.entity === 'preference' && !cleanName
    ? Object.keys(op.payload || {})[0]?.replace(/_/g, ' ')
    : '';
  const amount = firstAmount(row, [
    'amount', 'limit_amount', 'withdrawal_amount', 'proceeds_amount', 'add_amount', 'assigned_amount',
    'target', 'invested', 'openingBalance', 'total_amount',
  ]);
  const verb = op.action === 'create' ? 'New'
    : op.action === 'update' ? 'Edit'
    : op.action === 'delete' ? 'Delete' : '';
  const parts = [verb ? `${verb} ${label.toLowerCase()}` : label];
  if (cleanName && cleanName.toLowerCase() !== label.toLowerCase()) parts.push(cleanName);
  else if (settingName) parts.push(settingName);
  if (amount !== null && amount !== 0) parts.push(formatSyncAmount(amount));
  return parts.join(' · ');
};

/**
 * Turn a raw server error into one plain sentence for the user. The raw
 * message stays in op.syncError for diagnostics and is never shown:
 * Postgres/trigger text ("monthly expenses limit reached (50 records)",
 * RLS, constraint names) means nothing to a user and reads as a crash.
 */
export const plainSyncError = (raw: string | undefined | null): string => {
  const message = String(raw || '');
  const monthly = message.match(/monthly\s+(expenses|income)\s+limit reached\s*\((\d+)\s+records?\)/i);
  if (monthly) {
    const what = monthly[1].toLowerCase() === 'expenses' ? 'expenses' : 'income entries';
    return `Your plan allows ${monthly[2]} ${what} a month (IST), and that limit is full. Upgrade in Subscription for higher limits, or retry from the 1st of next month.`;
  }
  const goals = message.match(/active savings goals limit reached\s*\((\d+)\s+records?\)/i);
  if (goals) return `Your plan allows ${goals[1]} active savings goals, and that limit is full. Upgrade in Subscription, or close/delete a goal to free a slot, then retry.`;
  const investments = message.match(/investment limit reached\s*\((\d+)\s+records?\)/i);
  if (investments) return `Your plan allows ${investments[1]} investments, and that limit is full. Upgrade in Subscription, or delete an investment to free a slot, then retry.`;
  if (/read-only on your current plan/i.test(message)) {
    return 'This item is read-only on your current plan — items beyond your plan limit can be viewed, withdrawn from, or deleted, but not edited. Upgrade in Subscription, or discard this change / free a slot first.';
  }
  if (/limit reached/i.test(message)) {
    return 'Your plan limit is full, so this could not be added. Upgrade in Subscription, or retry later / free a slot first.';
  }
  if (/duplicate|already exists|unique/i.test(message)) {
    return 'Something with the same name already exists in your account. Edit the name, then retry.';
  }
  if (/foreign key|not present in table|violates.*constraint|23503/i.test(message)) {
    return 'Something this change links to is no longer in your account. Discard it, or add it again.';
  }
  if (/row-level security|permission|not authorized|42501|jwt|auth/i.test(message)) {
    return 'Your sign-in needs refreshing before this can sync. Sign in again, then retry.';
  }
  if (/check constraint|invalid input|out of range|23514|22P02/i.test(message)) {
    return 'One value in this change is not allowed. Edit it, then retry.';
  }
  if (/unsupported offline operation/i.test(message)) {
    return 'This change cannot sync from this app version. Discard it and add it again.';
  }
  return 'The server did not accept this change. It is safe in your phone — retry, edit, or discard it.';
};

/** Every string id an op references (target + payload + meta, nested). */
const referencedIds = (op: OfflineOp): Set<string> => {
  const ids = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === 'string') { ids.add(value); return; }
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  if (op.targetId) ids.add(op.targetId);
  walk(op.payload || {});
  walk(op.meta || {});
  return ids;
};

/**
 * Does `op` have to wait for the earlier queued op `earlier`?
 * - It references the earlier create's temp id (expense in a new
 *   account, deposit into a new goal, budget linked to a new goal…):
 *   the server row does not exist until that create lands.
 * - It changes the same row as the earlier op (update after update,
 *   delete after update, withdrawal after goal edit…): order matters,
 *   jumping ahead could apply them backwards.
 * Anything else is independent and may sync past a rejected op.
 */
export const opDependsOn = (op: OfflineOp, earlier: OfflineOp): boolean => {
  if (op.opId === earlier.opId) return false;
  const refs = referencedIds(op);
  if (earlier.tempId && refs.has(earlier.tempId)) return true;
  const earlierTarget = earlier.targetId
    ?? (earlier.action === 'rpc'
      ? String((earlier.payload?.goal_id ?? earlier.payload?.target_investment_id ?? '') || '') || undefined
      : undefined);
  const opTarget = op.targetId
    ?? (op.action === 'rpc'
      ? String((op.payload?.goal_id ?? op.payload?.target_investment_id ?? '') || '') || undefined
      : undefined);
  if (earlierTarget && opTarget && earlierTarget === opTarget && earlier.entity === op.entity) return true;
  // Details/events for an investment whose own change is still queued.
  const opInvestmentId = op.payload?.investment_id;
  if (typeof opInvestmentId === 'string' && earlier.entity === 'investment'
    && (earlier.tempId === opInvestmentId || earlier.targetId === opInvestmentId)) return true;
  return false;
};

/** Earlier ops in `queue` that `op` must wait for (transitively). */
export const opDependencies = (op: OfflineOp, queue: OfflineOp[]): OfflineOp[] => {
  const index = queue.findIndex((item) => item.opId === op.opId);
  const earlier = index >= 0 ? queue.slice(0, index) : queue.filter((item) => item.opId !== op.opId);
  const deps = new Map<string, OfflineOp>();
  const collect = (current: OfflineOp, before: OfflineOp[]) => {
    for (const candidate of before) {
      if (opDependsOn(current, candidate) && !deps.has(candidate.opId)) {
        deps.set(candidate.opId, candidate);
        collect(candidate, before.slice(0, before.indexOf(candidate)));
      }
    }
  };
  collect(op, earlier);
  return [...deps.values()];
};

export interface DiscardResult {
  /** Ops removed: the chosen op plus queued ops that depended on it. */
  removed: OfflineOp[];
}

/**
 * Remove one op from the queue (user chose Discard in the Pending sync
 * list). Ops that depend on a discarded create can never sync — their
 * parent row will never exist — so they are removed with it and
 * returned, letting the caller revert their optimistic rows too and
 * tell the user how many linked changes went with it. Nothing here is
 * silent: the caller confirms first and reports what was removed.
 */
export const discardOp = (opId: string): DiscardResult => {
  const queue = loadQueue();
  const target = queue.find((op) => op.opId === opId);
  if (!target || !isOwnedByUser(target, currentStoredUserId())) return { removed: [] };
  const removed = new Map<string, OfflineOp>([[target.opId, target]]);
  // Cascade only from creates: discarding an update/delete/rpc does not
  // strand later ops (a later delete still deletes, a later edit still
  // edits the server row).
  if (target.action === 'create') {
    let grew = true;
    while (grew) {
      grew = false;
      for (const op of queue) {
        if (removed.has(op.opId) || !isOwnedByUser(op, target.userId)) continue;
        if ([...removed.values()].some((parent) => parent.action === 'create' && opDependsOn(op, parent))) {
          removed.set(op.opId, op);
          grew = true;
        }
      }
    }
  }
  // saveQueue (not removeOp): a discard must not flash "Synced ✓".
  saveQueue(queue.filter((op) => !removed.has(op.opId)));
  return { removed: [...removed.values()] };
};

/** Edit a queued op's payload (Pending list Edit). Clears the rejection
 *  so the next sync pass retries it straight away. */
export const editOpPayload = (opId: string, patch: Record<string, unknown>): OfflineOp | undefined => {
  let edited: OfflineOp | undefined;
  saveQueue(loadQueue().map((op) => {
    if (op.opId !== opId || !isOwnedByUser(op, currentStoredUserId())) return op;
    edited = {
      ...op,
      payload: { ...(op.payload || {}), ...patch },
      syncError: undefined,
      rejectedAt: undefined,
      saveWarning: undefined,
    };
    return edited;
  }));
  return edited;
};

/** Clear a rejection so a manual Retry is attempted immediately. */
export const clearOpError = (opId: string) => {
  const target = loadQueue().find((op) => op.opId === opId);
  if (target && isOwnedByUser(target, currentStoredUserId())) {
    updateOp(opId, { syncError: undefined, rejectedAt: undefined });
  }
};

const queueSnapshotKey = (): string =>
  JSON.stringify(loadQueueForUser(currentStoredUserId()));

/** Live queue for the Pending sync list. */
export const usePendingSyncOps = (): OfflineOp[] => {
  const key = useSyncExternalStore(subscribeQueue, queueSnapshotKey, () => '[]');
  return useMemo(() => {
    try { return JSON.parse(key) as OfflineOp[]; } catch { return []; }
  }, [key]);
};

export interface SyncPassOptions {
  /** Send one op to the server; resolves with the created row if any. */
  execute: (op: OfflineOp, payload: Record<string, any>, meta: Record<string, any>, targetId?: string) => Promise<any>;
  /** After the server accepts an op, before it leaves the queue
   *  (id mapping + local state). May throw; the op then stays queued. */
  onSynced?: (op: OfflineOp, created: any) => void;
  /** True when the failure means "no network", not "server said no".
   *  A network failure stops the whole pass; a rejection does not. */
  isNetworkFailure: (error: unknown) => boolean;
  /** Ignore the per-op rejection cooldown (online event, manual retry). */
  force?: boolean;
  /** Retry only this op (plus anything it depends on). */
  onlyOpId?: string;
  /** Owner whose ops may sync. Defaults to the stored session's user;
   *  explicit in simulations, where there is no stored session. */
  userId?: string | null;
  now?: () => number;
}

export interface SyncPassResult {
  synced: number;
  /** Ops the server rejected in this pass; still queued, with reason. */
  failed: OfflineOp[];
  stoppedForNetwork: boolean;
}

const REJECT_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * One sync pass over the queue. Each op is attempted at most once per
 * pass, in queue order, except:
 * - an op rejected recently is skipped until its cooldown passes
 *   (unless forced) — but only that op, never the whole queue;
 * - an op that depends on a still-queued earlier op waits for it;
 * - a rejected op is marked with its error and the pass CONTINUES with
 *   the next independent op. One bad change can no longer block every
 *   later change forever.
 * A network failure stops the pass: nothing else can reach the server.
 */
export const runOfflineSyncPass = async (options: SyncPassOptions): Promise<SyncPassResult> => {
  const now = options.now ?? Date.now;
  const attempted = new Set<string>();
  const failed: OfflineOp[] = [];
  let synced = 0;

  for (;;) {
    // Owner only: another account's queued ops are never sent under
    // this sign-in; they wait for their owner to sign back in.
    const queue = loadQueueForUser(options.userId ?? currentStoredUserId());
    if (!queue.length) break;

    let allowed: Set<string> | null = null;
    if (options.onlyOpId) {
      const target = queue.find((op) => op.opId === options.onlyOpId);
      if (!target) break;
      allowed = new Set([target.opId, ...opDependencies(target, queue).map((op) => op.opId)]);
    }

    const next = queue.find((op) => {
      if (attempted.has(op.opId)) return false;
      if (allowed && !allowed.has(op.opId)) return false;
      if (!options.force && op.rejectedAt && now() - op.rejectedAt < REJECT_COOLDOWN_MS) return false;
      // Wait for any dependency that is still queued ahead of it.
      return opDependencies(op, queue).length === 0;
    });
    if (!next) break;
    attempted.add(next.opId);

    const map = loadIdMap();
    const payload = rewriteRefs(next.payload || {}, map) as Record<string, any>;
    const meta = rewriteRefs(next.meta || {}, map) as Record<string, any>;
    const targetId = next.targetId ? (map[next.targetId] ?? next.targetId) : undefined;
    try {
      const created = await options.execute(next, payload, meta, targetId);
      options.onSynced?.(next, created);
      removeOp(next.opId);
      synced += 1;
    } catch (error) {
      if (options.isNetworkFailure(error)) {
        return { synced, failed, stoppedForNetwork: true };
      }
      const message = error instanceof Error ? error.message
        : (error && typeof error === 'object' && 'message' in error
          ? String((error as { message?: unknown }).message ?? '')
          : String(error ?? ''));
      updateOp(next.opId, { syncError: message || 'Sync rejected', rejectedAt: now() });
      const marked = loadQueue().find((op) => op.opId === next.opId);
      if (marked) failed.push(marked);
      // Continue: independent later ops still sync in this pass.
    }
  }
  return { synced, failed, stoppedForNetwork: false };
};
