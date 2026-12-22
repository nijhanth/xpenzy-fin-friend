-- Recurring expenses: weekly / monthly / yearly, any start date.
-- Rules move from device localStorage to the user's account so every
-- device sees the same rule. Auto-create is one atomic RPC: claiming an
-- occurrence, inserting the expense, advancing next_date and rolling the
-- linked reminder happen together, and unique indexes make a second
-- device / double tap a no-op instead of a duplicate expense.

CREATE TABLE IF NOT EXISTS public.recurring_expense_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) > 0),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  category TEXT NOT NULL DEFAULT 'Other',
  subcategory TEXT NOT NULL DEFAULT '',
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly','monthly','yearly')),
  start_date DATE NOT NULL,
  next_date DATE NOT NULL,
  anchor_day SMALLINT NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
  anchor_month SMALLINT NOT NULL CHECK (anchor_month BETWEEN 1 AND 12),
  account_id UUID,
  FOREIGN KEY (account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id) ON DELETE SET NULL (account_id),
  payment_mode TEXT NOT NULL DEFAULT 'UPI'
    CHECK (payment_mode IN ('Cash','UPI','Card','Bank Transfer','Net Banking')),
  reminder_enabled BOOLEAN NOT NULL DEFAULT true,
  reminder_id UUID REFERENCES public.notes(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_run_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.recurring_expense_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rule_id UUID NOT NULL REFERENCES public.recurring_expense_rules(id) ON DELETE CASCADE,
  occurrence_date DATE NOT NULL,
  expense_id UUID REFERENCES public.expense_entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (rule_id, occurrence_date)
);

ALTER TABLE public.expense_entries
  ADD COLUMN IF NOT EXISTS recurring_rule_id UUID
    REFERENCES public.recurring_expense_rules(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recurring_occurrence_date DATE;

CREATE UNIQUE INDEX IF NOT EXISTS expense_entries_recurring_occurrence_uidx
  ON public.expense_entries (recurring_rule_id, recurring_occurrence_date)
  WHERE recurring_rule_id IS NOT NULL AND recurring_occurrence_date IS NOT NULL;

ALTER TABLE public.notes
  ADD COLUMN IF NOT EXISTS recurring_rule_id UUID
    REFERENCES public.recurring_expense_rules(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS notes_recurring_rule_uidx
  ON public.notes (recurring_rule_id)
  WHERE recurring_rule_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS recurring_rules_user_next_idx
  ON public.recurring_expense_rules (user_id, is_active, next_date);

ALTER TABLE public.recurring_expense_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_expense_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recurring_rules_own ON public.recurring_expense_rules;
CREATE POLICY recurring_rules_own ON public.recurring_expense_rules
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS recurring_runs_own_read ON public.recurring_expense_runs;
CREATE POLICY recurring_runs_own_read ON public.recurring_expense_runs
  FOR SELECT USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.recurring_expense_rules TO authenticated;
GRANT SELECT ON public.recurring_expense_runs TO authenticated;

-- Keep the linked reminder in step with a rule. The reminder is a plain
-- due-date note (repeat_monthly=false): the rule owns the schedule, so
-- weekly/yearly reminders roll correctly too. Paused / reminder-off
-- rules complete the note so it leaves Still-to-pay.
CREATE OR REPLACE FUNCTION public.sync_recurring_reminder(p_rule_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.recurring_expense_rules%ROWTYPE;
  v_note_id UUID;
BEGIN
  SELECT * INTO r FROM public.recurring_expense_rules
   WHERE id = p_rule_id AND user_id = auth.uid();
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

  IF v_note_id IS NULL THEN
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
    UPDATE public.notes SET
      title = r.name, amount = r.amount, due_date = r.next_date,
      category = r.category, is_completed = NOT r.is_active,
      repeat_monthly = false, repeat_anchor_day = NULL, updated_at = now()
     WHERE id = v_note_id AND user_id = r.user_id;
  END IF;

  UPDATE public.recurring_expense_rules
     SET reminder_id = v_note_id, updated_at = now()
   WHERE id = r.id AND reminder_id IS DISTINCT FROM v_note_id;
  RETURN v_note_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.next_recurring_date(
  p_date DATE, p_frequency TEXT, p_anchor_day INT, p_anchor_month INT
) RETURNS DATE
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_frequency
    WHEN 'weekly' THEN p_date + 7
    WHEN 'yearly' THEN make_date(
      extract(year FROM p_date)::int + 1,
      least(12, greatest(1, p_anchor_month)),
      least(
        least(31, greatest(1, p_anchor_day)),
        extract(day FROM (make_date(extract(year FROM p_date)::int + 1,
          least(12, greatest(1, p_anchor_month)), 1) + interval '1 month - 1 day'))::int
      ))
    ELSE make_date(
      extract(year FROM (date_trunc('month', p_date) + interval '1 month'))::int,
      extract(month FROM (date_trunc('month', p_date) + interval '1 month'))::int,
      least(
        least(31, greatest(1, p_anchor_day)),
        extract(day FROM (date_trunc('month', p_date) + interval '2 month - 1 day'))::int
      ))
  END;
$$;

-- Create every due occurrence for the signed-in user. p_today is the
-- user's Asia/Kolkata calendar day from the app. Returns created rows.
CREATE OR REPLACE FUNCTION public.process_due_recurring_expenses(p_today DATE)
RETURNS TABLE (rule_id UUID, rule_name TEXT, occurrence_date DATE, expense_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.recurring_expense_rules%ROWTYPE;
  v_occurrence DATE;
  v_expense_id UUID;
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
      v_expense_id := NULL;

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
        SELECT id INTO v_expense_id FROM public.expense_entries
         WHERE recurring_rule_id = r.id
           AND recurring_occurrence_date = v_occurrence;
      ELSE
        rule_id := r.id; rule_name := r.name;
        occurrence_date := v_occurrence; expense_id := v_expense_id;
        RETURN NEXT;
      END IF;

      INSERT INTO public.recurring_expense_runs
        (user_id, rule_id, occurrence_date, expense_id)
      VALUES (r.user_id, r.id, v_occurrence, v_expense_id)
      ON CONFLICT (rule_id, occurrence_date) DO NOTHING;

      UPDATE public.recurring_expense_rules SET
        last_run_date = v_occurrence,
        next_date = public.next_recurring_date(
          v_occurrence, r.frequency, r.anchor_day, r.anchor_month),
        updated_at = now()
      WHERE id = r.id
      RETURNING next_date INTO v_occurrence;
      -- v_occurrence now holds the new next_date for the loop check.
    END LOOP;
    PERFORM public.sync_recurring_reminder(r.id);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_recurring_reminder(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_due_recurring_expenses(DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_recurring_reminder(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_due_recurring_expenses(DATE) TO authenticated;

NOTIFY pgrst, 'reload schema';
