-- Admin marketing videos library (launch/tip videos for Instagram/YouTube/Facebook).
-- Files live in the public marketing-videos storage bucket (admin-only writes);
-- metadata/caption/status live here, admin-only via RLS.
CREATE TABLE IF NOT EXISTS public.marketing_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  caption text NOT NULL DEFAULT '',
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted')),
  sort_order integer NOT NULL DEFAULT 0,
  instagram_url text NOT NULL DEFAULT '',
  youtube_url text NOT NULL DEFAULT '',
  facebook_url text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.marketing_videos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "marketing_videos_admin_all" ON public.marketing_videos;
CREATE POLICY "marketing_videos_admin_all" ON public.marketing_videos
  FOR ALL TO authenticated
  USING (COALESCE(public.is_admin(), false))
  WITH CHECK (COALESCE(public.is_admin(), false));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('marketing-videos', 'marketing-videos', true, 52428800, ARRAY['video/mp4'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "marketing_videos_storage_public_read" ON storage.objects;
CREATE POLICY "marketing_videos_storage_public_read" ON storage.objects
  FOR SELECT TO anon, authenticated USING (bucket_id = 'marketing-videos');
DROP POLICY IF EXISTS "marketing_videos_storage_admin_insert" ON storage.objects;
CREATE POLICY "marketing_videos_storage_admin_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'marketing-videos' AND COALESCE(public.is_admin(), false));
DROP POLICY IF EXISTS "marketing_videos_storage_admin_update" ON storage.objects;
CREATE POLICY "marketing_videos_storage_admin_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'marketing-videos' AND COALESCE(public.is_admin(), false))
  WITH CHECK (bucket_id = 'marketing-videos' AND COALESCE(public.is_admin(), false));
DROP POLICY IF EXISTS "marketing_videos_storage_admin_delete" ON storage.objects;
CREATE POLICY "marketing_videos_storage_admin_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'marketing-videos' AND COALESCE(public.is_admin(), false));

INSERT INTO public.marketing_videos (title, caption, storage_path, file_name, status, sort_order)
VALUES
  ('Video 1 — Launch intro (v5)',
   'Introducing Xpenzy — Your money, organised ✨' || chr(10) ||
   'Expenses, budgets, savings, investments, bills & AI — one simple app.' || chr(10) ||
   'Start free on xpenzy.in' || chr(10) ||
   '🎄 Christmas & New Year offer till 1 Jan: Standard ₹29 · Premium ₹71' || chr(10) || chr(10) ||
   '#Xpenzy #PersonalFinance #MoneyManagement #Budgeting #SaveMoney #FinanceApp',
   'launch-intro-v5.mp4', 'xpenzy-launch-intro-v5.mp4', 'draft', 1),
  ('Video 2 — Safe per day tip',
   'Safe per day = no month-end tension 💰' || chr(10) ||
   'Salary day itself fix bills, food, savings. Left money ÷ 30 is your safe amount per day.' || chr(10) ||
   'Track it free on xpenzy.in' || chr(10) ||
   '🎄 Christmas & New Year offer till 1 Jan: Standard ₹29 (regular ₹49) · Premium ₹71 (regular ₹119)' || chr(10) || chr(10) ||
   '#PersonalFinance #MoneyTips #SalaryDay #Budgeting #SaveMoney #India #Xpenzy',
   'safe-per-day-tip.mp4', 'xpenzy-day1-safe-per-day.mp4', 'draft', 2)
ON CONFLICT (storage_path) DO NOTHING;
