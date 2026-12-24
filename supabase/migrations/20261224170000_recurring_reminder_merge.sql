-- Duplicate reminder fix: a manual reminder (Netflix ₹200 due today) and
-- a recurring rule for the same bill must be ONE card, not two.
-- sync_recurring_reminder now adopts/merges the matching manual reminder
-- into the rule's linked reminder (preserving its priority, category,
-- reminder timing and transaction links) unless the user chose
-- "keep both". Save and delete become single atomic RPCs so a rule can
-- never half-save, duplicate on retry, or delete the wrong reminder.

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
  SELECT * INTO r FROM public.recurring_expense_rules
   WHERE id = p_rule_id AND user_id = auth.uid()
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF NOT r.reminder_enabled THEN
    IF r.reminder_id IS NOT NULL THEN
      UPDATE public.notes SET is_completed = true, updated_at = now()
       WHERE id = r.reminder_id AND user_id = r.user_id;
    END IF;
    RETURN r.reminder_id;
  END IF;

  SELECT id INTO v_note_id FROM public.notes
   WHERE recurring_rule_id = r.id AND user_id = r.user_id LIMIT 1;

  -- Same bill as a manual reminder: same title (case/space-insensitive),
  -- same amount, same due date, still open, not linked to any rule.
  SELECT * INTO v_manual FROM public.notes
   WHERE user_id = r.user_id
     AND recurring_rule_id IS NULL
     AND NOT is_completed
     AND lower(regexp_replace(btrim(title), '\s+', ' ', 'g'))
         = lower(regexp_replace(btrim(r.name), '\s+', ' ', 'g'))
     AND amount = r.amount
     AND due_date = r.next_date
     AND (v_note_id IS NULL OR id <> v_note_id)
   ORDER BY created_at
   LIMIT 1;
  v_has_manual := FOUND;

  IF v_has_manual AND r.manual_reminder_mode = 'keep_both' THEN
    -- User explicitly kept both: flag the manual card so the app shows
    -- it as its own Manual reminder instead of collapsing it.
    UPDATE public.notes SET recurring_keep_both = true, updated_at = now()
     WHERE id = v_manual.id AND NOT recurring_keep_both;
    v_has_manual := false;
  END IF;

  IF v_note_id IS NULL AND v_has_manual THEN
    -- Adopt the manual reminder as the rule's linked reminder. Its
    -- priority, category, reminder timing and links are preserved.
    UPDATE public.notes SET
      recurring_rule_id = r.id,
      recurring_merged_manual = true,
      recurring_keep_both = false,
      title = r.name, amount = r.amount, due_date = r.next_date,
      is_completed = NOT r.is_active,
      repeat_monthly = false, repeat_anchor_day = NULL,
      updated_at = now()
     WHERE id = v_manual.id;
    v_note_id := v_manual.id;
  ELSIF v_note_id IS NULL THEN
    INSERT INTO public.notes (
      user_id, title, amount, due_date, category, priority,
      is_completed, reminder, notes, repeat_monthly, repeat_anchor_day,
      recurring_rule_id
    ) VALUES (
      r.user_id, r.name, r.amount, r.next_date, r.category, 'medium',
      NOT r.is_active, '3 days before',
      'Auto-adds ' || r.frequency || ' from your recurring expense.',
      false, NULL, r.id
    ) RETURNING id INTO v_note_id;
  ELSE
    IF v_has_manual THEN
      -- Both cards already exist (the Netflix duplicate): merge the
      -- manual one into the linked auto card, move its transaction
      -- links over, then remove the manual row. Unique-link tables
      -- only move when the auto card has no link of that kind yet.
      UPDATE public.expense_entries SET linked_note_id = v_note_id
       WHERE linked_note_id = v_manual.id AND user_id = r.user_id;
      UPDATE public.investment_transactions SET linked_note_id = v_note_id
       WHERE linked_note_id = v_manual.id AND user_id = r.user_id;
      IF NOT EXISTS (SELECT 1 FROM public.savings_transactions
                      WHERE linked_note_id = v_note_id) THEN
        UPDATE public.savings_transactions SET linked_note_id = v_note_id
         WHERE linked_note_id = v_manual.id;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.investment_entries
                      WHERE linked_note_id = v_note_id) THEN
        UPDATE public.investment_entries SET linked_note_id = v_note_id
         WHERE linked_note_id = v_manual.id;
      END IF;
      UPDATE public.notes SET
        priority = v_manual.priority,
        reminder = coalesce(v_manual.reminder, reminder),
        category = v_manual.category,
        recurring_merged_manual = true,
        recurring_keep_both = false,
        updated_at = now()
       WHERE id = v_note_id;
      DELETE FROM public.notes WHERE id = v_manual.id AND user_id = r.user_id;
    END IF;
    UPDATE public.notes SET
      title = r.name, amount = r.amount, due_date = r.next_date,
      -- A merged manual reminder keeps its own category (Subscription);
      -- the rule category only owns cards the rule created itself.
      category = CASE WHEN recurring_merged_manual THEN category ELSE r.category END,
      is_completed = NOT r.is_active,
      repeat_monthly = false, repeat_anchor_day = NULL, updated_at = now()
     WHERE id = v_note_id AND user_id = r.user_id;
  END IF;

  UPDATE public.recurring_expense_rules
     SET reminder_id = v_note_id, updated_at = now()
   WHERE id = r.id AND reminder_id IS DISTINCT FROM v_note_id;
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
    SELECT id FROM public.recurring_expense_rules WHERE user_id = auth.uid()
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
  INSERT INTO public.recurring_expense_rules (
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
  WHERE public.recurring_expense_rules.user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Recurring expense not found'; END IF;

  PERFORM public.sync_recurring_reminder(v_id);
  SELECT * INTO v_row FROM public.recurring_expense_rules WHERE id = v_id;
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
  SELECT * INTO r FROM public.recurring_expense_rules
   WHERE id = p_rule_id AND user_id = auth.uid()
   FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  IF p_keep_manual AND r.reminder_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.notes
       WHERE user_id = r.user_id AND recurring_rule_id IS NULL
         AND NOT is_completed AND id <> r.reminder_id
         AND lower(regexp_replace(btrim(title), '\s+', ' ', 'g'))
             = lower(regexp_replace(btrim(r.name), '\s+', ' ', 'g'))
         AND amount = r.amount AND due_date = r.next_date
    ) INTO v_separate_manual;
    IF NOT v_separate_manual THEN
      UPDATE public.notes SET
        recurring_rule_id = NULL,
        recurring_merged_manual = false,
        recurring_keep_both = false,
        is_completed = false,
        repeat_monthly = (r.frequency = 'monthly'),
        repeat_anchor_day = CASE WHEN r.frequency = 'monthly' THEN r.anchor_day ELSE NULL END,
        notes = CASE
          WHEN notes LIKE 'Auto-adds % from your recurring expense.'
            THEN 'Manual reminder kept after deleting the recurring expense.'
          ELSE notes END,
        updated_at = now()
       WHERE id = r.reminder_id AND user_id = r.user_id;
      UPDATE public.recurring_expense_rules SET reminder_id = NULL WHERE id = r.id;
    END IF;
  END IF;

  DELETE FROM public.recurring_expense_rules WHERE id = r.id AND user_id = r.user_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_recurring_reminder(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.merge_all_recurring_reminders() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_recurring_rule(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, DATE, DATE, INT, INT, UUID, TEXT, BOOLEAN, BOOLEAN, DATE, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_recurring_rule(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_recurring_reminder(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.merge_all_recurring_reminders() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_recurring_rule(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, DATE, DATE, INT, INT, UUID, TEXT, BOOLEAN, BOOLEAN, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_recurring_rule(UUID, BOOLEAN) TO authenticated;

NOTIFY pgrst, 'reload schema';
