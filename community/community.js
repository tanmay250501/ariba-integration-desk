import {watchIdle} from '/account/idle.js';
import { reviewDraft } from '/guard.js';
import { recordReady } from '/account/telemetry.js';
import { trackPresence } from '/account/presence.js';
import { createClient } from '/vendor/supabase-js@2.89.0/client.js';
import { supabaseUrl, supabaseKey } from '/account/config.js';

const client=createClient(supabaseUrl,supabaseKey,{auth:{flowType:'pkce'}});
const q=selector=>document.querySelector(selector);
const notice=q('#notice'), posts=q('#posts'), thread=q('#thread'), reportDialog=q('#report-dialog');
const topics=['Sourcing','SLP','Contracts','Procurement Integration','Commerce Automation','CIG','S/4HANA','General'];
const time=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let activeUser, reportTarget, deleteTarget, deletingThread=false, feedOffset=0, routeRevision=0, threadOffset=0;
let filters={feed:'all',topic:'',search:''};

function node(tag,value,style) {
 const element=document.createElement(tag);
 if(value!==undefined) element.textContent=value;
 if(style) element.className=style;
 return element;
}
const actionPaths={"add":"M5 3v10a4 4 0 0 0 4 4h3 M17 12v10 M12 17h10 M3 3h4","picture":"M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M3 17l5-5 4 4 4-5 5 6 M15 8a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 0 1 15 8Z","Open discussion":"M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-8l-6 4v-5a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3Z M8 9h8 M8 13h5","Back to feed":"M20 12H4m7-7-7 7 7 7","Report":"M5 21V4c5-5 9 5 15 0v10c-6 5-10-5-15 0","Follow thread":"M18 9a6 6 0 0 0-12 0c0 4-2 6-3 8h18c-1-2-3-4-3-8M10 20q2 3 4 0","Unfollow":"M3 3l18 18M6 7v2c0 4-2 6-3 8h14M10 20q2 3 4 0M10 3a6 6 0 0 1 8 6l1 4","Delete thread":"M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7","Reveal walkthrough":"M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14"};
function actionIcon(control,label){
 if(!Object.hasOwn(actionPaths,label))return control;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',actionPaths[label]);svg.append(path);
 control.replaceChildren(svg);control.title=label;
 control.setAttribute('aria-label',label);control.classList.add('desk-action');
 if(label==='Unfollow')control.classList.add('following');
 return control;
}
function link(text,href) {
 const anchor=node('a',text);
 anchor.href=href;
 return actionIcon(anchor,text);
}
function button(text,callback) {
 const element=node('button',text);
 element.type='button';
 element.onclick=()=>busy(element,callback);
 return actionIcon(element,text);
}
async function busy(control,callback,status=notice) {
 control.disabled=true;
 status.textContent='';
 try { await callback(); }
 catch(error) { status.textContent=error.message||'This action could not be completed.'; }
 finally { control.disabled=false; }
}
async function read(mode,options={}) {
 const {data,error}=await client.rpc('ariba_community_read',{mode,options});
 if(error) throw error;
 return data;
}
async function write(action,input={}) {
 if(['post','reply'].includes(action)&&!reviewDraft(Object.values(input).filter(v=>typeof v==='string'&&!v.startsWith('data:image/')).join(' ')))throw Error('Sharing cancelled. Review your draft.');
 const {data,error}=await client.rpc('ariba_community_write',{action,input});
 if(error) throw error;
 return data;
}
function postUrl(id) { return '#post-'+id; }
function meta(item) {
 const row=node('div',undefined,'meta');
 const initials=item.author.trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]?.toUpperCase()).join('');
 const avatar=node('span',initials||'ID','avatar');
 avatar.setAttribute('aria-hidden','true');
 const identity=node('div',undefined,'identity');
 const date=node('time',time.format(new Date(item.created_at)));
 date.dateTime=item.created_at;
 identity.append(node('strong',item.author),date);
 row.append(avatar,identity);
 return row;
}
function tag(text,variant='tag') { return node('span',text,variant); }
function formFields(form){ return Object.fromEntries(new FormData(form)); }
function card(post) {
 const article=node('article',undefined,'entry');
 const heading=meta(post);
 const labels=node('div',undefined,'card-labels');
 labels.append(tag({challenge:'Challenge',question:'Question',post:'Update'}[post.kind]),tag(post.topic));
 if(post.accepted) labels.append(tag('Answered','badge'));
 if(post.unread) labels.append(tag('New replies','badge'));
 heading.append(labels);
 const footer=node('footer',undefined,'card-footer');
 const replyCount=post.replies+' '+(post.replies===1?'reply':'replies');
 footer.append(node('span',replyCount),link('Open discussion',postUrl(post.id)));
 article.append(heading,node('p',post.body,'body card-body'),footer);
 return article;
}
let feedRequest=0;
async function showFeed(append=false) {
 const request=++feedRequest;
 const revision=routeRevision;
 const skeleton=node('div',undefined,'sk sk-stack');
 skeleton.role='status';skeleton.setAttribute('aria-label','Loading discussions');
 skeleton.innerHTML='<div class="sk-tile sk-post"><div class="sk-lineup"><i class="face"></i><i class="short"></i></div><i class="name"></i><i class="mid"></i></div>'.repeat(2);
 if(append)posts.append(skeleton);else posts.replaceChildren(skeleton);
 let data;
 try{data=await read('feed',{...filters,offset:append?feedOffset:0})}finally{skeleton.remove()}
 if(revision!==routeRevision||request!==feedRequest) return;
 if(!append) {
  posts.replaceChildren();
  feedOffset=0;
 }

 posts.append(...data.posts.map(card));
 if(!append&&!data.posts.length) posts.append(node('p','No conversations match these filters.','panel'));
 feedOffset+=data.posts.length;
 q('#more').hidden=data.posts.length<20;
 const count=q('#following-count');
 count.hidden=!data.unread;
 count.textContent=data.unread;
 for(const tab of q('#feed-tabs').querySelectorAll('button')) {
  tab.setAttribute('aria-pressed',String(tab.dataset.feed===filters.feed));
 }
 const nickname=q('#profile input');
 if(!nickname.dataset.changed) nickname.value=data.nickname;
 q('#moderation-entry').hidden=!data.moderator;
 q('#challenge').hidden=!data.challenge;
 if(data.challenge) {
  q('#challenge-text').textContent=data.challenge.body;
  q('#challenge-link').href=postUrl(data.challenge.id);
 }
}
function openReport(post,reply) {
 reportTarget={post,reply};
 q('#report-form').reset();
 q('#report-status').textContent='';
 reportDialog.showModal();
}
function actionRow() { return node('div',undefined,'actions'); }
function replyForm(post,parent=null) {
 const form=node('form',undefined,'reply-form');
 if(!parent&&post.kind!=='post') {
  const label=node('label','Reply type');
  const select=node('select');
  select.name='kind';
  select.append(new Option('Answer','answer'),new Option('Comment','comment'));
  label.append(select);
  form.append(label);
 }
 const label=node('label',parent?'Comment':post.kind==='post'?'Comment':'Your reply');
 const body=node('textarea');
 body.name='body';
 body.required=true;
 body.maxLength=800;
 body.rows=3;
 label.append(body);
 const submit=node('button',parent||post.kind==='post'?'Post comment':'Post reply','accent');
 submit.type='submit';
 form.append(label,submit);
 form.onsubmit=event=>{
  event.preventDefault();
  const fields=formFields(form);
  busy(submit,async()=>{
   await write('reply',{post:post.id,reply:parent,kind:fields.kind??'comment',body:fields.body});
   if(!parent) threadOffset=0;
   await showThread(post.id);
   notice.textContent='Reply posted.';
  });
 };
 return form;
}
function replyCard(post,reply) {
 const article=node('article',undefined,'entry'+(reply.parent?' nested':'')+(reply.pinned?' accepted':''));
 const header=meta(reply);
 header.append(tag(reply.kind==='answer'?'Answer':'Comment'));
 if(reply.pinned)header.append(tag('Verified by thread author','badge'));
 const points=(Number(reply.accepted_count)||0)*10;
 if(points)header.append(tag(points+' reputation · 10 per accepted fix','badge'));
 if(reply.accepted_count>0)header.append(tag(reply.accepted_count+' accepted fixes','badge'));
 if(reply.accepted_count>0) header.append(tag('First Accepted Fix','badge'));
 if(reply.cig_count>=3) header.append(tag('CIG Troubleshooter','badge'));
 const actions=actionRow();
 if(reply.mine) {
  const total=node('span','👍 '+reply.likes+' · Your reply','tag');
  actions.append(total);
 } else {
  const vote=node('button','👍 '+reply.likes);
  vote.type='button';
  const reactionStatus=node('span',undefined,'hint');
  reactionStatus.setAttribute('role','status');
  vote.onclick=()=>busy(vote,async()=>{
   await write('like',{post:post.id,reply:reply.id,enabled:!reply.liked});
   await showThread(post.id);
  },reactionStatus);
  vote.setAttribute('aria-pressed',String(reply.liked));
  vote.setAttribute('aria-label',(reply.liked?'Remove thumbs up':'Give thumbs up')+' ('+reply.likes+')');
  actions.append(vote,reactionStatus);
 }
 if(reply.kind==='answer'&&post.kind==='question'&&post.mine&&!reply.mine) {
  actions.append(button(reply.pinned?'Undo accepted answer':'Accept answer',async()=>{
   if(!reply.pinned&&!post.deletion_protected&&!confirm('Accept this answer? The thread will be protected from deletion once an answer has been accepted.')) return;
  await write('accept',{post:post.id,reply:reply.id});
   threadOffset=0;
   await showThread(post.id);
  }));
 }
 actions.append(button('Report',()=>openReport(post.id,reply.id)));
 article.append(header,node('p',reply.body,'body'),actions);
 if(!reply.parent) {
  const detail=node('details');
  detail.append(node('summary','Add a comment'),replyForm(post,reply.id));
  article.append(detail);
 }
 return article;
}
async function showThread(id) {
 const revision=routeRevision;
 const post=await read('thread',{post:id,offset:threadOffset});
 if(revision!==routeRevision) return;
 const back=link('Back to feed','#feed');
 back.classList.add('thread-back');
 thread.replaceChildren(back);
 if(!post) {
  thread.append(node('p','This conversation is unavailable.','panel'));
  return;
 }
 const article=node('article',undefined,'entry');
 const header=meta(post);
 header.append(tag(post.topic));
 if(post.accepted) header.append(tag('Answered','badge'));
 article.append(header,node('p',post.body,'body'));
 const related=node('details');related.append(node('summary','Related questions'));article.append(related);
 related.ontoggle=async()=>{
  if(!related.open||related.children.length>1)return;
  const status=node('p','Finding related questions…');related.append(status);
  try{
   const candidates=await read('feed',{feed:'all',topic:post.topic,search:'',offset:0});
   const words=new Set(post.body.toLowerCase().match(/[a-z0-9_-]{4,}/g)||[]);
   const score=p=>(p.body.toLowerCase().match(/[a-z0-9_-]{4,}/g)||[]).filter(w=>words.has(w)).length;
   const other=candidates.posts.filter(p=>p.id!==id&&p.kind==='question').sort((a,b)=>score(b)-score(a)).slice(0,4);
   status.textContent=other.length?'':'No other questions in this topic yet.';
   for(const p of other)related.append(link(p.body.slice(0,100),postUrl(p.id)),node('br'));
  }catch{status.textContent='Related questions unavailable.'}
 };
 if(post.screenshot) {
  const image=node('img');
  image.loading='lazy';image.decoding='async';
  image.src=post.screenshot;
  image.alt='Screenshot shared by the post author';
  article.append(image);
 }
 const actions=actionRow();
 actions.append(button(post.following?'Unfollow':'Follow thread',async()=>{
  await write('follow',{post:id,enabled:!post.following});
  await showThread(id);
 }));
 actions.append(button('Report',()=>openReport(id)));
 if(post.mine) {
  if(post.deletion_protected||post.accepted) {
   actions.append(node('span','Protected because an answer was accepted','hint'));
  } else {
   const remove=button('Delete thread',()=>{
    deleteTarget=post.id;
    q('#delete-thread-status').textContent='';
    q('#delete-thread-dialog').showModal();
   });
   remove.classList.add('danger-outline');
   actions.append(remove);
  }
 }
 article.append(actions);
 if(post.walkthrough) {
  const walkthrough=node('details');
  const toggle=actionIcon(node('summary'),'Reveal walkthrough');
  walkthrough.ontoggle=()=>{toggle.title=walkthrough.open?'Hide walkthrough':'Reveal walkthrough';toggle.setAttribute('aria-label',toggle.title)};
  walkthrough.append(toggle,node('p',post.walkthrough));
  article.append(walkthrough);
 }
 const composer=node('section',undefined,'panel');
 composer.append(node('h2',post.kind==='post'?'Join the conversation':'Share your reasoning'),replyForm(post));
 thread.append(article,composer,node('h2','Replies'));
 if(!post.replies.length) thread.append(node('p','No replies on this page.'));
 const top=post.replies.filter(reply=>!reply.parent);
 const comments=post.replies.filter(reply=>reply.parent);
 const currentParents=new Set(top.map(reply=>reply.id));
 for(const reply of top) {
  thread.append(replyCard(post,reply));
  for(const comment of comments.filter(item=>item.parent===reply.id)) thread.append(replyCard(post,comment));
 }
 for(const comment of comments.filter(item=>!currentParents.has(item.parent))) {
  const card=replyCard(post,comment);
  card.prepend(node('small','Comment on an earlier reply','hint'));
  thread.append(card);
 }
 const paging=actionRow();
 if(threadOffset) paging.append(button('Previous replies',()=>{threadOffset-=40;return showThread(id);}));
 if(post.replies.length===40) paging.append(button('More replies',()=>{threadOffset+=40;return showThread(id);}));
 thread.append(paging);
}
async function showReports() {
 const revision=routeRevision;
 const reports=await read('reports');
 if(revision!==routeRevision) return;
 const list=q('#reports-list');
 list.replaceChildren();
 if(!reports.length) list.append(node('p','No reports to review.'));
 for(const report of reports) {
  const card=node('article',undefined,'entry');
  const actions=actionRow();
  actions.append(button('Dismiss',async()=>{
   await write('dismiss_report',{id:report.id});
   await showReports();
  }),button('Hide content',async()=>{
   if(!confirm('Hide this reported content from the community?')) return;
   await write('hide_reported',{id:report.id});
   await showReports();
  }));
  card.append(node('h3',report.reason+' · '+report.topic),node('p',report.body,'body'),actions);
  list.append(card);
 }
}
async function navigate() {
 routeRevision++;
 threadOffset=0;
 const current=location.hash.slice(1);
 const id=current.startsWith('post-')?current.slice(5):'';
 const reportMode=current==='reports';
 thread.hidden=!uuid.test(id);
 q('#reports').hidden=!reportMode;
 q('#feed-layout').hidden=!thread.hidden||reportMode;
 notice.textContent='';
 try {
  if(reportMode) {
   q('#reports-list').replaceChildren();
   await showReports();
  } else if(!thread.hidden) {
   const pending=node('div',undefined,'sk sk-stack');
   pending.role='status';pending.setAttribute('aria-label','Loading discussion');
   pending.innerHTML='<div class="sk-post sk-tile"><div class="sk-row"><i class="face"></i><div class="sk-lines"><i class="mid"></i><i class="short"></i></div></div><i class="name"></i><div class="sk-lines"><i class=""></i><i class="mid"></i></div><i class="tag"></i></div><div class="sk-row"><i class="face"></i><div class="sk-lines"><i class="mid"></i><i class="short"></i></div></div><div class="sk-row"><i class="face"></i><div class="sk-lines"><i class="mid"></i><i class="short"></i></div></div><div class="sk-row"><i class="face"></i><div class="sk-lines"><i class="mid"></i><i class="short"></i></div></div>';
   thread.replaceChildren(pending);
   try{await showThread(id)}finally{pending.remove()}
  } else await showFeed();
  return true;
 } catch(error) { notice.textContent=error.message||'Community could not load.'; return false; }
}

