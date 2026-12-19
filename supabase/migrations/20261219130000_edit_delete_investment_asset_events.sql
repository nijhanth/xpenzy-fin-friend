-- Edit/delete detailed investment transaction history with server recalculation.

CREATE OR REPLACE FUNCTION public.update_investment_asset_event(
  target_event_id UUID,
  target_date DATE,
  target_quantity NUMERIC,
  target_unit_price NUMERIC,
  target_fees NUMERIC,
  target_taxes NUMERIC,
  target_notes TEXT,
  target_invested_after NUMERIC,
  target_current_after NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  event_row RECORD;
  investment_type TEXT;
  investment_start DATE;
  server_invested NUMERIC;
  server_current NUMERIC;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  SELECT e.*, i.type AS inv_type, i.date AS inv_date
    INTO event_row
  FROM public.investment_asset_events e
  JOIN public.investment_entries i ON i.id = e.investment_id AND i.user_id = e.user_id
  WHERE e.id = target_event_id AND e.user_id = owner_id
  FOR UPDATE OF e, i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found.' USING ERRCODE = 'P0002';
  END IF;
  investment_type := event_row.inv_type;
  investment_start := event_row.inv_date;
  IF event_row.event_type = 'opening' THEN
    RAISE EXCEPTION 'Opening balance cannot be edited. Delete and recreate the investment if it is wrong.' USING ERRCODE = '22023';
  END IF;
  IF target_date IS NULL OR target_date > CURRENT_DATE OR target_date < investment_start
    OR target_fees IS NULL OR target_taxes IS NULL OR target_fees < 0 OR target_taxes < 0
    OR target_invested_after IS NULL OR target_current_after IS NULL
    OR target_invested_after < 0 OR target_current_after < 0
    OR COALESCE(length(target_notes), 0) > 500 THEN
    RAISE EXCEPTION 'Enter valid transaction values and dates.' USING ERRCODE = '22023';
  END IF;
  IF event_row.event_type = 'valuation' THEN
    IF target_quantity IS NOT NULL OR target_unit_price IS NULL OR target_unit_price < 0
      OR target_fees <> 0 OR target_taxes <> 0 THEN
      RAISE EXCEPTION 'Enter a valid valuation.' USING ERRCODE = '22023';
    END IF;
  ELSIF NOT (
      investment_type = 'Real Estate' AND event_row.event_type = 'purchase'
      AND target_quantity = 0 AND target_unit_price = 0 AND target_fees > 0
      AND target_notes LIKE '%__xpenzy_property_spending__:%'
    ) AND (
      target_quantity IS NULL OR target_quantity <= 0
      OR target_unit_price IS NULL OR target_unit_price < 0
      OR (event_row.event_type = 'purchase' AND target_unit_price = 0)
    ) THEN
    RAISE EXCEPTION 'Enter a valid quantity and unit price.' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('xpenzy.investment_asset_event', event_row.investment_id::TEXT, true);
  UPDATE public.investment_asset_events
  SET date = target_date,
      quantity = target_quantity,
      unit_price = target_unit_price,
      fees = target_fees,
      taxes = target_taxes,
      notes = NULLIF(btrim(target_notes), '')
  WHERE id = target_event_id;

  SELECT totals.invested_value, totals.current_value
    INTO server_invested, server_current
  FROM public.calculate_detailed_investment_totals(event_row.investment_id) AS totals;
  IF ABS(server_invested - target_invested_after) > 0.05
    OR ABS(server_current - target_current_after) > 0.05 THEN
    RAISE EXCEPTION 'Investment totals did not match the edited transaction. Refresh and retry.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.investment_entries
  SET invested = server_invested, current = server_current
  WHERE id = event_row.investment_id AND user_id = owner_id;
  RETURN target_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_investment_asset_event(target_event_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  event_row RECORD;
  server_invested NUMERIC;
  server_current NUMERIC;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  SELECT e.* INTO event_row
  FROM public.investment_asset_events e
  WHERE e.id = target_event_id AND e.user_id = owner_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found.' USING ERRCODE = 'P0002';
  END IF;
  IF event_row.event_type = 'opening' THEN
    RAISE EXCEPTION 'Opening balance cannot be deleted.' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('xpenzy.investment_asset_event', event_row.investment_id::TEXT, true);
  DELETE FROM public.investment_asset_events WHERE id = target_event_id;
  SELECT totals.invested_value, totals.current_value
    INTO server_invested, server_current
  FROM public.calculate_detailed_investment_totals(event_row.investment_id) AS totals;
  UPDATE public.investment_entries
  SET invested = server_invested, current = server_current
  WHERE id = event_row.investment_id AND user_id = owner_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_investment_asset_event(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_investment_asset_event(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_investment_asset_event(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_investment_asset_event(UUID) TO authenticated;
