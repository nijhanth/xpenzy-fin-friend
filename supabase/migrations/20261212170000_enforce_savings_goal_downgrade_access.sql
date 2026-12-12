CREATE OR REPLACE FUNCTION public.is_savings_goal_manageable(target_goal_id UUID, target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  current_plan TEXT;
  feature_enabled BOOLEAN;
  feature_counting_method TEXT;
  configured_limit INTEGER;
  goal_created_at TIMESTAMPTZ;
  goal_status TEXT;
  goal_position BIGINT;
BEGIN
  SELECT COALESCE(s.plan, 'free') INTO current_plan
  FROM (SELECT 1) AS seed
  LEFT JOIN public.user_subscriptions AS s ON s.user_id = target_user_id;

  SELECT
    COALESCE(o.is_enabled, p.is_enabled, p.is_included, false),
    p.counting_method,
    CASE WHEN COALESCE(o.is_unlimited, p.is_unlimited, false) THEN NULL
         ELSE COALESCE(o.record_limit, p.record_limit) END
  INTO feature_enabled, feature_counting_method, configured_limit
  FROM public.subscription_plan_features AS p
  LEFT JOIN public.user_feature_overrides AS o
    ON o.user_id = target_user_id AND o.feature_key = p.feature_key
  WHERE p.plan = current_plan AND p.feature_key = 'savings-goals';

  IF NOT FOUND THEN
    RETURN true;
  END IF;
  IF NOT COALESCE(feature_enabled, false) THEN
    RETURN false;
  END IF;
  IF feature_counting_method IS DISTINCT FROM 'active' OR configured_limit IS NULL THEN
    RETURN true;
  END IF;

  SELECT g.created_at, g.status INTO goal_created_at, goal_status
  FROM public.savings_goals AS g
  WHERE g.id = target_goal_id AND g.user_id = target_user_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT count(*) + 1 INTO goal_position
  FROM public.savings_goals AS g
  WHERE g.user_id = target_user_id
    AND g.status = 'active'
    AND (COALESCE(g.created_at, '-infinity'::timestamptz), g.id)
      < (COALESCE(goal_created_at, '-infinity'::timestamptz), target_goal_id);

  -- Completed goals retain their existing history and can be restored when an
  -- active slot is available. The active-goal trigger checks the slot on restore.
  IF goal_status IS DISTINCT FROM 'active' THEN
    RETURN true;
  END IF;
  RETURN goal_position <= configured_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_restricted_savings_goal_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  expected_current NUMERIC;
  expected_used NUMERIC;
BEGIN
  IF public.is_savings_goal_manageable(OLD.id, OLD.user_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.name IS DISTINCT FROM OLD.name
    OR NEW.target IS DISTINCT FROM OLD.target
    OR NEW.date IS DISTINCT FROM OLD.date
    OR NEW.notes IS DISTINCT FROM OLD.notes
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.completed_date IS DISTINCT FROM OLD.completed_date THEN
    RAISE EXCEPTION 'This savings goal is read-only on your current plan. Upgrade to Premium to manage it.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NEW.current IS DISTINCT FROM OLD.current THEN
    SELECT COALESCE(sum(st.amount), 0) INTO expected_current
    FROM public.savings_transactions AS st WHERE st.savings_goal_id = OLD.id;
    IF NEW.current IS DISTINCT FROM expected_current THEN
      RAISE EXCEPTION 'The balance of a restricted savings goal can only change through a withdrawal.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF NEW.used_amount IS DISTINCT FROM OLD.used_amount THEN
    SELECT COALESCE(sum(e.amount), 0) INTO expected_used
    FROM public.expense_entries AS e WHERE e.goal_id = OLD.id;
    IF NEW.used_amount IS DISTINCT FROM expected_used THEN
      RAISE EXCEPTION 'The usage of a restricted savings goal is calculated from its expense history.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_restricted_savings_transaction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  deleting_goal_id TEXT := current_setting('xpenzy.savings_goal_delete', true);
  withdrawal_goal_id TEXT := current_setting('xpenzy.savings_goal_withdrawal', true);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.savings_goal_id::text = deleting_goal_id THEN
      RETURN OLD;
    END IF;
    IF NOT public.is_savings_goal_manageable(OLD.savings_goal_id, OLD.user_id) THEN
      RAISE EXCEPTION 'Transaction history for a restricted savings goal is read-only.'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NOT public.is_savings_goal_manageable(OLD.savings_goal_id, OLD.user_id)
      OR NOT public.is_savings_goal_manageable(NEW.savings_goal_id, NEW.user_id) THEN
      RAISE EXCEPTION 'Transaction history for a restricted savings goal is read-only.'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT public.is_savings_goal_manageable(NEW.savings_goal_id, NEW.user_id)
    AND NEW.amount > 0
    AND NEW.savings_goal_id::text IS DISTINCT FROM withdrawal_goal_id THEN
    RAISE EXCEPTION 'This savings goal is read-only on your current plan. Upgrade to Premium to add money.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_savings_goal_delete_for_history_cascade()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM set_config('xpenzy.savings_goal_delete', OLD.id::text, true);
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_restricted_goal_expense()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.goal_id IS NOT NULL
    AND NOT public.is_savings_goal_manageable(NEW.goal_id, NEW.user_id)
    AND (TG_OP = 'INSERT' OR NEW.goal_id IS DISTINCT FROM OLD.goal_id OR NEW.amount > OLD.amount) THEN
    RAISE EXCEPTION 'This savings goal is read-only on your current plan. Upgrade to Premium to manage it.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_from_savings_goal(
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
    INSERT INTO public.savings_transactions (user_id, savings_goal_id, amount, date, notes)
    VALUES (owner_id, goal_id, reconcile_amount, withdrawal_date,
      'Existing balance adjustment: reconcile recorded transactions before withdrawal');
  END IF;

  INSERT INTO public.savings_transactions (user_id, savings_goal_id, amount, date, notes)
  VALUES (owner_id, goal_id, -withdrawal_amount, withdrawal_date,
    COALESCE(NULLIF(btrim(withdrawal_notes), ''), 'Withdrawal to bank'));
END;
$$;

DROP TRIGGER IF EXISTS guard_restricted_savings_goal_update ON public.savings_goals;
CREATE TRIGGER guard_restricted_savings_goal_update
  BEFORE UPDATE ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.guard_restricted_savings_goal_update();

DROP TRIGGER IF EXISTS mark_savings_goal_delete_for_history_cascade ON public.savings_goals;
CREATE TRIGGER mark_savings_goal_delete_for_history_cascade
  BEFORE DELETE ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.mark_savings_goal_delete_for_history_cascade();

DROP TRIGGER IF EXISTS guard_restricted_savings_transaction ON public.savings_transactions;
CREATE TRIGGER guard_restricted_savings_transaction
  BEFORE INSERT OR UPDATE OR DELETE ON public.savings_transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_restricted_savings_transaction();

DROP TRIGGER IF EXISTS guard_restricted_goal_expense ON public.expense_entries;
CREATE TRIGGER guard_restricted_goal_expense
  BEFORE INSERT OR UPDATE OF goal_id, amount ON public.expense_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_restricted_goal_expense();

REVOKE ALL ON FUNCTION public.is_savings_goal_manageable(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_restricted_savings_goal_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_restricted_savings_transaction() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_savings_goal_delete_for_history_cascade() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_restricted_goal_expense() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdraw_from_savings_goal(UUID, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_from_savings_goal(UUID, NUMERIC, DATE, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
