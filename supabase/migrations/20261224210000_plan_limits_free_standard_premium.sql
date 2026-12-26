-- Plan limits only (payment connection comes later).
--
-- Free explores every feature with small limits; Standard raises them and
-- removes ads; Premium is unlimited except a higher AI token cap.
--   Free:     3 accounts, 3 goals, 10 investments, 5 recurring, ads,
--             50,000 AI tokens/month
--   Standard: Rs.49/month, 10 accounts, 15 goals, 50 investments,
--             unlimited recurring, no ads, Drive backup + email auto-add,
--             100,000 AI tokens/month
--   Premium:  Rs.119/3 months, unlimited records, no ads,
--             500,000 AI tokens/month
-- Basic expense/income entry stays unlimited on every plan.
--
-- Existing users (signed up before this change) are grandfathered: if they
-- already have more accounts/goals/investments/recurring rules than their
-- plan allows, a per-user override keeps exactly what they have usable
-- (nothing locks or disappears); adding beyond that count waits for a
-- higher plan. The override is cleared automatically if their plan
-- changes, so it can never cap a later upgrade. Admin/owner accounts get
-- unlimited overrides for every feature.

-- 1. Catalog: make sure every built feature exists and reads as available.
INSERT INTO public.subscription_features
  (feature_key, name, description, category, availability, sort_order)
VALUES
  ('email-auto-add', 'Email auto-add', 'Bank emails become entries after your approval.', 'Automation', 'available', 145),
  ('lend-borrow', 'Lend & Borrow', 'Track money lent to and borrowed from people.', 'Everyday finance', 'available', 146),
  ('no-ads', 'No ads', 'Use Xpenzy without sponsored banners.', 'Membership', 'available', 147)
