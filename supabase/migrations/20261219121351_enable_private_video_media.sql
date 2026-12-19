-- Storage-object reads must follow the same owner/profile/follow visibility policy as video rows.
create or replace function public.vybe_can_view_video_path(p_name text)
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
    where v.storage_path = p_name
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

-- Replace the original owner-only SELECT policy for published video files.
drop policy if exists "vybe_video_owner_or_viewable_read" on storage.objects;
create policy "vybe_video_owner_or_viewable_read"
on storage.objects for select to authenticated
using (bucket_id = 'vybe-videos' and public.vybe_can_view_video_path(name));
