import { supabase } from '@/integrations/supabase/client';
import {
  advanceAfterOccurrences, dueOccurrences, istTodayKey, normalizeLocalRule,
  type RecurringExpenseRule,
} from '@/lib/recurringExpenses';
import { REMINDERS_CHANGED_EVENT } from '@/lib/reminderCompletion';

export const RECURRING_LOCAL_KEY = 'xpenzy-recurring-expenses';
const MIGRATED_KEY = 'xpenzy-recurring-expenses-migrated-v2';

const loadLocal = (): RecurringExpenseRule[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECURRING_LOCAL_KEY) || '[]');
    return Array.isArray(parsed)
      ? parsed.map((rule) => normalizeLocalRule(rule)).filter(Boolean) as RecurringExpenseRule[]
      : [];
  } catch { return []; }
};
const saveLocal = (rules: RecurringExpenseRule[]) => {
  try { localStorage.setItem(RECURRING_LOCAL_KEY, JSON.stringify(rules)); } catch { /* ignore */ }
};

const fromRow = (row: any): RecurringExpenseRule => ({
  id: row.id,
  name: row.name,
  amount: Number(row.amount),
  category: row.category || 'Other',
  subcategory: row.subcategory || '',
  frequency: row.frequency,
  startDate: String(row.start_date).slice(0, 10),
  nextDate: String(row.next_date).slice(0, 10),
  anchorDay: Number(row.anchor_day),
  anchorMonth: Number(row.anchor_month),
  accountId: row.account_id ?? null,
  paymentMode: row.payment_mode || 'UPI',
  reminderEnabled: row.reminder_enabled !== false,
  reminderId: row.reminder_id ?? null,
  isActive: row.is_active !== false,
  lastRunDate: row.last_run_date ? String(row.last_run_date).slice(0, 10) : null,
  source: 'database',
});

const toRow = (rule: Omit<RecurringExpenseRule, 'id' | 'source'>, userId: string) => ({
  user_id: userId,
  name: rule.name.trim(),
  amount: rule.amount,
  category: rule.category,
  subcategory: rule.subcategory || '',
  frequency: rule.frequency,
  start_date: rule.startDate,
  next_date: rule.nextDate,
  anchor_day: rule.anchorDay,
  anchor_month: rule.anchorMonth,
  account_id: rule.accountId,
  payment_mode: rule.paymentMode,
  reminder_enabled: rule.reminderEnabled,
  is_active: rule.isActive,
  last_run_date: rule.lastRunDate ?? null,
  updated_at: new Date().toISOString(),
});

const currentUserId = async (): Promise<string | null> => {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
};

const isMissingSchema = (error: any) =>
  ['42P01', 'PGRST205', 'PGRST202'].includes(error?.code) ||
  /recurring_expense|process_due_recurring|sync_recurring/i.test(String(error?.message || ''));

const syncReminder = async (ruleId: string) => {
  const { error } = await (supabase as any).rpc('sync_recurring_reminder', { p_rule_id: ruleId });
  if (error && !isMissingSchema(error)) throw error;
  window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
};

export interface RecurringLoadResult {
  rules: RecurringExpenseRule[];
  databaseReady: boolean;
}

/**
 * Database rules are the source of truth. Existing device rules migrate
 * once (only when they have an account; account-less legacy rules stay
 * local and paused-by-omission until edited with an account). If the
 * migration has not run yet, local rules keep working on this device.
 */
export const loadRecurringRules = async (): Promise<RecurringLoadResult> => {
  const userId = await currentUserId().catch(() => null);
  if (!userId) return { rules: loadLocal(), databaseReady: false };
  const { data, error } = await (supabase as any)
    .from('recurring_expense_rules').select('*').eq('user_id', userId)
    .order('next_date', { ascending: true });
  if (error) {
    // Offline / schema not migrated yet: device rules still show and run.
    if (isMissingSchema(error) || /fetch|network|offline/i.test(String(error.message || ''))) {
      return { rules: loadLocal(), databaseReady: false };
    }
    throw error;
  }
  let rules = (data || []).map(fromRow);
  const local = loadLocal();
  let migrated = false;
  try { migrated = localStorage.getItem(MIGRATED_KEY) === userId; } catch { /* ignore */ }
  if (!migrated && local.length) {
    for (const rule of local) {
      if (!rule.accountId) continue;
      const duplicate = rules.some((db) =>
        db.name.toLowerCase() === rule.name.toLowerCase() &&
        db.amount === rule.amount && db.frequency === rule.frequency &&
        db.nextDate === rule.nextDate);
      if (duplicate) continue;
      const { data: inserted, error: insertError } = await (supabase as any)
        .from('recurring_expense_rules').insert(toRow(rule, userId)).select().single();
      if (insertError) throw insertError;
      const saved = fromRow(inserted);
      await syncReminder(saved.id);
      rules = [...rules, saved];
    }
    try { localStorage.setItem(MIGRATED_KEY, userId); } catch { /* ignore */ }
    // Keep account-less legacy rules visible locally; migrated ones now
    // live in the database and must not run twice from localStorage.
    saveLocal(local.filter((rule) => !rule.accountId));
  }
  const remainingLocal = loadLocal().filter((rule) => !rule.accountId);
  return { rules: [...rules, ...remainingLocal], databaseReady: true };
};