ON CONFLICT (feature_key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  availability = 'available',
  is_active = true;

UPDATE public.subscription_features
SET availability = 'available'
WHERE feature_key IN ('ai-insights', 'recurring-transactions');

-- 2. Prices stay as already configured; restate them so plan page, admin
--    and database cannot drift apart.
INSERT INTO public.subscription_plan_prices (plan, monthly_price_inr, billing_period_months)
VALUES ('standard', 49, 1), ('premium', 119, 3)
ON CONFLICT (plan) DO UPDATE SET
  monthly_price_inr = EXCLUDED.monthly_price_inr,
  billing_period_months = EXCLUDED.billing_period_months,
  updated_at = now();

-- 3. Every feature included on every plan by default (Free explores all),
--    then the limited features below override their rows. "No ads" is the
--    one paid-only row: Free sees sponsored banners.
INSERT INTO public.subscription_plan_features
  (plan, feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited)
SELECT p.plan, f.feature_key, true, true, 'none', NULL, NULL, true
FROM (VALUES ('free'), ('standard'), ('premium')) AS p(plan)
CROSS JOIN public.subscription_features AS f
ON CONFLICT (plan, feature_key) DO UPDATE SET
  is_included = true,
  is_enabled = true,
  counting_method = 'none',
  monthly_limit = NULL,
  record_limit = NULL,
  is_unlimited = true;

INSERT INTO public.subscription_plan_features
  (plan, feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited)
VALUES
  ('free',     'account-tracking',       true, true, 'active',  NULL,   3, false),
  ('standard', 'account-tracking',       true, true, 'active',  NULL,  10, false),
  ('premium',  'account-tracking',       true, true, 'active',  NULL, NULL, true),
  ('free',     'savings-goals',          true, true, 'active',  NULL,   3, false),
  ('standard', 'savings-goals',          true, true, 'active',  NULL,  15, false),
  ('premium',  'savings-goals',          true, true, 'active',  NULL, NULL, true),
  ('free',     'investment-tracking',    true, true, 'active',  NULL,  10, false),
  ('standard', 'investment-tracking',    true, true, 'active',  NULL,  50, false),
  ('premium',  'investment-tracking',    true, true, 'active',  NULL, NULL, true),
  ('free',     'recurring-transactions', true, true, 'active',  NULL,   5, false),
  ('standard', 'recurring-transactions', true, true, 'active',  NULL, NULL, true),
  ('premium',  'recurring-transactions', true, true, 'active',  NULL, NULL, true),
  ('free',     'ai-insights',            true, true, 'monthly', 50000, NULL, false),
  ('standard', 'ai-insights',            true, true, 'monthly', 100000, NULL, false),
  ('premium',  'ai-insights',            true, true, 'monthly', 500000, NULL, false),
  ('free',     'no-ads',                 false, false, 'none',  NULL, NULL, false),
  ('standard', 'no-ads',                 true, true, 'none',   NULL, NULL, true),
  ('premium',  'no-ads',                 true, true, 'none',   NULL, NULL, true)
ON CONFLICT (plan, feature_key) DO UPDATE SET
  is_included = EXCLUDED.is_included,
  is_enabled = EXCLUDED.is_enabled,
  counting_method = EXCLUDED.counting_method,
  monthly_limit = EXCLUDED.monthly_limit,
  record_limit = EXCLUDED.record_limit,
  is_unlimited = EXCLUDED.is_unlimited;

-- Ads: sponsored banners for Free only (existing ad system switch).
DO $$
BEGIN
  IF to_regclass('public.ad_settings') IS NOT NULL THEN
    UPDATE public.ad_settings SET free_only = true WHERE id = 1;
  END IF;
END $$;

-- 4. Grandfather existing users + owner unlimited.
ALTER TABLE public.user_feature_overrides
  ADD COLUMN IF NOT EXISTS is_grandfathered BOOLEAN NOT NULL DEFAULT false;

DO $$
DECLARE
  cutoff CONSTANT TIMESTAMPTZ := '2026-12-24 19:59:00+05:30';
  spec RECORD;
  sql TEXT;
BEGIN
  -- Record-count grandfathering, only where the user is already over the
  -- limit of the plan they are on today. Guarded per table so a missing
  -- optional table can never fail the whole migration.
  FOR spec IN
    SELECT * FROM (VALUES
      ('account-tracking',       'financial_accounts',      'is_active'),
      ('savings-goals',          'savings_goals',           'status = ''active'''),
      ('investment-tracking',    'investment_entries',      'true'),
      ('recurring-transactions', 'recurring_expense_rules', 'is_active')
    ) AS t(feature_key, table_name, active_filter)
  LOOP
    IF to_regclass('public.' || spec.table_name) IS NULL THEN
      CONTINUE;
    END IF;
    sql := format($q$
      INSERT INTO public.user_feature_overrides
        (user_id, feature_key, is_enabled, monthly_limit, record_limit, is_unlimited, is_grandfathered)
      SELECT u.id, %L, true, NULL, counts.used, false, true
      FROM auth.users AS u
      JOIN LATERAL (
        SELECT count(*)::INTEGER AS used
        FROM public.%I AS r
        WHERE r.user_id = u.id AND (%s)
      ) AS counts ON true
      LEFT JOIN public.user_subscriptions AS s ON s.user_id = u.id
      JOIN public.subscription_plan_features AS p
        ON p.plan = COALESCE(s.plan, 'free') AND p.feature_key = %L
      WHERE u.created_at <= %L::timestamptz
        AND NOT p.is_unlimited
        AND p.record_limit IS NOT NULL
        AND counts.used > p.record_limit
      ON CONFLICT (user_id, feature_key) DO NOTHING
    $q$, spec.feature_key, spec.table_name, spec.active_filter, spec.feature_key, cutoff);
    EXECUTE sql;
  END LOOP;

  -- Owner/admin: unlimited every feature (AI included).
  IF to_regclass('public.admin_users') IS NOT NULL THEN
    INSERT INTO public.user_feature_overrides
      (user_id, feature_key, is_enabled, monthly_limit, record_limit, is_unlimited, is_grandfathered)
    SELECT a.user_id, f.feature_key, true, NULL, NULL, true, false
    FROM public.admin_users AS a
    CROSS JOIN public.subscription_features AS f
    ON CONFLICT (user_id, feature_key) DO UPDATE SET
      is_enabled = true,
      monthly_limit = NULL,
      record_limit = NULL,
      is_unlimited = true,
      is_grandfathered = false,
      updated_at = now();
  END IF;
END $$;

-- A grandfather override must never cap a later upgrade: clear it when the
-- user's plan changes (the new plan's own limit then applies).
CREATE OR REPLACE FUNCTION public.clear_grandfathered_overrides_on_plan_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.plan IS DISTINCT FROM OLD.plan THEN
    DELETE FROM public.user_feature_overrides
    WHERE user_id = NEW.user_id AND is_grandfathered;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clear_grandfathered_overrides ON public.user_subscriptions;
