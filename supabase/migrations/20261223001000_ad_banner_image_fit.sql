-- Ad banner image fit: auto cover/contain/fill + manual zoom/position from Admin.
-- Existing ads keep today's look: cover, centered, no extra zoom.
ALTER TABLE public.ad_banners
  ADD COLUMN IF NOT EXISTS image_fit TEXT NOT NULL DEFAULT 'cover'
    CHECK (image_fit IN ('cover', 'contain', 'fill')),
  ADD COLUMN IF NOT EXISTS image_zoom NUMERIC(4,2) NOT NULL DEFAULT 1
    CHECK (image_zoom >= 1 AND image_zoom <= 3),
  ADD COLUMN IF NOT EXISTS image_pos_x INTEGER NOT NULL DEFAULT 50
    CHECK (image_pos_x >= 0 AND image_pos_x <= 100),
  ADD COLUMN IF NOT EXISTS image_pos_y INTEGER NOT NULL DEFAULT 50
    CHECK (image_pos_y >= 0 AND image_pos_y <= 100);

-- Re-assert admin manage policy (insert/update/delete/toggle from admin panel).
-- Without this, update/delete silently affect 0 rows under RLS.
ALTER TABLE public.ad_banners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ad_banners_admin_all" ON public.ad_banners;
CREATE POLICY "ad_banners_admin_all" ON public.ad_banners
  FOR ALL TO authenticated
  USING (COALESCE(public.is_admin(), false))
  WITH CHECK (COALESCE(public.is_admin(), false));
