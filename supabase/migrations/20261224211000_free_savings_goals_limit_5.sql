-- Free savings goals limit: 3 -> 5 active goals.
-- Standard (15) and Premium (unlimited) are unchanged.

INSERT INTO public.subscription_plan_features
  (plan, feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited)
VALUES
  ('free', 'savings-goals', true, true, 'active', NULL, 5, false)
ON CONFLICT (plan, feature_key) DO UPDATE SET
  is_included = EXCLUDED.is_included,
  is_enabled = EXCLUDED.is_enabled,
  counting_method = EXCLUDED.counting_method,
  monthly_limit = EXCLUDED.monthly_limit,
  record_limit = EXCLUDED.record_limit,
  is_unlimited = EXCLUDED.is_unlimited;

-- A grandfather override created under the old limit (e.g. a Free user
-- kept at 4 goals) must not cap anyone below the new Free limit of 5:
-- drop those rows so the catalog limit applies. Overrides above 5
-- (users grandfathered with more goals) and owner unlimited overrides
-- are kept untouched.
DO $$
BEGIN
  IF to_regclass('public.user_feature_overrides') IS NOT NULL
     AND to_regclass('public.user_subscriptions') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'user_feature_overrides'
         AND column_name = 'is_grandfathered'
     ) THEN
    DELETE FROM public.user_feature_overrides AS o
    WHERE o.feature_key = 'savings-goals'
      AND o.is_grandfathered
      AND NOT COALESCE(o.is_unlimited, false)
      AND o.record_limit IS NOT NULL
      AND o.record_limit <= 5
      AND COALESCE(
            (SELECT s.plan FROM public.user_subscriptions AS s WHERE s.user_id = o.user_id),
            'free'
          ) = 'free';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
