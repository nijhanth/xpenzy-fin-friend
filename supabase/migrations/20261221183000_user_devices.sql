-- Signed-in devices registry: lets a user see where the account is signed
-- in and sign out a lost/other device. Only a parsed device/browser label
-- is stored -- no IP address, no location.
create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null check (char_length(device_id) between 8 and 128),
  label text not null default 'Device',
  platform text,
  browser text,
  is_installed_app boolean not null default false,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, device_id)
);

create index if not exists user_devices_user_last_seen_idx
  on public.user_devices (user_id, last_seen_at desc);
create index if not exists user_devices_user_active_idx
  on public.user_devices (user_id) where revoked_at is null;

alter table public.user_devices enable row level security;

drop policy if exists "own devices read" on public.user_devices;
create policy "own devices read" on public.user_devices
  for select using (auth.uid() = user_id);

drop policy if exists "own devices insert" on public.user_devices;
create policy "own devices insert" on public.user_devices
  for insert with check (auth.uid() = user_id);

drop policy if exists "own devices update" on public.user_devices;
create policy "own devices update" on public.user_devices
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own devices delete" on public.user_devices;
create policy "own devices delete" on public.user_devices
  for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.user_devices to authenticated;

notify pgrst, 'reload schema';
