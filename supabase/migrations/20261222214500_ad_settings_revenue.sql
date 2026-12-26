-- Admin ad controls: global on/off, Free-only toggle, sponsor revenue, views/clicks.
CREATE TABLE IF NOT EXISTS public.ad_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  banner_enabled BOOLEAN NOT NULL DEFAULT true,
  free_only BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO public.ad_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.ad_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ad_settings_read" ON public.ad_settings;
CREATE POLICY "ad_settings_read" ON public.ad_settings
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ad_settings_admin_all" ON public.ad_settings;
CREATE POLICY "ad_settings_admin_all" ON public.ad_settings
  FOR ALL TO authenticated
  USING (COALESCE(public.is_admin(), false))
  WITH CHECK (COALESCE(public.is_admin(), false));

ALTER TABLE public.ad_banners
  ADD COLUMN IF NOT EXISTS sponsor_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS view_count BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS click_count BIGINT NOT NULL DEFAULT 0;

-- Counters only move for a live ad while the global banner switch is on.
CREATE OR REPLACE FUNCTION public.track_ad_view(p_ad_id UUID)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.ad_banners SET view_count = view_count + 1
  WHERE id = p_ad_id AND is_active
    AND (starts_at IS NULL OR starts_at <= now())
    AND (ends_at IS NULL OR ends_at >= now())
    AND EXISTS (SELECT 1 FROM public.ad_settings WHERE id = 1 AND banner_enabled);
$$;
CREATE OR REPLACE FUNCTION public.track_ad_click(p_ad_id UUID)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.ad_banners SET click_count = click_count + 1
  WHERE id = p_ad_id AND is_active
    AND (starts_at IS NULL OR starts_at <= now())
    AND (ends_at IS NULL OR ends_at >= now())
    AND EXISTS (SELECT 1 FROM public.ad_settings WHERE id = 1 AND banner_enabled);
$$;
REVOKE ALL ON FUNCTION public.track_ad_view(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.track_ad_click(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_ad_view(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.track_ad_click(UUID) TO authenticated;
