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
  ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS billing_interval TEXT,
  ADD COLUMN IF NOT EXISTS plan_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_paid_plan TEXT
    CHECK (last_paid_plan IS NULL OR last_paid_plan IN ('standard', 'premium')),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE public.user_subscriptions SET plan = 'free' WHERE plan IS NULL;
UPDATE public.user_subscriptions SET updated_at = now() WHERE updated_at IS NULL;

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

-- The live database already has payment_orders / payment_webhook_events
-- from an earlier attempt, with a different (smaller) schema -- e.g. no
-- created_at, which made the index creation below fail and rolled the
-- whole migration back. CREATE TABLE IF NOT EXISTS above is a no-op for
-- those tables, so add every column the app / edge functions use here.
-- Columns are added nullable (or with a safe default) and backfilled, so
-- existing rows are preserved; stricter constraints are attempted
-- afterwards and only kept when the existing data already satisfies
-- them (a WARNING is raised instead of failing the migration).
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS user_id UUID,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS plan TEXT,
  ADD COLUMN IF NOT EXISTS billing_months SMALLINT,
  ADD COLUMN IF NOT EXISTS amount_paise INTEGER,
  ADD COLUMN IF NOT EXISTS regular_amount_paise INTEGER,
  ADD COLUMN IF NOT EXISTS discount_source TEXT DEFAULT 'regular',
  ADD COLUMN IF NOT EXISTS festival_offer_id UUID,
  ADD COLUMN IF NOT EXISTS price_lock_id UUID,
  ADD COLUMN IF NOT EXISTS receipt TEXT,
  ADD COLUMN IF NOT EXISTS razorpay_order_id TEXT,
  ADD COLUMN IF NOT EXISTS razorpay_payment_id TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'created',
  ADD COLUMN IF NOT EXISTS payment_method TEXT,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS period_start TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS period_end TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

-- Preserve a legacy timestamp / amount column when the old table used a
-- different name. Amounts under 1000 are rupees (plans are Rs.29-119),
-- larger values are already paise, matching Razorpay's own amounts.
DO $$
DECLARE
  v_col TEXT;
BEGIN
  FOREACH v_col IN ARRAY ARRAY['inserted_at', 'ordered_at', 'payment_date',
                               'transaction_date', 'received_at']
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'payment_orders'
                 AND column_name = v_col) THEN
      BEGIN
        EXECUTE format(
          'UPDATE public.payment_orders SET created_at = %I::timestamptz '
          'WHERE created_at IS NULL AND %I IS NOT NULL', v_col, v_col);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'payment_orders created_at from % skipped: %', v_col, SQLERRM;
      END;
    END IF;
  END LOOP;
  FOREACH v_col IN ARRAY ARRAY['amount_inr', 'price_inr', 'amount_rupees']
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'payment_orders'
                 AND column_name = v_col) THEN
      BEGIN
        EXECUTE format(
          'UPDATE public.payment_orders '
          'SET amount_paise = COALESCE(amount_paise, round(%I * 100)::integer) '
          'WHERE %I IS NOT NULL', v_col, v_col);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'payment_orders amount_paise from % skipped: %', v_col, SQLERRM;
      END;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'payment_orders'
               AND column_name = 'amount') THEN
    BEGIN
      EXECUTE 'UPDATE public.payment_orders SET amount_paise = COALESCE(amount_paise, '
              'CASE WHEN amount >= 1000 THEN round(amount)::integer '
              'ELSE round(amount * 100)::integer END) WHERE amount IS NOT NULL';
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'payment_orders amount_paise from amount skipped: %', SQLERRM;
    END;
  END IF;
END $$;

-- Backfill / normalise legacy rows into the values the code expects.
UPDATE public.payment_orders
SET plan = lower(plan)
WHERE plan IS NOT NULL AND plan <> lower(plan);

UPDATE public.payment_orders
SET status = CASE lower(status)
      WHEN 'pending' THEN 'created'
      WHEN 'initiated' THEN 'created'
      WHEN 'processing' THEN 'created'
      WHEN 'success' THEN 'paid'
      WHEN 'successful' THEN 'paid'
      WHEN 'captured' THEN 'paid'
      WHEN 'completed' THEN 'paid'
      WHEN 'failure' THEN 'failed'
      WHEN 'error' THEN 'failed'
      WHEN 'refund' THEN 'refunded'
      ELSE lower(status)
    END
WHERE status IS NOT NULL;

UPDATE public.payment_orders
SET discount_source = 'regular'
WHERE discount_source IS NULL
   OR discount_source NOT IN ('regular', 'festival', 'price_lock');

