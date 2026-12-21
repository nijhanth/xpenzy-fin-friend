-- Savings "where is it kept?" + net-worth double-count fix.
--
-- A savings goal is an allocation INSIDE accounts: salary transferred
-- to a savings account is still in accounts, so net worth is
-- accounts + investments only (goals are never added again).
-- savings_goals.kept_account_id names where the goal money is kept.
-- savings_transactions gains from/destination account columns:
-- new-model rows set destination_account_id and move no balance by
-- themselves; when money moves between accounts an account_transfers
-- row (linked via account_transfer_id) moves the balances.
-- Legacy rows (destination NULL) keep their old meaning.

ALTER TABLE public.savings_goals
  ADD COLUMN IF NOT EXISTS kept_account_id UUID;
ALTER TABLE public.savings_goals
  DROP CONSTRAINT IF EXISTS savings_goals_kept_account_owner_fkey;
ALTER TABLE public.savings_goals
  ADD CONSTRAINT savings_goals_kept_account_owner_fkey
  FOREIGN KEY (kept_account_id, user_id)
  REFERENCES public.financial_accounts(id, user_id)
  ON DELETE SET NULL (kept_account_id);

ALTER TABLE public.savings_transactions
  ADD COLUMN IF NOT EXISTS from_account_id UUID,
  ADD COLUMN IF NOT EXISTS destination_account_id UUID;
ALTER TABLE public.savings_transactions
  DROP CONSTRAINT IF EXISTS savings_transactions_from_account_owner_fkey;
ALTER TABLE public.savings_transactions
  ADD CONSTRAINT savings_transactions_from_account_owner_fkey
  FOREIGN KEY (from_account_id, user_id)
  REFERENCES public.financial_accounts(id, user_id)
  ON DELETE SET NULL (from_account_id);
ALTER TABLE public.savings_transactions
  DROP CONSTRAINT IF EXISTS savings_transactions_destination_account_owner_fkey;
ALTER TABLE public.savings_transactions
  ADD CONSTRAINT savings_transactions_destination_account_owner_fkey
  FOREIGN KEY (destination_account_id, user_id)
  REFERENCES public.financial_accounts(id, user_id)
  ON DELETE SET NULL (destination_account_id);

CREATE INDEX IF NOT EXISTS savings_transactions_destination_account_idx
  ON public.savings_transactions(destination_account_id);

-- Allow the new operation types in the idempotency ledger.
DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  SELECT conname INTO constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.operation_idempotency'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%operation_type%';
  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.operation_idempotency DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;
ALTER TABLE public.operation_idempotency
  ADD CONSTRAINT operation_idempotency_operation_type_check
  CHECK (operation_type IN (
    'withdraw_from_savings_goal',
    'withdraw_from_investment',
    'record_investment_asset_event',
    'add_savings_money',
    'assign_existing_savings'
  ));

