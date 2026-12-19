-- Public-safe aggregate profile statistics. Private profile counts are returned
-- only to the owner or an accepted follower.
create or replace function public.vybe_profile_stats(p_profile_id uuid)
returns table (
  follower_count bigint,
  following_count bigint,
  video_count bigint,
  total_likes bigint,
  joined_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.vybe_follows f where f.followed_id = p.id and f.status = 'accepted'),
    (select count(*) from public.vybe_follows f where f.follower_id = p.id and f.status = 'accepted'),
    (select count(*) from public.vybe_videos v where v.owner_id = p.id and v.status = 'published'),
    (select count(*)
      from public.vybe_video_likes l
      join public.vybe_videos v on v.id = l.video_id
      where v.owner_id = p.id and v.status = 'published'),
    p.created_at
  from public.vybe_profiles p
  where p.id = p_profile_id
    and (
      not p.is_private
      or p.id = (select auth.uid())
      or exists (
        select 1 from public.vybe_follows f
        where f.follower_id = (select auth.uid())
          and f.followed_id = p.id
          and f.status = 'accepted'
      )
    );
$$;
revoke all on function public.vybe_profile_stats(uuid) from public;
grant execute on function public.vybe_profile_stats(uuid) to anon, authenticated;
