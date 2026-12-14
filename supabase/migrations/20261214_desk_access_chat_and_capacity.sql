set local lock_timeout='4s';
create index if not exists follows_post_idx on ariba_community.follows(post);
create index if not exists replies_parent_idx on ariba_community.replies(parent);
create index if not exists likes_user_idx on ariba_community.likes(user_id);
create index if not exists reports_post_idx on ariba_community.reports(post);
create index if not exists reports_reply_idx on ariba_community.reports(reply);
create index if not exists uploads_room_idx on ariba_chat.uploads(room_id);
create index if not exists messages_reply_idx on ariba_chat.messages(reply_to);
create index if not exists mentions_user_idx on ariba_chat.mentions(user_id);
create index if not exists reactions_user_idx on ariba_chat.reactions(user_id);

create or replace function public.ariba_stop_typing(group_id uuid) returns void language sql security definer set search_path='' as $$
 update ariba_chat.members set typing_until=null where room_id=group_id and user_id=auth.uid()
 and accepted and typing_until is not null and (select ariba_admin_private.workspace_access());
$$;

-- Keep elevated implementations outside the Data API schema. Retain individual identity checks.
create schema desk_internal;
revoke all on schema desk_internal from public, anon, authenticated;
grant usage on schema desk_internal to authenticated;
do $migration$
declare f record; params text; total int:=0;
begin
 for f in select p.proname n,pg_get_function_arguments(p.oid) args,oidvectortypes(p.proargtypes) types,
 pg_get_function_result(p.oid) ret,p.pronargs nargs,case p.provolatile when 's' then 'stable' else 'volatile' end volatility
 from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname in
 ('ariba_chat_edit','ariba_chat_read','ariba_chat_search','ariba_chat_shared','ariba_chat_write','ariba_community_read','ariba_community_write','ariba_delete_community_thread','ariba_is_owner','ariba_online_presence','ariba_record_page_timing','ariba_site_health','ariba_stop_typing','ariba_workspace_seen')
 and has_function_privilege('authenticated',p.oid,'execute') and p.prosrc like '%workspace_access%'
 loop
 total:=total+1;
 select coalesce(string_agg('$'||i,',' order by i),'') into params from generate_series(1,f.nargs) i;
 execute format('alter function public.%I(%s) set schema desk_internal',f.n,f.types);
 execute format('revoke all on function desk_internal.%I(%s) from public,anon',f.n,f.types);
 execute format('create function public.%I(%s) returns %s language sql %s security invoker set search_path = '''' as %L',f.n,f.args,f.ret,f.volatility,format('select desk_internal.%I(%s)',f.n,params));
 execute format('revoke all on function public.%I(%s) from public,anon,service_role',f.n,f.types);
 execute format('grant execute on function public.%I(%s) to authenticated',f.n,f.types);
 end loop;
 if total<>14 then raise exception 'Unexpected function set';end if;
end $migration$;

create function desk_internal.capacity() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=desk_internal.ariba_site_health();
 return result || jsonb_build_object('db_bytes',pg_database_size(current_database()),'file_bytes',(select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects),'file_count',(select count(*) from storage.objects));
end $$;
revoke all on function desk_internal.capacity() from public,anon;
grant execute on function desk_internal.capacity() to authenticated;
-- Existing owner MFA and session checks run before storage measurements.
create or replace function public.ariba_site_health() returns jsonb language sql volatile security invoker set search_path='' as $$
 select desk_internal.capacity()
$$;

-- No message text is broadcast. Clients fetch authorized state via the existing RPC.
create function ariba_chat.desk_changes() returns trigger language plpgsql security definer set search_path='' as $$
declare rid uuid; mid bigint; recipient uuid; actor uuid;
begin
 if tg_table_name='reactions' then
  mid:=case when tg_op='DELETE' then old.message_id else new.message_id end;
  select room_id into rid from ariba_chat.messages where id=mid;
 elsif tg_table_name='members' then
  rid:=case when tg_op='DELETE' then old.room_id else new.room_id end;
  actor:=case when tg_op='DELETE' then old.user_id else new.user_id end;
 else
  rid:=new.room_id;mid:=new.id;
 end if;
 for recipient in select user_id from ariba_chat.members where room_id=rid and accepted
 union select actor where actor is not null
 loop
  if not exists(select from ariba_admin_private.blocked where user_id=recipient) then
   perform realtime.send(jsonb_build_object('room',rid,'kind',tg_table_name,'message',mid::text),'change','desk-typing:'||recipient::text,true);
  end if;
 end loop;
 return null;
exception when others then raise warning 'Chat refresh unavailable (%)',sqlstate;return null;
end $$;
revoke all on function ariba_chat.desk_changes() from public,anon,authenticated;
create trigger desk_messages after insert or update of body on ariba_chat.messages for each row execute function ariba_chat.desk_changes();
create trigger desk_reactions after insert or delete or update on ariba_chat.reactions for each row execute function ariba_chat.desk_changes();
create trigger desk_members after insert or delete or update of accepted on ariba_chat.members for each row execute function ariba_chat.desk_changes();
notify pgrst,'reload schema';