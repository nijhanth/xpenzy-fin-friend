ALTER TABLE public.subscription_plan_prices
  ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0
    CHECK (discount_percent >= 0 AND discount_percent <= 100);

COMMENT ON COLUMN public.subscription_plan_prices.discount_percent IS
  'Public promotional discount percentage for monthly INR plan display; does not activate billing.';

NOTIFY pgrst, 'reload schema';
