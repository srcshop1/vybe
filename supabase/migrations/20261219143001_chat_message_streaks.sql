-- A conversation streak requires one message from each participant on each
-- consecutive UTC calendar day. Three mutual days start the streak; a missed
-- day expires it for both participants. UTC is the shared day boundary so both
-- sides always see the same result, regardless of their device time settings.
create or replace function public.vybe_get_conversation_streak(p_conversation_id uuid)
returns table (
  streak_days integer,
  qualifying_days integer,
  current_user_messaged_today boolean,
  other_user_messaged_today boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_today date := (pg_catalog.now() at time zone 'UTC')::date;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not exists (
    select 1
    from public.vybe_conversations c
    where c.id = p_conversation_id
      and (c.participant_low = v_user_id or c.participant_high = v_user_id)
  ) then
    raise exception 'Conversation unavailable' using errcode = '42501';
  end if;

  return query
  with daily_activity as (
    select
      (m.created_at at time zone 'UTC')::date as activity_day,
      pg_catalog.bool_or(m.sender_id = c.participant_low) as low_participant_sent,
      pg_catalog.bool_or(m.sender_id = c.participant_high) as high_participant_sent
    from public.vybe_messages m
    join public.vybe_conversations c on c.id = m.conversation_id
    where m.conversation_id = p_conversation_id
    group by (m.created_at at time zone 'UTC')::date
  ), mutual_days as (
    select activity_day
    from daily_activity
    where low_participant_sent and high_participant_sent
  ), ranked_days as (
    select
      activity_day,
      activity_day - pg_catalog.row_number() over (order by activity_day)::integer as run_group
    from mutual_days
  ), streak_runs as (
    select
      run_group,
      pg_catalog.count(*)::integer as run_length,
      pg_catalog.max(activity_day) as last_mutual_day
    from ranked_days
    group by run_group
  ), latest_run as (
    select run_length, last_mutual_day
    from streak_runs
    order by last_mutual_day desc
    limit 1
  ), today_activity as (
    select
      coalesce(pg_catalog.bool_or(m.sender_id = v_user_id), false) as user_sent,
      coalesce(pg_catalog.bool_or(m.sender_id <> v_user_id), false) as other_sent
    from public.vybe_messages m
    where m.conversation_id = p_conversation_id
      and (m.created_at at time zone 'UTC')::date = v_today
  )
  select
    case
      when r.run_length >= 3 and r.last_mutual_day >= v_today - 1 then r.run_length
      else 0
    end,
    case
      when r.run_length < 3 and r.last_mutual_day >= v_today - 1 then r.run_length
      else 0
    end,
    t.user_sent,
    t.other_sent
  from (select 1) as singleton
  left join latest_run r on true
  cross join today_activity t;
end;
$$;

revoke all on function public.vybe_get_conversation_streak(uuid) from public, anon;
grant execute on function public.vybe_get_conversation_streak(uuid) to authenticated;
