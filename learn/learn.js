import {watchIdle} from '/account/idle.js';
import {createClient} from '/vendor/supabase-js@2.89.0/client.js';
import {supabaseUrl,supabaseKey} from '/account/config.js';
const client=createClient(supabaseUrl,supabaseKey,{auth:{flowType:'pkce'}});
const q=s=>document.querySelector(s),view=q('#view'),nav=q('nav'),status=q('#status'),paper=q('#paper');
const esc=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const options=(list,current)=>list.map(t=>'<option '+(current===t?'selected':'')+'>'+esc(t)+'</option>').join('');
let data,user,dirty=false,busy=false,section='Explore';
const enrolled=c=>c.passed!=null;
const current=id=>data.courses.find(c=>c.id===id);
async function rpc(op,x={}){
 const {data,error}=await client.rpc('desk_learning',{op,x});
 if(error)throw error;
 return data
}
function error(e){status.textContent=e.message||'Please try again.';status.scrollIntoView({block:'center'})}
function button(label,handler,host=view,primary=false){
 const b=document.createElement('button');b.type='button';b.textContent=label;if(primary)b.className='primary';
 b.onclick=async()=>{if(busy)return;busy=b.disabled=true;status.textContent='';try{await handler()}catch(e){error(e)}finally{busy=b.disabled=false}};
 host.append(b);return b
}
function put(html,parent=view){parent.insertAdjacentHTML('beforeend',html);return parent.lastElementChild}
function clear(){
 paper.hidden=true;paper.replaceChildren();view.replaceChildren();status.textContent='';
 for(const b of nav.children)b.setAttribute('aria-current',String(b.textContent===section));
 window.scrollTo(0,0)
}
function back(){button('← '+section,()=>catalog(section))}
async function load(){
 data=await rpc('catalog');nav.replaceChildren();
 for(const label of ['Explore','My learning','Awards',...(data.owner?['Teach']:[])])button(label,()=>{if(!dirty||confirm('Discard unsaved course edits?')){dirty=false;catalog(label)}},nav)
}
function card(c,parent){
 const box=put('<article class="card"><div class="row"><span class="pill">'+esc(c.topic)+'</span><small>'+esc(c.level)+'</small></div><h3>'+esc(c.title)+'</h3><p>'+esc(c.summary)+'</p><div class="foot"><div class="meta">'+c.count+' lessons · '+c.minutes+' min · Certificate included</div></div></article>',parent);
 const foot=box.lastElementChild;
 if(section==='Awards'){
  put('<div class="medal" aria-label="Completion badge">✦</div><p>Completed '+date(c.finished)+'</p>',box);button('View certificate',()=>certificate(c),box,true);return
 }
 if(section==='Teach'){
  put('<b>'+esc(c.state)+' · '+c.enrolled+' enrolled · '+c.graduates+' completed</b>',foot);
  if(c.state==='draft'){
   button('Edit draft',()=>editor(c),foot);
   button('Publish',async()=>{if(confirm('Publish to all signed-in learners? Published lessons are locked to preserve progress.')){await rpc('publish',cRef(c));await load();catalog('Teach')}},foot,true)
  }else{
   button('Create revised draft',()=>editor(c,true),foot);
   if(c.state==='published')button('Retire course',async()=>{if(confirm('Stop new enrollments? Existing learners keep access.')){await rpc('retire',cRef(c));await load();catalog('Teach')}},foot)
  }
  return
 }
 if(enrolled(c))put('<span class="pill success">'+(c.finished?'Completed':c.passed+' of '+c.count+' passed')+'</span><progress max="'+c.count+'" value="'+c.passed+'"></progress>',foot);
 button(c.finished?'Review lessons':enrolled(c)?'Continue learning':'View journey',()=>journey(c),foot,true);
 if(c.finished)button('Certificate',()=>certificate(c),foot)
}
const date=s=>new Date(s).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
const cRef=c=>({id:c.id,revision:c.revision});
function catalog(label){
 section=label;clear();
 if(label==='Teach'&&!data.teacher){
  put('<div class="box"><h2>Instructor access</h2><p>Verify your authenticator in the owner console, then return to this page and refresh.</p><a href="/admin/">Open owner console →</a></div>');return
 }
 const courses=data.courses.filter(c=>label==='Teach'||(label==='Explore'?c.state==='published':label==='Awards'?!!c.finished:enrolled(c)));
 const top=put('<div class="row"><h2>'+({'Explore':'Learning journeys','My learning':'Your courses','Awards':'Badges & certificates','Teach':'Course studio'})[label]+'</h2></div>');
 if(label==='Teach')button('+ Create course',()=>editor(),top,true);
 if(label==='My learning')put('<p>'+courses.filter(c=>!c.finished).length+' in progress · '+courses.filter(c=>c.finished).length+' completed</p>',top);
 const filters=put('<div class="tools"><input type="search" placeholder="Search courses, topics or skills" aria-label="Search courses"><select aria-label="Filter by topic">'+options(['All topics',...new Set(courses.map(c=>c.topic))])+'</select><select aria-label="Filter by level">'+options(['All levels','Beginner','Intermediate','Advanced'])+'</select></div>');
 const grid=put('<div class="grid"></div>');
 const draw=()=>{
  const [input,topic,level]=filters.children;
  grid.replaceChildren();
  for(const c of courses){
   if(topic.selectedIndex&&topic.value!==c.topic||level.selectedIndex&&level.value!==c.level)continue;
   if(!input.value.trim().toLowerCase().split(/\s+/).every(w=>[c.title,c.summary,c.topic].join(' ').toLowerCase().includes(w)))continue;
   card(c,grid)
  }
  if(!grid.children.length)put('<div class="box">'+(!courses.length&&label==='Awards'?'Complete all lessons in a journey to earn your first badge.':!courses.length&&label==='My learning'?'Explore a course and enroll to start.':'No matching courses. Try another search.')+'</div>',grid)
 };
 filters.oninput=draw;draw()
}
async function journey(c){
 const lessons=await rpc('outline',{id:c.id});clear();back();
 const intro=put('<div class="box"><small>'+esc(c.topic)+' / '+esc(c.level)+'</small><h2>'+esc(c.title)+'</h2><p>'+esc(c.summary)+'</p><div class="meta">'+c.minutes+' min · '+c.count+' lessons · One knowledge check per lesson</div></div>');
 if(!enrolled(c)){
  const name=put('<label>Full name for your certificate<input maxlength="80" autocomplete="name" placeholder="Your full name"></label>',intro).lastElementChild;
  put('<p>Enrollment is free. Your certificate will use this name. Confirm the spelling before enrolling.</p>',intro);
  button('Enroll for free',async()=>{
   if(!name.value.trim())throw Error('Enter your name first.');
   await rpc('enroll',{id:c.id,name:name.value.trim()});await load();section='My learning';await journey(current(c.id))
  },intro,true)
 }else if(c.finished)button('View your certificate',()=>certificate(c),intro,true);
 else button('Start lesson '+(c.passed+1),()=>lesson(c,lessons,c.passed),intro,true);
 const list=put('<div class="box"><h3>Course outline</h3></div>');
 lessons.forEach((l,i)=>{
  const group=l.title.split(' · ')[0];if(l.title.includes(' · ')&&(!i||lessons[i-1].title.split(' · ')[0]!==group))put('<div class="outlineGroup">'+esc(group)+'</div>',list);
  const row=put('<div class="row lesson"><b>'+String(i+1).padStart(2,'0')+'</b><span>'+esc(l.title)+'</span><div class="meta">'+esc(l.minutes)+' min</div></div>',list);
  if(enrolled(c)&&i<=c.passed)button(i<c.passed?'✓ Review':'Start',()=>lesson(c,lessons,i),row);
  else if(enrolled(c))put('<small>Locked</small>',row)
 })
}
function study(l,i,total){
const [module,...rest]=l.title.split(' · '),title=rest.join(' · ')||module;
const chunks=l.body.split(/\n\n(?=Process map\n|Step [12]\n|Worked example\n|Guided exercise\n|Success criteria\n)/);
const top='<div class="studyHero"><small>'+esc(rest.length?module:'Lesson')+'　 /　'+String(i+1).padStart(2,'0')+' of '+total+'　 ·　'+esc(l.minutes)+' min</small><h2>'+esc(title)+'</h2><progress aria-label="Position in course" value="'+(i+1)+'" max="'+total+'"></progress></div>';
return top+'<div class="study">'+chunks.map((v,j)=>{
if(!j)return '<div class="context">'+esc(v).replace(/^(Source screens [\d–]+|Additional practice · Fictional case)\n\n/,'<div class="source">$1</div>')+'</div>';
const [label,...lines]=v.split('\n'),s=lines.join('\n');
if(label==='Process map')return '<div class="route">'+s.split(' > ').map(x=>'<span>'+esc(x)+'</span>').join('<b aria-hidden="true">→</b>')+'</div>';
return '<section class="unit u'+j+'"><h3>'+esc(label)+'</h3>'+esc(s)+'</section>'
}).join('')+'</div>'}
function lesson(c,lessons,index){
 const l=lessons[index];clear();button('← Course outline',()=>journey(c));
 const box=put('<article class="box read">'+study(l,index,c.count)+'</article>');if(index>0)button('← Previous lesson',()=>lesson(c,lessons,index-1),box);
 if(/^https:\/\//i.test(l.link||''))put('<a href="'+esc(l.link)+'" target="_blank" rel="noopener noreferrer">Open lesson resource ↗</a>',box);
 if(index<c.passed){put('<p>✓ Knowledge check passed</p>',box);if(index+1<c.count)button('Next lesson →',()=>lesson(c,lessons,index+1),box,true);else button('See award',()=>certificate(c),box,true);return}
 const quiz=put('<fieldset><legend>Knowledge check</legend><strong>'+esc(l.question)+'</strong>'+l.choices.map((v,i)=>'<label class="choice"><input type="radio" name="answer" value="'+i+'"> '+esc(v)+'</label>').join('')+'<p role="status"></p></fieldset>',box);
 button('Check answer',async()=>{
  const picked=quiz.querySelector(':checked'),notice=quiz.querySelector('p');
  if(!picked){notice.textContent='Choose an answer.';return}
  const result=await rpc('answer',{id:c.id,index,choice:Number(picked.value)});
  if(!result.correct){notice.textContent='Try again. Review the lesson before choosing another answer.';return}
  await load();const fresh=current(c.id);
  if(fresh.finished)certificate(fresh);
  else {await journey(fresh);status.textContent='Correct. Your progress is saved and the next lesson is unlocked.'}
 },quiz,true)
}
function certificate(c){
 if(!c?.credential)return;
 section='Awards';clear();back();
 const mark='<div class="certificate"><div class="medal">✦</div><small>INTEGRATION DESK · LEARNING HUB</small><h1>Certificate of Completion</h1><p>This certifies that</p><h2>'+esc(c.name)+'</h2><p>completed all '+c.count+' lessons and passed the knowledge checks for</p><h2>'+esc(c.title)+'</h2><p>'+esc(c.topic)+' · '+esc(c.level)+' · '+date(c.finished)+'</p><div class="meta">Credential ID '+esc(c.credential)+'</div><p>Independent learning record issued by Integration Desk. This is not an official SAP certification.</p></div>';
 const actions=put('<div class="tools"></div>');button('Print / Save PDF',()=>window.print(),actions,true);
 button('Download badge',()=>{
  const canvas=document.createElement('canvas');canvas.width=canvas.height=900;const ctx=canvas.getContext('2d');
  ctx.fillStyle='#12254a';ctx.fillRect(0,0,900,900);ctx.strokeStyle='#eac068';ctx.lineWidth=6;ctx.strokeRect(34,34,832,832);
  ctx.textAlign='center';ctx.fillStyle='#f6cc7a';ctx.font='bold 32px sans-serif';ctx.fillText('INTEGRATION DESK',450,134);ctx.font='150px serif';ctx.fillText('✦',450,312);
  ctx.fillStyle='white';ctx.font='bold 47px sans-serif';
  const title=c.title.match(/.{1,28}(?:\s|$)|.{1,28}/g)||[];
  title.forEach((line,i)=>ctx.fillText(line.trim(),450,418+i*54,770));
  ctx.font='32px sans-serif';ctx.fillText(c.name,450,732,750);ctx.fillStyle='#bfd4ff';ctx.fillText('Completed · '+date(c.finished),450,798);
  const a=document.createElement('a');a.download='integration-desk-badge.png';a.href=canvas.toDataURL();a.click()
 },actions);
 put(mark);paper.innerHTML=mark;paper.hidden=false
}
async function editor(c,copy=false){
 const lessons=c?await rpc('edit',{id:c.id}):[];
 clear();
 const box=put('<section class="box"><h2>'+(copy?'Revised course':c?'Edit draft':'Create a course')+'</h2><p>Each course is an ordered learning journey. Use fictional examples and remove client data, credentials and confidential links before publishing.</p></section>');
 const field=(host,label,value='',size=120,rows=0)=>{
  const l=document.createElement('label');l.textContent=label;const f=document.createElement(rows?'textarea':'input');f.value=value;f.maxLength=size;f.required=true;
  if(rows)f.rows=rows;l.append(f);host.append(l);return f
 };
 const title=field(box,'Course title',c?.title),topic=field(box,'Topic',c?.topic,60);
 const level=put('<label>Level<select>'+options(['Beginner','Intermediate','Advanced'],c?.level)+'</select></label>',box).lastElementChild;
 const summary=field(box,'Course overview',c?.summary,500,3);
 const list=put('<div></div>',box);
 function number(){Array.from(list.children).forEach((el,i)=>el.querySelector('legend').textContent='Lesson '+(i+1))}
 function add(l={}){
  if(list.children.length>=40)throw Error('Limit each course to 40 lessons.');
  const f=put('<fieldset><legend></legend></fieldset>',list);
  const title=field(f,'Lesson title',l.title,140),minutes=field(f,'Minutes',l.minutes??5);
  minutes.type='number';minutes.min=1;minutes.max=600;
  const body=field(f,'Lesson text',l.body,30000,9),link=field(f,'Resource or video URL (optional HTTPS)',l.link,2000);
  link.type='url';link.pattern='https://.+';link.required=false;
  const question=field(f,'Knowledge check question',l.question,500,2);
  const choices=['A','B','C'].map((k,i)=>field(f,'Choice '+k,l.choices?.[i],300));
  const answer=put('<label>Correct choice<select>'+options(['A','B','C'])+'</select></label>',f).lastElementChild;answer.selectedIndex=l.answer??0;
  f.collect=()=>({title:title.value.trim(),body:body.value.trim(),minutes:Number(minutes.value),link:link.value.trim(),question:question.value.trim(),choices:choices.map(x=>x.value.trim()),answer:answer.selectedIndex});
  const tools=put('<div class="tools"></div>',f);
  button('↑ Move up',()=>{if(f.previousElementSibling){list.insertBefore(f,f.previousElementSibling);dirty=true;number()}},tools);
  button('↓ Move down',()=>{if(f.nextElementSibling){list.insertBefore(f.nextElementSibling,f);dirty=true;number()}},tools);
  button('Remove',()=>{if(list.children.length>1&&confirm('Remove this lesson from the draft?')){f.remove();dirty=true;number()}},tools);
  number()
 }
 if(lessons.length)lessons.forEach(add);else add();
 box.oninput=()=>dirty=true;
 const tools=put('<div class="tools"></div>',box);
 button('+ Add lesson',()=>{add();dirty=true;list.lastChild.querySelector('input').focus()},tools);
 button('Save draft',async()=>{
  for(const field of box.querySelectorAll('input,textarea'))if(!field.reportValidity())return;
  const x={...(c&&!copy?cRef(c):{}),title:title.value,summary:summary.value,topic:topic.value,level:level.value,lessons:Array.from(list.children,f=>f.collect())};
  await rpc('save',x);dirty=false;await load();catalog('Teach');status.textContent='Draft saved. Publish when you are ready to share with all signed-in learners.'
 },tools,true);
 button('Cancel',()=>{if(!dirty||confirm('Discard unsaved changes?')){dirty=false;catalog('Teach')}},tools)
}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
async function start(){
 const {data:identity,error}=await client.auth.getUser();user=identity.user;
 if(error||!user){status.textContent='';put('<div class="box"><h2>Sign in to start learning</h2><p>Use your Integration Desk account to enroll, save progress and earn badges.</p><a href="/">Go to workspace sign-in →</a></div>');return}
  watchIdle(client,user.id);
 client.auth.onAuthStateChange((event,s)=>{if(event==='SIGNED_OUT'||s?.user&&s.user.id!==user.id){dirty=false;location.reload()}});
 await load();catalog('Explore')
}
start().catch(error)