export const saveRecurringRule = async (
  rule: RecurringExpenseRule,
  databaseReady: boolean,
): Promise<RecurringExpenseRule> => {
  const userId = databaseReady ? await currentUserId() : null;
  if (!databaseReady || !userId) {
    const saved: RecurringExpenseRule = {
      ...rule, id: rule.id || crypto.randomUUID(), source: 'local',
    };
    const local = loadLocal();
    saveLocal(local.some((item) => item.id === saved.id)
      ? local.map((item) => item.id === saved.id ? saved : item)
      : [...local, saved]);
    return saved;
  }
  const payload = toRow(rule, userId);
  const query = rule.id && rule.source === 'database'
    ? (supabase as any).from('recurring_expense_rules').update(payload)
        .eq('id', rule.id).eq('user_id', userId)
    : (supabase as any).from('recurring_expense_rules').insert(payload);
  const { data, error } = await query.select().single();
  if (error) throw error;
  const saved = fromRow(data);
  await syncReminder(saved.id);
  if (rule.source === 'local' && rule.id) {
    saveLocal(loadLocal().filter((item) => item.id !== rule.id));
  }
  return saved;
};

export const deleteRecurringRule = async (rule: RecurringExpenseRule): Promise<void> => {
  if (rule.source === 'local') {
    saveLocal(loadLocal().filter((item) => item.id !== rule.id));
    return;
  }
  const userId = await currentUserId();
  if (!userId) throw new Error('Not signed in');
  // Notes FK cascades, so the linked reminder is removed with the rule;
  // expenses already created stay (their rule link is set null).
  const { error } = await (supabase as any).from('recurring_expense_rules')
    .delete().eq('id', rule.id).eq('user_id', userId);
  if (error) throw error;
  window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
};

export interface RecurringRunResult {
  created: Array<{ ruleId: string; name: string; occurrenceDate: string }>;
  databaseReady: boolean;
}

/**
 * Auto-create due expenses. Database path is one atomic RPC with unique
 * occurrence guards. Local fallback (migration not run / offline schema)
 * claims occurrences in localStorage before creating, and only advances
 * a rule after every occurrence for it was created successfully.
 */
let dueRunInFlight: Promise<RecurringRunResult> | null = null;

export const processDueRecurring = (
  addExpense: (expense: any) => Promise<any>,
  today = istTodayKey(),
): Promise<RecurringRunResult> => {
  // AppLayout and the Expenses button can mount together; share one run.
  if (dueRunInFlight) return dueRunInFlight;
  dueRunInFlight = processDueRecurringOnce(addExpense, today)
    .finally(() => { dueRunInFlight = null; });
  return dueRunInFlight;
};

const processDueRecurringOnce = async (
  addExpense: (expense: any) => Promise<any>,
  today: string,
): Promise<RecurringRunResult> => {
  const userId = await currentUserId().catch(() => null);
  if (userId) {
    const { data, error } = await (supabase as any)
      .rpc('process_due_recurring_expenses', { p_today: today });
    if (!error) {
      const created = (data || []).map((row: any) => ({
        ruleId: row.rule_id, name: row.rule_name,
        occurrenceDate: String(row.occurrence_date).slice(0, 10),
      }));
      if (created.length) window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
      return { created, databaseReady: true };
    }
    if (!isMissingSchema(error) && !/fetch|network|offline/i.test(String(error.message || ''))) throw error;
  }

  const rules = loadLocal();
  const created: RecurringRunResult['created'] = [];
  let changed = false;
  const nextRules = [...rules];
  for (let index = 0; index < nextRules.length; index += 1) {
    const rule = nextRules[index];
    if (!rule.accountId) continue;
    const due = dueOccurrences(rule, today);
    if (!due.length) continue;
    let allCreated = true;
    for (const occurrenceDate of due) {
      const expense = await addExpense({
        amount: rule.amount, category: rule.category,
        subcategory: rule.subcategory || '', notes: rule.name,
        date: occurrenceDate, paymentMode: rule.paymentMode,
        accountId: rule.accountId,
      });
      if (!expense) { allCreated = false; break; }
      created.push({ ruleId: rule.id, name: rule.name, occurrenceDate });
    }
    if (allCreated) {
      nextRules[index] = {
        ...rule,
        lastRunDate: due[due.length - 1],
        nextDate: advanceAfterOccurrences(rule, due),
      };
      changed = true;
    }
  }
  if (changed) saveLocal(nextRules);
  return { created, databaseReady: false };
};
