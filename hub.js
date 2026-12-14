(()=>{
const session=window.deskSession,esc=escape,uid=session?.id||'browser';
const key=k=>'desk:'+uid+':'+k;
const get=k=>localStorage.getItem(key(k)),set=(k,v)=>localStorage.setItem(key(k),v);
const hub=document.createElement('dialog');hub.id='work-hub';
hub.innerHTML='<div class="hd"><div><small></small><h2>Project centre</h2></div><button aria-label="Close" class="secondary">Close</button></div><div class="tabs"></div><p role="status"></p><div class="pane"></div>';
document.body.append(hub);
const pane=hub.querySelector('.pane'),note=hub.querySelector('[role=status]'),tabs=hub.querySelector('.tabs');
const open=document.createElement('button');open.className='secondary';open.id='hub-open';open.title='Project centre';open.setAttribute('aria-label','Project centre');open.innerHTML=icon('home')+'<span>Project centre</span>';
document.querySelector('#header-new').before(open);
hub.querySelector('button').onclick=()=>hub.close();
const fail=e=>note.textContent=e.message||'Unable to complete the request.';
const action=(text,fn,parent=pane)=>{const b=document.createElement('button');b.className='secondary';b.textContent=text;b.onclick=async()=>{b.disabled=true;note.textContent='';try{await fn()}catch(e){fail(e)}finally{b.disabled=false}};parent.append(b);return b};
function html(s){pane.insertAdjacentHTML('beforeend',s);return pane.lastElementChild}
const heading=t=>html('<h3>'+esc(t)+'</h3>');
function row(t,s=''){return html('<div class="hub-row"><div><b>'+esc(t)+'</b><small>'+esc(s)+'</small></div></div>')}
function item(r,parent=pane){
 const host=row(r.title,[r.environment,r.status,r.owner,r.due,r.next].filter(Boolean).join(' · '));
 if(parent!==pane)parent.append(host);
 action('Open',()=>{hub.close();editRecord(r)},host);
}
function add(label,t){action(label,()=>{hub.close();newRecord('Validation',t)})}
const days=d=>Math.ceil((Date.parse(d)-Date.parse(currentDateRange().today))/86400000);
const urgent=()=>records.filter(r=>!done(r)&&(r.priority==='Critical'||r.status==='Blocked'||r.due&&days(r.due)<=(r.track==='Certificate'?30:7)));
let inbox=[];
async function refreshInbox(){
 if(!session||document.hidden)return;
 const {data,error}=await session.client.rpc('desk_inbox');
 if(!error){inbox=data.filter(e=>e.at_time>(get('last-read')||''));badge()}
}
if(session){refreshInbox().catch(()=>{});document.addEventListener('visibilitychange',()=>refreshInbox().catch(()=>{}));setInterval(()=>refreshInbox().catch(()=>{}),120000)}
function badge(){const n=urgent().length+inbox.length;open.dataset.alert=n||'';open.title='Project centre · '+n+' alerts';}
const calls=async(op,x={})=>{const {data,error}=await session.client.rpc('desk_work',{op,x});if(error)throw error;return data};
let generation=0;
async function team(){
 if(!session)return html('<p>Sign in for shared work and project history.</p>');
 const version=generation,projectsShared=await calls('list');
 if(version!==generation)return;
 const list=[{project:activeProject.id,name:activeProject.name,role:'Owner'},...projectsShared];
 html('<p>Shared work appears in the list below. Reload the main workspace to see edits by other team members.</p>');
 const select=html('<select aria-label="Team project">'+list.map((p,i)=>'<option value="'+i+'">'+esc(p.name+' · '+p.role)+'</option>').join('')+'</select>');
 const panel=html('<div></div>');
 let seq=0;
 async function draw(op='read',args={}){
  const token=++seq,{owner,project}=list[select.value];
  const d=await calls(op,{owner,project,...args});
  if(token!==seq||generation!==version)return;
  panel.replaceChildren();
  const manage=['Owner','Manager'].includes(d.role),can=d.role!=='Viewer';
  const block=s=>{panel.insertAdjacentHTML('beforeend',s);return panel.lastElementChild};
  action('Refresh',()=>draw(),panel);
  if(manage){
   block('<h3>Access</h3><p>Verified members see titles, owners, due dates, environments, statuses and team history. Managers can assign, approve and manage consultants and viewers.</p>');
   const line=block('<div class="hub-row"><input type="email" placeholder="Registered email" aria-label="Registered email"><select aria-label="Access level">'+options(d.role==='Owner'?['Viewer','Consultant','Manager']:['Viewer','Consultant'])+'</select></div>');
   action('Grant access',()=>{const email=line.firstChild.value,role=line.children[1].value;if(email&&confirm('Grant '+role+' access to '+email+'?'))return draw('grant',{email,role})},line);
   for(const m of d.members){const r=block('<div class="hub-row">'+esc(m.email+' · '+m.role)+'</div>');if(m.role!=='Manager'||d.role==='Owner')action('Revoke',()=>confirm('Remove access?')&&draw('grant',{email:m.email,role:'Remove'}),r)}
  }
  block('<h3>Work items</h3>');
  if(owner&&can){
   const line=block('<div class="hub-row"><input maxlength="180" placeholder="New DEV Sourcing issue" aria-label="Issue title"></div>');
   action('Create',()=>draw('add',{title:line.firstChild.value,version:d.version}),line)
  }
  for(const r of d.items){
   const h=block('<div class="hub-row"><div><b>'+esc(r.title)+'</b><small>'+esc([r.id,r.owner,r.environment,r.due,r.status].filter(Boolean).join(' · '))+'</small></div></div>');
   action('Discuss',()=>{const field=panel.querySelector('[aria-label="Link comment to item"]');if(field){field.value=r.id;panel.querySelector('textarea').focus()}},h).hidden=!can;
   if(!owner){action('Edit',()=>{const rec=records.find(a=>a.id===r.id);if(!rec)throw Error('Reload the project.');hub.close();editRecord(rec)},h);continue}
   const update=changes=>draw('update',{version:d.version,id:r.id,...changes});
   if(manage)action('Assign',()=>{const assignee=prompt('Assign to',r.owner||'');if(assignee!==null)return update({assignee})},h);
   if(r.kind==='Sign-off'){if(manage&&r.status!=='Approved')action('Approve',()=>confirm('Record your Go decision?')&&update({status:'Approved'}),h)}
   else if(can){const st=document.createElement('select');st.innerHTML=options(statuses.slice(0,-1),r.status);st.setAttribute('aria-label','Item status');h.append(st);action('Save',()=>update({status:st.value}),h)}
  }
  block('<h3>Activity & comments</h3>');
  if(can)action('Open group chat',()=>{location.href='/chat/'},panel);
  if(can){
   const linked=block('<select aria-label="Link comment to item"><option value="">Project discussion</option>'+d.items.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.title)+'</option>').join('')+'</select>');
   const c=block('<textarea maxlength="1200" placeholder="Use an item ID or @name for context" aria-label="Project comment"></textarea>');
   action('Comment',async()=>{if((await import('/guard.js')).reviewDraft(c.value))await draw('comment',{text:(linked.value?linked.value+' · ':'')+c.value})},panel);
  }
  for(const e of d.events)block('<div class="hub-row"><div><b>'+esc(e.event+' · '+(e.who||'System'))+'</b><small>'+esc(new Date(e.at_time).toLocaleString())+'</small>'+esc(e.detail)+'</div></div>');
 }
 select.onchange=()=>draw().catch(fail);await draw()
}
function release(){
 const tr=readTransports(),pending=tr.filter(t=>t.prd!=='Imported'&&t.status!=='Cancelled');
 const checks=records.filter(r=>r.kind==='Validation'||r.kind==='Sign-off'||r.environment==='PRD'||r.priority==='Critical'||r.status==='Blocked');
 const complete=checks.filter(done).length,total=checks.length+pending.length+tr.filter(t=>t.prd==='Imported').length;
 const score=total?Math.round((complete+tr.filter(t=>t.prd==='Imported').length)*100/total):0;
 const blockers=checks.filter(r=>!done(r));
 const ready=total&&!pending.length&&!blockers.length&&records.some(r=>r.kind==='Sign-off'&&r.status==='Approved'&&r.decision==='Go');
 html('<div class="score"><small>RECORDED READINESS</small><h2>'+score+'% · '+(ready?'Ready for final review':total?'Hold':'Awaiting checks')+'</h2><progress max="100" value="'+score+'"></progress><p>'+blockers.length+' outstanding checks or risks · '+pending.length+' pending TRs. Advisory only.</p></div>');
 const target=records.find(r=>r.track==='Cutover'&&r.due&&!done(r));
 if(target)heading(days(target.due)+' days to cutover · '+target.due);
 add('Plan cutover',{track:'Cutover',title:'Cutover window',environment:'PRD',steps:['Confirm rollback owner and restore point','Verify transport order','Record manual PRD configuration','Run smoke tests','Confirm business sign-off','Confirm rollback or release decision']});
 add('Manual PRD check',{title:'Manual PRD configuration',environment:'PRD'});
 heading('Open gates');blockers.forEach(r=>item(r));
 heading('Transport timeline');
 for(const t of tr.slice().sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))){
  const wait=(t.dependencies||[]).filter(n=>!tr.some(z=>z.number===n&&z.prd==='Imported'));
  const h=row(t.number+' · '+t.status,'DEV '+t.dev+' → QAS '+t.qas+' → PRD '+t.prd+(t.dependencies?.length?' · Prerequisites '+t.dependencies.join(', '):'')+(wait.length?' · Waiting on '+wait.join(', '):'')+(t.updatedAt?' · '+String(t.updatedAt).slice(0,10):''));
  if(Array.isArray(t.milestones)&&t.milestones.length){
   const dates=document.createElement('details');dates.innerHTML='<summary>History</summary>'+t.milestones.filter(Boolean).map(m=>'<p>'+esc(new Date(m.at).toLocaleString()+' · '+m.dev+' → '+m.qas+' → '+m.prd+' · '+m.status)+'</p>').join('');h.append(dates)
  }
  action('Review',()=>{hub.close();go('Transport Requests')},h)
 }
}
function matrix(){
 heading('Environment coverage');
 html('<p>Checks with the same title share a row. Select a missing environment to create its validation.</p>');
 const names=new Set(['SOAMANAGER','SM59','WE20','STRUST','DRFOUT',...records.filter(r=>r.kind==='Validation').map(r=>r.title)]);
 for(const name of names){
  const h=row(name);
  for(const env of ['DEV','QAS','PRD']){
   const found=records.filter(r=>r.title===name&&r.environment===env&&r.kind==='Validation'),r=found.find(a=>!done(a))||found[0];
   action(env+' · '+(!r?'Add':done(r)?'Done':'Open'),()=>{hub.close();r?editRecord(r):newRecord('Validation',{title:name,environment:env})},h).dataset.state=!r?'missing':done(r)?'good':'due'
  }
 }
}
function alerts(){
 heading('Needs attention');window.reviewQueue?.(generation).catch(fail);
 html('<p>Critical and blocked work, due dates within a week and certificates within 30 days. Alerts refresh when you open this panel.</p>');
 if(!urgent().length)row('No outstanding alerts');
 if(session){
  const rev=generation;
  calls('list').then(list=>{if(rev===generation&&list.length)action('Team · '+list.length+' shared projects',()=>show('Team'))}).catch(fail);
 }
 urgent().sort((a,b)=>String(a.due||'z').localeCompare(b.due||'z')).forEach(r=>item(r));
 if(inbox.length){
  heading('Team updates');
  action('Mark read',()=>{set('last-read',inbox[0].at_time);inbox=[];show('Alerts')});
  for(const e of inbox)row(e.name+' · '+e.event,e.detail+' · '+new Date(e.at_time).toLocaleString())
 }
 heading('Certificates & recurring checks');
 add('Track certificate',{title:'Certificate renewal',track:'Certificate',environment:'PRD',next:'Set the expiry as Due date and record the system and renewal owner.'});
 add('Recurring check',{title:'Weekly integration review',repeatDays:'7'});
 for(const r of records.filter(r=>r.track==='Certificate'||+r.repeatDays>0)){
  const n=days(r.due);
  const h=row(r.title,(done(r)?'Completed':r.due?(n<0?'Overdue':n<=7?'Critical':n<=15?'Renew soon':n<=30?'Upcoming':'Tracked')+' · '+r.due:'Set due date')+' · '+r.status);
  action('Review',()=>{hub.close();editRecord(r)},h)
 }
}
function knowledge(){
 const search=html('<input type="search" placeholder="Search error code, transaction or resolution" aria-label="Search solutions">'),out=html('<div></div>');
 const draw=()=>{out.replaceChildren();for(const r of records.filter(r=>done(r)&&r.resolution&&JSON.stringify(r).toLowerCase().includes(search.value.toLowerCase()))){const h=row(r.title,[r.error,r.cause,r.resolution,r.transactions,r.testing].filter(Boolean).join(' · '));out.append(h);action('View',()=>{hub.close();editRecord(r)},h)}if(!out.children.length)out.textContent='No matching fixes. Complete an item with a recommended resolution to add it here.'};
 search.oninput=draw;draw()
}
function reports(){
 heading('Project handover');
 action('Print / PDF',()=>{hub.classList.add('printing');window.print();hub.classList.remove('printing')});
 action('Excel workbook',async()=>{
 const {workbook}=await import('./workbook.js');
 const rows=(keys,items)=>[keys,...items.map(r=>keys.map(k=>r[k]))];
 const file=workbook([
 ['Handover',rows(['id','title','kind','environment','status','priority','owner','due','error','cause','resolution','testing','next','ticket'],records)],
 ['Transports',rows(['number','module','area','description','dev','qas','prd','status','dependencies'],readTransports())],
 ['Readiness',rows(['title','environment','owner','due','status','approver','decision','date'],records.filter(r=>r.kind!=='Issue'))]]);
 const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='project-handover.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
 });
 action('CSV',()=>{
 const keys=['id','title','kind','environment','status','priority','owner','due','error','cause','resolution','next','ticket'];
 const csv=[keys,...records.map(r=>keys.map(k=>r[k]??''))].map(line=>line.map(v=>'"'+String(v).replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv'}));a.download='handover.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
 });
 for(const env of ['DEV','QAS','PRD','Unspecified']){
  const all=records.filter(r=>(r.environment||'Unspecified')===env);
  if(all.length){const n=all.filter(done).length;html('<b>'+env+' · '+n+' / '+all.length+' complete</b><progress max="'+all.length+'" value="'+n+'"></progress>')}
 }
 html('<pre>'+esc(summaryText('All items'))+'</pre>');
}
function payload(){
 heading('Payload studio');
 html('<p>Processing stays in this tab. Review masked output before sharing.</p>');
 const source=html('<textarea rows="7" aria-label="Payload" placeholder="Paste XML, JSON or plain text"></textarea>');
 const path=html('<input placeholder="XPath, e.g. //*[local-name()=&quot;RFQID&quot;]" aria-label="XPath">');
 const out=document.createElement('textarea');out.rows=9;out.readOnly=true;out.setAttribute('aria-label','Result');
 const xml=v=>{const doc=new DOMParser().parseFromString(v,'application/xml');if(doc.querySelector('parsererror'))throw Error('Invalid XML. Check tag names and escaping.');return doc};
 const tools={
 'Mask XML':v=>{const d=xml(v);const secret=/password|token|credential|secret|authorization|iban|apikey|email/i;for(const n of d.querySelectorAll('*')){if(secret.test(n.localName))n.textContent='[REDACTED]';for(const a of n.attributes)if(secret.test(a.localName))a.value='[REDACTED]'}return new XMLSerializer().serializeToString(d)},
 XPath:v=>{const d=xml(v);const r=d.evaluate(path.value,d,null,0,null);if(r.resultType<4)return String(r.resultType===1?r.numberValue:r.resultType===2?r.stringValue:r.booleanValue);const a=[];for(let n=r.iterateNext();n&&a.length<500;n=r.iterateNext())a.push(n.textContent);return a.join('\n')||'No matches'},
 'Find IDs':v=>{const d=xml(v),a=[];for(const n of d.querySelectorAll('*'))for(const p of [n,...n.attributes])if(!p.childElementCount&&/^(rfq(id|number)?|po(id|number)?|orderid|supplier(id|number)?|vendor(id)?|erp_?id|payloadid)$/i.test(p.localName))a.push(p.nodeName+' · '+p.textContent);return a.join('\n')||'No identifiers found'},
 JSON:v=>JSON.stringify(JSON.parse(v),null,2),
 'Base64 encode':async v=>(await fileData(new Blob([v]))).split(',')[1],
 'Decode':v=>new TextDecoder().decode(Uint8Array.from(atob(v),c=>c.charCodeAt(0)))};
 for(const [label,fn] of Object.entries(tools))action(label,async()=>{out.value='';if(source.value.length>1500000)throw Error('Use a payload below 1.5 million characters.');out.value=await fn(source.value)});
 pane.append(out);
 for(const v of ['XML Formatter','XML comparison','Line-item Reconciliation'])action(v,()=>{hub.close();go(v)});
}
function styleDesk(){
 const mode=document.querySelector('.appearance select')?.selectedOptions[0]?.textContent||'System';
 document.documentElement.classList.toggle('night',mode==='Dark'||mode==='System'&&matchMedia('(prefers-color-scheme:dark)').matches);
 document.documentElement.classList.toggle('dense',get('density')==='Compact')
}
async function preferences(){
 for(const [k,values] of [['theme',['System','Light','Dark']],['density',['Comfortable','Compact']],['drafts',['No offline drafts','Save drafts on this device']]]){
  const select=html('<label>'+esc(k)+'<select>'+options(values,get(k)||values[0])+'</select></label>').lastChild;
  if(k==='theme')select.value=document.querySelector('.appearance select')?.selectedOptions[0]?.textContent||'System';select.onchange=()=>{if(k==='theme'){const a=document.querySelector('.appearance select');a.value=select.value.toLowerCase();a.dispatchEvent(new Event('change'))}set(k,select.value);styleDesk();if(k==='drafts'&&select.selectedIndex===0)Object.keys(localStorage).filter(x=>x.startsWith(key('draft:'))).forEach(x=>localStorage.removeItem(x))}
 }
 html('<p>Optional drafts are stored unencrypted in this browser. Avoid sensitive content on shared devices.</p>');
 if(!session)return;
 heading('Account security');
 const auth=session.client.auth,rev=generation;
 action('Sign out other sessions',async()=>{if(confirm('Sign out your other sessions?')){const {error}=await auth.signOut({scope:'others'});if(error)throw error;note.textContent='Other refresh sessions revoked. Existing access tokens expire on schedule.'}});
 action('Sign out everywhere',async()=>{if(confirm('Sign out on all devices?')){const {error}=await auth.signOut({scope:'global'});if(error)throw error;location.reload()}});
 const device=async mode=>{const {data,error}=await session.client.rpc('desk_devices',{mode});if(error)throw error;return data};
 const sessions=await device('list'),enabled=await device('check');
 if(rev!==generation)return;
 for(const s of sessions)row(s.mine?'This device':'Other session',new Date(s.created_at).toLocaleString()+' · '+(s.device||'Unknown browser'));
 if(sessions.some(s=>!s.mine&&Date.now()-Date.parse(s.created_at)<86400000))row('Recent sign-in on another device','If this was unexpected, revoke other sessions and reset your password.');
 const {data,error}=await auth.mfa.listFactors();if(error)throw error;if(rev!==generation)return;
 row('Authenticator',data.totp.length?'Enrolled':'No verified authenticator');
 if(data.totp.length)action(enabled?'Disable workspace MFA':'Require MFA at sign-in',async()=>{
  const code=prompt('Enter your current authenticator code');if(!code)return;
  const {error}=await auth.mfa.challengeAndVerify({factorId:data.totp[0].id,code:code.trim()});if(error)throw error;
  await device(enabled?'disable':'enable');show('Settings')
 });
 if(!data.totp.length)action('Set up authenticator',async()=>{
  const {data:f,error}=await auth.mfa.enroll({factorType:'totp'});if(error)throw error;if(rev!==generation)return;
  row('Enter this setup key in your authenticator. Keep it private.',f.totp.secret);
  const code=html('<input inputmode="numeric" placeholder="Six-digit code" aria-label="Authenticator code">');
  action('Verify',async()=>{const {error}=await auth.mfa.challengeAndVerify({factorId:f.id,code:code.value.trim()});if(error)throw error;await device('enable');hub.close();location.reload()})
 })
}
const pages={'Alerts':alerts,'Team':team,'Cutover':release,'Matrix':matrix,'Solutions':knowledge,'Payloads':payload,'Reports':reports,'Settings':preferences};
function show(name){
 generation++;note.textContent='';pane.replaceChildren();hub.querySelector('small').textContent=activeProject.name;
 for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.textContent===name));
 if(!hub.open)hub.showModal();hub.scrollTop=0;badge();Promise.resolve().then(pages[name]).catch(fail)
}
for(const name of Object.keys(pages))action(name,()=>show(name),tabs);
open.onclick=()=>show('Alerts');hub.onclose=()=>{generation++;pane.replaceChildren()};
styleDesk();badge();matchMedia('(prefers-color-scheme:dark)').addEventListener('change',styleDesk);
document.addEventListener('projectchange',badge);
 window.addEventListener('online',()=>{if(dialog.open)notify('Online again. Review and save your draft.')});
 window.addEventListener('offline',()=>notify('Offline. Changes are not synced. Keep this tab open.'));
