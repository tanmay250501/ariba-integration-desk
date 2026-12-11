begin;
alter table ariba_community.posts add column answer_accepted_once boolean not null default false;
update ariba_community.posts set answer_accepted_once=true where accepted is not null;
create function ariba_community.remember_acceptance()
returns trigger language plpgsql set search_path='' as $$
begin
 new.answer_accepted_once := old.answer_accepted_once or new.answer_accepted_once or new.accepted is not null;
 return new;
end $$;
create trigger community_keep_answer_history before update on ariba_community.posts
for each row execute function ariba_community.remember_acceptance();

create function public.ariba_delete_community_thread(thread_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare thread ariba_community.posts;
begin
 if not ariba_admin_private.workspace_access() then raise exception 'Sign in to delete this thread' using errcode='42501'; end if;
 select * into thread from ariba_community.posts where id=thread_id and author=auth.uid() and not hidden for update;
 if not found then raise exception 'Only the author can delete this thread' using errcode='42501'; end if;
 if thread.answer_accepted_once or thread.accepted is not null then
  raise exception 'This thread is protected because an answer was accepted.';
 end if;
 delete from ariba_community.posts where id=thread_id;
end $$;
revoke all on function public.ariba_delete_community_thread(uuid) from public, anon, authenticated;
grant execute on function public.ariba_delete_community_thread(uuid) to authenticated;

create table ariba_admin_private.page_timings (
 account uuid not null references auth.users on delete cascade,
 surface text not null check(surface in ('Workspace','Community')),
 minute timestamptz not null,
 ready_ms integer not null check(ready_ms between 0 and 120000),
 ttfb_ms integer not null check(ttfb_ms between 0 and 120000),
 primary key(account,surface,minute)
);
create index ariba_page_timings_minute on ariba_admin_private.page_timings(minute);

create function public.ariba_record_page_timing(surface_name text, ready integer, ttfb integer)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not ariba_admin_private.workspace_access() then return; end if;
 insert into ariba_admin_private.page_timings values(auth.uid(),surface_name,date_trunc('minute',now()),ready,ttfb)
 on conflict do nothing;
 if random()<0.02 then
  delete from ariba_admin_private.page_timings where ctid in (
   select ctid from ariba_admin_private.page_timings where minute<now()-interval '7 days' limit 500
  );
 end if;
end $$;
revoke all on function public.ariba_record_page_timing(text,integer,integer) from public, anon, authenticated;
grant execute on function public.ariba_record_page_timing(text,integer,integer) to authenticated;

create function public.ariba_site_health()
returns jsonb language plpgsql security definer set search_path='' as $$
declare report jsonb;
begin
 if not ariba_admin_private.workspace_access() or coalesce(auth.jwt()->>'aal','')<>'aal2'
   or not public.ariba_admin_identity(auth.uid(),(auth.jwt()->>'session_id')::uuid)
   or not exists(select from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]')) a
       where a->>'method'='totp' and (a->>'timestamp')::bigint>=extract(epoch from now()-interval '15 minutes')) then
  raise exception 'Verify your authenticator to view site health' using errcode='42501';
 end if;
 select jsonb_build_object(
  'checked_at',clock_timestamp(),
  'posts_24h',(select count(*) from ariba_community.posts where created_at>now()-interval '24 hours' and not hidden and kind<>'challenge'),
  'replies_24h',(select count(*) from ariba_community.replies r join ariba_community.posts p on p.id=r.post
    where r.created_at>now()-interval '24 hours' and not p.hidden and ariba_community.visible(r)),
  'open_reports',(select count(*) from ariba_community.reports where reviewed_at is null),
  'timings',coalesce((select jsonb_agg(to_jsonb(v) order by surface) from (
    select surface,count(*) as samples,
      round((percentile_cont(.5) within group(order by ready_ms))::numeric)::integer as median_ready,
      round((percentile_cont(.95) within group(order by ready_ms))::numeric)::integer as p95_ready,
      round((percentile_cont(.5) within group(order by ttfb_ms))::numeric)::integer as median_ttfb
    from ariba_admin_private.page_timings where minute>now()-interval '24 hours' group by surface
  ) v),'[]'::jsonb)
 ) into report;
 return report;
