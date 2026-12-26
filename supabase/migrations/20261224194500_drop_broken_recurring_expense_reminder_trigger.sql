-- Fix: live-only trigger function
-- public.sync_recurring_expense_to_reminder() breaks recurring
-- auto-add.
--
-- The previous live error was a missing NEW.is_recurring field.
-- Adding that column exposed the next error: while inserting into
-- public.notes, the trigger reads NEW.category_id. Neither the
-- recurring expense row nor public.notes uses category_id (both use
-- the text category column), so the insert still fails and rolls
-- back process_due_recurring_expenses().
--
-- This trigger is not defined by any migration in this repo and it
-- duplicates work the app already owns: save_recurring_rule(),
-- delete_recurring_rule(), merge_all_recurring_reminders(), and
-- process_due_recurring_expenses() all call/perform the maintained
-- public.sync_recurring_reminder(rule_id) RPC logic. Removing the
-- live-only trigger therefore does not remove reminder sync; it
-- removes a second, broken sync path.
--
-- Idempotent and safe to rerun:
--   1. Dynamically find and drop every non-internal table trigger,
--      on every table/schema, whose function is
--      public.sync_recurring_expense_to_reminder (any overload).
--   2. Drop that function (every overload) after its triggers.
--   3. Add/normalize is_recurring columns and backfill them.
--   4. Keep/recreate the aaa_* BEFORE triggers that derive
--      is_recurring from recurring_rule_id / repeat_monthly.

DO $$
DECLARE
  r RECORD;
BEGIN
  -- Drop the broken trigger wherever it was attached. Restricting
  -- the function to public avoids touching an unrelated same-named
  -- function in another schema, while the table itself may be in
  -- any schema. Internal partition-clone triggers are excluded:
  -- dropping their parent trigger removes the clones.
  FOR r IN
    SELECT
      table_ns.nspname AS table_schema,
      tbl.relname AS table_name,
      trg.tgname AS trigger_name
    FROM pg_catalog.pg_trigger AS trg
    JOIN pg_catalog.pg_class AS tbl
      ON tbl.oid = trg.tgrelid
    JOIN pg_catalog.pg_namespace AS table_ns
      ON table_ns.oid = tbl.relnamespace
    JOIN pg_catalog.pg_proc AS fn
      ON fn.oid = trg.tgfoid
    JOIN pg_catalog.pg_namespace AS fn_ns
      ON fn_ns.oid = fn.pronamespace
    WHERE fn_ns.nspname = 'public'
      AND fn.proname = 'sync_recurring_expense_to_reminder'
      AND NOT trg.tgisinternal
    ORDER BY table_ns.nspname, tbl.relname, trg.tgname
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS %I ON %I.%I',
      r.trigger_name,
      r.table_schema,
      r.table_name
    );
  END LOOP;

  -- Now drop every overload of the broken function. No CASCADE:
  -- if some unexpected non-trigger dependency still exists, fail
  -- visibly instead of silently dropping unrelated objects.
  FOR r IN
    SELECT
      fn_ns.nspname AS function_schema,
      fn.proname AS function_name,
      pg_catalog.pg_get_function_identity_arguments(fn.oid) AS identity_arguments
    FROM pg_catalog.pg_proc AS fn
    JOIN pg_catalog.pg_namespace AS fn_ns
      ON fn_ns.oid = fn.pronamespace
    WHERE fn_ns.nspname = 'public'
      AND fn.proname = 'sync_recurring_expense_to_reminder'
    ORDER BY fn.oid
  LOOP
    EXECUTE format(
      'DROP FUNCTION IF EXISTS %I.%I(%s)',
      r.function_schema,
      r.function_name,
      r.identity_arguments
    );
  END LOOP;
END;
$$;

-- Keep the is_recurring repair from 20261224193000 even if that
-- migration was not the one that reached the live database. The
-- broken trigger is already gone above, so these updates cannot
-- fire it.
ALTER TABLE public.expense_entries
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.notes
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.income_entries
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.recurring_expense_rules
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT true;

-- Keep the aaa_* triggers. They run before other BEFORE triggers
-- (PostgreSQL fires same-timing triggers in name order) and keep
-- the flag truthful for RPC inserts, which set recurring_rule_id
-- rather than is_recurring directly.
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

-- Backfill/normalize safely. IS DISTINCT FROM also repairs NULLs
-- if the column was created manually before this migration.
UPDATE public.expense_entries
   SET is_recurring = (recurring_rule_id IS NOT NULL)
 WHERE is_recurring IS DISTINCT FROM (recurring_rule_id IS NOT NULL);

UPDATE public.notes
   SET is_recurring = (
         recurring_rule_id IS NOT NULL
         OR COALESCE(repeat_monthly, false)
       )
 WHERE is_recurring IS DISTINCT FROM (
         recurring_rule_id IS NOT NULL
         OR COALESCE(repeat_monthly, false)
       );

UPDATE public.income_entries
   SET is_recurring = false
 WHERE is_recurring IS DISTINCT FROM false;

UPDATE public.recurring_expense_rules
   SET is_recurring = true
 WHERE is_recurring IS DISTINCT FROM true;

-- Normalize defaults/nullability in case a column pre-existed with
-- different settings. These are no-ops after the ADD COLUMNs above
-- on a database that did not already have the columns.
ALTER TABLE public.expense_entries
  ALTER COLUMN is_recurring SET DEFAULT false,
  ALTER COLUMN is_recurring SET NOT NULL;

ALTER TABLE public.notes
  ALTER COLUMN is_recurring SET DEFAULT false,
  ALTER COLUMN is_recurring SET NOT NULL;

ALTER TABLE public.income_entries
  ALTER COLUMN is_recurring SET DEFAULT false,
  ALTER COLUMN is_recurring SET NOT NULL;

ALTER TABLE public.recurring_expense_rules
  ALTER COLUMN is_recurring SET DEFAULT true,
  ALTER COLUMN is_recurring SET NOT NULL;

COMMENT ON COLUMN public.expense_entries.is_recurring IS
  'True when this expense was auto-added by a recurring rule (recurring_rule_id set). Kept in step by trigger.';
COMMENT ON COLUMN public.notes.is_recurring IS
  'True when this reminder is linked to a recurring rule or repeats monthly. Kept in step by trigger.';
COMMENT ON COLUMN public.income_entries.is_recurring IS
  'Reserved recurring flag; income entries are not recurring expenses.';
COMMENT ON COLUMN public.recurring_expense_rules.is_recurring IS
  'True for recurring expense rules.';

NOTIFY pgrst, 'reload schema';
