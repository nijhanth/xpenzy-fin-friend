-- Expand notification sound choices from the single original app
-- chime to four original app tones, while keeping Mobile default
-- and Silent. Existing 'app' rows remain valid and now display as
-- "Xpenzy Classic", so no user choice is lost or rewritten.
--
-- Stored on account preferences and on each push subscription so
-- every phone keeps its own choice. This migration is idempotent
-- and also works if the first sound-choice migration was not run.

alter table public.notification_preferences
  add column if not exists sound_choice text default 'mobile';

alter table public.push_subscriptions
  add column if not exists sound_choice text default 'mobile';

update public.notification_preferences
set sound_choice = 'mobile'
where sound_choice is null
   or sound_choice not in ('app', 'coin', 'bell', 'pop', 'mobile', 'silent');

update public.push_subscriptions
set sound_choice = 'mobile'
where sound_choice is null
   or sound_choice not in ('app', 'coin', 'bell', 'pop', 'mobile', 'silent');

-- Replace the earlier three-value inline checks (their generated
-- names can vary) with named checks covering all six choices.
do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname, conrelid::regclass as table_name
    from pg_constraint
    where conrelid in (
      'public.notification_preferences'::regclass,
      'public.push_subscriptions'::regclass
    )
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%sound_choice%'
  loop
    execute format(
      'alter table %s drop constraint if exists %I',
      constraint_row.table_name,
      constraint_row.conname
    );
  end loop;
end $$;

alter table public.notification_preferences
  alter column sound_choice set default 'mobile',
  alter column sound_choice set not null,
  add constraint notification_preferences_sound_choice_check
    check (sound_choice in ('app', 'coin', 'bell', 'pop', 'mobile', 'silent'));

alter table public.push_subscriptions
  alter column sound_choice set default 'mobile',
  alter column sound_choice set not null,
  add constraint push_subscriptions_sound_choice_check
    check (sound_choice in ('app', 'coin', 'bell', 'pop', 'mobile', 'silent'));
