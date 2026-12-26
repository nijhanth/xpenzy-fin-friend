-- RD + Equity/ETF detailed investments.
-- Privacy: only optional last_four is stored. Full account, demat,
-- client IDs, holder name/address and import files are never stored.
ALTER TABLE public.investment_asset_details
  ADD COLUMN IF NOT EXISTS asset_kind TEXT,
  ADD COLUMN IF NOT EXISTS symbol TEXT,
  ADD COLUMN IF NOT EXISTS exchange TEXT,
  ADD COLUMN IF NOT EXISTS broker TEXT,
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS last_four TEXT,
  ADD COLUMN IF NOT EXISTS monthly_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS tenure_months INTEGER,
  ADD COLUMN IF NOT EXISTS annual_rate NUMERIC,
  ADD COLUMN IF NOT EXISTS maturity_date DATE,
  ADD COLUMN IF NOT EXISTS maturity_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS default_account_id UUID;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='investment_asset_details_kind_check') THEN
    ALTER TABLE public.investment_asset_details ADD CONSTRAINT investment_asset_details_kind_check
      CHECK (asset_kind IS NULL OR asset_kind IN ('equity','etf','rd'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='investment_asset_details_status_check') THEN
    ALTER TABLE public.investment_asset_details ADD CONSTRAINT investment_asset_details_status_check
      CHECK (status IS NULL OR status IN ('active','closed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='investment_asset_details_last_four_check') THEN
    ALTER TABLE public.investment_asset_details ADD CONSTRAINT investment_asset_details_last_four_check
      CHECK (last_four IS NULL OR last_four ~ '^[0-9]{4}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='investment_asset_details_rd_amounts_check') THEN
    ALTER TABLE public.investment_asset_details ADD CONSTRAINT investment_asset_details_rd_amounts_check
      CHECK ((monthly_amount IS NULL OR monthly_amount > 0)
        AND (tenure_months IS NULL OR tenure_months BETWEEN 1 AND 600)
        AND (annual_rate IS NULL OR annual_rate BETWEEN 0 AND 100)
        AND (maturity_amount IS NULL OR maturity_amount >= 0));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='investment_asset_details_default_account_fk') THEN
    ALTER TABLE public.investment_asset_details ADD CONSTRAINT investment_asset_details_default_account_fk
      FOREIGN KEY (default_account_id, user_id) REFERENCES public.financial_accounts(id, user_id)
      ON DELETE SET NULL (default_account_id);
  END IF;
END $$;
ALTER TABLE public.investment_asset_events
  DROP CONSTRAINT IF EXISTS investment_asset_events_event_type_check;
ALTER TABLE public.investment_asset_events
  ADD CONSTRAINT investment_asset_events_event_type_check
  CHECK (event_type IN ('opening','purchase','sale','valuation','dividend'));

CREATE OR REPLACE FUNCTION public.update_investment_asset_metadata(
  target_investment_id UUID, target_metadata JSONB
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE owner_id UUID := auth.uid(); clean_last_four TEXT;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Authentication is required.' USING ERRCODE='28000'; END IF;
  IF target_metadata IS NULL OR jsonb_typeof(target_metadata) <> 'object' THEN
    RAISE EXCEPTION 'Invalid investment details.' USING ERRCODE='22023';
  END IF;
  clean_last_four := NULLIF(regexp_replace(COALESCE(target_metadata->>'last_four',''), '[^0-9]', '', 'g'), '');
  IF clean_last_four IS NOT NULL AND length(clean_last_four) <> 4 THEN
    RAISE EXCEPTION 'Only last 4 digits can be saved.' USING ERRCODE='22023';
  END IF;
  IF COALESCE(length(target_metadata->>'symbol'),0) > 30
     OR COALESCE(length(target_metadata->>'exchange'),0) > 20
     OR COALESCE(length(target_metadata->>'broker'),0) > 80
     OR COALESCE(length(target_metadata->>'bank_name'),0) > 80
     OR (target_metadata->>'symbol' ~ '[0-9]{8,}')
     OR (target_metadata->>'broker' ~ '[0-9]{8,}')
     OR (target_metadata->>'bank_name' ~ '[0-9]{8,}') THEN
    RAISE EXCEPTION 'Do not save account, demat or client IDs.' USING ERRCODE='22023';
  END IF;
  UPDATE public.investment_asset_details SET
    unit_label = COALESCE(NULLIF(btrim(target_metadata->>'unit_label'),''), unit_label),
    purity = CASE WHEN target_metadata ? 'purity' THEN NULLIF(btrim(target_metadata->>'purity'),'') ELSE purity END,
    asset_kind = CASE WHEN target_metadata ? 'asset_kind' THEN NULLIF(target_metadata->>'asset_kind','') ELSE asset_kind END,
    symbol = CASE WHEN target_metadata ? 'symbol' THEN NULLIF(upper(btrim(target_metadata->>'symbol')),'') ELSE symbol END,
    exchange = CASE WHEN target_metadata ? 'exchange' THEN NULLIF(upper(btrim(target_metadata->>'exchange')),'') ELSE exchange END,
    broker = CASE WHEN target_metadata ? 'broker' THEN NULLIF(btrim(target_metadata->>'broker'),'') ELSE broker END,
    bank_name = CASE WHEN target_metadata ? 'bank_name' THEN NULLIF(btrim(target_metadata->>'bank_name'),'') ELSE bank_name END,
    last_four = CASE WHEN target_metadata ? 'last_four' THEN clean_last_four ELSE last_four END,
    monthly_amount = CASE WHEN target_metadata ? 'monthly_amount' THEN NULLIF(target_metadata->>'monthly_amount','')::NUMERIC ELSE monthly_amount END,
    tenure_months = CASE WHEN target_metadata ? 'tenure_months' THEN NULLIF(target_metadata->>'tenure_months','')::INTEGER ELSE tenure_months END,
    annual_rate = CASE WHEN target_metadata ? 'annual_rate' THEN NULLIF(target_metadata->>'annual_rate','')::NUMERIC ELSE annual_rate END,
    maturity_date = CASE WHEN target_metadata ? 'maturity_date' THEN NULLIF(target_metadata->>'maturity_date','')::DATE ELSE maturity_date END,
    maturity_amount = CASE WHEN target_metadata ? 'maturity_amount' THEN NULLIF(target_metadata->>'maturity_amount','')::NUMERIC ELSE maturity_amount END,
    status = CASE WHEN target_metadata ? 'status' THEN COALESCE(NULLIF(target_metadata->>'status',''),'active') ELSE status END,
    default_account_id = CASE WHEN target_metadata ? 'default_account_id' THEN NULLIF(target_metadata->>'default_account_id','')::UUID ELSE default_account_id END
  WHERE investment_id = target_investment_id AND user_id = owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Detailed investment not found.' USING ERRCODE='P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.update_investment_asset_metadata(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_investment_asset_metadata(UUID, JSONB) TO authenticated;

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

      IF investment_type IN ('FD', 'RD') THEN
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
        IF investment_type IN ('FD', 'RD') THEN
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

  IF investment_type IN ('FD', 'RD') THEN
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

  IF investment_type = 'RD' AND running_quantity > 0 THEN
    SELECT GREATEST(current_value, COALESCE(d.maturity_amount, 0)) INTO current_value
    FROM public.investment_asset_details d
    WHERE d.investment_id = target_investment_id
      AND d.maturity_date IS NOT NULL AND d.maturity_date <= CURRENT_DATE;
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
  IF target_event_type IS NULL OR target_event_type NOT IN ('opening', 'purchase', 'sale', 'valuation', 'dividend')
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

  IF target_event_type = 'dividend' THEN
    IF investment_type NOT IN ('Equity', 'ETF', 'Stocks') OR target_quantity IS NOT NULL
      OR target_unit_price IS NOT NULL OR target_total_value IS NULL OR target_total_value <= 0
      OR target_annual_interest_rate IS NOT NULL OR target_compounding_frequency IS NOT NULL
      OR target_maturity_date IS NOT NULL OR target_fees <> 0 OR target_taxes <> 0 THEN
      RAISE EXCEPTION 'Enter a valid dividend amount.' USING ERRCODE = '22023';
    END IF;
  ELSIF target_event_type = 'valuation' THEN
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
    IF investment_type IN ('FD', 'RD')
      AND (target_annual_interest_rate IS NULL
        OR target_annual_interest_rate < 0
        OR target_annual_interest_rate::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR target_compounding_frequency IS NULL
        OR target_maturity_date IS NULL
        OR target_maturity_date < target_date) THEN
      RAISE EXCEPTION 'Enter valid opening interest and maturity terms.' USING ERRCODE = '22023';
    END IF;
    IF investment_type NOT IN ('FD', 'RD')
      AND (target_annual_interest_rate IS NOT NULL
        OR target_compounding_frequency IS NOT NULL
        OR target_maturity_date IS NOT NULL) THEN
      RAISE EXCEPTION 'Interest terms can only be saved for FD/RD.' USING ERRCODE = '22023';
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
    IF target_event_type = 'purchase' AND investment_type IN ('FD', 'RD')
      AND (target_annual_interest_rate IS NULL
        OR target_annual_interest_rate < 0
        OR target_annual_interest_rate::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR target_compounding_frequency IS NULL
        OR target_maturity_date IS NULL
        OR target_maturity_date < target_date
        OR target_unit_price <> 1) THEN
      RAISE EXCEPTION 'Enter valid interest and maturity terms.' USING ERRCODE = '22023';
    END IF;
    IF NOT (target_event_type IN ('purchase', 'opening') AND investment_type IN ('FD', 'RD'))
      AND (target_annual_interest_rate IS NOT NULL
        OR target_compounding_frequency IS NOT NULL
        OR target_maturity_date IS NOT NULL) THEN
      RAISE EXCEPTION 'Interest terms can only be saved for FD/RD.' USING ERRCODE = '22023';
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

  IF target_event_type IN ('purchase', 'valuation', 'opening', 'dividend')
    AND NOT public.is_investment_manageable(target_investment_id, owner_id) THEN
    RAISE EXCEPTION 'This investment is read-only on your current plan. Upgrade to manage it.' USING ERRCODE = 'P0001';
  END IF;

  IF target_event_type = 'sale' THEN
    PERFORM set_config('xpenzy.investment_withdrawal', target_investment_id::TEXT, true);
  END IF;
  PERFORM set_config('xpenzy.investment_asset_event', target_investment_id::TEXT, true);

  IF target_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_accounts a WHERE a.id = target_account_id AND a.user_id = owner_id
  ) THEN
    RAISE EXCEPTION 'Account not found.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.investment_asset_events (
    investment_id, user_id, event_type, date, quantity, unit_price, total_value,
    fees, taxes, annual_interest_rate, compounding_frequency, maturity_date, notes, account_id
  ) VALUES (
    target_investment_id, owner_id, target_event_type, target_date, target_quantity,
    target_unit_price, target_total_value, target_fees, target_taxes,
    target_annual_interest_rate, target_compounding_frequency, target_maturity_date,
    NULLIF(btrim(target_notes), ''), target_account_id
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

CREATE OR REPLACE FUNCTION public.update_investment_asset_event(
  target_event_id UUID,
  target_date DATE,
  target_quantity NUMERIC,
  target_unit_price NUMERIC,
  target_fees NUMERIC,
  target_taxes NUMERIC,
  target_notes TEXT,
  target_invested_after NUMERIC,
  target_current_after NUMERIC,
  target_account_id UUID DEFAULT NULL,
  target_total_value NUMERIC DEFAULT NULL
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
  IF target_date IS NULL OR target_date > CURRENT_DATE OR target_date < investment_start
    OR target_fees IS NULL OR target_taxes IS NULL OR target_fees < 0 OR target_taxes < 0
    OR target_invested_after IS NULL OR target_current_after IS NULL
    OR target_invested_after < 0 OR target_current_after < 0
    OR COALESCE(length(target_notes), 0) > 500 THEN
    RAISE EXCEPTION 'Enter valid transaction values and dates.' USING ERRCODE = '22023';
  END IF;
  IF event_row.event_type = 'opening' THEN
    IF target_quantity IS NULL OR target_quantity <= 0
      OR target_unit_price IS NULL OR target_unit_price < 0
      OR target_total_value IS NULL OR target_total_value < 0
      OR target_fees <> 0 OR target_taxes <> 0 THEN
      RAISE EXCEPTION 'Enter valid opening balance details.' USING ERRCODE = '22023';
    END IF;
  ELSIF event_row.event_type = 'dividend' THEN
    IF target_quantity IS NOT NULL OR target_unit_price IS NOT NULL
      OR target_total_value IS NULL OR target_total_value <= 0
      OR target_fees <> 0 OR target_taxes <> 0 THEN
      RAISE EXCEPTION 'Enter a valid dividend amount.' USING ERRCODE = '22023';
    END IF;
  ELSIF event_row.event_type = 'valuation' THEN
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
      notes = NULLIF(btrim(target_notes), ''),
      account_id = target_account_id,
      total_value = CASE WHEN event_row.event_type IN ('opening', 'dividend') THEN target_total_value ELSE total_value END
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

REVOKE ALL ON FUNCTION public.record_investment_asset_event(UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_investment_asset_event(UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.update_investment_asset_event(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC, UUID, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_investment_asset_event(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC, UUID, NUMERIC) TO authenticated;
NOTIFY pgrst, 'reload schema';
