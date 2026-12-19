-- VYBE social core: protected video storage, following, likes, comments and view accounting.
-- All objects are VYBE-prefixed to preserve the existing TrapRoom application.

create type public.vybe_video_visibility as enum ('public', 'followers', 'private');
create type public.vybe_video_status as enum ('published', 'hidden', 'under_review');

create table public.vybe_follows (
  follower_id uuid not null references public.vybe_profiles (id) on delete cascade,
  followed_id uuid not null references public.vybe_profiles (id) on delete cascade,
  status text not null default 'accepted' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create index vybe_follows_followed_status_idx on public.vybe_follows (followed_id, status, created_at desc);

create table public.vybe_videos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.vybe_profiles (id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) <= 1024),
  thumbnail_path text check (thumbnail_path is null or char_length(thumbnail_path) <= 1024),
  caption text not null default '' check (char_length(caption) <= 2200),
  visibility public.vybe_video_visibility not null default 'public',
  status public.vybe_video_status not null default 'published',
  duration_seconds numeric(7,2) check (duration_seconds is null or duration_seconds between 0 and 600),
  comments_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vybe_videos_feed_idx on public.vybe_videos (status, created_at desc);
create index vybe_videos_owner_idx on public.vybe_videos (owner_id, created_at desc);

create table public.vybe_video_likes (
  video_id uuid not null references public.vybe_videos (id) on delete cascade,
  user_id uuid not null references public.vybe_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (video_id, user_id)
);
create index vybe_video_likes_user_idx on public.vybe_video_likes (user_id, created_at desc);

