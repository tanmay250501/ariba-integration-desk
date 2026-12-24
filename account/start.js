import {watchIdle} from '/account/idle.js';
import { recordReady } from './telemetry.js';
import { trackPresence } from './presence.js';
import { defaults,readCopy,applyCopy } from './copy.js';
import { showRecovery } from './recovery.js';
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
    script.async=false;
    script.src=src;
    script.onload=resolve;
    script.onerror=()=>reject(Error('Could not load '+src));
    document.head.append(script);
  });
}

const trackerSources=['data','projects','evidence','transports','project-tools','app','assistant','backup'];
function prepareWorkspace(){
 document.documentElement.classList.remove('sk-visitor');
 for(const source of trackerSources){
  const link=document.createElement('link');
  link.rel='preload';link.as='script';link.href='/'+source+'.js';document.head.append(link);
 }
}
async function loadTracker(storage,evidence) {
  if (ready) return;
  window.workspaceStorage=storage;
  window.cloudEvidence=evidence;
  // Ordered classic scripts execute in insertion order while their downloads overlap.
  const sources=trackerSources;
  await Promise.all(sources.map(source=>loadScript(source+'.js')));
  ready=true;
  loadScript('hub.js').catch(()=>console.warn('Project tools unavailable'));
  gateHost.hidden=true;
  gateHost.replaceChildren();
  if(!localMode)try{localStorage.setItem('desk-has-session','1')}catch{}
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
  const pending=gateHost.querySelector('[data-boot]');
  const identity=document.querySelector('#account-identity');
  const exit=document.querySelector('#account-exit');
  if (localMode) {
    identity.textContent='Browser workspace';
    exit.textContent='Sign in';
    exit.addEventListener('click',()=>{location.href=location.pathname;});
    await loadTracker(localStorage,null);
    return;
  }
  const { createClient } = await import('/vendor/supabase-js@2.89.0/client.js');
  const fragment=new URLSearchParams(location.hash.slice(1));
  const expired=(fragment.get('error_code')||new URLSearchParams(location.search).get('error_code'))==='otp_expired';
  if(expired) history.replaceState(null,'','/');
  if(!expired&&fragment.get('type')==='recovery') {
    const recovery=createClient(supabaseUrl,supabaseKey,{auth:{flowType:'implicit',persistSession:false,autoRefreshToken:false}});
    showRecovery(gateHost,recovery);
    return;
  }
  const client=createClient(supabaseUrl,supabaseKey,{auth:{flowType:'pkce'}});
  async function publicCopy(){
    try{
      const response=await fetch('/api/site-copy',{credentials:'omit',signal:AbortSignal.timeout(1800)});
      if(response.status===200){
        const rows=await response.json();
        return {...defaults,...Object.fromEntries(rows.map(row=>[row.key,row.value]))};
      }
    }catch{}
    return readCopy(client);
  }
  publicCopy().then(copy=>{
    window.updateWorkspaceCopy=()=>applyCopy(copy);
    window.updateWorkspaceCopy();
  }).catch(()=>{});
  async function openAccount(session) {
    const startup=performance.now();
    prepareWorkspace();
    const [{data,error},access]=await Promise.all([
      client.auth.getUser(),
      client.rpc('ariba_workspace_seen')
    ]);
    if (error||!data.user||data.user.id!==session.user.id) throw Error('Your session could not be verified. Please sign in again.');
    const user=data.user;
    if(access.error) throw access.error;
    if(!access.data){
      const check=await client.rpc('desk_devices',{mode:'check'});
      if(check.data!==true) throw Error('This account cannot access the workspace.');
      const factors=await client.auth.mfa.listFactors();
      const factor=factors.data?.totp[0];
      if(!factor)throw Error('Verified authenticator unavailable. Contact the owner.');
      gateHost.innerHTML='<form class="access-recovery"><h2>Verify sign-in</h2><label>Authenticator code<input name="code" inputmode="numeric" required pattern="[0-9]{6}" autocomplete="one-time-code"></label><button class="primary">Verify</button><button type="button">Sign out</button><p role="status"></p></form>';
      gateHost.querySelector('button[type=button]').onclick=async()=>{await client.auth.signOut({scope:'local'});location.reload()};
      gateHost.querySelector('form').onsubmit=async e=>{
        e.preventDefault();
        const {error}=await client.auth.mfa.challengeAndVerify({factorId:factor.id,code:e.target.elements.code.value});
        if(error)gateHost.querySelector('p').textContent='Check your code and retry.';else location.reload();
      };return;
    }
    client.rpc('ariba_is_owner').then(({data})=>{
      document.querySelector('#owner-console-link').hidden=data!==true;
    }).catch(()=>{});
  watchIdle(client,user.id);
    window.deskSession={client,id:user.id};
    if(!pending.isConnected)gateHost.replaceChildren(pending);
    const storage=await accountStorage(client,user.id);
    identity.textContent=user.email||'Signed in';
    exit.textContent='Sign out';
    exit.onclick=async ()=>{
      const {error:logoutError}=await client.auth.signOut({scope:'local'});
      if (logoutError) { window.alert('Could not sign out. Please try again.'); return; }
      location.replace(location.pathname);
    };
    const evidence=accountEvidence(client,user.id);
    window.readIssueSource=async (room,id)=>{
      const {data,error}=await client.rpc('ariba_chat_read',{room,before_id:String(BigInt(id)+1n)});
      if(error) throw error;
      return data.messages.find(message=>message.id===id);
    };
    await loadTracker(storage,evidence);
    recordReady(client,'Workspace',startup);
    document.querySelector('#community-feed-link').hidden=false;
    document.querySelector('#group-chat-link').hidden=false;
    window.updateWorkspaceCopy?.();
    const stopPresence=trackPresence(client);
    let checkedAt=Date.now();
    const heartbeat=async()=>{
      if(document.hidden||Date.now()-checkedAt<60000) return;
      checkedAt=Date.now();
      const result=await client.rpc('ariba_workspace_seen').catch(()=>null);
      if(result && (result.data===false||result.error?.code==='PGRST301')) {
        await client.auth.signOut({scope:'local'});
        location.replace(location.pathname);
      }
    };
    window.setInterval(heartbeat,5*60*1000);
    document.addEventListener('visibilitychange',heartbeat);
    evidence.flushCleanup().catch(()=>window.dispatchEvent(new Event('cleanup-pending')));
    client.auth.onAuthStateChange((event,nextSession)=>{
      if(event==='SIGNED_OUT'||(nextSession?.user.id&&nextSession.user.id!==user.id)) {
        try{localStorage.removeItem('desk-has-session')}catch{}
        stopPresence();
        location.replace(location.pathname);
      }
    });
  }
  const {data,error}=await client.auth.getSession();
  if (data.session&&!error) {
    await openAccount(data.session);
    return;
  }
  try{localStorage.removeItem('desk-has-session')}catch{}
  // Match the existing email recovery callback without replacing the sign-in PKCE verifier.
  let mailClient;
  gateHost.replaceChildren(showAccountGate(client,{
    expired,
    requestReset:email=>{
      mailClient??=createClient(supabaseUrl,supabaseKey,{auth:{
        storageKey:'desk-reset-request',flowType:'implicit',persistSession:false,
        detectSessionInUrl:false,autoRefreshToken:false
      }});
      return mailClient.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/'});
    },
    onAuthenticated:async session=>{
      try{localStorage.setItem('desk:last-active:'+session.user.id,String(Date.now()))}catch{}
      try{await openAccount(session)}catch(e){if(pending.isConnected)showFailure('Could not load your projects. Reload to retry.');throw e}
    },
    onLocalBackup:()=>{location.href='?workspace=browser';}
  }));
  window.updateWorkspaceCopy?.();
}
start().catch(()=>showFailure('The account workspace could not load. Reload to try again.'));
