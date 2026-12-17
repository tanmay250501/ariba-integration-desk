const icons = {
 discussion:'<path d="M20 11a7 7 0 0 1-7 7H5l2-3a7 7 0 1 1 13-4ZM10 10h6m-6 3h4"/>',
 shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-11 2 2 4-4"/>',

 back:'<path d="m12 19-7-7 7-7M5 12h14"/>',
 layers:'<path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
 home:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 list:'<path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/>',
 check:'<path d="m4 12 5 5L20 6"/>',
 book:'<path d="M12 6v15M3 4h5c2 0 4 2 4 2s2-2 4-2h5v15h-5c-2 0-4 2-4 2s-2-2-4-2H3z"/>',
 file:'<path d="M6 3h8l4 4v14H6zM9 12h6m-6 4h6"/>',
 flag:'<path d="M5 22V3m0 1c5-4 9 4 15 0v11c-6 4-10-4-15 0"/>',
 box:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18m-14 5h2"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>'
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>';
document.querySelectorAll('[data-icon]').forEach(node => node.innerHTML = icon(node.dataset.icon));
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const slug = value => value.toLowerCase().replaceAll(' ','-');
const pill = value => '<span class="pill '+escape(slug(value))+'">'+escape(value)+'</span>';
const options = (values, selected) => values.map(value => '<option'+(value === selected ? ' selected' : '')+'>'+escape(value)+'</option>').join('');
const statuses = ['Open','In progress','Blocked','Resolved','Validated','Approved'];
const kinds = ['Issue','Validation','Sign-off'];
const findings = ['Pending Investigation','Confirmed Findings'];
// A fresh workspace leaves the previous browser dataset available for recovery.
const storageKey = 'ariba-desk-records-v2';
const defaults = {kind:'Issue',finding:'Pending Investigation',priority:'Medium',status:'Open',environment:'Unspecified'};
const navGroups = [
 ['Workspace',[['Overview','home'],['My Work','clock'],['All Items','layers'],['Issue Tracker','list'],['Transport Requests','box'],['Checklist Library','book']]],
 ['Release management',[['Production Readiness','check'],['Go-Live Sign-off','flag'],['Release review','layers'],['Resolution Summary','file']]],
 ['Integration tools',[...projectToolViews.map(view=>[view,view===projectToolViews[0]?'list':'clock']),['XML comparison','file'],['XML Formatter','file']]],
 ['Saved views',[['Confirmed Findings','check'],['Pending Investigation','clock'],['Sourcing','layers'],['Procurement Integration','layers']]],
 ['Environments',environments.map(env => [env,'box'])]
];
const pointKinds = [
 {kind:'Issue',label:'Open issues',color:'issue'},
 {kind:'Validation',label:'Pending checks',color:'check'},
 {kind:'Sign-off',label:'Pending sign-offs',color:'signoff'}
];
const pointEnvironments = [...environments,'Unassigned'];
const pointFilters = ['All open points', ...pointKinds.map(point=>point.label)];
const pointViews = new Map(pointEnvironments.flatMap(env=>pointFilters.map(filter=>[
 env+' · '+filter, {env,filter}
])));
let pointFilter='All open points';
const views = navGroups.flatMap(([,links])=>links.map(([label])=>label));
const descriptions = {'My Work':'Review open work, deadlines, PRD blockers, and pending sign-offs for this project.','All Items':'Organize records in a numbered tree. Add a sub-item under any record or choose a parent when editing.','Issue Tracker':'Capture integration issues, investigation notes, test evidence, and next actions.','Production Readiness':'Track validation, configuration, and cutover checks across environments.','Go-Live Sign-off':'Record the decision, approver, evidence, and related change reference.','Checklist Library':'Start a fresh validation in any environment using a reusable checklist.','Resolution Summary':'Generate a handover summary from the current tracker.','Confirmed Findings':'Records with a confirmed observation or outcome.','Pending Investigation':'Records that still need investigation or validation evidence.','Open Issues':'All issues awaiting resolution.','Pending Checks':'All validation items awaiting completion.'};
let readFailed = false;
function readRecords() {
 readFailed=false;
 try {
  const saved = workspaceStorage.getItem(projectStorageKey(storageKey));
  return saved ? JSON.parse(saved) : [];
 } catch {
  readFailed = true;
  return [];
 }
}
let records = readRecords();
const main = document.querySelector('#main');
const dialog = document.querySelector('#editor');
const form = document.querySelector('#record-form');
let toastTimer;
function notify(message) {
 const toast = document.querySelector('#toast');
 toast.textContent = message;
 clearTimeout(toastTimer);
 toastTimer = setTimeout(()=>toast.textContent='',4200);
}
async function saveRecords(updated) {
 if(updated.some(r=>r.requires&&done(r)&&!updated.some(d=>d.id===r.requires&&done(d))&&!records.some(d=>d.id===r.id&&done(d)&&d.requires===r.requires))){notify('Complete dependencies first.');return false;}
 if (readFailed) { notify('Saved records could not be loaded. Changes were not written.'); return false; }
 try {
  await workspaceStorage.setItem(projectStorageKey(storageKey), JSON.stringify(updated));
  records = updated;
  return true;
 } catch(error) {
  if(workspaceStorage.isAccount) { notify(error.message); return false; }
  notify('Browser storage is unavailable or full. Changes were not saved.');
  return false;
 }
}
const done = record => ['Resolved','Validated','Approved'].includes(record.status);
const openIssues = record => record.kind === 'Issue' && !done(record);
const pendingChecks = record => record.kind === 'Validation' && !done(record);
const builtInViews = [...views,'Open Issues','Pending Checks',...pointViews.keys()];
const customViews = () => activeProject.customViews ?? [];
const customView = name => customViews().find(view=>view.name===name);
const currentView = () => [...builtInViews,...customViews().map(view=>view.name)].find(view=>'#'+encodeURIComponent(slug(view)) === location.hash) ?? 'Overview';
function closeNavigation() {
 document.body.classList.remove('nav-open');
 document.querySelector('#menu').setAttribute('aria-expanded','false');
}
function go(view) {
 closeNavigation();
 if(view===currentView()) return;
 const depth=history.state?.deskDepth??0;
 history.pushState({deskDepth:depth+1},'', '#'+encodeURIComponent(slug(view)));
 render();
 window.scrollTo(0,0);
}
function backFromView() {
 if((history.state?.deskDepth??0)>0) history.back();
 else go('Overview');
}
function viewIcon(name) {
 const rules=[
  [/transport|deploy|release|\btr\b|\b(dev|qas|prd)\b/i,'box'],
  [/sign[ -]?off|go[ -]?live|cutover/i,'flag'],
  [/check|ready|readiness|validat|confirm/i,'check'],
  [/issue|error|incident|fault|bug|tracker/i,'list'],
  [/pending|overdue|time|work/i,'clock'],
  [/guid(e|es)|training|library/i,'book'],
  [/report|summary|document|notes/i,'file']
 ];
 return rules.find(([pattern])=>pattern.test(name))?.[1] ?? 'layers';
}
function renderNav(view) {
 document.querySelector('#nav').innerHTML = navGroups.map(([group,links])=>{
  const canAdd=group==='Workspace'||group==='Saved views';
  const added=customViews().filter(entry=>entry.group===group).map(entry=>[entry.name,viewIcon(entry.name)]);
  const add=canAdd?'<button type="button" class="add-nav-view" data-add-view="'+group+'" aria-label="Add to '+group+'" title="Add to '+group+'">'+icon('plus')+'</button>':'';
  return '<div class="navgroup"><div class="navgroup-title"><span class="navlabel">'+group+'</span>'+add+'</div>'+[...links,...added].map(([label,symbol])=>'<button aria-label="'+escape(label)+'" title="'+escape(label)+'" data-view="'+escape(label)+'"'+(view===label?' class="active" aria-current="page"':'')+'>'+icon(symbol)+escape(label)+'</button>').join('')+'</div>';
 }).join('');
 document.querySelector('#crumb').textContent=view;
 document.querySelector('#workspace-back').hidden=view==='Overview'&&!(history.state?.deskDepth>0);
 document.querySelector('#workspace-project').textContent=activeProject.name;
}
function treeRows(items) {
 const byParent = new Map();
 const ids = new Set(items.map(item=>item.id));
 for (const item of items) {
  const parentId = ids.has(item.parentId) ? item.parentId : '';
  if (!byParent.has(parentId)) byParent.set(parentId, []);
  byParent.get(parentId).push(item);
 }
 const rows = [];
 const pending = [{children:byParent.get('') || [], index:0, prefix:'', depth:0}];
 while (pending.length) {
  const branch = pending.at(-1);
  const record = branch.children[branch.index++];
  if (!record) { pending.pop(); continue; }
  const number = branch.prefix + branch.index;
  rows.push({record, number, depth:branch.depth});
  const children = byParent.get(record.id);
  if (children) pending.push({children,index:0,prefix:number+'.',depth:branch.depth+1});
 }
 return rows;
}
function descendants(id) {
 const blocked = new Set(id ? [id] : []);
 for (const {record} of treeRows(records)) {
  if (blocked.has(record.parentId)) blocked.add(record.id);
 }
 return blocked;
}
function pointEnvironment(record) {
 return environments.includes(record.environment)?record.environment:'Unassigned';
}
function matchesPoint(record, filter) {
 return !done(record)&&(filter==='All open points'||pointKinds.some(point=>point.kind===record.kind&&point.label===filter));
}
function openPointsChart() {
 return '<section class="panel points-panel" aria-labelledby="points-heading"><div class="panelhead"><div><h2 id="points-heading">Open points by environment</h2><p class="points-help">Select an environment to see its remaining items.</p></div><select id="point-filter" aria-label="Filter open points chart">'+options(pointFilters,pointFilter)+'</select></div><div id="points-chart" aria-live="polite">'+pointChartContent()+'</div></section>';
}
function pointChartContent() {
 const selected=records.filter(record=>matchesPoint(record,pointFilter));
 const activeKinds=pointKinds.filter(point=>pointFilter==='All open points'||point.label===pointFilter);
 const rows=pointEnvironments.map(env=>{
  const items=selected.filter(record=>pointEnvironment(record)===env);
  const counts=activeKinds.map(point=>({...point,count:items.filter(record=>record.kind===point.kind).length}));
  return {env,counts,total:items.length};
 });
 const scale=Math.max(1,...rows.map(row=>row.total));
 const bars=rows.map(({env,counts,total})=>{
  const detail=counts.map(point=>point.count+' '+point.label.toLowerCase()).join(', ');
  const segments=counts.filter(point=>point.count).map(point=>'<span class="points-segment points-'+point.color+'" style="width:'+(100*point.count/scale)+'%"></span>').join('');
  return '<button class="points-row" data-view="'+escape(env+' · '+pointFilter)+'" aria-label="'+escape(env+': '+total+' remaining. '+detail+'. View items.')+'" title="'+escape(detail)+'"><strong>'+env+'</strong><span class="points-track" aria-hidden="true">'+segments+'</span><span class="points-count">'+total+'</span></button>';
 }).join('');
 const legend=activeKinds.map(point=>'<span><i class="points-'+point.color+'" aria-hidden="true"></i>'+point.label+'</span>').join('');
 return '<div class="points-layout"><div class="points-total"><strong>'+selected.length+'</strong><span>'+escape(pointFilter)+'</span></div><div class="points-breakdown">'+bars+'<div class="points-legend">'+legend+'</div></div></div>';
}
function overview(){
 const buckets=scenarios.map(s=>records.filter(r=>r.scenario===s));
 const other=records.filter(r=>!scenarios.includes(r.scenario));
 const names=['Sourcing','SLP','Contracts','Procurement','Commerce','Readiness','Sign-off'];
 if(other.length){names.push('Other');buckets.push(other)}
 const series=[
  ['Open issues','Open Issues',openIssues,'#9875ff','list'],
  ['Pending checks','Pending Checks',pendingChecks,'#32d4b1','clock'],
  ['Confirmed findings','Confirmed Findings',r=>matchView(r,'Confirmed Findings'),'#efbb47','check'],
  ['Pending sign-offs','Go-Live Sign-off',r=>r.kind==='Sign-off'&&!done(r),'#42b7ff','flag']
 ].map(([label,view,test,color,symbol])=>{
  const values=buckets.map(group=>group.filter(test).length);
  return {label,view,color,symbol,values,total:values.reduce((a,b)=>a+b,0)};
 });
 const lines=[series[0],series[1],series[3]];
 const peak=Math.max(4,4*Math.ceil(Math.max(...lines.flatMap(s=>s.values))/4));
 function area(s,mini=false){
  const max=mini?Math.max(1,...s.values):peak;
  const id='fill-'+s.symbol+(mini?'-small':'');
  const points=s.values.map((v,i)=>[600*i/(names.length-1),150-144*v/max]);
  let d='M'+points[0];
  for(let i=1;i<points.length;i++){
   const [x,y]=points[i], [px,py]=points[i-1], mid=(x+px)/2;
   d+=mini?' L'+x+','+y:' C'+mid+','+py+' '+mid+','+y+' '+x+','+y;
  }
  return `<defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${s.color}" stop-opacity=".5"/><stop offset="1" stop-color="${s.color}" stop-opacity=".07"/></linearGradient></defs>
   <path d="${d} V153 H0 Z" fill="url(#${id})"/><path d="${d}" vector-effect="non-scaling-stroke" fill="none" stroke="${s.color}" stroke-width="1.7"/>`;
 }
 const stats=series.map(s=>`<button class="dash-stat" data-view="${s.view}" style="--tone:${s.color}" title="${escape(names.map((n,i)=>n+': '+s.values[i]).join(' · '))}">
  <span>${s.label}</span>${icon(s.symbol)}<b>${s.total}</b><svg class="spark" aria-hidden="true" viewBox="0 0 600 154" preserveAspectRatio="none">${area(s,true)}</svg></button>`).join('');
 
 const release=readiness();
 const ring=(score,color)=>`<span class="dash-ring" style="--angle:${score||0}%;--tone:${color}"><b>${score==null?'—':score+'%'}</b></span>`;
 const identity=document.querySelector('#account-identity').textContent;
 const first=identity.includes('@')?identity.split(/[.@_+\d-]/)[0]:'';
 const who=first?first[0].toUpperCase()+first.slice(1):'';
 return `<div class="dash-welcome">
  <div class="dash-avatar">${escape(who[0]?.toUpperCase()||'ID')}</div>
  <div><h1 id="overview-title">Welcome back${who?', '+escape(who):''}</h1><time>${new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</time></div>
  <div class="hero-actions"><button class="secondary" data-view="Transport Requests">${icon('box')} Transports</button><button class="primary" data-view="My Work">${icon('clock')} My Work</button></div>
 </div>
 <section class="metrics dash-stats" aria-label="Totals and distribution by scenario">${stats}</section>
 <div class="dash-analysis">
  <section class="dash-card breakdown">
   <div class="dash-head"><h2>${escape(activeProject.name)}</h2><button class="textbtn" data-view="All Items">All items ↗</button></div>
   <p>${records.length?'Open work by scenario':'Add an item to see open work by scenario.'}</p>
   <div class="dash-legend">${lines.map(s=>`<span style="--tone:${s.color}">${s.label}</span>`).join('')}</div>
   <div class="dash-plot">
    ${[0,1,2,3,4].map(i=>`<span class="tick" style="top:${4+i*24}%"><span>${peak*(4-i)/4}</span></span>`).join('')}
    <svg viewBox="0 0 600 150" preserveAspectRatio="none" aria-hidden="true">${lines.map(s=>area(s)).join('')}</svg>
    ${names.map((n,i)=>`<div tabindex="0" class="dash-point" style="left:${100*i/(names.length-1)}%"><span>${n}</span><div><b>${n}</b>${lines.map(s=>'<br>'+s.label+' · '+s.values[i]).join('')}</div></div>`).join('')}
   </div>
  </section>
  <div class="dash-side">
   <section class="dash-card dash-ready"><div><h2>Go-live readiness</h2><p>${release.ready?'Ready for final review':release.blockers.length+' blocking items · '+release.pending.length+' pending TRs'}</p><button class="primary" data-view="Release review">Review release</button></div>${ring(release.score,'#9974ff')}</section>
   <section class="dash-card"><div class="dash-head"><h2>Environment progress</h2><button class="textbtn" data-view="Production Readiness">Checks ↗</button></div>
    <div class="dash-env">${environments.map((env,i)=>{
     const group=records.filter(r=>r.environment===env),count=group.filter(done).length;
     return `<button data-view="${env}">${ring(group.length?Math.round(count*100/group.length):null,['#9875ff','#32d4b1','#42b7ff'][i])}<strong>${env}</strong><small>${count}/${group.length} complete</small></button>`;
    }).join('')}</div>
   </section>
  </div>
  <details class="dash-details"><summary>Open points by environment</summary>${openPointsChart()}</details>
 </div>
 <section class="overview-grid dash-queue">
  <div class="dash-head"><h2>Open issues (${series[0].total})</h2><input type="search" id="dash-filter" aria-label="Filter open issues" placeholder="Filter issues…"><button class="textbtn" data-view="Issue Tracker">View tracker ↗</button></div>
  <div class="dash-row dash-label"><span>Issue</span><span>Environment</span><span>Priority</span><span>Status</span><span>Owner</span><span>Action</span></div>
  <div id="dash-results"></div>
 </section>
 <div class="dash-foot"><button class="textbtn" data-view="Resolution Summary">Resolution summary ↗</button><small>${workspaceStorage.isAccount?'Saved to your account':'Saved in this browser'}</small></div>
 <p id="overview-description" data-project="${escape(activeProject.name)}"></p>`;
}

function bindIssueQueue(){
 const filter=main.querySelector('#dash-filter');
 const items=records.filter(openIssues).sort((a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority));
 function show(){
  const q=filter.value.trim().toLowerCase();
  const matches=items.filter(r=>[r.title,r.id,r.scenario,r.environment,r.priority,r.status,r.owner||'Unassigned'].join(' ').toLowerCase().includes(q));
  main.querySelector('#dash-results').innerHTML=matches.slice(0,6).map(r=>`
   <button class="dash-row" data-edit="${escape(r.id)}">
    <span class="dash-title"><b>${escape((r.scenario||'IS').slice(0,2).toUpperCase())}</b><span><strong>${escape(r.title)}</strong><small>${escape(r.id)} · ${escape(r.scenario)}</small></span></span>
    <span>${escape(r.environment)}</span><span class="dash-priority" data-level="${escape(r.priority)}">${escape(r.priority)}</span><span><em>${escape(r.status)}</em></span><span>${escape(r.owner||'Unassigned')}</span><span>View ↗</span>
   </button>`).join('')|| (items.length?'<p>No matching issues</p>':'<p>No open issues · <button class="textbtn" data-new="Issue">Add an issue</button></p>');
  if(matches.length>6)main.querySelector('#dash-results').insertAdjacentHTML('beforeend','<small>Showing 6 of '+matches.length+' matches</small>');
 }
 filter.oninput=show;show();
}
function matchView(record,view) {
 const custom=customView(view);
 if(custom) return (!custom.kind||record.kind===custom.kind)
  && (!custom.environment||record.environment===custom.environment)
  && (!custom.status||record.status===custom.status)
  && (!custom.scenario||record.scenario===custom.scenario);
 const pointView=pointViews.get(view);
 if(pointView) return pointEnvironment(record)===pointView.env&&matchesPoint(record,pointView.filter);
 if (view==='All Items') return true;
 if (view==='My Work') return !done(record);
 if (view==='Issue Tracker') return record.kind==='Issue';
 if (view==='Production Readiness') return record.kind==='Validation' || record.scenario===view;
 if (view==='Go-Live Sign-off') return record.kind==='Sign-off' || record.scenario===view;
 if (view==='Open Issues') return openIssues(record);
 if (view==='Pending Checks') return pendingChecks(record);
 if (environments.includes(view)) return record.environment===view;
 if (view==='Confirmed Findings') return record.finding===view || Boolean(record.confirmed?.trim());
 if (view==='Pending Investigation') return !done(record) && (record.finding===view || Boolean(record.investigation?.trim()));
 return record.scenario===view;
}
function pageHeading(view) {
 return '<div class="pagehead"><h1>'+escape(view)+'</h1><p class="subtitle">'+escape(descriptions[view] ?? 'Review records and evidence for '+view+'.')+'</p>'+(customView(view)?'<button type="button" class="secondary" data-edit-view>Edit view</button>':'')+'</div>';
}
const collapsedByProject=new Map();
const recordFilters=new Map();
const workScopes=['All open work','Overdue','Due in 7 days','PRD blockers','Pending sign-offs'];
function currentDateRange() {
 const date=new Date();
 const asLocalDay=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const today=asLocalDay(date);
 date.setDate(date.getDate()+7);
 return {today,week:asLocalDay(date)};
}
function matchesWorkScope(record,scope,range) {
 const due=record.due;
 if(scope==='Overdue') return Boolean(due&&due<range.today);
 if(scope==='Due in 7 days') return Boolean(due&&due>=range.today&&due<=range.week);
 if(scope==='PRD blockers') return record.environment==='PRD'&&(record.status==='Blocked'||record.priority==='Critical');
 if(scope==='Pending sign-offs') return record.kind==='Sign-off';
 return true;
}
function projectBranches() {
 if(!collapsedByProject.has(activeProject.id)) collapsedByProject.set(activeProject.id,new Set());
 return collapsedByProject.get(activeProject.id);
}
function visibleTreeRows(rows,collapsed) {
 const hiddenParents=new Set();
 return rows.filter(({record})=>{
  if(hiddenParents.has(record.parentId)||collapsed.has(record.parentId)) {
   hiddenParents.add(record.id);
   return false;
  }
  return true;
 });
}
function filterKey(view) {
 return JSON.stringify([activeProject.id,view]);
}
function quickCell(r,key){
 if(key==='status'&&r.kind==='Sign-off')return pill(r[key]);
 return '<button class="quick-cell" title="Edit '+key+'" aria-label="Edit '+key+' for '+escape(r.title)+'" data-quick="'+key+'" data-item="'+escape(r.id)+'">'+pill(r[key])+'</button>';
}
main.addEventListener('click',event=>{
 const control=event.target.closest('.quick-cell');
 if(!control)return;
 const key=control.dataset.quick,r=records.find(row=>row.id===control.dataset.item);
 if(!r)return;
 const menu=document.createElement('select');
 menu.setAttribute('aria-label','Change '+key);
 menu.innerHTML=options(key==='status'?statuses.filter(s=>s!=='Approved'):priorities,r[key]);
 control.replaceWith(menu);
 menu.onblur=()=>menu.replaceWith(control);
 menu.onkeydown=e=>{if(e.key==='Escape')menu.blur()};
 menu.onchange=async()=>{
  menu.onblur=null;menu.disabled=true;
  const picker=document.querySelector('#project-select');
  picker.disabled=true;
  try{
   const ok=await saveRecords(records.map(row=>row===r?{...r,[key]:menu.value,updatedAt:new Date().toISOString()}:row));
   if(ok){control.innerHTML=pill(menu.value);notify('Item updated')}
   if(menu.isConnected)recordTable(currentView());
  }finally{picker.disabled=false}
 };
 menu.focus();
});
const indexText=new WeakMap();
function searchable(r){
 if(!indexText.has(r))indexText.set(r,Object.values(r).join(' ').toLowerCase());
 return indexText.get(r);
}
function mountResults(view,visible){
 const bar=main.querySelector('#result-actions'),table=main.querySelector('#tablebody'),board=main.querySelector('#board');
 let page=Math.min(Number(bar.dataset.page||0),Math.max(0,Math.ceil(visible.length/60)-1));
 const cards=bar.dataset.cards==='yes';
 const wrap=table.closest('.tablewrap');wrap.onscroll=null;
 const virtual=visible.length>100&&!cards&&!bar.dataset.batch&&bar.dataset.paged!=='yes'&&matchMedia('(min-width: 900px)').matches;
 const batch=visible.slice(page*60,page*60+60);
 bar.innerHTML='<button class="secondary" id="layout-toggle">'+(cards?'Table':'Board')+'</button>'+
 '<button class="secondary" id="batch-toggle">'+(bar.dataset.batch?'Cancel selection':'Select items')+'</button>'+
 (visible.length>100&&!cards&&!bar.dataset.batch&&matchMedia('(min-width: 900px)').matches?'<button class="secondary" id="scroll-mode">'+(virtual?'Use pages':'Continuous scroll')+'</button>':'')+
 (!virtual&&visible.length>60?'<button class="secondary" id="prev-page" '+(!page?'disabled':'')+'>Previous</button><span>'+(page*60+1)+'–'+(page*60+batch.length)+' of '+visible.length+'</span><button class="secondary" id="next-page" '+((page+1)*60>=visible.length?'disabled':'')+'>Next</button>':'');
 const draw=()=>{bar.dataset.page=page;recordTable(view);table.closest('.tablewrap').scrollTop=0};
 bar.querySelector('#layout-toggle').onclick=()=>{bar.dataset.cards=cards?'no':'yes';draw()};
 bar.querySelector('#batch-toggle').onclick=()=>{bar.dataset.batch=bar.dataset.batch?'':'yes';draw()};
 const mode=bar.querySelector('#scroll-mode');
 if(mode)mode.onclick=()=>{bar.dataset.paged=virtual?'yes':'no';draw()};
 if(!virtual&&visible.length>60){
  bar.querySelector('#prev-page').onclick=()=>{page--;draw()};
  bar.querySelector('#next-page').onclick=()=>{page++;draw()};
 }
 board.hidden=!cards;table.closest('.tablewrap').hidden=cards;board.replaceChildren();table.replaceChildren();
 const pick=r=>bar.dataset.batch?'<input type="checkbox" class="pick" value="'+escape(r.id)+'" aria-label="Select '+escape(r.title)+'">':'';
 if(cards){
  for(const status of statuses){
   const list=batch.filter(x=>x.record.status===status);
   if(!list.length)continue;
   const lane=document.createElement('section');
   lane.innerHTML='<h3>'+status+' · '+list.length+'</h3>'+list.map(({record:r,number})=>'<article>'+pick(r)+'<button class="textbtn" data-edit="'+escape(r.id)+'">'+number+' · '+escape(r.title)+'</button><small>'+escape(r.environment)+' · '+escape(r.owner||'Unassigned')+'</small>'+pill(r.priority)+'</article>').join('');
   board.append(lane);
  }
  if(!batch.length)board.textContent='No items in this view.';
 }
 if(bar.dataset.batch){
  bar.insertAdjacentHTML('beforeend','<button class="secondary" id="select-page">Select page</button><select aria-label="New status">'+options(['Status',...statuses.filter(s=>s!=='Approved')])+'</select><select aria-label="New priority">'+options(['Priority',...priorities])+'</select><button class="primary" id="apply-batch">Apply</button>');
  const boxes=()=>Array.from(main.querySelectorAll('.pick'));
  bar.querySelector('#select-page').onclick=()=>{const all=boxes();const value=!all.every(b=>b.checked);all.forEach(b=>b.checked=value)};
  bar.querySelector('#apply-batch').onclick=async e=>{
   const ids=new Set(boxes().filter(b=>b.checked).map(b=>b.value));
   const [status,priority]=Array.from(bar.querySelectorAll('select'),s=>s.selectedIndex?s.value:'');
   if(!ids.size||(!priority&&!status))return notify('Choose items and a change first.');
   if(status&&records.some(r=>ids.has(r.id)&&r.kind==='Sign-off'))return notify('Review sign-off statuses individually.');
   if(!confirm('Update '+ids.size+' selected items? '+[status,priority].filter(Boolean).join(' · ')))return;
   const updates=records.map(r=>ids.has(r.id)?{...r,status:status||r.status,priority:priority||r.priority,updatedAt:new Date().toISOString()}:r);
   const project=activeProject;
   document.querySelector('#project-select').disabled=true;
   try{
    if(await withButtonWait(e.currentTarget,()=>saveRecords(updates))&&activeProject===project&&bar.isConnected){bar.dataset.batch='';draw();notify('Selected items updated')}
   }finally{document.querySelector('#project-select').disabled=false}
  };
 }
 return {batch,cards,pick,virtual};
}
function recordTable(view) {
 const controls=Array.from(main.querySelectorAll('.filterbar input,.filterbar select'));
 const filters=Object.fromEntries(controls.map(control=>[control.id,control.value]));
 recordFilters.set(filterKey(view),filters);
 const search=filters.search.trim().toLowerCase();
 const status=filters['status-filter'];
 const env=filters['env-filter'];
 const owner=filters['owner-filter'];
 const scope=filters['work-scope'];
 const range=currentDateRange();
 const treeMode=view==='All Items'&&!search&&status==='All statuses'&&env==='All environments';
 const rows=treeRows(records);
 const matching=rows.filter(({record})=>matchView(record,view)
  && (status==='All statuses'||record.status===status)
  && (env==='All environments'||record.environment===env)
  && (!owner||owner==='All owners'||(record.owner?.trim()||'Unassigned')===owner)
  && (!scope||matchesWorkScope(record,scope,range))
  && (!search||searchable(record).includes(search)));
 const collapsed=projectBranches();
 const visible=treeMode?visibleTreeRows(matching,collapsed):matching;
 if(view==='My Work') visible.sort((a,b)=>(a.record.due||'9999').localeCompare(b.record.due||'9999'));
 const progress=new Map();
 for(const {record:r} of rows.slice().reverse()){
  const entry=progress.get(r.id)||[0,0];
  if(r.parentId){const parent=progress.get(r.parentId)||[0,0];parent[0]+=entry[0]+Number(done(r));parent[1]+=entry[1]+1;progress.set(r.parentId,parent)}
 }
 const childCount=new Map();
 for(const {record} of rows) if(record.parentId) childCount.set(record.parentId,(childCount.get(record.parentId)||0)+1);
 const hidden=matching.length-visible.length;
 document.querySelector('#record-count').textContent=matching.length+' '+(matching.length===1?'item':'items')+(hidden?' · '+hidden+' collapsed':'');
 const {batch,cards,pick,virtual}=mountResults(view,visible);
 main.querySelector('.tablewrap').classList.toggle('virtual-work',virtual);
 if(cards)return;
 const digits=new Map();
 for(const {depth,number} of rows)digits.set(depth,Math.max(digits.get(depth)||0,number.length));
 const target=document.querySelector('#tablebody');
 const formatRows=rowsToShow=>rowsToShow.map(({record:r,number,depth})=>{
  const children=childCount.get(r.id);
  const toggle=treeMode&&children?'<button type="button" class="iconbtn branch-toggle" data-branch="'+escape(r.id)+'" aria-expanded="'+String(!collapsed.has(r.id))+'" aria-label="'+escape((collapsed.has(r.id)?'Expand ':'Collapse ')+r.title)+'"><span aria-hidden="true">'+(collapsed.has(r.id)?'▸':'▾')+'</span></button>':'';
  const due=r.due?'<small class="item-due'+(!done(r)&&r.due<range.today?' overdue':'')+'">Due '+escape(r.due)+'</small>':'';
  return '<tr class="work-row"><td class="card-title">'+pick(r)+'<div class="tree-item '+(depth?'nested':'root-item')+(digits.get(depth)>7?' long-path':'')+'" style="--level:'+Math.min(depth,3)+';--digits:'+Math.min(digits.get(depth),7)+'">'+toggle+'<span draggable="true" class="tree-number" title="Item '+number+'">'+number+'</span><div><button class="textbtn" data-edit="'+escape(r.id)+'">'+escape(r.title)+'</button><br><span class="muted">'+escape(r.id)+' · '+escape(r.scenario)+(progress.has(r.id)?' · '+progress.get(r.id).join('/')+' complete':'')+'</span></div></div></td>'+
   '<td data-label="Environment">'+escape(r.environment)+'</td><td data-label="Status">'+quickCell(r,'status')+'</td><td data-label="Priority">'+quickCell(r,'priority')+'</td><td data-label="Owner">'+escape(r.owner||'Unassigned')+due+'</td><td data-label="Next action" class="card-wide">'+escape(r.next||'—')+'</td><td class="card-actions"><div class="desk-action-row"><button class="desk-action" title="Add sub-item" data-child="'+escape(r.id)+'" aria-label="Add sub-item under '+escape(r.title)+'"><svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3v10a4 4 0 0 0 4 4h3 M17 12v10 M12 17h10 M3 3h4"/></svg></button> '+evidenceButton('item',r.id,r.title)+'</div></td></tr>';
 }).join('');
 if(virtual){virtualWork(target,visible,formatRows);return}
 target.innerHTML=formatRows(batch)||'<tr><td class="empty card-wide" colspan="7">'+(records.length?'No items match this view.':'No items yet. Add an item to start your tree.')+'</td></tr>';
}
function virtualWork(target,items,formatRows){
 const wrap=target.closest('.tablewrap'),offsets=[0],heights=new Map();
 let last=-1,frame=0;
 function measure(){for(let i=0;i<items.length;i++)offsets[i+1]=offsets[i]+(heights.get(i)||96)}
 const spacer=h=>'<tr aria-hidden="true" class="scroll-spacer"><td colspan="7" style="height:'+h+'px"></td></tr>';
 function paint(){
  frame=0;if(!target.isConnected||wrap.onscroll!==schedule)return;
  const top=wrap.scrollTop;
  let lo=0,hi=items.length;
  while(lo<hi){const m=(lo+hi)>>1;if(offsets[m+1]<=top)lo=m+1;else hi=m}
  const start=Math.max(0,lo-12),end=Math.min(items.length,lo+Math.ceil(wrap.clientHeight/35)+16);
  if(start===last&&end===Number(target.dataset.end))return;
  const anchor=offsets[lo];last=start;target.dataset.end=end;
  target.innerHTML=spacer(offsets[start])+formatRows(items.slice(start,end))+spacer(offsets[items.length]-offsets[end]);
  const current=target.querySelectorAll('.work-row');
  current.forEach((r,i)=>{const height=r.getBoundingClientRect().height;if(height)heights.set(i+start,height)});
  measure();
  target.lastElementChild.firstChild.style.height=(offsets[items.length]-offsets[end])+'px';
  const correction=offsets[lo]-anchor;
  if(correction)wrap.scrollTop=top+correction
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(paint)}
 measure();wrap.onscroll=schedule;paint()
}
function recordsPage(view) {
 const selectedKind=pointKinds.find(point=>point.label===pointViews.get(view)?.filter)?.kind;
 const kind = (customView(view)?.kind||selectedKind)??(view==='Go-Live Sign-off'?'Sign-off':['Production Readiness','Pending Checks'].includes(view)?'Validation':'Issue');
 const owners=[...new Set(records.map(record=>record.owner?.trim()).filter(owner=>owner&&owner!=='Unassigned'))].sort((a,b)=>a.localeCompare(b));
 const workFilters=view==='My Work'?'<select id="work-scope" aria-label="Work category">'+options(workScopes)+'</select><select id="owner-filter" aria-label="Filter by owner">'+options(['All owners','Unassigned',...owners])+'</select>':'';
 return pageHeading(view)+(view==='Production Readiness'?'<button type="button" class="secondary gate-open" data-centre="Cutover">Readiness · '+readiness().score+'% — Review gates</button>':'')+'<section class="panel"><div class="filterbar"><input id="search" type="search" aria-label="Search items" placeholder="Search items…">'+workFilters+'<select id="env-filter" aria-label="Filter by environment">'+options(['All environments',...environments,'Unspecified'])+'</select><select id="status-filter" aria-label="Filter by status">'+options(view==='My Work'?['All statuses','Open','In progress','Blocked']:['All statuses',...statuses])+'</select><button class="secondary" data-new="'+kind+'">'+icon('plus')+' Add '+kind.toLowerCase()+'</button></div><div id="result-actions"></div><div id="board" hidden></div><p class="muted" id="record-count" aria-live="polite"></p><div class="tablewrap"><table class="responsive-records"><thead><tr><th scope="col">Item</th><th scope="col">Environment</th><th scope="col">Status</th><th scope="col">Priority</th><th scope="col">Owner / due</th><th scope="col">Next action</th><th scope="col">Actions</th></tr></thead><tbody id="tablebody"></tbody></table></div></section>';
}
function library() {
 return pageHeading('Checklist Library')+'<div class="library">'+templateItems.map((t,index)=>'<section class="template">'+pill(t.scenario)+'<h2>'+escape(t.title)+'</h2><ul>'+t.steps.map(step=>'<li>'+escape(step)+'</li>').join('')+'</ul><button class="secondary" data-template="'+index+'">Use checklist</button></section>').join('')+'</div>';
}
const summaryFields = [['environment','Environment'],['system','System and client'],['platform','Platform'],['owner','Owner'],['due','Due date'],['ticket','Ticket or change reference'],['error','Error'],['message','Payload or message type'],['transactions','Transaction codes'],['logs','Monitoring references'],['configuration','SAP configuration checks'],['cause','Possible root cause'],['confirmed','Confirmed findings'],['investigation','Pending investigation'],['resolution','Resolution'],['testing','Testing steps'],['evidence','Evidence'],['next','Next action'],['decision','Sign-off decision'],['approver','Approver'],['date','Decision date']];
function summaryText(scope) {
 const selected=treeRows(records).filter(({record})=>scope==='All items'||(scope==='Completed items'?done(record):matchView(record,scope)));
 return 'SAP Ariba integration handover\n'+scope+' · '+selected.length+' items\n\n'+selected.map(({record:r,number})=>{
  const lines=summaryFields.filter(([key])=>r[key]).map(([key,label])=>label+': '+r[key]);
  if(r.steps?.length) lines.push('Checklist: '+(r.checked?.length||0)+'/'+r.steps.length+' steps complete');
  return [number+' '+r.title+' ('+r.id+')',r.scenario+' · '+r.status+' · '+r.finding,...lines].join('\n');
 }).join('\n\n');
}
function summaryPage() {
 return pageHeading('Resolution Summary')+'<button type="button" class="secondary gate-open" data-centre="Reports">Project PDF &amp; Excel</button><section class="panel"><div class="filterbar"><select id="summary-scope" aria-label="Summary scope">'+options(['All items','Completed items','Confirmed Findings','Pending Investigation',...environments,'Production Readiness','Go-Live Sign-off'])+'</select><button class="secondary" id="copy">Copy summary</button><button class="secondary" id="download">Download summary</button></div><label>Handover text<textarea id="summary-text" class="summary" readonly>'+escape(summaryText('All items'))+'</textarea></label></section>';
}
function render() {
 const view=currentView();
 renderNav(view);
 const headerNew = document.querySelector('#header-new');
 const transportView = view==='Transport Requests';
 headerNew.hidden=projectToolViews.includes(view)||view==='XML comparison'||view==='XML Formatter';
 headerNew.innerHTML = icon('plus')+(transportView?' Add TR':' New item');
 if(transportView) {
  delete headerNew.dataset.new;
  headerNew.dataset.trNew='';
 } else {
  delete headerNew.dataset.trNew;
  headerNew.dataset.new=customView(view)?.kind||'Issue';
 }
 if(projectToolViews.includes(view)) renderProjectTool(view);
 else if(view==='XML comparison'||view==='XML Formatter'){
  main.innerHTML='<div role="status">Opening XML tools…</div>';
  import('./xml.js').then(module=>{
   if(currentView()===view)(view==='XML Formatter'?module.renderFormatter:module.renderComparison)();
  }).catch(()=>{if(currentView()===view)main.textContent='Could not open XML tools. Refresh to retry.'});
 }
 else if(view==='Release review') renderRelease();
 else if(transportView) renderTransports();
 else if(view==='Overview') {
  main.innerHTML=overview();
  bindIssueQueue();
  window.updateWorkspaceCopy?.();
  const areas=[main.querySelector('.metrics'),main.querySelector('.dash-analysis'),main.querySelector('.overview-grid')];
  queueMicrotask(()=>window.arrangeDesk?.(areas));
  const prefs=document.createElement('details');prefs.className='layout-prefs';prefs.innerHTML='<summary>Customize</summary>';
  main.querySelector('.hero-actions').append(prefs);
  areas.forEach((area,i)=>{
   if(!area)return;
   const key='overview-section-'+i;
   const label=document.createElement('label');label.innerHTML='<input type="checkbox" checked>'+['Key metrics','Project analytics','Issue queue'][i];
   const check=label.firstChild;
   try{area.hidden=localStorage.getItem(key)==='off'}catch{}
   check.checked=!area.hidden;
   check.onchange=()=>{area.hidden=!check.checked;try{localStorage.setItem(key,check.checked?'on':'off')}catch{}};
   prefs.append(label);
  });
 }
 else if(view==='Checklist Library') main.innerHTML=library();
 else if(view==='Resolution Summary') main.innerHTML=summaryPage();
 else {
  main.innerHTML=recordsPage(view);
  const savedFilters=recordFilters.get(filterKey(view));
  if(savedFilters) for(const control of main.querySelectorAll('.filterbar input,.filterbar select')) {
   const saved=savedFilters[control.id];
   if(saved!==undefined&&(!control.options||Array.from(control.options).some(option=>option.value===saved))) control.value=saved;
  }
  recordTable(view);
  let timer;
  const filters=main.querySelector('.filterbar');
  filters.addEventListener('input',e=>{
   clearTimeout(timer);
   const update=()=>{if(filters.isConnected){main.querySelector('#result-actions').dataset.page=0;recordTable(view)}};
   if(e.target.id==='search'&&records.length>150)timer=setTimeout(update,130);else update();
  });
 }
}
const priorities = ['Critical','High','Medium','Low'];
const fields = [
 ['title','Title','text',true],['kind','Item type',kinds],['scenario','Integration scenario',scenarios],['platform','Platform or component',platforms],
 ['environment','Environment',['Unspecified',...environments]],['system','System and client'],['owner','Owner'],['due','Due date','date'],['status','Status',statuses],['priority','Priority',priorities],['finding','Finding classification',findings],['ticket','Related ticket or change reference'],
 ['error','Error message','textarea'],['message','Payload or message type'],['transactions','Transaction codes'],['logs','Logs and CIG monitoring references','textarea',false,'SRT_MONI, WE02, WE05, SLG1, ST22, SM58, CIG Transaction Tracker'],
 ['cause','Possible root cause','textarea'],['configuration','SAP configuration checks','textarea'],['confirmed','Confirmed findings','textarea'],['investigation','Pending investigation','textarea'],['resolution','Recommended resolution','textarea'],['testing','Testing steps','textarea'],['evidence','Evidence or screenshot links','textarea',false,'One HTTPS link per line'],['next','Next action','textarea'],
 ['decision','Go-live decision',['Undecided','Go','Conditional go','No-go']],['approver','Approver'],['date','Decision date','date']
];
function fieldMarkup(record,[key,label,type='text',required=false,placeholder='']) {
 const value=escape(record[key]);
 const attrs=' name="'+key+'"'+(required?' required maxlength="180"':'')+(placeholder?' placeholder="'+escape(placeholder)+'"':'');
 const input=Array.isArray(type)?'<select'+attrs+'>'+options(type,record[key])+'</select>':type==='textarea'?'<textarea'+attrs+'>'+value+'</textarea>':'<input type="'+type+'"'+attrs+' value="'+value+'">';
 return '<label'+(type==='textarea'||key==='title'?' class="wide"':'')+'>'+label+input+'</label>';
}
let draft;
let initialItemForm='';
function itemFormSnapshot() {
 return new URLSearchParams(new FormData(form)).toString();
}
function confirmItemNavigation() {
 return itemFormSnapshot()===initialItemForm||confirm('Discard unsaved changes to this item?');
}
function backFromItem() {
 if(!confirmItemNavigation()) return;
 const parent=records.find(item=>item.id===draft.parentId);
 if(parent) editRecord(parent);
 else dialog.close();
}
function editRecord(record) {
 if(!record) return;
 draft=record;
 const blocked=descendants(record.id);
 const currentParent=record.parentId || '';
 const parents=treeRows(records).filter(({record:item})=>!blocked.has(item.id));
 const parentField='<label class="wide">Parent item<select name="parentId"><option value="">Top-level item</option>'+
  parents.map(({record:item,number})=>'<option value="'+escape(item.id)+'"'+(item.id===currentParent?' selected':'')+'>'+number+' '+escape(item.title)+'</option>').join('')+'</select></label>';
 const parentRow=treeRows(records).find(({record:item})=>item.id===record.parentId);
 const backLabel=parentRow?'Back to '+parentRow.number:'Back to '+currentView();
 const links=(record.evidence||'').split(/\s+/).filter(link=>/^https?:\/\//i.test(link));
 form.innerHTML='<div class="formtop"><div class="item-editor-heading"><button class="textbtn" type="button" data-item-back title="'+escape(parentRow?.record.title??backLabel)+'">'+icon('back')+' '+escape(backLabel)+'</button><h2>'+(record.id?escape(record.id)+' · Edit item':'New '+record.kind.toLowerCase())+'</h2></div><button class="iconbtn" type="button" data-close aria-label="Close">✕</button></div><div class="formbody">'+
 fieldMarkup(record,fields[0])+parentField+fields.slice(1).map(field=>fieldMarkup(record,field)).join('')+
 (links.length?'<div class="wide"><strong>Saved evidence</strong><ul>'+links.map(link=>'<li><a href="'+escape(link)+'" target="_blank" rel="noopener noreferrer">'+escape(link)+'</a></li>').join('')+'</ul></div>':'')+
 (record.steps?.length?'<fieldset class="wide"><legend>Checklist</legend>'+record.steps.map((step,i)=>'<label><input type="checkbox" name="step" value="'+i+'"'+(record.checked?.includes(i)?' checked':'')+'>'+escape(step)+'</label>').join('')+'</fieldset>':'')+
 '</div><div class="formbottom">'+(record.id?'<button type="button" class="secondary danger" id="delete">Delete item</button>':'')+'<div class="actions"><button type="button" class="secondary" data-close>Cancel</button><button class="primary" type="submit">Save item</button></div></div>';
 form.querySelector('[name=kind]').addEventListener('change',()=>toggleSignoff());
 toggleSignoff();
 window.enrichRecord?.(record);initialItemForm=itemFormSnapshot();
 const wasOpen=dialog.open;
 if(!wasOpen) dialog.showModal();
 dialog.scrollTop=0;
 form.querySelector(wasOpen?'[data-item-back]':'[name=title]').focus({preventScroll:true});
}
function toggleSignoff() {
 const isSignoff=form.elements.kind.value==='Sign-off';
 ['decision','approver','date'].forEach(key=>form.elements[key].closest('label').hidden=!isSignoff);
 const approved=Array.from(form.elements.status.options).find(option=>option.value==='Approved');
 approved.disabled=!isSignoff;
 if(!isSignoff&&form.elements.status.value==='Approved') form.elements.status.value='Open';
}
function newRecord(kind, template) {
 const view=currentView();
 const scenario=kind==='Sign-off'?'Go-Live Sign-off':scenarios.includes(view)?view:kind==='Validation'?'Production Readiness':'Sourcing';
 const custom=customView(view);
 editRecord({...defaults,kind,platform:'SAP Ariba',scenario,environment:environments.includes(pointViews.get(view)?.env??view)?(pointViews.get(view)?.env??view):'Unspecified', finding:findings.includes(view)?view:defaults.finding,...(custom?.environment?{environment:custom.environment}:{}),...(custom?.scenario?{scenario:custom.scenario}:{}),...(custom?.status?{status:custom.status}:{}),...template});
}
form.addEventListener('submit',async event=>{
 event.preventDefault();
 const data=new FormData(form);
 const saved={...draft,...Object.fromEntries(data),checked:data.getAll('step').map(Number)};
 delete saved.step;
 if(!saved.title.trim()) { notify('Enter a title.'); return; }
 if(saved.kind==='Sign-off') {
  saved.scenario='Go-Live Sign-off';
  if(saved.status==='Approved'&&(!['Go','Conditional go'].includes(saved.decision)||!saved.approver.trim()||!saved.date)) {
   notify('Approval requires a go decision, approver, and date.');
   return;
  }
 } else ['decision','approver','date'].forEach(key=>delete saved[key]);
 if(saved.parentId && (!records.some(record=>record.id===saved.parentId)||descendants(saved.id).has(saved.parentId))) {
  notify('Choose a valid parent item.');
  return;
 }
 if((!draft.id||draft.title!==saved.title||draft.environment!==saved.environment)&&records.filter(x=>x.id!==draft.id).some(r=>r.title.trim().toLowerCase()===saved.title.trim().toLowerCase()&&r.environment===saved.environment)&&!confirm('An item with this title already exists in this environment. Add another?'))return;
 if(saved.requires&&done(saved)&&!records.some(r=>r.id===saved.requires&&done(r)))return notify('Complete the dependency first.');
 saved.id ||= 'AR-'+crypto.randomUUID().slice(0,8).toUpperCase();
 saved.updatedAt=new Date().toISOString();
 let dep=saved.requires;const chain=new Set([saved.id]);while(dep){if(chain.has(dep))return notify('Circular item dependency.');chain.add(dep);dep=records.find(x=>x.id===dep)?.requires}
 if(saved.track==='Certificate'&&(!saved.due||!saved.owner?.trim()))return notify('Enter the certificate expiry under Due date and assign an owner.');
 const updated=draft.id?records.map(record=>record.id===saved.id?saved:record):[...records,saved];
 if(done(saved)&&!done(draft)&&Number(saved.repeatDays)>0&&Number(saved.repeatDays)<=3650){
  const date=new Date((saved.due||currentDateRange().today)+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+Number(saved.repeatDays));
  updated.push({...saved,id:'AR-'+crypto.randomUUID().slice(0,8).toUpperCase(),due:date.toISOString().slice(0,10),status:'Open',checked:[],decision:'Undecided',approver:'',date:'',resolution:'',confirmed:'',evidence:'',finding:'Pending Investigation'});
 }
 if(!navigator.onLine&&window.queueOffline&&await window.queueOffline(updated,saved)){
  dialog.close();notify('Queued on this device. Keep the workspace open to sync when online.');return;
 }
 if(await withButtonWait(event.submitter,()=>saveRecords(updated))) {
  window.clearSavedDraft?.();dialog.close();
  if(currentView()==='Overview'||(currentView()!=='My Work'&&!matchView(saved,currentView()))) go('All Items');
  else render();
  notify('Item saved');
 }
});
document.addEventListener('click',async event=>{
 const button=event.target.closest('button');
 if(!button) return;
 if(button.dataset.view) go(button.dataset.view);
 if(button.dataset.addView) openViewEditor(button.dataset.addView);
 if(button.hasAttribute('data-edit-view')) openViewEditor(customView(currentView()).group,customView(currentView()));
 if(button.dataset.branch) {
  const collapsed=projectBranches();
  const id=button.dataset.branch;
  if(collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
  recordTable(currentView());
  Array.from(main.querySelectorAll('[data-branch]')).find(toggle=>toggle.dataset.branch===id)?.focus({preventScroll:true});
 }
 if(button.dataset.edit) editRecord(records.find(r=>r.id===button.dataset.edit));
 if(button.dataset.new) newRecord(button.dataset.new);
 if(button.dataset.child) {
  const parent=records.find(record=>record.id===button.dataset.child);
  if(parent) newRecord(parent.kind,{parentId:parent.id,scenario:parent.scenario,platform:parent.platform,environment:parent.environment,system:parent.system});
 }
 if(button.dataset.template!==undefined) {
  const template=templateItems[Number(button.dataset.template)];
  newRecord(template.scenario==='Go-Live Sign-off'?'Sign-off':'Validation',template);
 }
 if(button.id==='workspace-back') backFromView();
 if(button.hasAttribute('data-item-back')) backFromItem();
 if(button.hasAttribute('data-close')&&confirmItemNavigation()) dialog.close();
 if(button.id==='nav-scrim'||button.id==='close-navigation') {
  closeNavigation();
  document.querySelector('#menu').focus({preventScroll:true});
 }
 if(button.id==='menu') {
  const open=document.body.classList.toggle('nav-open');
  button.setAttribute('aria-expanded',String(open));
  if(open) document.querySelector('#close-navigation').focus({preventScroll:true});
 }
 if(button.id==='delete') {
  const children=records.some(record=>record.parentId===draft.id);
  const message=children?'Delete this item and move its sub-items up one level?':'Delete this item?';
  if(confirm(message)) {
   const updated=records.filter(record=>record.id!==draft.id).map(record=>record.parentId===draft.id?{...record,parentId:draft.parentId||''}:record);
   const scope=JSON.stringify([activeProject.id,'item',draft.id]);
   await withButtonWait(button,async()=>{
    if(!await saveRecords(updated)) return;
    dialog.close(); render();
    try { await cleanDeletedRecordEvidence(scope); notify('Item and attached images deleted'); }
    catch { notify('Item deleted. Screenshot cleanup is pending.'); }
   });
  }
 }
 if(button.id==='copy') {
  const output=document.querySelector('#summary-text');
  try { await navigator.clipboard.writeText(output.value); notify('Summary copied'); }
  catch { output.select(); notify('Summary selected for copying'); }
 }
 if(button.id==='download') {
  const url=URL.createObjectURL(new Blob([document.querySelector('#summary-text').value],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='SAP-Ariba-Resolution-Summary.txt';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
});
document.addEventListener('change',event=>{
 if(event.target.id==='point-filter') {
  pointFilter=event.target.value;
  document.querySelector('#points-chart').innerHTML=pointChartContent();
 }
 if(event.target.id==='summary-scope') document.querySelector('#summary-text').value=summaryText(event.target.value);
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&document.body.classList.contains('nav-open')) {
  closeNavigation();
  document.querySelector('#menu').focus();
 }
});
dialog.addEventListener('cancel',event=>{
 if(!confirmItemNavigation()) event.preventDefault();
});
window.addEventListener('hashchange',()=>{ render(); window.scrollTo(0,0); });
window.addEventListener('storage',event=>{
 if(event.key===projectStorageKey(storageKey)&&!dialog.open) { records=readRecords(); render(); }
});
const viewEditor=document.createElement('dialog');
viewEditor.setAttribute('aria-labelledby','custom-view-title');
viewEditor.innerHTML='<form><div class="formtop"><h2 id="custom-view-title"></h2></div><div class="formbody">'+
 '<label class="wide">Name<input name="name" maxlength="64" required></label>'+
 [['kind','Item type',kinds],['environment','Environment',[...environments,'Unspecified']],['status','Status',statuses],['scenario','Integration scenario',scenarios]].map(([key,label,values])=>
 '<label>'+label+'<select name="'+key+'"><option value="">Any</option>'+options(values)+'</select></label>').join('')+
 '<p class="wide" role="status"></p></div><div class="formbottom"><div class="actions"><button type="button" class="secondary" data-view-remove>Remove view</button><button type="button" class="secondary" data-view-cancel>Cancel</button><button class="primary" type="submit">Save view</button></div></div></form>';
document.body.append(viewEditor);
const viewForm=viewEditor.querySelector('form');
const viewError=viewEditor.querySelector('[role=status]');
const removeView=viewEditor.querySelector('[data-view-remove]');
const cancelView=viewEditor.querySelector('[data-view-cancel]');
let viewDraft;
let savingView=false;
function openViewEditor(group,entry) {
 viewDraft={group,entry,projectId:activeProject.id};
 viewForm.reset();
 for(const field of ['name','kind','environment','status','scenario']) viewForm.elements[field].value=entry?.[field]??'';
 viewError.textContent='';
 removeView.hidden=!entry;
 viewEditor.querySelector('h2').textContent=entry?'Edit view':'Add to '+group;
 viewEditor.showModal();
 viewForm.elements.name.focus();
}
async function saveView(control,entry) {
 const {entry:previous,projectId}=viewDraft;
 if(savingView||activeProject.id!==projectId) return;
 savingView=true;
 cancelView.disabled=true;
 viewError.textContent='';
 const current=customViews();
 const next=previous?current.flatMap(view=>view!==previous?[view]:entry?[entry]:[]):[...current,entry];
 const project={...activeProject,customViews:next};
 const updated=projects.map(item=>item.id===projectId?project:item);
 try {
  await withButtonWait(control,()=>workspaceStorage.setItem(projectListKey,JSON.stringify(updated)));
  projects=updated;
  activeProject=project;
  viewEditor.close();
  if(entry&&currentView()!==entry.name) go(entry.name);
  else {
   if(!entry) history.replaceState(history.state,'','#overview');
   render();
  }
  notify(entry?'View saved':'View removed');
 } catch(error) { viewError.textContent=error.message||'The view could not be saved.'; }
 finally { savingView=false; cancelView.disabled=false; }
}
viewEditor.addEventListener('cancel',event=>{if(savingView) event.preventDefault();});
cancelView.addEventListener('click',()=>viewEditor.close());
removeView.addEventListener('click',()=>saveView(removeView,null));
viewForm.addEventListener('submit',event=>{
 event.preventDefault();
 const entry={...Object.fromEntries(new FormData(viewForm)),group:viewDraft.group};
 entry.name=entry.name.trim().replace(/\s+/g,' ');
 if(!entry.name||[...builtInViews,...customViews().filter(view=>view!==viewDraft.entry).map(view=>view.name)].some(name=>slug(name)===slug(entry.name))) {
  viewError.textContent='Enter a unique view name.';
  return;
 }
 saveView(event.submitter,entry);
});
function reviewTransport(item) {
 go('Transport Requests');
 openTransport(item);
}
function readiness(){
 const today=Date.parse(currentDateRange().today),days=d=>Math.ceil((Date.parse(d)-today)/86400000);
 const tr=readTransports(),pending=tr.filter(t=>t.prd!=='Imported'&&t.status!=='Cancelled');
 const checks=records.filter(r=>r.track==='Certificate'&&r.kind==='Validation'?(!r.due||days(r.due)<=7||r.status==='Blocked'):true);
 const signoffs=records.filter(r=>r.kind==='Sign-off');
 const invalid=r=>r.track==='Certificate'&&r.kind==='Validation'?true:r.kind==='Sign-off'?(r.status!=='Approved'||r.decision!=='Go'||!r.approver||!r.date):!done(r)||r.steps?.some((_,i)=>!r.checked?.includes(i))||(r.requires&&!records.some(x=>x.id===r.requires&&done(x)));
 const blockers=checks.filter(invalid);
 const imported=tr.filter(t=>t.prd==='Imported'&&t.status!=='Cancelled');
 const gaps=imported.filter(t=>t.dependencies?.some(n=>!imported.some(z=>z.number===n)));
 const total=checks.length+pending.length+imported.length+Number(!signoffs.length);
 const score=Math.floor(100*(checks.length-blockers.length+imported.length-gaps.length)/total);
 const ready=score===100;
 return {tr,pending,blockers,score,ready,gaps};
}
function renderRelease() {
 const pending=records.filter(item=>!done(item)&&item.track!=='Certificate');
 const critical=pending.filter(item=>item.priority==='Critical');
 const approvals=records.filter(item=>item.kind==='Sign-off');
 const requests=readTransports().filter(item=>item.prd!=='Imported'&&item.status!=='Cancelled');
 const result=readiness();
 const state=result.score+'% · '+(result.ready?'Go for final review':'No-go');
 main.innerHTML='<section class="release-review"><h1>Release review</h1><p class="subtitle">Review readiness before recording a go-live decision.</p>'+
  '<div class="panel review-summary"><strong>'+state+'</strong><button class="primary" data-view="Go-Live Sign-off">Review sign-offs</button></div>'+
  '<div class="review-lists"></div></section>';
 const groups=[
  ['Blocking gates',result.blockers],['Critical items',critical],['Pending checks',pending.filter(item=>item.kind==='Validation')],
  ['Open issues',pending.filter(item=>item.kind==='Issue')],['Sign-offs',approvals],['Transports awaiting PRD',requests]
 ];
 for(const [name,items] of groups) {
  const section=document.createElement('details');
  section.className='panel';
  section.open=items.length>0&&(name==='Critical items'||name==='Sign-offs');
  const heading=document.createElement('summary');
  heading.textContent=name+' ('+items.length+')';
  section.append(heading);
  if(!items.length) section.append(name==='Sign-offs'?'No sign-offs recorded.':'No matching items.');
  for(const item of items) {
   const label=item.number?[item.number,item.area,item.prd]:[item.title,item.environment,item.owner,item.decision||item.status];
   section.append(workspaceRow(label,()=>item.number?reviewTransport(item):editRecord(item)));
  }
  main.querySelector('.review-lists').append(section);
 }
}
function workspaceRow(parts,action) {
 const row=document.createElement('button');
 row.type='button';row.className='workspace-result';
 const title=document.createElement('strong'),meta=document.createElement('span');
 title.textContent=parts[0];meta.textContent=parts.slice(1).filter(Boolean).join(' · ');
 row.append(title,meta);row.onclick=action;
 return row;
}
const finder=document.createElement('dialog');
finder.id='desk-finder';
finder.setAttribute('aria-label','Search project');
finder.innerHTML='<div class="formtop"><h2>Search project</h2><button class="iconbtn" aria-label="Close search">×</button></div>'+
 '<div class="finder-body"><input type="search" aria-label="Search items and transports" placeholder="Title, transaction, error, owner or TR number" autocomplete="off">'+
 '<div role="status"></div><div class="finder-results"></div></div>';
document.body.append(finder);
finder.querySelector('button').onclick=()=>finder.close();
const findInput=finder.querySelector('input');
function searchProject() {
 const words=findInput.value.toLowerCase().trim().split(/\s+/);
 const rows=finder.querySelector('.finder-results');
 rows.replaceChildren();
 const items=[...records,...readTransports()].filter(item=>{
  const text=Object.values(item).filter(value=>typeof value==='string').join(' ').toLowerCase();
  return words.every(word=>text.includes(word));
 });
 finder.querySelector('[role=status]').textContent=activeProject.name+' · '+items.length+' results'+(items.length>60?' · Showing first 60. Refine your search.':'');
 if(words[0]){
  for(const project of projects.filter(p=>words.every(w=>p.name.toLowerCase().includes(w))).slice(0,5))rows.append(workspaceRow([project.name,'Project'],()=>{finder.close();switchProject(project)}));
  for(const page of ['Alerts','Team','Cutover','Matrix','Solutions','Payloads','Reports','Settings'].filter(p=>words.every(w=>p.toLowerCase().includes(w))))rows.append(workspaceRow([page,'Project centre'],()=>{finder.close();window.projectCentre?.(page)}))
 }
 const commands=['Create issue',...views,...customViews().map(v=>v.name),'Group Chat','Community Feed'];
 const actions=commands.filter(name=>words.every(w=>name.toLowerCase().includes(w))).slice(0,words[0]?8:3);
 for(const name of actions){
  if(['Group Chat','Community Feed'].includes(name)&&!workspaceStorage.isAccount)continue;
  rows.append(workspaceRow([name,'Action'],()=>{
   finder.close();
   if(name==='Create issue')newRecord('Issue');
   else if(name==='Group Chat')location.href='/chat/';
   else if(name==='Community Feed')location.href='/community/';
   else go(name);
  }));
 }
 for(const item of items.slice(0,60)) {
  const label=item.number?[item.number,item.area,item.description]:[item.title,item.id,item.environment,item.status];
  rows.append(workspaceRow(label,()=>{
   finder.close();
   if(item.number)reviewTransport(item);else editRecord(item);
  }));
 }
}
function openFinder() {
 if(document.querySelector('dialog[open]'))return;
 closeNavigation();findInput.value='';searchProject();finder.showModal();findInput.focus();
}
findInput.oninput=searchProject;
document.querySelector('#desk-search').onclick=openFinder;
document.addEventListener('keydown',event=>{
 if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){
  event.preventDefault();openFinder();
 }
});
async function issueFromChat() {
 if(!location.hash.startsWith('#create-issue?')||!window.readIssueSource)return;
 const params=new URLSearchParams(location.hash.split('?')[1]);
 const group=params.get('group'),id=params.get('message');
 history.replaceState(history.state,'','#overview');
 if(!/^[0-9a-f-]{36}$/i.test(group)||!/^\d{1,18}$/.test(id)){notify('Invalid message link.');return;}
 try {
  const source=await window.readIssueSource(group,id);
  if(!source)throw Error();
  const link=location.origin+'/chat/#'+new URLSearchParams({group,message:id});
  const picker=document.createElement('dialog');
  picker.setAttribute('aria-label','Create issue from chat');
  picker.innerHTML='<form><div class="formtop"><h2>Create issue from chat</h2></div><div class="formbody"><label class="wide">Destination project<select required></select></label><p class="wide">Review the message and original link before saving the issue.</p></div><div class="formbottom"><div class="actions"><button type="button" class="secondary">Cancel</button><button class="primary" type="submit">Review issue</button></div></div></form>';
  const select=picker.querySelector('select');
  for(const project of projects)select.add(new Option(project.name,project.id,false,project.id===activeProject.id));
  picker.querySelector('button').onclick=()=>picker.close();
  picker.onclose=()=>picker.remove();
  picker.querySelector('form').onsubmit=async event=>{
   event.preventDefault();event.submitter.disabled=true;
   const project=projects.find(item=>item.id===select.value);
   if(project!==activeProject)await switchProject(project);
   if(!picker.open)return;
   picker.close();go('Issue Tracker');
   const existing=records.find(item=>item.evidence?.split(/\s+/).includes(link));
   if(existing){editRecord(existing);return;}
   const title=(source.body.trim()||source.filename||'Chat follow-up').replace(/\s+/g,' ').slice(0,180);
   newRecord('Issue',{title,investigation:source.body,evidence:link});
  };
  document.body.append(picker);picker.showModal();
 } catch {notify('The original message is unavailable. Check your group access.');}
}
initProjectEvents();
initEvidenceEvents();
initTransportEvents();
render();

void issueFromChat();
