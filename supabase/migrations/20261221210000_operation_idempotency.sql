-- Idempotency for money-moving RPCs (savings withdrawal, investment
-- withdrawal, detailed investment asset events).
--
-- The client generates one operation UUID before the first attempt and
-- reuses it for every retry / offline-queue replay of that same user
-- action. The *_idempotent wrappers below run in a single transaction:
-- advisory-lock the (user, operation) pair, return the stored result if
-- this operation already applied, otherwise call the original RPC and
-- record its result atomically with the money movement. A network cut
-- after the server commits therefore cannot double-apply on retry.
-- The original RPCs stay unchanged, so older app versions keep working.

CREATE TABLE IF NOT EXISTS public.operation_idempotency (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  operation_type TEXT NOT NULL CHECK (operation_type IN (
    'withdraw_from_savings_goal',
    'withdraw_from_investment',
    'record_investment_asset_event'
  )),
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_id)
);

ALTER TABLE public.operation_idempotency ENABLE ROW LEVEL SECURITY;
-- No policies: only the SECURITY DEFINER wrappers below touch this table.
REVOKE ALL ON TABLE public.operation_idempotency FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.withdraw_from_savings_goal_idempotent(
  operation_id UUID,
  goal_id UUID,
  withdrawal_amount NUMERIC,
  withdrawal_date DATE,
  withdrawal_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  existing_type TEXT;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF operation_id IS NULL THEN
    RAISE EXCEPTION 'Operation id is required.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended(owner_id::text || ':' || operation_id::text, 0)
  );
  SELECT operation_type INTO existing_type
  FROM public.operation_idempotency
  WHERE user_id = owner_id AND operation_id = withdraw_from_savings_goal_idempotent.operation_id;
  IF FOUND THEN
    IF existing_type <> 'withdraw_from_savings_goal' THEN
      RAISE EXCEPTION 'Operation id was already used for a different action.' USING ERRCODE = '22023';
    END IF;
    RETURN; -- Already applied: retry is a no-op.
  END IF;

  PERFORM public.withdraw_from_savings_goal(goal_id, withdrawal_amount, withdrawal_date, withdrawal_notes);

  INSERT INTO public.operation_idempotency (user_id, operation_id, operation_type, result)
  VALUES (owner_id, operation_id, 'withdraw_from_savings_goal', '{}'::jsonb);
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
  existing_type TEXT;
  existing_result JSONB;
  realized_profit_loss NUMERIC;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF operation_id IS NULL THEN
    RAISE EXCEPTION 'Operation id is required.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended(owner_id::text || ':' || operation_id::text, 0)
  );
  SELECT operation_type, result INTO existing_type, existing_result
  FROM public.operation_idempotency
  WHERE user_id = owner_id AND operation_id = withdraw_from_investment_idempotent.operation_id;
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
  VALUES (owner_id, operation_id, 'withdraw_from_investment', to_jsonb(realized_profit_loss));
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
  existing_type TEXT;
  existing_result JSONB;
  created_event_id UUID;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF operation_id IS NULL THEN
    RAISE EXCEPTION 'Operation id is required.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtextextended(owner_id::text || ':' || operation_id::text, 0)
  );
  SELECT operation_type, result INTO existing_type, existing_result
  FROM public.operation_idempotency
  WHERE user_id = owner_id AND operation_id = record_investment_asset_event_idempotent.operation_id;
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
  VALUES (owner_id, operation_id, 'record_investment_asset_event', to_jsonb(created_event_id));
  RETURN created_event_id;
END;
$$;

REVOKE ALL ON FUNCTION public.withdraw_from_savings_goal_idempotent(UUID, UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_savings_goal_idempotent(UUID, UUID, NUMERIC, DATE, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.withdraw_from_investment_idempotent(UUID, UUID, NUMERIC, DATE, UUID, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_investment_idempotent(UUID, UUID, NUMERIC, DATE, UUID, NUMERIC) TO authenticated;
REVOKE ALL ON FUNCTION public.record_investment_asset_event_idempotent(UUID, UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_investment_asset_event_idempotent(UUID, UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
