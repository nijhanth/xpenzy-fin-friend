// Manual reminder vs auto-recurring reminder duplicate rules.
// A manual reminder and a recurring rule's linked reminder are the same
// bill when title, amount and due date all match. They must show as one
// card (merged) unless the user explicitly chose "keep both".

export interface ReminderLike {
  id: string;
  title: string;
  amount: number | string;
  due_date: string;
  is_completed?: boolean | null;
  recurring_rule_id?: string | null;
  recurring_merged_manual?: boolean | null;
  recurring_keep_both?: boolean | null;
}

export const normalizeReminderTitle = (value: unknown): string =>
  String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

const amountPaise = (value: unknown): number => Math.round((Number(value) || 0) * 100);
const dateKey = (value: unknown): string => String(value || '').slice(0, 10);

export const isAutoRecurringReminder = (note: ReminderLike): boolean =>
  Boolean(note.recurring_rule_id);

export const isManualReminder = (note: ReminderLike): boolean =>
  !note.recurring_rule_id;

/** Same bill: same title (case/space-insensitive), amount and due date. */
export const sameReminderBill = (
  note: ReminderLike,
  bill: { title: string; amount: number | string; dueDate: string },
): boolean =>
  normalizeReminderTitle(note.title) === normalizeReminderTitle(bill.title) &&
  amountPaise(note.amount) === amountPaise(bill.amount) &&
  dateKey(note.due_date) === dateKey(bill.dueDate);

/**
 * The manual reminder a recurring rule would duplicate, if any.
 * Completed reminders and the rule's own linked reminder never count.
 */
export const findManualDuplicate = <T extends ReminderLike>(
  notes: T[],
  bill: { title: string; amount: number | string; dueDate: string },
  linkedReminderId?: string | null,
): T | undefined => notes.find((note) =>
  isManualReminder(note) &&
  !note.is_completed &&
  note.id !== linkedReminderId &&
  sameReminderBill(note, bill));

/** The auto-recurring reminder a new manual reminder would duplicate. */
export const findAutoDuplicate = <T extends ReminderLike>(
  notes: T[],
  bill: { title: string; amount: number | string; dueDate: string },
  excludeNoteId?: string | null,
): T | undefined => notes.find((note) =>
  isAutoRecurringReminder(note) &&
  !note.is_completed &&
  note.id !== excludeNoteId &&
  sameReminderBill(note, bill));

export type DisplayReminder<T extends ReminderLike> = T & {
  /** Manual duplicates hidden behind this auto card (pre-merge rows). */
  duplicateManualIds?: string[];
};

/**
 * Collapse manual+auto duplicates into the single auto card. This is the
 * display safety net for rows created before the database merge ran;
 * the SQL sync performs the real merge. A manual reminder the user
 * explicitly kept ("keep both") stays visible as its own card.
 */
export const dedupeReminderCards = <T extends ReminderLike>(notes: T[]): DisplayReminder<T>[] => {
  const hiddenManualIds = new Set<string>();
  const duplicatesByAutoId = new Map<string, string[]>();
  for (const note of notes) {
    if (!isManualReminder(note) || note.is_completed || note.recurring_keep_both) continue;
    const auto = findAutoDuplicate(notes, {
      title: note.title, amount: note.amount, dueDate: note.due_date,
    });
    if (!auto) continue;
    hiddenManualIds.add(note.id);
    duplicatesByAutoId.set(auto.id, [...(duplicatesByAutoId.get(auto.id) || []), note.id]);
  }
  return notes
    .filter((note) => !hiddenManualIds.has(note.id))
    .map((note) => duplicatesByAutoId.has(note.id)
      ? { ...note, duplicateManualIds: duplicatesByAutoId.get(note.id) }
      : note);
};

/** Focus/deep-link ids may point at a hidden manual duplicate. */
export const visibleReminderId = <T extends ReminderLike>(
  notes: T[],
  reminderId: string | null | undefined,
): string | null => {
  if (!reminderId) return null;
  const display = dedupeReminderCards(notes);
  if (display.some((note) => note.id === reminderId)) return reminderId;
  const owner = display.find((note) => note.duplicateManualIds?.includes(reminderId));
  return owner?.id ?? reminderId;
};
