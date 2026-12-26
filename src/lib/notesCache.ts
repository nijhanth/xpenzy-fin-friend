import { database } from '@/lib/database';
import { getOnline } from '@/lib/connectivity';
import { loadQueue, loadIdMap, rewriteRefs } from '@/lib/offlineQueue';
import { currentStoredUserId, isOwnedByUser, notesCacheKey } from '@/lib/userIsolation';

export interface CachedNote {
  id: string;
  title: string;
  notes?: string | null;
  amount?: number | null;
  category?: string;
  due_date: string;
  is_completed: boolean;
  repeat_monthly?: boolean | null;
  repeat_anchor_day?: number | null;
  [key: string]: unknown;
}

// Per-account cache: only the signed-in user's own reminders are ever
// read back. The legacy unscoped key is deleted unread — its owner is
// unknown, and showing it to whoever signs in next is the leak being
// fixed. Signed out, nothing is read or persisted.
export const loadCachedNotes = (): CachedNote[] => {
  try { localStorage.removeItem('xpenzy-offline-notes'); } catch { /* ignore */ }
  const userId = currentStoredUserId();
  if (!userId) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(notesCacheKey(userId)) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveCachedNotes = (notes: CachedNote[]) => {
  const userId = currentStoredUserId();
  if (!userId) return;
  try { localStorage.setItem(notesCacheKey(userId), JSON.stringify(notes)); } catch { /* ignore */ }
};

export const applyNoteQueue = (server: CachedNote[]): CachedNote[] => {
  let next = [...server];
  const map = loadIdMap();
  const userId = currentStoredUserId();
  for (const op of loadQueue().filter((item) => item.entity === 'note' && isOwnedByUser(item, userId))) {
    if (op.action === 'create' && op.tempId && !next.some((n) => n.id === op.tempId || n.id === op.clientId)) {
      next = [{ ...(rewriteRefs(op.payload || {}, map) as object), id: op.tempId } as CachedNote, ...next];
    } else if (op.action === 'update' && op.targetId) {
      const target = map[op.targetId] ?? op.targetId;
      next = next.map((n) => (n.id === target || n.id === op.targetId
        ? { ...n, ...(rewriteRefs(op.payload || {}, map) as object) }
        : n));
    } else if (op.action === 'delete' && op.targetId) {
      const target = map[op.targetId] ?? op.targetId;
      next = next.filter((n) => n.id !== target && n.id !== op.targetId);
    }
  }
  return next;
};

/** Notes from server when online (cached for offline), otherwise last saved + queued changes. */
export const loadNotesOfflineFirst = async (): Promise<CachedNote[]> => {
  if (!getOnline()) return applyNoteQueue(loadCachedNotes());
  try {
    const data = (await database.notes.getAll()) as CachedNote[];
    const merged = applyNoteQueue(data);
    saveCachedNotes(merged);
    return merged;
  } catch {
    return applyNoteQueue(loadCachedNotes());
  }
};
