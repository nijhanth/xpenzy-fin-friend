-- Real Estate amount-only spending (renovation/construction/maintenance/tax)
-- stored as a purchase event with quantity 0, unit_price 0, fees = amount,
-- and a __xpenzy_property_spending__ marker in notes. Area is unchanged.

CREATE OR REPLACE FUNCTION public.calculate_detailed_investment_totals(target_investment_id UUID)
RETURNS TABLE(invested_value NUMERIC, current_value NUMERIC, remaining_quantity NUMERIC)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  investment_type TEXT;
  event_row RECORD;
  running_quantity NUMERIC := 0;
  running_basis NUMERIC := 0;
  last_unit_price NUMERIC;
  last_valuation_date DATE;
  last_trade_date DATE;
  fd_quantities NUMERIC[] := ARRAY[]::NUMERIC[];
  fd_dates DATE[] := ARRAY[]::DATE[];
  fd_rates NUMERIC[] := ARRAY[]::NUMERIC[];
  fd_frequencies TEXT[] := ARRAY[]::TEXT[];
  fd_maturities DATE[] := ARRAY[]::DATE[];
  lot_count INTEGER;
  lot_index INTEGER;
  periods_per_year NUMERIC;
  effective_date DATE;
  year_fraction NUMERIC;
  projected_value NUMERIC := 0;
  projected_at_valuation NUMERIC := 0;
  valuation_total NUMERIC;
