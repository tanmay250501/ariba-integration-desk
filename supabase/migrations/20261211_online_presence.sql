begin;
create table ariba_admin_private.presence (
  user_id uuid primary key references auth.users on delete cascade,
  seen_at timestamptz not null
);
create index ariba_presence_seen on ariba_admin_private.presence(seen_at);

create function public.ariba_online_presence(want_count boolean default false)
returns integer language plpgsql security definer set search_path='' as $$
declare
  moment timestamptz := clock_timestamp();
  online integer;
begin
  if not ariba_admin_private.workspace_access() then
    raise exception 'Sign in to see online activity' using errcode='42501';
  end if;
  insert into ariba_admin_private.presence(user_id,seen_at) values(auth.uid(),moment)
  on conflict(user_id) do update set seen_at=excluded.seen_at
  where ariba_admin_private.presence.seen_at<excluded.seen_at-interval '20 seconds';
  if not want_count then return null; end if;
  select count(*) into online from ariba_admin_private.presence p
  where p.seen_at>moment-interval '75 seconds'
    and not exists(select from ariba_admin_private.blocked b where b.user_id=p.user_id)
    and exists(select from auth.sessions s where s.user_id=p.user_id
      and (s.not_after is null or s.not_after>moment));
  return online;
end $$;
revoke all on function public.ariba_online_presence(boolean) from public,anon,authenticated;
grant execute on function public.ariba_online_presence(boolean) to authenticated;
commit;
