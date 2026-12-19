-- A dismissal reverses an earlier review hide, while resolved reports may
-- place a published video into the review state.
create or replace function public.vybe_review_video_report(p_report_id uuid, p_status text, p_hide_video boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_video_id uuid;
  v_note text := pg_catalog.left(nullif(pg_catalog.btrim(coalesce(p_note, '')), ''), 1000);
begin
  if v_user_id is null or public.vybe_current_app_role() not in ('owner', 'moderator') then
    raise exception 'Moderator permission required' using errcode = '42501';
  end if;
  if p_status not in ('reviewing', 'resolved', 'dismissed') then
    raise exception 'Invalid report status' using errcode = '22023';
  end if;
  if p_hide_video and p_status <> 'resolved' then
    raise exception 'Only a resolved report may hide a video' using errcode = '22023';
  end if;

  update public.vybe_video_reports set
    status = p_status,
    reviewed_by = v_user_id,
    reviewed_at = case when p_status in ('resolved', 'dismissed') then pg_catalog.now() else null end,
    resolution_note = v_note,
    updated_at = pg_catalog.now()
  where id = p_report_id
  returning video_id into v_video_id;
  if not found then raise exception 'Video report not found' using errcode = 'P0002'; end if;

  if p_hide_video then
    update public.vybe_videos set status = 'under_review', updated_at = pg_catalog.now()
    where id = v_video_id and status = 'published';
  elsif p_status = 'dismissed' then
    update public.vybe_videos set status = 'published', updated_at = pg_catalog.now()
    where id = v_video_id and status = 'under_review';
  end if;

  insert into public.vybe_moderation_actions (moderator_id, report_type, report_id, action_code, note)
  values (v_user_id, 'video', p_report_id, case when p_hide_video then 'video_hidden' else p_status end, v_note);
end;
$$;
revoke all on function public.vybe_review_video_report(uuid, text, boolean, text) from public, anon;
grant execute on function public.vybe_review_video_report(uuid, text, boolean, text) to authenticated;
