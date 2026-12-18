create table ariba_admin_private.share_window(
 actor uuid primary key references auth.users(id) on delete cascade,
 started timestamptz not null, actions integer not null);
alter table ariba_admin_private.share_window enable row level security;
revoke all on ariba_admin_private.share_window from public,anon,authenticated;
create function ariba_admin_private.protect_sharing() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid := auth.uid();
 content text := coalesce(new.body,'');
 n integer;
begin
 if tg_table_name='posts' then
   content:=content||E'\n'||coalesce(new.topic,'')||E'\n'||coalesce(new.walkthrough,'');
 end if;
 if content ~* $secret$(<([a-z0-9_.-]+:)?(sharedsecret|password|accesstoken|refreshtoken|apikey|iban)([[:space:]][^>]*)?>[[:space:]]*[^[:space:]<*•]|(sharedsecret|api[_-]?key|password|access_token|refresh_token|client_secret)["']?[[:space:]]*[:=][[:space:]]*["']?[[:alnum:]_+/.-]{6,}|(bearer|authorization[[:space:]]*:[[:space:]]*basic)[[:space:]]+[a-z0-9+/_=-]{14,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)$secret$ then
   raise exception 'Sensitive value detected. Remove credentials or replace values with *** before sharing.' using errcode='22023';
 end if;
 if actor_id is not null and tg_op='INSERT' then
   insert into ariba_admin_private.share_window as w values(actor_id,statement_timestamp(),1)
   on conflict(actor) do update set
    actions=case when w.started <= statement_timestamp()-interval '60 seconds' then 1 else w.actions+1 end,
    started=case when w.started <= statement_timestamp()-interval '60 seconds' then statement_timestamp() else w.started end
   returning actions into n;
   if n>45 then raise exception 'Sharing limit reached. Try again in a minute.' using errcode='P0001'; end if;
 end if;
 return new;
end $$;
revoke all on function ariba_admin_private.protect_sharing() from public,anon,authenticated;
create trigger protect_sharing before insert or update of body on ariba_chat.messages for each row execute function ariba_admin_private.protect_sharing();
create trigger protect_sharing before insert or update of body,topic,walkthrough on ariba_community.posts for each row execute function ariba_admin_private.protect_sharing();
create trigger protect_sharing before insert or update of body on ariba_community.replies for each row execute function ariba_admin_private.protect_sharing();
create policy private_counter_no_direct_access on ariba_admin_private.share_window as restrictive for all to public using (false) with check (false);
