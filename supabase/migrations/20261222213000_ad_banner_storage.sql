-- Raw ad-banner image uploads from admin.xpenzy.in.
-- Admin uploads are square-cropped/compressed in the browser (1080x1080 WebP),
-- stored here, and the public URL is saved into public.ad_banners.image_url.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ad-banners',
  'ad-banners',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Anyone may view banner images (public bucket; ads show to Free users).
DROP POLICY IF EXISTS "ad_banners_storage_public_read" ON storage.objects;
CREATE POLICY "ad_banners_storage_public_read"
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (bucket_id = 'ad-banners');

-- Only admins may upload / replace / delete banner images.
DROP POLICY IF EXISTS "ad_banners_storage_admin_insert" ON storage.objects;
CREATE POLICY "ad_banners_storage_admin_insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'ad-banners'
  AND COALESCE(public.is_admin(), false)
);

DROP POLICY IF EXISTS "ad_banners_storage_admin_update" ON storage.objects;
CREATE POLICY "ad_banners_storage_admin_update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'ad-banners'
  AND COALESCE(public.is_admin(), false)
)
WITH CHECK (
  bucket_id = 'ad-banners'
  AND COALESCE(public.is_admin(), false)
);

DROP POLICY IF EXISTS "ad_banners_storage_admin_delete" ON storage.objects;
CREATE POLICY "ad_banners_storage_admin_delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'ad-banners'
  AND COALESCE(public.is_admin(), false)
);
