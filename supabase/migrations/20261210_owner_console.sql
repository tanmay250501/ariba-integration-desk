begin;
create schema if not exists ariba_admin_private;
revoke all on schema ariba_admin_private from public, anon, authenticated;
grant usage on schema ariba_admin_private to authenticated;

create table ariba_admin_private.owner (
  user_id uuid primary key
);
do $$
begin
  insert into ariba_admin_private.owner
  select id from auth.users where lower(email)='tanmaysawwalakhe2@gmail.com' and email_confirmed_at is not null;
  if (select count(*) from ariba_admin_private.owner) <> 1 then
    raise exception 'Expected exactly one verified owner';
  end if;
end $$;

create table ariba_admin_private.blocked (
  user_id uuid primary key references auth.users on delete cascade,
  deleting boolean not null default false
);
create table ariba_admin_private.activity (
  user_id uuid references auth.users on delete cascade,
  day date not null,
  seen_at timestamptz not null,
  primary key (user_id, day)
);
create index ariba_admin_activity_day on ariba_admin_private.activity(day);
create table ariba_admin_private.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  action text not null,
  subject uuid
);
create table public.ariba_site_copy (
  key text primary key check (key in ('siteName','brand','workspaceLabel','overviewTitle','overviewDescription')),
  value text not null check (char_length(value) between 1 and 220)
);
alter table public.ariba_site_copy enable row level security;
revoke all on public.ariba_site_copy from public, anon, authenticated;
grant select on public.ariba_site_copy to anon, authenticated;
grant select, insert, update on public.ariba_site_copy to service_role;
create policy site_copy_read on public.ariba_site_copy for select to anon, authenticated using (true);

create function ariba_admin_private.workspace_access()
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select from auth.sessions s where s.user_id=auth.uid()
      and s.id=(auth.jwt()->>'session_id')::uuid
      and (s.not_after is null or s.not_after>now())
  ) and not exists (select from ariba_admin_private.blocked where user_id=auth.uid())
$$;
revoke all on function ariba_admin_private.workspace_access() from public, anon;
grant execute on function ariba_admin_private.workspace_access() to authenticated;
create policy ariba_current_account on public.ariba_account_data as restrictive for all to authenticated
using ((select ariba_admin_private.workspace_access())) with check ((select ariba_admin_private.workspace_access()));
create policy ariba_current_account on public.ariba_evidence as restrictive for all to authenticated
using ((select ariba_admin_private.workspace_access())) with check ((select ariba_admin_private.workspace_access()));
create policy ariba_current_account on public.ariba_evidence_cleanup as restrictive for all to authenticated
using ((select ariba_admin_private.workspace_access())) with check ((select ariba_admin_private.workspace_access()));
create policy ariba_current_account on storage.objects as restrictive for all to authenticated
using (bucket_id<>'ariba-account-evidence' or (select ariba_admin_private.workspace_access()))
with check (bucket_id<>'ariba-account-evidence' or (select ariba_admin_private.workspace_access()));

create function public.ariba_workspace_seen()
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not ariba_admin_private.workspace_access() then return false; end if;
  insert into ariba_admin_private.activity values (auth.uid(), (now() at time zone 'UTC')::date, now())
  on conflict (user_id,day) do update set seen_at=excluded.seen_at
  where ariba_admin_private.activity.seen_at < now()-interval '4 minutes';
  return true;
end $$;
revoke all on function public.ariba_workspace_seen() from public, anon;
grant execute on function public.ariba_workspace_seen() to authenticated;

create function public.ariba_admin_identity(actor uuid, session_key uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select from ariba_admin_private.owner o join auth.users u on u.id=o.user_id
    join auth.sessions s on s.user_id=u.id
    where u.id=actor and s.id=session_key and s.aal='aal2'
      and (s.not_after is null or s.not_after>now())
      and lower(u.email)='tanmaysawwalakhe2@gmail.com'
      and u.email_confirmed_at is not null and coalesce(u.banned_until,'-infinity')<now()
  )
$$;

