begin;

create table public.ariba_evidence_cleanup (
  owner_id uuid not null references auth.users(id) on delete cascade,
  evidence_id uuid not null,
  primary key (owner_id,evidence_id)
);
alter table public.ariba_evidence_cleanup enable row level security;
revoke all on public.ariba_evidence_cleanup from anon, authenticated;
grant select, insert, delete on public.ariba_evidence_cleanup to authenticated;
create policy "Account owner can process their evidence cleanup"
on public.ariba_evidence_cleanup for all to authenticated
using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));

create function public.ariba_queue_removed_evidence()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  project_id text;
  evidence_kind text;
  remaining jsonb;
begin
  if old.storage_key like 'ariba-desk-records-v2%' then evidence_kind := 'item';
  elsif old.storage_key like 'ariba-desk-transports-v1%' then evidence_kind := 'transport';
  else return null;
  end if;
  if jsonb_typeof(old.payload) <> 'array' then return null; end if;
  project_id := coalesce(nullif(split_part(old.storage_key,':',2),''),'default');
  remaining := case when tg_op='UPDATE' and jsonb_typeof(new.payload)='array'
                    then new.payload else '[]'::jsonb end;

  insert into public.ariba_evidence_cleanup(owner_id,evidence_id)
  select e.owner_id,e.id
  from public.ariba_evidence as e
  join (
    select case when evidence_kind='item' then entry->>'id'
                else coalesce(entry->>'evidenceId', entry->>'number') end as id
    from jsonb_array_elements(old.payload) entry
    except
    select case when evidence_kind='item' then entry->>'id'
                else coalesce(entry->>'evidenceId', entry->>'number') end
    from jsonb_array_elements(remaining) entry
  ) removed on e.scope = '['||to_jsonb(project_id)::text||','||
    to_jsonb(evidence_kind)::text||','||to_jsonb(removed.id)::text||']'
  where e.owner_id=old.owner_id
  on conflict do nothing;
  return null;
end;
$$;
revoke execute on function public.ariba_queue_removed_evidence() from public, anon, authenticated;
create trigger ariba_queue_removed_evidence
after update of payload or delete on public.ariba_account_data
for each row execute function public.ariba_queue_removed_evidence();

commit;
