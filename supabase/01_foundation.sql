-- ============================================================================
-- Brand Intel · Phase 1 · Foundation
-- Users & roles, activity log, security rules.
-- Applied to brand-intel on 27 Nov 2026 (migration 01_foundation).
-- Safe to run again: it only creates what is missing.
-- ============================================================================

-- ---------- 1. Profiles (one row per login) ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  user_code   text not null unique,               -- the User ID people type to log in
  full_name   text not null default '',
  role        text not null default 'trainer' check (role in ('admin','trainer')),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id)
);

-- ---------- 2. Activity log (append-only) ----------
create table if not exists public.activity_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid references auth.users(id) on delete set null,
  user_code   text,
  action      text not null,          -- e.g. login, logout, user.create, password.change
  entity      text,                   -- e.g. user, brand, upload
  entity_id   text,
  details     jsonb not null default '{}'::jsonb
);
create index if not exists activity_log_at_idx   on public.activity_log (at desc);
create index if not exists activity_log_user_idx on public.activity_log (user_id, at desc);
create index if not exists activity_log_act_idx  on public.activity_log (action, at desc);

-- ---------- 3. Helper functions ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active);
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

-- Write one log entry as the signed-in user (the only way the app can add to the log)
create or replace function public.log_event(p_action text, p_entity text default null, p_entity_id text default null, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select user_code into v_code from public.profiles where id = auth.uid();
  insert into public.activity_log (user_id, user_code, action, entity, entity_id, details)
  values (auth.uid(), v_code, left(p_action, 80), left(p_entity, 80), left(p_entity_id, 200), coalesce(p_details, '{}'::jsonb));
end $$;

-- ---------- 4. New login → profile (first one ever becomes Admin) ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text; v_first boolean;
begin
  v_code := coalesce(nullif(new.raw_user_meta_data->>'user_code', ''), split_part(new.email, '@', 1));
  select not exists (select 1 from public.profiles) into v_first;
  insert into public.profiles (id, user_code, full_name, role, created_by)
  values (
    new.id,
    lower(v_code),
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    case when v_first then 'admin' else coalesce(nullif(new.raw_user_meta_data->>'role', ''), 'trainer') end,
    nullif(new.raw_user_meta_data->>'created_by', '')::uuid
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Every change to a profile is logged automatically by the database
create or replace function public.log_profile_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor_code text; v_actor uuid; v_details jsonb := '{}'::jsonb;
begin
  v_actor := coalesce(auth.uid(), case when tg_op = 'INSERT' then new.created_by end);
  select user_code into v_actor_code from public.profiles where id = v_actor;
  if tg_op = 'INSERT' then
    v_details := jsonb_build_object('user_code', new.user_code, 'role', new.role, 'full_name', new.full_name);
    insert into public.activity_log (user_id, user_code, action, entity, entity_id, details)
    values (v_actor, coalesce(v_actor_code, 'system'), 'user.create', 'user', new.user_code, v_details);
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then v_details := v_details || jsonb_build_object('role', jsonb_build_array(old.role, new.role)); end if;
    if new.active is distinct from old.active then v_details := v_details || jsonb_build_object('active', jsonb_build_array(old.active, new.active)); end if;
    if new.full_name is distinct from old.full_name then v_details := v_details || jsonb_build_object('full_name', jsonb_build_array(old.full_name, new.full_name)); end if;
    if v_details <> '{}'::jsonb then
      insert into public.activity_log (user_id, user_code, action, entity, entity_id, details)
      values (auth.uid(), coalesce(v_actor_code, 'system'), 'user.update', 'user', new.user_code, v_details);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_audit on public.profiles;
create trigger profiles_audit after insert or update on public.profiles
  for each row execute function public.log_profile_change();

-- ---------- 5. Security (Row Level Security + explicit grants) ----------
alter table public.profiles     enable row level security;
alter table public.activity_log enable row level security;

drop policy if exists "profiles: active users can read" on public.profiles;
create policy "profiles: active users can read" on public.profiles
  for select to authenticated using (public.is_active_user() or id = auth.uid());

drop policy if exists "profiles: admins can update" on public.profiles;
create policy "profiles: admins can update" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "log: admins can read" on public.activity_log;
create policy "log: admins can read" on public.activity_log
  for select to authenticated using (public.is_admin());
-- No insert / update / delete policies on activity_log: nobody can change it directly.

revoke all on public.profiles, public.activity_log from anon, authenticated;
grant select, update (full_name, role, active) on public.profiles to authenticated;
grant select on public.activity_log to authenticated;

revoke all on function public.log_event(text, text, text, jsonb) from public, anon;
grant execute on function public.log_event(text, text, text, jsonb) to authenticated;
revoke all on function public.is_admin(), public.is_active_user() from public, anon;
grant execute on function public.is_admin(), public.is_active_user() to authenticated;
revoke all on function public.handle_new_user(), public.log_profile_change() from public, anon, authenticated;

-- ---------- 6. One-time setup flag (migration 01b_first_admin_setup) ----------
create or replace function public.needs_setup()
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles);
$$;
revoke all on function public.needs_setup() from public;
grant execute on function public.needs_setup() to anon, authenticated;