create table public.vybe_video_comments (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.vybe_videos (id) on delete cascade,
  user_id uuid not null references public.vybe_profiles (id) on delete cascade,
  parent_id uuid references public.vybe_video_comments (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  is_hidden boolean not null default false,
  is_pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vybe_video_comments_video_created_idx on public.vybe_video_comments (video_id, created_at desc);

create or replace function public.vybe_validate_comment_parent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_id is not null and not exists (
    select 1 from public.vybe_video_comments c
    where c.id = new.parent_id and c.video_id = new.video_id
  ) then
    raise exception 'Reply parent must belong to the same video' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.vybe_validate_comment_parent() from public, anon, authenticated;
create trigger vybe_comments_validate_parent
  before insert on public.vybe_video_comments
  for each row execute function public.vybe_validate_comment_parent();

create table public.vybe_video_views (
  video_id uuid not null references public.vybe_videos (id) on delete cascade,
  user_id uuid not null references public.vybe_profiles (id) on delete cascade,
  viewed_on date not null default current_date,
  watch_ms integer not null default 0 check (watch_ms between 0 and 3600000),
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (video_id, user_id, viewed_on)
);
create index vybe_video_views_user_idx on public.vybe_video_views (user_id, updated_at desc);

-- Create an isolated private bucket; signed URLs are issued only when the
-- user's RLS-visible video row permits access.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vybe-videos',
  'vybe-videos',
  false,
  52428800,
  array['video/mp4', 'video/webm', 'video/quicktime']::text[]
)
on conflict (id) do nothing;

alter table public.vybe_follows enable row level security;
alter table public.vybe_videos enable row level security;
alter table public.vybe_video_likes enable row level security;
alter table public.vybe_video_comments enable row level security;
alter table public.vybe_video_views enable row level security;

revoke all on table public.vybe_follows, public.vybe_videos, public.vybe_video_likes, public.vybe_video_comments, public.vybe_video_views
  from public, anon, authenticated;
grant all on table public.vybe_follows, public.vybe_videos, public.vybe_video_likes, public.vybe_video_comments, public.vybe_video_views to service_role;

grant select on table public.vybe_follows to authenticated;
grant insert (follower_id, followed_id) on public.vybe_follows to authenticated;
grant delete on public.vybe_follows to authenticated;

grant select on table public.vybe_videos to anon, authenticated;
grant insert (owner_id, storage_path, thumbnail_path, caption, visibility, duration_seconds, comments_enabled)
  on public.vybe_videos to authenticated;
grant update (caption, visibility, thumbnail_path, comments_enabled)
  on public.vybe_videos to authenticated;
grant delete on public.vybe_videos to authenticated;

grant select on table public.vybe_video_likes to anon, authenticated;
grant insert (video_id, user_id) on public.vybe_video_likes to authenticated;
grant delete on public.vybe_video_likes to authenticated;

grant select on table public.vybe_video_comments to anon, authenticated;
grant insert (video_id, user_id, parent_id, body) on public.vybe_video_comments to authenticated;
grant update (body) on public.vybe_video_comments to authenticated;
grant delete on public.vybe_video_comments to authenticated;

grant select on table public.vybe_video_views to authenticated;

create or replace function public.vybe_can_view_video(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.vybe_videos v
    join public.vybe_profiles owner_profile on owner_profile.id = v.owner_id
    where v.id = p_video_id
      and v.status = 'published'
      and (
        v.owner_id = (select auth.uid())
        or (
          v.visibility = 'public'
          and not owner_profile.is_private
        )
        or (
          v.visibility = 'followers'
          and exists (
            select 1 from public.vybe_follows f
            where f.follower_id = (select auth.uid())
              and f.followed_id = v.owner_id
              and f.status = 'accepted'
          )
        )
      )
  );
$$;
revoke all on function public.vybe_can_view_video(uuid) from public;
grant execute on function public.vybe_can_view_video(uuid) to anon, authenticated;

-- A private profile is visible to its accepted followers, not to everyone.
drop policy if exists "VYBE public profiles are readable; private profiles are owner-only" on public.vybe_profiles;
create policy "VYBE profiles are visible to the owner, public, and accepted followers"
  on public.vybe_profiles for select to anon, authenticated
  using (
    not is_private
    or id = (select auth.uid())
    or exists (
      select 1 from public.vybe_follows f
      where f.follower_id = (select auth.uid())
        and f.followed_id = id
        and f.status = 'accepted'
    )
  );

create policy "VYBE users see their own follow edges"
  on public.vybe_follows for select to authenticated
  using (follower_id = (select auth.uid()) or followed_id = (select auth.uid()));
create policy "VYBE users can create only their own follow requests"
  on public.vybe_follows for insert to authenticated
  with check (follower_id = (select auth.uid()));
create policy "VYBE users can remove only their own follow edge"
  on public.vybe_follows for delete to authenticated
  using (follower_id = (select auth.uid()) or followed_id = (select auth.uid()));

create policy "VYBE visible videos are readable"
  on public.vybe_videos for select to anon, authenticated
  using (public.vybe_can_view_video(id));
create policy "VYBE users publish only uploaded files under their own folder"
  on public.vybe_videos for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and split_part(storage_path, '/', 1) = (select auth.uid())::text
    and exists (
      select 1 from storage.objects o
      where o.bucket_id = 'vybe-videos'
        and o.name = storage_path
    )
  );
create policy "VYBE users edit only their own video metadata"
  on public.vybe_videos for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy "VYBE users delete only their own videos"
  on public.vybe_videos for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy "VYBE likes are readable only with the video"
  on public.vybe_video_likes for select to anon, authenticated
  using (public.vybe_can_view_video(video_id));
create policy "VYBE users like as themselves"
  on public.vybe_video_likes for insert to authenticated
  with check (user_id = (select auth.uid()) and public.vybe_can_view_video(video_id));
create policy "VYBE users remove only their own likes"
  on public.vybe_video_likes for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "VYBE comments follow video visibility"
  on public.vybe_video_comments for select to anon, authenticated
  using (
    public.vybe_can_view_video(video_id)
    and (
      not is_hidden
      or user_id = (select auth.uid())
      or exists (select 1 from public.vybe_videos v where v.id = video_id and v.owner_id = (select auth.uid()))
    )
  );
create policy "VYBE users comment as themselves on visible comment-enabled videos"
  on public.vybe_video_comments for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.vybe_can_view_video(video_id)
    and exists (select 1 from public.vybe_videos v where v.id = video_id and v.comments_enabled)
  );
