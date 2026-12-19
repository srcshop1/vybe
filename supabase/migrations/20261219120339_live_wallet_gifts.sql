-- VYBE Live + Token + Gift foundation.
-- Real media transport and real payment collection are deliberately disabled
-- until a provider is configured. No service-role key is exposed to clients.

create type public.vybe_live_status as enum ('live', 'ended', 'under_review');
create type public.vybe_gift_rarity as enum ('common', 'rare', 'epic', 'legendary', 'mythic');
create type public.vybe_wallet_transaction_kind as enum ('gift_spend', 'test_adjustment');

create table public.vybe_live_settings (
  singleton boolean primary key default true check (singleton),
  media_provider text not null default 'unconfigured'
    check (media_provider in ('unconfigured', 'livekit', 'mux', 'agora')),
  live_media_enabled boolean not null default false,
  gift_animations_enabled boolean not null default true,
  wallet_store_enabled boolean not null default true,
  wallet_purchase_enabled boolean not null default false,
  store_notice text not null default 'Şu anda jeton satın alımları kapalıdır. Daha sonra tekrar deneyebilirsin.',
  updated_at timestamptz not null default now()
);

insert into public.vybe_live_settings (singleton) values (true);

create table public.vybe_live_streams (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.vybe_profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  cover_url text check (cover_url is null or char_length(cover_url) <= 2048),
  category text not null default 'general' check (char_length(category) <= 40),
  status public.vybe_live_status not null default 'live',
  provider_room_id text unique,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'live' and ended_at is null) or (status <> 'live' and ended_at is not null))
);

create unique index vybe_one_active_stream_per_host_idx
  on public.vybe_live_streams (host_id)
  where status = 'live';
create index vybe_live_streams_discovery_idx
  on public.vybe_live_streams (status, started_at desc);

create table public.vybe_live_stream_viewers (
  stream_id uuid not null references public.vybe_live_streams (id) on delete cascade,
  user_id uuid not null references public.vybe_profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (stream_id, user_id)
);

create table public.vybe_live_stream_messages (
  id uuid primary key default gen_random_uuid(),
  stream_id uuid not null references public.vybe_live_streams (id) on delete cascade,
  sender_id uuid not null references public.vybe_profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  client_nonce uuid not null,
  created_at timestamptz not null default now(),
  is_removed boolean not null default false,
  removed_at timestamptz,
  unique (sender_id, client_nonce)
);
create index vybe_live_messages_stream_created_idx
  on public.vybe_live_stream_messages (stream_id, created_at desc);

create table public.vybe_live_stream_guests (
  id uuid primary key default gen_random_uuid(),
  stream_id uuid not null references public.vybe_live_streams (id) on delete cascade,
  guest_id uuid not null references public.vybe_profiles (id) on delete cascade,
  invited_by uuid not null references public.vybe_profiles (id) on delete cascade,
  state text not null default 'invited' check (state in ('invited', 'accepted', 'connected', 'removed')),
  audio_enabled boolean not null default true,
  video_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (stream_id, guest_id)
);

create table public.vybe_live_stream_reports (
  id uuid primary key default gen_random_uuid(),
  stream_id uuid not null references public.vybe_live_streams (id) on delete cascade,
  reporter_id uuid not null references public.vybe_profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 80),
  details text check (details is null or char_length(details) <= 1000),
  created_at timestamptz not null default now(),
  unique (stream_id, reporter_id)
);

create table public.vybe_wallet_balances (
  user_id uuid primary key references public.vybe_profiles (id) on delete cascade,
  token_balance bigint not null default 0 check (token_balance >= 0),
  updated_at timestamptz not null default now()
);

create table public.vybe_wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.vybe_profiles (id) on delete cascade,
  transaction_type public.vybe_wallet_transaction_kind not null,
  token_delta bigint not null check (token_delta <> 0),
  balance_after bigint not null check (balance_after >= 0),
  idempotency_key uuid,
  gift_send_id uuid,
  is_test boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index vybe_wallet_transactions_idempotency_idx
  on public.vybe_wallet_transactions (user_id, transaction_type, idempotency_key)
  where idempotency_key is not null;
