-- Account common history: one timeline for every account change.
--
-- A trigger on financial_accounts records created / balance / edit /
-- archived / deleted / restored / default changes, so EVERY write path
-- is captured the same way: the app form, offline-queue replay, the
-- set-default RPC, backup restore inserts and any future form.
-- account_id has NO foreign key on purpose: the history row must
-- survive a hard delete of an account that has no linked entries.
--
-- Optional reason + a client event id travel through transaction-local
-- settings set by the RPCs below (update / delete / set-default), which
-- lets the app dedupe its offline/local copy against the server row.
--
-- Safe to re-run: creates are IF NOT EXISTS, policies/triggers are
-- dropped first, and the backfill only inserts missing rows.

CREATE TABLE IF NOT EXISTS public.account_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID,
  account_name TEXT NOT NULL,
  bank_name TEXT,
  last_four TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'created', 'balance_changed', 'edited', 'archived', 'deleted',
    'restored', 'default_set', 'default_removed'
  )),
  category TEXT NOT NULL CHECK (category IN ('balance', 'edit', 'deleted')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 240),
  client_event_id UUID,
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'backfill')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One client action can emit several aspects (balance + rename), each
-- its own row, so the dedupe key includes the event type.
CREATE UNIQUE INDEX IF NOT EXISTS account_history_client_event_idx
  ON public.account_history(user_id, client_event_id, event_type)
  WHERE client_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS account_history_user_created_idx
  ON public.account_history(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS account_history_user_account_idx
  ON public.account_history(user_id, account_id, created_at DESC);

ALTER TABLE public.account_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can read their own account history" ON public.account_history;
CREATE POLICY "Users can read their own account history"
  ON public.account_history FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- History is written only by the trigger (SECURITY DEFINER) and the
-- backfill below. Clients can read their own rows, never edit them.
REVOKE ALL ON TABLE public.account_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.account_history TO authenticated;

CREATE OR REPLACE FUNCTION public.account_history_snapshot(row_data public.financial_accounts)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'name', row_data.name,
    'bankName', row_data.bank_name,
    'accountType', row_data.account_type,
    'branchName', row_data.branch_name,
    'ifscCode', row_data.ifsc_code,
    'lastFour', row_data.last_four,
    'openingBalance', row_data.opening_balance,
    'openingBalanceDate', row_data.opening_balance_date,
    'isActive', row_data.is_active,
    'isDefault', row_data.is_default
  );
$$;

