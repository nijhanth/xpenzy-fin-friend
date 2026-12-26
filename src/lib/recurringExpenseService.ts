import { supabase } from '@/integrations/supabase/client';
import {
  advanceAfterOccurrences, bringBackDateForRule, createCoalescingRunner, dueOccurrences, istTodayKey,
  nextRecurringDate, normalizeLocalRule, type RecurringExpenseRule,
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
  manualReminderMode: row.manual_reminder_mode === 'keep_both' ? 'keep_both' : 'merge',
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
  manual_reminder_mode: rule.manualReminderMode === 'keep_both' ? 'keep_both' : 'merge',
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
  /recurring_expense|process_due_recurring|sync_recurring|save_recurring_rule|delete_recurring_rule|merge_all_recurring|manual_reminder_mode|recurring_merged|recurring_keep_both/i.test(String(error?.message || ''));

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
  // Migrate device rules that have an account, every load — not once.
  // A rule saved locally during a network/schema hiccup (after the old
  // one-time migration flag was set) used to disappear from the list
  // here, which read as "recurring not saved properly".
  const local = loadLocal();
  const stillLocal: RecurringExpenseRule[] = [];
  for (const rule of local) {
    if (!rule.accountId) { stillLocal.push(rule); continue; }
    const duplicate = rules.some((db) => db.id === rule.id || (
      db.name.toLowerCase() === rule.name.toLowerCase() &&
      db.amount === rule.amount && db.frequency === rule.frequency &&
      db.nextDate === rule.nextDate));
    if (duplicate) continue;
    try {
      const saved = await saveRecurringRuleToDatabase(rule, userId);
      rules = [...rules, saved];
    } catch {
      stillLocal.push(rule); // keep visible locally; retry next load
    }
  }
  saveLocal(stillLocal);
  try { localStorage.setItem(MIGRATED_KEY, userId); } catch { /* ignore */ }
  return { rules: [...rules, ...stillLocal], databaseReady: true };
};

/** Repair manual+auto duplicates already in the database (Netflix x2). */
export const repairRecurringReminders = async (): Promise<void> => {
  const userId = await currentUserId().catch(() => null);
  if (!userId) return;
  const { error } = await (supabase as any).rpc('merge_all_recurring_reminders');
  if (error && !isMissingSchema(error)) throw error;
};

const saveRecurringRuleToDatabase = async (
  rule: RecurringExpenseRule,
  userId: string,
): Promise<RecurringExpenseRule> => {
  const id = rule.id || crypto.randomUUID();
  // Atomic RPC first: rule upsert + reminder sync in one transaction.
  // The client-supplied id makes a retry update the same row.
  const { data, error } = await (supabase as any).rpc('save_recurring_rule', {
    p_id: id,
    p_name: rule.name.trim(),
    p_amount: rule.amount,
    p_category: rule.category,
    p_subcategory: rule.subcategory || '',
    p_frequency: rule.frequency,
    p_start_date: rule.startDate,
    p_next_date: rule.nextDate,
    p_anchor_day: rule.anchorDay,
    p_anchor_month: rule.anchorMonth,
    p_account_id: rule.accountId,
    p_payment_mode: rule.paymentMode,
    p_reminder_enabled: rule.reminderEnabled,
    p_is_active: rule.isActive,
    p_last_run_date: rule.lastRunDate ?? null,
    p_manual_reminder_mode: rule.manualReminderMode === 'keep_both' ? 'keep_both' : 'merge',
  });
  if (!error && data) {
    const saved = fromRow(data);
    window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
    return saved;
  }
  if (error && !isMissingSchema(error)) throw error;
  // Pre-migration fallback: upsert by id, then sync. If sync fails the
  // rule is still saved; a retry with the same id updates it in place
  // instead of inserting a duplicate rule.
  const payload = { ...toRow(rule, userId), id };
  let { data: row, error: upsertError } = await (supabase as any)
    .from('recurring_expense_rules')
    .upsert(payload, { onConflict: 'id' }).select().single();
  if (upsertError && /manual_reminder_mode/i.test(String(upsertError.message || ''))) {
    const { manual_reminder_mode: _mode, ...withoutMode } = payload as any;
    ({ data: row, error: upsertError } = await (supabase as any)
      .from('recurring_expense_rules')
      .upsert(withoutMode, { onConflict: 'id' }).select().single());
  }
  if (upsertError) throw upsertError;
  const saved = fromRow(row);
  await syncReminder(saved.id);
  const { data: verified } = await (supabase as any)
    .from('recurring_expense_rules').select('*')
    .eq('id', saved.id).eq('user_id', userId).maybeSingle();
  if (!verified) throw new Error('Recurring expense could not be verified after saving. Please try again.');
  return fromRow(verified);
};

