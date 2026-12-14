set local lock_timeout='4s';
create table desk_internal.second_factor(user_id uuid primary key references auth.users on delete cascade);
create table desk_internal.daily(day date primary key,db bigint,files bigint);
revoke all on desk_internal.daily,desk_internal.second_factor from public,anon,authenticated;
alter table desk_internal.daily enable row level security;
alter table desk_internal.second_factor enable row level security;
create or replace function ariba_admin_private.workspace_access() returns boolean language sql stable security definer set search_path='' as $$
select exists(select from auth.sessions s where s.user_id=auth.uid() and s.id=(auth.jwt()->>'session_id')::uuid and (s.not_after is null or s.not_after>now()))
and not exists(select from ariba_admin_private.blocked where user_id=auth.uid())
and (coalesce(auth.jwt()->>'aal','')='aal2' or not exists(select from desk_internal.second_factor where user_id=auth.uid()))
$$;
create function desk_internal.devices(mode text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'Sign in required';end if;
 if mode='check' then return to_jsonb(exists(select from desk_internal.second_factor where user_id=u));end if;
 if ariba_admin_private.workspace_access() is not true then raise exception 'Sign in required';end if;
 if mode in ('enable','disable') then
  if coalesce(auth.jwt()->>'aal','')<>'aal2' or not exists(select from auth.mfa_factors where user_id=u and status='verified' and factor_type='totp') then raise exception 'Verify an authenticator first';end if;
  if mode='enable' then insert into desk_internal.second_factor values(u) on conflict do nothing;
  else delete from desk_internal.second_factor where user_id=u; end if;
 end if;
 return coalesce((select jsonb_agg(t) from (select left(user_agent,150) device,created_at, id=(auth.jwt()->>'session_id')::uuid mine from auth.sessions where user_id=u and (not_after is null or not_after>now()) order by created_at desc limit 20)t),'[]');
end $$;
create function public.desk_devices(mode text) returns jsonb language sql security invoker set search_path='' as $$select desk_internal.devices(mode)$$;
create function desk_internal.trend() returns jsonb language plpgsql security definer set search_path='' as $$
declare h jsonb;
begin
 h:=desk_internal.capacity();
 insert into desk_internal.daily values(current_date,(h->>'db_bytes')::bigint,(h->>'file_bytes')::bigint) on conflict(day) do update set db=excluded.db,files=excluded.files;
 return h||jsonb_build_object('samples',(select jsonb_agg(t order by day) from (select * from desk_internal.daily where day>=current_date-30)t));
end $$;
create or replace function public.ariba_site_health() returns jsonb language sql volatile security invoker set search_path='' as $$select desk_internal.trend()$$;
revoke all on function desk_internal.devices(text),public.desk_devices(text),desk_internal.trend() from public,anon;
grant execute on function desk_internal.devices(text),public.desk_devices(text),desk_internal.trend() to authenticated;
create index if not exists desk_message_rate on ariba_chat.messages(author,created_at);
create index if not exists desk_file_rate on ariba_chat.uploads(author,created_at);
create function desk_internal.limit_chat() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext(new.author::text));
 if tg_table_name='messages' then
  if (select count(*) from ariba_chat.messages where author=new.author and created_at>now()-interval '1 minute')>=60 then raise exception 'Please wait before sending more messages.';end if;
 elsif (select count(*) from ariba_chat.uploads where author=new.author and created_at>now()-interval '1 minute')>=20 then raise exception 'Please wait before uploading more files.';end if;
 return new;
end $$;
revoke all on function desk_internal.limit_chat() from public,authenticated,anon;
create trigger desk_limit_message before insert on ariba_chat.messages for each row execute function desk_internal.limit_chat();
create trigger desk_limit_file before insert on ariba_chat.uploads for each row execute function desk_internal.limit_chat();
notify pgrst,'reload schema';
