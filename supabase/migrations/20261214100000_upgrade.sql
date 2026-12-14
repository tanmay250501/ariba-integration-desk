set local lock_timeout='4s';
create table desk_internal.team(
 owner_id uuid references auth.users on delete cascade, project text, member uuid references auth.users on delete cascade,
 level text not null check(level in ('Manager','Consultant','Viewer')), primary key(owner_id,project,member));
create index team_invites on desk_internal.team(member);
create table desk_internal.history(
 owner_id uuid references auth.users on delete cascade, project text not null, actor uuid references auth.users on delete set null,
 event text not null, detail text, at_time timestamptz default clock_timestamp());
create index desk_history on desk_internal.history(owner_id,project,at_time desc);
create index desk_actor on desk_internal.history(actor,at_time);
revoke all on desk_internal.history,desk_internal.team from public,authenticated,anon;
alter table desk_internal.history enable row level security;
alter table desk_internal.team enable row level security;
create function desk_internal.log_work() returns trigger language plpgsql security definer set search_path='' as $$
declare p text; k text:=coalesce(new.storage_key,old.storage_key); o uuid:=coalesce(new.owner_id,old.owner_id);
begin
 if k='ariba-desk-projects-v1' and tg_op<>'INSERT' then
  for p in select a->>'id' from jsonb_array_elements(old.payload) a except select b->>'id' from jsonb_array_elements(coalesce(new.payload,'[]')) b loop
   delete from desk_internal.team where owner_id=o and project=p;
   delete from desk_internal.history where owner_id=o and project=p;
  end loop;
 elsif split_part(k,':',1) in ('ariba-desk-records-v2','ariba-desk-transports-v1') and tg_op<>'DELETE' then
  p:=coalesce(nullif(split_part(k,':',2),''),'default');
  insert into desk_internal.history values(o,p,auth.uid(),case when k like '%transports%' then 'Transport update' else 'Work update' end, jsonb_array_length(new.payload)||' entries',default);
 end if;
 return null;
end $$;
revoke all on function desk_internal.log_work() from public,anon,authenticated;
create trigger desk_log after insert or update of payload or delete on public.ariba_account_data for each row execute function desk_internal.log_work();

