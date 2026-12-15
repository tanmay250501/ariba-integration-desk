create table desk_internal.courses(
 id uuid primary key default gen_random_uuid(), title text not null, topic text not null, level text not null, summary text not null,
 lessons jsonb not null, state text not null default 'draft' check(state in ('draft','published','retired')),
 revision integer not null default 1, updated timestamptz default now());
create table desk_internal.learners(
 learner uuid references auth.users(id) on delete cascade, course uuid references desk_internal.courses(id), display_name text not null,
 started timestamptz default now(), passed integer not null default 0, finished timestamptz, credential uuid unique,
 primary key(learner,course));
create index learning_course_idx on desk_internal.learners(course);
alter table desk_internal.courses enable row level security;
alter table desk_internal.learners enable row level security;
revoke all on desk_internal.courses,desk_internal.learners from public,anon,authenticated;
create policy internal_only on desk_internal.courses for all using(false) with check(false);
create policy internal_only on desk_internal.learners for all using(false) with check(false);

create function desk_internal.learning(op text,x jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); teacher boolean; cid uuid:=(x->>'id')::uuid; c desk_internal.courses; e desk_internal.learners; lesson jsonb; n integer; answer integer;
begin
 if u is null or ariba_admin_private.workspace_access() is not true then raise exception 'Sign in to your workspace first.';end if;
 teacher:=coalesce(desk_internal.ariba_is_owner(),false) and coalesce(auth.jwt()->>'aal','')='aal2' and public.ariba_admin_identity(u,(auth.jwt()->>'session_id')::uuid);
 if op='catalog' then
  return jsonb_build_object('owner',desk_internal.ariba_is_owner(),'teacher',teacher,'courses',coalesce((
  select jsonb_agg(jsonb_build_object('id',a.id,'title',a.title,'topic',a.topic,'level',a.level,'summary',a.summary,'state',a.state,'revision',a.revision,'count',jsonb_array_length(a.lessons),
   'minutes',(select sum((j->>'minutes')::int) from jsonb_array_elements(a.lessons) j),
   'passed',b.passed,'name',b.display_name,'finished',b.finished,'credential',b.credential,
   'enrolled',case when teacher then (select count(*) from desk_internal.learners where course=a.id) end,
   'graduates',case when teacher then (select count(*) from desk_internal.learners where course=a.id and finished is not null) end)
   order by a.updated desc) from desk_internal.courses a left join desk_internal.learners b on b.course=a.id and b.learner=u where a.state='published' or teacher or (a.state='retired' and b.learner=u)),'[]'));
 end if;
 if op='save' and teacher then
  if coalesce(length(trim(x->>'title')),0) not between 1 and 120 or coalesce(length(trim(x->>'topic')),0) not between 1 and 60 or coalesce(length(trim(x->>'summary')),0) not between 1 and 500 or coalesce(x->>'level','') not in ('Beginner','Intermediate','Advanced') or jsonb_typeof(x->'lessons') is distinct from 'array' or jsonb_array_length(x->'lessons') not between 1 and 40 then raise exception 'Complete the course details and add 1–40 lessons.';end if;
  for lesson in select * from jsonb_array_elements(x->'lessons') loop
   if coalesce(length(trim(lesson->>'title')),0) not between 1 and 140 or coalesce(length(trim(lesson->>'body')),0) not between 1 and 30000 or coalesce((lesson->>'minutes')::int,0) not between 1 and 600 or coalesce(length(trim(lesson->>'question')),0) not between 1 and 500 or coalesce((lesson->>'answer')::int,-1) not between 0 and 2 or jsonb_typeof(lesson->'choices') is distinct from 'array' or jsonb_array_length(lesson->'choices')<>3 or (select count(distinct lower(trim(v))) from jsonb_array_elements_text(lesson->'choices') v where length(trim(v)) between 1 and 300)<>3 or (coalesce(lesson->>'link','')<>'' and lesson->>'link' !~ '^https://[^[:space:]]+$') then raise exception 'Each lesson needs content, minutes, three different choices, a correct answer and an optional HTTPS resource.';end if;
  end loop;
  if cid is null then
   insert into desk_internal.courses(title,topic,level,summary,lessons) values(trim(x->>'title'),trim(x->>'topic'),x->>'level',trim(x->>'summary'),x->'lessons') returning id into cid;
  else
   update desk_internal.courses set title=trim(x->>'title'),topic=trim(x->>'topic'),level=x->>'level',summary=trim(x->>'summary'),lessons=x->'lessons',revision=revision+1,updated=now() where id=cid and state='draft' and revision=(x->>'revision')::int;
   if not found then raise exception 'Draft changed or already published. Reopen it.';end if;
  end if;
  return jsonb_build_object('id',cid);
 end if;
 select * into c from desk_internal.courses where id=cid for update;
 if not found then raise exception 'Course unavailable.';end if;
 if teacher and op in ('publish','retire') then
  if (op='publish' and c.state<>'draft') or (op='retire' and c.state<>'published') or c.revision is distinct from (x->>'revision')::int then raise exception 'Reopen the latest course version.';end if;
  update desk_internal.courses set state=case when op='publish' then 'published' else 'retired' end,revision=revision+1,updated=now() where id=cid;
  return '{}'::jsonb;
 end if;
 if op='edit' and teacher then return c.lessons;end if;
 if op='enroll' and c.state='published' then
  if coalesce(length(trim(x->>'name')),0) not between 1 and 80 then raise exception 'Enter your name for the certificate.';end if;
  insert into desk_internal.learners(learner,course,display_name) values(u,cid,trim(x->>'name')) on conflict do nothing;
  return '{}'::jsonb;
 end if;
 select * into e from desk_internal.learners where learner=u and course=cid;
 if op='outline' and (c.state='published' or e.learner is not null or teacher) then
  return (select jsonb_agg(case when e.learner is not null and ordinality<=e.passed+1 then value-'answer' else jsonb_build_object('title',value->>'title','minutes',value->'minutes') end order by ordinality) from jsonb_array_elements(c.lessons) with ordinality);
 end if;
 if op='answer' and e.learner is not null and e.finished is null then
  n:=jsonb_array_length(c.lessons);
  if e.passed is distinct from (x->>'index')::int then raise exception 'Progress changed. Reopen the course.';end if;
  answer:=(c.lessons->e.passed->>'answer')::int;
  if answer is distinct from (x->>'choice')::int then return jsonb_build_object('correct',false);end if;
  update desk_internal.learners set passed=passed+1,finished=case when passed+1=n then now() end,credential=case when passed+1=n then gen_random_uuid() end where learner=u and course=cid;
  return jsonb_build_object('correct',true);
 end if;
 raise exception 'This action is unavailable for your account.';
