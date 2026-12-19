create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reminders boolean not null default true,
  budgets boolean not null default true,
  daily boolean not null default true,
  weekly boolean not null default true,
  monthly boolean not null default false,
  savings_investment boolean not null default false,
  daily_time text not null default '21:00',
  quiet_hours boolean not null default true,
  hide_amounts boolean not null default false,
  timezone text not null default 'Asia/Kolkata',
  updated_at timestamptz not null default now()
);
create table if not exists public.push_send_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dedupe_key text not null,
  sent_at timestamptz not null default now(),
  unique(user_id, dedupe_key)
);
alter table public.push_subscriptions enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.push_send_log enable row level security;
drop policy if exists "own push subscriptions" on public.push_subscriptions;
create policy "own push subscriptions" on public.push_subscriptions for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists "own notification preferences" on public.notification_preferences;
create policy "own notification preferences" on public.notification_preferences for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists "own push log read" on public.push_send_log;
create policy "own push log read" on public.push_send_log for select using (auth.uid()=user_id);