create function desk_internal.work(op text,x jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); o uuid:=coalesce((x->>'owner')::uuid,u); p text:=x->>'project'; k text; lvl text; recipient uuid; a jsonb; v bigint; idx integer; edit jsonb; changes jsonb; name text;
begin
 if op is null or x is null or u is null or ariba_admin_private.workspace_access() is not true then raise exception 'Sign in required';end if;
 if op='receipts' then
  return (select to_jsonb(count(*)) from ariba_chat.members m join ariba_chat.messages g on g.room_id=m.room_id where g.author=u and g.id=(x->>'id')::bigint and m.accepted and m.user_id<>u and m.last_read_id>=g.id and exists(select from ariba_chat.members z where z.room_id=g.room_id and z.user_id=u and z.accepted));
 end if;
 if op='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('owner',t.owner_id,'project',t.project,'role',t.level,'name',coalesce(j->>'name','Default Project'))) from desk_internal.team t left join public.ariba_account_data d on d.owner_id=t.owner_id and d.storage_key='ariba-desk-projects-v1' left join lateral jsonb_array_elements(d.payload) j on j->>'id'=t.project where member=u),'[]');
 end if;
 if p is null or p !~ '^[a-zA-Z0-9_-]{1,90}$' then raise exception 'Invalid project';end if;
 k:='ariba-desk-records-v2'||case when p='default' then '' else ':'||p end;
 if u=o then lvl:='Owner';else select level into lvl from desk_internal.team where owner_id=o and project=p and member=u for share; end if;
 if lvl is null or exists(select from ariba_admin_private.blocked where user_id=o) then raise exception 'Access denied';end if;
 if op='grant' and lvl in ('Owner','Manager') then
  perform pg_advisory_xact_lock(hashtext(o::text||p));
  if not exists(select from public.ariba_account_data d cross join lateral jsonb_array_elements(d.payload) j where owner_id=o and storage_key='ariba-desk-projects-v1' and j->>'id'=p) and not(p='default' and not exists(select from public.ariba_account_data where owner_id=o and storage_key='ariba-desk-projects-v1')) then raise exception 'Project unavailable';end if;
  select id into recipient from auth.users where lower(email)=lower(trim(x->>'email')) and email_confirmed_at is not null and deleted_at is null;
  if recipient is null or recipient=o or (lvl='Manager' and (x->>'role'='Manager' or exists(select from desk_internal.team where owner_id=o and project=p and member=recipient and level='Manager'))) then raise exception 'Choose another verified account or ask the owner';end if;
  if x->>'role'='Remove' then delete from desk_internal.team where owner_id=o and project=p and member=recipient;
  else insert into desk_internal.team values(o,p,recipient,x->>'role') on conflict(owner_id,project,member) do update set level=excluded.level;end if;
  insert into desk_internal.history values(o,p,u,'Membership',x->>'role',default);
 elsif op='comment' and lvl<>'Viewer' then
  perform pg_advisory_xact_lock(hashtext(u::text));
  if (select count(*) from desk_internal.history where actor=u and at_time>now()-interval '1 minute')>=30 then raise exception 'Please wait a minute';end if;
  if length(trim(x->>'text')) between 1 and 1200 then insert into desk_internal.history values(o,p,u,'Comment',trim(x->>'text'),default);else raise exception 'Enter a comment';end if;
 elsif op in ('update','patch','add') and lvl<>'Viewer' then
  select payload,revision into a,v from public.ariba_account_data where owner_id=o and storage_key=k for update;
  if coalesce(v,0) is distinct from (x->>'version')::bigint then raise exception 'Project changed. Refresh before saving.';end if;
  if op='patch' and lvl='Owner' and v is not null then
   for edit in select * from jsonb_array_elements(x->'changes') loop
    idx:=(edit->>'index')::int;
    if idx<0 or idx>=jsonb_array_length(a) or (a->idx->>'id') is distinct from (edit->'item'->>'id') then raise exception 'Refresh before saving';end if;
    a:=jsonb_set(a,array[idx::text],edit->'item',false);
   end loop;
  elsif op='add' and length(trim(x->>'title')) between 1 and 180 then
   a:=coalesce(a,'[]')||jsonb_build_array(jsonb_build_object('id','AR-'||upper(left(gen_random_uuid()::text,8)),'title',trim(x->>'title'),'kind','Issue','status','Open','priority','Medium','scenario','Sourcing','environment','DEV','updatedAt',now()));
  elsif op='update' then
   select ordinality-1 into idx from jsonb_array_elements(a) with ordinality where value->>'id'=x->>'id';
   if idx is null then raise exception 'Item missing';end if;
   changes:=jsonb_build_object('updatedAt',now());
   if x?'assignee' and lvl in ('Owner','Manager') then changes:=changes||jsonb_build_object('owner',left(x->>'assignee',90));end if;
   if x?'status' then
    if a->idx->>'kind'='Sign-off' then
     if lvl not in ('Owner','Manager') or x->>'status'<>'Approved' or x->>'status' is null then raise exception 'Manager approval required';end if;
     changes:=changes||jsonb_build_object('decision','Go','approver',auth.jwt()->>'email','date',current_date);
    elsif x->>'status' not in ('Open','In progress','Blocked','Resolved','Validated') or x->>'status' is null then raise exception 'Invalid status';end if;
    changes:=changes||jsonb_build_object('status',x->>'status');
   end if;
   a:=jsonb_set(a,array[idx::text],(a->idx)||changes);
  else raise exception 'Invalid action';end if;
  if v is null then insert into public.ariba_account_data(owner_id,storage_key,payload) values(o,k,a) returning revision into v;
  else update public.ariba_account_data set payload=a,revision=revision+1 where owner_id=o and storage_key=k returning revision into v;end if;
  if op='patch' then return jsonb_build_object('revision',v);end if;
 elsif op<>'read' then raise exception 'Access denied';end if;
 select payload,revision into a,v from public.ariba_account_data where owner_id=o and storage_key=k;
 return jsonb_build_object('role',lvl,'version',coalesce(v,0),'items',coalesce((select jsonb_agg(jsonb_build_object('id',j->>'id','title',j->>'title','status',j->>'status','owner',j->>'owner','kind',j->>'kind','due',j->>'due','environment',j->>'environment')) from jsonb_array_elements(a) j),'[]'),
 'members',case when lvl in ('Owner','Manager') then coalesce((select jsonb_agg(jsonb_build_object('email',b.email,'role',t.level)) from desk_internal.team t join auth.users b on b.id=t.member where owner_id=o and project=p),'[]') else '[]' end,
 'events',coalesce((select jsonb_agg(e) from (select event,detail,at_time,left(actor::text,8) as who from desk_internal.history where owner_id=o and project=p order by at_time desc limit 60)e),'[]'));
end $$;
create function public.desk_work(op text,x jsonb) returns jsonb language sql security invoker set search_path='' as $$select desk_internal.work(op,x)$$;
revoke all on function public.desk_work(text,jsonb),desk_internal.work(text,jsonb) from public,anon;
grant execute on function public.desk_work(text,jsonb),desk_internal.work(text,jsonb) to authenticated;
notify pgrst,'reload schema';
