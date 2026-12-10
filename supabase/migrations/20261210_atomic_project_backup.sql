begin;
create function public.ariba_write_backup_rows(changes jsonb)
returns setof public.ariba_account_data
language plpgsql security invoker set search_path = '' as $$
declare
  change jsonb;
  saved public.ariba_account_data;
  account_id uuid := auth.uid();
  expected bigint;
begin
  if account_id is null or jsonb_typeof(changes) is distinct from 'array'
     or jsonb_array_length(changes) not between 1 and 3 then
    raise exception 'Invalid backup request';
  end if;
  for change in select value from jsonb_array_elements(changes) order by value->>'key'
  loop
    expected := (change->>'revision')::bigint;
    if expected is null then
      insert into public.ariba_account_data(owner_id,storage_key,payload)
      values(account_id,change->>'key',change->'payload')
      on conflict do nothing returning * into saved;
    else
      update public.ariba_account_data
      set payload=change->'payload',revision=expected+1
      where owner_id=account_id and storage_key=change->>'key' and revision=expected
      returning * into saved;
    end if;
    if not found then raise exception 'Workspace changed. Reload and retry.' using errcode='40001'; end if;
    return next saved;
  end loop;
end;
$$;
revoke execute on function public.ariba_write_backup_rows(jsonb) from public, anon;
grant execute on function public.ariba_write_backup_rows(jsonb) to authenticated;
commit;
