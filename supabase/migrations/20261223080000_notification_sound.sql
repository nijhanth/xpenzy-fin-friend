-- Notification sound choice: app (Xpenzy chime) / mobile (phone
-- default) / silent. Stored on the account preferences and on each
-- push subscription so every phone keeps its own choice for
-- closed-app alerts.
alter table public.notification_preferences
  add column if not exists sound_choice text not null default 'mobile'
  check (sound_choice in ('app', 'mobile', 'silent'));
alter table public.push_subscriptions
  add column if not exists sound_choice text not null default 'mobile'
  check (sound_choice in ('app', 'mobile', 'silent'));