end $$;
revoke all on function public.ariba_site_health() from public, anon, authenticated;
grant execute on function public.ariba_site_health() to authenticated;
create or replace function public.ariba_community_read(mode text, options jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid();
  chosen uuid;
  offset_rows integer := greatest(0, least(coalesce((options->>'offset')::integer,0),5000));
  topic_filter text := nullif(options->>'topic','');
  phrase text := left(coalesce(options->>'search',''),120);
  feed text := coalesce(options->>'feed','all');
  weekly_post uuid;
  moderator boolean;
  result jsonb;
begin
  if not ariba_admin_private.workspace_access() then raise exception 'Sign in to use Community' using errcode='42501'; end if;
  if mode='feed' then
    weekly_post:=ariba_community.weekly();
    select jsonb_build_object(
      'nickname',ariba_community.alias(me),
      'moderator',public.ariba_is_owner(),
      'unread',(select count(*) from ariba_community.follows f join ariba_community.posts p on p.id=f.post
        where f.user_id=me and not p.hidden and exists(select from ariba_community.replies r where r.post=f.post and r.author<>me and r.created_at>f.seen_at and ariba_community.visible(r))),
      'challenge',(select jsonb_build_object('id',id,'body',body,'topic',topic) from ariba_community.posts where id=weekly_post and not hidden),
      'posts',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from (
        select p.id,p.kind,p.topic,p.body,p.created_at,p.accepted,ariba_community.alias(p.author) as author,
          (select count(*) from ariba_community.replies r where r.post=p.id and ariba_community.visible(r)) as replies,
          exists(select from ariba_community.replies r where r.post=p.id and r.author<>me and r.created_at>f.seen_at and ariba_community.visible(r)) as unread
        from ariba_community.posts p left join ariba_community.follows f on f.post=p.id and f.user_id=me
        where not p.hidden and (topic_filter is null or p.topic=topic_filter)
          and strpos(lower(p.body),lower(phrase))>0
          and (feed='all' or (feed='following' and f.post is not null)
            or (feed='unanswered' and p.kind='question' and not exists(select from ariba_community.replies r where r.post=p.id and r.kind='answer' and not r.hidden)))
        order by p.created_at desc,p.id desc limit 20 offset offset_rows
      ) page),'[]'::jsonb)) into result;
  elsif mode='thread' then
    chosen := (options->>'post')::uuid;
    update ariba_community.follows set seen_at=now() where user_id=me and post=chosen and seen_at<now()-interval '3 seconds';
    select jsonb_build_object(
      'id',p.id,'kind',p.kind,'topic',p.topic,'body',p.body,'created_at',p.created_at,'author',ariba_community.alias(p.author),
      'mine',p.author=me,'deletion_protected',p.answer_accepted_once,'accepted',p.accepted,'walkthrough',p.walkthrough,'screenshot',p.screenshot,
      'following',exists(select from ariba_community.follows where user_id=me and post=p.id),
      'replies',coalesce((select jsonb_agg(to_jsonb(page) order by pinned desc,created_at,id) from (
        select r.id,r.parent,r.kind,r.body,r.created_at,ariba_community.alias(r.author) as author,
          coalesce(r.id=p.accepted,false) as pinned,
          (select count(*) from ariba_community.likes where reply=r.id) as likes,
          exists(select from ariba_community.likes where reply=r.id and user_id=me) as liked,
          r.author=me as mine,
          (select count(*) from ariba_community.replies a join ariba_community.posts q on q.accepted=a.id
            where a.author=r.author and not q.hidden and not a.hidden) as accepted_count,
          (select count(*) from ariba_community.replies a join ariba_community.posts q on q.accepted=a.id
            where a.author=r.author and q.topic='CIG' and not q.hidden and not a.hidden) as cig_count
        from ariba_community.replies r where r.post=p.id and ariba_community.visible(r)
        order by pinned desc,r.created_at,r.id limit 40 offset offset_rows
      ) page),'[]'::jsonb)) into result
    from ariba_community.posts p where p.id=chosen and not p.hidden;
  elsif mode='reports' then
    moderator:=public.ariba_admin_identity(me,(auth.jwt()->>'session_id')::uuid) and coalesce(auth.jwt()->>'aal'='aal2',false)
      and exists(select from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]')) a
        where a->>'method'='totp' and (a->>'timestamp')::bigint>=extract(epoch from now()-interval '15 minutes'));
    if not moderator then raise exception 'Verify your authenticator in Owner console first' using errcode='42501'; end if;
    select coalesce(jsonb_agg(to_jsonb(queue) order by id),'[]') into result from (
      select f.id,f.reason,f.created_at,p.topic,coalesce(r.body,p.body) as body
      from ariba_community.reports f join ariba_community.posts p on p.id=f.post left join ariba_community.replies r on r.id=f.reply
      where f.reviewed_at is null order by f.id limit 40
    ) queue;
  else raise exception 'Unknown Community view';
  end if;
  return result;
end $$;

commit;
