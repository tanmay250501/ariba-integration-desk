begin;
create schema ariba_chat;
revoke all on schema ariba_chat from public, anon, authenticated;
grant usage on schema ariba_chat to authenticated;
create table ariba_chat.rooms (
 id uuid primary key default gen_random_uuid(),
 name text not null check (char_length(btrim(name)) between 1 and 80),
 owner_id uuid not null references auth.users on delete cascade,
 created_at timestamptz not null default now()
);
create index chat_rooms_owner_idx on ariba_chat.rooms(owner_id);
create table ariba_chat.members (
 room_id uuid references ariba_chat.rooms on delete cascade,
 user_id uuid references auth.users on delete cascade,
 accepted boolean not null default false,
 invited_at timestamptz not null default now(),
 typing_until timestamptz,
 primary key(room_id,user_id)
);
create index chat_members_user_idx on ariba_chat.members(user_id,accepted);
create table ariba_chat.uploads (
 path text primary key,
 room_id uuid not null references ariba_chat.rooms on delete cascade,
 author uuid not null references auth.users on delete cascade,
 filename text not null check(char_length(filename) between 1 and 180),
 created_at timestamptz not null default now(),
 linked boolean not null default false
);
create index chat_uploads_author_idx on ariba_chat.uploads(author,created_at);
create table ariba_chat.messages (
 id bigint generated always as identity primary key,
 room_id uuid not null references ariba_chat.rooms on delete cascade,
 author uuid references auth.users on delete set null,
 created_at timestamptz not null default now(),
 body text not null check(char_length(body)<=4000),
 attachment text unique references ariba_chat.uploads(path) on delete set null,
 filename text,
 request_id uuid not null,
 unique(room_id,author,request_id)
);
create index chat_messages_room_idx on ariba_chat.messages(room_id,id desc);
create index chat_messages_author_idx on ariba_chat.messages(author,created_at);
create table ariba_chat.search_budget (
 user_id uuid primary key references auth.users on delete cascade,
 window_start timestamptz not null,
 searches integer not null
);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('ariba-chat-files','ariba-chat-files',false,10485760,array[
 'image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain','text/csv',
 'application/msword','application/vnd.ms-excel','application/vnd.ms-powerpoint',
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'application/vnd.openxmlformats-officedocument.presentationml.presentation','application/zip'
]);
create function ariba_chat.storage_access(object_name text, operation text)
returns boolean language sql stable security definer set search_path='' as $$
 select ariba_admin_private.workspace_access() and exists (
  select from ariba_chat.uploads u join ariba_chat.members m on m.room_id=u.room_id and m.user_id=auth.uid() and m.accepted
  where u.path=object_name and
   ((operation='read' and (u.linked or u.author=auth.uid()))
    or (operation='upload' and not u.linked and u.author=auth.uid() and u.created_at>now()-interval '15 minutes')
    or (operation='remove' and not u.linked and u.author=auth.uid()))
 )
$$;
revoke all on function ariba_chat.storage_access(text,text) from public,anon,authenticated;
grant execute on function ariba_chat.storage_access(text,text) to authenticated;
create policy chat_files_read on storage.objects for select to authenticated
using (bucket_id='ariba-chat-files' and ariba_chat.storage_access(name,'read'));
create policy chat_files_upload on storage.objects for insert to authenticated
with check (bucket_id='ariba-chat-files' and ariba_chat.storage_access(name,'upload'));
create policy chat_files_remove_unlinked on storage.objects for delete to authenticated
using (bucket_id='ariba-chat-files' and ariba_chat.storage_access(name,'remove'));

