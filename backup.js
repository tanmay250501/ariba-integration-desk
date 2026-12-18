const backupDialog=document.querySelector('#project-backup');
const backupStatus=document.querySelector('#backup-status');
const backupFile=document.querySelector('#backup-file');
const backupFormat='ariba-integration-desk-project-v1';

function fileData(file) {
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(reader.error);
  reader.readAsDataURL(file);
 });
}
async function exportProjectBackup() {
 const project=activeProject;
 if(readFailed) throw Error('The project’s saved items could not be read.');
 const items=structuredClone(records);
 const transports=readTransports(project);
 const images=await listEvidence(null,project.id);
 const allowedIds={
  item:new Set(items.map(item=>item.id)),
  transport:new Set(transports.map(item=>item.evidenceId||item.number))
 };
 const attachments=[];
 for(const image of images) {
  const [projectId,kind,id]=JSON.parse(image.scope);
  if(projectId!==project.id||!allowedIds[kind]?.has(id)) continue;
  attachments.push({kind,id,name:image.name,added:image.added,data:await fileData(image.file)});
 }
 const data={format:backupFormat,name:project.name,customViews:project.customViews??[],integrationTools:getProjectTools(project),items,transports,attachments};
 const encrypted=document.querySelector('#lock-copy')?.checked;
 if(!encrypted&&!confirm('This backup will contain unencrypted project data and attachments. Export without encryption?'))return;
 const output=encrypted?await secureCopy(JSON.stringify(data)):JSON.stringify(data);
 const url=URL.createObjectURL(new Blob([output],{type:'application/json'}));
 const link=document.createElement('a');
 link.href=url;
 link.download=(project.name.replace(/[^a-zA-Z0-9_-]+/g,'-')||'ariba-project')+'.ariba.json';
 link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
 backupStatus.textContent='Downloaded '+items.length+' items, '+transports.length+' transport requests, and '+attachments.length+' images.';
}
function validateBackup(data) {
 if(data?.format!==backupFormat||typeof data.name!=='string'||!data.name.trim()||
    !Array.isArray(data.items)||!Array.isArray(data.transports)||!Array.isArray(data.attachments)) {
  throw Error('Choose a project backup exported from Ariba Integration Desk.');
 }
 if(data.integrationTools!==undefined&&!validProjectTools(data.integrationTools)) throw Error('This backup contains invalid integration tool entries.');
 if(data.customViews!==undefined) {
  const used=new Set(builtInViews.map(slug));
  if(!Array.isArray(data.customViews)||!data.customViews.every(view=>{
   if(typeof view?.name!=='string'||!view.name.trim()||view.name.length>64||
      !['Workspace','Saved views'].includes(view.group)||used.has(slug(view.name))||
      !['',...kinds].includes(view.kind)||!['',...environments,'Unspecified'].includes(view.environment)||
      !['',...statuses].includes(view.status)||!['',...scenarios].includes(view.scenario)) return false;
   used.add(slug(view.name));
   return true;
  })) throw Error('This backup contains invalid custom views.');
 }
 const isText=value=>typeof value==='string';
 const optionalText=(record,keys)=>keys.every(key=>record[key]===undefined||isText(record[key]));
 const validItem=item=>item&&[item.id,item.title,item.kind,item.status,item.priority].every(isText)&&
  item.id.trim()&&item.title.trim()&&
  optionalText(item,['parentId','scenario','platform','environment','system','owner','due','finding','ticket',
   'error','message','transactions','logs','cause','configuration','confirmed','investigation','resolution',
   'testing','evidence','next','decision','approver','date'])&&
  (item.steps===undefined||(Array.isArray(item.steps)&&item.steps.every(isText)))&&
  (item.checked===undefined||(Array.isArray(item.checked)&&item.checked.every(index=>
   Number.isSafeInteger(index)&&index>=0&&index<(item.steps?.length??0))));
 const validTransport=item=>item&&[item.number,item.dev,item.qas,item.prd,item.status].every(isText)&&
  item.number.trim()&&optionalText(item,['evidenceId','module','area','description'])&&
  Array.isArray(item.dependencies)&&item.dependencies.every(isText);
 if(!data.items.every(validItem)||!data.transports.every(validTransport)) throw Error('This backup contains invalid project records.');
 const itemParents=new Map(data.items.map(item=>[item.id,item.parentId]));
 const transportNumbers=new Set(data.transports.map(item=>item.number.trim().toUpperCase()));
 if(itemParents.size!==data.items.length||transportNumbers.size!==data.transports.length) {
  throw Error('This backup contains repeated item IDs or transport numbers.');
 }
 const checked=new Set();
 for(const id of itemParents.keys()) {
  const branch=new Set();
  let current=id;
  while(current&&itemParents.has(current)&&!checked.has(current)) {
   if(branch.has(current)) throw Error('This backup contains a circular relationship between items.');
   branch.add(current);
   current=itemParents.get(current);
  }
  for(const visited of branch) checked.add(visited);
 }
}
async function importProjectBackup(file) {
 let data=JSON.parse(await file.text());
 if(data?.format==='desk-secure-1')data=JSON.parse(await secureCopy(data,true));
 validateBackup(data);
 const name=data.name.trim().slice(0,80);
 const existing=projects.find(project=>project.name.trim().toLowerCase()===name.toLowerCase());
 const project={...(existing??{id:crypto.randomUUID(),name}),...(data.customViews===undefined?{}:{customViews:data.customViews}),...(data.integrationTools===undefined?{}:{integrationTools:data.integrationTools})};
 if(existing&&!confirm('Replace the backed-up project content in '+existing.name+' with this backup?')) {
  backupStatus.textContent='Import cancelled.';
  return;
 }
 const itemIds=new Set(data.items.map(item=>item.id));
 const transportIds=new Set(data.transports.map(item=>item.evidenceId||item.number));
 const images=[];
 for(const image of data.attachments) {
  const ids=image?.kind==='item'?itemIds:image?.kind==='transport'?transportIds:null;
  const match=typeof image?.data==='string'&&/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(image.data);
  if(!ids?.has(image.id)||!match||!evidenceTypes.has(match[1])||match[2].length>20*1024*1024) throw Error('This backup contains an invalid image.');
  const bytes=Uint8Array.from(atob(match[2]),character=>character.charCodeAt(0));
  const {checkHeader}=await import('/guard.js');
  await checkHeader(new Blob([bytes],{type:match[1]}));
  images.push({id:crypto.randomUUID(),scope:JSON.stringify([project.id,image.kind,image.id]),name:String(image.name||'Screenshot'),added:Number(image.added)||Date.now(),file:new Blob([bytes],{type:match[1]})});
 }
 const itemsKey=projectStorageKey(storageKey,project);
 const requestsKey=projectStorageKey(transportKey,project);
 const updated=existing?projects.map(item=>item.id===existing.id?project:item):[...projects,project];
 const entries=[[itemsKey,JSON.stringify(data.items)],[requestsKey,JSON.stringify(data.transports)]];
 if(!existing||data.customViews!==undefined||data.integrationTools!==undefined) entries.push([projectListKey,JSON.stringify(updated)]);
 const prior=entries.map(([key])=>[key,workspaceStorage.getItem(key)]);
 const pendingImages=[];
 if(images.length) {
  const key=async image=>JSON.stringify([image.scope,image.name,image.file.type,Array.from(new Uint8Array(
   await crypto.subtle.digest('SHA-256',await image.file.arrayBuffer())
  ))]);
  const known=new Set();
  if(existing) for(const image of await listEvidence(null,project.id)) {
   const [owner]=JSON.parse(image.scope);
   if(owner===project.id) known.add(await key(image));
  }
  for(const image of images) {
   const signature=await key(image);
   if(known.has(signature)) continue;
   known.add(signature);
   pendingImages.push(image);
  }
 }
 try {
  if(pendingImages.length) await saveEvidence(pendingImages);
  if(workspaceStorage.writeBackup) await workspaceStorage.writeBackup(entries);
  else entries.forEach(([key,value])=>workspaceStorage.setItem(key,value));
 } catch(error) {
  if(!workspaceStorage.writeBackup) for(const [key,value] of prior) {
   try { if(value===null) workspaceStorage.removeItem(key); else workspaceStorage.setItem(key,value); } catch {}
  }
  if(pendingImages.length) await removeEvidence(pendingImages.map(image=>image.id)).catch(()=>{});
  throw error;
 }
 projects=updated;
 await switchProject(project);
 backupStatus.textContent=(existing?'Updated ':'Imported ')+project.name+' with '+data.items.length+' items, '+data.transports.length+' transport requests, and '+pendingImages.length+' new images.';
 if(window.cloudEvidence) window.cloudEvidence.flushCleanup().catch(()=>window.dispatchEvent(new Event('cleanup-pending')));

}
async function runBackup(action) {
 const controls=backupDialog.querySelectorAll('button,input');
 controls.forEach(control=>control.disabled=true);
 backupStatus.textContent='Working…';
 try { await action(); }
 catch(error) { backupStatus.textContent=error instanceof SyntaxError?'The selected file is not a valid backup.':error.message||'The backup could not be completed.'; }
 finally { controls.forEach(control=>control.disabled=false); }
}
document.querySelector('#open-backup').addEventListener('click',()=>{
 document.querySelector('#backup-project-name').textContent=activeProject.name;
 backupStatus.textContent='';
 backupDialog.showModal();
});
document.querySelector('#close-backup').addEventListener('click',()=>backupDialog.close());
document.querySelector('#export-backup').addEventListener('click',event=>withButtonWait(event.currentTarget,()=>runBackup(exportProjectBackup)));
backupFile.addEventListener('change',()=>{
 const file=backupFile.files[0];
 backupFile.value='';
 if(file) runBackup(()=>importProjectBackup(file));
});

