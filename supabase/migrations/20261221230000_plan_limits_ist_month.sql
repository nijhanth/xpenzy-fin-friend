-- Batch 4 (Upgrade/plans/limits): monthly plan limits count the IST
-- calendar month, not the UTC month. An expense/income created at
-- 12:30am IST on the 1st counts in the new month (it is still the
-- previous month in UTC). Paid plans are not open yet, so the error
-- copy no longer promises an upgrade. Plan prices, limits and AI
-- token values are NOT touched by this migration (they are managed
-- manually; AI token Unlimited is testing-only and stays as-is).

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
  -- Start/end instants of the current Asia/Kolkata calendar month.
  month_start TIMESTAMPTZ :=
    date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  month_end TIMESTAMPTZ :=
    (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 month')
      AT TIME ZONE 'Asia/Kolkata';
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
    WHERE user_id = NEW.user_id
      AND created_at >= month_start AND created_at < month_end;
  ELSE
    SELECT count(*)::INTEGER INTO used_count
    FROM public.income_entries
    WHERE user_id = NEW.user_id
      AND created_at >= month_start AND created_at < month_end;
  END IF;

  IF used_count >= configured_limit THEN
    RAISE EXCEPTION 'Monthly % limit reached (% records). Paid plans are not open yet — wait until the 1st of next month (IST).', feature_key_value, configured_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_monthly_feature_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_monthly_feature_limit() TO authenticated;

NOTIFY pgrst, 'reload schema';
