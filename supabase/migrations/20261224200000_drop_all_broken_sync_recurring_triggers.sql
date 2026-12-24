-- Superseding repair for the recurring auto-add failure.
--
-- The live database has (at least) TWO live-only broken trigger
-- functions, created outside these migrations:
--   * public.sync_recurring_expense_to_reminder()
--   * public.sync_recurring_rule_from_expense_entry()
-- Both read fields that do not exist on the rows they receive
-- (NEW.is_recurring first, then NEW.category_id). The previous repair
-- (20261224195500) dropped only the first one, so its is_recurring
-- backfill UPDATE on expense_entries still fired the second trigger
-- and rolled back with: record "new" has no field "category_id".
--
-- ORDER MATTERS: this migration FIRST drops every trigger and every
-- function in public whose name matches sync_recurring% -- except the
-- maintained public.sync_recurring_reminder(rule_id) RPC, which owns
-- reminder sync and is preserved untouched. Only after those broken
-- triggers are gone does it touch any application table, so no
-- backfill UPDATE can fire them.
--
-- The live database does not have the legacy singular recurring table.
-- The actual recurring tables are public.recurring_expense_rules and
-- public.recurring_expense_runs. This migration therefore never
-- statically references an optional application table: every ALTER,
-- UPDATE, COMMENT, and CREATE/DROP TRIGGER below is dynamic SQL run
-- only after to_regclass(...) proves that the table exists.
--
-- Safe to rerun, including on a database where some or all of the
-- optional tables below are absent, and whether or not any earlier
-- 20261224 repair already ran.

DO $migration$
DECLARE
  r RECORD;
  v_relation OID;
  v_has_recurring_rule_id BOOLEAN;
  v_has_repeat_monthly BOOLEAN;
  v_backfill_expression TEXT;
  v_new_expression TEXT;
  v_update_columns TEXT;