export const saveRecurringRule = async (
  rule: RecurringExpenseRule,
  _databaseReady?: boolean,
): Promise<RecurringExpenseRule> => {
  const userId = await currentUserId().catch(() => null);
  if (userId) {
    try {
      const saved = await saveRecurringRuleToDatabase(rule, userId);
      if (rule.id) saveLocal(loadLocal().filter((item) => item.id !== rule.id));
      return saved;
    } catch (error: any) {
      // Only a missing schema / offline device falls back to local;
      // real validation or permission errors must surface, not save
      // a phantom local rule the user thinks is in their account.
      if (!isMissingSchema(error) && !/fetch|network|offline/i.test(String(error?.message || ''))) {
        throw error;
      }
    }
  }
  const saved: RecurringExpenseRule = {
    ...rule, id: rule.id || crypto.randomUUID(), source: 'local',
  };
  const local = loadLocal();
  saveLocal(local.some((item) => item.id === saved.id)
    ? local.map((item) => item.id === saved.id ? saved : item)
    : [...local, saved]);
  return saved;
};

/**
 * Delete a recurring rule with an explicit reminder choice.
 * keepManual=false deletes the rule and its linked auto reminder only;
 * a separate manual reminder for the same bill is never touched.
 * keepManual=true keeps the reminder as a Manual reminder.
 */
export const deleteRecurringRule = async (
  rule: RecurringExpenseRule,
  keepManual = false,
): Promise<void> => {
  if (rule.source === 'local') {
    saveLocal(loadLocal().filter((item) => item.id !== rule.id));
    return;
  }
  await deleteRecurringRuleById(rule.id, keepManual);
};

export const deleteRecurringRuleById = async (
  ruleId: string,
  keepManual = false,
): Promise<void> => {
  const userId = await currentUserId();
  if (!userId) throw new Error('Not signed in');
  const { data, error } = await (supabase as any).rpc('delete_recurring_rule', {
    p_rule_id: ruleId, p_keep_manual: keepManual,
  });
  if (!error) {
    if (data === false) throw new Error('Recurring expense was already deleted.');
    window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
    return;
  }
  if (!isMissingSchema(error)) throw error;
  // Pre-migration fallback.
  if (keepManual) {
    const { data: rule } = await (supabase as any)
      .from('recurring_expense_rules').select('*')
      .eq('id', ruleId).eq('user_id', userId).maybeSingle();
    if (rule?.reminder_id) {
      const { error: unlinkError } = await (supabase as any).from('notes')
        .update({ recurring_rule_id: null, is_completed: false })
        .eq('id', rule.reminder_id).eq('user_id', userId);
      if (unlinkError) throw unlinkError;
      await (supabase as any).from('recurring_expense_rules')
        .update({ reminder_id: null }).eq('id', ruleId).eq('user_id', userId);
    }
  }
  const { data: deleted, error: deleteError } = await (supabase as any)
    .from('recurring_expense_rules')
    .delete().eq('id', ruleId).eq('user_id', userId).select('id');
  if (deleteError) throw deleteError;
  if (!deleted?.length) throw new Error('Recurring expense was already deleted.');
  window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
};

export interface RecurringRunItem {
  ruleId: string;
  name: string;
  occurrenceDate: string;
  amount?: number;
  expenseId?: string | null;
  nextDate?: string | null;
  error?: string | null;
}

export interface RecurringRunResult {
  /** Expenses inserted by this run. */
  created: RecurringRunItem[];
  /**
   * Occurrences whose expense already existed (another device/run
   * created it) while this rule still showed due. The rule advanced;
   * callers must refresh the expense list or it looks missing.
   */
  existing: RecurringRunItem[];
  /** Occurrences that could not be created; the rule stays due. */
  failed: RecurringRunItem[];
  /** Database unreachable: due rules remain pending and must retry. */
  deferred: boolean;
  databaseReady: boolean;
}

const emptyRun = (databaseReady: boolean, deferred = false): RecurringRunResult => ({
  created: [], existing: [], failed: [], deferred, databaseReady,
});

const isNetworkError = (error: any) =>
  /fetch|network|offline|failed to fetch/i.test(String(error?.message || error || ''));

/**
 * Auto-create due expenses. Database path is one atomic RPC with unique
 * occurrence guards. Local fallback (migration not run) claims
 * occurrences in localStorage before creating, and only advances a
 * rule after every occurrence for it was created successfully.
 *
 * Calls made while a run is in flight queue one follow-up run instead
 * of sharing the in-flight result: an app-open run that queried before
 * a rule due today was saved must not swallow that rule's expense.
 */
export const processDueRecurring = createCoalescingRunner(
  (addExpense: (expense: any) => Promise<any>, today = istTodayKey()) =>
    processDueRecurringOnce(addExpense, today),
);

