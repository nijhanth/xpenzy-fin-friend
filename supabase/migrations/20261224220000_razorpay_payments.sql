-- Razorpay one-time payments for Standard (Rs.49/month) and Premium
-- (Rs.119/3 months). Manual renewal only -- NO autopay / subscriptions
-- API. A live festival offer (e.g. Christmas 40% -> Rs.29 / Rs.71) or a
-- locked Notify-me price (paid_plan_interests) is honoured for the first
-- payment; renewal is always the regular price unless a new festival
-- offer is live.
--
-- Flow: razorpay-create-order (server resolves the price, creates the
-- Razorpay order) -> Checkout -> razorpay-verify-payment (signature +
-- payment fetch) AND razorpay-webhook (payment.captured / order.paid)
-- both call activate_paid_plan(), which is idempotent: whichever arrives
-- first activates, the second is a no-op returning the same period.
--
-- user_subscriptions.plan stays the EFFECTIVE plan. plan_expires_at is
-- the paid-until instant; expire_due_subscriptions() (push cron, every
-- run) and refresh_my_subscription_expiry() (app, on Subscription open)
-- flip an expired paid plan back to Free. Data is never deleted.

ALTER TABLE public.user_subscriptions
  ADD COLUMN IF NOT EXISTS plan_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_paid_plan TEXT
    CHECK (last_paid_plan IS NULL OR last_paid_plan IN ('standard', 'premium')),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  plan TEXT NOT NULL CHECK (plan IN ('standard', 'premium')),
  billing_months SMALLINT NOT NULL CHECK (billing_months IN (1, 3)),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  regular_amount_paise INTEGER NOT NULL CHECK (regular_amount_paise > 0),
  -- How the amount was decided on the server. The client never sends a price.
  discount_source TEXT NOT NULL DEFAULT 'regular'
    CHECK (discount_source IN ('regular', 'festival', 'price_lock')),
  festival_offer_id UUID REFERENCES public.festival_offers(id) ON DELETE SET NULL,
  price_lock_id UUID REFERENCES public.paid_plan_interests(id) ON DELETE SET NULL,
  receipt TEXT NOT NULL UNIQUE,
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'paid', 'failed', 'refunded')),
  payment_method TEXT,
  failure_reason TEXT,
  paid_at TIMESTAMPTZ,
  period_start TIMESTAMPTZ,
  period_end TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;

-- Users read only their own payment history. All writes happen in edge
-- functions with the service role, so a client cannot fake a payment.
DROP POLICY IF EXISTS "payment_orders_read_own" ON public.payment_orders;
CREATE POLICY "payment_orders_read_own" ON public.payment_orders
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "payment_orders_admin_all" ON public.payment_orders;
CREATE POLICY "payment_orders_admin_all" ON public.payment_orders
  FOR ALL TO authenticated
  USING (COALESCE(public.is_admin(), false))
  WITH CHECK (COALESCE(public.is_admin(), false));

CREATE INDEX IF NOT EXISTS payment_orders_user_idx
  ON public.payment_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_orders_status_idx
  ON public.payment_orders (status, created_at DESC);

-- Webhook dedupe: Razorpay retries deliveries; one row per event id.
-- Only ids/type are stored, never the full payload (it carries contact
-- details we do not need).
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
-- No policies: service role only.

