begin;
create function public.ariba_is_owner()
returns boolean language sql stable security definer set search_path='' as $$
  select ariba_admin_private.workspace_access() and exists(
    select from ariba_admin_private.owner o join auth.users u on u.id=o.user_id
    where u.id=auth.uid() and lower(u.email)='tanmaysawwalakhe2@gmail.com'
      and u.email_confirmed_at is not null and coalesce(u.banned_until,'-infinity')<now()
  )
$$;
revoke all on function public.ariba_is_owner() from public, anon;
grant execute on function public.ariba_is_owner() to authenticated;

create or replace function public.ariba_admin_detail(target uuid, row_offset integer, image_offset integer)
returns jsonb language sql security definer set search_path='' as $$
select jsonb_build_object(
  'rows',coalesce((select jsonb_agg(to_jsonb(r) order by storage_key) from
    (select storage_key,pg_column_size(payload) as bytes,revision from public.ariba_account_data
      where owner_id=target order by storage_key limit 25 offset row_offset) r),'[]'),
  'images',coalesce((select jsonb_agg(to_jsonb(e) order by added desc,id) from
    (select id,name,scope,added from public.ariba_evidence where owner_id=target
      order by added desc,id limit 25 offset image_offset) e),'[]'),
  'logins',coalesce((select jsonb_agg(created_at order by created_at desc) from
    (select created_at from (
      select created_at from auth.audit_log_entries
        where payload->>'actor_id'=target::text and payload->>'action'='login'
      union
      select created_at from auth.sessions where user_id=target
      union
      select last_sign_in_at from auth.users where id=target and last_sign_in_at is not null
    ) events order by created_at desc limit 15) recent),'[]')
)
$$;
commit;
