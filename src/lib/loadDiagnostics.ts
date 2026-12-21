// Last financial-load failure, kept on-device so a load problem on the
// user's phone can be diagnosed from Settings instead of guesswork.
export const LOAD_DIAGNOSTIC_KEY = 'xpenzy-last-load-error';
export const CACHE_META_KEY = 'xpenzy-offline-financial-data-meta';

export interface LoadFailure {
  collection: string;
  code?: string;
  status?: number;
  message: string;
}

export interface LoadDiagnostic {
  at: string;
  attempts: number;
  connectivity: string;
  failures: LoadFailure[];
}

export const describeLoadError = (collection: string, error: unknown): LoadFailure => {
  const e = (error && typeof error === 'object' ? error : {}) as Record<string, unknown>;
  return {
    collection,
    code: typeof e.code === 'string' ? e.code : undefined,
    status: typeof e.status === 'number' ? e.status : undefined,
    message: String(e.message || error || 'Unknown error').slice(0, 300),
  };
};

export const recordLoadDiagnostic = (failures: LoadFailure[], attempts: number, connectivity: string) => {
  try {
    const diagnostic: LoadDiagnostic = { at: new Date().toISOString(), attempts, connectivity, failures };
    localStorage.setItem(LOAD_DIAGNOSTIC_KEY, JSON.stringify(diagnostic));
    console.error('[xpenzy] financial load failures', diagnostic);
  } catch { /* storage unavailable */ }
};

export const readLoadDiagnostic = (): LoadDiagnostic | null => {
  try {
    const raw = localStorage.getItem(LOAD_DIAGNOSTIC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LoadDiagnostic;
    return parsed && Array.isArray(parsed.failures) ? parsed : null;
  } catch { return null; }
};

export const markCacheFresh = () => {
  try { localStorage.setItem(CACHE_META_KEY, JSON.stringify({ savedAt: Date.now() })); } catch { /* ignore */ }
};

export const cacheAgeMs = (): number | null => {
  try {
    const raw = localStorage.getItem(CACHE_META_KEY);
    if (!raw) return null;
    const savedAt = Number(JSON.parse(raw)?.savedAt);
    return Number.isFinite(savedAt) && savedAt > 0 ? Date.now() - savedAt : null;
  } catch { return null; }
};

// Toast policy: partial success is silent (fresh slices merged over cache),
// verified-offline is silent (the banner already says it), and a total
// failure only toasts when there is no cache or the cache is stale.
export const shouldToastLoadFailure = (opts: {
  successCount: number;
  hasCache: boolean;
  cacheAge: number | null;
  verifiedOffline: boolean;
}): boolean => {
  if (opts.successCount > 0) return false;
  if (opts.verifiedOffline && opts.hasCache) return false;
  if (!opts.hasCache) return true;
  return opts.cacheAge === null || opts.cacheAge > 30 * 60 * 1000;
};

export const isAuthLoadError = (failure: LoadFailure): boolean =>
  failure.status === 401
  || failure.code === 'PGRST301'
  || /jwt|token.*expired|invalid.*token|not authenticated/i.test(failure.message);
