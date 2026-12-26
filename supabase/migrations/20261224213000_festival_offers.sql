-- Festival offers: admin-managed temporary plan discounts (Diwali, Christmas,
-- Pongal, Eid, ...). The app shows the banner + offer price only while an
-- offer is active and inside its start/end window; renewal is always the
-- regular price. No payment is connected by this migration.
CREATE TABLE IF NOT EXISTS public.festival_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_key TEXT NOT NULL,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🎉',
  festival_date DATE NOT NULL,
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 25
    CHECK (discount_percent >= 0 AND discount_percent <= 90),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  banner_text TEXT NOT NULL DEFAULT '',
  banner_color TEXT NOT NULL DEFAULT '#166534',
  is_active BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT festival_offers_window_check CHECK (ends_at > starts_at),
  CONSTRAINT festival_offers_key_date_unique UNIQUE (festival_key, festival_date)
);

ALTER TABLE public.festival_offers ENABLE ROW LEVEL SECURITY;

-- Anyone (landing plan page included) can read only live offers in window.
DROP POLICY IF EXISTS "festival_offers_read_live" ON public.festival_offers;
CREATE POLICY "festival_offers_read_live" ON public.festival_offers
  FOR SELECT TO anon, authenticated
  USING (is_active AND starts_at <= now() AND ends_at >= now());

-- Admins manage everything (list, edit, activate) from admin.xpenzy.in.
DROP POLICY IF EXISTS "festival_offers_admin_all" ON public.festival_offers;
CREATE POLICY "festival_offers_admin_all" ON public.festival_offers
  FOR ALL TO authenticated
  USING (COALESCE(public.is_admin(), false))
  WITH CHECK (COALESCE(public.is_admin(), false));

