-- Per-page ad banner switches (Admin manual on/off): Home / Expenses / Reports.
-- Master banner_enabled still turns ads off everywhere.
ALTER TABLE public.ad_settings
  ADD COLUMN IF NOT EXISTS home_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS expenses_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS reports_enabled BOOLEAN NOT NULL DEFAULT true;

INSERT INTO public.ad_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
