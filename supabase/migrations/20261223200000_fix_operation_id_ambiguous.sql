-- Fix: column reference "operation_id" is ambiguous.
--
-- The *_idempotent wrappers take a parameter named operation_id (the
-- PostgREST argument name, so it cannot be renamed) and then query
-- public.operation_idempotency, which also has an operation_id column.
-- The unqualified left-hand side in
--   WHERE user_id = owner_id AND operation_id = <fn>.operation_id
-- is ambiguous in PL/pgSQL, so every call failed before applying
-- anything (seen live saving a Custom Investment purchase).
-- add_savings_money / assign_existing_savings were already fixed in
-- 20261222093000; the three wrappers below were missed. Each now
-- aliases the table as oi and qualifies every column, and copies the
-- parameter into a local op_id used everywhere else.
--
-- Also make create_investment_asset_details an upsert so retrying a
-- detailed-investment setup after a failure cannot fail on, or
-- duplicate, the details row (investment_id is the primary key).

CREATE OR REPLACE FUNCTION public.withdraw_from_savings_goal_idempotent(
  operation_id UUID,
  goal_id UUID,
  withdrawal_amount NUMERIC,
  withdrawal_date DATE,
  withdrawal_notes TEXT DEFAULT NULL,
  destination_account_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  op_id UUID := operation_id;
  existing_type TEXT;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF op_id IS NULL THEN
    RAISE EXCEPTION 'Operation id is required.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended(owner_id::text || ':' || op_id::text, 0)
  );
  SELECT oi.operation_type INTO existing_type
  FROM public.operation_idempotency AS oi
  WHERE oi.user_id = owner_id AND oi.operation_id = op_id;
  IF FOUND THEN
    IF existing_type <> 'withdraw_from_savings_goal' THEN
      RAISE EXCEPTION 'Operation id was already used for a different action.' USING ERRCODE = '22023';
    END IF;
    RETURN; -- Already applied: retry is a no-op.
  END IF;

  PERFORM public.withdraw_from_savings_goal(
    goal_id, withdrawal_amount, withdrawal_date, withdrawal_notes, destination_account_id
  );

  INSERT INTO public.operation_idempotency (user_id, operation_id, operation_type, result)
  VALUES (owner_id, op_id, 'withdraw_from_savings_goal', '{}'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_from_investment_idempotent(
  operation_id UUID,
  target_investment_id UUID,
  proceeds_amount NUMERIC,
  withdrawal_date DATE,
  target_account_id UUID DEFAULT NULL,
  invested_amount NUMERIC DEFAULT NULL
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  op_id UUID := operation_id;
  existing_type TEXT;
  existing_result JSONB;
  realized_profit_loss NUMERIC;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF op_id IS NULL THEN
    RAISE EXCEPTION 'Operation id is required.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended(owner_id::text || ':' || op_id::text, 0)
  );
  SELECT oi.operation_type, oi.result INTO existing_type, existing_result
  FROM public.operation_idempotency AS oi
  WHERE oi.user_id = owner_id AND oi.operation_id = op_id;
  IF FOUND THEN
    IF existing_type <> 'withdraw_from_investment' THEN
      RAISE EXCEPTION 'Operation id was already used for a different action.' USING ERRCODE = '22023';
    END IF;
    RETURN (existing_result #>> '{}')::numeric;
  END IF;

  realized_profit_loss := public.withdraw_from_investment(
    target_investment_id, proceeds_amount, withdrawal_date, target_account_id, invested_amount
  );

  INSERT INTO public.operation_idempotency (user_id, operation_id, operation_type, result)
  VALUES (owner_id, op_id, 'withdraw_from_investment', to_jsonb(realized_profit_loss));
  RETURN realized_profit_loss;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_investment_asset_event_idempotent(
  operation_id UUID,
  target_investment_id UUID,
  target_event_type TEXT,
  target_date DATE,
  target_quantity NUMERIC,
  target_unit_price NUMERIC,
  target_total_value NUMERIC,
  target_fees NUMERIC,
  target_taxes NUMERIC,
  target_annual_interest_rate NUMERIC,
  target_compounding_frequency TEXT,
  target_maturity_date DATE,
  target_notes TEXT,
  target_invested_after NUMERIC,
  target_current_after NUMERIC,
  target_account_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  op_id UUID := operation_id;
  existing_type TEXT;
  existing_result JSONB;
  created_event_id UUID;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF op_id IS NULL THEN
    RAISE EXCEPTION 'Operation id is required.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended(owner_id::text || ':' || op_id::text, 0)
  );
  SELECT oi.operation_type, oi.result INTO existing_type, existing_result
  FROM public.operation_idempotency AS oi
  WHERE oi.user_id = owner_id AND oi.operation_id = op_id;
  IF FOUND THEN
    IF existing_type <> 'record_investment_asset_event' THEN
      RAISE EXCEPTION 'Operation id was already used for a different action.' USING ERRCODE = '22023';
    END IF;
    RETURN (existing_result #>> '{}')::uuid;
  END IF;

  created_event_id := public.record_investment_asset_event(
    target_investment_id, target_event_type, target_date, target_quantity,
    target_unit_price, target_total_value, target_fees, target_taxes,
    target_annual_interest_rate, target_compounding_frequency,
    target_maturity_date, target_notes, target_invested_after,
    target_current_after, target_account_id
  );

  INSERT INTO public.operation_idempotency (user_id, operation_id, operation_type, result)
  VALUES (owner_id, op_id, 'record_investment_asset_event', to_jsonb(created_event_id));
  RETURN created_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_investment_asset_details(
  target_investment_id UUID,
  target_unit_label TEXT,
  target_purity TEXT,
  target_is_legacy_tracking BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  investment_type TEXT;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF target_unit_label IS NULL OR length(btrim(target_unit_label)) NOT BETWEEN 1 AND 40
    OR (target_purity IS NOT NULL AND length(btrim(target_purity)) > 40) THEN
    RAISE EXCEPTION 'Enter a valid unit and purity.' USING ERRCODE = '22023';
  END IF;

  SELECT i.type INTO investment_type
  FROM public.investment_entries AS i
  WHERE i.id = target_investment_id AND i.user_id = owner_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Investment not found.' USING ERRCODE = 'P0002';
  END IF;
  IF investment_type = 'Mutual Fund' THEN
    RAISE EXCEPTION 'Detailed asset tracking is not available for Mutual Funds.' USING ERRCODE = '22023';
  END IF;
  IF investment_type = 'Gold' AND (target_purity IS NULL OR target_purity NOT IN ('24K', '22K', '18K', '14K')) THEN
    RAISE EXCEPTION 'Select a supported gold purity.' USING ERRCODE = '22023';
  END IF;
  IF investment_type = 'Silver' AND target_purity IS NOT NULL
    AND (target_purity !~ '^[0-9]+([.][0-9]+)?$' OR target_purity::NUMERIC < 1 OR target_purity::NUMERIC > 1000) THEN
    RAISE EXCEPTION 'Silver purity must be a value between 1 and 1000.' USING ERRCODE = '22023';
  END IF;
  IF NOT public.is_investment_manageable(target_investment_id, owner_id) THEN
    RAISE EXCEPTION 'This investment is read-only on your current plan.' USING ERRCODE = 'P0001';
  END IF;

  -- Upsert: a setup retry after a partial failure reuses the one
  -- details row instead of failing on the primary key.
  INSERT INTO public.investment_asset_details (
    investment_id, user_id, unit_label, purity, is_legacy_tracking
  ) VALUES (
    target_investment_id, owner_id, btrim(target_unit_label), NULLIF(btrim(target_purity), ''),
    COALESCE(target_is_legacy_tracking, false)
  )
  ON CONFLICT (investment_id) DO UPDATE
    SET unit_label = EXCLUDED.unit_label,
        purity = EXCLUDED.purity,
        is_legacy_tracking = EXCLUDED.is_legacy_tracking
    WHERE public.investment_asset_details.user_id = owner_id;
END;
$$;

REVOKE ALL ON FUNCTION public.withdraw_from_savings_goal_idempotent(UUID, UUID, NUMERIC, DATE, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_savings_goal_idempotent(UUID, UUID, NUMERIC, DATE, TEXT, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.withdraw_from_investment_idempotent(UUID, UUID, NUMERIC, DATE, UUID, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_investment_idempotent(UUID, UUID, NUMERIC, DATE, UUID, NUMERIC) TO authenticated;
REVOKE ALL ON FUNCTION public.record_investment_asset_event_idempotent(UUID, UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_investment_asset_event_idempotent(UUID, UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.create_investment_asset_details(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_investment_asset_details(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

NOTIFY pgrst, 'reload schema';
