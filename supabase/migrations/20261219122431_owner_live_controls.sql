-- Owner-only live settings and gift presentation controls. These controls do
-- not create a payment integration or enable real-money collection.

grant select on table public.vybe_live_settings to authenticated;
create policy "VYBE owners can inspect live settings"
  on public.vybe_live_settings for select to authenticated
  using (public.vybe_current_app_role() = 'owner');

create policy "VYBE owners can inspect inactive gift settings"
  on public.vybe_gift_catalog for select to authenticated
  using (public.vybe_current_app_role() = 'owner');
create policy "VYBE owners can inspect disabled animation tiers"
  on public.vybe_gift_animation_tiers for select to authenticated
  using (public.vybe_current_app_role() = 'owner');
create policy "VYBE owners can inspect inactive coin packages"
  on public.vybe_coin_packages for select to authenticated
  using (public.vybe_current_app_role() = 'owner');

create or replace function public.vybe_owner_update_live_settings(
  p_live_media_enabled boolean,
  p_gift_animations_enabled boolean,
  p_wallet_store_enabled boolean,
  p_wallet_purchase_enabled boolean,
  p_store_notice text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_provider text;
begin
  if auth.uid() is null or public.vybe_current_app_role() <> 'owner' then
    raise exception 'Owner permission required' using errcode = '42501';
  end if;
  if p_store_notice is null or pg_catalog.char_length(pg_catalog.btrim(p_store_notice)) < 1 or pg_catalog.char_length(p_store_notice) > 300 then
    raise exception 'Store notice must be 1 to 300 characters' using errcode = '22023';
  end if;
  select s.media_provider into v_provider from public.vybe_live_settings s where s.singleton = true;
  if p_live_media_enabled and v_provider = 'unconfigured' then
    raise exception 'Configure a streaming provider before enabling live media' using errcode = '55000';
  end if;

  update public.vybe_live_settings set
    live_media_enabled = p_live_media_enabled,
    gift_animations_enabled = p_gift_animations_enabled,
    wallet_store_enabled = p_wallet_store_enabled,
    wallet_purchase_enabled = p_wallet_purchase_enabled,
    store_notice = pg_catalog.btrim(p_store_notice),
    updated_at = pg_catalog.now()
  where singleton = true;
end;
$$;
revoke all on function public.vybe_owner_update_live_settings(boolean, boolean, boolean, boolean, text) from public, anon;
grant execute on function public.vybe_owner_update_live_settings(boolean, boolean, boolean, boolean, text) to authenticated;

create or replace function public.vybe_owner_update_gift(
  p_gift_id uuid,
  p_animation_key text,
  p_animation_duration_ms integer,
  p_animation_size_percent integer,
  p_sound_effect_url text,
  p_animation_level text,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.vybe_current_app_role() <> 'owner' then
    raise exception 'Owner permission required' using errcode = '42501';
  end if;
  if p_animation_key is null or p_animation_key !~ '^[a-z0-9_-]{2,60}$' then
    raise exception 'Invalid animation key' using errcode = '22023';
  end if;
  if p_animation_level not in ('common', 'rare', 'epic', 'legendary', 'mythic') then
    raise exception 'Invalid animation level' using errcode = '22023';
  end if;
  if p_sound_effect_url is not null and (pg_catalog.char_length(p_sound_effect_url) > 2048 or p_sound_effect_url !~ '^https://') then
    raise exception 'Sound URL must be a valid HTTPS URL' using errcode = '22023';
  end if;
  update public.vybe_gift_catalog set
    animation_key = p_animation_key,
    animation_duration_ms = p_animation_duration_ms,
    animation_size_percent = p_animation_size_percent,
    sound_effect_url = p_sound_effect_url,
    rarity = p_animation_level::public.vybe_gift_rarity,
    is_active = p_is_active,
    updated_at = pg_catalog.now()
  where id = p_gift_id;
  if not found then raise exception 'Gift not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.vybe_owner_update_gift(uuid, text, integer, integer, text, text, boolean) from public, anon;
grant execute on function public.vybe_owner_update_gift(uuid, text, integer, integer, text, text, boolean) to authenticated;

create or replace function public.vybe_owner_update_animation_tier(
  p_tier_code text,
  p_minimum_tokens integer,
  p_maximum_tokens integer,
  p_animation_key text,
  p_animation_duration_ms integer,
  p_animation_size_percent integer,
  p_sound_effect_url text,
  p_overlay_enabled boolean,
  p_is_enabled boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.vybe_current_app_role() <> 'owner' then
    raise exception 'Owner permission required' using errcode = '42501';
  end if;
  if p_animation_key is null or p_animation_key !~ '^[a-z0-9_-]{2,60}$' then
    raise exception 'Invalid animation key' using errcode = '22023';
  end if;
  if p_sound_effect_url is not null and (pg_catalog.char_length(p_sound_effect_url) > 2048 or p_sound_effect_url !~ '^https://') then
    raise exception 'Sound URL must be a valid HTTPS URL' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.vybe_gift_animation_tiers t
    where t.tier_code <> p_tier_code
      and p_minimum_tokens <= coalesce(t.maximum_tokens, 2147483647)
      and t.minimum_tokens <= coalesce(p_maximum_tokens, 2147483647)
  ) then
    raise exception 'Animation tier token ranges cannot overlap' using errcode = '23P01';
  end if;

  update public.vybe_gift_animation_tiers set
    minimum_tokens = p_minimum_tokens,
    maximum_tokens = p_maximum_tokens,
    animation_key = p_animation_key,
    animation_duration_ms = p_animation_duration_ms,
    animation_size_percent = p_animation_size_percent,
    sound_effect_url = p_sound_effect_url,
    overlay_enabled = p_overlay_enabled,
    is_enabled = p_is_enabled,
    updated_at = pg_catalog.now()
  where tier_code = p_tier_code;
  if not found then raise exception 'Animation tier not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.vybe_owner_update_animation_tier(text, integer, integer, text, integer, integer, text, boolean, boolean) from public, anon;
grant execute on function public.vybe_owner_update_animation_tier(text, integer, integer, text, integer, integer, text, boolean, boolean) to authenticated;
