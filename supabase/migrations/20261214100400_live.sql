set local lock_timeout='4s';
-- Use the existing per-user private channel. No project or message content is sent.
create function desk_internal.notice() returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
 for recipient in select member from desk_internal.team where owner_id=new.owner_id and project=new.project union select new.owner_id
 loop
  if recipient is distinct from new.actor and not exists(select from ariba_admin_private.blocked where user_id=recipient) then
   perform realtime.send('{"refresh":true}'::jsonb,'work-update','desk-typing:'||recipient::text,true);
  end if;
 end loop;
 return null;
exception when others then raise warning 'Notification deferred (%)',sqlstate;return null;
end $$;
revoke all on function desk_internal.notice() from public,anon,authenticated;
create trigger desk_notice after insert on desk_internal.history for each row execute function desk_internal.notice();

-- The same RLS and revision guards as a normal account save apply.
create function public.desk_append(storage_name text,expected bigint,additions jsonb) returns bigint language plpgsql security invoker set search_path='' as $$
declare rev bigint;
begin
 if storage_name !~ '^ariba-desk-(records-v2|transports-v1)(:[a-zA-Z0-9_-]+)?$' or jsonb_typeof(additions) is distinct from 'array' or jsonb_array_length(additions) not between 1 and 100 or exists(select from jsonb_array_elements(additions) j where jsonb_typeof(j)<>'object') then raise exception 'Invalid entries';end if;
 update public.ariba_account_data set payload=payload||additions,revision=revision+1
 where owner_id=auth.uid() and storage_key=storage_name and revision=expected and jsonb_typeof(payload)='array'
 returning revision into rev;
 if rev is null then raise exception 'Project changed. Reload before saving.';end if;
 return rev;
end $$;
revoke all on function public.desk_append(text,bigint,jsonb) from public,anon;
grant execute on function public.desk_append(text,bigint,jsonb) to authenticated;
notify pgrst,'reload schema';
