// Client-side idle timeout for signed-in users. Never store session tokens here.
export function watchIdle(client,userId,timeout=30*60*1000){
 const key='desk:last-active:'+userId;
 const now=()=>Date.now();
 const read=()=>{try{return Number(localStorage.getItem(key))||0}catch{return 0}};
 let last=read()||now(),written=0,closing=false;
 const modal=document.createElement('dialog');
 modal.setAttribute('aria-label','Session timeout');
 modal.innerHTML='<h2>Still working?</h2><p>Your session will end after inactivity. Unsaved changes may be lost.</p><p></p><button class="primary" type="button">Stay signed in</button>';
 document.body.append(modal);
 const save=()=>{written=last;try{localStorage.setItem(key,String(last))}catch{}};
 const expire=async()=>{
  if(closing)return;
  closing=true;
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  document.body.replaceChildren(modal);
  modal.innerHTML='<h2>Session timed out</h2><p>Signing out on this browser…</p>';
  modal.showModal();
  const retry=async()=>{
   try {
    const {error}=await client.auth.signOut({scope:'local'});
    if(error)throw error;
    try{localStorage.removeItem(key)}catch{}
    location.replace('/');
   } catch {
    modal.innerHTML='<h2>Session hidden</h2><p>Reconnect to finish signing out.</p><button type="button">Retry sign-out</button>';
    modal.querySelector('button').onclick=retry;
   }
  };
  await retry();
 };
 function check(){
  if(closing)return false;
  last=Math.max(last,Math.min(now(),read()));
  const remaining=last+timeout-now();
  if(remaining<=0){void expire();return false}
  if(remaining<=60000){
   if(!modal.open)modal.showModal();
   modal.querySelectorAll('p')[1].textContent='Signing out in '+Math.ceil(remaining/1000)+' seconds.';
  }else if(modal.open)modal.close();
  return true;
 }
 function activity(){
  if(!check())return;
  last=now();
  if(last-written>5000||modal.open)save();
  if(modal.open)modal.close();
 }
 modal.oncancel=e=>e.preventDefault();
 modal.querySelector('button').onclick=activity;
 const interact=e=>{if(e.isTrusted&&!modal.open&&!document.hidden)activity()};
 for(const name of ['keydown','pointerdown','wheel','touchstart'])window.addEventListener(name,interact,{capture:true,passive:true});
 window.addEventListener('storage',e=>{if(e.key===key)check()});
 window.addEventListener('pageshow',check);
 document.addEventListener('visibilitychange',check);
 client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){closing=true;try{localStorage.removeItem(key)}catch{}}});
 if(!read())save();
 check();
 setInterval(check,1000);
}
