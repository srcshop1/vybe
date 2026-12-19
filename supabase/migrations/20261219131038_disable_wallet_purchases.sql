-- Purchases and withdrawals remain disabled until payment and compliance
-- safeguards are deliberately introduced in a future migration.
update public.vybe_live_settings
set wallet_purchase_enabled = false,
    updated_at = pg_catalog.now()
where wallet_purchase_enabled is distinct from false;

alter table public.vybe_live_settings
  add constraint vybe_wallet_purchases_disabled
  check (wallet_purchase_enabled = false);

-- Keep the existing RPC signature for deployed clients, but reject any request
-- to enable purchases and always persist the disabled value.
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
declare
  v_provider text;
begin
  if auth.uid() is null or public.vybe_current_app_role() <> 'owner' then
    raise exception 'Owner permission required' using errcode = '42501';
  end if;
  if p_wallet_purchase_enabled is distinct from false then
    raise exception 'Wallet purchases are disabled' using errcode = '55000';
  end if;
  if p_store_notice is null
    or pg_catalog.char_length(pg_catalog.btrim(p_store_notice)) < 1
    or pg_catalog.char_length(p_store_notice) > 300 then
    raise exception 'Store notice must be 1 to 300 characters' using errcode = '22023';
  end if;

  select s.media_provider into v_provider
  from public.vybe_live_settings s
  where s.singleton = true;

  if p_live_media_enabled and v_provider = 'unconfigured' then
    raise exception 'Configure a streaming provider before enabling live media' using errcode = '55000';
  end if;

  update public.vybe_live_settings
  set live_media_enabled = p_live_media_enabled,
      gift_animations_enabled = p_gift_animations_enabled,
      wallet_store_enabled = p_wallet_store_enabled,
      wallet_purchase_enabled = false,
      store_notice = pg_catalog.btrim(p_store_notice),
      updated_at = pg_catalog.now()
  where singleton = true;
end;
$$;

revoke all on function public.vybe_owner_update_live_settings(boolean, boolean, boolean, boolean, text)
  from public, anon;
grant execute on function public.vybe_owner_update_live_settings(boolean, boolean, boolean, boolean, text)
  to authenticated;
