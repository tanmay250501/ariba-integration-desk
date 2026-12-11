-- Run as a database administrator in a single connection. All fixtures are rolled back.
begin;

insert into auth.users(id) values
 ('8c361ca6-e31b-4cfc-a868-4c0332361101'),
 ('8c361ca6-e31b-4cfc-a868-4c0332361102');
insert into auth.sessions(id,user_id,aal,created_at,updated_at) values
 ('731c84ab-b3a3-442b-a2b8-5fb56bf61101','8c361ca6-e31b-4cfc-a868-4c0332361101','aal1',now(),now()),
 ('731c84ab-b3a3-442b-a2b8-5fb56bf61102','8c361ca6-e31b-4cfc-a868-4c0332361102','aal1',now(),now());

do $$
begin
 if has_table_privilege('anon','public.ariba_account_data','select')
    or has_function_privilege('anon','public.ariba_write_backup_rows(jsonb)','execute') then
  raise exception 'Anonymous accounts can read or restore workspace data';
 end if;
 if not exists(select from storage.buckets where id='ariba-account-evidence' and not public) then
  raise exception 'Screenshot bucket is missing or public';
 end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"8c361ca6-e31b-4cfc-a868-4c0332361101","session_id":"731c84ab-b3a3-442b-a2b8-5fb56bf61101"}',true);

select count(*) from public.ariba_write_backup_rows('[
 {"key":"ariba-desk-projects-v1","payload":[{"id":"default","name":"Security drill"}]},
 {"key":"ariba-desk-records-v2","payload":[{"id":"ariba-drill-item","title":"Restored item"}]},
 {"key":"ariba-desk-transports-v1","payload":[{"number":"QA123"}]}
]');
insert into public.ariba_evidence(id,scope,name,added) values
 ('34943a31-a6d2-4337-ada3-46df4d1e3925','["default","item","ariba-drill-item"]','qa.png',1);

select set_config('request.jwt.claims','{"sub":"8c361ca6-e31b-4cfc-a868-4c0332361102","session_id":"731c84ab-b3a3-442b-a2b8-5fb56bf61102"}',true);
do $$
begin
 if exists(select from public.ariba_account_data) or exists(select from public.ariba_evidence) then
  raise exception 'Second account can read another account’s records or screenshot metadata';
 end if;
 update public.ariba_account_data set payload='[]';
 if found then raise exception 'Cross-account write succeeded'; end if;
 delete from public.ariba_account_data;
 if found then raise exception 'Cross-account delete succeeded'; end if;
 delete from public.ariba_evidence;
 if found then raise exception 'Cross-account screenshot deletion succeeded'; end if;
 begin
  insert into public.ariba_account_data(owner_id,storage_key,payload)
  values('8c361ca6-e31b-4cfc-a868-4c0332361101','ariba-desk-active-project','"default"');
  raise exception 'Cross-account insert succeeded';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.ariba_write_backup_rows('[{"key":"ariba-desk-records-v2","revision":1,"payload":[]}]');
  raise exception 'Backup overwrite could see another account';
 exception when serialization_failure then null;
 end;
end $$;

select set_config('request.jwt.claims','{"sub":"8c361ca6-e31b-4cfc-a868-4c0332361101","session_id":"731c84ab-b3a3-442b-a2b8-5fb56bf61101"}',true);
do $$
begin
 if not exists(select from public.ariba_account_data where storage_key='ariba-desk-records-v2' and payload->0->>'id'='ariba-drill-item') or
    not exists(select from public.ariba_account_data where storage_key='ariba-desk-transports-v1' and payload->0->>'number'='QA123') or
    not exists(select from public.ariba_evidence where name='qa.png') then
  raise exception 'Restored project records or screenshot metadata are missing';
 end if;
 begin
  perform public.ariba_write_backup_rows('[
    {"key":"ariba-desk-records-v2","revision":1,"payload":[]},
    {"key":"ariba-desk-transports-v1","revision":999,"payload":[]}
  ]');
  raise exception 'Stale restore did not reject';
 exception when serialization_failure then null;
 end;
 if not exists(select from public.ariba_account_data where storage_key='ariba-desk-records-v2' and revision=1 and payload->0->>'id'='ariba-drill-item') then
  raise exception 'Stale restore partially wrote an earlier row';
 end if;
end $$;

reset role;
select public.ariba_admin_mutation('8c361ca6-e31b-4cfc-a868-4c0332361101','lock');
set local role authenticated;
do $$
begin
 if exists(select from public.ariba_account_data) or exists(select from public.ariba_evidence) then
  raise exception 'Locked account’s previous session retains access';
 end if;
end $$;
select 'Isolation, restore, rollback, and account lock checks passed' as result;
rollback;
