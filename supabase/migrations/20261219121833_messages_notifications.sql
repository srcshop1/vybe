-- Direct messaging and server-originated social notifications.
-- Conversation creation/sends/read markers are RPC-only; browser writes cannot
-- forge a sender, recipient, or notification actor.

create table public.vybe_conversations (
  id uuid primary key default gen_random_uuid(),
  participant_low uuid not null references public.vybe_profiles (id) on delete cascade,
  participant_high uuid not null references public.vybe_profiles (id) on delete cascade,
  created_by uuid not null references public.vybe_profiles (id),
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  participant_low_read_at timestamptz,
  participant_high_read_at timestamptz,
  check (participant_low < participant_high),
  unique (participant_low, participant_high)
);
create index vybe_conversations_low_recent_idx on public.vybe_conversations (participant_low, last_message_at desc);
create index vybe_conversations_high_recent_idx on public.vybe_conversations (participant_high, last_message_at desc);

create table public.vybe_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.vybe_conversations (id) on delete cascade,
  sender_id uuid not null references public.vybe_profiles (id) on delete cascade,
  client_nonce uuid not null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  unique (sender_id, client_nonce)
);
create index vybe_messages_conversation_recent_idx on public.vybe_messages (conversation_id, created_at desc);

create table public.vybe_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.vybe_profiles (id) on delete cascade,
  actor_id uuid not null references public.vybe_profiles (id) on delete cascade,
  kind text not null check (kind in ('new_follower', 'follow_request', 'follow_accepted', 'video_like', 'video_comment', 'direct_message')),
  entity_id uuid not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (recipient_id <> actor_id)
);
create index vybe_notifications_inbox_idx on public.vybe_notifications (recipient_id, created_at desc);
create index vybe_notifications_unread_idx on public.vybe_notifications (recipient_id, created_at desc) where read_at is null;

alter table public.vybe_conversations enable row level security;
alter table public.vybe_messages enable row level security;
alter table public.vybe_notifications enable row level security;

revoke all on table public.vybe_conversations, public.vybe_messages, public.vybe_notifications from public, anon, authenticated;
grant select on table public.vybe_conversations, public.vybe_messages, public.vybe_notifications to authenticated;
grant update (read_at) on public.vybe_notifications to authenticated;
grant all on table public.vybe_conversations, public.vybe_messages, public.vybe_notifications to service_role;

create or replace function public.vybe_is_conversation_member(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.vybe_conversations c
    where c.id = p_conversation_id
      and ((select auth.uid()) = c.participant_low or (select auth.uid()) = c.participant_high)
  );
$$;
revoke all on function public.vybe_is_conversation_member(uuid) from public, anon;
grant execute on function public.vybe_is_conversation_member(uuid) to authenticated;

create policy "VYBE conversation participants can read their conversations"
  on public.vybe_conversations for select to authenticated
  using (participant_low = (select auth.uid()) or participant_high = (select auth.uid()));
create policy "VYBE participants can read messages in their conversations"
  on public.vybe_messages for select to authenticated
  using (public.vybe_is_conversation_member(conversation_id));
create policy "VYBE users can read their notification inbox"
  on public.vybe_notifications for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy "VYBE users can update only their notification read marker"
  on public.vybe_notifications for update to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