CREATE OR REPLACE FUNCTION public.record_account_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reason TEXT := NULLIF(btrim(COALESCE(current_setting('xpenzy.account_change_reason', true), '')), '');
  v_client_raw TEXT := NULLIF(btrim(COALESCE(current_setting('xpenzy.account_client_event_id', true), '')), '');
  v_client_id UUID := CASE
    WHEN v_client_raw ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    THEN v_client_raw::UUID ELSE NULL END;
  v_linked_raw TEXT := NULLIF(btrim(COALESCE(current_setting('xpenzy.account_linked_entries', true), '')), '');
  v_linked INTEGER := CASE WHEN v_linked_raw ~ '^[0-9]+$' THEN v_linked_raw::INTEGER ELSE NULL END;
  v_changes JSONB;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.account_history (
      user_id, account_id, account_name, bank_name, last_four,
      event_type, category, details, reason, client_event_id
    ) VALUES (
      NEW.user_id, NEW.id, NEW.name, NEW.bank_name, NEW.last_four,
      'created', 'edit',
      jsonb_build_object(
        'snapshot', public.account_history_snapshot(NEW),
        'openingBalance', jsonb_build_object('oldValue', NULL, 'newValue', NEW.opening_balance),
        'openingBalanceDate', jsonb_build_object('oldValue', NULL, 'newValue', NEW.opening_balance_date)
      ),
      v_reason, v_client_id
    ) ON CONFLICT (user_id, client_event_id, event_type) WHERE client_event_id IS NOT NULL DO NOTHING;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    INSERT INTO public.account_history (
      user_id, account_id, account_name, bank_name, last_four,
      event_type, category, details, reason, client_event_id
    ) VALUES (
      OLD.user_id, OLD.id, OLD.name, OLD.bank_name, OLD.last_four,
      'deleted', 'deleted',
      jsonb_build_object(
        'snapshot', public.account_history_snapshot(OLD),
        'hardDeleted', TRUE,
        'linkedEntries', COALESCE(v_linked, 0)
      ),
      v_reason, v_client_id
    ) ON CONFLICT (user_id, client_event_id, event_type) WHERE client_event_id IS NOT NULL DO NOTHING;
    RETURN OLD;
  END IF;

  -- UPDATE: one history row per changed aspect, so the Balance / Edit /
  -- Deleted filters each show exactly their own changes.
  IF OLD.opening_balance IS DISTINCT FROM NEW.opening_balance
     OR OLD.opening_balance_date IS DISTINCT FROM NEW.opening_balance_date THEN
    INSERT INTO public.account_history (
      user_id, account_id, account_name, bank_name, last_four,
      event_type, category, details, reason, client_event_id
    ) VALUES (
      NEW.user_id, NEW.id, NEW.name, NEW.bank_name, NEW.last_four,
      'balance_changed', 'balance',
      jsonb_build_object(
        'openingBalance', jsonb_build_object('oldValue', OLD.opening_balance, 'newValue', NEW.opening_balance),
        'openingBalanceDate', jsonb_build_object('oldValue', OLD.opening_balance_date, 'newValue', NEW.opening_balance_date),
        -- Restart = balance date moved forward (e.g. "Restart today"):
        -- entries before the new date become old history.
        'restart', NEW.opening_balance_date > OLD.opening_balance_date
      ),
      v_reason, v_client_id
    ) ON CONFLICT (user_id, client_event_id, event_type) WHERE client_event_id IS NOT NULL DO NOTHING;
  END IF;

  SELECT COALESCE(jsonb_agg(change ORDER BY change->>'field'), '[]'::jsonb)
  INTO v_changes
  FROM (
    SELECT jsonb_build_object('field', 'name', 'label', 'Name', 'oldValue', OLD.name, 'newValue', NEW.name) AS change
      WHERE OLD.name IS DISTINCT FROM NEW.name
    UNION ALL
    SELECT jsonb_build_object('field', 'bankName', 'label', 'Bank / provider', 'oldValue', OLD.bank_name, 'newValue', NEW.bank_name)
      WHERE OLD.bank_name IS DISTINCT FROM NEW.bank_name
    UNION ALL
    SELECT jsonb_build_object('field', 'accountType', 'label', 'Account type', 'oldValue', OLD.account_type, 'newValue', NEW.account_type)
      WHERE OLD.account_type IS DISTINCT FROM NEW.account_type
    UNION ALL
    SELECT jsonb_build_object('field', 'branchName', 'label', 'Branch', 'oldValue', OLD.branch_name, 'newValue', NEW.branch_name)
      WHERE OLD.branch_name IS DISTINCT FROM NEW.branch_name
    UNION ALL
    SELECT jsonb_build_object('field', 'ifscCode', 'label', 'IFSC', 'oldValue', OLD.ifsc_code, 'newValue', NEW.ifsc_code)
      WHERE OLD.ifsc_code IS DISTINCT FROM NEW.ifsc_code
    UNION ALL
    SELECT jsonb_build_object('field', 'lastFour', 'label', 'Last 4 digits', 'oldValue', OLD.last_four, 'newValue', NEW.last_four)
      WHERE OLD.last_four IS DISTINCT FROM NEW.last_four
  ) AS rows;

  IF jsonb_array_length(v_changes) > 0 THEN
    INSERT INTO public.account_history (
      user_id, account_id, account_name, bank_name, last_four,
      event_type, category, details, reason, client_event_id
    ) VALUES (
      NEW.user_id, NEW.id, NEW.name, NEW.bank_name, NEW.last_four,
      'edited', 'edit',
      jsonb_build_object('changes', v_changes),
      v_reason, v_client_id
    ) ON CONFLICT (user_id, client_event_id, event_type) WHERE client_event_id IS NOT NULL DO NOTHING;
  END IF;

  IF OLD.is_active AND NOT NEW.is_active THEN
    INSERT INTO public.account_history (
      user_id, account_id, account_name, bank_name, last_four,
      event_type, category, details, reason, client_event_id
    ) VALUES (
      NEW.user_id, NEW.id, NEW.name, NEW.bank_name, NEW.last_four,
      'archived', 'deleted',
      jsonb_build_object(
        'snapshot', public.account_history_snapshot(NEW),
        'hardDeleted', FALSE,
        'linkedEntries', v_linked
      ),
      v_reason, v_client_id
    ) ON CONFLICT (user_id, client_event_id, event_type) WHERE client_event_id IS NOT NULL DO NOTHING;
  ELSIF NOT OLD.is_active AND NEW.is_active THEN
    INSERT INTO public.account_history (
      user_id, account_id, account_name, bank_name, last_four,
      event_type, category, details, reason, client_event_id
    ) VALUES (
      NEW.user_id, NEW.id, NEW.name, NEW.bank_name, NEW.last_four,
      'restored', 'edit',
      jsonb_build_object('snapshot', public.account_history_snapshot(NEW)),
      v_reason, v_client_id
    ) ON CONFLICT (user_id, client_event_id, event_type) WHERE client_event_id IS NOT NULL DO NOTHING;
  END IF;

  IF NOT OLD.is_default AND NEW.is_default THEN
    INSERT INTO public.account_history (
      user_id, account_id, account_name, bank_name, last_four,
      event_type, category, details, reason, client_event_id
    ) VALUES (
      NEW.user_id, NEW.id, NEW.name, NEW.bank_name, NEW.last_four,
      'default_set', 'edit', '{}'::jsonb, v_reason, v_client_id
    ) ON CONFLICT (user_id, client_event_id, event_type) WHERE client_event_id IS NOT NULL DO NOTHING;
  ELSIF OLD.is_default AND NOT NEW.is_default THEN
    INSERT INTO public.account_history (
      user_id, account_id, account_name, bank_name, last_four,
      event_type, category, details, reason, client_event_id
    ) VALUES (
      NEW.user_id, NEW.id, NEW.name, NEW.bank_name, NEW.last_four,
      'default_removed', 'edit', '{}'::jsonb, v_reason, v_client_id
    ) ON CONFLICT (user_id, client_event_id, event_type) WHERE client_event_id IS NOT NULL DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_account_history() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.account_history_snapshot(public.financial_accounts) FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS record_account_history_on_change ON public.financial_accounts;
