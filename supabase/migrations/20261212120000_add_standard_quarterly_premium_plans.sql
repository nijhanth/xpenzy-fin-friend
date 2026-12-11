-- Add Standard monthly and Premium quarterly tiers while retaining all existing
-- Free feature limits and Premium feature assignments.
ALTER TABLE public.subscription_plan_features
  DROP CONSTRAINT IF EXISTS subscription_plan_features_plan_check;
ALTER TABLE public.subscription_plan_features
  ADD CONSTRAINT subscription_plan_features_plan_check
    CHECK (plan IN ('free', 'standard', 'premium'));

ALTER TABLE public.subscription_plan_prices
  DROP CONSTRAINT IF EXISTS subscription_plan_prices_plan_check;
ALTER TABLE public.subscription_plan_prices
  ADD CONSTRAINT subscription_plan_prices_plan_check
    CHECK (plan IN ('free', 'standard', 'premium'));

ALTER TABLE public.subscription_plan_prices
  ADD COLUMN IF NOT EXISTS billing_period_months SMALLINT NOT NULL DEFAULT 1
    CHECK (billing_period_months IN (1, 3));

INSERT INTO public.subscription_plan_prices (plan, monthly_price_inr, billing_period_months)
VALUES ('standard', 49, 1)
ON CONFLICT (plan) DO UPDATE SET
  monthly_price_inr = EXCLUDED.monthly_price_inr,
  billing_period_months = EXCLUDED.billing_period_months,
  updated_at = now();

UPDATE public.subscription_plan_prices
SET monthly_price_inr = 119,
    billing_period_months = 3,
    updated_at = now()
WHERE plan = 'premium';

ALTER TABLE public.user_subscriptions
  DROP CONSTRAINT IF EXISTS user_subscriptions_plan_check;
ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT user_subscriptions_plan_check
    CHECK (plan IN ('free', 'standard', 'premium'));

ALTER TABLE public.user_subscriptions
  DROP CONSTRAINT IF EXISTS user_subscriptions_billing_interval_check;
ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT user_subscriptions_billing_interval_check
    CHECK (billing_interval IS NULL OR billing_interval IN ('monthly', 'quarterly'));

ALTER TABLE public.user_subscriptions
  DROP CONSTRAINT IF EXISTS user_subscriptions_plan_interval_check;

ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT user_subscriptions_plan_interval_check
    CHECK (
      (plan = 'free' AND billing_interval IS NULL)
      OR (plan = 'standard' AND billing_interval = 'monthly')
      OR (plan = 'premium' AND billing_interval IN ('monthly', 'quarterly'))
    );

COMMENT ON COLUMN public.subscription_plan_prices.billing_period_months IS
  'Number of months covered by one plan price (1 for monthly, 3 for quarterly).';

NOTIFY pgrst, 'reload schema';