create or replace function public.vybe_create_direct_conversation(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_private boolean;
  v_low uuid;
  v_high uuid;
  v_conversation_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_other_user_id is null or p_other_user_id = v_user_id then raise exception 'Invalid conversation participant' using errcode = '22023'; end if;
  if not exists (select 1 from public.vybe_profiles p where p.id = v_user_id) then raise exception 'VYBE profile required' using errcode = '42501'; end if;

  select p.is_private into v_is_private from public.vybe_profiles p where p.id = p_other_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
  if v_is_private and not exists (
    select 1 from public.vybe_follows f
    where f.follower_id = v_user_id and f.followed_id = p_other_user_id and f.status = 'accepted'
  ) then
    raise exception 'Follow this private profile before starting a conversation' using errcode = '42501';
  end if;

  if v_user_id < p_other_user_id then v_low := v_user_id; v_high := p_other_user_id;
  else v_low := p_other_user_id; v_high := v_user_id;
  end if;

  insert into public.vybe_conversations (participant_low, participant_high, created_by)
  values (v_low, v_high, v_user_id)
  on conflict (participant_low, participant_high) do nothing;
  select c.id into v_conversation_id from public.vybe_conversations c
    where c.participant_low = v_low and c.participant_high = v_high;
  return v_conversation_id;
end;
$$;
revoke all on function public.vybe_create_direct_conversation(uuid) from public, anon;
grant execute on function public.vybe_create_direct_conversation(uuid) to authenticated;

create or replace function public.vybe_send_message(p_conversation_id uuid, p_body text, p_client_nonce uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
  v_message_id uuid;
  v_existing_conversation uuid;
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_client_nonce is null then raise exception 'Idempotency key required' using errcode = '22023'; end if;
  if pg_catalog.char_length(v_body) not between 1 and 2000 then raise exception 'Message must be between 1 and 2000 characters' using errcode = '22023'; end if;
  if not public.vybe_is_conversation_member(p_conversation_id) then raise exception 'Conversation unavailable' using errcode = '42501'; end if;

  insert into public.vybe_messages (conversation_id, sender_id, client_nonce, body)
  values (p_conversation_id, v_user_id, p_client_nonce, v_body)
  on conflict (sender_id, client_nonce) do nothing
  returning id into v_message_id;

  if v_message_id is null then
    select m.id, m.conversation_id into v_message_id, v_existing_conversation
      from public.vybe_messages m where m.sender_id = v_user_id and m.client_nonce = p_client_nonce;
    if v_existing_conversation <> p_conversation_id then raise exception 'Idempotency key already used' using errcode = '23505'; end if;
  else
    update public.vybe_conversations c set
      last_message_at = pg_catalog.now(),
      participant_low_read_at = case when c.participant_low = v_user_id then pg_catalog.now() else c.participant_low_read_at end,
      participant_high_read_at = case when c.participant_high = v_user_id then pg_catalog.now() else c.participant_high_read_at end
    where c.id = p_conversation_id;
  end if;
  return v_message_id;
end;
$$;
revoke all on function public.vybe_send_message(uuid, text, uuid) from public, anon;
grant execute on function public.vybe_send_message(uuid, text, uuid) to authenticated;

create or replace function public.vybe_mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  update public.vybe_conversations c set
    participant_low_read_at = case when c.participant_low = v_user_id then pg_catalog.now() else c.participant_low_read_at end,
    participant_high_read_at = case when c.participant_high = v_user_id then pg_catalog.now() else c.participant_high_read_at end
  where c.id = p_conversation_id and (c.participant_low = v_user_id or c.participant_high = v_user_id);
  if not found then raise exception 'Conversation unavailable' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.vybe_mark_conversation_read(uuid) from public, anon;
grant execute on function public.vybe_mark_conversation_read(uuid) to authenticated;

create or replace function public.vybe_notify_follow_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.follower_id <> new.followed_id then
    insert into public.vybe_notifications (recipient_id, actor_id, kind, entity_id)
    values (new.followed_id, new.follower_id, case when new.status = 'pending' then 'follow_request' else 'new_follower' end, new.follower_id);
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    insert into public.vybe_notifications (recipient_id, actor_id, kind, entity_id)
    values (new.follower_id, new.followed_id, 'follow_accepted', new.followed_id);
  end if;
  return new;
end;
$$;
revoke all on function public.vybe_notify_follow_activity() from public, anon, authenticated;
create trigger vybe_follow_notify_insert after insert on public.vybe_follows
  for each row execute function public.vybe_notify_follow_activity();
create trigger vybe_follow_notify_accept after update of status on public.vybe_follows
  for each row execute function public.vybe_notify_follow_activity();

create or replace function public.vybe_notify_video_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_recipient_id uuid;
begin
  select v.owner_id into v_recipient_id from public.vybe_videos v where v.id = new.video_id;
  if v_recipient_id is not null and v_recipient_id <> new.user_id then
    insert into public.vybe_notifications (recipient_id, actor_id, kind, entity_id)
    values (v_recipient_id, new.user_id, case when tg_table_name = 'vybe_video_likes' then 'video_like' else 'video_comment' end, new.video_id);
  end if;
  return new;
end;
$$;
revoke all on function public.vybe_notify_video_activity() from public, anon, authenticated;
create trigger vybe_like_notify after insert on public.vybe_video_likes
  for each row execute function public.vybe_notify_video_activity();
create trigger vybe_comment_notify after insert on public.vybe_video_comments
  for each row execute function public.vybe_notify_video_activity();

create or replace function public.vybe_notify_direct_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_recipient_id uuid;
begin
  select case when c.participant_low = new.sender_id then c.participant_high else c.participant_low end
    into v_recipient_id from public.vybe_conversations c where c.id = new.conversation_id;
  if v_recipient_id is not null and v_recipient_id <> new.sender_id then
    insert into public.vybe_notifications (recipient_id, actor_id, kind, entity_id)
    values (v_recipient_id, new.sender_id, 'direct_message', new.conversation_id);
  end if;
  return new;
end;
$$;
revoke all on function public.vybe_notify_direct_message() from public, anon, authenticated;
create trigger vybe_message_notify after insert on public.vybe_messages
  for each row execute function public.vybe_notify_direct_message();
