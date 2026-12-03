create type public.app_role as enum ('admin', 'moderator', 'user');
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users read own roles" on public.user_roles for select to authenticated using (user_id = auth.uid());

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public, auth
as $$
declare result jsonb;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'total_users', (select count(*) from auth.users),
    'verified_users', (select count(*) from auth.users where email_confirmed_at is not null),
    'new_users_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'total_expenses', (select count(*) from public.expense_entries),
    'total_income', (select count(*) from public.income_entries),
    'total_goals', (select count(*) from public.savings_goals),
    'users', coalesce((select jsonb_agg(u order by u->>'created_at' desc) from (
      select jsonb_build_object(
        'id', au.id, 'email', au.email,
        'name', p.display_name,
        'created_at', au.created_at,
        'last_sign_in_at', au.last_sign_in_at,
        'verified', au.email_confirmed_at is not null,
        'is_admin', public.has_role(au.id, 'admin'),
        'expense_count', (select count(*) from public.expense_entries e where e.user_id = au.id),
        'income_count', (select count(*) from public.income_entries i where i.user_id = au.id)
      ) u
      from auth.users au left join public.profiles p on p.user_id = au.id
    ) s), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where email = 'nijhanth@gmail.com'
on conflict do nothing;