CREATE TRIGGER record_account_history_on_change
  AFTER INSERT OR UPDATE OR DELETE ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.record_account_history();

-- Update one account with an optional reason. Only whitelisted fields
-- are applied; is_default stays with set_default_financial_account,
-- exactly like the direct table update the app used before.
CREATE OR REPLACE FUNCTION public.update_financial_account(
  p_account_id UUID,
  p_account JSONB,
  p_reason TEXT DEFAULT NULL,
  p_client_event_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_row public.financial_accounts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF p_reason IS NOT NULL AND char_length(p_reason) > 240 THEN
    RAISE EXCEPTION 'Reason is too long.' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('xpenzy.account_change_reason', COALESCE(p_reason, ''), true);
  PERFORM set_config('xpenzy.account_client_event_id', COALESCE(p_client_event_id::TEXT, ''), true);

  UPDATE public.financial_accounts AS a
  SET name = COALESCE(NULLIF(btrim(p_account->>'name'), ''), a.name),
      bank_name = COALESCE(NULLIF(btrim(p_account->>'bank_name'), ''), a.bank_name),
      account_type = COALESCE(NULLIF(p_account->>'account_type', ''), a.account_type),
      branch_name = CASE WHEN p_account ? 'branch_name'
        THEN NULLIF(btrim(p_account->>'branch_name'), '') ELSE a.branch_name END,
      ifsc_code = CASE WHEN p_account ? 'ifsc_code'
        THEN NULLIF(upper(btrim(p_account->>'ifsc_code')), '') ELSE a.ifsc_code END,
      last_four = CASE WHEN p_account ? 'last_four'
        THEN NULLIF(btrim(p_account->>'last_four'), '') ELSE a.last_four END,
      opening_balance = CASE WHEN p_account ? 'opening_balance'
        THEN (p_account->>'opening_balance')::NUMERIC ELSE a.opening_balance END,
      opening_balance_date = CASE WHEN p_account ? 'opening_balance_date'
        THEN (p_account->>'opening_balance_date')::DATE ELSE a.opening_balance_date END,
      is_active = CASE WHEN p_account ? 'is_active'
        THEN (p_account->>'is_active')::BOOLEAN ELSE a.is_active END
  WHERE a.id = p_account_id AND a.user_id = auth.uid()
  RETURNING a.* INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found.' USING ERRCODE = 'P0002';
  END IF;
  RETURN to_jsonb(v_row);
END;
$$;

-- Count every row anywhere that links to this account (income,
-- expenses, savings, investments, transfers, goal kept-account,
-- recurring rules, email bank mappings, future tables with an
-- account column). Discovered from the catalog so a new linked table
-- is counted without changing this function.
CREATE OR REPLACE FUNCTION public.account_linked_entry_count(p_account_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_total INTEGER := 0;
  v_count INTEGER;
  v_table RECORD;
  v_condition TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  FOR v_table IN
    SELECT c.table_name,
           string_agg(format('%I = $1', c.column_name), ' OR ') AS condition,
           bool_or(EXISTS (
             SELECT 1 FROM information_schema.columns u
             WHERE u.table_schema = 'public' AND u.table_name = c.table_name
               AND u.column_name = 'user_id'
           )) AS has_user_id
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public'
      AND c.table_name NOT IN ('financial_accounts', 'account_history')
      AND c.column_name IN (
        'account_id', 'from_account_id', 'to_account_id',
        'destination_account_id', 'kept_account_id'
      )
    GROUP BY c.table_name
  LOOP
    -- Account UUIDs are globally unique, so rows in a table without a
    -- user_id column still only link to this one account.
    IF v_table.has_user_id THEN
      EXECUTE format(
        'SELECT count(*) FROM public.%I WHERE user_id = $2 AND (%s)',
        v_table.table_name, v_table.condition
      ) INTO v_count USING p_account_id, auth.uid();
    ELSE
      EXECUTE format(
        'SELECT count(*) FROM public.%I WHERE (%s)',
        v_table.table_name, v_table.condition
      ) INTO v_count USING p_account_id;
    END IF;
    v_total := v_total + COALESCE(v_count, 0);
  END LOOP;
  RETURN v_total;
END;
$$;

-- Delete = archive when entries are linked (entries and history stay,
-- the amount leaves every total, Restore brings it back). Only an
-- account with no linked entries is hard-deleted; its history rows
-- remain. Returns 'archived' or 'deleted'. Idempotent for offline
-- replay: an already-gone account returns 'deleted'.
CREATE OR REPLACE FUNCTION public.delete_financial_account(
  p_account_id UUID,
  p_reason TEXT DEFAULT NULL,
  p_client_event_id UUID DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_linked INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF p_reason IS NOT NULL AND char_length(p_reason) > 240 THEN
    RAISE EXCEPTION 'Reason is too long.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_accounts
    WHERE id = p_account_id AND user_id = auth.uid()
  ) THEN
    RETURN 'deleted';
  END IF;

  v_linked := public.account_linked_entry_count(p_account_id);
  PERFORM set_config('xpenzy.account_change_reason', COALESCE(p_reason, ''), true);
  PERFORM set_config('xpenzy.account_client_event_id', COALESCE(p_client_event_id::TEXT, ''), true);
  PERFORM set_config('xpenzy.account_linked_entries', v_linked::TEXT, true);

  IF v_linked > 0 THEN
    UPDATE public.financial_accounts
    SET is_active = FALSE, is_default = FALSE
    WHERE id = p_account_id AND user_id = auth.uid();
    RETURN 'archived';
  END IF;

  DELETE FROM public.financial_accounts
  WHERE id = p_account_id AND user_id = auth.uid();
  RETURN 'deleted';
END;
$$;

-- Set-default keeps its old one-argument call working (new arguments
-- have defaults) and now carries the client event id so the local
-- history copy dedupes against the trigger rows.
DROP FUNCTION IF EXISTS public.set_default_financial_account(UUID);
CREATE OR REPLACE FUNCTION public.set_default_financial_account(
  p_account_id UUID,
  p_client_event_id UUID DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.financial_accounts
    WHERE id = p_account_id
      AND user_id = auth.uid()
      AND is_active
  ) THEN
    RAISE EXCEPTION 'Account not found or inactive';
  END IF;

  PERFORM set_config('xpenzy.account_change_reason', COALESCE(p_reason, ''), true);
  PERFORM set_config('xpenzy.account_client_event_id', COALESCE(p_client_event_id::TEXT, ''), true);

  UPDATE public.financial_accounts
  SET is_default = FALSE
  WHERE user_id = auth.uid()
    AND is_default
    AND (p_account_id IS NULL OR id <> p_account_id);

  IF p_account_id IS NOT NULL THEN
    UPDATE public.financial_accounts
    SET is_default = TRUE
    WHERE id = p_account_id
      AND user_id = auth.uid()
      AND NOT is_default;
  END IF;
END;
$$;

-- Reset-all-data: the app deletes accounts (trigger records it), then
-- clears the history so a reset really starts clean.
CREATE OR REPLACE FUNCTION public.clear_account_history()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  DELETE FROM public.account_history WHERE user_id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.update_financial_account(UUID, JSONB, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.account_linked_entry_count(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_financial_account(UUID, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_default_financial_account(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clear_account_history() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_financial_account(UUID, JSONB, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.account_linked_entry_count(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_financial_account(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_default_financial_account(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_account_history() TO authenticated;

-- Backfill existing accounts once: created (+ opening balance/date in
-- the details) at the account's real created_at, and an archived row
-- for accounts already archived. NOT EXISTS makes re-runs add nothing.
INSERT INTO public.account_history (
  user_id, account_id, account_name, bank_name, last_four,
  event_type, category, details, source, created_at
)
SELECT
  a.user_id, a.id, a.name, a.bank_name, a.last_four,
  'created', 'edit',
  jsonb_build_object(
    'snapshot', public.account_history_snapshot(a),
    'openingBalance', jsonb_build_object('oldValue', NULL, 'newValue', a.opening_balance),
    'openingBalanceDate', jsonb_build_object('oldValue', NULL, 'newValue', a.opening_balance_date),
    'backfilled', TRUE
  ),
  'backfill', a.created_at
FROM public.financial_accounts a
WHERE NOT EXISTS (
  SELECT 1 FROM public.account_history h
  WHERE h.account_id = a.id AND h.event_type = 'created'
);

INSERT INTO public.account_history (
  user_id, account_id, account_name, bank_name, last_four,
  event_type, category, details, source, created_at
)
SELECT
  a.user_id, a.id, a.name, a.bank_name, a.last_four,
  'archived', 'deleted',
  jsonb_build_object(
    'snapshot', public.account_history_snapshot(a),
    'hardDeleted', FALSE,
    'backfilled', TRUE
  ),
  'backfill', a.updated_at
FROM public.financial_accounts a
WHERE NOT a.is_active
  AND NOT EXISTS (
    SELECT 1 FROM public.account_history h
    WHERE h.account_id = a.id AND h.event_type IN ('archived', 'deleted')
  );

NOTIFY pgrst, 'reload schema';
