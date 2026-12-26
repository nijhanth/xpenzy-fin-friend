import { toast } from 'sonner';
import { database } from '@/lib/database';
import { getOnline, isNetworkError } from '@/lib/connectivity';
import { enqueueOp, isTempId } from '@/lib/offlineQueue';
import { loadNotesOfflineFirst, loadCachedNotes, saveCachedNotes, type CachedNote } from '@/lib/notesCache';
import { completionPatch, isMonthlyRepeat, undoCompletionPatch, type CompletionPatch } from '@/lib/reminderRepeat';
import { formatDisplayDate } from '@/lib/dateFormat';

// One completion rule everywhere (expense, savings deposit, SIP/monthly
// payment, statement import, Reminders page):
//   saving or newly linking a payment marks the reminder paid at once —
//   one-time reminders complete, monthly reminders roll to next month —
//   and the toast offers Undo. Undo restores the reminder only; the
//   payment entry and its link stay as saved.
// Callers must only invoke this for a new or changed link, never when
// re-saving an entry that was already linked (that would roll a monthly
// reminder a second time for the same payment).

export const REMINDERS_CHANGED_EVENT = 'xpenzy:reminders-changed';

export interface ReminderCompletionResult {
  status: 'completed' | 'already-complete' | 'not-found';
  /** Reminder as it was before completion (Undo restores this). */
  before?: CachedNote;
  patch?: CompletionPatch;
  offline: boolean;
}

const notifyRemindersChanged = () => {
  try { window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT)); } catch { /* ignore */ }
};

const patchCachedNote = (reminderId: string, patch: CompletionPatch) => {
  saveCachedNotes(loadCachedNotes().map((n) => (n.id === reminderId ? { ...n, ...patch } : n)));
};

/** Apply a reminder patch online, or queue it offline (queue-compatible). */
const applyPatch = async (
  reminder: CachedNote,
  patch: CompletionPatch,
): Promise<{ offline: boolean }> => {
  const queueLocal = () => {
    enqueueOp({
      entity: 'note',
      action: 'update',
      targetId: reminder.id,
      payload: { ...patch },
      before: { ...reminder } as Record<string, unknown>,
    });
    patchCachedNote(reminder.id, patch);
    notifyRemindersChanged();
    return { offline: true };
  };
  if (!getOnline() || isTempId(reminder.id)) return queueLocal();
  try {
    await database.notes.update(reminder.id, { ...patch });
    patchCachedNote(reminder.id, patch);
    notifyRemindersChanged();
    return { offline: false };
  } catch (error) {
    if (isNetworkError(error)) return queueLocal();
    throw error;
  }
};

/**
 * Mark a reminder paid (or roll a monthly one forward).
 * A monthly reminder is never "already complete" for this purpose: each
 * new payment rolls it one more month. A completed one-time reminder is
 * left untouched.
 */
export const applyReminderCompletion = async (
  reminderId: string,
): Promise<ReminderCompletionResult> => {
  if (!reminderId) return { status: 'not-found', offline: false };
  const reminder = (await loadNotesOfflineFirst()).find((item) => item.id === reminderId);
  if (!reminder) return { status: 'not-found', offline: false };
  if (reminder.is_completed && !isMonthlyRepeat(reminder)) {
    return { status: 'already-complete', before: reminder, offline: false };
  }
  const patch = completionPatch(reminder);
  const { offline } = await applyPatch(reminder, patch);
  return { status: 'completed', before: reminder, patch, offline };
};

/** Undo a completion: restore the previous due date / completed state. */
export const undoReminderCompletion = async (
  result: ReminderCompletionResult,
): Promise<boolean> => {
  if (result.status !== 'completed' || !result.before || !result.patch) return false;
  try {
    // The "before" snapshot for the offline queue is the post-completion
    // state, so discarding the queued undo reverts to completed/rolled.
    const current: CachedNote = { ...result.before, ...result.patch };
    await applyPatch(current, undoCompletionPatch(result.before));
    toast.success('Reminder brought back', {
      description: 'The payment entry stays saved and linked.',
    });
    return true;
  } catch (error) {
    toast.error('Could not undo', {
      description: error instanceof Error ? error.message : 'Please check the reminder in Reminders.',
    });
    return false;
  }
};

/** Success toast for a completion, always with an Undo action. */
export const toastReminderCompletion = (
  result: ReminderCompletionResult,
  headline?: string,
) => {
  if (result.status !== 'completed' || !result.before || !result.patch) return;
  const monthly = isMonthlyRepeat(result.before);
  const title = headline || (monthly
    ? `${result.before.title} paid — next due ${formatDisplayDate(result.patch.due_date || '')}`
    : `${result.before.title} marked complete`);
  toast.success(title, {
    description: result.offline
      ? 'Saved offline — this will sync when internet returns.'
      : monthly
        ? `Next due ${formatDisplayDate(result.patch.due_date || '')}. Undo brings it back to this month.`
        : 'Undo brings the reminder back. The payment stays saved.',
    duration: 8000,
    action: {
      label: 'Undo',
      onClick: () => { void undoReminderCompletion(result); },
    },
  });
};

/**
 * Complete the reminder linked to a just-saved payment and show the
 * Undo toast. Never throws: the payment itself is already saved.
 */
export const completeLinkedReminder = async (
  reminderId: string,
  headline?: string,
): Promise<ReminderCompletionResult | null> => {
  if (!reminderId) return null;
  try {
    const result = await applyReminderCompletion(reminderId);
    if (result.status === 'completed') {
      toastReminderCompletion(result, headline);
    } else if (result.status === 'already-complete') {
      toast.success('Payment saved; linked reminder is already complete');
    }
    return result;
  } catch (error) {
    toast.error('Payment saved, but the reminder could not be marked paid', {
      description: error instanceof Error ? error.message : 'Please mark it paid from Reminders.',
    });
    return null;
  }
};

// Kept for existing savings/investment form call sites. It used to only
// offer completion in a toast; it now follows the same rule as expenses
// (mark paid at once, with Undo) so every payment type behaves alike.
export const offerReminderCompletion = completeLinkedReminder;
