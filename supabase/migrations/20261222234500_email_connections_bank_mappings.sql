-- Email connections (multi-email) + per-email bank mappings.
-- Builds on 20261222150000_email_forward_auto_add.sql (run that first).
--
-- Before: ONE email_forward_configs row per user (user_id was the PK), so
-- every Gmail forwarded to the same private address and the app could not
-- tell which Gmail a bank mail came from, nor which Xpenzy account a
-- bank + last-4 belongs to.
--
-- After: one row per connected Gmail, each with its OWN private token /
-- forwarding address (u-<token>@add.xpenzy.in), its own Active/Paused/
-- Removed status and its own Gmail confirmation code. The existing row
-- (and its address) is preserved as the first connection; source_email is
-- null for it until the user labels it in Settings.
--
-- Removing an email only flips status to 'removed' (+ enabled=false): the
-- token stays reserved so future mail to that address is rejected by the
-- email-inbound edge function, while old pending/history rows and bank
-- mappings stay untouched. Nothing here deletes user entries.
--
-- email_bank_mappings: per connection, bank name + last 4 -> Xpenzy
-- account. last_four may be null = "this bank, mail had no last 4" (the
-- user picked the account once and we remember it). Rows with
-- account_id null + detected=true were auto-detected from inbound mail
-- and still need the user to pick an account.

-- ---------- email_forward_configs: one row per connected email ----------
alter table public.email_forward_configs
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists source_email text,
  add column if not exists status text not null default 'active'
    check (status in ('active', 'paused', 'removed')),
  add column if not exists removed_at timestamptz,
  add column if not exists last_received_at timestamptz;

-- Backfill status from the old enabled flag (existing address preserved).
update public.email_forward_configs
set status = case when enabled then 'active' else 'paused' end
where status = 'active' and enabled = false;

-- user_id stops being the PK; id takes over. (Old client code upserting
-- onConflict user_id fails soft; the new client keys rows by id/token.)
alter table public.email_forward_configs
  drop constraint if exists email_forward_configs_pkey;
alter table public.email_forward_configs
  add constraint email_forward_configs_pkey primary key (id);

-- Composite unique so child tables can FK (config_id, user_id) and a
-- mapping/pending row can never point at another user's connection.
create unique index if not exists email_forward_configs_id_user_idx
  on public.email_forward_configs (id, user_id);
create index if not exists email_forward_configs_user_idx
  on public.email_forward_configs (user_id, status);
-- One live connection per Gmail address per user (removed ones may be
-- re-added later with a fresh token).
create unique index if not exists email_forward_configs_user_source_idx
  on public.email_forward_configs (user_id, lower(source_email))
  where source_email is not null and status <> 'removed';
-- token unique constraint from the first migration stays: every private
-- address is unique across all users and is never reused after removal.

-- Keep legacy `enabled` and new `status` in step whichever side writes:
-- old code flips enabled only; new code writes status (+enabled).
create or replace function public.sync_email_forward_status()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.enabled = false and new.status = 'active' then
      new.status := 'paused';
    end if;
  elsif new.enabled is distinct from old.enabled
        and new.status is not distinct from old.status then
    new.status := case when new.enabled then 'active' else 'paused' end;
  end if;
  new.enabled := (new.status = 'active');
  if new.status = 'removed' and new.removed_at is null then
    new.removed_at := now();
  elsif new.status <> 'removed' then
    new.removed_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists email_forward_configs_sync_status
  on public.email_forward_configs;
create trigger email_forward_configs_sync_status
  before insert or update on public.email_forward_configs
  for each row execute function public.sync_email_forward_status();

-- ---------- email_bank_mappings ----------
create table if not exists public.email_bank_mappings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email_config_id uuid not null,
  bank_name text not null check (char_length(bank_name) between 1 and 80),
  -- Normalized bank_name (lowercase, alnum+space) for matching inbound mail.
  bank_key text not null,
  -- Null = bank known, mail carried no last 4; remembered account choice.
  last_four text check (last_four is null or last_four ~ '^[0-9]{4}$'),
  -- Null while detected-but-unmapped. Composite FK: the mapped account
  -- must belong to the same user; deleting the account unmaps, not deletes.
  account_id uuid,
  detected boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (email_config_id, user_id)
    references public.email_forward_configs(id, user_id) on delete cascade,
  foreign key (account_id, user_id)
    references public.financial_accounts(id, user_id)
    on delete set null (account_id)
);

create unique index if not exists email_bank_mappings_id_user_idx
  on public.email_bank_mappings (id, user_id);
-- One mapping per bank + last-4 per connection (null last_four counts once).
create unique index if not exists email_bank_mappings_unique_bank_idx
  on public.email_bank_mappings
  (email_config_id, bank_key, coalesce(last_four, ''));
create index if not exists email_bank_mappings_user_idx
  on public.email_bank_mappings (user_id, email_config_id);

alter table public.email_bank_mappings enable row level security;
drop policy if exists "own bank mappings" on public.email_bank_mappings;
create policy "own bank mappings" on public.email_bank_mappings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.email_bank_mappings to authenticated;

-- ---------- email_pending_approvals: which email / bank it came via ----------
alter table public.email_pending_approvals
  add column if not exists email_config_id uuid,
  add column if not exists source_email text,
  add column if not exists bank_mapping_id uuid;

alter table public.email_pending_approvals
  drop constraint if exists email_pending_approvals_email_config_fk;
alter table public.email_pending_approvals
  add constraint email_pending_approvals_email_config_fk
  foreign key (email_config_id, user_id)
  references public.email_forward_configs(id, user_id)
  on delete set null (email_config_id);

alter table public.email_pending_approvals
  drop constraint if exists email_pending_approvals_bank_mapping_fk;
alter table public.email_pending_approvals
  add constraint email_pending_approvals_bank_mapping_fk
  foreign key (bank_mapping_id, user_id)
  references public.email_bank_mappings(id, user_id)
  on delete set null (bank_mapping_id);

create index if not exists email_pending_config_idx
  on public.email_pending_approvals (email_config_id, status);

notify pgrst, 'reload schema';
