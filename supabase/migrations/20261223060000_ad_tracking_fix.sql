-- Fix ad view/click counters not updating in Admin.
-- RPCs now return TRUE only when a row was actually counted, so the app can
-- log/retry instead of silently losing the view for the whole session.

ALTER TABLE public.ad_banners
  ADD COLUMN IF NOT EXISTS view_count BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS click_count BIGINT NOT NULL DEFAULT 0;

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

-- Return type changes void -> boolean, so drop first.
DROP FUNCTION IF EXISTS public.track_ad_view(UUID);
DROP FUNCTION IF EXISTS public.track_ad_click(UUID);

CREATE FUNCTION public.track_ad_view(p_ad_id UUID)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  counted INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.ad_banners
  SET view_count = view_count + 1
  WHERE id = p_ad_id
    AND is_active
    AND (starts_at IS NULL OR starts_at <= now())
    AND (ends_at IS NULL OR ends_at >= now())
    -- Missing settings row means banner on (same default as the app);
    -- an explicit OFF still blocks counting.
    AND COALESCE((SELECT banner_enabled FROM public.ad_settings WHERE id = 1), true);
  GET DIAGNOSTICS counted = ROW_COUNT;
  RETURN counted > 0;
END;
$$;

CREATE FUNCTION public.track_ad_click(p_ad_id UUID)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  counted INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.ad_banners
  SET click_count = click_count + 1
  WHERE id = p_ad_id
    AND is_active
    AND (starts_at IS NULL OR starts_at <= now())
    AND (ends_at IS NULL OR ends_at >= now())
    AND COALESCE((SELECT banner_enabled FROM public.ad_settings WHERE id = 1), true);
  GET DIAGNOSTICS counted = ROW_COUNT;
  RETURN counted > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.track_ad_view(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.track_ad_click(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.track_ad_view(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.track_ad_click(UUID) TO authenticated;

-- Re-assert read/admin policies so Admin always reads fresh counters and
-- signed-in users only read live ads (admin policy is separate, for Admin).
ALTER TABLE public.ad_banners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ad_banners_read_live" ON public.ad_banners;
CREATE POLICY "ad_banners_read_live" ON public.ad_banners
  FOR SELECT TO authenticated
  USING (
    is_active
    AND (starts_at IS NULL OR starts_at <= now())
    AND (ends_at IS NULL OR ends_at >= now())
  );
DROP POLICY IF EXISTS "ad_banners_admin_all" ON public.ad_banners;
CREATE POLICY "ad_banners_admin_all" ON public.ad_banners
  FOR ALL TO authenticated
  USING (COALESCE(public.is_admin(), false))
  WITH CHECK (COALESCE(public.is_admin(), false));

NOTIFY pgrst, 'reload schema';
