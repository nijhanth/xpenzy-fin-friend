-- Fix: column reference "rule_id" is ambiguous (live, after the
-- next_date fix in 20261224183000): "Recurring expenses could not be
-- added" for Netflix due today.
--
-- process_due_recurring_expenses RETURNS TABLE (rule_id, rule_name,
-- occurrence_date, expense_id, amount, status, next_date,
-- error_message), so every one of those names is a PL/pgSQL OUT
-- variable. Qualifying table columns with aliases (183000) fixed the
-- SELECT/WHERE references, but three places cannot be alias-qualified
-- in PostgreSQL and still clash with the OUT variables:
--   * ON CONFLICT (rule_id, occurrence_date)  -- inference columns on
--     public.recurring_expense_runs
--   * DO UPDATE SET expense_id = ...          -- SET target
--   * UPDATE ... SET next_date = ...          -- SET target on
--     public.recurring_expense_rules
-- SET targets and ON CONFLICT inference columns are bare column names
-- by syntax, so the only correct resolution is
-- #variable_conflict use_column: inside SQL statements an unqualified
-- name that is both a column and a variable resolves to the column.
-- That is safe here because every OUT-variable assignment is already
-- qualified with the function name
-- (process_due_recurring_expenses.rule_id := ...) and every other
-- variable is p_*/v_*/r.*-prefixed, so no variable read is shadowed.
--
-- This migration replaces ALL recurring RPCs together so they cannot
-- drift apart again: sync_recurring_reminder,
-- merge_all_recurring_reminders, save_recurring_rule,
-- delete_recurring_rule (logic identical to
-- 20261224170000_recurring_reminder_merge.sql) and
-- process_due_recurring_expenses (logic identical to
-- 20261224183000). In every function each table is aliased
-- (rer = recurring_expense_rules, rerun = recurring_expense_runs,
-- ee = expense_entries, n = notes, it/st/ie = linked-note tables)
-- and every column reference that PostgreSQL allows to be qualified
-- is qualified with its alias; INSERT column lists, ON CONFLICT
-- inference columns and SET targets stay bare (syntax) and are
-- resolved by use_column / by having no same-named variable.
-- Safe to run whether or not 170000/180000/183000 already ran,
-- provided the tables/columns from 20261222220000 and the
-- manual_reminder_mode / recurring_merged_manual /
-- recurring_keep_both columns from 170000 exist; the ADD COLUMN
-- IF NOT EXISTS guards below cover the latter.

ALTER TABLE public.recurring_expense_rules
  ADD COLUMN IF NOT EXISTS manual_reminder_mode TEXT NOT NULL DEFAULT 'merge'
    CHECK (manual_reminder_mode IN ('merge', 'keep_both'));

