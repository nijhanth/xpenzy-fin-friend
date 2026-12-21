import { useMemo, useSyncExternalStore } from 'react';

// Generic offline write queue. Every finance create/update/delete that
// cannot reach the server is stored here (localStorage, survives reload),
// applied optimistically to local state by the caller, and replayed in
// order when connectivity returns. Creates carry a client-generated UUID
// used as the row id, so a retry after an ambiguous failure cannot create
// a duplicate. Temp ids (offline-<uuid>) are mapped to server ids and
// every queued reference to them is rewritten before replay.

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
  /** Server rejected the last sync attempt; op is kept, never dropped. */
  syncError?: string;
  rejectedAt?: number;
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
export const currentQueueUserId = (): string | undefined => {
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i) || '';
      if (/^sb-.*-auth-token$/.test(key)) {
        const parsed = JSON.parse(localStorage.getItem(key) || '{}');
        return parsed?.user?.id || parsed?.currentSession?.user?.id;
      }
    }
  } catch { /* ignore */ }
  return undefined;
};

export const enqueueOp = (op: Omit<OfflineOp, 'createdAt'> & { opId?: string }): OfflineOp[] => {
  let queue = loadQueue();
  // Same operation queued twice (e.g. online attempt failed, then the
  // caller queued it): keep the first copy so replay sends it once.
  const dedupeId = op.operationId ?? op.opId;
  if (dedupeId && queue.some((item) => item.operationId === dedupeId || item.opId === dedupeId)) {
    return queue;
  }
  const full: OfflineOp = { ...op, userId: op.userId ?? currentQueueUserId(), opId: op.opId ?? op.operationId ?? newClientId(), createdAt: Date.now() };

  if (op.action === 'update' && op.targetId) {
    const create = queue.find((item) => item.action === 'create' && item.tempId === op.targetId);
    if (create) {
      create.payload = { ...(create.payload || {}), ...(op.payload || {}) };
      saveQueue(queue);
      return queue;
    }
    const prior = queue.find((item) => item.action === 'update'
      && item.entity === op.entity && item.targetId === op.targetId);
    if (prior) {
      prior.payload = { ...(prior.payload || {}), ...(op.payload || {}) };
      prior.meta = { ...(prior.meta || {}), ...(op.meta || {}) };
      saveQueue(queue);
      return queue;
    }
  }

  if (op.action === 'rpc' && (op.entity === 'preference' || op.entity === 'profile')) {
    const existing = queue.find((item) => item.action === 'rpc' && item.entity === op.entity && item.meta?.kind === op.meta?.kind);
    if (existing) {
      existing.payload = { ...(existing.payload || {}), ...(op.payload || {}) };
      saveQueue(queue);
      return queue;
    }
  }
  if (op.action === 'delete' && op.targetId) {
    const hadCreate = queue.some((item) => item.action === 'create' && item.tempId === op.targetId);
    queue = queue.filter((item) => !(
      (item.action === 'create' && item.tempId === op.targetId)
      || (item.action === 'update' && item.entity === op.entity && item.targetId === op.targetId)
    ));
    if (hadCreate) {
      // Never reached the server: nothing to delete there. Also drop
      // dependent queued ops referencing the temp id (deposits into a
      // temp goal, contributions to a temp investment, linked reminder).
      queue = queue.filter((item) => item.targetId !== op.targetId
        && !JSON.stringify(item.payload || {}).includes(op.targetId!));
      saveQueue(queue);
      return queue;
    }
  }

  if (op.action === 'create' && op.tempId
    && queue.some((item) => item.action === 'create' && item.tempId === op.tempId)) {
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
  if (!next.length) lastDrainedAt = Date.now();
  saveQueue(next);
};

export const replaceQueue = (queue: OfflineOp[]) => saveQueue(queue);

export const pendingCount = () => loadQueue().length;

export const subscribeQueue = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const usePendingSyncCount = (): number =>
  useSyncExternalStore(subscribeQueue, pendingCount, () => 0);

// 'error' = head op was rejected by the server and is kept for retry.
// The banner must say "could not sync yet", not "Syncing…" forever and
// never "offline" — a rejection proves the server was reachable.
export type QueueSyncState = 'none' | 'pending' | 'error';
const queueSyncState = (): QueueSyncState => {
  const queue = loadQueue();
  if (!queue.length) return 'none';
  return queue[0].syncError ? 'error' : 'pending';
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
  for (const op of loadQueue()) {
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
