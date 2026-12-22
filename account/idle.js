// Client-side idle timeout for signed-in users. Never store session tokens here.
export function watchIdle(client,userId,timeout=30*60*1000){
 const key='desk:last-active:'+userId;
 const now=()=>Date.now();
 const read=()=>{try{return Number(localStorage.getItem(key))||0}catch{return 0}};
 let last=read()||now(),written=0,closing=false;
 const modal=document.createElement('dialog');
 const style=document.createElement('link');
 style.rel='stylesheet';style.href='/account/idle.css';
 document.head.append(style);
 modal.id='idle-notice';
 modal.setAttribute('aria-labelledby','idle-title');
 modal.setAttribute('aria-describedby','idle-description idle-time');
 modal.innerHTML=`
  <div class="idle-content">
   <div class="idle-clock">
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" /><circle cx="50" cy="50" r="46" pathLength="100" /></svg>
    <b id="idle-time" role="timer"></b>
   </div>
   <h2 id="idle-title">Still working?</h2>
   <p id="idle-description">You’ll be signed out soon due to inactivity. Unsaved changes may be lost.</p>
   <div class="idle-buttons">
    <button type="button" class="idle-exit">Sign out</button>
    <button type="button" class="idle-stay" autofocus>
     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z"/><path d="m8.5 11.5 2.5 2.5 4.5-5"/></svg>
     Stay signed in
    </button>
   </div>
  </div>`;
 const timer=modal.querySelector('#idle-time');
 const arc=modal.querySelector('circle:last-child');
 function message(title,description){
  modal.setAttribute('aria-describedby','idle-description');
  modal.innerHTML='<div class="idle-content"><h2 id="idle-title"></h2><p id="idle-description" role="status"></p></div>';
  modal.querySelector('h2').textContent=title;
  modal.querySelector('p').textContent=description;
 }
 document.body.append(modal);
 const save=()=>{written=last;try{localStorage.setItem(key,String(last))}catch{}};
 const expire=async(manual=false)=>{
  if(closing)return;
  closing=true;
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  document.body.replaceChildren(modal);
  message(manual?'Signing out':'Session timed out','Signing out on this browser…');
  modal.showModal();
  const retry=async()=>{
   try {
    const {error}=await client.auth.signOut({scope:'local'});
    if(error)throw error;
    try{localStorage.removeItem(key)}catch{}
    location.replace('/');
   } catch {
    message('Session hidden','Reconnect to finish signing out.');
    modal.firstElementChild.insertAdjacentHTML('beforeend','<div class="idle-buttons"><button type="button" class="idle-stay">Retry sign-out</button></div>');
    const button=modal.querySelector('button');
    button.onclick=()=>{button.disabled=true;void retry()};
    button.focus();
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
   const seconds=Math.ceil(remaining/1000);
   timer.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
   timer.setAttribute('aria-label',seconds+' seconds until sign-out');
   arc.setAttribute('stroke-dashoffset',String(100-seconds*100/60));
   modal.toggleAttribute('data-urgent',seconds<=10);
   if(!modal.open)modal.showModal();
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
 modal.querySelector('.idle-stay').onclick=activity;
 modal.querySelector('.idle-exit').onclick=()=>expire(true);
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
