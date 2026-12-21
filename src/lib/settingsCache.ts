// Last-known Settings values, per user, so the Settings page is fully
// usable offline instead of showing defaults or a "could not be fully
// loaded" error. Server values refresh this cache whenever online;
// offline edits update it immediately and queue for sync separately.
export interface CachedSettings {
  pushNotifications?: boolean;
  aiMemoryEnabled?: boolean;
  aiMemories?: Array<{ id: string; memory: string }>;
  displayName?: string;
  updatedAt?: string;
}

const keyFor = (userId: string) => `xpenzy-settings-cache:${userId}`;

export const loadCachedSettings = (userId?: string | null): CachedSettings => {
  if (!userId) return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(keyFor(userId)) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return {
      pushNotifications: typeof parsed.pushNotifications === 'boolean' ? parsed.pushNotifications : undefined,
      aiMemoryEnabled: typeof parsed.aiMemoryEnabled === 'boolean' ? parsed.aiMemoryEnabled : undefined,
      aiMemories: Array.isArray(parsed.aiMemories)
        ? parsed.aiMemories.filter((m: any) => m && typeof m.id === 'string' && typeof m.memory === 'string')
        : undefined,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : undefined,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return {};
  }
};

export const saveCachedSettings = (userId: string | null | undefined, patch: CachedSettings) => {
  if (!userId) return;
  try {
    const next = { ...loadCachedSettings(userId), ...patch, updatedAt: new Date().toISOString() };
    localStorage.setItem(keyFor(userId), JSON.stringify(next));
  } catch { /* storage full/unavailable: settings still work for this session */ }
};

/** Race a promise against a timeout so a dead network cannot hang Settings. */
export const withSettingsTimeout = <T,>(promise: Promise<T>, ms = 6000): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      window.setTimeout(() => reject(new Error('Network timeout')), ms);
    }),
  ]);
