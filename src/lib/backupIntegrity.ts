// Pure helpers for backup integrity: what a backup contains, whether an
// export is complete, and which links a restore retry would strip.
// Kept free of Supabase/React so the logic can be simulated in a script.

export interface BackupSection {
  /** Key inside the backup JSON file. */
  key: string;
  /** Plain words shown to the user. */
  label: string;
}

export const BACKUP_SECTIONS: BackupSection[] = [
  { key: 'expenses', label: 'Expenses' },
  { key: 'income', label: 'Income' },
  { key: 'accounts', label: 'Accounts' },
  { key: 'transfers', label: 'Account transfers' },
  { key: 'budgets', label: 'Budgets' },
  { key: 'savings', label: 'Savings goals' },
  { key: 'savingsTransactions', label: 'Savings entries' },
  { key: 'investments', label: 'Investments' },
  { key: 'investmentTransactions', label: 'Investment entries' },
  { key: 'investmentAssetDetails', label: 'Investment details' },
  { key: 'investmentAssetEvents', label: 'Investment history' },
  { key: 'notes', label: 'Reminders' },
  { key: 'lendBorrowEntries', label: 'Lend & Borrow' },
  { key: 'lendBorrowPayments', label: 'Lend & Borrow history' },
  { key: 'aiChatHistory', label: 'AI chat history' },
  { key: 'aiMemories', label: 'AI memories' },
];

/** Sections that are a single record, not a list. */
export const BACKUP_SINGLE_SECTIONS: BackupSection[] = [
  { key: 'profile', label: 'Profile name' },
  { key: 'preferences', label: 'App settings' },
];

export type BackupCounts = Record<string, number>;

/** Count every section present in a backup object (missing section = 0). */
export const getBackupCounts = (backup: any): BackupCounts => {
  const counts: BackupCounts = {};
  for (const section of BACKUP_SECTIONS) {
    counts[section.key] = Array.isArray(backup?.[section.key]) ? backup[section.key].length : 0;
  }
  for (const section of BACKUP_SINGLE_SECTIONS) {
    counts[section.key] = backup?.[section.key] && typeof backup[section.key] === 'object' ? 1 : 0;
  }
  return counts;
};

export const totalBackupCount = (counts: BackupCounts): number =>
  Object.values(counts).reduce((sum, value) => sum + (Number(value) || 0), 0);

/** "Expenses 12 · Income 3 · Accounts 2" — only sections with data. */
export const formatBackupCounts = (counts: BackupCounts): string => {
  const parts: string[] = [];
  for (const section of [...BACKUP_SECTIONS, ...BACKUP_SINGLE_SECTIONS]) {
    const value = counts[section.key] || 0;
    if (value > 0) parts.push(`${section.label} ${value}`);
  }
  return parts.length ? parts.join(' · ') : 'No entries';
};

/** Labels of sections that are not present in this backup file at all
 *  (older backups may not have them). Present-but-empty is not missing. */
export const missingBackupSections = (backup: any): string[] => {
  const missing: string[] = [];
  for (const section of BACKUP_SECTIONS) {
    if (!Array.isArray(backup?.[section.key])) missing.push(section.label);
  }
  for (const section of BACKUP_SINGLE_SECTIONS) {
    if (!backup?.[section.key] || typeof backup[section.key] !== 'object') missing.push(section.label);
  }
  return missing;
};

export interface ExportSectionResult {
  label: string;
  error: { message?: string; code?: string } | null;
  /** List sections must come back as an array; single-record sections may
   *  legitimately be null when the user has no such record yet. */
  data?: unknown;
  isList?: boolean;
  /** PostgREST "no rows" for a single-record read is not a failure. */
  allowNoRow?: boolean;
}

/**
 * A backup is only a backup if every part was read. If ANY section failed,
 * throw a plain message naming the failed parts — never hand back a
 * partial file that looks like a success.
 */
export const assertExportComplete = (results: ExportSectionResult[]): void => {
  const failed: string[] = [];
  for (const result of results) {
    if (result.error) {
      if (result.allowNoRow && result.error.code === 'PGRST116') continue;
      failed.push(result.label);
      continue;
    }
    if (result.isList && !Array.isArray(result.data)) failed.push(result.label);
  }
  if (failed.length) {
    throw new Error(
      `Backup was NOT created. Could not read: ${failed.join(', ')}. ` +
      'No partial file was saved. Check your internet and try again.',
    );
  }
};

/**
 * Link columns (account_id, goal_id, …) whose value points at a record
 * that was not restored from this backup. A restore retry drops these
 * columns so the row can still be saved — those rows must be counted and
 * reported as saved WITHOUT their link, never as a clean success.
 * Null/empty links and links remapped to a restored record are fine.
 */
export const linksThatWouldBeStripped = (
  row: Record<string, unknown> | null | undefined,
  restoredIds: { has: (id: string) => boolean },
): string[] => {
  if (!row || typeof row !== 'object') return [];
  const stripped: string[] = [];
  for (const key of Object.keys(row)) {
    if (!key.endsWith('_id') || key === 'user_id') continue;
    const value = row[key];
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'string' && restoredIds.has(value)) continue;
    stripped.push(key);
  }
  return stripped;
};

/** Plain label for a link column, for user-facing messages. */
export const linkLabel = (key: string): string => {
  const labels: Record<string, string> = {
    account_id: 'account',
    from_account_id: 'from account',
    to_account_id: 'to account',
    goal_id: 'savings goal',
    savings_goal_id: 'savings goal',
    investment_id: 'investment',
    linked_note_id: 'reminder',
    note_id: 'reminder',
    category_id: 'category',
    budget_id: 'budget',
  };
  return labels[key] || key.replace(/_id$/, '').replace(/_/g, ' ');
};
