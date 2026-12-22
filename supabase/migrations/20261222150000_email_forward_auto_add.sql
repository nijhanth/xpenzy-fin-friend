-- Email-forward automatic entry (Phase 1).
-- User forwards ONLY bank/UPI debit-credit mail (Gmail filter) to a private
-- address u-<token>@add.xpenzy.in. Cloudflare Email Worker on the add.*
-- subdomain POSTs to the email-inbound edge function, which inserts a
-- pending approval. Nothing becomes an expense/income until the user
-- confirms in Waiting Approvals, except trusted merchants when the user
-- turned trusted_auto_enabled ON (default OFF).
-- Zoho mail on xpenzy.in (support@) is untouched: MX for add.xpenzy.in only.

create table if not exists public.email_forward_configs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique check (token ~ '^u-[a-z0-9]{6,24}$'),
  enabled boolean not null default true,
  trusted_auto_enabled boolean not null default false,
  -- Gmail forwarding confirmation code captured by the inbound function so
  -- the user can read it in the app instead of a mailbox they cannot open.
  gmail_confirm_code text,
  gmail_confirm_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.email_merchant_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  merchant_key text not null,
  merchant text not null,
  category text not null default 'Other',
  account_id uuid,
  payment_mode text not null default 'UPI',
  trusted boolean not null default false,
  confirm_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, merchant_key)
);

create table if not exists public.email_pending_approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('expense', 'income')),
  amount numeric(14,2) not null check (amount > 0),
  category text not null default 'Other',
  payment_mode text not null default 'UPI',
  entry_date date not null default current_date,
  merchant text,
  account_id uuid,
  bank_hint text,
  last_four text,
  reference text,
  fingerprint text not null,
  source text not null default 'Email',
  -- Short excerpt only (never the full mail) so the user can verify.
  raw_excerpt text not null default '' check (char_length(raw_excerpt) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'auto_saved', 'duplicate')),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, fingerprint)
);

create index if not exists email_pending_user_status_idx
  on public.email_pending_approvals (user_id, status, created_at desc);
create index if not exists email_merchant_rules_user_idx
  on public.email_merchant_rules (user_id);

alter table public.email_forward_configs enable row level security;
alter table public.email_merchant_rules enable row level security;
alter table public.email_pending_approvals enable row level security;

drop policy if exists "own email config" on public.email_forward_configs;
create policy "own email config" on public.email_forward_configs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own merchant rules" on public.email_merchant_rules;
create policy "own merchant rules" on public.email_merchant_rules
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Pending rows are created by the edge function (service role). The user
-- may read them and resolve (approve/reject/edit) their own rows only.
drop policy if exists "own pending read" on public.email_pending_approvals;
create policy "own pending read" on public.email_pending_approvals
  for select using (auth.uid() = user_id);

drop policy if exists "own pending update" on public.email_pending_approvals;
create policy "own pending update" on public.email_pending_approvals
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own pending delete" on public.email_pending_approvals;
create policy "own pending delete" on public.email_pending_approvals
  for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.email_forward_configs to authenticated;
grant select, insert, update, delete on public.email_merchant_rules to authenticated;
grant select, update, delete on public.email_pending_approvals to authenticated;

notify pgrst, 'reload schema';