-- Add money to a goal, atomically: optional transfer from another
-- account + goal allocation row + kept-account update, recorded in
-- the idempotency ledger in the same transaction. A retry with the
-- same operation_id returns the stored result and applies nothing.
CREATE OR REPLACE FUNCTION public.add_savings_money_idempotent(
  operation_id UUID,
  goal_id UUID,
  add_amount NUMERIC,
  add_date DATE,
  add_notes TEXT DEFAULT NULL,
  from_account_id UUID DEFAULT NULL,
  destination_account_id UUID DEFAULT NULL,
  linked_note_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  existing_type TEXT;
  existing_result JSONB;
  transfer_id UUID;
  transaction_id UUID;
  result JSONB;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF operation_id IS NULL THEN
    RAISE EXCEPTION 'Operation id is required.' USING ERRCODE = '22023';
  END IF;
  IF add_amount IS NULL OR add_amount <= 0 OR add_date IS NULL THEN
    RAISE EXCEPTION 'Enter a valid amount and date.' USING ERRCODE = '22023';
  END IF;
  IF destination_account_id IS NULL THEN
    RAISE EXCEPTION 'Choose where this savings money is kept.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(owner_id::text || ':' || operation_id::text, 0)
  );
  SELECT operation_type, result INTO existing_type, existing_result
  FROM public.operation_idempotency
  WHERE user_id = owner_id AND operation_id = add_savings_money_idempotent.operation_id;
  IF FOUND THEN
    IF existing_type <> 'add_savings_money' THEN
      RAISE EXCEPTION 'Operation id was already used for a different action.' USING ERRCODE = '22023';
    END IF;
    RETURN existing_result;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.savings_goals AS g
    WHERE g.id = goal_id AND g.user_id = owner_id
  ) THEN
    RAISE EXCEPTION 'Savings goal not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_accounts AS a
    WHERE a.id = destination_account_id AND a.user_id = owner_id
  ) THEN
    RAISE EXCEPTION 'Kept-in account not found.' USING ERRCODE = 'P0002';
  END IF;
  IF from_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_accounts AS a
    WHERE a.id = from_account_id AND a.user_id = owner_id
  ) THEN
    RAISE EXCEPTION 'From account not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Money moving between accounts: one transfer row moves balances.
  -- savings_goal_id stays NULL so the transfer trigger does not also
  -- create a contribution row (the row below is the contribution).
  IF from_account_id IS NOT NULL AND from_account_id <> destination_account_id THEN
    INSERT INTO public.account_transfers (
      user_id, from_account_id, to_account_id, savings_goal_id, amount, date, notes
    ) VALUES (
      owner_id, from_account_id, destination_account_id, NULL, add_amount, add_date,
      'Transfer for savings goal'
    ) RETURNING id INTO transfer_id;
  END IF;

  INSERT INTO public.savings_transactions (
    user_id, savings_goal_id, amount, date, notes, account_id,
    from_account_id, destination_account_id, account_transfer_id, linked_note_id
  ) VALUES (
    owner_id, goal_id, add_amount, add_date,
    COALESCE(NULLIF(btrim(add_notes), ''), 'Added to savings goal'),
    destination_account_id, from_account_id, destination_account_id,
    transfer_id, linked_note_id
  ) RETURNING id INTO transaction_id;

  UPDATE public.savings_goals
  SET kept_account_id = destination_account_id
  WHERE id = goal_id AND user_id = owner_id;

  result := jsonb_build_object(
    'savings_transaction_id', transaction_id,
    'account_transfer_id', transfer_id
  );
  INSERT INTO public.operation_idempotency (user_id, operation_id, operation_type, result)
  VALUES (owner_id, operation_id, 'add_savings_money', result);
  RETURN result;
END;
$$;

