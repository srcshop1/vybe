-- Keep private profile content and profile aggregates aligned with the same visibility check.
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
          and (
            not owner_profile.is_private
            or exists (
              select 1 from public.vybe_follows f
              where f.follower_id = (select auth.uid())
                and f.followed_id = v.owner_id
                and f.status = 'accepted'
            )
          )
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
    (select count(*) from public.vybe_videos v where v.owner_id = p.id and public.vybe_can_view_video(v.id)),
    (select count(*) from public.vybe_video_likes l join public.vybe_videos v on v.id = l.video_id where v.owner_id = p.id and public.vybe_can_view_video(v.id)),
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
