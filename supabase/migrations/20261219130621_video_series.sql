-- Creator-owned ordered video collections (series).
create table public.vybe_video_series (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.vybe_profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  visibility public.vybe_video_visibility not null default 'public',
  status text not null default 'published' check (status in ('draft', 'published')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vybe_video_series_owner_recent_idx on public.vybe_video_series (owner_id, created_at desc);
create index vybe_video_series_discover_idx on public.vybe_video_series (status, visibility, created_at desc);

create table public.vybe_series_videos (
  series_id uuid not null references public.vybe_video_series (id) on delete cascade,
  video_id uuid not null references public.vybe_videos (id) on delete cascade,
  position integer not null check (position > 0),
  added_at timestamptz not null default now(),
  primary key (series_id, video_id),
  unique (series_id, position)
);
create index vybe_series_videos_order_idx on public.vybe_series_videos (series_id, position);

alter table public.vybe_video_series enable row level security;
alter table public.vybe_series_videos enable row level security;
revoke all on table public.vybe_video_series, public.vybe_series_videos from public, anon, authenticated;
grant select on table public.vybe_video_series, public.vybe_series_videos to anon, authenticated;
grant insert (owner_id, title, description, visibility) on public.vybe_video_series to authenticated;
grant update (title, description, visibility, status) on public.vybe_video_series to authenticated;
grant delete on public.vybe_video_series to authenticated;
grant insert (series_id, video_id, position) on public.vybe_series_videos to authenticated;
grant update (position) on public.vybe_series_videos to authenticated;
grant delete on public.vybe_series_videos to authenticated;
grant all on table public.vybe_video_series, public.vybe_series_videos to service_role;

create or replace function public.vybe_can_view_series(p_series_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.vybe_video_series s
    join public.vybe_profiles owner_profile on owner_profile.id = s.owner_id
    where s.id = p_series_id
      and (
        s.owner_id = (select auth.uid())
        or (
          s.status = 'published'
          and (
            (s.visibility = 'public' and (not owner_profile.is_private or exists (
              select 1 from public.vybe_follows f
              where f.follower_id = (select auth.uid()) and f.followed_id = s.owner_id and f.status = 'accepted'
            )))
            or (s.visibility = 'followers' and exists (
              select 1 from public.vybe_follows f
              where f.follower_id = (select auth.uid()) and f.followed_id = s.owner_id and f.status = 'accepted'
            ))
          )
        )
      )
  );
$$;
revoke all on function public.vybe_can_view_series(uuid) from public;
grant execute on function public.vybe_can_view_series(uuid) to anon, authenticated;

create policy "VYBE visible series are readable"
  on public.vybe_video_series for select to anon, authenticated
  using (public.vybe_can_view_series(id));
create policy "VYBE users create their own series"
  on public.vybe_video_series for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "VYBE users edit only their own series"
  on public.vybe_video_series for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy "VYBE users delete only their own series"
  on public.vybe_video_series for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy "VYBE visible series entries require visible videos"
  on public.vybe_series_videos for select to anon, authenticated
  using (public.vybe_can_view_series(series_id) and public.vybe_can_view_video(video_id));
create policy "VYBE users add only their own videos to their own series"
  on public.vybe_series_videos for insert to authenticated
  with check (
    exists (select 1 from public.vybe_video_series s where s.id = series_id and s.owner_id = (select auth.uid()))
    and exists (select 1 from public.vybe_videos v where v.id = video_id and v.owner_id = (select auth.uid()) and v.status = 'published')
  );
create policy "VYBE users reorder only their own series entries"
  on public.vybe_series_videos for update to authenticated
  using (exists (select 1 from public.vybe_video_series s where s.id = series_id and s.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.vybe_video_series s where s.id = series_id and s.owner_id = (select auth.uid())));
create policy "VYBE users remove entries from their own series"
  on public.vybe_series_videos for delete to authenticated
  using (exists (select 1 from public.vybe_video_series s where s.id = series_id and s.owner_id = (select auth.uid())));

create or replace function public.vybe_create_series(
  p_title text,
  p_description text default '',
  p_visibility public.vybe_video_visibility default 'public',
  p_video_ids uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_series_id uuid;
  v_video_count integer;
  v_requested_count integer := coalesce(pg_catalog.cardinality(p_video_ids), 0);
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if pg_catalog.char_length(pg_catalog.btrim(coalesce(p_title, ''))) not between 1 and 100 then raise exception 'Series title must be between 1 and 100 characters' using errcode = '22023'; end if;
  if pg_catalog.char_length(coalesce(p_description, '')) > 1000 then raise exception 'Series description is too long' using errcode = '22023'; end if;
  if v_requested_count > 30 then raise exception 'A series can contain at most 30 videos' using errcode = '22023'; end if;
  if not exists (select 1 from public.vybe_profiles p where p.id = v_user_id) then raise exception 'VYBE profile required' using errcode = '42501'; end if;

  select count(*)::integer into v_video_count
  from public.vybe_videos v
  where v.id = any(coalesce(p_video_ids, array[]::uuid[]))
    and v.owner_id = v_user_id and v.status = 'published';
  if v_video_count <> v_requested_count then raise exception 'Only your published videos can be added to a series' using errcode = '42501'; end if;

  insert into public.vybe_video_series (owner_id, title, description, visibility, status)
  values (v_user_id, pg_catalog.btrim(p_title), pg_catalog.btrim(coalesce(p_description, '')), p_visibility, 'published')
  returning id into v_series_id;

  insert into public.vybe_series_videos (series_id, video_id, position)
  select v_series_id, selected.video_id, selected.ordinality::integer
  from unnest(coalesce(p_video_ids, array[]::uuid[])) with ordinality as selected(video_id, ordinality);
  return v_series_id;
end;
$$;
revoke all on function public.vybe_create_series(text, text, public.vybe_video_visibility, uuid[]) from public, anon;
grant execute on function public.vybe_create_series(text, text, public.vybe_video_visibility, uuid[]) to authenticated;

create or replace function public.vybe_series_add_video(p_series_id uuid, p_video_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_position integer;
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform 1 from public.vybe_video_series s where s.id = p_series_id and s.owner_id = v_user_id for update;
  if not found then raise exception 'Series not found or access denied' using errcode = '42501'; end if;
  if not exists (select 1 from public.vybe_videos v where v.id = p_video_id and v.owner_id = v_user_id and v.status = 'published') then
    raise exception 'Only your published videos can be added to a series' using errcode = '42501';
  end if;
  select coalesce(max(sv.position), 0) + 1 into v_position from public.vybe_series_videos sv where sv.series_id = p_series_id;
  if v_position > 30 then raise exception 'A series can contain at most 30 videos' using errcode = '22023'; end if;
  insert into public.vybe_series_videos (series_id, video_id, position) values (p_series_id, p_video_id, v_position);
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
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not exists (select 1 from public.vybe_video_series s where s.id = p_series_id and s.owner_id = auth.uid()) then raise exception 'Series not found or access denied' using errcode = '42501'; end if;
  delete from public.vybe_series_videos where series_id = p_series_id and video_id = p_video_id;
end;
$$;
revoke all on function public.vybe_series_remove_video(uuid, uuid) from public, anon;
grant execute on function public.vybe_series_remove_video(uuid, uuid) to authenticated;
