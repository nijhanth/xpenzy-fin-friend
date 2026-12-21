import { useEffect, useState } from 'react';
import { HardDriveUpload, X } from 'lucide-react';
import { driveBackupReminderState, normalizeDrivePeriod } from '@/lib/driveBackupReminder';

const DISMISS_KEY = 'xpenzy-drive-reminder-dismissed';

/**
 * In-app Google Drive backup reminder (Batch 4). Drive backup is
 * manual — the Google token flow needs the user present, so there
 * is no silent auto-backup. When the chosen period has elapsed
 * since the last backup, this banner appears in the app; tapping
 * it opens Settings → Data & Privacy where the backup button is.
 * Dismissing hides it for this app session only, so the reminder
 * returns next open until a backup is actually made.
 *
 * The period/last-backup/account keys it reads are owner-reconciled
 * on sign-in/out (userIsolation.reconcileDriveOwner), so a different
 * account on this phone never sees the previous account's reminder.
 */
export const DriveBackupReminderBanner = ({ onOpenSettings }: { onOpenSettings: () => void }) => {
  const [dueText, setDueText] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === 'yes') return;
      const reminder = driveBackupReminderState({
        period: normalizeDrivePeriod(localStorage.getItem('xpenzy-drive-backup-period')),
        lastBackupAt: localStorage.getItem('xpenzy-last-drive-backup'),
        driveConnected: Boolean(localStorage.getItem('xpenzy-drive-account')),
        now: new Date(),
      });
      if (!reminder.due) return;
      setDueText(
        reminder.daysSinceLastBackup === null
          ? 'No Google Drive backup is recorded yet.'
          : `Last Google Drive backup was ${reminder.daysSinceLastBackup} day${reminder.daysSinceLastBackup === 1 ? '' : 's'} ago.`,
      );
    } catch { /* storage unavailable: no banner */ }
  }, []);

  if (!dueText) return null;

  const dismiss = () => {
    try { sessionStorage.setItem(DISMISS_KEY, 'yes'); } catch { /* ignore */ }
    setDueText(null);
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-3 sm:px-6">
      <div className="flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
        <HardDriveUpload className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
        <button type="button" onClick={onOpenSettings} className="min-w-0 flex-1 text-left">
          <span className="block font-semibold">Google Drive backup is due</span>
          <span className="block text-muted-foreground">{dueText} Tap to back up now — backup is manual, it does not happen by itself.</span>
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss backup reminder for now"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground active:scale-95"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
