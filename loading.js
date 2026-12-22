// Provide recovery even when a module fails before its startup code runs.
(()=>{
 const gate=document.querySelector('[data-boot]');
 if(!gate)return;
 let notice;
 const timer=setTimeout(()=>{
  if(!gate.isConnected||gate.closest('[hidden]'))return;
  notice=document.createElement('div');
  notice.className='sk-fallback';notice.role='status';
  notice.textContent='This is taking longer than usual.';
  const retry=document.createElement('button');retry.textContent='Reload';
  retry.onclick=()=>location.reload();
  notice.append(retry);document.body.append(notice);
 },15000);
 const observer=new MutationObserver(()=>{
  if(!gate.isConnected||gate.closest('[hidden]')){
   clearTimeout(timer);notice?.remove();observer.disconnect();
  }
 });
 observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
})();
