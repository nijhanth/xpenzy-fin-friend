CREATE TABLE IF NOT EXISTS public.subscription_plan_prices (
  plan TEXT PRIMARY KEY CHECK (plan IN ('free', 'premium')),
  monthly_price_inr NUMERIC(10, 2)
    CHECK (monthly_price_inr IS NULL OR monthly_price_inr >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.subscription_plan_prices IS
  'Public monthly INR prices for plan display; this table does not activate billing.';

ALTER TABLE public.subscription_plan_prices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_plan_prices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_plan_prices TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.subscription_plan_prices TO authenticated;

CREATE POLICY "Anyone can read subscription plan prices"
  ON public.subscription_plan_prices
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Admins can add subscription plan prices"
  ON public.subscription_plan_prices
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can edit subscription plan prices"
  ON public.subscription_plan_prices
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

INSERT INTO public.subscription_plan_prices (plan, monthly_price_inr)
VALUES ('free', 0), ('premium', NULL)
ON CONFLICT (plan) DO NOTHING;

NOTIFY pgrst, 'reload schema';
