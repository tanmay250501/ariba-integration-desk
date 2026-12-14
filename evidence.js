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
function clearGallery() {
 galleryUrls.forEach(url=>URL.revokeObjectURL(url));
 galleryUrls=[];
 document.querySelector('#image-gallery').replaceChildren();
}
function imageStatus(message) {
 document.querySelector('#image-status').textContent=message;
}
async function renderEvidence(scope) {
 const images=await listEvidence(scope);
 if(evidenceScope!==scope) return;
 clearGallery();
 const gallery=document.querySelector('#image-gallery');
 if(!images.length) {
  gallery.textContent='No images attached yet.';
  return;
 }
 images.sort((a,b)=>a.added-b.added).forEach(image=>{
  const url=URL.createObjectURL(image.file);
  galleryUrls.push(url);
  const card=document.createElement('figure');
  card.innerHTML='<a href="'+url+'" target="_blank" rel="noopener noreferrer"><img loading="lazy" decoding="async" src="'+url+'" alt="'+escape(image.name)+'"></a>'+
   '<figcaption><span>'+escape(image.name)+'</span><button class="textbtn danger" type="button" data-remove-image="'+escape(image.id)+'" aria-label="Remove '+escape(image.name)+'">Remove</button></figcaption>';
  gallery.append(card);
  const img=card.querySelector('img');
  if(image.file.size>150000&&window.createImageBitmap){
   const listener=new IntersectionObserver(entries=>{
    if(!entries[0].isIntersecting)return;
    listener.disconnect();
    createImageBitmap(image.file,{resizeWidth:420,resizeQuality:'high'}).then(bitmap=>{
     if(!card.isConnected){bitmap.close();return}
     const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;
     c.getContext('2d').drawImage(bitmap,0,0);bitmap.close();
     c.toBlob(blob=>{if(blob&&card.isConnected){const thumb=URL.createObjectURL(blob);galleryUrls.push(thumb);img.src=thumb}},'image/webp',0.84)
    }).catch(()=>{});
   });listener.observe(card);
  }
 });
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