async function screenshotData(file) {
 if(!file?.size) return undefined;
 if(file.size>12*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Choose a PNG, JPEG, or WebP image under 12 MB.');
 const image=await createImageBitmap(file);
 try {
  const canvas=document.createElement('canvas');
  let scale=Math.min(1,1280/Math.max(image.width,image.height));
  for(let attempt=0;attempt<4;attempt++) {
   canvas.width=Math.max(1,Math.round(image.width*scale));
   canvas.height=Math.max(1,Math.round(image.height*scale));
   canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
   const data=canvas.toDataURL('image/webp',.79);
   if(data.startsWith('data:image/webp;base64,UklGR')&&data.length<=180000) return data;
   scale*=.7;
  }
  throw Error('This screenshot could not be resized. Try a smaller image.');
 } finally { image.close(); }
}
q('#compose select[name=topic]').append(...topics.map(topic=>new Option(topic,topic)));
q('#filters select[name=topic]').append(new Option('All topics',''),...topics.map(topic=>new Option(topic,topic)));
const composeToggle=q('#compose-toggle');
const composePanel=q('#compose-panel');
function showComposer(open) {
 composePanel.hidden=!open;
 composeToggle.setAttribute('aria-expanded',String(open));
 if(open) q('#compose textarea').focus();
}
composeToggle.onclick=()=>showComposer(composePanel.hidden);
q('#feed-tabs').onclick=event=>{
 const tab=event.target.closest('button[data-feed]');
 if(!tab) return;
 q('#filters input[name=feed]').value=tab.dataset.feed;
 filters=formFields(q('#filters'));
 busy(tab,()=>showFeed());
};
q('#compose').onsubmit=event=>{
 event.preventDefault();
 const form=event.target;
 const fields=formFields(form);
 busy(event.submitter,async()=>{
  fields.screenshot=await screenshotData(fields.screenshot);
  const saved=await write('post',fields);
  form.reset();
  showComposer(false);
  location.hash=postUrl(saved.id);
 });
};
q('#filters').onsubmit=event=>{
 event.preventDefault();
 filters=formFields(event.target);
 busy(event.submitter,()=>showFeed());
};
q('#more').onclick=()=>busy(q('#more'),()=>showFeed(true));
q('#profile input').oninput=event=>{event.target.dataset.changed='yes';};
q('#profile').onsubmit=event=>{
 event.preventDefault();
 busy(event.submitter,async()=>{
  await write('nickname',formFields(event.target));
  delete q('#profile input').dataset.changed;
  await showFeed();
  notice.textContent='Display name saved.';
 });
};
q('#reports-button').onclick=()=>{location.hash='reports';};
q('#report-cancel').onclick=()=>reportDialog.close();
q('#report-form').onsubmit=event=>{
 event.preventDefault();
 busy(event.submitter,async()=>{
  await write('report',{...reportTarget,...formFields(event.target)});
  reportDialog.close();
  notice.textContent='Report submitted for review.';
 },q('#report-status'));
};
const deleteDialog=q('#delete-thread-dialog');
const deleteCancel=q('#delete-thread-cancel');
deleteCancel.onclick=()=>deleteDialog.close();
deleteDialog.addEventListener('cancel',event=>{if(deletingThread)event.preventDefault();});
q('#delete-thread-form').onsubmit=event=>{
 event.preventDefault();
 if(deletingThread||!deleteTarget) return;
 busy(event.submitter,async()=>{
  deletingThread=true;
  deleteCancel.disabled=true;
  try {
   const {error}=await client.rpc('ariba_delete_community_thread',{thread_id:deleteTarget});
   if(error) throw error;
   deleteDialog.close();
   deleteTarget=null;
   history.replaceState(null,'','#feed');
   await navigate();
   notice.textContent='Thread deleted.';
  } finally {deletingThread=false;deleteCancel.disabled=false;}
 },q('#delete-thread-status'));
};
async function start() {
 const startup=performance.now();
 const {data,error}=await client.auth.getUser();
 if(error||!data.user) {
  notice.textContent='';
  q('#signed-out').hidden=false;
  return;
 }
  watchIdle(client,data.user.id);
 activeUser=data.user.id;
 if(!await navigate()) return;
 q('#member').hidden=false;
 const online=q('#online-count');
 const stopPresence=trackPresence(client,count=>{
  online.hidden=count===null;
  if(count!==null) q('#online-label').textContent=count+' online';
 });
 recordReady(client,'Community',startup);
 window.addEventListener('hashchange',navigate);
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(session?.user.id&&session.user.id!==activeUser)) {
   stopPresence();
   location.replace('/community/');
  }
 });
}
start().catch(error=>{notice.textContent=error.message||'Community is unavailable.';}).finally(()=>document.querySelector('[data-boot]')?.remove());
