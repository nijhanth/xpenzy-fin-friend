import { database } from '@/lib/database';
import { getOnline } from '@/lib/connectivity';
import { loadQueue, loadIdMap, rewriteRefs } from '@/lib/offlineQueue';

export interface CachedNote {
  id: string;
  title: string;
  notes?: string | null;
  amount?: number | null;
  category?: string;
  due_date: string;
  is_completed: boolean;
  [key: string]: unknown;
}

export const NOTES_CACHE_KEY = 'xpenzy-offline-notes';

export const loadCachedNotes = (): CachedNote[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTES_CACHE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveCachedNotes = (notes: CachedNote[]) => {
  try { localStorage.setItem(NOTES_CACHE_KEY, JSON.stringify(notes)); } catch { /* ignore */ }
};

export const applyNoteQueue = (server: CachedNote[]): CachedNote[] => {
  let next = [...server];
  const map = loadIdMap();
  for (const op of loadQueue().filter((item) => item.entity === 'note')) {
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