document.querySelector('#export-backup').insertAdjacentHTML('beforebegin','<label><input id="lock-copy" type="checkbox" checked> Encrypt backup</label>');
async function secureCopy(input,open=false){
 const pass=await new Promise(resolve=>{
  const d=document.createElement('dialog');
  d.innerHTML='<form method="dialog"><h3>Private backup</h3><p>Use at least 12 characters. Lost passphrases cannot be recovered.</p><input type="password" required minlength="12" autocomplete="off" aria-label="Passphrase">'+(open?'':'<input type="password" required placeholder="Repeat passphrase" autocomplete="off">')+'<button class="primary">Continue</button><button type="button">Cancel</button></form>';
  const [first,second]=d.querySelectorAll('input');
  d.querySelector('form').onsubmit=e=>{e.preventDefault();if(second&&second.value!==first.value){second.value='';second.placeholder='Mismatch. Repeat passphrase';return}d.close('ok')};
  d.querySelector('[type=button]').onclick=()=>d.close();
  d.onclose=()=>{resolve(d.returnValue==='ok'?first.value:'');d.remove()};
  document.body.append(d);d.showModal();
 });
 if(!pass)throw Error('Backup cancelled.');
 const enc=new TextEncoder(),decode=x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0));
 const salt=open?decode(input.salt):crypto.getRandomValues(new Uint8Array(16)),iv=open?decode(input.iv):crypto.getRandomValues(new Uint8Array(12));
 const base=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 if(open)return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,decode(input.body)));
 const body=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(input));
 return JSON.stringify({format:'desk-secure-1',salt:btoa(String.fromCharCode(...salt)),iv:btoa(String.fromCharCode(...iv)),body:(await fileData(new Blob([body]))).split(',')[1]});
}
