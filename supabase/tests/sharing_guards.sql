-- Synthetic fixtures only. Execute in one transaction.
begin;
create temporary table posts(body text,topic text,walkthrough text);
create trigger fixture before insert or update on posts for each row execute function ariba_admin_private.protect_sharing();
insert into auth.users(id) values ('8c361ca6-e31b-4cfc-a868-4c0332361101');
select set_config('request.jwt.claims','{"sub":"8c361ca6-e31b-4cfc-a868-4c0332361101"}',true);
do $$ begin
insert into posts values ('<SharedSecret>***</SharedSecret>','CIG','How to change password?');
begin update posts set body='<c:SharedSecret>synthetic</c:SharedSecret>';raise exception 'expected rejection';exception when invalid_parameter_value then null;end;
begin insert into posts values ('test','SLP','api_key=synthetic');raise exception 'expected rejection';exception when invalid_parameter_value then null;end;
insert into posts select 'QA',null,null from generate_series(1,44);
begin insert into posts values ('limit');raise exception 'expected limit' using errcode='22023';exception when raise_exception then if sqlerrm not like 'Sharing limit%' then raise;end if;end;
update ariba_admin_private.share_window set started=now()-interval '2 minutes' where actor='8c361ca6-e31b-4cfc-a868-4c0332361101';
insert into posts values('window reset');
end $$;
select count(*) as expected_46 from posts; rollback;
