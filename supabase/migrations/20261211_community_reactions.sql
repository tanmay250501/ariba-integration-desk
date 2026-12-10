begin;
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
      'mine',p.author=me,'accepted',p.accepted,'walkthrough',p.walkthrough,'screenshot',p.screenshot,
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

create or replace function public.ariba_community_write(action text, input jsonb default '{}')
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
        if reply_id is null or response.author=me then raise exception 'You can give a thumbs up to a reply by another member'; end if;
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
commit;
