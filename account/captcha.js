import { turnstileSiteKey } from './config.js';

let widgetScript;
function loadTurnstile() {
 if(window.turnstile) return Promise.resolve(window.turnstile);
 widgetScript??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async=true;
  script.onload=()=>window.turnstile?resolve(window.turnstile):reject(Error('Verification service unavailable.'));
  script.onerror=()=>{script.remove();reject(Error('Verification service unavailable.'));};
  document.head.append(script);
 }).catch(error=>{widgetScript=null;throw error;});
 return widgetScript;
}

export function createCaptcha(host,status) {
 let widget, provider, token='', generation=0, loading;
 const enabled=Boolean(turnstileSiteKey);
 function start() {
  if(!enabled||widget!==undefined) return Promise.resolve();
  const revision=generation;
  loading??=loadTurnstile().then(turnstile=>{
   if(revision!==generation) return;
   provider=turnstile;
   widget=provider.render(host,{
    sitekey:turnstileSiteKey,
    size:'flexible',
    'response-field':false,
    callback:value=>{token=value;},
    'expired-callback':()=>{token='';},
    'error-callback':()=>{token='';status.textContent='Verification could not load. Try again.';}
   });
  }).finally(()=>{if(revision===generation) loading=null;});
  return loading;
 }
 return {
  async show() {
   if(!enabled) return;
   host.hidden=false;
   try { await start(); } catch(error) { status.textContent=error.message; }
  },
  async response() {
   if(!enabled) return undefined;
   await start();
   if(!token) throw Error('Complete the security check before continuing.');
   return token;
  },
  reset() {
   token='';
   if(widget!==undefined) provider.reset(widget);
  },
  hide() {
   generation++;
   token='';
   loading=null;
   if(widget!==undefined) provider.remove(widget);
   widget=undefined;
   host.hidden=true;
  }
 };
}
