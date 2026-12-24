-- Final repair for the recurring auto-add failure: the three
-- remaining live-only triggers
--   expense_entries_sync_recurring_rule_before_insert
--   expense_entries_sync_recurring_rule_before_update
--   expense_entries_sync_recurring_rule_before_delete
-- on public.expense_entries.
--
-- Why 20261224200000 missed them: it only dropped triggers whose
-- name STARTS with sync_recurring (LIKE 'sync_recurring%'). These
-- trigger names merely CONTAIN sync_recurring_rule, and their
-- function is not named sync_recurring% either. Its body references
-- the non-existent public.recurring_transactions table and reads
-- NEW.is_recurring, which expense_entries does not have, so every
-- expense insert/update/delete it fires on fails -- including the
-- expense insert inside process_due_recurring_expenses, which is
-- the "Recurring expenses could not be added" error.
--
-- ORDER MATTERS: this migration FIRST drops, before touching any
-- application table, every non-internal trigger that is provably
-- part of the broken live-only recurring sync:
--   * trigger name or function name contains sync_recurring, or
--   * function body references public.recurring_transactions or
--     public.recurring_expenses while that table does not exist, or
--   * function body reads NEW./OLD. is_recurring or category_id
--     while the table the trigger is attached to has no such
--     column (so the trigger can only ever raise
--     record "new"/"old" has no field ...).
-- It then drops the functions those triggers used, plus any orphan
-- public function matching the name/body criteria above.
--
-- The maintained recurring RPCs are never dropped:
-- sync_recurring_reminder (owns reminder sync),
-- process_due_recurring_expenses, save_recurring_rule,
-- delete_recurring_rule, merge_all_recurring_reminders. The
-- aaa_set_*_is_recurring helpers are recreated in steps 4-5.
-- Legitimate triggers that read NEW.category_id on a table that
-- actually has category_id are untouched.
--
-- Only after the broken triggers are gone does it add/backfill
-- is_recurring (guarded by to_regclass, as in 20261224200000), so
-- no backfill UPDATE can fire them. Safe to rerun, including when
-- some optional tables are absent and whether or not any earlier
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
  v_dropped_function_oids OID[] := '{}';
  -- Maintained recurring functions: never dropped, even though
  -- their names/bodies mention recurring sync.
  v_maintained TEXT[] := ARRAY[
    'sync_recurring_reminder',
    'process_due_recurring_expenses',
    'save_recurring_rule',
    'delete_recurring_rule',
    'merge_all_recurring_reminders'
  ];
BEGIN
  -- 1. FIRST, before touching any application table: drop every
  --    broken live-only recurring-sync trigger, wherever attached.
  --    Catalogs only, so this is safe when the functions, their
  --    triggers, or any application table is missing.
  FOR r IN
    SELECT
      table_ns.nspname AS table_schema,
      tbl.relname AS table_name,
      trg.tgname AS trigger_name,
      fn.oid AS function_oid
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
        AND fn.proname = ANY (v_maintained)
      )
      AND (
        -- Name contains sync_recurring anywhere, e.g.
        -- expense_entries_sync_recurring_rule_before_insert.
        trg.tgname ILIKE '%sync\_recurring%' ESCAPE '\'
        OR fn.proname ILIKE '%sync\_recurring%' ESCAPE '\'
        -- Body references a recurring table that does not exist.
        OR (
          fn.prosrc ~* '\mrecurring_transactions\M'
          AND to_regclass('public.recurring_transactions') IS NULL
        )
        OR (
          fn.prosrc ~* '\mrecurring_expenses\M'
          AND to_regclass('public.recurring_expenses') IS NULL
        )
        -- Body reads NEW./OLD. is_recurring or category_id that
        -- the attached table does not have: provably broken.
        OR (
          fn.prosrc ~* '\m(NEW|OLD)\.is_recurring\M'
          AND NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_attribute AS att
            WHERE att.attrelid = tbl.oid
              AND att.attname = 'is_recurring'
              AND att.attnum > 0
              AND NOT att.attisdropped
          )
        )
        OR (
          fn.prosrc ~* '\m(NEW|OLD)\.category_id\M'
          AND NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_attribute AS att
            WHERE att.attrelid = tbl.oid
              AND att.attname = 'category_id'
              AND att.attnum > 0
              AND NOT att.attisdropped
          )
        )
      )
    ORDER BY table_ns.nspname, tbl.relname, trg.tgname
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS %I ON %I.%I',
      r.trigger_name,
      r.table_schema,
      r.table_name
    );
    IF NOT (r.function_oid = ANY (v_dropped_function_oids)) THEN
      v_dropped_function_oids :=
        v_dropped_function_oids || r.function_oid;
    END IF;
  END LOOP;

  -- 2. Drop the functions those triggers used, plus any orphan
  --    public function whose name contains sync_recurring or whose
  --    body references a missing recurring table (e.g. the earlier
  --    sync_recurring_expense_to_reminder). Maintained RPCs are
  --    preserved. No CASCADE: an unexpected dependency should fail
  --    visibly rather than silently remove unrelated objects.
  FOR r IN
    SELECT
      fn_ns.nspname AS function_schema,
      fn.proname AS function_name,
      pg_catalog.pg_get_function_identity_arguments(fn.oid)
        AS identity_arguments
    FROM pg_catalog.pg_proc AS fn
    JOIN pg_catalog.pg_namespace AS fn_ns
      ON fn_ns.oid = fn.pronamespace
    WHERE NOT (
        fn_ns.nspname = 'public'
        AND fn.proname = ANY (v_maintained)
      )
      AND (
        fn.oid = ANY (v_dropped_function_oids)
        OR (
          fn_ns.nspname = 'public'
          AND (
            fn.proname ILIKE '%sync\_recurring%' ESCAPE '\'
            OR (
              fn.prosrc ~* '\mrecurring_transactions\M'
              AND to_regclass('public.recurring_transactions') IS NULL
            )
            OR (
              fn.prosrc ~* '\mrecurring_expenses\M'
              AND to_regclass('public.recurring_expenses') IS NULL
            )
          )
        )
      )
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
