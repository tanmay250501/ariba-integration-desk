begin;

create table public.ariba_account_data (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  storage_key text not null,
  payload jsonb not null,
  revision bigint not null default 1,
  primary key (owner_id, storage_key),
  constraint ariba_storage_key check (
    storage_key ~ '^ariba-desk-(projects-v1|active-project|records-v2|transports-v1)(:[0-9a-f-]{36})?$'
  ),
  constraint ariba_revision_positive check (revision > 0)
);

alter table public.ariba_account_data enable row level security;
revoke all on table public.ariba_account_data from anon, authenticated;
grant select, insert, update, delete on table public.ariba_account_data to authenticated;

create policy "Account owner can access their tracker records"
on public.ariba_account_data
for all to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ariba-account-evidence',
  'ariba-account-evidence',
  false,
  15728640,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp']
);

create policy "Account owner can access their screenshot evidence"
on storage.objects
for all to authenticated
using (
  bucket_id = 'ariba-account-evidence'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'ariba-account-evidence'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create table public.ariba_evidence (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  scope text not null,
  name text not null,
  added bigint not null,
  primary key (owner_id,id)
);
create index ariba_evidence_scope on public.ariba_evidence (owner_id,scope);
alter table public.ariba_evidence enable row level security;
revoke all on public.ariba_evidence from anon, authenticated;
grant select, insert, delete on public.ariba_evidence to authenticated;
create policy "Account owner can access their evidence metadata" on public.ariba_evidence
for all to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));

commit;