create index vybe_wallet_transactions_user_created_idx
  on public.vybe_wallet_transactions (user_id, created_at desc);

create table public.vybe_gift_catalog (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  emoji text not null default '🎁' check (char_length(emoji) <= 12),
  token_price integer not null check (token_price > 0),
  rarity public.vybe_gift_rarity not null default 'common',
  animation_key text not null default 'toast',
  animation_duration_ms integer not null default 1800 check (animation_duration_ms between 500 and 15000),
  animation_size_percent integer not null default 100 check (animation_size_percent between 50 and 250),
  sound_effect_url text check (sound_effect_url is null or char_length(sound_effect_url) <= 2048),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.vybe_gift_animation_tiers (
  tier_code text primary key check (tier_code ~ '^[a-z0-9_]{2,30}$'),
  minimum_tokens integer not null check (minimum_tokens >= 0),
  maximum_tokens integer check (maximum_tokens is null or maximum_tokens >= minimum_tokens),
  animation_key text not null,
  animation_duration_ms integer not null check (animation_duration_ms between 500 and 15000),
  animation_size_percent integer not null check (animation_size_percent between 50 and 250),
  sound_effect_url text check (sound_effect_url is null or char_length(sound_effect_url) <= 2048),
  overlay_enabled boolean not null,
  is_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.vybe_gift_sends (
  id uuid primary key default gen_random_uuid(),
  stream_id uuid not null references public.vybe_live_streams (id) on delete cascade,
  sender_id uuid not null references public.vybe_profiles (id) on delete cascade,
  creator_id uuid not null references public.vybe_profiles (id) on delete cascade,
  gift_id uuid not null references public.vybe_gift_catalog (id),
  quantity integer not null check (quantity between 1 and 99),
  unit_token_price integer not null check (unit_token_price > 0),
  total_tokens bigint not null check (total_tokens > 0),
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  unique (sender_id, idempotency_key)
);
create index vybe_gift_sends_stream_created_idx
  on public.vybe_gift_sends (stream_id, created_at desc);
create index vybe_gift_sends_creator_created_idx
  on public.vybe_gift_sends (creator_id, created_at desc);

alter table public.vybe_wallet_transactions
  add constraint vybe_wallet_transactions_gift_send_fk
  foreign key (gift_send_id) references public.vybe_gift_sends (id) on delete set null;

create table public.vybe_creator_earnings (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.vybe_profiles (id) on delete cascade,
  gift_send_id uuid not null unique references public.vybe_gift_sends (id) on delete cascade,
  earned_tokens bigint not null check (earned_tokens > 0),
  cash_value_minor bigint not null default 0 check (cash_value_minor = 0),
  withdrawal_enabled boolean not null default false check (withdrawal_enabled = false),
  created_at timestamptz not null default now()
);
create index vybe_creator_earnings_creator_created_idx
  on public.vybe_creator_earnings (creator_id, created_at desc);

create table public.vybe_coin_packages (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  token_amount integer not null check (token_amount > 0),
  display_price text not null check (char_length(display_price) <= 40),
  is_test boolean not null default true check (is_test),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Kept as an audit schema for a future payment provider. No real payments can
-- be created in the current version; all current purchase UI is disabled.
create table public.vybe_payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.vybe_profiles (id) on delete cascade,
  package_id uuid not null references public.vybe_coin_packages (id),
  provider text not null default 'none' check (provider = 'none'),
  status text not null default 'disabled' check (status = 'disabled'),
  is_test boolean not null default true check (is_test),
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create index vybe_live_viewers_active_idx
  on public.vybe_live_stream_viewers (stream_id, last_seen_at desc)
  where left_at is null;

alter table public.vybe_live_settings enable row level security;
alter table public.vybe_live_streams enable row level security;
alter table public.vybe_live_stream_viewers enable row level security;
alter table public.vybe_live_stream_messages enable row level security;
alter table public.vybe_live_stream_guests enable row level security;
alter table public.vybe_live_stream_reports enable row level security;
alter table public.vybe_wallet_balances enable row level security;
alter table public.vybe_wallet_transactions enable row level security;
alter table public.vybe_gift_catalog enable row level security;
alter table public.vybe_gift_animation_tiers enable row level security;
alter table public.vybe_gift_sends enable row level security;
alter table public.vybe_creator_earnings enable row level security;
alter table public.vybe_coin_packages enable row level security;
alter table public.vybe_payment_transactions enable row level security;

revoke all on table
  public.vybe_live_settings,
  public.vybe_live_streams,
  public.vybe_live_stream_viewers,
  public.vybe_live_stream_messages,
  public.vybe_live_stream_guests,
  public.vybe_live_stream_reports,
  public.vybe_wallet_balances,
  public.vybe_wallet_transactions,
  public.vybe_gift_catalog,
  public.vybe_gift_animation_tiers,
  public.vybe_gift_sends,
  public.vybe_creator_earnings,
  public.vybe_coin_packages,
  public.vybe_payment_transactions
from public, anon, authenticated;

grant all on table
  public.vybe_live_settings,
  public.vybe_live_streams,
  public.vybe_live_stream_viewers,
  public.vybe_live_stream_messages,
  public.vybe_live_stream_guests,
  public.vybe_live_stream_reports,
  public.vybe_wallet_balances,
  public.vybe_wallet_transactions,
  public.vybe_gift_catalog,
  public.vybe_gift_animation_tiers,
  public.vybe_gift_sends,
  public.vybe_creator_earnings,
  public.vybe_coin_packages,
  public.vybe_payment_transactions
to service_role;

grant select on table
  public.vybe_live_streams,
  public.vybe_live_stream_messages,
  public.vybe_live_stream_viewers,
  public.vybe_live_stream_guests,
  public.vybe_live_stream_reports,
  public.vybe_wallet_balances,
  public.vybe_wallet_transactions,
  public.vybe_gift_catalog,
  public.vybe_gift_animation_tiers,
  public.vybe_gift_sends,
  public.vybe_creator_earnings,
  public.vybe_coin_packages,
  public.vybe_payment_transactions
to authenticated;
grant select on table
  public.vybe_live_streams,
  public.vybe_live_stream_messages,
  public.vybe_gift_catalog,
  public.vybe_gift_animation_tiers,
  public.vybe_coin_packages
to anon;

create policy "VYBE live streams are publicly readable only while live"
  on public.vybe_live_streams for select to anon, authenticated
  using (status = 'live');
create policy "VYBE hosts can read their own stream history"
  on public.vybe_live_streams for select to authenticated
  using (host_id = (select auth.uid()));

create policy "VYBE live messages are visible in a live stream or to its host"
  on public.vybe_live_stream_messages for select to anon, authenticated
  using (
    exists (
      select 1 from public.vybe_live_streams s
      where s.id = stream_id
        and (s.status = 'live' or s.host_id = (select auth.uid()))
    )
  );

create policy "VYBE stream viewers are visible only to the host"
  on public.vybe_live_stream_viewers for select to authenticated
  using (
    exists (
      select 1 from public.vybe_live_streams s
      where s.id = stream_id and s.host_id = (select auth.uid())
    )
  );

create policy "VYBE guest invitations are visible to host and guest"
  on public.vybe_live_stream_guests for select to authenticated
  using (guest_id = (select auth.uid()) or invited_by = (select auth.uid()));

create policy "VYBE reporters and moderators can inspect stream reports"
  on public.vybe_live_stream_reports for select to authenticated
  using (
    reporter_id = (select auth.uid())
    or public.vybe_current_app_role() in ('owner', 'moderator')
  );

create policy "VYBE users can read their own wallet balance"
  on public.vybe_wallet_balances for select to authenticated
  using (user_id = (select auth.uid()));
create policy "VYBE users can read their own wallet ledger"
  on public.vybe_wallet_transactions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "VYBE active gifts are visible in the catalog"
  on public.vybe_gift_catalog for select to anon, authenticated
  using (is_active);
create policy "VYBE animation tiers are public and read-only"
  on public.vybe_gift_animation_tiers for select to anon, authenticated
  using (is_enabled);
create policy "VYBE gift sends are visible to stream viewers and participants"
  on public.vybe_gift_sends for select to anon, authenticated
  using (
    sender_id = (select auth.uid())
    or creator_id = (select auth.uid())
    or exists (
      select 1 from public.vybe_live_streams s
      where s.id = stream_id and s.status = 'live'
    )
  );
create policy "VYBE creators can read their non-cash earnings history"
  on public.vybe_creator_earnings for select to authenticated
  using (creator_id = (select auth.uid()));
create policy "VYBE active test-only packages are public"
  on public.vybe_coin_packages for select to anon, authenticated
  using (is_active and is_test);
create policy "VYBE users can read their payment audit rows"
  on public.vybe_payment_transactions for select to authenticated
  using (user_id = (select auth.uid()));

insert into public.vybe_gift_animation_tiers
  (tier_code, minimum_tokens, maximum_tokens, animation_key, animation_duration_ms, animation_size_percent, overlay_enabled)
values
  ('under_100', 0, 99, 'toast', 1800, 70, false),
  ('standard', 100, 499, 'heart_burst', 2400, 100, true),
  ('plus', 500, 999, 'starfall', 3000, 120, true),
  ('grand', 1000, 4999, 'comet_arc', 3600, 145, true),
  ('mythic', 5000, 9999, 'galaxy_wave', 4400, 175, true),
  ('legendary', 10000, null, 'legendary_portal', 5400, 220, true)
on conflict (tier_code) do nothing;

insert into public.vybe_gift_catalog
  (code, name, emoji, token_price, rarity, animation_key, animation_duration_ms, animation_size_percent)
values
  ('rose', 'Gül', '🌹', 10, 'common', 'rose_pop', 1800, 70),
  ('heart', 'Kalp', '❤️', 25, 'common', 'heart_burst', 1900, 75),
  ('star', 'Yıldız', '⭐', 80, 'rare', 'star_twinkle', 2200, 90),
  ('diamond', 'Elmas', '💎', 150, 'rare', 'diamond_shine', 2500, 105),
  ('crown', 'Taç', '👑', 550, 'epic', 'crown_rise', 3000, 125),
  ('rocket', 'Roket', '🚀', 1100, 'epic', 'rocket_launch', 3400, 145),
  ('golden_cup', 'Altın Kupa', '🏆', 5400, 'legendary', 'golden_cup', 4400, 175),
  ('dragon', 'Ejderha', '🐉', 10000, 'mythic', 'dragon_flight', 5400, 220),
  ('galaxy', 'Galaksi', '🌌', 15000, 'mythic', 'galaxy_wave', 6200, 235),
  ('legendary_gift', 'Efsanevi Hediye', '✨', 25000, 'mythic', 'legendary_portal', 7000, 250)
on conflict (code) do nothing;

insert into public.vybe_coin_packages
  (code, name, token_amount, display_price, is_test, is_active, sort_order)
values
  ('starter_100', 'Başlangıç', 100, '₺19,90**', true, true, 10),
  ('spark_500', 'Kıvılcım', 500, '₺89,90**', true, true, 20),
  ('creator_1200', 'Üretici', 1200, '₺179,90**', true, true, 30),
  ('spotlight_3000', 'Spotlight', 3000, '₺399,90**', true, true, 40),
  ('galaxy_10000', 'Galaksi', 10000, '₺1.199,90**', true, true, 50)
on conflict (code) do nothing;

create or replace function public.vybe_initialize_wallet()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.vybe_wallet_balances (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.vybe_initialize_wallet() from public, anon, authenticated;
create trigger vybe_profile_wallet_init
  after insert on public.vybe_profiles
  for each row execute function public.vybe_initialize_wallet();

insert into public.vybe_wallet_balances (user_id)
select id from public.vybe_profiles
on conflict (user_id) do nothing;

create or replace function public.vybe_ensure_my_profile(
  p_username text default null,
  p_display_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile_id uuid;
  v_raw_username text;
  v_username text;
  v_fallback_username text;
  v_display_name text;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select p.id into v_profile_id
  from public.vybe_profiles p where p.id = v_user_id;
  if found then return v_profile_id; end if;

  select coalesce(
    p_username,
    u.raw_user_meta_data ->> 'username',
    u.raw_user_meta_data ->> 'preferred_username'
  )
  into v_raw_username
  from auth.users u where u.id = v_user_id;

  v_username := pg_catalog.lower(
    pg_catalog.regexp_replace(coalesce(v_raw_username, ''), '[^a-z0-9._]', '', 'g')
  );

  select coalesce(
    nullif(pg_catalog.btrim(pg_catalog.left(coalesce(p_display_name, u.raw_user_meta_data ->> 'display_name', u.raw_user_meta_data ->> 'full_name', ''), 60)), ''),
    ''
  )
  into v_display_name
  from auth.users u where u.id = v_user_id;

  if pg_catalog.char_length(v_username) between 3 and 30 then
    insert into public.vybe_profiles (id, username, display_name)
    values (v_user_id, v_username, v_display_name)
    on conflict (username) do nothing;

    if found then
      return v_user_id;
    end if;
  end if;

  v_fallback_username := 'user_' || pg_catalog.substr(pg_catalog.replace(v_user_id::text, '-', ''), 1, 24);
  insert into public.vybe_profiles (id, username, display_name)
  values (v_user_id, v_fallback_username, v_display_name)
  on conflict (id) do nothing;

  return v_user_id;
end;
$$;
revoke all on function public.vybe_ensure_my_profile(text, text) from public, anon;
grant execute on function public.vybe_ensure_my_profile(text, text) to authenticated;

create or replace function public.vybe_public_feature_settings()
returns table (
  live_media_enabled boolean,
  media_provider text,
  gift_animations_enabled boolean,
  wallet_store_enabled boolean,
  wallet_purchase_enabled boolean,
  store_notice text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.live_media_enabled,
    s.media_provider,
    s.gift_animations_enabled,
    s.wallet_store_enabled,
    s.wallet_purchase_enabled,
    s.store_notice
  from public.vybe_live_settings s
  where s.singleton = true;
$$;
revoke all on function public.vybe_public_feature_settings() from public;
grant execute on function public.vybe_public_feature_settings() to anon, authenticated;

create or replace function public.vybe_live_stream_viewer_count(p_stream_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.vybe_live_stream_viewers v
  join public.vybe_live_streams s on s.id = v.stream_id
  where v.stream_id = p_stream_id
    and v.left_at is null
    and v.last_seen_at >= pg_catalog.now() - interval '90 seconds'
    and s.status = 'live';
$$;
revoke all on function public.vybe_live_stream_viewer_count(uuid) from public;
grant execute on function public.vybe_live_stream_viewer_count(uuid) to anon, authenticated;

create or replace function public.vybe_start_live_stream(
  p_title text,
  p_cover_url text default null,
  p_category text default 'general'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_media_enabled boolean;
  v_stream_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select live_media_enabled into v_media_enabled
  from public.vybe_live_settings where singleton = true;

  if not coalesce(v_media_enabled, false) then
    raise exception 'Live media provider is not configured' using errcode = '55000';
  end if;

  if not exists (select 1 from public.vybe_profiles p where p.id = v_user_id) then
    raise exception 'VYBE profile required' using errcode = '42501';
  end if;

  insert into public.vybe_live_streams (host_id, title, cover_url, category, status)
  values (v_user_id, pg_catalog.btrim(p_title), p_cover_url, coalesce(nullif(p_category, ''), 'general'), 'live')
  returning id into v_stream_id;

  return v_stream_id;
end;
$$;
revoke all on function public.vybe_start_live_stream(text, text, text) from public, anon;
grant execute on function public.vybe_start_live_stream(text, text, text) to authenticated;

create or replace function public.vybe_end_live_stream(p_stream_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.vybe_live_streams
  set status = 'ended', ended_at = pg_catalog.now()
  where id = p_stream_id
    and status = 'live'
    and (
      host_id = v_user_id
      or public.vybe_current_app_role() = 'owner'
    );

  if not found then
    raise exception 'Active stream not found or access denied' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.vybe_end_live_stream(uuid) from public, anon;
grant execute on function public.vybe_end_live_stream(uuid) to authenticated;

create or replace function public.vybe_join_live_stream(p_stream_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.vybe_live_settings s
    where s.singleton = true and s.live_media_enabled
  ) then
    raise exception 'Live media provider is not configured' using errcode = '55000';
  end if;

  if not exists (
    select 1 from public.vybe_live_streams s
    where s.id = p_stream_id and s.status = 'live'
  ) then
    raise exception 'Live stream not found' using errcode = 'P0002';
  end if;

  insert into public.vybe_live_stream_viewers (stream_id, user_id, joined_at, last_seen_at, left_at)
  values (p_stream_id, v_user_id, pg_catalog.now(), pg_catalog.now(), null)
  on conflict (stream_id, user_id) do update
    set last_seen_at = excluded.last_seen_at, left_at = null;

  select public.vybe_live_stream_viewer_count(p_stream_id) into v_count;
  return v_count;
end;
$$;
revoke all on function public.vybe_join_live_stream(uuid) from public, anon;
grant execute on function public.vybe_join_live_stream(uuid) to authenticated;

create or replace function public.vybe_leave_live_stream(p_stream_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.vybe_live_stream_viewers
  set left_at = pg_catalog.now(), last_seen_at = pg_catalog.now()
  where stream_id = p_stream_id and user_id = auth.uid() and left_at is null;
end;
$$;
revoke all on function public.vybe_leave_live_stream(uuid) from public, anon;
grant execute on function public.vybe_leave_live_stream(uuid) to authenticated;

create or replace function public.vybe_send_live_message(
  p_stream_id uuid,
  p_body text,
  p_client_nonce uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_message_id uuid;
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
  v_message_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_client_nonce is null or pg_catalog.char_length(v_body) not between 1 and 500 then
    raise exception 'Invalid message' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.vybe_live_settings s
    where s.singleton = true and s.live_media_enabled
  ) then
    raise exception 'Live media provider is not configured' using errcode = '55000';
  end if;
  if not exists (
    select 1 from public.vybe_live_streams s
    where s.id = p_stream_id and s.status = 'live'
  ) then
    raise exception 'Live stream not found' using errcode = 'P0002';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 0));

  select id into v_message_id
  from public.vybe_live_stream_messages
  where sender_id = v_user_id and client_nonce = p_client_nonce;
  if found then return v_message_id; end if;

  select count(*)::integer into v_message_count
  from public.vybe_live_stream_messages
  where sender_id = v_user_id and created_at > pg_catalog.now() - interval '15 seconds';
  if v_message_count >= 12 then
    raise exception 'Message rate limit reached' using errcode = 'P0001';
  end if;

  insert into public.vybe_live_stream_messages (stream_id, sender_id, body, client_nonce)
  values (p_stream_id, v_user_id, v_body, p_client_nonce)
  returning id into v_message_id;

  return v_message_id;
end;
$$;
revoke all on function public.vybe_send_live_message(uuid, text, uuid) from public, anon;
grant execute on function public.vybe_send_live_message(uuid, text, uuid) to authenticated;

create or replace function public.vybe_report_live_stream(
  p_stream_id uuid,
  p_reason text,
  p_details text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_report_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (select 1 from public.vybe_live_streams s where s.id = p_stream_id) then
    raise exception 'Stream not found' using errcode = 'P0002';
  end if;

  insert into public.vybe_live_stream_reports (stream_id, reporter_id, reason, details)
  values (
    p_stream_id,
    v_user_id,
    pg_catalog.left(pg_catalog.btrim(coalesce(p_reason, '')), 80),
    pg_catalog.left(nullif(pg_catalog.btrim(coalesce(p_details, '')), ''), 1000)
  )
  on conflict (stream_id, reporter_id) do update
    set reason = excluded.reason, details = excluded.details
  returning id into v_report_id;

  return v_report_id;
end;
$$;
revoke all on function public.vybe_report_live_stream(uuid, text, text) from public, anon;
grant execute on function public.vybe_report_live_stream(uuid, text, text) to authenticated;

create or replace function public.vybe_send_gift(
  p_stream_id uuid,
  p_gift_id uuid,
  p_quantity integer,
  p_idempotency_key uuid
)
returns table (gift_send_id uuid, balance_after bigint, total_tokens bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender_id uuid := auth.uid();
  v_creator_id uuid;
  v_stream_id uuid;
  v_unit_price integer;
  v_total bigint;
  v_balance bigint;
  v_existing_id uuid;
begin
  if v_sender_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_idempotency_key is null or p_quantity is null or p_quantity not between 1 and 99 then
    raise exception 'Invalid gift request' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.vybe_live_settings s
    where s.singleton = true and s.live_media_enabled
  ) then
    raise exception 'Live media provider is not configured' using errcode = '55000';
  end if;

  perform 1 from public.vybe_wallet_balances b where b.user_id = v_sender_id for update;
  if not found then
    raise exception 'Wallet not initialized' using errcode = 'P0002';
  end if;

  select g.id into v_existing_id
  from public.vybe_gift_sends g
  where g.sender_id = v_sender_id and g.idempotency_key = p_idempotency_key;
  if found then
    select b.token_balance into v_balance
    from public.vybe_wallet_balances b where b.user_id = v_sender_id;
    return query
      select v_existing_id, v_balance,
        (select g.total_tokens from public.vybe_gift_sends g where g.id = v_existing_id);
    return;
  end if;

  select s.host_id into v_creator_id
  from public.vybe_live_streams s
  where s.id = p_stream_id and s.status = 'live';
  if not found then
    raise exception 'Live stream not found' using errcode = 'P0002';
  end if;
  if v_creator_id = v_sender_id then
    raise exception 'Self-gifting is not allowed' using errcode = '22023';
  end if;

  select c.token_price into v_unit_price
  from public.vybe_gift_catalog c
  where c.id = p_gift_id and c.is_active;
  if not found then
    raise exception 'Gift is unavailable' using errcode = 'P0002';
  end if;

  v_total := v_unit_price::bigint * p_quantity::bigint;
  select b.token_balance into v_balance
  from public.vybe_wallet_balances b
  where b.user_id = v_sender_id;
  if v_balance < v_total then
    raise exception 'Insufficient VYBE TOKEN balance' using errcode = '23514';
  end if;

  update public.vybe_wallet_balances
  set token_balance = token_balance - v_total,
      updated_at = pg_catalog.now()
  where user_id = v_sender_id
  returning token_balance into v_balance;

  insert into public.vybe_gift_sends
    (stream_id, sender_id, creator_id, gift_id, quantity, unit_token_price, total_tokens, idempotency_key)
  values
    (p_stream_id, v_sender_id, v_creator_id, p_gift_id, p_quantity, v_unit_price, v_total, p_idempotency_key)
  returning id into v_existing_id;

  insert into public.vybe_wallet_transactions
    (user_id, transaction_type, token_delta, balance_after, idempotency_key, gift_send_id, is_test)
  values
    (v_sender_id, 'gift_spend', -v_total, v_balance, p_idempotency_key, v_existing_id, true);

  insert into public.vybe_creator_earnings
    (creator_id, gift_send_id, earned_tokens, cash_value_minor, withdrawal_enabled)
  values
    (v_creator_id, v_existing_id, v_total, 0, false);

  return query select v_existing_id, v_balance, v_total;
end;
$$;
revoke all on function public.vybe_send_gift(uuid, uuid, integer, uuid) from public, anon;
grant execute on function public.vybe_send_gift(uuid, uuid, integer, uuid) to authenticated;

do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array[
      'vybe_live_streams',
      'vybe_live_stream_messages',
      'vybe_gift_sends'
    ] loop
      if not exists (
        select 1 from pg_catalog.pg_publication_tables p
        where p.pubname = 'supabase_realtime'
          and p.schemaname = 'public'
          and p.tablename = v_table
      ) then
        execute pg_catalog.format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end;
$$;
