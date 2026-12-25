-- Xpenzy visitor tracking + offer-reminder leads (run in Supabase SQL editor)
-- Privacy: source/UTM/email/plan only. No finance data. Admin read via is_admin().

create table if not exists public.visitor_events (
  id uuid primary key default gen_random_uuid(),
  visitor_id text not null,               -- random id in localStorage, no PII
  source text not null default 'direct',  -- instagram|youtube|facebook|google|direct|other
  utm_source text, utm_medium text, utm_campaign text,
  referrer_host text, landing_path text,
  created_at timestamptz not null default now()
);
create index if not exists visitor_events_created_idx on public.visitor_events(created_at desc);
create index if not exists visitor_events_source_idx on public.visitor_events(source, created_at desc);
alter table public.visitor_events enable row level security;
drop policy if exists visitor_events_admin_read on public.visitor_events;
create policy visitor_events_admin_read on public.visitor_events
  for select to authenticated using (coalesce(public.is_admin(),false));
-- No direct anon insert policy: writes go through the RPC below (validates source).

create table if not exists public.user_sources (
  user_id uuid primary key,
  email text,
  source text not null default 'direct',
  utm_source text, utm_medium text, utm_campaign text,
  created_at timestamptz not null default now()
);
alter table public.user_sources enable row level security;
drop policy if exists user_sources_admin_read on public.user_sources;
create policy user_sources_admin_read on public.user_sources
  for select to authenticated using (coalesce(public.is_admin(),false));
drop policy if exists user_sources_own_insert on public.user_sources;
create policy user_sources_own_insert on public.user_sources
  for insert to authenticated with check (user_id = auth.uid());

create table if not exists public.lead_captures (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  kind text not null default 'offer_reminder'
    check (kind in ('offer_reminder','incomplete_signup','free_user_offer')),
  source text not null default 'direct',
  consent boolean not null default false,
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique(email, kind)
);
alter table public.lead_captures enable row level security;
drop policy if exists lead_captures_admin_read on public.lead_captures;
create policy lead_captures_admin_read on public.lead_captures
  for select to authenticated using (coalesce(public.is_admin(),false));

create or replace function public.track_visit(
  p_visitor_id text, p_source text, p_utm_source text default null,
  p_utm_medium text default null, p_utm_campaign text default null,
  p_referrer_host text default null, p_landing_path text default '/')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_visitor_id is null or length(p_visitor_id) > 64 then return; end if;
  -- one row per visitor per day per source (keeps counts = visitors, not pageviews)
  if exists (select 1 from public.visitor_events
             where visitor_id = p_visitor_id
               and source = case when p_source in ('instagram','youtube','facebook','google','direct')
                                 then p_source else 'other' end
               and created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata')
                                    at time zone 'Asia/Kolkata') then return; end if;
  insert into public.visitor_events(visitor_id, source, utm_source, utm_medium,
    utm_campaign, referrer_host, landing_path)
  values (p_visitor_id,
    case when p_source in ('instagram','youtube','facebook','google','direct')
         then p_source else 'other' end,
    left(p_utm_source,80), left(p_utm_medium,80), left(p_utm_campaign,80),
    left(p_referrer_host,120), left(p_landing_path,200));
end $$;
grant execute on function public.track_visit(text,text,text,text,text,text,text) to anon, authenticated;

create or replace function public.capture_lead(
  p_email text, p_kind text, p_source text, p_consent boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(p_consent,false) then raise exception 'consent required'; end if;
  if p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email'; end if;
  insert into public.lead_captures(email, kind, source, consent)
  values (lower(trim(p_email)),
    case when p_kind in ('offer_reminder','incomplete_signup','free_user_offer')
         then p_kind else 'offer_reminder' end,
    coalesce(nullif(p_source,''),'direct'), true)
  on conflict (email, kind) do update set source = excluded.source, consent = true;
end $$;
grant execute on function public.capture_lead(text,text,text,boolean) to anon, authenticated;

-- Admin summary in one call: visits today (IST), signups today, source-wise, paid count
-- Paid count verified against migrations: user_subscriptions(plan, plan_expires_at).
create or replace function public.visitor_stats()
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb; paid int := 0;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'admin only'; end if;
  begin
    execute 'select count(*) from public.user_subscriptions where plan in (''standard'',''premium'')
             and (plan_expires_at is null or plan_expires_at > now())' into paid;
  exception when others then paid := 0; end;
  select jsonb_build_object(
    'visits_today', (select count(*) from visitor_events
      where created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
    'visits_7d', (select count(*) from visitor_events where created_at > now() - interval '7 days'),
    'signups_today', (select count(*) from user_sources
      where created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
    'signups_total', (select count(*) from user_sources),
    'paid_users', paid,
    'leads', (select count(*) from lead_captures where consent),
    'by_source', coalesce((select jsonb_agg(row_to_json(s)) from (
        select source, count(*)::int as visits from visitor_events
        where created_at > now() - interval '30 days' group by source order by visits desc) s), '[]'::jsonb),
    'signups_by_source', coalesce((select jsonb_agg(row_to_json(s)) from (
        select source, count(*)::int as signups from user_sources group by source order by signups desc) s), '[]'::jsonb)
  ) into result;
  return result;
end $$;
grant execute on function public.visitor_stats() to authenticated;
