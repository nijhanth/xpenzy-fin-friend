ALTER TABLE public.subscription_plan_features
  ADD COLUMN IF NOT EXISTS monthly_limit INTEGER,
  ADD COLUMN IF NOT EXISTS record_limit INTEGER,
  ADD COLUMN IF NOT EXISTS counting_method TEXT NOT NULL DEFAULT 'none'
    CHECK (counting_method IN ('none', 'monthly', 'active', 'total')),
  ADD COLUMN IF NOT EXISTS is_unlimited BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN NOT NULL DEFAULT true;

INSERT INTO public.subscription_features (feature_key, name, description, category, availability, sort_order)
VALUES
  ('expenses', 'Expenses', 'Track monthly expense entries.', 'Everyday finance', 'available', 11),
  ('income', 'Income', 'Track monthly income entries.', 'Everyday finance', 'available', 12),
  ('subscription-tracker', 'Subscription Tracker', 'Track recurring service subscriptions.', 'Automation', 'available', 131)
ON CONFLICT (feature_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.user_feature_overrides (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL REFERENCES public.subscription_features(feature_key) ON DELETE CASCADE,
  is_enabled BOOLEAN,
  monthly_limit INTEGER CHECK (monthly_limit IS NULL OR monthly_limit >= 0),
  record_limit INTEGER CHECK (record_limit IS NULL OR record_limit >= 0),
  is_unlimited BOOLEAN,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, feature_key)
);

ALTER TABLE public.user_feature_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_feature_overrides FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_feature_overrides TO authenticated;
CREATE POLICY "Admins manage user feature overrides"
  ON public.user_feature_overrides FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

INSERT INTO public.subscription_plan_features
  (plan, feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited)
VALUES
  ('free','expenses',true,true,'monthly',100,NULL,false),
  ('premium','expenses',true,true,'monthly',NULL,NULL,true),
  ('free','income',true,true,'monthly',50,NULL,false),
  ('premium','income',true,true,'monthly',NULL,NULL,true),
  ('free','savings-goals',true,true,'active',NULL,2,false),
  ('premium','savings-goals',true,true,'active',NULL,NULL,true),
  ('free','investment-tracking',true,true,'active',NULL,2,false),
  ('premium','investment-tracking',true,true,'active',NULL,NULL,true),
  ('free','budgets',true,true,'active',NULL,2,false),
  ('premium','budgets',true,true,'active',NULL,NULL,true),
  ('free','financial-notes',true,true,'total',NULL,20,false),
  ('premium','financial-notes',true,true,'total',NULL,NULL,true),
  ('free','account-tracking',true,true,'active',NULL,2,false),
  ('premium','account-tracking',true,true,'active',NULL,NULL,true),
  ('free','recurring-transactions',false,false,'active',NULL,3,false),
  ('premium','recurring-transactions',true,true,'active',NULL,NULL,true),
  ('free','subscription-tracker',false,false,'none',NULL,NULL,false),
  ('premium','subscription-tracker',true,true,'none',NULL,NULL,true),
  ('free','calendar-reminders',true,true,'none',NULL,NULL,false),
  ('premium','calendar-reminders',true,true,'none',NULL,NULL,true),
  ('free','ai-insights',true,true,'monthly',10000,NULL,false),
  ('premium','ai-insights',true,true,'monthly',100000,NULL,false)
ON CONFLICT (plan, feature_key) DO UPDATE SET
  monthly_limit = EXCLUDED.monthly_limit,
  record_limit = EXCLUDED.record_limit,
  counting_method = EXCLUDED.counting_method,
  is_unlimited = EXCLUDED.is_unlimited,
  is_enabled = EXCLUDED.is_enabled;

NOTIFY pgrst, 'reload schema';

CREATE OR REPLACE FUNCTION public.enforce_monthly_feature_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  feature_key_value TEXT;
  current_plan TEXT;
  configured_limit INTEGER;
  used_count INTEGER;
  month_start TIMESTAMPTZ := date_trunc('month', now());
BEGIN
  feature_key_value := CASE TG_TABLE_NAME
    WHEN 'expense_entries' THEN 'expenses'
    WHEN 'income_entries' THEN 'income'
    ELSE NULL
  END;

  IF feature_key_value IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':' || feature_key_value, 0));

  SELECT COALESCE(s.plan, 'free') INTO current_plan
  FROM public.user_subscriptions AS s
  WHERE s.user_id = NEW.user_id;

  SELECT CASE WHEN COALESCE(o.is_unlimited, p.is_unlimited) THEN NULL
              ELSE COALESCE(o.monthly_limit, p.monthly_limit) END
    INTO configured_limit
  FROM public.subscription_plan_features AS p
  LEFT JOIN public.user_feature_overrides AS o
    ON o.user_id = NEW.user_id AND o.feature_key = p.feature_key
  WHERE p.plan = COALESCE(current_plan, 'free')
    AND p.feature_key = feature_key_value
    AND COALESCE(o.is_enabled, p.is_enabled)
    AND p.counting_method = 'monthly';

  IF configured_limit IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'expense_entries' THEN
    SELECT count(*)::INTEGER INTO used_count
    FROM public.expense_entries
    WHERE user_id = NEW.user_id AND created_at >= month_start;
  ELSE
    SELECT count(*)::INTEGER INTO used_count
    FROM public.income_entries
    WHERE user_id = NEW.user_id AND created_at >= month_start;
  END IF;

  IF used_count >= configured_limit THEN
    RAISE EXCEPTION 'Monthly % limit reached (% records). Upgrade your plan or wait until next month.', feature_key_value, configured_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_expense_monthly_limit ON public.expense_entries;
CREATE TRIGGER enforce_expense_monthly_limit
  BEFORE INSERT ON public.expense_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_monthly_feature_limit();

DROP TRIGGER IF EXISTS enforce_income_monthly_limit ON public.income_entries;
CREATE TRIGGER enforce_income_monthly_limit
  BEFORE INSERT ON public.income_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_monthly_feature_limit();

REVOKE ALL ON FUNCTION public.enforce_monthly_feature_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_monthly_feature_limit() TO authenticated;

NOTIFY pgrst, 'reload schema';
