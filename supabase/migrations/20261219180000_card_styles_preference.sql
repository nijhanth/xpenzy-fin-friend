alter table public.user_preferences
  add column if not exists card_styles jsonb not null default '{}'::jsonb;
