import { toast } from 'sonner';
import { database } from '@/lib/database';
import { getOnline, isNetworkError } from '@/lib/connectivity';
import { enqueueOp, isTempId } from '@/lib/offlineQueue';
import { loadNotesOfflineFirst, loadCachedNotes, saveCachedNotes } from '@/lib/notesCache';

const queueComplete = (reminderId: string) => {
  enqueueOp({ entity: 'note', action: 'update', targetId: reminderId, payload: { is_completed: true }, before: loadCachedNotes().find((n) => n.id === reminderId) as any });
  saveCachedNotes(loadCachedNotes().map((n) => (n.id === reminderId ? { ...n, is_completed: true } : n)));
};

const markComplete = async (reminderId: string) => {
  if (!getOnline() || isTempId(reminderId)) { queueComplete(reminderId); return; }
  try {
    await database.notes.markComplete(reminderId, true);
  } catch (error) {
    if (isNetworkError(error)) { queueComplete(reminderId); return; }
    throw error;
  }
};

export const offerReminderCompletion = async (reminderId: string) => {
  if (!reminderId) return;
  try {
    const reminder = (await loadNotesOfflineFirst()).find((item) => item.id === reminderId && !item.is_completed);
    if (!reminder) return;

    toast(`Transaction saved for ${reminder.title}`, {
      description: 'Would you like to mark this reminder complete?',
      duration: 3000,
      action: {
        label: 'Mark complete',
        onClick: () => {
          void markComplete(reminder.id).then(() => {
            toast.success(getOnline() ? 'Reminder marked complete' : 'Saved offline — reminder will complete when internet returns');
          }).catch((error) => {
            toast.error('Could not complete reminder', { description: error instanceof Error ? error.message : 'Please try again.' });
          });
        },
      },
    });
  } catch (error) {
    console.error('Could not offer reminder completion:', error);
  }
};

export const completeLinkedReminder = async (reminderId: string) => {
  if (!reminderId) return;
  try {
    const reminder = (await loadNotesOfflineFirst()).find((item) => item.id === reminderId);
    if (reminder?.is_completed) {
      toast.success('Expense saved; linked reminder is already complete');
      return;
    }
    await markComplete(reminderId);
    toast.success(getOnline()
      ? 'Expense saved and reminder marked complete'
      : 'Saved offline — expense and reminder completion will sync when internet returns');
  } catch (error) {
    toast.error('Expense saved, but the reminder could not be completed', {
      description: error instanceof Error ? error.message : 'Please mark it complete from Reminders.',
    });
  }
};