create function public.ariba_admin_overview(search_text text, page_start integer)
returns jsonb language sql security definer set search_path='' as $$
with picked as (
  select u.id,u.email,u.created_at,u.last_sign_in_at,u.email_confirmed_at,u.banned_until
  from auth.users u where u.deleted_at is null and strpos(lower(coalesce(u.email,'')),lower(search_text))>0
  order by u.created_at desc,u.id limit 25 offset page_start
), page as (
  select p.*, b.user_id is not null or coalesce(p.banned_until>now(),false) as locked,
    coalesce(b.deleting,false) as deleting,
    exists(select from ariba_admin_private.owner where user_id=p.id) as owner,
    (select max(seen_at) from ariba_admin_private.activity where user_id=p.id) as last_active,
    (select coalesce(sum(pg_column_size(payload)),0) from public.ariba_account_data where owner_id=p.id) as database_bytes,
    (select coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]+$' then (o.metadata->>'size')::numeric else 0 end),0)
      from storage.objects o where o.bucket_id='ariba-account-evidence' and (storage.foldername(o.name))[1]=p.id::text) as attachment_bytes
  from picked p left join ariba_admin_private.blocked b on b.user_id=p.id
)
select jsonb_build_object(
  'total',(select count(*) from auth.users where deleted_at is null),
  'matching',(select count(*) from auth.users where deleted_at is null and strpos(lower(coalesce(email,'')),lower(search_text))>0),
  'active',(select count(distinct user_id) from ariba_admin_private.activity where seen_at>now()-interval '10 minutes' and day>=(now() at time zone 'UTC')::date-1 and not exists(select from ariba_admin_private.blocked b where b.user_id=activity.user_id)),
  'locked',(select count(*) from auth.users u where u.deleted_at is null and (u.banned_until>now() or exists(select from ariba_admin_private.blocked where user_id=u.id))),
  'users',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id) from page),'[]'),
  'activity',(select jsonb_agg(jsonb_build_object('day',d.day,'count',(select count(*) from ariba_admin_private.activity a where a.day=d.day)) order by d.day)
    from (select (now() at time zone 'UTC')::date-n as day from generate_series(0,13) n) d),
  'audit',coalesce((select jsonb_agg(to_jsonb(recent) order by id desc) from
    (select id,at,action,subject from ariba_admin_private.audit order by id desc limit 20) recent),'[]')
)
$$;

create function public.ariba_admin_detail(target uuid, row_offset integer, image_offset integer)
returns jsonb language sql security definer set search_path='' as $$
select jsonb_build_object(
  'rows',coalesce((select jsonb_agg(to_jsonb(r) order by storage_key) from
    (select storage_key,pg_column_size(payload) as bytes,revision from public.ariba_account_data
      where owner_id=target order by storage_key limit 25 offset row_offset) r),'[]'),
  'images',coalesce((select jsonb_agg(to_jsonb(e) order by added desc,id) from
    (select id,name,scope,added from public.ariba_evidence where owner_id=target
      order by added desc,id limit 25 offset image_offset) e),'[]'),
  'logins',coalesce((select jsonb_agg(created_at order by created_at desc) from
    (select created_at from auth.audit_log_entries
      where payload->>'actor_id'=target::text and payload->>'action'='login'
      order by created_at desc limit 15) recent),'[]')
)
$$;
create function public.ariba_admin_payload(target uuid, row_key text, item_offset integer)
returns jsonb language sql security definer set search_path='' as $$
select case when jsonb_typeof(payload)='array' then jsonb_build_object(
  'items',(select coalesce(jsonb_agg(item order by i),'[]') from
    (select item,i from jsonb_array_elements(payload) with ordinality j(item,i) where i>item_offset order by i limit 5) batch),
  'total',jsonb_array_length(payload)) else jsonb_build_object('value',payload) end
from public.ariba_account_data where owner_id=target and storage_key=row_key
$$;
create function public.ariba_admin_image_paths(target uuid)
returns setof text language sql security definer set search_path='' as $$
  select name from storage.objects where bucket_id='ariba-account-evidence' and (storage.foldername(name))[1]=target::text
  order by name limit 100
$$;

create function public.ariba_admin_mutation(target uuid, operation text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if operation='copy_updated' and target is null then
    insert into ariba_admin_private.audit(action) values (operation);
    return;
  end if;
  if target is null or exists(select from ariba_admin_private.owner where user_id=target) then
    raise exception 'Protected account';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text,0));
  if operation in ('lock','delete_started') then
    insert into ariba_admin_private.blocked values (target,operation='delete_started')
    on conflict(user_id) do update set deleting=blocked.deleting or excluded.deleting;
    delete from auth.sessions where user_id=target;
  elsif operation='unlock' then
    if exists(select from ariba_admin_private.blocked where user_id=target and deleting) then
      raise exception 'Deletion in progress';
    end if;
    delete from ariba_admin_private.blocked where user_id=target;
  elsif operation not in ('reset_requested','deleted','inspect') then
    raise exception 'Unknown action';
  end if;
  insert into ariba_admin_private.audit(action,subject) values (operation,target);
end $$;
revoke all on function public.ariba_admin_identity(uuid,uuid), public.ariba_admin_overview(text,integer),
  public.ariba_admin_detail(uuid,integer,integer), public.ariba_admin_payload(uuid,text,integer),
  public.ariba_admin_image_paths(uuid), public.ariba_admin_mutation(uuid,text) from public, anon, authenticated;
grant execute on function public.ariba_admin_identity(uuid,uuid), public.ariba_admin_overview(text,integer),
  public.ariba_admin_detail(uuid,integer,integer), public.ariba_admin_payload(uuid,text,integer),
  public.ariba_admin_image_paths(uuid), public.ariba_admin_mutation(uuid,text) to service_role;
commit;