create policy "VYBE users edit only their own comments"
  on public.vybe_video_comments for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "VYBE users delete only their own comments"
  on public.vybe_video_comments for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "VYBE users and video owners can read view aggregates source"
  on public.vybe_video_views for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.vybe_videos v where v.id = video_id and v.owner_id = (select auth.uid()))
  );

create policy "VYBE authenticated users upload only into their own video folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'vybe-videos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "VYBE video owners can read or sign their own uploads"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'vybe-videos'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (select 1 from public.vybe_videos v where v.storage_path = name and public.vybe_can_view_video(v.id))
      or exists (select 1 from public.vybe_videos v where v.thumbnail_path = name and public.vybe_can_view_video(v.id))
    )
  );
create policy "VYBE public viewers can sign visible published video files"
  on storage.objects for select to anon
  using (
    bucket_id = 'vybe-videos'
    and (
      exists (select 1 from public.vybe_videos v where v.storage_path = name and public.vybe_can_view_video(v.id))
      or exists (select 1 from public.vybe_videos v where v.thumbnail_path = name and public.vybe_can_view_video(v.id))
    )
  );
create policy "VYBE video owners can update their own uploads"
  on storage.objects for update to authenticated
  using (bucket_id = 'vybe-videos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'vybe-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "VYBE video owners can remove their own uploads"
  on storage.objects for delete to authenticated
  using (bucket_id = 'vybe-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create or replace function public.vybe_set_follow_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_private boolean;
begin
  select p.is_private into v_private from public.vybe_profiles p where p.id = new.followed_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
  new.status := case when v_private then 'pending' else 'accepted' end;
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;
revoke all on function public.vybe_set_follow_status() from public, anon, authenticated;
create trigger vybe_follow_status_before_insert
  before insert on public.vybe_follows
  for each row execute function public.vybe_set_follow_status();

create or replace function public.vybe_accept_follow_request(p_follower_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  update public.vybe_follows
  set status = 'accepted', updated_at = pg_catalog.now()
  where follower_id = p_follower_id and followed_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Follow request not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.vybe_accept_follow_request(uuid) from public, anon;
grant execute on function public.vybe_accept_follow_request(uuid) to authenticated;

create or replace function public.vybe_record_video_view(
  p_video_id uuid,
  p_watch_ms integer,
  p_completed boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_watch_ms is null or p_watch_ms not between 0 and 3600000 then raise exception 'Invalid watch duration' using errcode = '22023'; end if;
  if not public.vybe_can_view_video(p_video_id) then raise exception 'Video unavailable' using errcode = '42501'; end if;
  insert into public.vybe_video_views (video_id, user_id, viewed_on, watch_ms, completed)
  values (p_video_id, v_user_id, current_date, p_watch_ms, coalesce(p_completed, false))
  on conflict (video_id, user_id, viewed_on) do update
    set watch_ms = greatest(public.vybe_video_views.watch_ms, excluded.watch_ms),
        completed = public.vybe_video_views.completed or excluded.completed,
        updated_at = pg_catalog.now();
end;
$$;
revoke all on function public.vybe_record_video_view(uuid, integer, boolean) from public, anon;
grant execute on function public.vybe_record_video_view(uuid, integer, boolean) to authenticated;

create or replace function public.vybe_video_stats(p_video_ids uuid[])
returns table (video_id uuid, like_count bigint, comment_count bigint, view_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id,
    (select count(*) from public.vybe_video_likes l where l.video_id = v.id),
    (select count(*) from public.vybe_video_comments c where c.video_id = v.id and not c.is_hidden),
    (select count(*) from public.vybe_video_views w where w.video_id = v.id)
  from public.vybe_videos v
  where v.id = any(coalesce(p_video_ids, array[]::uuid[]))
    and public.vybe_can_view_video(v.id)
  limit 100;
$$;
revoke all on function public.vybe_video_stats(uuid[]) from public;
grant execute on function public.vybe_video_stats(uuid[]) to anon, authenticated;

-- Storage reads are governed by the RLS policies above. No public bucket is used.
