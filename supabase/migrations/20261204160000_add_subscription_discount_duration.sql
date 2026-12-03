ALTER TABLE public.subscription_plan_prices
  ADD COLUMN IF NOT EXISTS discount_duration_days INTEGER NOT NULL DEFAULT 90
    CHECK (discount_duration_days BETWEEN 1 AND 3650);

COMMENT ON COLUMN public.subscription_plan_prices.discount_duration_days IS
  'Introductory discount duration in days for new Premium subscriptions; does not activate billing.';

NOTIFY pgrst, 'reload schema';
