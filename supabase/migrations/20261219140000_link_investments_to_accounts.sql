-- Link investment purchases/sales/spending/redeem to a bank/wallet/cash account.
ALTER TABLE public.investment_asset_events ADD COLUMN IF NOT EXISTS account_id UUID;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'investment_asset_events_account_fk') THEN
    ALTER TABLE public.investment_asset_events
      ADD CONSTRAINT investment_asset_events_account_fk
      FOREIGN KEY (account_id, user_id) REFERENCES public.financial_accounts(id, user_id)
      ON DELETE SET NULL (account_id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS investment_asset_events_account_idx
  ON public.investment_asset_events(account_id);

DROP FUNCTION IF EXISTS public.record_investment_asset_event(UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC);
DROP FUNCTION IF EXISTS public.update_investment_asset_event(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC);
DROP FUNCTION IF EXISTS public.withdraw_from_investment(UUID, NUMERIC, DATE);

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
  target_account_id UUID DEFAULT NULL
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
      notes = NULLIF(btrim(target_notes), ''),
      account_id = target_account_id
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


CREATE OR REPLACE FUNCTION public.withdraw_from_investment(
  target_investment_id UUID,
  proceeds_amount NUMERIC,
  withdrawal_date DATE,
  target_account_id UUID DEFAULT NULL
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  initial_amount NUMERIC;
  investment_start DATE;
  investment_notes TEXT;
  recorded_amount NUMERIC;
  recorded_profit_loss NUMERIC;
  invested_at_withdrawal NUMERIC;
  current_at_withdrawal NUMERIC;
  realized_profit_loss NUMERIC;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF proceeds_amount IS NULL OR proceeds_amount < 0 OR withdrawal_date IS NULL THEN
    RAISE EXCEPTION 'Enter a valid withdrawal amount and date.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(i.initial_invested, 0), i.date, i.notes
    INTO initial_amount, investment_start, investment_notes
  FROM public.investment_entries AS i
  WHERE i.id = target_investment_id AND i.user_id = owner_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Investment not found.' USING ERRCODE = 'P0002';
  END IF;
  IF withdrawal_date < investment_start THEN
    RAISE EXCEPTION 'Withdrawal date cannot be before this investment started.' USING ERRCODE = '22023';
  END IF;
  IF withdrawal_date > CURRENT_DATE THEN
    RAISE EXCEPTION 'Withdrawal date cannot be in the future.' USING ERRCODE = '22023';
  END IF;
  IF position('REDEEMED:' IN COALESCE(investment_notes, '')) > 0 THEN
    RAISE EXCEPTION 'This investment has already been withdrawn.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.investment_transactions AS t
    WHERE t.investment_id = target_investment_id
      AND t.user_id = owner_id
      AND t.notes LIKE 'Manual redemption:%'
  ) THEN
    RAISE EXCEPTION 'A withdrawal is already recorded for this investment.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.investment_transactions AS t
    WHERE t.investment_id = target_investment_id
      AND t.user_id = owner_id
      AND t.date > withdrawal_date
  ) THEN
    RAISE EXCEPTION 'Choose a withdrawal date on or after the latest recorded update for this investment.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(t.amount), 0), COALESCE(SUM(t.profit_loss), 0)
    INTO recorded_amount, recorded_profit_loss
  FROM public.investment_transactions AS t
  WHERE t.investment_id = target_investment_id
    AND t.user_id = owner_id
    AND t.date <= withdrawal_date;

  invested_at_withdrawal := initial_amount + recorded_amount;
  current_at_withdrawal := invested_at_withdrawal + recorded_profit_loss;
  IF current_at_withdrawal <= 0 THEN
    RAISE EXCEPTION 'This holding has no remaining value to withdraw.' USING ERRCODE = '22023';
  END IF;

  realized_profit_loss := proceeds_amount - invested_at_withdrawal;
  PERFORM set_config('xpenzy.investment_withdrawal', target_investment_id::text, true);

  INSERT INTO public.investment_transactions (user_id, investment_id, amount, profit_loss, date, notes, account_id)
  VALUES (
    owner_id,
    target_investment_id,
    -invested_at_withdrawal,
    invested_at_withdrawal - current_at_withdrawal,
    withdrawal_date,
    'Manual redemption: proceeds=' || proceeds_amount::text || '; realized=' || realized_profit_loss::text,
    target_account_id
  );

  UPDATE public.investment_entries
  SET notes = CASE
    WHEN COALESCE(btrim(investment_notes), '') = '' THEN 'REDEEMED: ' || withdrawal_date::text
    ELSE rtrim(investment_notes) || E'\nREDEEMED: ' || withdrawal_date::text
  END
  WHERE id = target_investment_id AND user_id = owner_id;

  RETURN realized_profit_loss;
END;
$$;


REVOKE ALL ON FUNCTION public.record_investment_asset_event(UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_investment_asset_event(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdraw_from_investment(UUID, NUMERIC, DATE, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_investment_asset_event(UUID, TEXT, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, DATE, TEXT, NUMERIC, NUMERIC, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_investment_asset_event(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, NUMERIC, NUMERIC, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_from_investment(UUID, NUMERIC, DATE, UUID) TO authenticated;
NOTIFY pgrst, 'reload schema';