end $$;
create function public.desk_learning(op text,x jsonb) returns jsonb language sql security invoker set search_path='' as $$select desk_internal.learning(op,x)$$;
revoke all on function public.desk_learning(text,jsonb),desk_internal.learning(text,jsonb) from public,anon;
grant execute on function public.desk_learning(text,jsonb),desk_internal.learning(text,jsonb) to authenticated;
notify pgrst,'reload schema';
insert into desk_internal.courses(title,topic,level,summary,lessons,state) values('Trace an RFQ from S/4HANA to SAP Ariba','Sourcing','Beginner','Follow an RFQ through CIG, separate confirmed findings from assumptions and prepare a safe handover using fictional examples.', $lessons$[{"title":"Map the document journey","minutes":5,"body":"Start with the business document and write down the expected destination. For a practice RFQ, draw three checkpoints on paper. Label them S/4HANA, CIG and SAP Ariba Sourcing.\n\nAt each checkpoint, note the document ID, environment and timestamp with time zone. Keep identifiers as text so leading zeros survive. If an ID changes between systems, record both references.\n\nPractice • An RFQ numbered 001234 appears in QAS. Write a one-line trace that a colleague can follow without opening a production system.","question":"Which reference makes a handover easiest to reproduce?","choices":["RFQ 1234, sometime today","RFQ 001234 · QAS · 09:20 IST","The last RFQ I opened"],"answer":1,"link":""},{"title":"Separate evidence from assumptions","minutes":6,"body":"Suppose you can see an outbound RFQ in QAS and a failed message in CIG. You have confirmed the failure at that checkpoint. You have not yet established whether the cause is mapping, configuration or a rejected value.\n\nCompare a successful example in the same environment. Record the exact error and the first meaningful difference. Keep the proposed explanation under Pending Investigation until a controlled retest supports it.\n\nPractice • Write one confirmed finding and one follow-up question using this scenario. Use fictional data only.","question":"Which statement belongs under Confirmed Findings?","choices":["CIG recorded a failed message for the matching reference.","The supplier configuration is definitely incorrect.","A transport must be missing."],"answer":0,"link":""},{"title":"Prepare a safe handover","minutes":5,"body":"Build a handover with four parts. Describe the symptom, record what you verified, list the next action and name an owner. Include a retest criterion such as a matching RFQ appearing once in the expected SAP Ariba workspace.\n\nBefore sharing evidence, remove passwords, tokens, supplier banking details and confidential business data. Review every attachment separately. A successful technical acknowledgement alone may not confirm the final business outcome.\n\nPractice • Draft the retest note and identify who will validate it in QAS.","question":"What best supports closure of this RFQ issue?","choices":["A message left the source system.","The change was scheduled.","The expected RFQ was verified at the destination and evidence recorded."],"answer":2,"link":""}]$lessons$::jsonb,'published');