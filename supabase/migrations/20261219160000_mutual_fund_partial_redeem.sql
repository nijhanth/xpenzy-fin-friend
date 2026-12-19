-- Mutual Fund partial redeem: redeem part of invested amount, keep holding active.

DROP FUNCTION IF EXISTS public.withdraw_from_investment(UUID, NUMERIC, DATE, UUID);

CREATE OR REPLACE FUNCTION public.withdraw_from_investment(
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
  initial_amount NUMERIC;
  investment_start DATE;
  investment_notes TEXT;
  recorded_amount NUMERIC;
  recorded_profit_loss NUMERIC;
  invested_at_withdrawal NUMERIC;
  current_at_withdrawal NUMERIC;
  realized_profit_loss NUMERIC;
  invested_portion NUMERIC;
  is_full_redemption BOOLEAN;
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

  invested_portion := COALESCE(invested_amount, invested_at_withdrawal);
  IF invested_portion <= 0 OR invested_portion > invested_at_withdrawal + 0.005 THEN
    RAISE EXCEPTION 'Invested amount redeemed cannot be more than the invested balance.' USING ERRCODE = '22023';
  END IF;
  is_full_redemption := invested_portion >= invested_at_withdrawal - 0.005;
  realized_profit_loss := proceeds_amount - invested_portion;
  PERFORM set_config('xpenzy.investment_withdrawal', target_investment_id::text, true);

  INSERT INTO public.investment_transactions (user_id, investment_id, amount, profit_loss, date, notes, account_id)
  VALUES (
    owner_id,
    target_investment_id,
    -invested_portion,
    CASE WHEN is_full_redemption
      THEN invested_at_withdrawal - current_at_withdrawal
      ELSE invested_portion - proceeds_amount
    END,
    withdrawal_date,
    'Manual redemption: proceeds=' || proceeds_amount::text || '; realized=' || realized_profit_loss::text,
    target_account_id
  );

  IF is_full_redemption THEN
    UPDATE public.investment_entries
    SET notes = CASE
      WHEN COALESCE(btrim(investment_notes), '') = '' THEN 'REDEEMED: ' || withdrawal_date::text
      ELSE rtrim(investment_notes) || E'\nREDEEMED: ' || withdrawal_date::text
    END
    WHERE id = target_investment_id AND user_id = owner_id;
  END IF;

  RETURN realized_profit_loss;
END;
$$;

REVOKE ALL ON FUNCTION public.withdraw_from_investment(UUID, NUMERIC, DATE, UUID, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_from_investment(UUID, NUMERIC, DATE, UUID, NUMERIC) TO authenticated;
NOTIFY pgrst, 'reload schema';