create function public.ariba_chat_read(room uuid default null, before_id bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); result jsonb;
begin
 if not ariba_admin_private.workspace_access() then raise exception 'Sign in to use group chat' using errcode='42501'; end if;
 if room is null then
  select coalesce(jsonb_agg(to_jsonb(r) order by last_at desc,id),'[]') into result from (
   select g.id,g.name,m.accepted,g.owner_id=me as owned,
    coalesce(last_message.created_at,g.created_at) as last_at
   from ariba_chat.members m join ariba_chat.rooms g on g.id=m.room_id
   left join lateral(select created_at from ariba_chat.messages where room_id=g.id order by id desc limit 1) last_message on m.accepted
   where m.user_id=me
  ) r;
  return result;
 end if;
 if not exists(select from ariba_chat.members where room_id=room and user_id=me and accepted) then
  raise exception 'You do not have access to this group' using errcode='42501';
 end if;
 select jsonb_build_object(
  'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',ariba_community.alias(m.user_id),'owner',m.user_id=g.owner_id,'mine',m.user_id=me,
    'online',coalesce(p.seen_at>now()-interval '75 seconds',false) and not exists(select from ariba_admin_private.blocked b where b.user_id=m.user_id),
    'typing',m.user_id<>me and coalesce(m.typing_until>now(),false) and not exists(select from ariba_admin_private.blocked b where b.user_id=m.user_id))
     order by m.user_id=g.owner_id desc, m.user_id)
   from ariba_chat.members m left join ariba_admin_private.presence p on p.user_id=m.user_id where m.room_id=g.id and m.accepted),'[]'),
  'messages',coalesce((select jsonb_agg(to_jsonb(t) order by t.id::bigint) from (
   select a.id::text as id,ariba_community.alias(a.author) as name,coalesce(a.author=me,false) as mine,
    a.body,a.created_at,a.attachment,a.filename
   from ariba_chat.messages a where a.room_id=g.id and (before_id is null or a.id<before_id)
   order by a.id desc limit 50
  ) t),'[]')
 ) into result from ariba_chat.rooms g where g.id=room;
 return result;
end $$;

create function public.ariba_chat_write(operation text, params jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); room uuid:=nullif(params->>'room','')::uuid;
 target uuid:=nullif(params->>'member','')::uuid;
 name text:=btrim(coalesce(params->>'name','')); body text:=btrim(coalesce(params->>'body',''));
 file_path text:=nullif(params->>'attachment',''); admin boolean; result jsonb;
 prepared ariba_chat.uploads; retry_key uuid;
