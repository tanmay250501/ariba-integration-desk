import { showAccountGate } from './sign-in.js';
import { accountStorage,accountEvidence } from './storage.js';
import { supabaseUrl,supabaseKey } from './config.js';

const shell=document.querySelector('.shell');
const gateHost=document.querySelector('#account-gate');
const localMode = new URLSearchParams(location.search).get('workspace')==='browser';
let ready = false;

function loadScript(src) {
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=src;
    script.onload=resolve;
    script.onerror=()=>reject(Error('Could not load '+src));
    document.head.append(script);
  });
}

async function loadTracker(storage,evidence) {
  if (ready) return;
  window.workspaceStorage=storage;
  window.cloudEvidence=evidence;
  for (const source of ['data','projects','evidence','transports','app','assistant','backup']) {
    await loadScript(source+'.js');
  }
  ready=true;
  gateHost.hidden=true;
  shell.hidden=false;
  document.querySelector('#assistant-toggle').hidden=false;
}

function showFailure(message) {
  gateHost.replaceChildren();
  const notice=document.createElement('p');
  notice.textContent=message;
  const backup=document.createElement('a');
  backup.href='?workspace=browser';
  backup.textContent='Open browser-saved projects to make a backup';
  gateHost.append(notice,backup);
}

async function start() {
  const identity=document.querySelector('#account-identity');
  const exit=document.querySelector('#account-exit');
  if (localMode) {
    identity.textContent='Browser workspace';
    exit.textContent='Sign in';
    exit.addEventListener('click',()=>{location.href=location.pathname;});
    await loadTracker(localStorage,null);
    return;
  }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm');
  const client=createClient(supabaseUrl,supabaseKey,{auth:{flowType:'pkce'}});
  async function openAccount(session) {
    const {data,error}=await client.auth.getUser();
    if (error||!data.user||data.user.id!==session.user.id) throw Error('Your session could not be verified. Please sign in again.');
    const user=data.user;
    const storage=await accountStorage(client,user.id);
    identity.textContent=user.email||'Signed in';
    exit.textContent='Sign out';
    exit.onclick=async ()=>{
      const {error:logoutError}=await client.auth.signOut({scope:'local'});
      if (logoutError) { window.alert('Could not sign out. Please try again.'); return; }
      location.replace(location.pathname);
    };
    const evidence=accountEvidence(client,user.id);
    await loadTracker(storage,evidence);
    evidence.flushCleanup().catch(()=>window.dispatchEvent(new Event('cleanup-pending')));
    client.auth.onAuthStateChange((event,nextSession)=>{
      if(event==='SIGNED_OUT'||(nextSession?.user.id&&nextSession.user.id!==user.id)) location.replace(location.pathname);
    });
  }
  const {data,error}=await client.auth.getSession();
  if (data.session&&!error) {
    await openAccount(data.session);
    return;
  }
  gateHost.replaceChildren(showAccountGate(client,{
    onAuthenticated:openAccount,
    onLocalBackup:()=>{location.href='?workspace=browser';}
  }));
}
start().catch(()=>showFailure('The account workspace could not load. Reload to try again.'));