BEGIN
  SELECT i.type INTO investment_type
  FROM public.investment_entries AS i
  WHERE i.id = target_investment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Investment not found.' USING ERRCODE = 'P0002';
  END IF;

  FOR event_row IN
    SELECT e.*
    FROM public.investment_asset_events AS e
    WHERE e.investment_id = target_investment_id AND e.date <= CURRENT_DATE
    ORDER BY e.date, e.created_at, e.id
  LOOP
    IF investment_type = 'Real Estate' AND event_row.event_type = 'purchase'
      AND COALESCE(event_row.quantity, 0) = 0 THEN
      -- Amount-only property spending: fees holds the amount, area unchanged.
      -- Construction/renovation/improvement adds to invested and current value;
      -- maintenance/tax/insurance is history only for invested/current totals.
      IF event_row.notes LIKE '%__xpenzy_property_spending__:improvement%' THEN
        running_basis := running_basis + event_row.fees;
        IF running_quantity > 0 THEN
          last_unit_price := COALESCE(last_unit_price, 0) + event_row.fees / running_quantity;
        END IF;
      END IF;
      last_trade_date := event_row.date;
    ELSIF event_row.event_type IN ('opening', 'purchase') THEN
      running_quantity := running_quantity + event_row.quantity;
      running_basis := running_basis + CASE
        WHEN event_row.event_type = 'opening' THEN event_row.total_value
        ELSE event_row.quantity * event_row.unit_price + event_row.fees + event_row.taxes
      END;
      last_unit_price := event_row.unit_price;
      last_trade_date := event_row.date;

      IF investment_type = 'FD' THEN
        fd_quantities := array_append(fd_quantities, event_row.quantity);
        fd_dates := array_append(fd_dates, event_row.date);
        fd_rates := array_append(fd_rates, event_row.annual_interest_rate);
        fd_frequencies := array_append(fd_frequencies, event_row.compounding_frequency);
        fd_maturities := array_append(fd_maturities, event_row.maturity_date);
      END IF;
    ELSIF event_row.event_type = 'sale' THEN
      IF event_row.quantity > running_quantity THEN
        RAISE EXCEPTION 'The withdrawal quantity exceeds the available holding.' USING ERRCODE = '22023';
      END IF;
      IF running_quantity > 0 THEN
        running_basis := running_basis - (running_basis * event_row.quantity / running_quantity);
        IF investment_type = 'FD' THEN
          lot_count := COALESCE(array_length(fd_quantities, 1), 0);
          FOR lot_index IN 1..lot_count LOOP
            fd_quantities[lot_index] := fd_quantities[lot_index] * (running_quantity - event_row.quantity) / running_quantity;
          END LOOP;
        END IF;
      END IF;
      running_quantity := running_quantity - event_row.quantity;
      last_unit_price := event_row.unit_price;
      last_trade_date := event_row.date;
    ELSIF event_row.event_type = 'valuation' THEN
      last_unit_price := event_row.unit_price;
      last_valuation_date := event_row.date;
    END IF;
  END LOOP;

  IF investment_type = 'FD' THEN
    lot_count := COALESCE(array_length(fd_quantities, 1), 0);
    FOR lot_index IN 1..lot_count LOOP
      periods_per_year := CASE fd_frequencies[lot_index]
        WHEN 'daily' THEN 365
        WHEN 'monthly' THEN 12
        WHEN 'quarterly' THEN 4
        WHEN 'semiannual' THEN 2
        ELSE 1
      END;
      effective_date := LEAST(CURRENT_DATE, fd_maturities[lot_index]);
      year_fraction := public.investment_year_fraction(fd_dates[lot_index], effective_date);
      projected_value := projected_value + CASE fd_frequencies[lot_index]
        WHEN 'at_maturity' THEN fd_quantities[lot_index] * (1 + fd_rates[lot_index] / 100 * year_fraction)
        ELSE fd_quantities[lot_index] * POWER(1 + fd_rates[lot_index] / 100 / periods_per_year, periods_per_year * year_fraction)
      END;
    END LOOP;

    IF last_valuation_date IS NOT NULL AND last_valuation_date >= last_trade_date THEN
      FOR lot_index IN 1..lot_count LOOP
        periods_per_year := CASE fd_frequencies[lot_index]
          WHEN 'daily' THEN 365
          WHEN 'monthly' THEN 12
          WHEN 'quarterly' THEN 4
          WHEN 'semiannual' THEN 2
          ELSE 1
        END;
        effective_date := LEAST(last_valuation_date, fd_maturities[lot_index]);
        year_fraction := public.investment_year_fraction(fd_dates[lot_index], effective_date);
        projected_at_valuation := projected_at_valuation + CASE fd_frequencies[lot_index]
          WHEN 'at_maturity' THEN fd_quantities[lot_index] * (1 + fd_rates[lot_index] / 100 * year_fraction)
          ELSE fd_quantities[lot_index] * POWER(1 + fd_rates[lot_index] / 100 / periods_per_year, periods_per_year * year_fraction)
        END;
      END LOOP;
      valuation_total := running_quantity * COALESCE(last_unit_price, 0);
      current_value := CASE
        WHEN projected_at_valuation > 0 THEN projected_value * valuation_total / projected_at_valuation
        ELSE valuation_total
      END;
    ELSE
      current_value := projected_value;
    END IF;
  ELSE
    current_value := running_quantity * COALESCE(last_unit_price, 0);
  END IF;

  invested_value := ROUND(GREATEST(running_basis, 0), 2);
  current_value := ROUND(GREATEST(current_value, 0), 2);
  remaining_quantity := GREATEST(running_quantity, 0);
  RETURN NEXT;
END;
$$;


