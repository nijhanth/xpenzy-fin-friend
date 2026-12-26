-- Recurring due-expense repair (Netflix ₹200 due today, missing from
-- Expenses). The old process_due_recurring_expenses had three ways to
-- leave a due rule with no visible expense and no signal:
--   1. An occurrence whose expense already existed (another device/run)
--      advanced the rule but returned nothing, so the app never
--      refreshed its expense list and the expense looked missing.
--   2. Any failure inside the run — one rule's insert, or the reminder
--      sync after it — rolled back the whole RPC, including expenses
--      already created for other rules, and the app only logged it.
--   3. Failures were indistinguishable from "nothing due".
-- This version reports every due occurrence as created / existing /
-- failed with amount and the advanced next_date, isolates each
-- occurrence and the reminder sync in subtransactions so one failure
-- cannot roll back another rule's expense, and keeps the unique
-- occurrence guards so retries and second devices never duplicate.
-- Existing due rules repair on the next app load / Existing recurring
-- open, which calls this RPC; no data backfill is needed here.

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
    SELECT * FROM public.recurring_expense_rules
     WHERE user_id = auth.uid() AND is_active AND next_date <= p_today
       AND account_id IS NOT NULL
     ORDER BY next_date
     FOR UPDATE SKIP LOCKED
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
        INSERT INTO public.expense_entries (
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
        RETURNING id INTO v_expense_id;

        IF v_expense_id IS NULL THEN
          SELECT e.id INTO v_expense_id FROM public.expense_entries e
           WHERE e.recurring_rule_id = r.id
             AND e.recurring_occurrence_date = v_occurrence
             AND e.user_id = r.user_id;
          v_status := 'existing';
        ELSE
          v_status := 'created';
        END IF;

        INSERT INTO public.recurring_expense_runs
          (user_id, rule_id, occurrence_date, expense_id)
        VALUES (r.user_id, r.id, v_occurrence, v_expense_id)
        ON CONFLICT (rule_id, occurrence_date)
        DO UPDATE SET expense_id = coalesce(
          public.recurring_expense_runs.expense_id, EXCLUDED.expense_id);

        UPDATE public.recurring_expense_rules SET
          last_run_date = v_occurrence,
          next_date = public.next_recurring_date(
            v_occurrence, r.frequency, r.anchor_day, r.anchor_month),
          updated_at = now()
        WHERE id = r.id AND user_id = r.user_id
        RETURNING recurring_expense_rules.next_date INTO v_next;

        rule_id := r.id;
        rule_name := r.name;
        occurrence_date := v_occurrence;
        expense_id := v_expense_id;
        amount := r.amount;
        status := v_status;
        next_date := v_next;
        error_message := NULL;
        RETURN NEXT;
      EXCEPTION WHEN OTHERS THEN
        -- This occurrence stays due for the next retry; other rules
        -- and earlier occurrences in this run are unaffected.
        v_failed := true;
        rule_id := r.id;
        rule_name := r.name;
        occurrence_date := v_occurrence;
        expense_id := NULL;
        amount := r.amount;
        status := 'failed';
        next_date := v_occurrence;
        error_message := SQLERRM;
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
