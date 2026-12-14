set local lock_timeout='4s';
drop index if exists ariba_chat.desk_message_rate;
drop index if exists ariba_chat.desk_file_rate;
alter table desk_internal.history add column event_id uuid default gen_random_uuid() primary key;
create policy private_only on desk_internal.history for all to public using(false) with check(false);
create policy private_only on desk_internal.team for all to public using(false) with check(false);
create policy private_only on desk_internal.daily for all to public using(false) with check(false);
create policy private_only on desk_internal.second_factor for all to public using(false) with check(false);
