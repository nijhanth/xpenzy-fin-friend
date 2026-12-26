// Paid-month history for the Completed tab.
//
// Monthly manual reminders and auto-recurring reminders never become
// is_completed: the one card rolls to the next month (reminderRepeat
// completionPatch / recurring rule advance). So December Netflix was
// paid, yet Completed showed nothing. These entries are derived, not
// stored: auto rules from lastRunDate, monthly reminders from their
// linked payments. No database change, and already-paid months show
// immediately. One entry per reminder per paid month, newest first.

export interface HistoryNote {
  id: string;
  title: string;
  amount: number | string;
  due_date: string;
  category: string;
  priority: 'low' | 'medium' | 'high';
  is_completed: boolean;
  repeat_monthly?: boolean | null;
  recurring_rule_id?: string | null;
}

export interface HistoryRule {
  id: string;
  lastRunDate?: string | null;
  nextDate?: string | null;
  amount?: number | string | null;
}

export interface LinkedPayment {
  noteId: string;
  date: string;
  amount: number | string;
}

export interface CompletedHistoryEntry {
  key: string;
  noteId: string;
  title: string;
  amount: number;
  category: string;
  priority: HistoryNote['priority'];
  /** Date the paid month was due / paid (yyyy-MM-dd). */
  paidDate: string;
  /** Current upcoming due date of the same reminder. */
  nextDueDate: string;
  source: 'auto' | 'monthly';
}

const dateKey = (value: unknown): string => String(value || '').slice(0, 10);
const isDateKey = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

export const buildCompletedHistory = (
  notes: HistoryNote[],
  rules: HistoryRule[],
  linkedPayments: LinkedPayment[],
  todayKey: string,
): CompletedHistoryEntry[] => {
  const ruleById = new Map(rules.map((rule) => [rule.id, rule]));
  const entries: CompletedHistoryEntry[] = [];
  const seen = new Set<string>();

  const add = (note: HistoryNote, paidDate: string, amount: number, source: 'auto' | 'monthly') => {
    const monthKey = `${note.id}:${paidDate.slice(0, 7)}`;
    if (seen.has(monthKey)) return;
    seen.add(monthKey);
    entries.push({
      key: `history-${monthKey}`,
      noteId: note.id,
      title: note.title,
      amount,
      category: note.category,
      priority: note.priority || 'medium',
      paidDate,
      nextDueDate: dateKey(note.due_date),
      source,
    });
  };

  for (const note of notes) {
    // Real completed one-time reminders already show as themselves.
    if (note.is_completed) continue;
    const dueDate = dateKey(note.due_date);
    if (!isDateKey(dueDate)) continue;

    if (note.recurring_rule_id) {
      const rule = ruleById.get(note.recurring_rule_id);
      const lastRun = dateKey(rule?.lastRunDate);
      // Last occurrence already auto-added (Netflix 24-12-2026) while
      // the card shows the next date (Jan, or Feb if Jan was closed).
      if (isDateKey(lastRun) && lastRun < dueDate && lastRun <= todayKey) {
        add(note, lastRun, Number(rule?.amount ?? note.amount) || 0, 'auto');
      }
    }

    if (note.repeat_monthly === true || note.recurring_rule_id) {
      for (const payment of linkedPayments) {
        if (payment.noteId !== note.id) continue;
        const paidDate = dateKey(payment.date);
        // A payment before the current due month is a paid past month.
        // Same-month payment for the upcoming due date is not history yet.
        if (!isDateKey(paidDate) || paidDate >= dueDate || paidDate > todayKey) continue;
        add(note, paidDate, Number(payment.amount) || 0, note.recurring_rule_id ? 'auto' : 'monthly');
      }
    }
  }

  return entries.sort((a, b) => b.paidDate.localeCompare(a.paidDate) || a.title.localeCompare(b.title));
};
