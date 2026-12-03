CREATE TABLE IF NOT EXISTS public.subscription_features (
  feature_key TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Core',
  availability TEXT NOT NULL DEFAULT 'available'
    CHECK (availability IN ('available', 'coming_soon')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscription_plan_features (
  plan TEXT NOT NULL CHECK (plan IN ('free', 'premium')),
  feature_key TEXT NOT NULL REFERENCES public.subscription_features(feature_key) ON DELETE CASCADE,
  PRIMARY KEY (plan, feature_key)
);

COMMENT ON TABLE public.subscription_plan_features IS
  'Free assignments are included in both plans; Premium assignments are Premium-only additions.';

ALTER TABLE public.subscription_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plan_features ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_features FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_features TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.subscription_features TO authenticated;

REVOKE ALL ON TABLE public.subscription_plan_features FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_plan_features TO anon, authenticated;

DROP POLICY IF EXISTS "Anyone can read active subscription features" ON public.subscription_features;
CREATE POLICY "Anyone can read active subscription features"
  ON public.subscription_features
  FOR SELECT
  TO anon, authenticated
  USING (is_active);

DROP POLICY IF EXISTS "Admins can read all subscription features" ON public.subscription_features;
CREATE POLICY "Admins can read all subscription features"
  ON public.subscription_features
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can add subscription features" ON public.subscription_features;
CREATE POLICY "Admins can add subscription features"
  ON public.subscription_features
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can edit subscription features" ON public.subscription_features;
CREATE POLICY "Admins can edit subscription features"
  ON public.subscription_features
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Anyone can read active plan features" ON public.subscription_plan_features;
CREATE POLICY "Anyone can read active plan features"
  ON public.subscription_plan_features
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.subscription_features AS feature
      WHERE feature.feature_key = subscription_plan_features.feature_key
        AND feature.is_active
    )
  );

DROP POLICY IF EXISTS "Admins can read all plan features" ON public.subscription_plan_features;
CREATE POLICY "Admins can read all plan features"
  ON public.subscription_plan_features
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.admin_save_subscription_features(
  p_free_feature_keys TEXT[],
  p_premium_feature_keys TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT COALESCE(public.is_admin(), false) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(p_free_feature_keys, ARRAY[]::TEXT[])
     && COALESCE(p_premium_feature_keys, ARRAY[]::TEXT[]) THEN
    RAISE EXCEPTION 'A feature cannot be both shared and Premium-only'
      USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.subscription_plan_features;

  INSERT INTO public.subscription_plan_features (plan, feature_key)
  SELECT 'free', feature_key
  FROM unnest(COALESCE(p_free_feature_keys, ARRAY[]::TEXT[])) AS feature_key
  ON CONFLICT DO NOTHING;

  INSERT INTO public.subscription_plan_features (plan, feature_key)
  SELECT 'premium', feature_key
  FROM unnest(COALESCE(p_premium_feature_keys, ARRAY[]::TEXT[])) AS feature_key
  ON CONFLICT DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_subscription_features(TEXT[], TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_subscription_features(TEXT[], TEXT[]) TO authenticated;

INSERT INTO public.subscription_features
  (feature_key, name, description, category, availability, sort_order)
VALUES
  ('transaction-tracking', 'Income and expense tracking', 'Record and review income and expenses in one place.', 'Everyday finance', 'available', 10),
  ('dashboard-overview', 'Financial dashboard', 'See a clear overview of your financial activity.', 'Everyday finance', 'available', 20),
  ('budgets', 'Budgets', 'Create budgets and monitor spending against your plans.', 'Planning', 'available', 30),
  ('savings-goals', 'Savings goals', 'Set savings targets and track your progress.', 'Planning', 'available', 40),
  ('investment-tracking', 'Investment tracking', 'Record investments and follow their balances.', 'Planning', 'available', 50),
  ('account-tracking', 'Financial accounts', 'Manually track balances across your accounts.', 'Everyday finance', 'available', 60),
  ('calendar-reminders', 'Calendar and reminders', 'Keep track of important dates and financial reminders.', 'Everyday finance', 'available', 70),
  ('financial-notes', 'Financial notes', 'Keep useful notes alongside your financial planning.', 'Everyday finance', 'available', 80),
  ('basic-reports', 'Basic reports', 'Review standard summaries of your income and spending.', 'Insights', 'available', 90),
  ('security-privacy', 'Security and privacy controls', 'Manage your account security and privacy preferences.', 'Account', 'available', 100),
  ('advanced-analytics', 'Advanced analytics', 'Explore category trends and compare custom time periods.', 'Insights', 'coming_soon', 110),
  ('data-exports', 'CSV and PDF exports', 'Export reports for your personal records.', 'Insights', 'coming_soon', 120),
  ('recurring-transactions', 'Recurring transactions', 'Plan repeating income and expenses with helpful reminders.', 'Automation', 'coming_soon', 130),
  ('financial-forecasts', 'Savings and budget forecasts', 'See projected progress toward your savings goals and budgets.', 'Planning', 'coming_soon', 140),
  ('ai-insights', 'AI financial insights', 'Get helpful summaries and suggestions based on your activity.', 'Insights', 'coming_soon', 150)
ON CONFLICT (feature_key) DO NOTHING;

INSERT INTO public.subscription_plan_features (plan, feature_key)
SELECT 'free', feature_key
FROM public.subscription_features
WHERE feature_key IN (
  'transaction-tracking',
  'dashboard-overview',
  'budgets',
  'savings-goals',
  'investment-tracking',
  'account-tracking',
  'calendar-reminders',
  'financial-notes',
  'basic-reports',
  'security-privacy'
)
ON CONFLICT DO NOTHING;

INSERT INTO public.subscription_plan_features (plan, feature_key)
SELECT 'premium', feature_key
FROM public.subscription_features
WHERE feature_key IN (
  'advanced-analytics',
  'data-exports',
  'recurring-transactions',
  'financial-forecasts',
  'ai-insights'
)
ON CONFLICT DO NOTHING;

NOTIFY pgrst, 'reload schema';