window.arrangeDesk=areas=>{
 const valid=areas.filter(Boolean);if(!valid.length||!valid.every(a=>a.parentElement===valid[0].parentElement))return;
 const container=valid[0].parentElement,anchor=document.createComment('widgets');container.insertBefore(anchor,valid.at(-1).nextSibling);
 let drag;
 const save=()=>set('widgets',Array.from(container.children).filter(n=>valid.includes(n)).map(n=>areas.indexOf(n)).join(','));
 for(const i of (get('widgets')||'0,1,2').split(','))if(areas[i])container.insertBefore(areas[i],anchor);
 for(const a of valid){a.draggable=true;a.ondragstart=e=>{if(e.target===a)drag=a};a.ondragover=e=>{if(drag)e.preventDefault()};a.ondrop=e=>{if(!drag)return;e.preventDefault();container.insertBefore(drag,drag.compareDocumentPosition(a)&4?a.nextSibling:a);save();drag=null};a.ondragend=()=>drag=null}
};
if(currentView()==='Overview')window.arrangeDesk([main.querySelector('.metrics'),main.querySelector('.points-total')?.closest('section'),main.querySelector('.overview-grid')]);
let source;
main.addEventListener('dragstart',e=>{source=e.target.closest('.tree-number')?.closest('tr')?.querySelector('[data-edit]')?.dataset.edit});
main.addEventListener('dragend',()=>source=null);
main.addEventListener('dragover',e=>{if(source&&e.target.closest('.work-row'))e.preventDefault()});
main.addEventListener('drop',async e=>{
 if(!source)return;e.preventDefault();const target=e.target.closest('tr')?.querySelector('[data-edit]')?.dataset.edit;
 const r=records.find(x=>x.id===source),t=records.find(x=>x.id===target);source=null;
 if(!r||!t||r===t)return;
 if((r.parentId||'')!==(t.parentId||''))return notify('Drag between siblings. Change parent in Edit item.');
 const updated=records.filter(x=>x!==r);updated.splice(records.indexOf(t),0,r);
 if(await saveRecords(updated))render()
});
window.enrichRecord=r=>{
 const h=document.createElement('details');h.className='wide';h.innerHTML='<summary>Dependencies, reminders & related fixes</summary><label>Requires<select name="requires"><option value="">None</option>'+records.filter(x=>x.id!==r.id).map(x=>'<option value="'+esc(x.id)+'" '+(x.id===r.requires?'selected':'')+'>'+esc(x.title)+'</option>').join('')+'</select></label><label>Repeat after completion (days)<input type="number" min="1" max="3650" name="repeatDays" value="'+esc(r.repeatDays)+'"></label><label>Tracking<select name="track">'+options(['Standard','Certificate','Cutover'],r.track)+'</select></label>';
 form.querySelector('[name=title]').closest('label').after(h);
 const hints=document.createElement('p');h.append(hints);const er=form.querySelector('[name=error]');
 const suggest=()=>{const code=er.value.match(/[a-z]+[-_][\w-]{4,}/i)?.[0]||er.value.trim();hints.textContent=code.length<4?'':records.filter(x=>x.id!==r.id&&done(x)&&x.resolution&&x.error?.toLowerCase().includes(code.toLowerCase())).slice(0,3).map(x=>x.id+' · '+x.resolution).join(' / ');if(hints.textContent)h.open=true};
 er.onchange=suggest;suggest();
 const k='draft:'+activeProject.id+':'+(r.id||r.kind);
 if(get('drafts')==='Save drafts on this device'){
  const old=get(k);
  if(old&&confirm('Restore this device’s unsaved draft?'))for(const [name,value] of Object.entries(JSON.parse(old))){const f=form.elements.namedItem(name);if(f&&name!=='step')f.value=value}
  form.oninput=()=>set(k,JSON.stringify(Object.fromEntries(new FormData(form))));
  window.clearSavedDraft=()=>localStorage.removeItem(key(k));
 }else{form.oninput=null;window.clearSavedDraft=null}
};
// One explicit queued save per project. Server revisions prevent stale overwrites.
if(session&&window.indexedDB){
 const db=new Promise((resolve,reject)=>{
  const req=indexedDB.open('desk-saves',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('pending');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
 const queue=async(fn)=>{
  const tx=(await db).transaction('pending','readwrite'),req=fn(tx.objectStore('pending'));
  return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error)})
 };
 const pendingKey=()=>key('save:'+activeProject.id);
 window.dropPending=id=>queue(s=>s.delete(key('save:'+id)));
 window.queueOffline=async (updated,saved)=>{
  if(get('drafts')!=='Save drafts on this device'||!confirm('Store this unsynced edit on this device and retry on reconnect?'))return false;
  const k=pendingKey(),storeKey=projectStorageKey(storageKey),revision=workspaceStorage.revision(storeKey);
  if(!revision||!draft.id||updated.length!==records.length){notify('Keep this new or recurring draft open and save when online.');return false}
  try{await queue(s=>s.add({revision,saved},k));return true}
  catch{notify('This device already has a queued save or cannot store one.');return false}
 };
 let syncing=false;
 const sync=async()=>{
  if(syncing||!navigator.onLine)return;
  syncing=true;
  try{
   const k=pendingKey(),storeKey=projectStorageKey(storageKey);
   const q=await queue(s=>s.get(k));if(!q||pendingKey()!==k)return;
   if(workspaceStorage.revision(storeKey)!==q.revision||!records.some(r=>r.id===q.saved.id)){
    notify('Queued edit conflicts with current data. Review it in Alerts.');return
   }
   const next=records.map(r=>r.id===q.saved.id?q.saved:r);
   await workspaceStorage.setItem(storeKey,JSON.stringify(next));
   await queue(s=>s.delete(k));
   if(pendingKey()===k){records=next;render();notify('Queued edit synced.')}
  }catch{notify('Check pending changes in Alerts before editing.')}finally{syncing=false}
 };
 window.reviewQueue=async rev=>{
  const k=pendingKey(),q=await queue(s=>s.get(k));if(!q||generation!==rev)return;
  const h=row('Pending edit · '+q.saved.title,'Review against the current item before discarding.');
  action('View',()=>{html('<pre>'+esc(JSON.stringify(q.saved,null,2))+'</pre>')},h);
  action('Retry',sync,h);
  action('Discard',async()=>{if(confirm('Delete only this queued edit?')){await queue(s=>s.delete(k));show('Alerts')}},h)
 };
 addEventListener('online',sync);document.addEventListener('projectchange',sync);sync()
}
const dropPending=window.dropPending;
window.purgeLocalEdits=async id=>{
 for(const k of Object.keys(localStorage))if(k.startsWith(key('draft:'+id+':')))localStorage.removeItem(k);
 if(dropPending)await dropPending(id)
};
const observe=new MutationObserver(()=>{badge();for(const th of main.querySelectorAll('.tablewrap th:not([data-resize])')){
 th.dataset.resize='yes';const handle=document.createElement('span');handle.className='col-resize';th.append(handle);
 handle.onpointerdown=e=>{const x=e.clientX,w=th.offsetWidth;handle.setPointerCapture(e.pointerId);handle.onpointermove=m=>{th.style.width=th.style.minWidth=Math.max(92,w+m.clientX-x)+'px'};handle.onlostpointercapture=()=>handle.onpointermove=null}
}});
observe.observe(main,{subtree:true,childList:true});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
})();
