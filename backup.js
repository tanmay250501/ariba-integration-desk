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
 const data={format:backupFormat,name:project.name,items,transports,attachments};
 const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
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
 const validItem=item=>item&&[item.id,item.title,item.kind,item.status,item.priority].every(value=>typeof value==='string')&&
  (item.steps===undefined||Array.isArray(item.steps))&&(item.checked===undefined||Array.isArray(item.checked));
 const validTransport=item=>item&&[item.number,item.dev,item.qas,item.prd,item.status].every(value=>typeof value==='string')&&Array.isArray(item.dependencies);
 if(!data.items.every(validItem)||!data.transports.every(validTransport)) throw Error('This backup contains invalid project records.');
}
async function importProjectBackup(file) {
 const data=JSON.parse(await file.text());
 validateBackup(data);
 const base=data.name.trim().slice(0,70);
 let name=base;
 let count=1;
 while(projects.some(project=>project.name.toLowerCase()===name.toLowerCase())) name=base+' (import '+(++count)+')';
 const project={id:crypto.randomUUID(),name};
 const itemIds=new Set(data.items.map(item=>item.id));
 const transportIds=new Set(data.transports.map(item=>item.evidenceId||item.number));
 const images=[];
 for(const image of data.attachments) {
  const ids=image?.kind==='item'?itemIds:image?.kind==='transport'?transportIds:null;
  const match=typeof image?.data==='string'&&/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(image.data);
  if(!ids?.has(image.id)||!match||!evidenceTypes.has(match[1])||match[2].length>20*1024*1024) throw Error('This backup contains an invalid image.');
  const bytes=Uint8Array.from(atob(match[2]),character=>character.charCodeAt(0));
  images.push({id:crypto.randomUUID(),scope:JSON.stringify([project.id,image.kind,image.id]),name:String(image.name||'Screenshot'),added:Number(image.added)||Date.now(),file:new Blob([bytes],{type:match[1]})});
 }
 const itemsKey=projectStorageKey(storageKey,project);
 const requestsKey=projectStorageKey(transportKey,project);
 const updated=[...projects,project];
 try {
  await workspaceStorage.setItem(itemsKey,JSON.stringify(data.items));
  await workspaceStorage.setItem(requestsKey,JSON.stringify(data.transports));
  if(images.length) await saveEvidence(images);
  await workspaceStorage.setItem(projectListKey,JSON.stringify(updated));
 } catch(error) {
  await Promise.resolve().then(()=>workspaceStorage.removeItem(itemsKey)).catch(()=>{});
  await Promise.resolve().then(()=>workspaceStorage.removeItem(requestsKey)).catch(()=>{});
  if(images.length) await removeEvidence(images.map(image=>image.id)).catch(()=>{});
  throw error;
 }
 projects=updated;
 await switchProject(project);
 backupStatus.textContent='Imported '+data.items.length+' items, '+data.transports.length+' transport requests, and '+images.length+' images into '+name+'.';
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
document.querySelector('#export-backup').addEventListener('click',()=>runBackup(exportProjectBackup));
backupFile.addEventListener('change',()=>{
 const file=backupFile.files[0];
 backupFile.value='';
 if(file) runBackup(()=>importProjectBackup(file));
});
