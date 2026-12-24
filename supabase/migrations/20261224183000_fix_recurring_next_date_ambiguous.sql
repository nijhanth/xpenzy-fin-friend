-- Fix: column reference "next_date" is ambiguous (seen live as
-- "Could not add auto recurring" for Netflix due today).
--
-- process_due_recurring_expenses RETURNS TABLE (... next_date DATE ...)
-- so next_date is a PL/pgSQL OUT variable, and
-- public.recurring_expense_rules also has a next_date column. The
-- unqualified next_date in the due-rules scan in
-- 20261224180000_recurring_due_repair.sql is therefore ambiguous and
-- every call failed before adding anything. The same clash applies to
-- the other OUT names that are also table columns: amount
-- (recurring_expense_rules / expense_entries), rule_id,
-- occurrence_date and expense_id (recurring_expense_runs).
--
-- The OUT names are the PostgREST result fields the app reads
-- (row.next_date, row.rule_id, ...), so they cannot be renamed.
-- Instead every table is aliased and every column reference is
-- qualified with its alias, and every OUT assignment is qualified
-- with the function name. Logic is otherwise identical to
-- 20261224180000: created / existing / failed per occurrence,
-- subtransaction isolation, unique occurrence guards, reminder roll.
-- DROP first (as in 20261224180000) because the pre-repair function
-- had a narrower RETURNS TABLE, which CREATE OR REPLACE cannot change;
-- this migration therefore works whether or not 20261224180000 ran.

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

REVOKE ALL ON FUNCTION public.process_due_recurring_expenses(DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_due_recurring_expenses(DATE) TO authenticated;

NOTIFY pgrst, 'reload schema';
