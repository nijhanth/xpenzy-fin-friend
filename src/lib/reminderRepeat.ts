// Pure reminder rules for Batch 4: monthly repeat, completion patch,
// overdue age and the To pay / To receive hero totals. No imports, so the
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

export type ReminderDirection = 'pay' | 'receive';

export interface ReminderMoneyNote extends Pick<RepeatableReminder, 'due_date' | 'is_completed'> {
  amount: number | string;
  title?: string | null;
  category?: string | null;
  notes?: string | null;
}

/**
 * Money direction. New reminders can choose category "To receive";
 * existing ones such as "Receive from Siddarth" are recognised from
 * their title/category/notes so they never count as money to pay.
 * Everything else (rent, EMI, bills, SIP) stays To pay.
 */
export const reminderDirection = (
  note: Pick<ReminderMoneyNote, 'title' | 'category' | 'notes'>,
): ReminderDirection => {
  const category = String(note.category || '').trim().toLowerCase();
  if (category === 'to receive' || category === 'receive' || category === 'income') return 'receive';
  const text = `${note.title || ''} ${note.notes || ''}`.toLowerCase();
  return /\b(receive|receiving|collect|refund|cashback|salary|income|rent received|return(?:ed)? (?:from|by)|repayment from|will pay me|owes me)\b/.test(text)
    ? 'receive'
    : 'pay';
};

export interface ReminderMoneySummary {
  total: number;
  /** Overdue (any month) + due in current month: pay/receive now. */
  nowAmount: number;
  nowCount: number;
  /** Due after current month. */
  futureAmount: number;
  futureCount: number;
  overdueAmount: number;
  overdueCount: number;
  upcomingAmount: number;
  upcomingCount: number;
  thisMonthAmount: number;
  thisMonthCount: number;
}

const emptySummary = (): ReminderMoneySummary => ({
  total: 0, nowAmount: 0, nowCount: 0, futureAmount: 0, futureCount: 0,
  overdueAmount: 0, overdueCount: 0,
  upcomingAmount: 0, upcomingCount: 0, thisMonthAmount: 0, thisMonthCount: 0,
});

/**
 * Hero totals, separated by direction. now* is overdue (any month)
 * plus due in the current calendar month — the big number. future*
 * is due after this month — the small number. total = now + future.
 * thisMonth* counts due dates in the current month. Completed never
 * count; a monthly reminder counts once, for its current due month.
 */
export const summarizeReminderMoney = (
  notes: ReminderMoneyNote[],
  todayKey: string,
  options?: { includeCompleted?: boolean },
): { toPay: ReminderMoneySummary; toReceive: ReminderMoneySummary } => {
  const result = { toPay: emptySummary(), toReceive: emptySummary() };
  const thisMonth = todayKey.slice(0, 7);
  for (const note of notes) {
    // Completed never count in active totals; the Completed filter
    // passes includeCompleted so its hero shows what was paid/received.
    if (note.is_completed && !options?.includeCompleted) continue;
    const summary = reminderDirection(note) === 'receive' ? result.toReceive : result.toPay;
    const amount = Number(note.amount) || 0;
    const due = String(note.due_date).slice(0, 10);
    if (due < todayKey) {
      summary.overdueAmount += amount;
      summary.overdueCount += 1;
    } else {
      summary.upcomingAmount += amount;
      summary.upcomingCount += 1;
    }
    if (due.slice(0, 7) === thisMonth) {
      summary.thisMonthAmount += amount;
      summary.thisMonthCount += 1;
    }
    if (due < todayKey || due.slice(0, 7) === thisMonth) {
      summary.nowAmount += amount;
      summary.nowCount += 1;
    } else {
      summary.futureAmount += amount;
      summary.futureCount += 1;
    }
  }
  result.toPay.total = result.toPay.overdueAmount + result.toPay.upcomingAmount;
  result.toReceive.total = result.toReceive.overdueAmount + result.toReceive.upcomingAmount;
  return result;
};

/** Back-compat: To pay only (receive reminders excluded). */
export type StillToPaySummary = ReminderMoneySummary;
export const summarizeStillToPay = (
  notes: ReminderMoneyNote[],
  todayKey: string,
): ReminderMoneySummary => summarizeReminderMoney(notes, todayKey).toPay;
