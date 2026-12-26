-- Monthly repeat for reminders (Reminders Batch 4).
--
-- A monthly reminder (SIP, EMI, rent) stays active when paid: the app
-- rolls due_date one month forward instead of setting is_completed.
-- repeat_anchor_day remembers the picked day (e.g. 31) so month-end
-- dates clamp in February (28th) and return in March (31st) instead
-- of drifting earlier each month.
--
-- Both columns are additive with safe defaults: existing reminders are
-- one-time, exactly as before. Run this BEFORE deploying the app build
-- that lets users turn "Repeat every month" on. (The app omits these
-- fields for one-time reminders, so older builds and one-time
-- reminders keep working either way.)

ALTER TABLE public.notes
  ADD COLUMN IF NOT EXISTS repeat_monthly BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repeat_anchor_day SMALLINT;

ALTER TABLE public.notes
  DROP CONSTRAINT IF EXISTS notes_repeat_anchor_day_range;
ALTER TABLE public.notes
  ADD CONSTRAINT notes_repeat_anchor_day_range
  CHECK (repeat_anchor_day IS NULL OR repeat_anchor_day BETWEEN 1 AND 31);

COMMENT ON COLUMN public.notes.repeat_monthly IS
  'True: paying this reminder rolls due_date one month forward instead of completing it.';
COMMENT ON COLUMN public.notes.repeat_anchor_day IS
  'Picked day of month (1-31) for monthly repeat; clamped to shorter months.';

NOTIFY pgrst, 'reload schema';
