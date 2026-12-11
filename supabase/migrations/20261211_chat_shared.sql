create index chat_messages_shared_idx on ariba_chat.messages(room_id,id desc) where attachment is not null;

create function public.ariba_chat_shared(room uuid, before_id bigint default null, keyword text default '', kind text default 'all')
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not ariba_admin_private.workspace_access() or not exists(
  select from ariba_chat.members m where m.room_id=room and m.user_id=auth.uid() and m.accepted
 ) then
  raise exception 'You do not have access to this group' using errcode='42501';
 end if;
 return coalesce((
  select jsonb_agg(to_jsonb(f) order by f.id::bigint desc) from (
   select a.id::text as id,a.filename,a.attachment,a.created_at,
          ariba_community.alias(a.author) as name,coalesce(a.author=auth.uid(),false) as mine
   from ariba_chat.messages a
   where a.room_id=room and a.attachment is not null and (before_id is null or a.id<before_id)
    and strpos(lower(a.filename),lower(left(btrim(coalesce(keyword,'')),180)))>0
    and (kind='all' or (kind='images' and a.filename ~* '[.](png|jpe?g|gif|webp)$')
      or (kind='files' and a.filename !~* '[.](png|jpe?g|gif|webp)$'))
   order by a.id desc limit 41
  ) f
 ),'[]'::jsonb);
end $$;
revoke all on function public.ariba_chat_shared(uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.ariba_chat_shared(uuid,bigint,text,text) to authenticated;
