
-- Sequential invoice numbers XPZ-YYYY-000001 (IST year) + idempotent
-- invoice email claim/sent tracking on payment_orders.
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS invoice_number TEXT,
  ADD COLUMN IF NOT EXISTS invoice_email_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS invoice_email_claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS invoice_email_error TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS payment_orders_invoice_number_uidx
  ON public.payment_orders (invoice_number) WHERE invoice_number IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.invoice_counters (
  year INTEGER PRIMARY KEY, last_number INTEGER NOT NULL DEFAULT 0);
ALTER TABLE public.invoice_counters ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.ensure_invoice_number(p_order_id UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth AS $$
DECLARE v public.payment_orders%ROWTYPE; v_year INTEGER; v_n INTEGER;
BEGIN
  SELECT * INTO v FROM public.payment_orders WHERE id::text=p_order_id::text FOR UPDATE;
  IF NOT FOUND OR v.status <> 'paid' THEN RAISE EXCEPTION 'Invoice is available after payment succeeds.'; END IF;
  IF auth.uid() IS NOT NULL AND v.user_id::text <> auth.uid()::text
     AND NOT COALESCE(public.is_admin(), false) THEN
    RAISE EXCEPTION 'Not your payment.' USING ERRCODE='42501';
  END IF;
  IF v.invoice_number IS NOT NULL THEN RETURN v.invoice_number; END IF;
  v_year := EXTRACT(YEAR FROM COALESCE(v.paid_at, now()) AT TIME ZONE 'Asia/Kolkata')::INTEGER;
  INSERT INTO public.invoice_counters(year,last_number) VALUES(v_year,1)
    ON CONFLICT(year) DO UPDATE SET last_number=public.invoice_counters.last_number+1
    RETURNING last_number INTO v_n;
  UPDATE public.payment_orders
    SET invoice_number='XPZ-'||v_year||'-'||LPAD(v_n::TEXT,6,'0'), updated_at=now()
    WHERE id::text=p_order_id::text
    RETURNING invoice_number INTO v.invoice_number;
  RETURN v.invoice_number;
END $$;
REVOKE ALL ON FUNCTION public.ensure_invoice_number(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_invoice_number(UUID) TO authenticated, service_role;

-- Backfill already-paid rows in paid order.
DO $$ DECLARE r RECORD; BEGIN
  FOR r IN SELECT id FROM public.payment_orders
           WHERE status='paid' AND invoice_number IS NULL
           ORDER BY COALESCE(paid_at,created_at), created_at LOOP
    PERFORM public.ensure_invoice_number(r.id::uuid);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.claim_invoice_email(p_order_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE v_count INTEGER;
BEGIN
  UPDATE public.payment_orders SET invoice_email_claimed_at=now(), invoice_email_error=NULL
   WHERE id::text=p_order_id::text AND status='paid' AND invoice_email_sent_at IS NULL
     AND (invoice_email_claimed_at IS NULL OR invoice_email_claimed_at < now()-INTERVAL '15 minutes');
  GET DIAGNOSTICS v_count=ROW_COUNT; RETURN v_count=1;
END $$;
REVOKE ALL ON FUNCTION public.claim_invoice_email(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_invoice_email(UUID) TO service_role;
NOTIFY pgrst, 'reload schema';