CREATE INDEX IF NOT EXISTS festival_offers_live_idx
  ON public.festival_offers (is_active, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS festival_offers_date_idx
  ON public.festival_offers (festival_date);

-- Seed the Indian festival calendar 2026-2027 so admin never has to remember
-- dates: the admin panel reminds 7 days before each festival. Lunar dates
-- (Eid, Holi, Diwali, ...) can shift by a day; admin can edit the date.
-- Default window: 7 days before the festival to the end of festival day (IST).
-- ON CONFLICT DO NOTHING keeps admin edits/activations on re-run.
WITH seed (festival_key, name, icon, festival_date, banner_color) AS (
  VALUES
    ('new-year',        'New Year',                    '🎆', DATE '2026-01-01', '#1d4ed8'),
    ('pongal',          'Pongal / Makar Sankranti',    '🪁', DATE '2026-01-14', '#b45309'),
    ('republic-day',    'Republic Day',                '🇮🇳', DATE '2026-01-26', '#15803d'),
    ('holi',            'Holi',                        '🎨', DATE '2026-03-04', '#db2777'),
    ('ugadi',           'Ugadi / Gudi Padwa',          '🌿', DATE '2026-03-19', '#65a30d'),
    ('eid-al-fitr',     'Eid al-Fitr',                 '🌙', DATE '2026-03-20', '#0f766e'),
    ('ram-navami',      'Ram Navami',                  '🪔', DATE '2026-03-26', '#ea580c'),
    ('good-friday',     'Good Friday / Easter',        '✝️', DATE '2026-04-03', '#7c3aed'),
    ('tamil-new-year',  'Tamil New Year / Vishu',      '🌸', DATE '2026-04-14', '#e11d48'),
    ('eid-al-adha',     'Eid al-Adha (Bakrid)',        '🌙', DATE '2026-05-27', '#0f766e'),
    ('independence-day','Independence Day',            '🇮🇳', DATE '2026-08-15', '#15803d'),
    ('onam',            'Onam',                        '🌼', DATE '2026-08-26', '#ca8a04'),
    ('raksha-bandhan',  'Raksha Bandhan',              '🎀', DATE '2026-08-28', '#db2777'),
    ('janmashtami',     'Janmashtami',                 '🦚', DATE '2026-09-04', '#1d4ed8'),
    ('ganesh-chaturthi','Ganesh Chaturthi',            '🐘', DATE '2026-09-14', '#ea580c'),
    ('dussehra',        'Dussehra',                    '🏹', DATE '2026-10-20', '#b91c1c'),
    ('diwali',          'Diwali',                      '🪔', DATE '2026-11-08', '#92400e'),
    ('christmas',       'Christmas',                   '🎄', DATE '2026-12-25', '#166534'),
    ('new-year',        'New Year',                    '🎆', DATE '2027-01-01', '#1d4ed8'),
    ('pongal',          'Pongal / Makar Sankranti',    '🪁', DATE '2027-01-14', '#b45309'),
    ('republic-day',    'Republic Day',                '🇮🇳', DATE '2027-01-26', '#15803d'),
    ('holi',            'Holi',                        '🎨', DATE '2027-03-22', '#db2777'),
    ('eid-al-fitr',     'Eid al-Fitr',                 '🌙', DATE '2027-03-10', '#0f766e'),
    ('good-friday',     'Good Friday / Easter',        '✝️', DATE '2027-03-26', '#7c3aed'),
    ('ugadi',           'Ugadi / Gudi Padwa',          '🌿', DATE '2027-04-07', '#65a30d'),
    ('tamil-new-year',  'Tamil New Year / Vishu',      '🌸', DATE '2027-04-14', '#e11d48'),
    ('ram-navami',      'Ram Navami',                  '🪔', DATE '2027-04-15', '#ea580c'),
    ('eid-al-adha',     'Eid al-Adha (Bakrid)',        '🌙', DATE '2027-05-16', '#0f766e'),
    ('independence-day','Independence Day',            '🇮🇳', DATE '2027-08-15', '#15803d'),
    ('raksha-bandhan',  'Raksha Bandhan',              '🎀', DATE '2027-08-17', '#db2777'),
    ('janmashtami',     'Janmashtami',                 '🦚', DATE '2027-08-25', '#1d4ed8'),
    ('ganesh-chaturthi','Ganesh Chaturthi',            '🐘', DATE '2027-09-03', '#ea580c'),
    ('onam',            'Onam',                        '🌼', DATE '2027-09-15', '#ca8a04'),
    ('dussehra',        'Dussehra',                    '🏹', DATE '2027-10-09', '#b91c1c'),
    ('diwali',          'Diwali',                      '🪔', DATE '2027-10-28', '#92400e'),
    ('christmas',       'Christmas',                   '🎄', DATE '2027-12-25', '#166534')
)
INSERT INTO public.festival_offers
  (festival_key, name, icon, festival_date, discount_percent, starts_at, ends_at, banner_text, banner_color, is_active)
SELECT
  festival_key,
  name,
  icon,
  festival_date,
  25,
  ((festival_date - 7)::timestamp AT TIME ZONE 'Asia/Kolkata'),
  (((festival_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') - interval '1 second'),
  name || ' offer on Standard & Premium plans',
  banner_color,
  false
FROM seed
ON CONFLICT (festival_key, festival_date) DO NOTHING;

-- Christmas & New Year launch offer: 40% off, live now till 1 Jan 2027 (IST).
-- Admin can edit/deactivate it anytime; re-running this migration will not
-- reactivate it after an admin change because of the WHERE guard below.
INSERT INTO public.festival_offers
  (festival_key, name, icon, festival_date, discount_percent, starts_at, ends_at, banner_text, banner_color, is_active)
VALUES (
  'christmas-new-year',
  'Christmas & New Year',
  '🎄🎁✨',
  DATE '2026-12-25',
  40,
  (timestamp '2026-12-24 00:00:00' AT TIME ZONE 'Asia/Kolkata'),
  (timestamp '2027-01-01 23:59:59' AT TIME ZONE 'Asia/Kolkata'),
  'Christmas & New Year offer — 40% off Standard & Premium till 1 Jan',
  '#166534',
  true
)
ON CONFLICT (festival_key, festival_date) DO NOTHING;

NOTIFY pgrst, 'reload schema';