ALTER TABLE public.notes
  ADD COLUMN IF NOT EXISTS recurring_merged_manual BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recurring_keep_both BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.sync_recurring_reminder(p_rule_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.recurring_expense_rules%ROWTYPE;
  v_note_id UUID;
  v_manual public.notes%ROWTYPE;
  v_has_manual BOOLEAN := false;
BEGIN
  SELECT rer.* INTO r FROM public.recurring_expense_rules AS rer
   WHERE rer.id = p_rule_id AND rer.user_id = auth.uid()
   FOR UPDATE OF rer;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF NOT r.reminder_enabled THEN
    IF r.reminder_id IS NOT NULL THEN
      UPDATE public.notes AS n SET is_completed = true, updated_at = now()
       WHERE n.id = r.reminder_id AND n.user_id = r.user_id;
    END IF;
    RETURN r.reminder_id;
  END IF;

  SELECT n.id INTO v_note_id FROM public.notes AS n
   WHERE n.recurring_rule_id = r.id AND n.user_id = r.user_id LIMIT 1;

  -- Same bill as a manual reminder: same title (case/space-insensitive),
  -- same amount, same due date, still open, not linked to any rule.
  SELECT n.* INTO v_manual FROM public.notes AS n
   WHERE n.user_id = r.user_id
     AND n.recurring_rule_id IS NULL
     AND NOT n.is_completed
     AND lower(regexp_replace(btrim(n.title), '\s+', ' ', 'g'))
         = lower(regexp_replace(btrim(r.name), '\s+', ' ', 'g'))
     AND n.amount = r.amount
     AND n.due_date = r.next_date
     AND (v_note_id IS NULL OR n.id <> v_note_id)
   ORDER BY n.created_at
   LIMIT 1;
  v_has_manual := FOUND;

  IF v_has_manual AND r.manual_reminder_mode = 'keep_both' THEN
    -- User explicitly kept both: flag the manual card so the app shows
    -- it as its own Manual reminder instead of collapsing it.
    UPDATE public.notes AS n SET recurring_keep_both = true, updated_at = now()
     WHERE n.id = v_manual.id AND NOT n.recurring_keep_both;
    v_has_manual := false;
  END IF;

  IF v_note_id IS NULL AND v_has_manual THEN
    -- Adopt the manual reminder as the rule's linked reminder. Its
    -- priority, category, reminder timing and links are preserved.
    UPDATE public.notes AS n SET
      recurring_rule_id = r.id,
      recurring_merged_manual = true,
      recurring_keep_both = false,
      title = r.name, amount = r.amount, due_date = r.next_date,
      is_completed = NOT r.is_active,
      repeat_monthly = false, repeat_anchor_day = NULL,
      updated_at = now()
     WHERE n.id = v_manual.id;
    v_note_id := v_manual.id;
  ELSIF v_note_id IS NULL THEN
    INSERT INTO public.notes AS n (
      user_id, title, amount, due_date, category, priority,
      is_completed, reminder, notes, repeat_monthly, repeat_anchor_day,
      recurring_rule_id
    ) VALUES (
      r.user_id, r.name, r.amount, r.next_date, r.category, 'medium',
      NOT r.is_active, '3 days before',
      'Auto-adds ' || r.frequency || ' from your recurring expense.',
      false, NULL, r.id
    ) RETURNING n.id INTO v_note_id;
  ELSE
    IF v_has_manual THEN
      -- Both cards already exist (the Netflix duplicate): merge the
      -- manual one into the linked auto card, move its transaction
      -- links over, then remove the manual row. Unique-link tables
      -- only move when the auto card has no link of that kind yet.
      UPDATE public.expense_entries AS ee SET linked_note_id = v_note_id
       WHERE ee.linked_note_id = v_manual.id AND ee.user_id = r.user_id;
      UPDATE public.investment_transactions AS it SET linked_note_id = v_note_id
       WHERE it.linked_note_id = v_manual.id AND it.user_id = r.user_id;
      IF NOT EXISTS (SELECT 1 FROM public.savings_transactions AS st
                      WHERE st.linked_note_id = v_note_id) THEN
        UPDATE public.savings_transactions AS st SET linked_note_id = v_note_id
         WHERE st.linked_note_id = v_manual.id;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.investment_entries AS ie
                      WHERE ie.linked_note_id = v_note_id) THEN
        UPDATE public.investment_entries AS ie SET linked_note_id = v_note_id
         WHERE ie.linked_note_id = v_manual.id;
      END IF;
      UPDATE public.notes AS n SET
        priority = v_manual.priority,
        reminder = coalesce(v_manual.reminder, n.reminder),
        category = v_manual.category,
        recurring_merged_manual = true,
        recurring_keep_both = false,
        updated_at = now()
       WHERE n.id = v_note_id;
      DELETE FROM public.notes AS n WHERE n.id = v_manual.id AND n.user_id = r.user_id;
    END IF;
    UPDATE public.notes AS n SET
      title = r.name, amount = r.amount, due_date = r.next_date,
      -- A merged manual reminder keeps its own category (Subscription);
      -- the rule category only owns cards the rule created itself.
      category = CASE WHEN n.recurring_merged_manual THEN n.category ELSE r.category END,
      is_completed = NOT r.is_active,
      repeat_monthly = false, repeat_anchor_day = NULL, updated_at = now()
     WHERE n.id = v_note_id AND n.user_id = r.user_id;
  END IF;

  UPDATE public.recurring_expense_rules AS rer
     SET reminder_id = v_note_id, updated_at = now()
   WHERE rer.id = r.id AND rer.reminder_id IS DISTINCT FROM v_note_id;
  RETURN v_note_id;