const processLocalDueRecurring = async (
  addExpense: (expense: any) => Promise<any>,
  today: string,
): Promise<RecurringRunResult> => {
  const rules = loadLocal();
  const result = emptyRun(false);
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
      if (!expense) {
        allCreated = false;
        result.failed.push({
          ruleId: rule.id, name: rule.name, occurrenceDate,
          amount: rule.amount, error: 'Expense could not be saved.',
        });
        break;
      }
      result.created.push({
        ruleId: rule.id, name: rule.name, occurrenceDate,
        amount: rule.amount, expenseId: expense.id ?? null,
      });
    }
    if (allCreated) {
      const nextDate = advanceAfterOccurrences(rule, due);
      nextRules[index] = {
        ...rule, lastRunDate: due[due.length - 1], nextDate,
      };
      result.created = result.created.map((item) =>
        item.ruleId === rule.id ? { ...item, nextDate } : item);
      changed = true;
    }
  }
  if (changed) saveLocal(nextRules);
  return result;
};

const processDueRecurringOnce = async (
  addExpense: (expense: any) => Promise<any>,
  today: string,
): Promise<RecurringRunResult> => {
  const userId = await currentUserId().catch(() => null);
  if (!userId) return processLocalDueRecurring(addExpense, today);

  // One retry on a dropped fetch: a transient network failure must not
  // read as "nothing due" while a rule due today sits unprocessed.
  let data: any = null;
  let error: any = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    ({ data, error } = await (supabase as any)
      .rpc('process_due_recurring_expenses', { p_today: today }));
    if (!error || !isNetworkError(error) || attempt === 1) break;
    await new Promise((resolve) => setTimeout(resolve, 800));
  }

  if (!error) {
    const result = emptyRun(true);
    for (const row of data || []) {
      const item: RecurringRunItem = {
        ruleId: row.rule_id,
        name: row.rule_name,
        occurrenceDate: String(row.occurrence_date).slice(0, 10),
        amount: row.amount == null ? undefined : Number(row.amount),
        expenseId: row.expense_id ?? null,
        nextDate: row.next_date ? String(row.next_date).slice(0, 10) : null,
        error: row.error_message ?? null,
      };
      // Older RPC shape has no status: every returned row was created.
      if (row.status === 'existing') result.existing.push(item);
      else if (row.status === 'failed') result.failed.push(item);
      else result.created.push(item);
    }
    if (result.created.length || result.existing.length) {
      window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
    }
    return result;
  }

  if (isMissingSchema(error)) return processLocalDueRecurring(addExpense, today);
  if (isNetworkError(error)) {
    // Database rules cannot be checked right now. Process any genuinely
    // local rules, but report deferred so callers surface "pending"
    // instead of silently leaving a due database rule unadded; the
    // app retries on reconnect/focus and when Existing recurring opens.
    const local = await processLocalDueRecurring(addExpense, today);
    return { ...local, deferred: true };
  }
  throw error;
};

/**
 * Close the current occurrence without auto-adding its expense
 * ("Close this month" on the reminder card). The rule advances one
 * period and its reminder moves to the new next date; future
 * occurrences keep running. expectedNextDate guards against closing
 * a different occurrence than the one the user saw.
 */
export const skipRecurringOccurrenceById = async (
  ruleId: string,
  expectedNextDate?: string | null,
): Promise<RecurringExpenseRule> => {
  const { rules } = await loadRecurringRules();
  const rule = rules.find((item) => item.id === ruleId);
  if (!rule) throw new Error('This recurring expense was not found. It may have been deleted.');
  if (expectedNextDate && rule.nextDate !== expectedNextDate) {
    throw new Error('This recurring date already changed. Please check the new date and try again.');
  }
  const saved = await saveRecurringRule({
    ...rule,
    nextDate: nextRecurringDate(rule.nextDate, rule.frequency, rule.anchorDay, rule.anchorMonth),
  });
  window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
  return saved;
};

/**
 * Undo "Close this month": bring the skipped occurrence back.
 * Netflix example: next 24-02 after Jan was closed by mistake ->
 * next returns to 24-01, so Jan auto-adds on its date again.
 * Guarded by expectedNextDate and bringBackDateForRule, so a date
 * that already auto-added can never be brought back as a duplicate.
 */
export const restorePreviousRecurringOccurrenceById = async (
  ruleId: string,
  expectedNextDate?: string | null,
): Promise<RecurringExpenseRule> => {
  const { rules } = await loadRecurringRules();
  const rule = rules.find((item) => item.id === ruleId);
  if (!rule) throw new Error('This recurring expense was not found. It may have been deleted.');
  if (expectedNextDate && rule.nextDate !== expectedNextDate) {
    throw new Error('This recurring date already changed. Please check the new date and try again.');
  }
  const bringBack = bringBackDateForRule(rule);
  if (!bringBack) {
    throw new Error('There is no skipped date to bring back. The previous date was already added.');
  }
  const saved = await saveRecurringRule({ ...rule, nextDate: bringBack });
  window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT));
  return saved;
};
