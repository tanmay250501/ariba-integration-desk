create policy desk_receive_typing on realtime.messages for select to authenticated
using (extension='broadcast' and (select realtime.topic())='desk-typing:'||(select auth.uid())::text);

create function ariba_chat.notify_typing() returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
 if not new.accepted or new.typing_until is not distinct from old.typing_until then return new; end if;
 for recipient in select m.user_id from ariba_chat.members m
 where m.room_id=new.room_id and m.accepted and m.user_id<>new.user_id
 and not exists(select 1 from ariba_admin_private.blocked b where b.user_id=m.user_id)
 loop
  perform realtime.send(jsonb_build_object('room',new.room_id,'sender',new.user_id,
   'active',coalesce(new.typing_until>now(),false)), 'typing','desk-typing:'||recipient::text,true);
 end loop;
 return new;
exception when others then
 raise warning 'Typing notification unavailable (%)',sqlstate;
 return new;
end $$;
revoke all on function ariba_chat.notify_typing() from public,anon,authenticated;
create trigger desk_chat_typing after update of typing_until on ariba_chat.members
 for each row execute function ariba_chat.notify_typing();

create function public.ariba_stop_typing(group_id uuid) returns void language sql security definer set search_path='' as $$
 update ariba_chat.members set typing_until=null
 where room_id=group_id and user_id=auth.uid() and accepted and typing_until is not null;
$$;
revoke all on function public.ariba_stop_typing(uuid) from public,anon;
grant execute on function public.ariba_stop_typing(uuid) to authenticated;
