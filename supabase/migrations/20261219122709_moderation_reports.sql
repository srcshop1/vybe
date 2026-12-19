-- User video reports and a distinct role-protected moderation queue.
create table public.vybe_video_reports (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.vybe_videos (id) on delete cascade,
  reporter_id uuid not null references public.vybe_profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 80),
  details text check (details is null or char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  reviewed_by uuid references public.vybe_profiles (id) on delete set null,
  reviewed_at timestamptz,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (video_id, reporter_id)
);
create index vybe_video_reports_status_created_idx on public.vybe_video_reports (status, created_at desc);

alter table public.vybe_live_stream_reports
  add column status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  add column reviewed_by uuid references public.vybe_profiles (id) on delete set null,
  add column reviewed_at timestamptz,
  add column resolution_note text check (resolution_note is null or char_length(resolution_note) <= 1000);

create table public.vybe_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  moderator_id uuid not null references public.vybe_profiles (id) on delete restrict,
  report_type text not null check (report_type in ('video', 'live')),
  report_id uuid not null,
  action_code text not null check (action_code in ('open', 'reviewing', 'resolved', 'dismissed', 'video_hidden')),
  note text check (note is null or char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index vybe_moderation_actions_created_idx on public.vybe_moderation_actions (created_at desc);

alter table public.vybe_video_reports enable row level security;
alter table public.vybe_moderation_actions enable row level security;
revoke all on table public.vybe_video_reports, public.vybe_moderation_actions from public, anon, authenticated;
grant select on table public.vybe_video_reports, public.vybe_moderation_actions to authenticated;
grant all on table public.vybe_video_reports, public.vybe_moderation_actions to service_role;

create policy "VYBE reporters and moderators can inspect video reports"
  on public.vybe_video_reports for select to authenticated
  using (reporter_id = (select auth.uid()) or public.vybe_current_app_role() in ('owner', 'moderator'));
create policy "VYBE moderators can inspect the action audit"
  on public.vybe_moderation_actions for select to authenticated
  using (public.vybe_current_app_role() in ('owner', 'moderator'));

create or replace function public.vybe_report_video(p_video_id uuid, p_reason text, p_details text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_owner_id uuid;
  v_report_id uuid;
  v_reason text := pg_catalog.left(pg_catalog.btrim(coalesce(p_reason, '')), 80);
  v_details text := pg_catalog.left(nullif(pg_catalog.btrim(coalesce(p_details, '')), ''), 1000);
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if pg_catalog.char_length(v_reason) < 3 then raise exception 'Choose a report reason' using errcode = '22023'; end if;
  select v.owner_id into v_owner_id from public.vybe_videos v where v.id = p_video_id and v.status = 'published';
  if not found or not public.vybe_can_view_video(p_video_id) then raise exception 'Video unavailable' using errcode = '42501'; end if;
  if v_owner_id = v_user_id then raise exception 'You cannot report your own video' using errcode = '22023'; end if;

  insert into public.vybe_video_reports (video_id, reporter_id, reason, details)
  values (p_video_id, v_user_id, v_reason, v_details)
  on conflict (video_id, reporter_id) do update set
    reason = excluded.reason,
    details = excluded.details,
    status = 'open',
    reviewed_by = null,
    reviewed_at = null,
    resolution_note = null,
    updated_at = pg_catalog.now()
  returning id into v_report_id;
  return v_report_id;
end;
$$;
revoke all on function public.vybe_report_video(uuid, text, text) from public, anon;
grant execute on function public.vybe_report_video(uuid, text, text) to authenticated;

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
  if v_user_id is null or public.vybe_current_app_role() not in ('owner', 'moderator') then raise exception 'Moderator permission required' using errcode = '42501'; end if;
  if p_status not in ('reviewing', 'resolved', 'dismissed') then raise exception 'Invalid report status' using errcode = '22023'; end if;
  if p_hide_video and p_status <> 'resolved' then raise exception 'Only a resolved report may hide a video' using errcode = '22023'; end if;
  update public.vybe_video_reports set status = p_status, reviewed_by = v_user_id,
    reviewed_at = case when p_status in ('resolved', 'dismissed') then pg_catalog.now() else null end,
    resolution_note = v_note, updated_at = pg_catalog.now()
  where id = p_report_id returning video_id into v_video_id;
  if not found then raise exception 'Video report not found' using errcode = 'P0002'; end if;
  if p_hide_video then
    update public.vybe_videos set status = 'under_review', updated_at = pg_catalog.now()
    where id = v_video_id and status = 'published';
  end if;
  insert into public.vybe_moderation_actions (moderator_id, report_type, report_id, action_code, note)
  values (v_user_id, 'video', p_report_id, case when p_hide_video then 'video_hidden' else p_status end, v_note);
end;
$$;
revoke all on function public.vybe_review_video_report(uuid, text, boolean, text) from public, anon;
grant execute on function public.vybe_review_video_report(uuid, text, boolean, text) to authenticated;

create or replace function public.vybe_review_live_report(p_report_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_note text := pg_catalog.left(nullif(pg_catalog.btrim(coalesce(p_note, '')), ''), 1000);
begin
  if v_user_id is null or public.vybe_current_app_role() not in ('owner', 'moderator') then raise exception 'Moderator permission required' using errcode = '42501'; end if;
  if p_status not in ('reviewing', 'resolved', 'dismissed') then raise exception 'Invalid report status' using errcode = '22023'; end if;
  update public.vybe_live_stream_reports set status = p_status, reviewed_by = v_user_id,
    reviewed_at = case when p_status in ('resolved', 'dismissed') then pg_catalog.now() else null end,
    resolution_note = v_note
  where id = p_report_id;
  if not found then raise exception 'Live report not found' using errcode = 'P0002'; end if;
  insert into public.vybe_moderation_actions (moderator_id, report_type, report_id, action_code, note)
  values (v_user_id, 'live', p_report_id, p_status, v_note);
end;
$$;
revoke all on function public.vybe_review_live_report(uuid, text, text) from public, anon;
grant execute on function public.vybe_review_live_report(uuid, text, text) to authenticated;
