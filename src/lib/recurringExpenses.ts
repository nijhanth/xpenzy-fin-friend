// Pure recurring-expense schedule rules. Dates are calendar keys
// (yyyy-mm-dd) in Asia/Kolkata; no Date timezone shifting is used for
// monthly/yearly arithmetic.

export type RecurringFrequency = 'weekly' | 'monthly' | 'yearly';
export type RecurringPaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Net Banking';

export interface RecurringExpenseRule {
  id: string;
  name: string;
  amount: number;
  category: string;
  subcategory?: string;
  frequency: RecurringFrequency;
  /** First occurrence chosen by the user (any date). */
  startDate: string;
  /** Next occurrence not yet created. */
  nextDate: string;
  /** Original day-of-month; 31 clamps in short months and returns later. */
  anchorDay: number;
  /** Original month for yearly rules (1-12). */
  anchorMonth: number;
  accountId: string | null;
  paymentMode: RecurringPaymentMode;
  reminderEnabled: boolean;
  reminderId?: string | null;
  /** Same-bill manual reminder: merge into one card, or keep both. */
  manualReminderMode?: 'merge' | 'keep_both';
  isActive: boolean;
  lastRunDate?: string | null;
  source: 'database' | 'local';
}

export interface LegacyRecurringRule {
  id?: string;
  name?: string;
  amount?: number;
  category?: string;
  day?: number;
  lastRun?: string;
  accountId?: string | null;
}

const pad = (value: number) => String(value).padStart(2, '0');
export const isDateKey = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export const istTodayKey = (now = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);

const parts = (date: string) => date.slice(0, 10).split('-').map(Number);
const key = (year: number, month: number, day: number) =>
  `${year}-${pad(month)}-${pad(day)}`;
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export const nextRecurringDate = (
  date: string,
  frequency: RecurringFrequency,
  anchorDay?: number | null,
  anchorMonth?: number | null,
): string => {
  if (!isDateKey(date)) return date;
  const [year, month, day] = parts(date);
  if (frequency === 'weekly') {
    const next = new Date(Date.UTC(year, month - 1, day + 7));
    return key(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
  }
  if (frequency === 'monthly') {
    const monthIndex = month; // next month as a 0-based index
    const nextYear = year + Math.floor(monthIndex / 12);
    const nextMonth = (monthIndex % 12) + 1;
    const anchor = Math.min(31, Math.max(1, Math.round(Number(anchorDay) || day)));
    return key(nextYear, nextMonth, Math.min(anchor, daysInMonth(nextYear, nextMonth)));
  }
  const nextYear = year + 1;
  const targetMonth = Math.min(12, Math.max(1, Math.round(Number(anchorMonth) || month)));
  const anchor = Math.min(31, Math.max(1, Math.round(Number(anchorDay) || day)));
  return key(nextYear, targetMonth, Math.min(anchor, daysInMonth(nextYear, targetMonth)));
};

/** All due occurrences, oldest first. Cap prevents a bad old date creating thousands. */
export const dueOccurrences = (
  rule: Pick<RecurringExpenseRule, 'nextDate' | 'frequency' | 'anchorDay' | 'anchorMonth' | 'isActive'>,
  today: string,
  cap = 366,
): string[] => {
  if (!rule.isActive || !isDateKey(rule.nextDate) || !isDateKey(today)) return [];
  const due: string[] = [];
  let cursor = rule.nextDate;
  while (cursor <= today && due.length < cap) {
    due.push(cursor);
    const next = nextRecurringDate(cursor, rule.frequency, rule.anchorDay, rule.anchorMonth);
    if (next <= cursor) break;
    cursor = next;
  }
  return due;
};

export const advanceAfterOccurrences = (
  rule: Pick<RecurringExpenseRule, 'nextDate' | 'frequency' | 'anchorDay' | 'anchorMonth'>,
  occurrences: string[],
): string => occurrences.length
  ? nextRecurringDate(occurrences[occurrences.length - 1], rule.frequency, rule.anchorDay, rule.anchorMonth)
  : rule.nextDate;

export const recurringLabel = (rule: Pick<RecurringExpenseRule, 'frequency' | 'nextDate' | 'isActive'>): string => {
  const every = rule.frequency === 'weekly' ? 'Every week' : rule.frequency === 'yearly' ? 'Every year' : 'Every month';
  return `${every} · ${rule.isActive ? 'next' : 'paused, next'} ${rule.nextDate}`;
};

/**
 * Old local rules were monthly on day 1-28 and lastRun was yyyy-monthIndex.
 * If this month already ran, next is next month; otherwise it is this
 * month's chosen day (even if past, so the due runner catches it up once).
 */
export const normalizeLegacyRule = (legacy: LegacyRecurringRule, today = istTodayKey()): RecurringExpenseRule | null => {
  const name = String(legacy.name || '').trim();
  const amount = Number(legacy.amount);
  const day = Math.min(31, Math.max(1, Math.round(Number(legacy.day) || 1)));
  if (!name || !(amount > 0)) return null;
  const [year, month] = parts(today);
  const thisMonth = key(year, month, Math.min(day, daysInMonth(year, month)));
  const alreadyRan = legacy.lastRun === `${year}-${month - 1}`;
  const nextDate = alreadyRan ? nextRecurringDate(thisMonth, 'monthly', day) : thisMonth;
  return {
    id: String(legacy.id || ''),
    name,
    amount,
    category: String(legacy.category || name).trim() || name,
    frequency: 'monthly',
    startDate: nextDate,
    nextDate,
    anchorDay: day,
    anchorMonth: month,
    accountId: legacy.accountId ?? null,
    paymentMode: 'UPI',
    reminderEnabled: true,
    isActive: true,
    lastRunDate: alreadyRan ? thisMonth : null,
    source: 'local',
  };
};

export const normalizeLocalRule = (value: any, today = istTodayKey()): RecurringExpenseRule | null => {
  if (!value || typeof value !== 'object') return null;
  if (!value.frequency) return normalizeLegacyRule(value, today);
  const name = String(value.name || '').trim();
  const amount = Number(value.amount);
  const startDate = isDateKey(value.startDate) ? value.startDate : value.nextDate;
  const nextDate = isDateKey(value.nextDate) ? value.nextDate : startDate;
  if (!name || !(amount > 0) || !isDateKey(startDate) || !isDateKey(nextDate)) return null;
  const [, startMonth, startDay] = parts(startDate);
  return {
    id: String(value.id || ''),
    name,
    amount,
    category: String(value.category || 'Other').trim() || 'Other',
    subcategory: String(value.subcategory || ''),
    frequency: ['weekly', 'monthly', 'yearly'].includes(value.frequency) ? value.frequency : 'monthly',
    startDate,
    nextDate,
    anchorDay: Math.min(31, Math.max(1, Math.round(Number(value.anchorDay) || startDay))),
    anchorMonth: Math.min(12, Math.max(1, Math.round(Number(value.anchorMonth) || startMonth))),
    accountId: value.accountId ?? null,
    paymentMode: value.paymentMode || 'UPI',
    reminderEnabled: value.reminderEnabled !== false,
    reminderId: value.reminderId ?? null,
    manualReminderMode: value.manualReminderMode === 'keep_both' ? 'keep_both' : 'merge',
    isActive: value.isActive !== false,
    lastRunDate: value.lastRunDate ?? null,
    source: 'local',
  };
};
