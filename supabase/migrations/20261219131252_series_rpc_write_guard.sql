-- Keep series ordering and limits behind the validated, serialized RPCs.
revoke update on table public.vybe_series_videos from public, anon, authenticated;
revoke update (position) on table public.vybe_series_videos from public, anon, authenticated;
revoke delete on table public.vybe_series_videos from public, anon, authenticated;

drop policy if exists "VYBE users reorder only their own series entries"
  on public.vybe_series_videos;
drop policy if exists "VYBE users remove entries from their own series"
  on public.vybe_series_videos;

create or replace function public.vybe_series_add_video(p_series_id uuid, p_video_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_position integer;
  v_video_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  perform 1
  from public.vybe_video_series s
  where s.id = p_series_id and s.owner_id = v_user_id
  for update;
  if not found then
    raise exception 'Series not found or access denied' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.vybe_videos v
    where v.id = p_video_id and v.owner_id = v_user_id and v.status = 'published'
  ) then
    raise exception 'Only your published videos can be added to a series' using errcode = '42501';
  end if;

  select count(*)::integer, coalesce(max(sv.position), 0) + 1
  into v_video_count, v_position
  from public.vybe_series_videos sv
  where sv.series_id = p_series_id;
  if v_video_count >= 30 then
    raise exception 'A series can contain at most 30 videos' using errcode = '22023';
  end if;

  insert into public.vybe_series_videos (series_id, video_id, position)
  values (p_series_id, p_video_id, v_position);
end;
$$;
revoke all on function public.vybe_series_add_video(uuid, uuid) from public, anon;
grant execute on function public.vybe_series_add_video(uuid, uuid) to authenticated;

create or replace function public.vybe_series_remove_video(p_series_id uuid, p_video_id uuid)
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

  perform 1
  from public.vybe_video_series s
  where s.id = p_series_id and s.owner_id = v_user_id
  for update;
  if not found then
    raise exception 'Series not found or access denied' using errcode = '42501';
  end if;

  delete from public.vybe_series_videos sv
  where sv.series_id = p_series_id and sv.video_id = p_video_id;

  -- Move all remaining rows into a temporary disjoint range, then compact the
  -- positions so later additions still append cleanly after a middle removal.
  update public.vybe_series_videos sv
  set position = sv.position + 30
  where sv.series_id = p_series_id;

  with ranked as (
    select sv.series_id,
           sv.video_id,
           pg_catalog.row_number() over (order by sv.position, sv.added_at, sv.video_id)::integer as new_position
    from public.vybe_series_videos sv
    where sv.series_id = p_series_id
  )
  update public.vybe_series_videos sv
  set position = ranked.new_position
  from ranked
  where sv.series_id = ranked.series_id and sv.video_id = ranked.video_id;
end;
$$;
revoke all on function public.vybe_series_remove_video(uuid, uuid) from public, anon;
grant execute on function public.vybe_series_remove_video(uuid, uuid) to authenticated;
