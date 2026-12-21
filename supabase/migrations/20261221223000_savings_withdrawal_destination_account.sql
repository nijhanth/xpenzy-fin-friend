-- Savings withdrawal destination account.
--
-- savings_transactions.account_id already exists; the withdrawal RPC
-- just never stored it, so withdrawn money left the goal without
-- reaching any account balance. The client now requires a destination
-- account and passes destination_account_id; the negative transaction
-- row carries it, and account balances (which apply -amount) rise.
--
-- destination_account_id stays DEFAULT NULL only so withdrawals queued
-- offline by older app versions (no destination in the payload) still
-- replay instead of stranding in the queue. New withdrawals always
-- send it; the app blocks saving without one.

DROP FUNCTION IF EXISTS public.withdraw_from_savings_goal_idempotent(UUID, UUID, NUMERIC, DATE, TEXT);
DROP FUNCTION IF EXISTS public.withdraw_from_savings_goal(UUID, NUMERIC, DATE, TEXT);

CREATE FUNCTION public.withdraw_from_savings_goal(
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
  goal_current NUMERIC;
  goal_used NUMERIC;
  recorded_amount NUMERIC;
  reconcile_amount NUMERIC;
  available_amount NUMERIC;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF withdrawal_amount IS NULL OR withdrawal_amount <= 0 OR withdrawal_date IS NULL THEN
    RAISE EXCEPTION 'Enter a valid withdrawal amount and date.' USING ERRCODE = '22023';
  END IF;
  IF destination_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_accounts AS a
    WHERE a.id = destination_account_id AND a.user_id = owner_id
  ) THEN
    RAISE EXCEPTION 'Destination account not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(g.current, 0), COALESCE(g.used_amount, 0)
    INTO goal_current, goal_used
  FROM public.savings_goals AS g
  WHERE g.id = goal_id AND g.user_id = owner_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Savings goal not found.' USING ERRCODE = 'P0002';
  END IF;

  available_amount := GREATEST(0, goal_current - goal_used);
  IF withdrawal_amount > available_amount THEN
    RAISE EXCEPTION 'Enter an amount up to %.', available_amount USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(sum(st.amount), 0) INTO recorded_amount
  FROM public.savings_transactions AS st WHERE st.savings_goal_id = goal_id;
  reconcile_amount := goal_current - recorded_amount;
  PERFORM set_config('xpenzy.savings_goal_withdrawal', goal_id::text, true);

  IF abs(reconcile_amount) > 0.009 THEN
    -- Bookkeeping only: no account_id, so it never moves a balance.
    INSERT INTO public.savings_transactions (user_id, savings_goal_id, amount, date, notes)
    VALUES (owner_id, goal_id, reconcile_amount, withdrawal_date,
      'Existing balance adjustment: reconcile recorded transactions before withdrawal');
  END IF;

  INSERT INTO public.savings_transactions (user_id, savings_goal_id, amount, date, notes, account_id)
  VALUES (owner_id, goal_id, -withdrawal_amount, withdrawal_date,
    COALESCE(NULLIF(btrim(withdrawal_notes), ''), 'Withdrawal to account'),
    destination_account_id);
END;
$$;

CREATE FUNCTION public.withdraw_from_savings_goal_idempotent(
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

  PERFORM public.withdraw_from_savings_goal(
    goal_id, withdrawal_amount, withdrawal_date, withdrawal_notes, destination_account_id
  );

  INSERT INTO public.operation_idempotency (user_id, operation_id, operation_type, result)
  VALUES (owner_id, operation_id, 'withdraw_from_savings_goal', '{}'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.withdraw_from_savings_goal(UUID, NUMERIC, DATE, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_savings_goal(UUID, NUMERIC, DATE, TEXT, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.withdraw_from_savings_goal_idempotent(UUID, UUID, NUMERIC, DATE, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_savings_goal_idempotent(UUID, UUID, NUMERIC, DATE, TEXT, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
