begin;
create schema ariba_community;
revoke all on schema ariba_community from public, anon, authenticated;

create table ariba_community.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 2 and 40)
);
create table ariba_community.posts (
  id uuid primary key default gen_random_uuid(),
  author uuid references auth.users on delete cascade,
  kind text not null check (kind in ('question','post','challenge')),
  topic text not null check (topic in ('Sourcing','SLP','Contracts','Procurement Integration','Commerce Automation','CIG','S/4HANA','General')),
  body text not null check (char_length(btrim(body)) between 1 and 800),
  created_at timestamptz not null default now(),
  hidden boolean not null default false,
  week date unique,
  walkthrough text,
  screenshot text check (screenshot is null or (char_length(screenshot)<=180000 and screenshot ~ '^data:image/webp;base64,UklGR[A-Za-z0-9+/=]+$')),
  accepted uuid
);
create index community_posts_feed on ariba_community.posts(created_at desc,id);
create index community_posts_author on ariba_community.posts(author);
create table ariba_community.replies (
  id uuid primary key default gen_random_uuid(),
  post uuid not null references ariba_community.posts on delete cascade,
  author uuid not null references auth.users on delete cascade,
  parent uuid references ariba_community.replies on delete cascade,
  kind text not null check (kind in ('answer','comment')),
  body text not null check (char_length(btrim(body)) between 1 and 800),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index community_replies_post_time on ariba_community.replies(post,created_at,id);
create index community_replies_author on ariba_community.replies(author);
alter table ariba_community.posts add constraint community_accepted_reply foreign key(accepted) references ariba_community.replies on delete set null;
create index community_accepted on ariba_community.posts(accepted) where accepted is not null;
create table ariba_community.likes (
  user_id uuid not null references auth.users on delete cascade,
  reply uuid not null references ariba_community.replies on delete cascade,
  primary key(reply,user_id)
);
create table ariba_community.follows (
  user_id uuid not null references auth.users on delete cascade,
  post uuid not null references ariba_community.posts on delete cascade,
  seen_at timestamptz not null default now(),
  primary key(user_id,post)
);
create table ariba_community.reports (
  id bigint generated always as identity primary key,
  reporter uuid not null references auth.users on delete cascade,
  post uuid not null references ariba_community.posts on delete cascade,
  reply uuid references ariba_community.replies on delete cascade,
  reason text not null check (reason in ('Sensitive information','Spam','Harassment','Other')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique nulls not distinct(reporter,post,reply)
);
create index community_reports_pending on ariba_community.reports(id) where reviewed_at is null;

create function ariba_community.visible(reply ariba_community.replies)
returns boolean language sql stable set search_path='' as $$
  select not reply.hidden and (reply.parent is null or exists(
    select from ariba_community.replies r where r.id=reply.parent and not r.hidden
  ))
$$;
create function ariba_community.alias(person uuid)
returns text language sql stable set search_path='' as $$
  select case when person is null then 'Integration Desk' else coalesce(
    (select nickname from ariba_community.profiles where user_id=person),'Member '||left(person::text,6)) end
$$;
create function ariba_community.weekly()
returns uuid language plpgsql set search_path='' as $$
declare
  monday date := date_trunc('week', now() at time zone 'Asia/Kolkata')::date;
  slot integer := ((monday - date '2026-12-07')/7 % 4 + 4) % 4 + 1;
  result_id uuid;
  topics text[] := array['CIG','Sourcing','SLP','Procurement Integration'];
  prompts text[] := array[
    'A fictional QuoteRequest succeeds in DEV but fails schema validation in QAS. What would you compare first, and what evidence would separate a mapping issue from an endpoint issue?',
    'A fictional sourcing event awards five lines across two suppliers, but only one PO appears. How would you trace each award from SAP Ariba through CIG to S/4HANA?',
    'A fictional supplier update reaches CIG but S/4HANA does not assign the expected ERP ID. Which identifiers and BP or CVI settings would you compare?',
    'In a fictional PO integration, QAS receives the PO but the bid comparison attachment is missing. Where would you look to isolate the missing attachment?'
  ];
  solutions text[] := array[
    'Compare the redacted outbound messages and schema versions for the same scenario. Check the CIG transaction stage and endpoint routing. A schema validation failure before the outbound call points to message structure or mapping.',
    'Trace each award and supplier independently using the event and message references. Compare CIG transactions, target ERP IDs, and the resulting S/4HANA PO or application errors for both suppliers.',
    'Compare the supplier identifier and ERP ID mapping at each hop, then verify the BP grouping, number range, and CVI assignment in S/4HANA. Compare against a working supplier in the same environment.',
    'Check whether the source document generated the attachment, whether the outbound message contains its reference or content, and whether CIG and the destination retained it. Compare the scenario and attachment configuration against a working example.'
  ];
begin
  select id into result_id from ariba_community.posts where week=monday;
  if result_id is not null then return result_id; end if;
  insert into ariba_community.posts(kind,topic,body,week,walkthrough)
  values('challenge',topics[slot],prompts[slot],monday,solutions[slot]) on conflict(week) do nothing;
  select id into result_id from ariba_community.posts where week=monday;
  return result_id;
end $$;

create function public.ariba_community_read(mode text, options jsonb default '{}')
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
      'mine',p.author=me,'accepted',p.accepted,'walkthrough',p.walkthrough,'screenshot',p.screenshot,
      'following',exists(select from ariba_community.follows where user_id=me and post=p.id),
      'replies',coalesce((select jsonb_agg(to_jsonb(page) order by pinned desc,created_at,id) from (
        select r.id,r.parent,r.kind,r.body,r.created_at,ariba_community.alias(r.author) as author,
          coalesce(r.id=p.accepted,false) as pinned,
          (select count(*) from ariba_community.likes where reply=r.id) as likes,
          exists(select from ariba_community.likes where reply=r.id and user_id=me) as liked,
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

create function public.ariba_community_write(action text, input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid();
  post_id uuid := nullif(input->>'post','')::uuid;
  reply_id uuid := nullif(input->>'reply','')::uuid;
  target ariba_community.posts;
  response ariba_community.replies;
  report ariba_community.reports;
  content text := btrim(coalesce(input->>'body',''));
  operation_kind text := input->>'kind';
  result_id uuid;
begin
  if not ariba_admin_private.workspace_access() then raise exception 'Sign in to use Community' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ariba-community:'||me::text,0));
  if action='nickname' then
    insert into ariba_community.profiles values(me,btrim(input->>'nickname')) on conflict(user_id) do update set nickname=excluded.nickname;
  elsif action='post' then
    if operation_kind is null or operation_kind not in ('post','question') then raise exception 'Select a post type'; end if;
    if (select count(*) from ariba_community.posts where author=me and created_at>now()-interval '1 hour')>=10 then
      raise exception 'Posting limit reached. Try again later.';
    end if;
    insert into ariba_community.posts(author,kind,topic,body,screenshot) values(me,operation_kind,input->>'topic',content,nullif(input->>'screenshot','')) returning id into result_id;
    insert into ariba_community.follows(user_id,post) values(me,result_id);
  elsif action in ('dismiss_report','hide_reported') then
    perform public.ariba_community_read('reports','{}');
    select * into report from ariba_community.reports where id=(input->>'id')::bigint and reviewed_at is null for update;
    if not found then raise exception 'Report has already been reviewed'; end if;
    if action='hide_reported' then
      if report.reply is null then update ariba_community.posts set hidden=true,accepted=null where id=report.post;
      else
        update ariba_community.replies set hidden=true where id=report.reply;
        update ariba_community.posts set accepted=null where id=report.post and accepted=report.reply;
      end if;
      update ariba_community.reports set reviewed_at=now() where post=report.post
        and (report.reply is null or reply=report.reply) and reviewed_at is null;
    else update ariba_community.reports set reviewed_at=now() where id=report.id;
    end if;
  else
    select * into target from ariba_community.posts where id=post_id and not hidden for update;
    if not found then raise exception 'This post is unavailable'; end if;
    if reply_id is not null then
      select * into response from ariba_community.replies r where r.id=reply_id and r.post=post_id and ariba_community.visible(r);
      if not found then raise exception 'This reply is unavailable'; end if;
    end if;
    case action
      when 'reply' then
        if operation_kind='answer' and (target.kind='post' or reply_id is not null) then raise exception 'Answers belong to questions or challenges'; end if;
        if response.parent is not null then raise exception 'Reply to the top-level message'; end if;
        if (select count(*) from ariba_community.replies where author=me and created_at>now()-interval '1 hour')>=30 then
          raise exception 'Reply limit reached. Try again later.';
        end if;
        insert into ariba_community.replies(post,author,parent,kind,body) values(post_id,me,reply_id,operation_kind,content);
      when 'like' then
        if reply_id is null or response.kind<>'answer' or response.author=me then raise exception 'Only other members’ answers can be liked'; end if;
        if coalesce((input->>'enabled')::boolean,false) then insert into ariba_community.likes values(me,reply_id) on conflict do nothing;
        else delete from ariba_community.likes where user_id=me and reply=reply_id; end if;
      when 'accept' then
        if target.author is distinct from me or target.kind<>'question' or reply_id is null or response.kind<>'answer' or response.author=me then
          raise exception 'Only the question author can accept another member’s answer';
        end if;
        update ariba_community.posts set accepted=case when accepted=reply_id then null else reply_id end where id=post_id;
      when 'follow' then
        if coalesce((input->>'enabled')::boolean,false) then insert into ariba_community.follows(user_id,post) values(me,post_id) on conflict do nothing;
        else delete from ariba_community.follows where user_id=me and post=post_id; end if;
      when 'report' then
        if (select count(*) from ariba_community.reports where reporter=me and created_at>now()-interval '1 hour')>=20 then
          raise exception 'Report limit reached. Try again later.';
        end if;
        insert into ariba_community.reports(reporter,post,reply,reason) values(me,post_id,reply_id,input->>'reason') on conflict do nothing;
      else raise exception 'Unknown Community action';
    end case;
  end if;
  return jsonb_build_object('ok',true,'id',result_id);
end $$;
revoke all on function public.ariba_community_read(text,jsonb),public.ariba_community_write(text,jsonb) from public,anon,authenticated;
grant execute on function public.ariba_community_read(text,jsonb),public.ariba_community_write(text,jsonb) to authenticated;
commit;
