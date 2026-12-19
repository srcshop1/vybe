-- VYBE starter schema. This project already has TrapRoom tables in public,
-- including public.profiles, so VYBE uses its own prefixed tables and objects.
-- The auth trigger is opt-in via user metadata: { "vybe_profile": true }.

create type public.vybe_app_role as enum ('owner', 'moderator');

create table public.vybe_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  display_name text not null default '' check (char_length(display_name) <= 60),
  bio text not null default '' check (char_length(bio) <= 160),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 2048),
  is_private boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vybe_profiles_username_format check (
    username = lower(username)
    and username ~ '^[a-z0-9._]{3,30}$'
  )
);

create table public.vybe_user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role public.vybe_app_role not null,
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now()
);

create index vybe_profiles_created_at_idx on public.vybe_profiles (created_at desc);

alter table public.vybe_profiles enable row level security;
alter table public.vybe_user_roles enable row level security;

-- Explicit grants: the browser may read public profiles and update only its
-- own editable fields. Role assignment is reserved for trusted server tooling.
revoke all on table public.vybe_profiles from public, anon, authenticated;
revoke all on table public.vybe_user_roles from public, anon, authenticated;
grant select on table public.vybe_profiles to anon, authenticated;
grant update (username, display_name, bio, avatar_url, is_private)
  on table public.vybe_profiles to authenticated;
grant select on table public.vybe_user_roles to authenticated;
grant all on table public.vybe_profiles, public.vybe_user_roles to service_role;

create policy "VYBE public profiles are readable; private profiles are owner-only"
  on public.vybe_profiles
  for select
  to anon, authenticated
  using (not is_private or id = (select auth.uid()));

create policy "VYBE users can update only their own profile"
  on public.vybe_profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "VYBE users can read only their own protected role"
  on public.vybe_user_roles
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.vybe_set_profile_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.vybe_set_profile_updated_at() from public, anon, authenticated;

create trigger vybe_profiles_set_updated_at
  before update on public.vybe_profiles
  for each row execute function public.vybe_set_profile_updated_at();

create or replace function public.vybe_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_username text;
  generated_username text;
  safe_display_name text;
begin
  -- The Supabase Auth project is shared with TrapRoom. Only VYBE signups opt in.
  if coalesce(new.raw_user_meta_data ->> 'vybe_profile', 'false') <> 'true' then
    return new;
  end if;

  requested_username := pg_catalog.lower(
    pg_catalog.regexp_replace(
      coalesce(new.raw_user_meta_data ->> 'username', ''),
      '[^a-z0-9._]',
      '',
      'g'
    )
  );

  safe_display_name := coalesce(
    nullif(
      pg_catalog.btrim(
        pg_catalog.left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 60)
      ),
      ''
    ),
    ''
  );

  if pg_catalog.char_length(requested_username) between 3 and 30 then
    insert into public.vybe_profiles (id, username, display_name)
    values (new.id, requested_username, safe_display_name)
    on conflict (username) do nothing;

    if found then
      return new;
    end if;
  end if;

  -- Stable, collision-resistant fallback for missing/invalid/taken usernames.
  generated_username := 'user_' || pg_catalog.substr(pg_catalog.replace(new.id::text, '-', ''), 1, 24);

  insert into public.vybe_profiles (id, username, display_name)
  values (new.id, generated_username, safe_display_name)
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.vybe_handle_new_auth_user() from public, anon, authenticated;

create trigger on_vybe_auth_user_created
  after insert on auth.users
  for each row execute function public.vybe_handle_new_auth_user();

create or replace function public.vybe_current_app_role()
returns public.vybe_app_role
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.vybe_user_roles
  where user_id = (select auth.uid())
  limit 1;
$$;

revoke all on function public.vybe_current_app_role() from public, anon;
grant execute on function public.vybe_current_app_role() to authenticated;
