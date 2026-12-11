alter table ariba_chat.messages add column edited_at timestamptz;
create or replace function public.ariba_chat_read(room uuid default null, before_id bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); result jsonb;
begin
 if not ariba_admin_private.workspace_access() then raise exception 'Sign in to use group chat' using errcode='42501'; end if;
 if room is null then
  select coalesce(jsonb_agg(to_jsonb(r) order by last_at desc,id),'[]') into result from (
   select g.id,g.name,m.accepted,g.owner_id=me as owned,
    coalesce(last_message.created_at,g.created_at) as last_at,
    case when m.accepted then (select count(*) from ariba_chat.mentions n
     where n.room_id=g.id and n.user_id=me and n.message_id>m.last_read_id) else 0 end as unread_mentions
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
    a.body,a.created_at,a.attachment,a.filename,a.edited_at,
    coalesce((select jsonb_agg(jsonb_build_object('id',n.user_id,'label',n.label)) from ariba_chat.mentions n where n.message_id=a.id),'[]') as mentions,
    case when parent.id is not null then jsonb_build_object('id',parent.id::text,'name',ariba_community.alias(parent.author),
     'excerpt',left(coalesce(nullif(parent.body,''),parent.filename,''),180)) end as reply,
    coalesce((select jsonb_agg(to_jsonb(r) order by r.emoji) from (
      select v.emoji,count(*) as count,bool_or(v.user_id=me) as mine
      from ariba_chat.reactions v where v.message_id=a.id group by v.emoji
    ) r),'[]') as reactions
   from ariba_chat.messages a left join ariba_chat.messages parent on parent.id=a.reply_to where a.room_id=g.id and (before_id is null or a.id<before_id)
   order by a.id desc limit 50
  ) t),'[]')
 ) into result from ariba_chat.rooms g where g.id=room;
 return result;
end $$;

create function public.ariba_chat_search(room uuid, keyword text, before_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare term text:=left(btrim(coalesce(keyword,'')),120);
begin
 if not ariba_admin_private.workspace_access() or not exists(
  select from ariba_chat.members m where m.room_id=room and m.user_id=auth.uid() and m.accepted
 ) then raise exception 'You do not have access to this group' using errcode='42501'; end if;
 if char_length(term)<2 then return '[]'::jsonb; end if;
 return coalesce((
  select jsonb_agg(to_jsonb(t) order by t.id::bigint desc) from (
   select a.id::text as id,ariba_community.alias(a.author) as name,a.created_at,
    case when strpos(lower(a.body),lower(term))>0 then
     concat(case when strpos(lower(a.body),lower(term))>51 then '…' end,
      substr(a.body,greatest(1,strpos(lower(a.body),lower(term))-50),190))
     else a.filename end as excerpt
   from ariba_chat.messages a
   where a.room_id=room and (before_id is null or a.id<before_id)
    and (strpos(lower(a.body),lower(term))>0 or strpos(lower(a.filename),lower(term))>0)
   order by a.id desc limit 31
  ) t
 ),'[]'::jsonb);
end $$;

create function public.ariba_chat_edit(room uuid, target_message bigint, new_body text, expected_body text, expected_edit timestamptz)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare editor uuid:=auth.uid(); clean_body text:=btrim(coalesce(new_body,'')); saved timestamptz;
begin
 if not ariba_admin_private.workspace_access() or not exists(
  select from ariba_chat.members m where m.room_id=room and m.user_id=editor and m.accepted
 ) then raise exception 'You do not have access to this group' using errcode='42501'; end if;
 if char_length(clean_body)>4000 then raise exception 'Use 4,000 characters or fewer'; end if;
 update ariba_chat.messages a set body=clean_body,edited_at=clock_timestamp()
 where a.id=target_message and a.room_id=room and a.author=editor
  and a.body=expected_body and a.edited_at is not distinct from expected_edit
  and (clean_body<>'' or a.attachment is not null)
 returning a.edited_at into saved;
 if not found then raise exception 'This message could not be edited. Reopen it and try again.'; end if;
 delete from ariba_chat.mentions n where n.message_id=target_message and strpos(clean_body,n.label)=0;
 return saved;
end $$;
revoke all on function public.ariba_chat_search(uuid,text,bigint),public.ariba_chat_edit(uuid,bigint,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.ariba_chat_search(uuid,text,bigint),public.ariba_chat_edit(uuid,bigint,text,text,timestamptz) to authenticated;
