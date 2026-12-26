// Guard against partial loads wiping Home data.
//
// A collection query can "succeed" with an empty list for reasons that
// are not "the user has no data": an expired access token or a missing
// session makes RLS return zero rows instead of an error. Merging that
// empty slice over a non-empty cache showed Income/Expenses/Savings/
// Investments as ₹0 (Left −₹10,000 from the savings/investment
// transactions that did load), and the persist effect then saved the
// wiped state back to the offline cache.
//
// Rules:
// - A failed collection (absent from `loaded`) keeps the cached slice.
// - An empty collection replacing a non-empty cached slice is accepted
//   only after confirmed authenticated success plus a second fetch
//   that also returns empty (the caller puts those keys in
//   `verifiedEmptyKeys`). Otherwise the cached slice is kept and the
//   key is reported as prevented.
// - A genuinely empty account (cache also empty) is accepted as-is.
// - The cache-persist guard is the second net: a state where two or
//   more previously non-empty slices turn empty at once (the
//   partial-load signature), or everything turns empty without an
//   explicit reset, is never written over the cache. A single slice
//   emptying is allowed so deleting the last item still persists.

export type CollectionMap = Record<string, unknown[]>;

const rows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Keys whose loaded result is empty while the base slice has rows. */
export const suspiciousEmptyKeys = (
  base: CollectionMap,
  loaded: Partial<CollectionMap>,
): string[] =>
  Object.keys(loaded).filter(
    (key) => rows(loaded[key]).length === 0 && rows(base[key]).length > 0,
  );

export interface MergeResult<T extends CollectionMap> {
  merged: T;
  /** Empty results that were NOT accepted; cached rows were kept. */
  preventedEmptyKeys: string[];
}

export const mergeLoadedCollections = <T extends CollectionMap>(
  base: T,
  loaded: Partial<CollectionMap>,
  verifiedEmptyKeys: ReadonlySet<string> = new Set(),
): MergeResult<T> => {
  const merged: CollectionMap = { ...base };
  const preventedEmptyKeys: string[] = [];
  for (const key of Object.keys(loaded)) {
    const incoming = rows(loaded[key]);
    if (incoming.length === 0 && rows(base[key]).length > 0 && !verifiedEmptyKeys.has(key)) {
      preventedEmptyKeys.push(key);
      continue; // keep the cached slice
    }
    merged[key] = incoming;
  }
  return { merged: merged as T, preventedEmptyKeys };
};

/**
 * Single-slice version for refresh helpers: an empty refresh result
 * never replaces rows already on screen. The next full load runs the
 * authenticated second verification before accepting a real empty.
 */
export const keepRowsIfEmptyRefresh = <T,>(current: T[], incoming: T[]): T[] =>
  incoming.length === 0 && current.length > 0 ? current : incoming;

export interface PersistGuardResult<T extends CollectionMap> {
  toPersist: T;
  preventedKeys: string[];
}

export const guardCachePersist = <T extends CollectionMap>(
  previousCache: T | null,
  next: T,
  allowEmpty: boolean,
): PersistGuardResult<T> => {
  if (!previousCache || allowEmpty) return { toPersist: next, preventedKeys: [] };
  const emptiedKeys = Object.keys(next).filter(
    (key) => rows(next[key]).length === 0 && rows(previousCache[key]).length > 0,
  );
  const anyRowsLeft = Object.keys(next).some((key) => rows(next[key]).length > 0);
  // One slice emptying = deleting the last item; persist it. Two or
  // more at once, or a total wipe, is the partial-load signature.
  if (emptiedKeys.length < 2 && !(emptiedKeys.length > 0 && !anyRowsLeft)) {
    return { toPersist: next, preventedKeys: [] };
  }
  const toPersist: CollectionMap = { ...next };
  for (const key of emptiedKeys) toPersist[key] = rows(previousCache[key]);
  return { toPersist: toPersist as T, preventedKeys: emptiedKeys };
};

export type FinancialLoadState = 'loading' | 'ready' | 'partial' | 'error';

/**
 * A load is renderable only when every core collection was verified in
 * this attempt, or when the device already holds a snapshot that was
 * verified complete by an earlier load. Fresh slices merged over an
 * unverified/partial base are still partial: rendering them is how
 * expenses-only data produced Income/Savings/Investments ₹0 and a
 * negative cash-left total.
 */
export const financialLoadStateAfterAttempt = (
  loadComplete: boolean,
  successCount: number,
): FinancialLoadState => loadComplete ? 'ready' : successCount > 0 ? 'partial' : 'error';

export const canRenderFinancialData = (
  hasCompleteSnapshot: boolean,
  loadComplete: boolean,
): boolean => hasCompleteSnapshot || loadComplete;
