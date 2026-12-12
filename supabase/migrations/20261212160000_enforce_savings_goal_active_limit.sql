CREATE OR REPLACE FUNCTION public.enforce_savings_goal_active_limit()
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
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status IS DISTINCT FROM 'active' OR OLD.status = 'active' THEN
      RETURN NEW;
    END IF;
  ELSIF NEW.status IS DISTINCT FROM 'active' THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':savings-goals', 0));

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
    AND p.feature_key = 'savings-goals';

  IF NOT COALESCE(feature_enabled, false) THEN
    RAISE EXCEPTION 'Active savings goals limit reached (0 records). Savings goals are disabled for this plan.'
      USING ERRCODE = 'P0001';
  END IF;

  IF feature_counting_method IS DISTINCT FROM 'active' OR configured_limit IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT count(*)::INTEGER INTO used_count
  FROM public.savings_goals
  WHERE user_id = NEW.user_id AND status = 'active';

  IF used_count >= configured_limit THEN
    RAISE EXCEPTION 'Active savings goals limit reached (% records). Close an active savings goal or upgrade your plan.', configured_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_feature_overrides'
      AND policyname = 'Users can read their own feature overrides'
  ) THEN
    CREATE POLICY "Users can read their own feature overrides"
      ON public.user_feature_overrides FOR SELECT TO authenticated
      USING (auth.uid() = user_id);
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS enforce_savings_goal_active_limit_insert ON public.savings_goals;
CREATE TRIGGER enforce_savings_goal_active_limit_insert
  BEFORE INSERT ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.enforce_savings_goal_active_limit();

DROP TRIGGER IF EXISTS enforce_savings_goal_active_limit_restore ON public.savings_goals;
CREATE TRIGGER enforce_savings_goal_active_limit_restore
  BEFORE UPDATE OF status ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.enforce_savings_goal_active_limit();

REVOKE ALL ON FUNCTION public.enforce_savings_goal_active_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_savings_goal_active_limit() TO authenticated;

NOTIFY pgrst, 'reload schema';
