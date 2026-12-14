const transportKey = 'ariba-desk-transports-v1';
const transportStages = {
 dev:['Pending','In progress','Released','Blocked'],
 qas:['Pending','Imported','Testing','Ready for PRD','Failed','Blocked'],
 prd:['Pending','Scheduled','Imported','Failed','Blocked']
};
const transportOverall = ['In DEV','Ready for QAS','Moved to QAS','Ready for PRD','Moved to PRD','Blocked','Cancelled'];
function readTransports(project=activeProject) {
 const saved=workspaceStorage.getItem(projectStorageKey(transportKey,project));
 if(saved!==null) {
  const parsed=JSON.parse(saved);
  if(!Array.isArray(parsed)) throw new Error('Invalid transport data');
  return parsed;
 }
 return [];
}
let transports = [];
let transportReadFailed = false;
let transportDraft;
function loadTransports() {
 try {
  transports=readTransports();
  transportReadFailed=false;
 } catch {
  transportReadFailed=true;
 }
}
async function saveTransports(data) {
 try {
  if(transportReadFailed) throw new Error('Existing records could not be read');
  await workspaceStorage.setItem(projectStorageKey(transportKey),JSON.stringify(data));
  transports=data;
  return true;
 } catch(error) {
  notify(error.message||'Transport records could not be saved.');
  return false;
 }
}
function unfulfilledTransportDependencies(record) {
 const imported=new Set(transports.filter(item=>item.prd==='Imported').map(item=>item.number));
 return record.dependencies.filter(number=>!imported.has(number));
}
function transportStatus(record) {
 return pill(record.status)+(record.dependencies.length
  ? '<small class="tr-dependency">Release for PRD after '+escape(record.dependencies.join(', '))+' are imported into PRD.</small>'+
    pill(unfulfilledTransportDependencies(record).length?'Waiting on dependencies':'Dependencies met')
  : '');
}
function renderTransports() {
 loadTransports();
 const ready=transports.filter(record=>record.prd!=='Imported'&&record.qas==='Ready for PRD'&&!unfulfilledTransportDependencies(record).length).length;
 const moved=transports.filter(record=>record.prd==='Imported').length;
 const waiting=transports.filter(record=>unfulfilledTransportDependencies(record).length).length;
 const metrics=[['Total TRs',transports.length],['Ready for PRD',ready],['Imported into PRD',moved],['Waiting on dependencies',waiting]];
 main.innerHTML='<div class="pagehead"><h1>Transport Requests</h1><p class="subtitle">Track SAP transport requests from DEV through QAS to PRD.</p></div>'+
 '<section class="metrics" aria-label="Transport metrics">'+metrics.map(([label,count])=>'<div class="metric"><strong>'+count+'</strong><small>'+label+'</small></div>').join('')+'</section>'+
 '<section class="panel"><div class="filterbar"><input id="tr-search" type="search" aria-label="Search transport requests" placeholder="Search by TR number, module, area, or description…"><select id="tr-filter" aria-label="Filter transport requests"><option>All transports</option><option>Ready for PRD</option><option>Pending PRD import</option><option>Imported into PRD</option><option>Waiting on dependencies</option></select></div>'+
 '<p class="muted" id="tr-count" aria-live="polite"></p><div class="tablewrap"><table class="tr-table responsive-records"><thead><tr>'+['TR Number','Module','Area','Description','DEV','QAS','PRD','Current Status'].map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody id="tr-body"></tbody></table></div></section>'+
 '<p class="footnote">'+(workspaceStorage.isAccount?'Changes are saved to your account.':'Changes are saved in this browser.')+' Environment statuses are updated manually.</p>';
 main.querySelector('.filterbar').addEventListener('input',renderTransportRows);
 renderTransportRows();
}
function renderTransportRows() {
 const search=document.querySelector('#tr-search').value.trim().toLowerCase();
 const filter=document.querySelector('#tr-filter').value;
 const matches=transports.filter(record=>{
  if(search&&!Object.values(record).join(' ').toLowerCase().includes(search)) return false;
  if(filter==='Ready for PRD') return record.prd!=='Imported'&&record.qas==='Ready for PRD'&&!unfulfilledTransportDependencies(record).length;
  if(filter==='Pending PRD import') return record.prd!=='Imported';
  if(filter==='Imported into PRD') return record.prd==='Imported';
  if(filter==='Waiting on dependencies') return Boolean(unfulfilledTransportDependencies(record).length);
  return true;
 });
 document.querySelector('#tr-count').textContent=matches.length+(matches.length===1?' transport':' transports');
 document.querySelector('#tr-body').innerHTML=matches.map(record=>'<tr><td class="card-title"><button class="textbtn" data-tr-edit="'+escape(record.number)+'">'+escape(record.number)+'</button><br>'+evidenceButton('transport',record.evidenceId||record.number,record.number)+'</td><td data-label="Module">'+escape(record.module)+'</td><td data-label="Area">'+escape(record.area)+'</td><td data-label="Description" class="tr-description card-wide">'+escape(record.description)+'</td><td data-label="DEV">'+pill(record.dev)+'</td><td data-label="QAS">'+pill(record.qas)+'</td><td data-label="PRD">'+pill(record.prd)+'</td><td data-label="Current status" class="card-wide">'+transportStatus(record)+'</td></tr>').join('')
  || '<tr><td colspan="8" class="empty card-wide">'+(transportReadFailed?'Saved transports could not be loaded.':transports.length?'No transports match the filters.':'No transport requests yet. Use Add TR to create one.')+'</td></tr>';
}
function openTransport(record) {
 const editor=document.querySelector('#transport-editor');
 const trForm=document.querySelector('#transport-form');
 transportDraft=record;
 const values=record??{module:'ARIBA',dependencies:[],dev:'Pending',qas:'Pending',prd:'Pending',status:'In DEV'};
 const fields=[['number','TR Number','text',true],['module','Module','text',true],['area','Area','text',true],['description','Description','textarea'],['dev','DEV',transportStages.dev],['qas','QAS',transportStages.qas],['prd','PRD',transportStages.prd],['status','Current Status',transportOverall]];
 const waiting=unfulfilledTransportDependencies(values);
 trForm.innerHTML='<div class="formtop"><h2 id="tr-title">'+(record?'Edit '+escape(record.number):'Add TR')+'</h2><button type="button" class="iconbtn" data-tr-close aria-label="Close">✕</button></div>'+
 '<div class="formbody">'+fields.map(field=>fieldMarkup(values,field)).join('')+
 '<label class="wide">PRD dependencies<textarea name="dependencies" placeholder="Enter prerequisite TR numbers separated by commas or new lines">'+escape(values.dependencies.join('\n'))+'</textarea></label>'+
 (waiting.length?'<p class="wide muted">Awaiting PRD imports for '+escape(waiting.join(', '))+'.</p>':'')+
 '<p class="wide tr-error" id="tr-error" role="alert" hidden></p></div><div class="formbottom">'+(record?'<button class="secondary danger" type="button" data-tr-delete>Delete TR</button>':'')+
 '<div class="actions"><button type="button" class="secondary" data-tr-close>Cancel</button><button class="primary" type="submit">Save TR</button></div></div>';
 editor.setAttribute('aria-labelledby','tr-title');
 editor.showModal();
}
function transportError(message) {
 const error=document.querySelector('#tr-error');
 error.textContent=message;
 error.hidden=false;
}
function dependencyCycle(items, start) {
 const byNumber=new Map(items.map(item=>[item.number,item]));
 const pending=[...start.dependencies];
 const visited=new Set();
 while(pending.length) {
  const number=pending.pop();
  if(number===start.number) return true;
  if(visited.has(number)) continue;
  visited.add(number);
  const item=byNumber.get(number);
  if(item) pending.push(...item.dependencies);
 }
 return false;
}
async function submitTransport(event) {
 event.preventDefault();
 const input=Object.fromEntries(new FormData(event.currentTarget));
 const record={...input,evidenceId:transportDraft?(transportDraft.evidenceId||transportDraft.number):crypto.randomUUID(),number:input.number.trim().toUpperCase(),module:input.module.trim(),area:input.area.trim(),
  description:input.description.trim(),dependencies:[...new Set(input.dependencies.toUpperCase().split(/[\s,]+/).filter(Boolean))]};
 if(!record.number||!record.module||!record.area) return transportError('Enter a TR number, module, and area.');
 loadTransports();
 const original=transportDraft?.number;
 record.updatedAt=new Date().toISOString();
 const history=Array.isArray(transportDraft?.milestones)?transportDraft.milestones.slice(-99):[];
 if(!transportDraft||['dev','qas','prd','status'].some(k=>record[k]!==transportDraft[k]))history.push({at:record.updatedAt,dev:record.dev,qas:record.qas,prd:record.prd,status:record.status});
 record.milestones=history;
 if(transports.some(item=>item.number===record.number&&item.number!==original)) return transportError('This TR number already exists.');
 const updated=original?transports.map(item=>{
  if(item.number===original) return record;
  if(!item.dependencies.includes(original)) return item;
  return {...item,dependencies:item.dependencies.map(number=>number===original?record.number:number)};
 }):[...transports,record];
 if(dependencyCycle(updated,record)) return transportError('A TR cannot depend on itself or create a dependency loop.');
 const waiting=unfulfilledTransportDependencies(record);
 if((['Scheduled','Imported'].includes(record.prd)||['Ready for PRD','Moved to PRD'].includes(record.status))&&waiting.length) {
  return transportError('Import these prerequisite TRs into PRD first: '+waiting.join(', ')+'.');
 }
 if(await withButtonWait(event.submitter,()=>saveTransports(updated))) {
  document.querySelector('#transport-editor').close();
  renderTransports();
  notify('Transport saved');
 }
}
function initTransportEvents() {
 const editor=document.querySelector('#transport-editor');
 document.querySelector('#transport-form').addEventListener('submit',submitTransport);
 document.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  if(!button) return;
  if(button.hasAttribute('data-tr-new')) openTransport();
  if(button.hasAttribute('data-tr-edit')) {
   const record=transports.find(item=>item.number===button.dataset.trEdit);
   if(record) openTransport(record);
  }
  if(button.hasAttribute('data-tr-close')) editor.close();
  if(button.hasAttribute('data-tr-delete')) {
   loadTransports();
   const number=transportDraft.number;
   if(transports.some(item=>item.dependencies.includes(number))) {
    transportError('Remove this TR from its dependent records before deleting it.');
    return;
   }
   const scope=JSON.stringify([activeProject.id,'transport',transportDraft.evidenceId||number]);
   if(confirm('Delete '+number+' from the Transport Requests view?')&&await withButtonWait(button,()=>saveTransports(transports.filter(item=>item.number!==number)))) {
    editor.close();
    renderTransports();
    try { await cleanDeletedRecordEvidence(scope); notify('Transport and attached images deleted'); }
    catch { notify('Transport deleted. Screenshot cleanup is pending.'); }
   }
  }
 });
 window.addEventListener('storage',event=>{
  if(event.key===projectStorageKey(transportKey)&&currentView()==='Transport Requests'&&!editor.open) renderTransports();
 });
}
