-- Series entries must be inserted through the validated RPCs so the 30-video
-- cap and per-series lock cannot be bypassed with direct PostgREST inserts.
revoke insert on table public.vybe_series_videos from public, anon, authenticated;
revoke insert (series_id, video_id, position)
  on table public.vybe_series_videos
  from public, anon, authenticated;

drop policy if exists "VYBE users add only their own videos to their own series"
  on public.vybe_series_videos;
