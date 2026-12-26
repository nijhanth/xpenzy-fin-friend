// Pure reminder rules for Batch 4: monthly repeat, completion patch,
// overdue age and the "Still to pay" hero totals. No imports, so the
// node test next to this file can exercise it directly.

export interface RepeatableReminder {
  due_date: string;
  is_completed: boolean;
  repeat_monthly?: boolean | null;
  repeat_anchor_day?: number | null;
}

export const isMonthlyRepeat = (
  note: Pick<RepeatableReminder, 'repeat_monthly'> | null | undefined,
): boolean => note?.repeat_monthly === true;

const pad = (value: number) => String(value).padStart(2, '0');

/** Local calendar key (yyyy-MM-dd) for a Date, never UTC-shifted. */
export const localDateKey = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * Due date one month later. The anchor day is the day the user picked
 * (e.g. 31), clamped to shorter months (31 Jan -> 28 Feb -> 31 Mar),
 * so a month-end SIP/EMI does not drift earlier every month.
 * Exactly one month is added: a reminder paid 2 months late stays
 * overdue for the next unpaid month instead of silently skipping it.
 */
export const nextMonthlyDueDate = (dueDate: string, anchorDay?: number | null): string => {
  const [year, month, day] = String(dueDate).slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return dueDate;
  const anchor = Math.min(31, Math.max(1, Math.round(Number(anchorDay) || day)));
  const nextMonthIndex = month; // 1-based month + 1, as a 0-based index
  const nextYear = year + Math.floor(nextMonthIndex / 12);
  const nextMonth = (nextMonthIndex % 12) + 1;
  const daysInNextMonth = new Date(nextYear, nextMonth, 0).getDate();
  return `${nextYear}-${pad(nextMonth)}-${pad(Math.min(anchor, daysInNextMonth))}`;
};

export interface CompletionPatch {
  is_completed: boolean;
  due_date?: string;
}

/**
 * The one completion rule, as a patch:
 * - one-time reminder: marked complete, due date untouched;
 * - monthly reminder: stays active, due date rolls one month forward.
 * Linked payment history (expense/savings/SIP month) is never touched,
 * so previous months stay linked exactly as before.
 */
export const completionPatch = (note: RepeatableReminder): CompletionPatch =>
  isMonthlyRepeat(note)
    ? { is_completed: false, due_date: nextMonthlyDueDate(note.due_date, note.repeat_anchor_day) }
    : { is_completed: true };

/** Patch that exactly reverses completionPatch for the Undo action. */
export const undoCompletionPatch = (note: RepeatableReminder): CompletionPatch => ({
  is_completed: note.is_completed,
  due_date: String(note.due_date).slice(0, 10),
});

/** Whole days a reminder is past due (0 when due today or later). */
export const daysOverdue = (dueDate: string, todayKey: string): number => {
  const due = new Date(`${String(dueDate).slice(0, 10)}T00:00:00`).getTime();
  const today = new Date(`${todayKey}T00:00:00`).getTime();
  if (!Number.isFinite(due) || !Number.isFinite(today)) return 0;
  return Math.max(0, Math.round((today - due) / 86400000));
};

export interface StillToPaySummary {
  total: number;
  overdueAmount: number;
  overdueCount: number;
  upcomingAmount: number;
  upcomingCount: number;
}

/**
 * Hero total: everything not yet paid = overdue + upcoming (due today
 * counts as upcoming). Completed reminders never count; a monthly
 * reminder counts once, for its current due month only.
 */
export const summarizeStillToPay = (
  notes: Array<Pick<RepeatableReminder, 'due_date' | 'is_completed'> & { amount: number | string }>,
  todayKey: string,
): StillToPaySummary => {
  const summary: StillToPaySummary = {
    total: 0, overdueAmount: 0, overdueCount: 0, upcomingAmount: 0, upcomingCount: 0,
  };
  for (const note of notes) {
    if (note.is_completed) continue;
    const amount = Number(note.amount) || 0;
    if (String(note.due_date).slice(0, 10) < todayKey) {
      summary.overdueAmount += amount;
      summary.overdueCount += 1;
    } else {
      summary.upcomingAmount += amount;
      summary.upcomingCount += 1;
    }
  }
  summary.total = summary.overdueAmount + summary.upcomingAmount;
  return summary;
};
