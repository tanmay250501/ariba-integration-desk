begin;

create function public.ariba_delete_project(target_id text, expected_revision bigint)
returns setof public.ariba_account_data
language plpgsql security invoker set search_path = '' as $$
declare
  account_id uuid := auth.uid();
  project_list public.ariba_account_data;
  remaining jsonb;
  suffix text;
begin
  if account_id is null or target_id is null or
     target_id !~ '^(default|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$' then
    raise exception 'Invalid project';
  end if;

  select * into project_list from public.ariba_account_data
    where owner_id=account_id and storage_key='ariba-desk-projects-v1'
    for update;
  if not found then
    if expected_revision is not null or target_id <> 'default' then
      raise exception 'Project list changed. Reload and retry.' using errcode='40001';
    end if;
    insert into public.ariba_account_data(owner_id,storage_key,payload)
      values(account_id,'ariba-desk-projects-v1','[{"id":"default","name":"Default Project"}]')
      on conflict do nothing returning * into project_list;
    if not found then raise exception 'Project list changed. Reload and retry.' using errcode='40001'; end if;
  elsif project_list.revision is distinct from expected_revision then
    raise exception 'Project list changed. Reload and retry.' using errcode='40001';
  end if;

  if not exists(select 1 from jsonb_array_elements(project_list.payload) project where project->>'id'=target_id) then
    raise exception 'Project no longer exists';
  end if;
  select coalesce(jsonb_agg(project order by order_number),'[]'::jsonb) into remaining
    from jsonb_array_elements(project_list.payload) with ordinality as p(project,order_number)
    where project->>'id'<>target_id;
  if jsonb_array_length(remaining)=0 then
    remaining := jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name','Default Project'));
  end if;

  suffix := case when target_id='default' then '' else ':'||target_id end;
  insert into public.ariba_evidence_cleanup(owner_id,evidence_id)
    select owner_id,id from public.ariba_evidence
    where owner_id=account_id and scope like '["'||target_id||'",%'
    on conflict do nothing;
  delete from public.ariba_account_data where owner_id=account_id
    and storage_key in ('ariba-desk-records-v2'||suffix,'ariba-desk-transports-v1'||suffix);
  delete from public.ariba_account_data where owner_id=account_id
    and storage_key='ariba-desk-active-project' and payload=to_jsonb(target_id);

  return query update public.ariba_account_data set payload=remaining,revision=project_list.revision+1
    where owner_id=account_id and storage_key='ariba-desk-projects-v1' returning *;
end;
$$;
revoke execute on function public.ariba_delete_project(text,bigint) from public, anon;
grant execute on function public.ariba_delete_project(text,bigint) to authenticated;
commit;