BEGIN
  -- 1. FIRST, before touching any application table: drop every
  --    non-internal trigger that either uses a public function whose
  --    name matches sync_recurring% or is itself named sync_recurring%,
  --    wherever that trigger was attached. The one exception is the
  --    maintained public.sync_recurring_reminder(rule_id) RPC: a
  --    trigger using it is preserved. This catches both known broken
  --    live-only functions (sync_recurring_expense_to_reminder and
  --    sync_recurring_rule_from_expense_entry) plus any sibling with
  --    the same prefix. Catalogs only, so it is safe when the
  --    functions, their triggers, or any application table is missing.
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
    WHERE NOT trg.tgisinternal
      AND NOT (
        fn_ns.nspname = 'public'
        AND fn.proname = 'sync_recurring_reminder'
      )
      AND (
        (
          fn_ns.nspname = 'public'
          AND fn.proname LIKE 'sync\_recurring%' ESCAPE '\'
        )
        OR trg.tgname LIKE 'sync\_recurring%' ESCAPE '\'
      )
    ORDER BY table_ns.nspname, tbl.relname, trg.tgname
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS %I ON %I.%I',
      r.trigger_name,
      r.table_schema,
      r.table_name
    );
  END LOOP;

  -- 2. Drop every overload of every public sync_recurring% function
  --    after its triggers -- except the maintained
  --    public.sync_recurring_reminder, which is preserved untouched.
  --    No CASCADE: an unexpected dependency should fail visibly rather
  --    than silently remove unrelated objects.
  FOR r IN
    SELECT
      fn_ns.nspname AS function_schema,
      fn.proname AS function_name,
      pg_catalog.pg_get_function_identity_arguments(fn.oid)
        AS identity_arguments
    FROM pg_catalog.pg_proc AS fn
    JOIN pg_catalog.pg_namespace AS fn_ns
      ON fn_ns.oid = fn.pronamespace
    WHERE fn_ns.nspname = 'public'
      AND fn.proname LIKE 'sync\_recurring%' ESCAPE '\'
      AND fn.proname <> 'sync_recurring_reminder'
    ORDER BY fn.oid
  LOOP
    EXECUTE format(
      'DROP FUNCTION IF EXISTS %I.%I(%s)',
      r.function_schema,
      r.function_name,
      r.identity_arguments
    );
  END LOOP;

  -- 3. Add and normalize is_recurring on each optional table that
  --    actually exists. Missing tables are skipped. Column-dependent
  --    backfills are also guarded, so an older table shape without
  --    recurring_rule_id or repeat_monthly cannot break the repair.
  FOR r IN
    SELECT *
    FROM (
      VALUES
        (
          'expense_entries',
          false,
          'True when this expense was auto-added by a recurring rule. Kept in step by trigger.'
        ),
        (
          'notes',
          false,
          'True when this reminder is linked to a recurring rule or repeats monthly. Kept in step by trigger.'
        ),
        (
          'income_entries',
          false,
          'Reserved recurring flag; income entries are not recurring expenses.'
        ),
        (
          'recurring_expense_rules',
          true,
          'True for recurring expense rules.'
        ),
        (
          'recurring_expense_runs',
          true,
          'True for recorded recurring expense occurrences.'
        )
    ) AS optional_table(table_name, default_value, column_comment)
  LOOP
    v_relation := to_regclass(format('public.%I', r.table_name));

    -- Skip absent relations and anything that is not an ordinary or
    -- partitioned table (for example, a view with the same name).
    IF v_relation IS NULL OR NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS cls
      WHERE cls.oid = v_relation
        AND cls.relkind IN ('r', 'p')
    ) THEN
      CONTINUE;
    END IF;

    v_has_recurring_rule_id := EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute AS att
      WHERE att.attrelid = v_relation
        AND att.attname = 'recurring_rule_id'
        AND att.attnum > 0
        AND NOT att.attisdropped
    );

    v_has_repeat_monthly := EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute AS att
      WHERE att.attrelid = v_relation
        AND att.attname = 'repeat_monthly'
        AND att.attnum > 0
        AND NOT att.attisdropped
    );

    v_backfill_expression := CASE r.table_name
      WHEN 'expense_entries' THEN
        CASE
          WHEN v_has_recurring_rule_id
            THEN '(recurring_rule_id IS NOT NULL)'
          ELSE 'false'
        END
      WHEN 'notes' THEN
        CASE
          WHEN v_has_recurring_rule_id AND v_has_repeat_monthly THEN
            '(recurring_rule_id IS NOT NULL OR COALESCE(repeat_monthly, false))'
          WHEN v_has_recurring_rule_id THEN
            '(recurring_rule_id IS NOT NULL)'
          WHEN v_has_repeat_monthly THEN
            'COALESCE(repeat_monthly, false)'
          ELSE 'false'
        END
      WHEN 'recurring_expense_rules' THEN 'true'
      WHEN 'recurring_expense_runs' THEN 'true'
      ELSE 'false'
    END;

    EXECUTE format(
      'ALTER TABLE public.%I '
      'ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN',
      r.table_name
    );

    EXECUTE format(
      'UPDATE public.%I SET is_recurring = %s '
      'WHERE is_recurring IS DISTINCT FROM %s',
      r.table_name,
      v_backfill_expression,
      v_backfill_expression
    );

    EXECUTE format(
      'ALTER TABLE public.%I '
      'ALTER COLUMN is_recurring SET DEFAULT %s, '
      'ALTER COLUMN is_recurring SET NOT NULL',
      r.table_name,
      CASE WHEN r.default_value THEN 'true' ELSE 'false' END
    );

    EXECUTE format(
      'COMMENT ON COLUMN public.%I.is_recurring IS %L',
      r.table_name,
      r.column_comment
    );
  END LOOP;

  -- 4. Keep expense is_recurring truthful, but only when the expense
  --    table exists. The function body is generated from the columns
  --    that are actually present, so it never reads a missing field.
  v_relation := to_regclass('public.expense_entries');
  IF v_relation IS NOT NULL AND EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS cls
    WHERE cls.oid = v_relation
      AND cls.relkind IN ('r', 'p')
  ) THEN
    v_has_recurring_rule_id := EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute AS att
      WHERE att.attrelid = v_relation
        AND att.attname = 'recurring_rule_id'
        AND att.attnum > 0
        AND NOT att.attisdropped
    );

    v_new_expression := CASE
      WHEN v_has_recurring_rule_id
        THEN '(NEW.recurring_rule_id IS NOT NULL)'
      ELSE 'false'
    END;

    EXECUTE format(
      'CREATE OR REPLACE FUNCTION public.set_expense_is_recurring() '
      'RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $body$ '
      'BEGIN NEW.is_recurring := %s; RETURN NEW; END; $body$',
      v_new_expression
    );

    EXECUTE
      'DROP TRIGGER IF EXISTS aaa_set_expense_is_recurring '
      'ON public.expense_entries';

    IF v_has_recurring_rule_id THEN
      EXECUTE
        'CREATE TRIGGER aaa_set_expense_is_recurring '
        'BEFORE INSERT OR UPDATE OF recurring_rule_id '
        'ON public.expense_entries '
        'FOR EACH ROW EXECUTE FUNCTION public.set_expense_is_recurring()';
    ELSE
      EXECUTE
        'CREATE TRIGGER aaa_set_expense_is_recurring '
        'BEFORE INSERT OR UPDATE ON public.expense_entries '
        'FOR EACH ROW EXECUTE FUNCTION public.set_expense_is_recurring()';
    END IF;
  END IF;

  -- 5. Same guarded treatment for reminder notes.
  v_relation := to_regclass('public.notes');
  IF v_relation IS NOT NULL AND EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS cls
    WHERE cls.oid = v_relation
      AND cls.relkind IN ('r', 'p')
  ) THEN
    v_has_recurring_rule_id := EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute AS att
      WHERE att.attrelid = v_relation
        AND att.attname = 'recurring_rule_id'
        AND att.attnum > 0
        AND NOT att.attisdropped
    );

    v_has_repeat_monthly := EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute AS att
      WHERE att.attrelid = v_relation
        AND att.attname = 'repeat_monthly'
        AND att.attnum > 0
        AND NOT att.attisdropped
    );

    v_new_expression := CASE
      WHEN v_has_recurring_rule_id AND v_has_repeat_monthly THEN
        '(NEW.recurring_rule_id IS NOT NULL '
        'OR COALESCE(NEW.repeat_monthly, false))'
      WHEN v_has_recurring_rule_id THEN
        '(NEW.recurring_rule_id IS NOT NULL)'
      WHEN v_has_repeat_monthly THEN
        'COALESCE(NEW.repeat_monthly, false)'
      ELSE 'false'
    END;

    EXECUTE format(
      'CREATE OR REPLACE FUNCTION public.set_note_is_recurring() '
      'RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $body$ '
      'BEGIN NEW.is_recurring := %s; RETURN NEW; END; $body$',
      v_new_expression
    );

    EXECUTE
      'DROP TRIGGER IF EXISTS aaa_set_note_is_recurring ON public.notes';

    v_update_columns := NULL;
    IF v_has_recurring_rule_id THEN
      v_update_columns := 'recurring_rule_id';
    END IF;
    IF v_has_repeat_monthly THEN
      v_update_columns := CASE
        WHEN v_update_columns IS NULL THEN 'repeat_monthly'
        ELSE v_update_columns || ', repeat_monthly'
      END;
    END IF;

    IF v_update_columns IS NULL THEN
      EXECUTE
        'CREATE TRIGGER aaa_set_note_is_recurring '
        'BEFORE INSERT OR UPDATE ON public.notes '
        'FOR EACH ROW EXECUTE FUNCTION public.set_note_is_recurring()';
    ELSE
      EXECUTE format(
        'CREATE TRIGGER aaa_set_note_is_recurring '
        'BEFORE INSERT OR UPDATE OF %s ON public.notes '
        'FOR EACH ROW EXECUTE FUNCTION public.set_note_is_recurring()',
        v_update_columns
      );
    END IF;
  END IF;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