-- Assign existing account money to a goal (no balance change), or
-- just name the kept-in account for an existing goal. Atomic and
-- idempotent; reconciliation/allocation rows carry the destination.
CREATE OR REPLACE FUNCTION public.assign_existing_savings_idempotent(
  operation_id UUID,
  goal_id UUID,
  assigned_amount NUMERIC,
  assign_date DATE,
  destination_account_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
  existing_type TEXT;
  existing_result JSONB;
  goal_name TEXT;
  goal_current NUMERIC;
  recorded_amount NUMERIC;
  current_allocation NUMERIC;
  reconcile_amount NUMERIC;
  allocation_delta NUMERIC;
  result JSONB;
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;
  IF operation_id IS NULL THEN
    RAISE EXCEPTION 'Operation id is required.' USING ERRCODE = '22023';
  END IF;
  IF assigned_amount IS NULL OR assigned_amount < 0 OR assign_date IS NULL THEN
    RAISE EXCEPTION 'Enter a valid assigned amount and date.' USING ERRCODE = '22023';
  END IF;
  IF destination_account_id IS NULL THEN
    RAISE EXCEPTION 'Choose where this savings money is kept.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(owner_id::text || ':' || operation_id::text, 0)
  );
  SELECT operation_type, result INTO existing_type, existing_result
  FROM public.operation_idempotency
  WHERE user_id = owner_id AND operation_id = assign_existing_savings_idempotent.operation_id;
  IF FOUND THEN
    IF existing_type <> 'assign_existing_savings' THEN
      RAISE EXCEPTION 'Operation id was already used for a different action.' USING ERRCODE = '22023';
    END IF;
    RETURN existing_result;
  END IF;

  SELECT g.name, COALESCE(g.current, 0) INTO goal_name, goal_current
  FROM public.savings_goals AS g
  WHERE g.id = goal_id AND g.user_id = owner_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Savings goal not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_accounts AS a
    WHERE a.id = destination_account_id AND a.user_id = owner_id
  ) THEN
    RAISE EXCEPTION 'Kept-in account not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(sum(st.amount), 0),
         COALESCE(sum(st.amount) FILTER (
           WHERE st.notes LIKE 'Existing balance allocation:%'), 0)
    INTO recorded_amount, current_allocation
  FROM public.savings_transactions AS st
  WHERE st.savings_goal_id = goal_id;
  reconcile_amount := goal_current - recorded_amount;
  allocation_delta := assigned_amount - current_allocation;

  IF abs(reconcile_amount) > 0.009 THEN
    INSERT INTO public.savings_transactions (
      user_id, savings_goal_id, amount, date, notes, account_id, destination_account_id
    ) VALUES (
      owner_id, goal_id, reconcile_amount, assign_date,
      'Existing balance adjustment: reconcile recorded transactions for ' || goal_name,
      destination_account_id, destination_account_id
    );
  END IF;
  IF abs(allocation_delta) > 0.009 THEN
    INSERT INTO public.savings_transactions (
      user_id, savings_goal_id, amount, date, notes, account_id, destination_account_id
    ) VALUES (
      owner_id, goal_id, allocation_delta, assign_date,
      'Existing balance allocation: set ' || goal_name || ' to ' || assigned_amount::text,
      destination_account_id, destination_account_id
    );
  END IF;

  UPDATE public.savings_goals
  SET kept_account_id = destination_account_id
  WHERE id = goal_id AND user_id = owner_id;

  result := jsonb_build_object('assigned_amount', assigned_amount);
  INSERT INTO public.operation_idempotency (user_id, operation_id, operation_type, result)
  VALUES (owner_id, operation_id, 'assign_existing_savings', result);
  RETURN result;
END;
$$;

-- Withdrawal under the allocation model: goal allocation goes down;
-- account balances change only if money moves from the kept-in
-- account to a different destination account (one transfer row).
-- Same account = allocation only, total balance unchanged.
CREATE OR REPLACE FUNCTION public.withdraw_from_savings_goal(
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
  goal_kept_account UUID;
  recorded_amount NUMERIC;
  reconcile_amount NUMERIC;
  available_amount NUMERIC;
  transfer_id UUID;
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

  SELECT COALESCE(g.current, 0), COALESCE(g.used_amount, 0), g.kept_account_id
    INTO goal_current, goal_used, goal_kept_account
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
    INSERT INTO public.savings_transactions (user_id, savings_goal_id, amount, date, notes)
    VALUES (owner_id, goal_id, reconcile_amount, withdrawal_date,
      'Existing balance adjustment: reconcile recorded transactions before withdrawal');
  END IF;

  IF goal_kept_account IS NOT NULL
     AND destination_account_id IS NOT NULL
     AND goal_kept_account <> destination_account_id THEN
    INSERT INTO public.account_transfers (
      user_id, from_account_id, to_account_id, savings_goal_id, amount, date, notes
    ) VALUES (
      owner_id, goal_kept_account, destination_account_id, NULL,
      withdrawal_amount, withdrawal_date, 'Savings goal withdrawal transfer'
    ) RETURNING id INTO transfer_id;
  END IF;

  INSERT INTO public.savings_transactions (
    user_id, savings_goal_id, amount, date, notes, account_id,
    from_account_id, destination_account_id, account_transfer_id
  ) VALUES (
    owner_id, goal_id, -withdrawal_amount, withdrawal_date,
    COALESCE(NULLIF(btrim(withdrawal_notes), ''), 'Withdrawal to account'),
    destination_account_id, goal_kept_account, destination_account_id, transfer_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.add_savings_money_idempotent(UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_savings_money_idempotent(UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.assign_existing_savings_idempotent(UUID, UUID, NUMERIC, DATE, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_existing_savings_idempotent(UUID, UUID, NUMERIC, DATE, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.withdraw_from_savings_goal(UUID, NUMERIC, DATE, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_savings_goal(UUID, NUMERIC, DATE, TEXT, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
