// Reminder attention/highlight rules. Pure date + ordering helpers are
// kept separate from React so they can be unit-tested directly; the
// small session-storage helpers carry a notification/badge tap into
// the Reminders page without putting reminder data in the URL.

export interface HighlightableReminder {
  id: string;
  due_date: string;
  is_completed: boolean;
}

export type ReminderAttention = 'overdue' | 'due-today' | 'due-tomorrow';

export const OPEN_REMINDER_EVENT = 'xpenzy:open-reminder';

const PENDING_FOCUS_KEY = 'xpenzy:reminder-focus';
const SEEN_PULSE_KEY = 'xpenzy:reminder-seen-pulse';

const addDaysKey = (dateKey: string, days: number): string => {
  const date = new Date(`${dateKey}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** Why a reminder needs attention today, or null when it does not. */
export const reminderAttention = (
  note: Pick<HighlightableReminder, 'due_date' | 'is_completed'>,
  todayKey: string,
): ReminderAttention | null => {
  if (note.is_completed) return null;
  const due = String(note.due_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  if (due < todayKey) return 'overdue';
  if (due === todayKey) return 'due-today';
  if (due === addDaysKey(todayKey, 1)) return 'due-tomorrow';
  return null;
};

const attentionRank = (note: HighlightableReminder, todayKey: string): number => {
  if (note.is_completed) return 4;
  const attention = reminderAttention(note, todayKey);
  if (attention === 'overdue') return 0;
  if (attention === 'due-today') return 1;
  if (attention === 'due-tomorrow') return 2;
  return 3;
};

/**
 * Attention first: the exact notified reminder, then overdue (oldest
 * first), due today, due tomorrow, other upcoming, completed last.
 * The input array is not mutated.
 */
export const sortRemindersForAttention = <T extends HighlightableReminder>(
  notes: T[],
  todayKey: string,
  focusId?: string | null,
): T[] => [...notes].sort((a, b) => {
  const aFocus = focusId && a.id === focusId && !a.is_completed ? 0 : 1;
  const bFocus = focusId && b.id === focusId && !b.is_completed ? 0 : 1;
  return aFocus - bFocus
    || attentionRank(a, todayKey) - attentionRank(b, todayKey)
    || String(a.due_date).localeCompare(String(b.due_date))
    || a.id.localeCompare(b.id);
});

/** First reminder a badge tap should land on (overdue before due today). */
export const firstAttentionReminder = <T extends HighlightableReminder>(
  notes: T[],
  todayKey: string,
): T | undefined => sortRemindersForAttention(notes, todayKey)
  .find((note) => reminderAttention(note, todayKey) !== null);

export const reminderDeepLink = (reminderId: string): string =>
  `/app?screen=notes&reminder=${encodeURIComponent(reminderId)}`;

/** Reminder id from a deep link such as /app?screen=notes&reminder=<id>. */
export const reminderIdFromSearch = (search: string): string | null => {
  try {
    const id = new URLSearchParams(search).get('reminder')?.trim();
    return id ? id.slice(0, 200) : null;
  } catch {
    return null;
  }
};

export interface PendingReminderFocus {
  reminderId: string | null;
  /** True when the tap came from a notification/badge, not a plain visit. */
  fromAlert: boolean;
}

/**
 * Remember where a notification/badge tap should land. sessionStorage
 * survives the page switch (and a same-tab reload) but not a new
 * session, so an old tap never hijacks a later plain visit.
 */
export const requestReminderFocus = (reminderId?: string | null): void => {
  try {
    sessionStorage.setItem(PENDING_FOCUS_KEY, JSON.stringify({
      reminderId: reminderId || null,
      fromAlert: true,
    } satisfies PendingReminderFocus));
  } catch { /* storage blocked: page still highlights due reminders */ }
  try {
    window.dispatchEvent(new CustomEvent<PendingReminderFocus>(OPEN_REMINDER_EVENT, {
      detail: { reminderId: reminderId || null, fromAlert: true },
    }));
  } catch { /* non-browser */ }
};

export const readPendingReminderFocus = (): PendingReminderFocus | null => {
  try {
    const raw = sessionStorage.getItem(PENDING_FOCUS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      reminderId: typeof parsed?.reminderId === 'string' ? parsed.reminderId : null,
      fromAlert: parsed?.fromAlert === true,
    };
  } catch {
    return null;
  }
};

export const clearPendingReminderFocus = (): void => {
  try { sessionStorage.removeItem(PENDING_FOCUS_KEY); } catch { /* ignore */ }
};

// Pulse-once "seen" state, keyed by reminder + due date: seeing the
// card stops the pulse for this occurrence, but if the reminder rolls
// to a new due date (monthly paid late, snoozed, edited) it can pulse
// again. The Due/Overdue badge itself is date-driven and stays until
// the reminder is paid, completed or moved.
const seenKey = (note: Pick<HighlightableReminder, 'id' | 'due_date'>): string =>
  `${note.id}|${String(note.due_date || '').slice(0, 10)}`;

const loadSeen = (): string[] => {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(SEEN_PULSE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
};

export const hasSeenReminderPulse = (
  note: Pick<HighlightableReminder, 'id' | 'due_date'>,
): boolean => loadSeen().includes(seenKey(note));

export const markReminderPulseSeen = (
  note: Pick<HighlightableReminder, 'id' | 'due_date'>,
): void => {
  try {
    const next = Array.from(new Set([...loadSeen(), seenKey(note)])).slice(-100);
    sessionStorage.setItem(SEEN_PULSE_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
};
