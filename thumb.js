// Only cached previews are persisted. Each tab keeps its own temporary decryption key in memory.
const key=crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
let database;
async function cache(method,id,value){
 database??=new Promise((ok,fail)=>{
  const request=indexedDB.open('desk-preview-v1',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('images');
  request.onerror=()=>fail(request.error);
  request.onsuccess=()=>{const db=request.result;ok(db);
   const cursor=db.transaction('images','readwrite').objectStore('images').openCursor();
   cursor.onsuccess=()=>{const c=cursor.result;if(c){if(c.value.expires<Date.now())c.delete();c.continue()}}
  }
 });
 const store=(await database).transaction('images','readwrite').objectStore('images');
 const op=method==='get'?store.get(id):store.put(value,id);
 return new Promise((ok,fail)=>{op.onsuccess=()=>ok(op.result);op.onerror=()=>fail(op.error)})
}
export async function thumbnail(scope,image,load){
 const id=image.id;
 try{
  const hit=await cache('get',id);
  if(hit&&hit.expires>Date.now())return new Blob([await crypto.subtle.decrypt({name:'AES-GCM',iv:hit.iv,additionalData:new TextEncoder().encode(scope)},await key,hit.data)],{type:'image/webp'})
 }catch{}
 const blob=await load();
 if(!window.createImageBitmap)return blob;
 const bitmap=await createImageBitmap(blob,{resizeWidth:420,resizeQuality:'high'});
 const c=document.createElement('canvas');c.height=Math.min(1024,bitmap.height);c.width=Math.max(1,Math.round(bitmap.width*c.height/bitmap.height));
 c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);bitmap.close();
 const preview=await new Promise(resolve=>c.toBlob(resolve,'image/webp',.8));
 if(!preview)return blob;
 try{
  const iv=crypto.getRandomValues(new Uint8Array(12)),data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(scope)},await key,await preview.arrayBuffer());
  await cache('set',id,{iv,data,expires:Date.now()+3600000})
 }catch{}
 return preview
}
