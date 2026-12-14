const evidenceTypes = new Set(['image/png','image/jpeg','image/webp','image/gif','image/avif','image/bmp']);
let evidenceDatabase;
let evidenceScope;
let galleryUrls = [];
function evidenceButton(type,id,title) {
 return '<button class="desk-action" title="View or add images" data-evidence-type="'+type+'" data-evidence-id="'+escape(id)+'" data-evidence-title="'+escape(title)+'" aria-label="Images for '+escape(title)+'"><svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M3 17l5-5 4 4 4-5 5 6 M15 8a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 0 1 15 8Z"/></svg></button>';
}
function openEvidenceDatabase() {
 if(!evidenceDatabase) {
  evidenceDatabase=new Promise((resolve,reject)=>{
   const request=indexedDB.open('ariba-desk-evidence',1);
   request.onupgradeneeded=()=>{
    const store=request.result.createObjectStore('images',{keyPath:'id'});
    store.createIndex('scope','scope');
   };
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  }).catch(error=>{
   evidenceDatabase=undefined;
   throw error;
  });
 }
 return evidenceDatabase;
}
async function evidenceTransaction(mode,operation) {
 const db=await openEvidenceDatabase();
 return new Promise((resolve,reject)=>{
  const transaction=db.transaction('images',mode);
  const request=operation(transaction.objectStore('images'));
  transaction.oncomplete=()=>resolve(request?.result);
  transaction.onabort=()=>reject(transaction.error);
 });
}
function listEvidence(scope,projectId) {
 if(window.cloudEvidence) return window.cloudEvidence.list(scope,projectId);
 return evidenceTransaction('readonly',store=>scope?store.index('scope').getAll(scope):store.getAll());
}
function saveEvidence(images) {
 if(window.cloudEvidence) return window.cloudEvidence.add(images);
 return evidenceTransaction('readwrite',store=>{ images.forEach(image=>store.add(image)); });
}
function removeEvidence(ids) {
 if(window.cloudEvidence) return window.cloudEvidence.remove(ids);
 return evidenceTransaction('readwrite',store=>{ ids.forEach(id=>store.delete(id)); });
}
let galleryWatch;
function clearGallery() {
 galleryWatch?.disconnect();
 galleryUrls.forEach(url=>URL.revokeObjectURL(url));
 galleryUrls=[];
 document.querySelector('#image-gallery').replaceChildren();
}
function imageStatus(message) {
 document.querySelector('#image-status').textContent=message;
}
async function renderEvidence(scope) {
 const cloud=window.cloudEvidence;
 const images=cloud?await cloud.list(scope,null,true):await listEvidence(scope);
 if(evidenceScope!==scope)return;
 clearGallery();
 const gallery=document.querySelector('#image-gallery');
 if(!images.length){gallery.textContent='No images attached yet.';return}
 const lookup=new Map();
 const watch=galleryWatch=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
   watch.unobserve(entry.target);
   const load=lookup.get(entry.target);if(load)load().catch(()=>imageStatus('Preview unavailable. Open the original to retry.'));
  }
 },{rootMargin:'120px'});
 for(const image of images.sort((a,b)=>a.added-b.added)){
  const card=document.createElement('figure');card.style.minHeight='120px';
  card.innerHTML='<button type="button" class="preview-original">Open original</button><figcaption><span>'+escape(image.name)+'</span><button class="textbtn danger" type="button" data-remove-image="'+escape(image.id)+'" aria-label="Remove '+escape(image.name)+'">Remove</button></figcaption>';
  const b=card.firstChild;
  const url=blob=>{const u=URL.createObjectURL(blob);galleryUrls.push(u);return u};
  let original=image.file;
  b.onclick=async()=>{
   try{
    original??=await cloud.original(image.id);
    if(!card.isConnected)throw Error();
    if(!evidenceTypes.has(original.type)){const download=document.createElement('a');download.href=url(original);download.download=image.name;download.click();return}
    const a=document.createElement('a');a.href=url(original);a.target='_blank';a.rel='noopener noreferrer';a.click();
   }catch{imageStatus('Original could not be opened.')}
  };
  lookup.set(card,async()=>{
   const {thumbnail}=await import('./thumb.js');
   const thumb=await thumbnail(scope,image,async()=>original??=await cloud.original(image.id));
   if(!card.isConnected||!thumb)return;
   const img=document.createElement('img');img.alt=image.name;img.src=url(thumb);img.decoding='async';b.prepend(img);
   if(cloud)original=null;
  });
  gallery.append(card);watch.observe(card);
 }
}
async function addEvidence(files) {
 const scope=evidenceScope;
 if(!scope||!files.length) return;
 const valid=files.filter(file=>evidenceTypes.has(file.type)&&file.size<=15*1024*1024);
 if(!valid.length) {
  imageStatus('Choose a supported image file, up to 15 MB per image.');
  return;
 }
 try {
  const {checkHeader}=await import('/guard.js');
  await Promise.all(valid.map(file=>checkHeader(file)));
  await saveEvidence(valid.map(file=>({id:crypto.randomUUID(),scope,file,name:file.name||'Pasted screenshot',added:Date.now()})));
  if(evidenceScope!==scope) return;
  await renderEvidence(scope);
  imageStatus(valid.length===files.length?'Images saved.':'Supported images saved. Unsupported files or images over 15 MB were skipped.');
 } catch {
  if(evidenceScope===scope) imageStatus('Images could not be saved. Try again.');
 }
}
function initEvidenceEvents() {
 const editor=document.querySelector('#evidence-editor');
 const fileInput=document.querySelector('#image-files');
 document.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  if(!button) return;
  if(button.dataset.evidenceType) {
   const scope=JSON.stringify([activeProject.id,button.dataset.evidenceType,button.dataset.evidenceId]);
   evidenceScope=scope;
   document.querySelector('#evidence-record').textContent=button.dataset.evidenceTitle;
   imageStatus('');
   editor.showModal();
   document.querySelector('#paste-zone').focus();
   try { await renderEvidence(scope); }
   catch { if(evidenceScope===scope) imageStatus('Saved images could not be loaded.'); }
  }
  if(button.id==='close-evidence') editor.close();
  if(button.dataset.removeImage&&confirm('Remove this image attachment?')) {
   const scope=evidenceScope;
   try {
    await removeEvidence([button.dataset.removeImage]);
    await renderEvidence(scope);
    if(evidenceScope===scope) imageStatus('Image removed.');
   } catch { if(evidenceScope===scope) imageStatus('The image could not be removed.'); }
  }
 });
 document.addEventListener('paste',event=>{
  if(!editor.open) return;
  const files=Array.from(event.clipboardData?.items??[]).filter(item=>item.kind==='file'&&item.type.startsWith('image/')).map(item=>item.getAsFile()).filter(Boolean);
  if(!files.length) return;
  event.preventDefault();
  addEvidence(files);
 });
 fileInput.addEventListener('change',()=>{
  addEvidence(Array.from(fileInput.files));
  fileInput.value='';
 });
 editor.addEventListener('close',()=>{
  evidenceScope=undefined;
  clearGallery();
 });
}

async function cleanDeletedRecordEvidence(scope) {
 if(window.cloudEvidence) {
  await window.cloudEvidence.flushCleanup();
  return;
 }
 const images=await listEvidence(scope);
 await removeEvidence(images.map(image=>image.id));
}
window.addEventListener('cleanup-pending',()=>notify('Screenshot cleanup is pending and will retry when you sign in again.'));
