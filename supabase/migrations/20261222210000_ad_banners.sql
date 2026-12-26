-- Ad banners managed from admin.xpenzy.in, shown to Free users on Home.
CREATE TABLE IF NOT EXISTS public.ad_banners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  link_url TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  priority INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.ad_banners ENABLE ROW LEVEL SECURITY;

-- Signed-in users see only live ads inside their date window.
DROP POLICY IF EXISTS "ad_banners_read_live" ON public.ad_banners;
CREATE POLICY "ad_banners_read_live" ON public.ad_banners
  FOR SELECT TO authenticated
  USING (
    is_active
    AND (starts_at IS NULL OR starts_at <= now())
    AND (ends_at IS NULL OR ends_at >= now())
  );

-- Admins manage everything from the admin panel.
DROP POLICY IF EXISTS "ad_banners_admin_all" ON public.ad_banners;
CREATE POLICY "ad_banners_admin_all" ON public.ad_banners
  FOR ALL TO authenticated
  USING (COALESCE(public.is_admin(), false))
  WITH CHECK (COALESCE(public.is_admin(), false));

CREATE INDEX IF NOT EXISTS ad_banners_live_idx
  ON public.ad_banners (is_active, priority DESC, created_at DESC);
