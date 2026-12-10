// Keep the original label visible and avoid flashing an indicator on instant actions.
function withButtonWait(button, action) {
 if(!button) return action();
 const wasDisabled=button.disabled;
 const previousBusy=button.getAttribute('aria-busy');
 button.disabled=true;
 button.setAttribute('aria-busy','true');
 const indicator=document.createElement('span');
 indicator.className='button-orbit';
 indicator.setAttribute('aria-hidden','true');
 const timer=setTimeout(()=>button.prepend(indicator),150);
 return Promise.resolve().then(action).finally(()=>{
  clearTimeout(timer);
  indicator.remove();
  button.disabled=wasDisabled;
  if(previousBusy===null) button.removeAttribute('aria-busy');
  else button.setAttribute('aria-busy',previousBusy);
 });
}