UPDATE public.payment_orders
SET billing_months = COALESCE(billing_months,
                             CASE WHEN plan = 'premium' THEN 3 ELSE 1 END),
    amount_paise = COALESCE(amount_paise, regular_amount_paise),
    regular_amount_paise = COALESCE(regular_amount_paise, amount_paise),
    status = COALESCE(status, 'created'),
    created_at = COALESCE(created_at, updated_at, now()),
    updated_at = COALESCE(updated_at, created_at, now());

-- Defaults the insert paths rely on (create-order does not send status /
-- created_at / updated_at), set in a type-tolerant way for legacy columns.
DO $$
DECLARE
  v_type TEXT;
BEGIN
  SELECT data_type INTO v_type FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'payment_orders'
    AND column_name = 'id';
  BEGIN
    IF v_type = 'uuid' THEN
      UPDATE public.payment_orders SET id = gen_random_uuid() WHERE id IS NULL;
      ALTER TABLE public.payment_orders ALTER COLUMN id SET DEFAULT gen_random_uuid();
    ELSIF v_type IN ('text', 'character varying', 'character') THEN
      UPDATE public.payment_orders SET id = gen_random_uuid()::text WHERE id IS NULL;
      ALTER TABLE public.payment_orders ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders.id default not set: %', SQLERRM;
  END;

  BEGIN
    ALTER TABLE public.payment_orders ALTER COLUMN status SET DEFAULT 'created';
    ALTER TABLE public.payment_orders ALTER COLUMN discount_source SET DEFAULT 'regular';
    ALTER TABLE public.payment_orders ALTER COLUMN created_at SET DEFAULT now();
    ALTER TABLE public.payment_orders ALTER COLUMN updated_at SET DEFAULT now();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders defaults not set: %', SQLERRM;
  END;
END $$;

UPDATE public.payment_orders
SET receipt = 'legacy_' || id::text
WHERE receipt IS NULL AND id IS NOT NULL;

ALTER TABLE public.payment_orders
  ALTER COLUMN status SET NOT NULL,
  ALTER COLUMN discount_source SET NOT NULL,
  ALTER COLUMN created_at SET NOT NULL,
  ALTER COLUMN updated_at SET NOT NULL;

-- Columns the code legitimately leaves NULL on insert, plus any unknown
-- legacy NOT NULL column without a default, must not block new inserts.
-- (Dropping NOT NULL preserves existing data; primary-key columns are
-- left alone by Postgres and reported as a warning instead.)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT column_name, data_type, true AS drop_not_null
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payment_orders'
      AND is_nullable = 'NO' AND column_default IS NULL
      AND is_identity = 'NO' AND is_generated = 'NEVER'
      AND column_name IN ('email', 'festival_offer_id', 'price_lock_id',
                          'razorpay_order_id', 'razorpay_payment_id',
                          'payment_method', 'failure_reason', 'paid_at',
                          'period_start', 'period_end')
    UNION ALL
    SELECT column_name, data_type, false AS drop_not_null
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payment_orders'
      AND is_nullable = 'NO' AND column_default IS NULL
      AND is_identity = 'NO' AND is_generated = 'NEVER'
      AND column_name NOT IN ('id', 'user_id', 'email', 'plan',
                              'billing_months', 'amount_paise',
                              'regular_amount_paise', 'discount_source',
                              'festival_offer_id', 'price_lock_id', 'receipt',
                              'razorpay_order_id', 'razorpay_payment_id',
                              'status', 'payment_method', 'failure_reason',
                              'paid_at', 'period_start', 'period_end',
                              'created_at', 'updated_at')
  LOOP
    BEGIN
      IF r.drop_not_null THEN
        EXECUTE format('ALTER TABLE public.payment_orders ALTER COLUMN %I DROP NOT NULL',
                       r.column_name);
      ELSE
        -- Unknown legacy column: give it a type-appropriate default so
        -- canonical inserts (which never send it) still succeed.
        EXECUTE format('ALTER TABLE public.payment_orders ALTER COLUMN %I SET DEFAULT %s',
                       r.column_name,
                       CASE r.data_type
                         WHEN 'uuid' THEN 'gen_random_uuid()'
                         WHEN 'text' THEN 'gen_random_uuid()::text'
                         WHEN 'character varying' THEN 'gen_random_uuid()::text'
                         WHEN 'character' THEN 'gen_random_uuid()::text'
                         WHEN 'timestamp with time zone' THEN 'now()'
                         WHEN 'timestamp without time zone' THEN 'now()'
                         WHEN 'date' THEN 'CURRENT_DATE'
                         WHEN 'boolean' THEN 'false'
                         WHEN 'jsonb' THEN '''{}''::jsonb'
                         WHEN 'json' THEN '''{}''::json'
                         ELSE '0'
                       END);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      BEGIN
        EXECUTE format('ALTER TABLE public.payment_orders ALTER COLUMN %I DROP NOT NULL',
                       r.column_name);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'payment_orders.% NOT NULL kept: %', r.column_name, SQLERRM;
      END;
    END;
  END LOOP;
