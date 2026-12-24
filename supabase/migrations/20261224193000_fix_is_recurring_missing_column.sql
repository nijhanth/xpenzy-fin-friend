-- Fix: record "new" has no field "is_recurring" (live, recurring
-- auto-add still failing after 20261224183000 / 20261224190000).
--
-- Audit of every migration in this repo: no trigger or function on
-- public.expense_entries or public.notes references NEW.is_recurring
-- (expense triggers: update_expense_entries_updated_at,
-- update_budget_from_expenses_trigger, trg_update_goal_used_amount,
-- enforce_expense_monthly_limit, guard_restricted_goal_expense;
-- notes trigger: update_notes_updated_at), and neither table has an
-- is_recurring column. So the live database carries an extra
-- trigger/function (created outside these migrations, e.g. in the
-- dashboard) that reads NEW.is_recurring, and every insert it fires
-- on fails -- including the expense insert inside
-- process_due_recurring_expenses, which rolls the whole auto-add
-- back ("Recurring expenses could not be added").
--
-- Safe repair, no behaviour change for existing rows:
--   1. Add is_recurring (boolean, NOT NULL, default false) to the
--      tables that trigger can fire on: expense_entries and notes
--      (the two tables the recurring RPCs insert into), plus
--      income_entries (shares the enforce_monthly_feature_limit
--      trigger function with expense_entries, so a shared live
--      version of that function would break income inserts too)
--      and recurring_expense_rules (default true there).
--   2. Backfill true where the row is already known recurring:
--      expense_entries / notes linked to a recurring rule, and
--      notes with repeat_monthly on.
--   3. Keep the flag truthful for future inserts without touching
--      the RPCs: small BEFORE INSERT/UPDATE triggers derive
--      is_recurring from recurring_rule_id (and repeat_monthly on
--      notes). Their names start with "aaa_" so they run before
--      other BEFORE triggers on the same table (PostgreSQL fires
--      same-timing triggers in name order), meaning the live
--      trigger reads the correct value, not the default.
-- Idempotent: safe to run more than once, and safe whether or not
-- 20261224170000 / 180000 / 183000 / 190000 already ran, provided
-- recurring_rule_id exists (20261222220000, already live).

ALTER TABLE public.expense_entries
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.notes
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.income_entries
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.recurring_expense_rules
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN public.expense_entries.is_recurring IS
  'True when this expense was auto-added by a recurring rule (recurring_rule_id set). Kept in step by trigger.';
COMMENT ON COLUMN public.notes.is_recurring IS
  'True when this reminder is linked to a recurring rule or repeats monthly. Kept in step by trigger.';

-- Backfill rows that are already recurring.
UPDATE public.expense_entries
   SET is_recurring = true
 WHERE recurring_rule_id IS NOT NULL
   AND NOT is_recurring;

UPDATE public.notes
   SET is_recurring = true
 WHERE (recurring_rule_id IS NOT NULL OR repeat_monthly)
   AND NOT is_recurring;

-- Derive the flag on every future insert / link change, so the
-- recurring RPCs (which set recurring_rule_id, not is_recurring)
-- and manual repeat-monthly reminders both read correctly in any
-- trigger that checks NEW.is_recurring.
CREATE OR REPLACE FUNCTION public.set_expense_is_recurring()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.is_recurring := NEW.recurring_rule_id IS NOT NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS aaa_set_expense_is_recurring ON public.expense_entries;
CREATE TRIGGER aaa_set_expense_is_recurring
  BEFORE INSERT OR UPDATE OF recurring_rule_id ON public.expense_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_expense_is_recurring();

CREATE OR REPLACE FUNCTION public.set_note_is_recurring()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.is_recurring := NEW.recurring_rule_id IS NOT NULL
                      OR COALESCE(NEW.repeat_monthly, false);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS aaa_set_note_is_recurring ON public.notes;
CREATE TRIGGER aaa_set_note_is_recurring
  BEFORE INSERT OR UPDATE OF recurring_rule_id, repeat_monthly ON public.notes
  FOR EACH ROW EXECUTE FUNCTION public.set_note_is_recurring();

NOTIFY pgrst, 'reload schema';