-- Activate (or extend) the paid plan for a paid order. Idempotent:
-- repeat calls (verify + webhook, webhook retries, double-tap) return
-- the original period and never extend twice.
-- Same-plan renewal before expiry extends from the current expiry;
-- upgrade / renewal after expiry starts now.
CREATE OR REPLACE FUNCTION public.activate_paid_plan(
  p_order_id UUID,
  p_razorpay_payment_id TEXT,
  p_payment_method TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_order public.payment_orders%ROWTYPE;
  v_sub public.user_subscriptions%ROWTYPE;
  v_base TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment order not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_order.status = 'paid' THEN
    RETURN jsonb_build_object(
      'already_paid', true,
      'plan', v_order.plan,
      'period_start', v_order.period_start,
      'period_end', v_order.period_end
    );
  END IF;
  IF v_order.status = 'refunded' THEN
    RAISE EXCEPTION 'This payment was refunded' USING ERRCODE = 'P0001';
  END IF;

  -- A payment id can activate exactly one order.
  IF EXISTS (
    SELECT 1 FROM public.payment_orders
    WHERE razorpay_payment_id = p_razorpay_payment_id AND id <> p_order_id
  ) THEN
    RAISE EXCEPTION 'Payment already used for another order' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.user_subscriptions (user_id)
  VALUES (v_order.user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_sub
  FROM public.user_subscriptions
  WHERE user_id = v_order.user_id
  FOR UPDATE;

  v_base := now();
  IF v_sub.plan = v_order.plan
     AND v_sub.plan_expires_at IS NOT NULL
     AND v_sub.plan_expires_at > now() THEN
    v_base := v_sub.plan_expires_at;  -- early renewal: no days lost
  END IF;
  v_end := v_base + (v_order.billing_months || ' months')::INTERVAL;

  UPDATE public.payment_orders
  SET status = 'paid',
      razorpay_payment_id = p_razorpay_payment_id,
      payment_method = COALESCE(p_payment_method, payment_method),
      failure_reason = NULL,
      paid_at = now(),
      period_start = v_base,
      period_end = v_end,
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.user_subscriptions
  SET plan = v_order.plan,
      billing_interval = CASE WHEN v_order.billing_months = 3
                              THEN 'quarterly' ELSE 'monthly' END,
      plan_started_at = CASE WHEN v_base = now() THEN now()
                             ELSE COALESCE(plan_started_at, now()) END,
      plan_expires_at = v_end,
      last_paid_plan = v_order.plan,
      updated_at = now()
  WHERE user_id = v_order.user_id;

  -- The locked Christmas price is a first-payment price: redeem it.
  IF v_order.price_lock_id IS NOT NULL THEN
    UPDATE public.paid_plan_interests
    SET status = 'redeemed', redeemed_at = now(), updated_at = now()
    WHERE id = v_order.price_lock_id AND status = 'locked';
  END IF;

  RETURN jsonb_build_object(
    'already_paid', false,
    'plan', v_order.plan,
    'period_start', v_base,
    'period_end', v_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public.activate_paid_plan(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_paid_plan(UUID, TEXT, TEXT) TO service_role;

-- Flip every expired paid plan back to Free (push cron calls this).
-- plan_expires_at is kept so the app can say "Premium expired on X".
CREATE OR REPLACE FUNCTION public.expire_due_subscriptions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.user_subscriptions
  SET plan = 'free', billing_interval = NULL, updated_at = now()
  WHERE plan <> 'free'
    AND plan_expires_at IS NOT NULL
    AND plan_expires_at <= now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_due_subscriptions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_due_subscriptions() TO service_role;

-- Same flip for the signed-in user only, so the Subscription page is
-- correct immediately even between cron runs.
CREATE OR REPLACE FUNCTION public.refresh_my_subscription_expiry()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_sub public.user_subscriptions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  UPDATE public.user_subscriptions
  SET plan = 'free', billing_interval = NULL, updated_at = now()
  WHERE user_id = auth.uid()
    AND plan <> 'free'
    AND plan_expires_at IS NOT NULL
    AND plan_expires_at <= now();
  SELECT * INTO v_sub FROM public.user_subscriptions WHERE user_id = auth.uid();
  RETURN jsonb_build_object(
    'plan', COALESCE(v_sub.plan, 'free'),
    'billing_interval', v_sub.billing_interval,
    'plan_started_at', v_sub.plan_started_at,
    'plan_expires_at', v_sub.plan_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_my_subscription_expiry() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_my_subscription_expiry() TO authenticated;

NOTIFY pgrst, 'reload schema';