begin
 if not ariba_admin_private.workspace_access() then raise exception 'Sign in to use group chat' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(me::text||':chat',0));
 if operation='create' then
  if (select count(*) from ariba_chat.rooms where owner_id=me)>=25 then raise exception 'You can own up to 25 groups'; end if;
  insert into ariba_chat.rooms(owner_id,name) values(me,name) returning id into room;
  insert into ariba_chat.members(room_id,user_id,accepted) values(room,me,true);
  return jsonb_build_object('room',room);
 end if;
 if operation in ('join','decline') then
  if operation='join' then update ariba_chat.members set accepted=true where room_id=room and user_id=me and not accepted;
  else delete from ariba_chat.members where room_id=room and user_id=me and not accepted; end if;
  if not found then raise exception 'Invitation unavailable'; end if;
  return '{}'::jsonb;
 end if;
 select g.owner_id=me into admin from ariba_chat.rooms g
 where g.id=room and exists(select from ariba_chat.members m where m.room_id=g.id and m.user_id=me and m.accepted);
 if not found then raise exception 'You do not have access to this group' using errcode='42501'; end if;
 if operation in ('search','invite','remove') and not admin then raise exception 'Only the group owner can manage members' using errcode='42501'; end if;
 case operation
 when 'search' then
  if char_length(name) not between 3 and 180 then raise exception 'Enter an exact email or display name'; end if;
  insert into ariba_chat.search_budget(user_id,window_start,searches) values(me,now(),1)
  on conflict(user_id) do update set
   searches=case when ariba_chat.search_budget.window_start<now()-interval '1 minute' then 1 else ariba_chat.search_budget.searches+1 end,
   window_start=case when ariba_chat.search_budget.window_start<now()-interval '1 minute' then now() else ariba_chat.search_budget.window_start end
  where ariba_chat.search_budget.searches<12 or ariba_chat.search_budget.window_start<now()-interval '1 minute';
  if not found then raise exception 'Search limit reached. Try again in a minute'; end if;
  select coalesce(jsonb_agg(to_jsonb(q)),'[]') into result from (
   select u.id,ariba_community.alias(u.id) as name from auth.users u
   left join ariba_community.profiles p on p.user_id=u.id
   where u.id<>me and u.email_confirmed_at is not null
     and (lower(u.email)=lower(name) or lower(p.nickname)=lower(name))
     and not exists(select from ariba_chat.members m where m.room_id=room and m.user_id=u.id)
     and not exists(select from ariba_admin_private.blocked b where b.user_id=u.id)
   order by u.id limit 8
  ) q;
  return result;
 when 'invite' then
  if (select count(*) from ariba_chat.members where room_id=room)>=50 then raise exception 'Group limit is 50 members and invitations'; end if;
  if (select count(*) from ariba_chat.members where room_id=room and invited_at>now()-interval '1 hour')>=15 then raise exception 'Invitation limit reached'; end if;
  insert into ariba_chat.members(room_id,user_id)
   select room,u.id from auth.users u where u.id=target and u.email_confirmed_at is not null
    and not exists(select from ariba_admin_private.blocked b where b.user_id=u.id)
   on conflict do nothing;
  if not found then raise exception 'This member cannot be invited'; end if;
 when 'remove' then
  if target is null or target=me then raise exception 'The owner cannot be removed'; end if;
  delete from ariba_chat.members where room_id=room and user_id=target;
 when 'leave' then
  if admin then raise exception 'The group owner cannot leave'; end if;
  delete from ariba_chat.members where room_id=room and user_id=me;
 when 'typing' then
  update ariba_chat.members set typing_until=now()+interval '7 seconds' where room_id=room and user_id=me
   and coalesce(typing_until,'-infinity')<now()+interval '5 seconds';
 when 'prepare_file' then
  if (select count(*) from ariba_chat.uploads where author=me and created_at>now()-interval '1 hour')>=12 then
   raise exception 'Upload limit reached. Try again later';
  end if;
  file_path:=room::text||'/'||me::text||'/'||gen_random_uuid()::text;
  insert into ariba_chat.uploads(path,room_id,author,filename) values(file_path,room,me,name);
  return jsonb_build_object('path',file_path);
 when 'send' then
  retry_key:=(params->>'request_id')::uuid;
  if retry_key is null then raise exception 'Missing message identifier'; end if;
  if exists(select from ariba_chat.messages where room_id=room and author=me and request_id=retry_key) then return '{}'::jsonb; end if;
  if body='' and file_path is null then raise exception 'Enter a message or attach a file'; end if;
  if (select count(*) from ariba_chat.messages where author=me and created_at>now()-interval '1 minute')>=30 then raise exception 'Message limit reached'; end if;
  if file_path is not null then
   select * into prepared from ariba_chat.uploads where path=file_path and room_id=room and author=me and not linked for update;
   if not found or not exists(select from storage.objects o where o.bucket_id='ariba-chat-files' and o.name=file_path) then
    raise exception 'Upload the file before sending';
   end if;
   update ariba_chat.uploads set linked=true where path=file_path;
  end if;
  insert into ariba_chat.messages(room_id,author,body,attachment,filename,request_id)
   values(room,me,body,file_path,prepared.filename,retry_key);
  update ariba_chat.members set typing_until=null where room_id=room and user_id=me;
 else raise exception 'Unknown chat action';
 end case;
 return '{}'::jsonb;
end $$;
revoke all on function public.ariba_chat_read(uuid,bigint),public.ariba_chat_write(text,jsonb) from public,anon,authenticated;
grant execute on function public.ariba_chat_read(uuid,bigint),public.ariba_chat_write(text,jsonb) to authenticated;
commit;