END $$;

-- Integrity the fresh-table definition has, added only when legacy data
-- already satisfies it (duplicates / orphans raise a WARNING, they do
-- not roll back the whole migration; activate_paid_plan() still guards
-- payment-id reuse in code).
DO $$
BEGIN
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS payment_orders_receipt_uidx
      ON public.payment_orders (receipt) WHERE receipt IS NOT NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders receipt unique index skipped: %', SQLERRM;
  END;
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS payment_orders_razorpay_order_uidx
      ON public.payment_orders (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders razorpay_order_id unique index skipped: %', SQLERRM;
  END;
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS payment_orders_razorpay_payment_uidx
      ON public.payment_orders (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders razorpay_payment_id unique index skipped: %', SQLERRM;
  END;
  BEGIN
    ALTER TABLE public.payment_orders
      ADD CONSTRAINT payment_orders_plan_check
      CHECK (plan IS NULL OR plan IN ('standard', 'premium'));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders plan check skipped: %', SQLERRM;
  END;
  BEGIN
    ALTER TABLE public.payment_orders
      ADD CONSTRAINT payment_orders_status_check
      CHECK (status IN ('created', 'paid', 'failed', 'refunded'));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders status check skipped: %', SQLERRM;
  END;
  BEGIN
    ALTER TABLE public.payment_orders
      ADD CONSTRAINT payment_orders_amount_check
      CHECK ((amount_paise IS NULL OR amount_paise > 0)
         AND (regular_amount_paise IS NULL OR regular_amount_paise > 0));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders amount check skipped: %', SQLERRM;
  END;
  BEGIN
    ALTER TABLE public.payment_orders
      ADD CONSTRAINT payment_orders_user_id_fk
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_orders user FK skipped: %', SQLERRM;
  END;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.payment_orders'::regclass
                   AND contype = 'p') THEN
    BEGIN
      ALTER TABLE public.payment_orders ADD PRIMARY KEY (id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'payment_orders primary key skipped: %', SQLERRM;
    END;
  END IF;
END $$;

ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;

-- Replace any policies the legacy table carried with exactly the two
-- below, so an old permissive policy cannot let clients write payments.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies
           WHERE schemaname = 'public' AND tablename = 'payment_orders'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.payment_orders', r.policyname);
  END LOOP;
END $$;

-- Users read only their own payment history. All writes happen in edge
-- functions with the service role, so a client cannot fake a payment.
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

-- Same legacy-table repair as payment_orders: add the columns the
-- webhook function inserts / deletes by, backfill, and make event_id
-- unique when existing data allows (that uniqueness is the dedupe).
ALTER TABLE public.payment_webhook_events
  ADD COLUMN IF NOT EXISTS event_id TEXT,
  ADD COLUMN IF NOT EXISTS event_type TEXT,
  ADD COLUMN IF NOT EXISTS razorpay_order_id TEXT,
  ADD COLUMN IF NOT EXISTS razorpay_payment_id TEXT,
  ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;

DO $$
DECLARE
  v_col TEXT;
BEGIN
  FOREACH v_col IN ARRAY ARRAY['received_at', 'inserted_at', 'event_at']
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = 'payment_webhook_events'
                 AND column_name = v_col) THEN
      BEGIN
        EXECUTE format(
          'UPDATE public.payment_webhook_events '
          'SET created_at = COALESCE(created_at, %I::timestamptz), '
          '    processed_at = COALESCE(processed_at, %I::timestamptz) '
          'WHERE %I IS NOT NULL', v_col, v_col, v_col);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'payment_webhook_events timestamps from % skipped: %', v_col, SQLERRM;
      END;
    END IF;
  END LOOP;
END $$;

UPDATE public.payment_webhook_events
SET event_type = COALESCE(event_type, 'unknown'),
    processed_at = COALESCE(processed_at, created_at, now()),
    created_at = COALESCE(created_at, processed_at, now());

DO $$
DECLARE
  r RECORD;
BEGIN
  BEGIN
    ALTER TABLE public.payment_webhook_events ALTER COLUMN processed_at SET DEFAULT now();
    ALTER TABLE public.payment_webhook_events ALTER COLUMN created_at SET DEFAULT now();
    ALTER TABLE public.payment_webhook_events ALTER COLUMN processed_at SET NOT NULL;
    ALTER TABLE public.payment_webhook_events ALTER COLUMN created_at SET NOT NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_webhook_events timestamp defaults not set: %', SQLERRM;
  END;

  -- Unknown legacy NOT NULL columns without defaults must not block the
  -- webhook dedupe insert (it only sends the four columns above).
  FOR r IN
    SELECT column_name, data_type, true AS drop_not_null
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payment_webhook_events'
      AND is_nullable = 'NO'
      AND column_name IN ('razorpay_order_id', 'razorpay_payment_id')
    UNION ALL
    SELECT column_name, data_type, false AS drop_not_null
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payment_webhook_events'
      AND is_nullable = 'NO' AND column_default IS NULL
      AND is_identity = 'NO' AND is_generated = 'NEVER'
      AND column_name NOT IN ('event_id', 'event_type', 'razorpay_order_id',
                              'razorpay_payment_id', 'processed_at',
                              'created_at')
  LOOP
    BEGIN
      IF r.drop_not_null THEN
        EXECUTE format('ALTER TABLE public.payment_webhook_events ALTER COLUMN %I DROP NOT NULL',
                       r.column_name);
      ELSE
        EXECUTE format('ALTER TABLE public.payment_webhook_events ALTER COLUMN %I SET DEFAULT %s',
                       r.column_name,
                       CASE r.data_type
                         WHEN 'uuid' THEN 'gen_random_uuid()'
                         WHEN 'text' THEN 'gen_random_uuid()::text'
                         WHEN 'character varying' THEN 'gen_random_uuid()::text'
                         WHEN 'character' THEN 'gen_random_uuid()::text'
                         WHEN 'timestamp with time zone' THEN 'now()'
                         WHEN 'timestamp without time zone' THEN 'now()'
                         WHEN 'date' THEN 'CURRENT_DATE'
                         WHEN 'boolean' THEN 'false'
                         WHEN 'jsonb' THEN '''{}''::jsonb'
                         WHEN 'json' THEN '''{}''::json'
                         ELSE '0'
                       END);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      BEGIN
        EXECUTE format('ALTER TABLE public.payment_webhook_events ALTER COLUMN %I DROP NOT NULL',
                       r.column_name);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'payment_webhook_events.% NOT NULL kept: %', r.column_name, SQLERRM;
      END;
    END;
  END LOOP;

  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS payment_webhook_events_event_uidx
      ON public.payment_webhook_events (event_id) WHERE event_id IS NOT NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'payment_webhook_events event_id unique index skipped: %', SQLERRM;
  END;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'public.payment_webhook_events'::regclass
                   AND contype = 'p') THEN
    BEGIN
      ALTER TABLE public.payment_webhook_events ADD PRIMARY KEY (event_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'payment_webhook_events primary key skipped: %', SQLERRM;
    END;
  END IF;

  -- Service-role only: drop any legacy policies.
  FOR r IN SELECT policyname FROM pg_policies
           WHERE schemaname = 'public' AND tablename = 'payment_webhook_events'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.payment_webhook_events', r.policyname);
  END LOOP;
END $$;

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
  WHERE id::text = p_order_id::text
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
    WHERE razorpay_payment_id = p_razorpay_payment_id AND id::text <> p_order_id::text
  ) THEN
    RAISE EXCEPTION 'Payment already used for another order' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.user_subscriptions (user_id)
  VALUES (v_order.user_id::uuid)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_sub
  FROM public.user_subscriptions
  WHERE user_id = v_order.user_id::uuid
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
  WHERE id::text = p_order_id::text;

  UPDATE public.user_subscriptions
  SET plan = v_order.plan,
      billing_interval = CASE WHEN v_order.billing_months = 3
                              THEN 'quarterly' ELSE 'monthly' END,
      plan_started_at = CASE WHEN v_base = now() THEN now()
                             ELSE COALESCE(plan_started_at, now()) END,
      plan_expires_at = v_end,
      last_paid_plan = v_order.plan,
      updated_at = now()
  WHERE user_id = v_order.user_id::uuid;

  -- The locked Christmas price is a first-payment price: redeem it.
  IF v_order.price_lock_id IS NOT NULL THEN
    UPDATE public.paid_plan_interests
    SET status = 'redeemed', redeemed_at = now(), updated_at = now()
    WHERE id = v_order.price_lock_id::uuid AND status = 'locked';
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