END;
$$;

-- Repair existing duplicates (Netflix x2) for the signed-in user.
CREATE OR REPLACE FUNCTION public.merge_all_recurring_reminders()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rule_id UUID;
  v_count INT := 0;
BEGIN
  IF auth.uid() IS NULL THEN RETURN 0; END IF;
  FOR v_rule_id IN
    SELECT rer.id FROM public.recurring_expense_rules AS rer WHERE rer.user_id = auth.uid()
  LOOP
    PERFORM public.sync_recurring_reminder(v_rule_id);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

-- Atomic save: upsert the rule (client-supplied id makes a retry after
-- a network failure update the same row, never insert a second rule)
-- and sync its reminder in the same transaction.
CREATE OR REPLACE FUNCTION public.save_recurring_rule(
  p_id UUID,
  p_name TEXT,
  p_amount NUMERIC,
  p_category TEXT,
  p_subcategory TEXT,
  p_frequency TEXT,
  p_start_date DATE,
  p_next_date DATE,
  p_anchor_day INT,
  p_anchor_month INT,
  p_account_id UUID,
  p_payment_mode TEXT,
  p_reminder_enabled BOOLEAN,
  p_is_active BOOLEAN,
  p_last_run_date DATE,
  p_manual_reminder_mode TEXT DEFAULT 'merge'
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := coalesce(p_id, gen_random_uuid());
  v_row public.recurring_expense_rules%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  INSERT INTO public.recurring_expense_rules AS rer (
    id, user_id, name, amount, category, subcategory, frequency,
    start_date, next_date, anchor_day, anchor_month, account_id,
    payment_mode, reminder_enabled, is_active, last_run_date,
    manual_reminder_mode, updated_at
  ) VALUES (
    v_id, auth.uid(), btrim(p_name), p_amount, p_category,
    coalesce(p_subcategory, ''), p_frequency, p_start_date, p_next_date,
    p_anchor_day, p_anchor_month, p_account_id, p_payment_mode,
    p_reminder_enabled, p_is_active, p_last_run_date,
    CASE WHEN p_manual_reminder_mode = 'keep_both' THEN 'keep_both' ELSE 'merge' END,
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name, amount = EXCLUDED.amount,
    category = EXCLUDED.category, subcategory = EXCLUDED.subcategory,
    frequency = EXCLUDED.frequency, start_date = EXCLUDED.start_date,
    next_date = EXCLUDED.next_date, anchor_day = EXCLUDED.anchor_day,
    anchor_month = EXCLUDED.anchor_month, account_id = EXCLUDED.account_id,
    payment_mode = EXCLUDED.payment_mode,
    reminder_enabled = EXCLUDED.reminder_enabled,
    is_active = EXCLUDED.is_active,
    last_run_date = EXCLUDED.last_run_date,
    manual_reminder_mode = EXCLUDED.manual_reminder_mode,
    updated_at = now()
  WHERE rer.user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Recurring expense not found'; END IF;

  PERFORM public.sync_recurring_reminder(v_id);
  SELECT rer.* INTO v_row FROM public.recurring_expense_rules AS rer WHERE rer.id = v_id;
  RETURN to_jsonb(v_row);
END;
$$;

-- Atomic delete with an explicit reminder choice:
--   p_keep_manual = false: rule + its linked auto reminder are deleted.
--     A separate manual reminder for the same bill is NOT touched.
--   p_keep_manual = true: the linked reminder is unlinked and kept as a
--     Manual reminder (monthly rules keep repeating monthly). If a
--     separate manual duplicate already exists, that card is the kept
--     one and the auto card is deleted with the rule.
CREATE OR REPLACE FUNCTION public.delete_recurring_rule(
  p_rule_id UUID,
  p_keep_manual BOOLEAN DEFAULT false
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.recurring_expense_rules%ROWTYPE;
  v_separate_manual BOOLEAN;
BEGIN
  SELECT rer.* INTO r FROM public.recurring_expense_rules AS rer
   WHERE rer.id = p_rule_id AND rer.user_id = auth.uid()
   FOR UPDATE OF rer;
  IF NOT FOUND THEN RETURN false; END IF;

  IF p_keep_manual AND r.reminder_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.notes AS n
       WHERE n.user_id = r.user_id AND n.recurring_rule_id IS NULL
         AND NOT n.is_completed AND n.id <> r.reminder_id
         AND lower(regexp_replace(btrim(n.title), '\s+', ' ', 'g'))
             = lower(regexp_replace(btrim(r.name), '\s+', ' ', 'g'))
         AND n.amount = r.amount AND n.due_date = r.next_date
    ) INTO v_separate_manual;
    IF NOT v_separate_manual THEN
      UPDATE public.notes AS n SET
        recurring_rule_id = NULL,
        recurring_merged_manual = false,
        recurring_keep_both = false,
        is_completed = false,
        repeat_monthly = (r.frequency = 'monthly'),
        repeat_anchor_day = CASE WHEN r.frequency = 'monthly' THEN r.anchor_day ELSE NULL END,
        notes = CASE
          WHEN n.notes LIKE 'Auto-adds % from your recurring expense.'
            THEN 'Manual reminder kept after deleting the recurring expense.'
          ELSE n.notes END,
        updated_at = now()
       WHERE n.id = r.reminder_id AND n.user_id = r.user_id;
      UPDATE public.recurring_expense_rules AS rer SET reminder_id = NULL WHERE rer.id = r.id;
    END IF;
  END IF;

  DELETE FROM public.recurring_expense_rules AS rer WHERE rer.id = r.id AND rer.user_id = r.user_id;
  RETURN true;
END;
$$;


DROP FUNCTION IF EXISTS public.process_due_recurring_expenses(DATE);

CREATE FUNCTION public.process_due_recurring_expenses(p_today DATE)
RETURNS TABLE (
  rule_id UUID,
  rule_name TEXT,
  occurrence_date DATE,
  expense_id UUID,
  amount NUMERIC,
  status TEXT,
  next_date DATE,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  r public.recurring_expense_rules%ROWTYPE;
  v_occurrence DATE;
  v_next DATE;
  v_expense_id UUID;
  v_status TEXT;
  v_failed BOOLEAN;
  v_guard INT;
BEGIN
  IF auth.uid() IS NULL OR p_today IS NULL THEN RETURN; END IF;

  FOR r IN
    SELECT rer.* FROM public.recurring_expense_rules AS rer
     WHERE rer.user_id = auth.uid() AND rer.is_active
       AND rer.next_date <= p_today
       AND rer.account_id IS NOT NULL
     ORDER BY rer.next_date
     FOR UPDATE OF rer SKIP LOCKED
  LOOP
    v_occurrence := r.next_date;
    v_guard := 0;
    WHILE v_occurrence <= p_today AND v_guard < 366 LOOP
      v_guard := v_guard + 1;
      v_failed := false;
      BEGIN
        v_expense_id := NULL;
        -- notes = rule name (e.g. Netflix) so the expense row shows
        -- the brand icon; account/category/payment come from the rule.
        INSERT INTO public.expense_entries AS ee (
          user_id, amount, date, account_id, category, subcategory,
          payment_mode, notes, linked_note_id,
          recurring_rule_id, recurring_occurrence_date
        ) VALUES (
          r.user_id, r.amount, v_occurrence, r.account_id, r.category,
          coalesce(r.subcategory, ''), r.payment_mode, r.name, r.reminder_id,
          r.id, v_occurrence
        )
        ON CONFLICT (recurring_rule_id, recurring_occurrence_date)
          WHERE recurring_rule_id IS NOT NULL AND recurring_occurrence_date IS NOT NULL
        DO NOTHING
        RETURNING ee.id INTO v_expense_id;

        IF v_expense_id IS NULL THEN
          SELECT ee.id INTO v_expense_id FROM public.expense_entries AS ee
           WHERE ee.recurring_rule_id = r.id
             AND ee.recurring_occurrence_date = v_occurrence
             AND ee.user_id = r.user_id;
          v_status := 'existing';
        ELSE
          v_status := 'created';
        END IF;

        INSERT INTO public.recurring_expense_runs AS rerun
          (user_id, rule_id, occurrence_date, expense_id)
        VALUES (r.user_id, r.id, v_occurrence, v_expense_id)
        ON CONFLICT (rule_id, occurrence_date)
        DO UPDATE SET expense_id = coalesce(
          rerun.expense_id, EXCLUDED.expense_id);

        UPDATE public.recurring_expense_rules AS rer SET
          last_run_date = v_occurrence,
          next_date = public.next_recurring_date(
            v_occurrence, r.frequency, r.anchor_day, r.anchor_month),
          updated_at = now()
        WHERE rer.id = r.id AND rer.user_id = r.user_id
        RETURNING rer.next_date INTO v_next;

        process_due_recurring_expenses.rule_id := r.id;
        process_due_recurring_expenses.rule_name := r.name;
        process_due_recurring_expenses.occurrence_date := v_occurrence;
        process_due_recurring_expenses.expense_id := v_expense_id;
        process_due_recurring_expenses.amount := r.amount;
        process_due_recurring_expenses.status := v_status;
        process_due_recurring_expenses.next_date := v_next;
        process_due_recurring_expenses.error_message := NULL;
        RETURN NEXT;
      EXCEPTION WHEN OTHERS THEN
        -- This occurrence stays due for the next retry; other rules
        -- and earlier occurrences in this run are unaffected.
        v_failed := true;
        process_due_recurring_expenses.rule_id := r.id;
        process_due_recurring_expenses.rule_name := r.name;
        process_due_recurring_expenses.occurrence_date := v_occurrence;
        process_due_recurring_expenses.expense_id := NULL;
        process_due_recurring_expenses.amount := r.amount;
        process_due_recurring_expenses.status := 'failed';
        process_due_recurring_expenses.next_date := v_occurrence;
        process_due_recurring_expenses.error_message := SQLERRM;
        RETURN NEXT;
      END;
      EXIT WHEN v_failed;
      v_occurrence := v_next;
    END LOOP;

    -- Roll the linked reminder to the advanced next date. A sync
    -- failure must not roll back the expense just created; the
    -- reminder repair on Reminders open re-syncs it.
    BEGIN
      PERFORM public.sync_recurring_reminder(r.id);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
END;
$$;


REVOKE ALL ON FUNCTION public.sync_recurring_reminder(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.merge_all_recurring_reminders() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_recurring_rule(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, DATE, DATE, INT, INT, UUID, TEXT, BOOLEAN, BOOLEAN, DATE, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_recurring_rule(UUID, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_due_recurring_expenses(DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_recurring_reminder(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.merge_all_recurring_reminders() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_recurring_rule(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, DATE, DATE, INT, INT, UUID, TEXT, BOOLEAN, BOOLEAN, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_recurring_rule(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_due_recurring_expenses(DATE) TO authenticated;

NOTIFY pgrst, 'reload schema';
