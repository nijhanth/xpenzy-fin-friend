CREATE OR REPLACE FUNCTION public.is_investment_manageable(target_investment_id UUID, target_user_id UUID)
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
  investment_created_at TIMESTAMPTZ;
  investment_position BIGINT;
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
  WHERE p.plan = COALESCE(current_plan, 'free')
    AND p.feature_key = 'investment-tracking';

  IF NOT FOUND THEN
    RETURN true;
  END IF;
  IF NOT COALESCE(feature_enabled, false) THEN
    RETURN false;
  END IF;
  IF feature_counting_method NOT IN ('active', 'total') OR configured_limit IS NULL THEN
    RETURN true;
  END IF;

  SELECT i.created_at INTO investment_created_at
  FROM public.investment_entries AS i
  WHERE i.id = target_investment_id AND i.user_id = target_user_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT count(*) + 1 INTO investment_position
  FROM public.investment_entries AS i
  WHERE i.user_id = target_user_id
    AND (COALESCE(i.created_at, '-infinity'::timestamptz), i.id)
      < (COALESCE(investment_created_at, '-infinity'::timestamptz), target_investment_id);

  RETURN investment_position <= configured_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_investment_active_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  current_plan TEXT;
  feature_enabled BOOLEAN;
  feature_counting_method TEXT;
  configured_limit INTEGER;
  used_count INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':investment-tracking', 0));

  SELECT COALESCE(s.plan, 'free') INTO current_plan
  FROM (SELECT 1) AS seed
  LEFT JOIN public.user_subscriptions AS s ON s.user_id = NEW.user_id;

  SELECT
    COALESCE(o.is_enabled, p.is_enabled, p.is_included, false),
    p.counting_method,
    CASE WHEN COALESCE(o.is_unlimited, p.is_unlimited, false) THEN NULL
         ELSE COALESCE(o.record_limit, p.record_limit) END
  INTO feature_enabled, feature_counting_method, configured_limit
  FROM public.subscription_plan_features AS p
  LEFT JOIN public.user_feature_overrides AS o
    ON o.user_id = NEW.user_id AND o.feature_key = p.feature_key
  WHERE p.plan = COALESCE(current_plan, 'free')
    AND p.feature_key = 'investment-tracking';

  IF NOT COALESCE(feature_enabled, false) THEN
    RAISE EXCEPTION 'Investment limit reached (0 records). Investments are disabled for this plan.'
      USING ERRCODE = 'P0001';
  END IF;

  IF feature_counting_method NOT IN ('active', 'total') OR configured_limit IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT count(*)::INTEGER INTO used_count
  FROM public.investment_entries
  WHERE user_id = NEW.user_id;

  IF used_count >= configured_limit THEN
    RAISE EXCEPTION 'Investment limit reached (% records). Upgrade to Premium to create more investments.', configured_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_restricted_investment_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF public.is_investment_manageable(OLD.id, OLD.user_id) THEN
    RETURN NEW;
  END IF;

  IF current_setting('xpenzy.investment_withdrawal', true) = OLD.id::text THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.type IS DISTINCT FROM OLD.type
      OR NEW.name IS DISTINCT FROM OLD.name
      OR NEW.initial_invested IS DISTINCT FROM OLD.initial_invested
      OR NEW.date IS DISTINCT FROM OLD.date
      OR NEW.custom_type IS DISTINCT FROM OLD.custom_type
      OR NEW.linked_note_id IS DISTINCT FROM OLD.linked_note_id
      OR (NEW.notes IS DISTINCT FROM OLD.notes
        AND (NEW.notes IS NULL OR position('REDEEMED: ' IN NEW.notes) = 0)) THEN
      RAISE EXCEPTION 'This investment is read-only on your current plan. Upgrade to Premium to manage it.'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF current_setting('xpenzy.investment_delete', true) = OLD.id::text THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.type IS DISTINCT FROM OLD.type
      OR NEW.name IS DISTINCT FROM OLD.name
      OR NEW.initial_invested IS DISTINCT FROM OLD.initial_invested
      OR NEW.date IS DISTINCT FROM OLD.date
      OR NEW.notes IS DISTINCT FROM OLD.notes
      OR NEW.custom_type IS DISTINCT FROM OLD.custom_type
      OR NEW.linked_note_id IS DISTINCT FROM OLD.linked_note_id THEN
      RAISE EXCEPTION 'This investment can only be deleted from its investment record.'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'This investment is read-only on your current plan. Upgrade to Premium to manage it.'
    USING ERRCODE = 'P0001';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_restricted_investment_transaction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('xpenzy.investment_delete', true) = OLD.investment_id::text THEN
      RETURN OLD;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.investment_entries AS i
      WHERE i.id = OLD.investment_id AND i.user_id = OLD.user_id
    ) THEN
      RETURN OLD;
    END IF;

    IF NOT public.is_investment_manageable(OLD.investment_id, OLD.user_id) THEN
      RAISE EXCEPTION 'Transaction history for a restricted investment is read-only.'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.investment_entries AS i
    WHERE i.id = NEW.investment_id AND i.user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Investment not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NOT public.is_investment_manageable(OLD.investment_id, OLD.user_id)
      OR NOT public.is_investment_manageable(NEW.investment_id, NEW.user_id) THEN
      RAISE EXCEPTION 'Transaction history for a restricted investment is read-only.'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT public.is_investment_manageable(NEW.investment_id, NEW.user_id)
    AND current_setting('xpenzy.investment_withdrawal', true) IS DISTINCT FROM NEW.investment_id::text THEN
    RAISE EXCEPTION 'This investment is read-only on your current plan. Upgrade to Premium to add money.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_restricted_investment_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_setting('xpenzy.investment_delete', true) IS DISTINCT FROM OLD.id::text THEN
    RAISE EXCEPTION 'Delete this investment through its investment record.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_from_investment(
  target_investment_id UUID,
  proceeds_amount NUMERIC,
  withdrawal_date DATE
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

  INSERT INTO public.investment_transactions (user_id, investment_id, amount, profit_loss, date, notes)
  VALUES (
    owner_id,
    target_investment_id,
    -invested_at_withdrawal,
    invested_at_withdrawal - current_at_withdrawal,
    withdrawal_date,
    'Manual redemption: proceeds=' || proceeds_amount::text || '; realized=' || realized_profit_loss::text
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

CREATE OR REPLACE FUNCTION public.delete_investment(target_investment_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  owner_id UUID := auth.uid();
BEGIN
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  PERFORM 1 FROM public.investment_entries AS i
  WHERE i.id = target_investment_id AND i.user_id = owner_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Investment not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('xpenzy.investment_delete', target_investment_id::text, true);
  DELETE FROM public.investment_transactions AS t
  WHERE t.investment_id = target_investment_id AND t.user_id = owner_id;
  DELETE FROM public.investment_entries AS i
  WHERE i.id = target_investment_id AND i.user_id = owner_id;
END;
$$;

DROP TRIGGER IF EXISTS enforce_investment_active_limit_insert ON public.investment_entries;
CREATE TRIGGER enforce_investment_active_limit_insert
  BEFORE INSERT ON public.investment_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_investment_active_limit();

DROP TRIGGER IF EXISTS guard_restricted_investment_update ON public.investment_entries;
CREATE TRIGGER guard_restricted_investment_update
  BEFORE UPDATE ON public.investment_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_restricted_investment_update();

DROP TRIGGER IF EXISTS guard_restricted_investment_delete ON public.investment_entries;
CREATE TRIGGER guard_restricted_investment_delete
  BEFORE DELETE ON public.investment_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_restricted_investment_delete();

DROP TRIGGER IF EXISTS guard_restricted_investment_transaction ON public.investment_transactions;
CREATE TRIGGER guard_restricted_investment_transaction
  BEFORE INSERT OR UPDATE OR DELETE ON public.investment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_restricted_investment_transaction();

REVOKE ALL ON FUNCTION public.is_investment_manageable(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_investment_active_limit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_restricted_investment_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_restricted_investment_transaction() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_restricted_investment_delete() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdraw_from_investment(UUID, NUMERIC, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_investment(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_from_investment(UUID, NUMERIC, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_investment(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
