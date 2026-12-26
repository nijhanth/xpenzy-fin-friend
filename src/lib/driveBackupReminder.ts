// Pure Google Drive backup-reminder rules (Batch 4).
//
// Drive backup is MANUAL: the browser Google token flow needs the
// user present, so Xpenzy cannot upload silently in the background.
// The period selector is therefore a reminder schedule, and this
// module decides when that reminder is due. Kept free of
// Supabase/React/localStorage so it can be simulated in tests; the
// caller supplies the stored period / last-backup / connected state.

export type DriveBackupPeriod = 'off' | 'daily' | 'weekly' | 'monthly';

export const DRIVE_PERIOD_DAYS: Record<Exclude<DriveBackupPeriod, 'off'>, number> = {
  daily: 1,
  weekly: 7,
  monthly: 30,
};

export const normalizeDrivePeriod = (value: string | null | undefined): DriveBackupPeriod =>
  value === 'off' || value === 'daily' || value === 'monthly' ? value : 'weekly';

export interface DriveBackupReminderInput {
  period: DriveBackupPeriod;
  /** ISO timestamp of the last successful Drive backup on this device, if any. */
  lastBackupAt: string | null;
  /** Whether a Google account has been connected for Drive backup. */
  driveConnected: boolean;
  now: Date;
}

export interface DriveBackupReminderState {
  /** Show the in-app "backup due" reminder now. */
  due: boolean;
  /** When the next reminder becomes due, if a schedule is running. */
  nextDueAt: Date | null;
  /** Whole days since the last backup, if one is recorded. */
  daysSinceLastBackup: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export const driveBackupReminderState = (
  input: DriveBackupReminderInput,
): DriveBackupReminderState => {
  const last = input.lastBackupAt ? new Date(input.lastBackupAt) : null;
  const lastValid = last !== null && !Number.isNaN(last.getTime());
  const daysSinceLastBackup = lastValid
    ? Math.max(0, Math.floor((input.now.getTime() - last.getTime()) / DAY_MS))
    : null;

  if (input.period === 'off') {
    return { due: false, nextDueAt: null, daysSinceLastBackup };
  }
  // Never opted in: no Drive account connected and no backup ever
  // recorded. The stored default period ('weekly') must not nag
  // every user who has never used Drive backup.
  if (!input.driveConnected && !lastValid) {
    return { due: false, nextDueAt: null, daysSinceLastBackup };
  }
  // Connected but no recorded backup (first backup not done, or the
  // timestamp was cleared on sign-out): due now.
  if (!lastValid) {
    return { due: true, nextDueAt: input.now, daysSinceLastBackup };
  }
  const nextDueAt = new Date(last.getTime() + DRIVE_PERIOD_DAYS[input.period] * DAY_MS);
  return { due: input.now.getTime() >= nextDueAt.getTime(), nextDueAt, daysSinceLastBackup };
};