CREATE OR REPLACE FUNCTION public.record_investment_asset_event(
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
  target_current_after NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  investment_type TEXT;
  legacy_tracking BOOLEAN;
  available_quantity NUMERIC;
  created_event_id UUID;
  server_invested NUMERIC;
  server_current NUMERIC;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF target_event_type IS NULL OR target_event_type NOT IN ('opening', 'purchase', 'sale', 'valuation')
    OR target_date IS NULL OR target_date > CURRENT_DATE
    OR target_fees IS NULL OR target_taxes IS NULL
    OR target_fees < 0 OR target_taxes < 0
    OR target_fees::TEXT IN ('NaN', 'Infinity', '-Infinity')
    OR target_taxes::TEXT IN ('NaN', 'Infinity', '-Infinity')
    OR target_invested_after IS NULL OR target_current_after IS NULL
    OR target_invested_after < 0 OR target_current_after < 0
    OR target_invested_after::TEXT IN ('NaN', 'Infinity', '-Infinity')
    OR target_current_after::TEXT IN ('NaN', 'Infinity', '-Infinity')
    OR (target_quantity IS NOT NULL AND target_quantity::TEXT IN ('NaN', 'Infinity', '-Infinity'))
    OR (target_unit_price IS NOT NULL AND target_unit_price::TEXT IN ('NaN', 'Infinity', '-Infinity'))
    OR (target_total_value IS NOT NULL AND target_total_value::TEXT IN ('NaN', 'Infinity', '-Infinity'))
    OR (target_annual_interest_rate IS NOT NULL AND target_annual_interest_rate::TEXT IN ('NaN', 'Infinity', '-Infinity'))
    OR COALESCE(length(target_notes), 0) > 500 THEN
    RAISE EXCEPTION 'Enter valid transaction values and dates.' USING ERRCODE = '22023';
  END IF;

  SELECT i.type, d.is_legacy_tracking INTO investment_type, legacy_tracking
  FROM public.investment_entries AS i
  JOIN public.investment_asset_details AS d ON d.investment_id = i.id AND d.user_id = i.user_id
  WHERE i.id = target_investment_id AND i.user_id = owner_id
  FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Detailed investment not found.' USING ERRCODE = 'P0002';
  END IF;
  IF investment_type = 'Mutual Fund' THEN
    RAISE EXCEPTION 'Detailed asset transactions are not available for Mutual Funds.' USING ERRCODE = '22023';
  END IF;
  IF target_date < (
    SELECT i.date FROM public.investment_entries AS i
    WHERE i.id = target_investment_id AND i.user_id = owner_id
  ) THEN
    RAISE EXCEPTION 'Transaction date cannot be before this investment started.' USING ERRCODE = '22023';
  END IF;

  IF target_event_type = 'valuation' THEN
    IF target_quantity IS NOT NULL OR target_unit_price IS NULL OR target_unit_price < 0
      OR target_total_value IS NOT NULL OR target_annual_interest_rate IS NOT NULL
      OR target_compounding_frequency IS NOT NULL OR target_maturity_date IS NOT NULL
      OR target_fees <> 0 OR target_taxes <> 0 THEN
      RAISE EXCEPTION 'Enter a valid manual unit-price valuation.' USING ERRCODE = '22023';
    END IF;
  ELSIF target_event_type = 'opening' THEN
    IF NOT legacy_tracking OR target_quantity IS NULL OR target_quantity <= 0
      OR target_total_value IS NULL OR target_total_value < 0
      OR target_unit_price IS NULL OR target_unit_price < 0
      OR target_total_value::TEXT IN ('NaN', 'Infinity', '-Infinity')
      OR target_unit_price::TEXT IN ('NaN', 'Infinity', '-Infinity')
      OR target_fees <> 0 OR target_taxes <> 0
      OR EXISTS (
        SELECT 1 FROM public.investment_asset_events AS e
        WHERE e.investment_id = target_investment_id AND e.event_type = 'opening'
      ) THEN
      RAISE EXCEPTION 'Enter valid opening-balance details; only one opening balance is allowed.' USING ERRCODE = '22023';
    END IF;
    IF investment_type = 'FD'
      AND (target_annual_interest_rate IS NULL
        OR target_annual_interest_rate < 0
        OR target_annual_interest_rate::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR target_compounding_frequency IS NULL
        OR target_maturity_date IS NULL
        OR target_maturity_date < target_date) THEN
      RAISE EXCEPTION 'Enter valid opening FD interest and maturity terms.' USING ERRCODE = '22023';
    END IF;
    IF investment_type <> 'FD'
      AND (target_annual_interest_rate IS NOT NULL
        OR target_compounding_frequency IS NOT NULL
        OR target_maturity_date IS NOT NULL) THEN
      RAISE EXCEPTION 'FD terms can only be saved for fixed deposits.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF NOT (
        investment_type = 'Real Estate' AND target_event_type = 'purchase'
        AND target_quantity = 0 AND target_unit_price = 0 AND target_fees > 0
        AND target_notes LIKE '%__xpenzy_property_spending__:%'
      ) AND (
        target_quantity IS NULL OR target_quantity <= 0
        OR target_unit_price IS NULL OR target_unit_price < 0
        OR (target_event_type = 'purchase' AND target_unit_price = 0)
        OR target_total_value IS NOT NULL
      ) THEN
      RAISE EXCEPTION 'Enter a valid quantity and unit price.' USING ERRCODE = '22023';
    END IF;
    IF target_event_type = 'purchase' AND investment_type = 'FD'
      AND (target_annual_interest_rate IS NULL
        OR target_annual_interest_rate < 0
        OR target_annual_interest_rate::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR target_compounding_frequency IS NULL
        OR target_maturity_date IS NULL
        OR target_maturity_date < target_date
        OR target_unit_price <> 1) THEN
      RAISE EXCEPTION 'Enter valid FD interest and maturity terms.' USING ERRCODE = '22023';
    END IF;
    IF NOT (target_event_type IN ('purchase', 'opening') AND investment_type = 'FD')
      AND (target_annual_interest_rate IS NOT NULL
        OR target_compounding_frequency IS NOT NULL
        OR target_maturity_date IS NOT NULL) THEN
      RAISE EXCEPTION 'FD terms can only be saved for fixed deposits.' USING ERRCODE = '22023';
    END IF;
    IF target_event_type = 'sale' THEN
      SELECT COALESCE(SUM(CASE
        WHEN e.event_type IN ('opening', 'purchase') THEN e.quantity
        WHEN e.event_type = 'sale' THEN -e.quantity
        ELSE 0
      END), 0) INTO available_quantity
      FROM public.investment_asset_events AS e
      WHERE e.investment_id = target_investment_id
        AND e.user_id = owner_id
        AND e.date <= target_date;
      IF target_quantity > available_quantity THEN
        RAISE EXCEPTION 'The withdrawal quantity exceeds the available holding.' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  IF target_event_type IN ('purchase', 'valuation', 'opening')
    AND NOT public.is_investment_manageable(target_investment_id, owner_id) THEN
    RAISE EXCEPTION 'This investment is read-only on your current plan. Upgrade to manage it.' USING ERRCODE = 'P0001';
  END IF;

  IF target_event_type = 'sale' THEN
    PERFORM set_config('xpenzy.investment_withdrawal', target_investment_id::TEXT, true);
  END IF;
  PERFORM set_config('xpenzy.investment_asset_event', target_investment_id::TEXT, true);

  INSERT INTO public.investment_asset_events (
    investment_id, user_id, event_type, date, quantity, unit_price, total_value,
    fees, taxes, annual_interest_rate, compounding_frequency, maturity_date, notes
  ) VALUES (
    target_investment_id, owner_id, target_event_type, target_date, target_quantity,
    target_unit_price, target_total_value, target_fees, target_taxes,
    target_annual_interest_rate, target_compounding_frequency, target_maturity_date,
    NULLIF(btrim(target_notes), '')
  ) RETURNING id INTO created_event_id;

  SELECT totals.invested_value, totals.current_value
    INTO server_invested, server_current
  FROM public.calculate_detailed_investment_totals(target_investment_id) AS totals;
  IF ABS(server_invested - target_invested_after) > 0.05
    OR ABS(server_current - target_current_after) > 0.05 THEN
    RAISE EXCEPTION 'Investment totals did not match the validated transaction calculation. Refresh and retry.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.investment_entries
  SET invested = server_invested, current = server_current
  WHERE id = target_investment_id AND user_id = owner_id;

  RETURN created_event_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_investment_asset_details(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.investment_year_fraction(DATE, DATE) FROM PUBLIC, anon, authenticated;
