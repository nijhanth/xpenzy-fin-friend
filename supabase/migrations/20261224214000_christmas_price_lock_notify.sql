-- Christmas & New Year price lock for "Notify me".
--
-- Paid plans are not open yet, but the Christmas banner promises 40% off
-- till 1 Jan 2027. A user who taps Notify me before the deadline gets the
-- offer price locked on the server for their account: Standard Rs.29
-- (regular Rs.49/month) and Premium Rs.71 (regular Rs.119/3 months) for
-- their first paid payment when payments open, even after 1 Jan.
-- Renewal is always the regular price. No payment is connected here.
--
-- The claim is server-timestamped and idempotent: one row per user per
-- offer, repeat taps return the same locked row and never move locked_at.

CREATE TABLE IF NOT EXISTS public.paid_plan_interests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  offer_key TEXT NOT NULL DEFAULT 'christmas-new-year-2026',
  festival_offer_id UUID REFERENCES public.festival_offers(id) ON DELETE SET NULL,
  offer_name TEXT NOT NULL DEFAULT 'Christmas & New Year',
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 40
    CHECK (discount_percent >= 0 AND discount_percent <= 90),
  standard_price_inr NUMERIC(10,2) NOT NULL DEFAULT 29 CHECK (standard_price_inr >= 0),
  premium_price_inr NUMERIC(10,2) NOT NULL DEFAULT 71 CHECK (premium_price_inr >= 0),
  standard_regular_price_inr NUMERIC(10,2) NOT NULL DEFAULT 49 CHECK (standard_regular_price_inr >= 0),
  premium_regular_price_inr NUMERIC(10,2) NOT NULL DEFAULT 119 CHECK (premium_regular_price_inr >= 0),
  status TEXT NOT NULL DEFAULT 'locked'
    CHECK (status IN ('locked', 'redeemed', 'cancelled')),
  locked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  redeemed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT paid_plan_interests_user_offer_unique UNIQUE (user_id, offer_key)
);

ALTER TABLE public.paid_plan_interests ENABLE ROW LEVEL SECURITY;

-- A signed-in user can read only their own lock. Writes go through the
-- claim RPC below (server timestamps + fixed prices), never direct inserts,
-- so a client cannot backdate a lock or invent a lower price.
DROP POLICY IF EXISTS "paid_plan_interests_read_own" ON public.paid_plan_interests;
CREATE POLICY "paid_plan_interests_read_own" ON public.paid_plan_interests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Admins see the full list/count (who locked the Christmas price).
DROP POLICY IF EXISTS "paid_plan_interests_admin_all" ON public.paid_plan_interests;
CREATE POLICY "paid_plan_interests_admin_all" ON public.paid_plan_interests
  FOR ALL TO authenticated
  USING (COALESCE(public.is_admin(), false))
  WITH CHECK (COALESCE(public.is_admin(), false));

CREATE INDEX IF NOT EXISTS paid_plan_interests_offer_idx
  ON public.paid_plan_interests (offer_key, locked_at DESC);
CREATE INDEX IF NOT EXISTS paid_plan_interests_user_idx
  ON public.paid_plan_interests (user_id);

-- Claim (or re-read) the Christmas price lock for the signed-in user.
-- Idempotent: the first tap before the deadline creates the row; every
-- later tap returns the same row unchanged. After the deadline an
-- existing lock is still returned, but no new lock can be created.
CREATE OR REPLACE FUNCTION public.claim_christmas_price_lock()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_deadline TIMESTAMPTZ :=
    (timestamp '2027-01-01 23:59:59' AT TIME ZONE 'Asia/Kolkata');
  v_offer public.festival_offers%ROWTYPE;
  v_row public.paid_plan_interests%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to lock the Christmas price'
      USING ERRCODE = '42501';
  END IF;

  -- Already locked: return the original row, even after the deadline.
  SELECT * INTO v_row
  FROM public.paid_plan_interests
  WHERE user_id = v_user_id
    AND offer_key = 'christmas-new-year-2026';
  IF FOUND THEN
    RETURN to_jsonb(v_row);
  END IF;

  IF now() > v_deadline THEN
    RAISE EXCEPTION 'The Christmas price lock closed on 1 Jan 2027'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_offer
  FROM public.festival_offers
  WHERE festival_key = 'christmas-new-year'
    AND festival_date = DATE '2026-12-25'
  ORDER BY created_at DESC
  LIMIT 1;

  INSERT INTO public.paid_plan_interests (
    user_id, email, offer_key, festival_offer_id, offer_name,
    discount_percent, standard_price_inr, premium_price_inr,
    standard_regular_price_inr, premium_regular_price_inr, status
  )
  SELECT
    v_user_id,
    u.email,
    'christmas-new-year-2026',
    v_offer.id,
    'Christmas & New Year',
    40,
    29,
    71,
    49,
    119,
    'locked'
  FROM auth.users AS u
  WHERE u.id = v_user_id
  ON CONFLICT (user_id, offer_key) DO NOTHING
  RETURNING * INTO v_row;

  -- Concurrent double-tap: the other insert won; return that row.
  IF v_row.id IS NULL THEN
    SELECT * INTO v_row
    FROM public.paid_plan_interests
    WHERE user_id = v_user_id
      AND offer_key = 'christmas-new-year-2026';
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_christmas_price_lock() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_christmas_price_lock() TO authenticated;

-- Banner copy: say plainly that Notify me locks the price, because
-- payment itself opens later. Only replaces the previous exact text,
-- so an admin-edited banner is never overwritten on re-run.
UPDATE public.festival_offers
SET banner_text =
      'Tap Notify me before 1 Jan to lock ₹29 / ₹71 — pay when payments open',
    updated_at = now()
WHERE festival_key = 'christmas-new-year'
  AND festival_date = DATE '2026-12-25'
  AND banner_text =
      'Christmas & New Year offer — 40% off Standard & Premium till 1 Jan';

NOTIFY pgrst, 'reload schema';