CREATE TRIGGER clear_grandfathered_overrides
  AFTER UPDATE OF plan ON public.user_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.clear_grandfathered_overrides_on_plan_change();

REVOKE ALL ON FUNCTION public.clear_grandfathered_overrides_on_plan_change() FROM PUBLIC;

-- 5. Enforce account / recurring record limits server-side (goals and
--    investments already have their own triggers; expense/income are
--    unlimited now, so their monthly trigger simply never fires).
CREATE OR REPLACE FUNCTION public.enforce_record_feature_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  feature_key_value TEXT;
  current_plan TEXT;
  feature_enabled BOOLEAN;
  configured_limit INTEGER;
  used_count INTEGER;
BEGIN
  feature_key_value := CASE TG_TABLE_NAME
    WHEN 'financial_accounts' THEN 'account-tracking'
    WHEN 'recurring_expense_rules' THEN 'recurring-transactions'
    ELSE NULL
  END;
  IF feature_key_value IS NULL OR NOT COALESCE(NEW.is_active, true) THEN
    RETURN NEW;
  END IF;
  -- Only a new active record (insert, or reactivating) takes a slot.
  IF TG_OP = 'UPDATE' AND COALESCE(OLD.is_active, true) THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':' || feature_key_value, 0));

  SELECT COALESCE(s.plan, 'free') INTO current_plan
  FROM (SELECT 1) AS seed
  LEFT JOIN public.user_subscriptions AS s ON s.user_id = NEW.user_id;

  SELECT
    COALESCE(o.is_enabled, p.is_enabled, p.is_included, false),
    CASE WHEN COALESCE(o.is_unlimited, p.is_unlimited, false) THEN NULL
         ELSE COALESCE(o.record_limit, p.record_limit) END
  INTO feature_enabled, configured_limit
  FROM public.subscription_plan_features AS p
  LEFT JOIN public.user_feature_overrides AS o
    ON o.user_id = NEW.user_id AND o.feature_key = p.feature_key
  WHERE p.plan = current_plan AND p.feature_key = feature_key_value;

  IF NOT FOUND OR configured_limit IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT COALESCE(feature_enabled, false) THEN
    configured_limit := 0;
  END IF;

  IF TG_TABLE_NAME = 'financial_accounts' THEN
    SELECT count(*)::INTEGER INTO used_count
    FROM public.financial_accounts
    WHERE user_id = NEW.user_id AND is_active;
  ELSE
    SELECT count(*)::INTEGER INTO used_count
    FROM public.recurring_expense_rules
    WHERE user_id = NEW.user_id AND is_active;
  END IF;

  IF used_count >= configured_limit THEN
    RAISE EXCEPTION '% limit reached (% records). Your current % stay safe; a higher plan allows more.',
      CASE WHEN feature_key_value = 'account-tracking' THEN 'Account' ELSE 'Recurring' END,
      configured_limit,
      CASE WHEN feature_key_value = 'account-tracking' THEN 'accounts' ELSE 'recurring rules' END
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_record_feature_limit() FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.financial_accounts') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS enforce_account_record_limit ON public.financial_accounts;
    CREATE TRIGGER enforce_account_record_limit
      BEFORE INSERT OR UPDATE OF is_active ON public.financial_accounts
      FOR EACH ROW EXECUTE FUNCTION public.enforce_record_feature_limit();
  END IF;
  IF to_regclass('public.recurring_expense_rules') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS enforce_recurring_record_limit ON public.recurring_expense_rules;
    CREATE TRIGGER enforce_recurring_record_limit
      BEFORE INSERT OR UPDATE OF is_active ON public.recurring_expense_rules
      FOR EACH ROW EXECUTE FUNCTION public.enforce_record_feature_limit();
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
