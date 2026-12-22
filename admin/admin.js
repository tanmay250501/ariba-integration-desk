import {watchIdle} from '/account/idle.js';
import { trackPresence } from '/account/presence.js';
import { createClient } from '/vendor/supabase-js@2.89.0/client.js';
import { supabaseUrl, supabaseKey } from '/account/config.js';
import { readCopy } from '/account/copy.js';

const client = createClient(supabaseUrl, supabaseKey, {auth:{flowType:'pkce'}});
const q = selector => document.querySelector(selector);
const status = q('#status');
const dashboard = q('#console');
const verify = q('#verify');
const confirmation = q('#confirm');
const timestamp = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
const dayTime = value => value ? timestamp.format(new Date(value)) : '—';
let factorId, current, account, pendingAction, preview, expiry, stopPresence;
let healthTimer, healthInFlight=false, healthRevision=0;
let search = '', offset = 0, rows = 0, images = 0;

function el(tag,text) {
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  return node;
}
function button(label,callback,danger=false) {
  const node=el('button',label);
  node.type='button';
  if(danger) node.className='danger';
  node.addEventListener('click',()=>run(node,callback));
  return node;
}
function unwrap(result) {
  if(result.error) throw result.error;
  return result.data;
}
function clearPreview() {
  q('#preview').replaceChildren();
  if(preview) URL.revokeObjectURL(preview);
  preview=null;
}
function closeAccount() {
  account=null;
  clearPreview();
  q('#detail').hidden=true;
  for(const selector of ['#logins','#collections','#attachments','#payload','#account-actions']) q(selector).replaceChildren();
}
function lockConsole(message) {
  clearTimeout(expiry);
  clearInterval(healthTimer);
  healthRevision++;
  q('#health-metrics').replaceChildren();
  q('#health-timings').replaceChildren();
  q('#health-status').textContent='Waiting for the first check…';
  stopPresence?.();
  q('#admin-online').textContent='—';
  current=null;
  dashboard.hidden=true;
  verify.hidden=false;
  closeAccount();
  if(confirmation.open) confirmation.close();
  for(const selector of ['#metrics','#chart','#storage-chart','#users','#paging','#audit']) q(selector).replaceChildren();
  status.textContent=message;
}
async function api(action,params={}) {
  const {session}=unwrap(await client.auth.getSession());
  if(!session) throw Error('Sign in again to use the owner console.');
  const response=await fetch(supabaseUrl+'/functions/v1/ariba-admin',{
    method:'POST',
    headers:{Authorization:'Bearer '+session.access_token,apikey:supabaseKey,'Content-Type':'application/json'},
    body:JSON.stringify({action,...params}),
    cache:'no-store'
  });
  if(response.status===403) {
    lockConsole('Verify with your authenticator to continue.');
    throw Error('Owner verification required.');
  }
  if(!response.ok) {
    const problem=await response.json().catch(()=>null);
    throw Error(problem?.error||'Request failed. Try again.');
  }
  return action==='image' ? response.blob() : response.json();
}
async function run(control,callback,errorHost=status) {
  control.disabled=true;
  errorHost.textContent='';
  try { await callback(); }
  catch(error) { if(error.message!=='Owner verification required.') errorHost.textContent=error.message||'Request failed.'; }
  finally { control.disabled=false; }
}
function size(value) {
  if(!value) return '0 B';
  const unit=Math.min(4,Math.floor(Math.log(value)/Math.log(1024)));
  return new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(value/1024**unit)+' '+['B','KB','MB','GB','TB'][unit];
}
function list(host,values,empty) {
  host.replaceChildren(...(values.length?values.map(value=>el('li',value)):[el('li',empty)]));
}
function pager(host,previous,next) {
  host.replaceChildren();
  if(previous) host.append(button('Previous',previous));
  if(next) host.append(button('Next',next));
}
function storageChart(users) {
  const host=q('#storage-chart');
  const total=user=>Number(user.database_bytes)+Number(user.attachment_bytes);
  const largest=[...users].filter(user=>total(user)>0).sort((a,b)=>total(b)-total(a)).slice(0,8);
  if(!largest.length) {
    host.replaceChildren(el('p','No workspace storage recorded for these accounts.'));
    return;
  }
  const maximum=total(largest[0]);
  host.replaceChildren(...largest.map(user=>{
    const row=el('div'), bar=el('span');
    bar.className='storage-meter';
    bar.setAttribute('aria-hidden','true');
    for(const [key,className] of [['database_bytes','database'],['attachment_bytes','attachment']]) {
      const part=el('i');
      part.className=className;
      part.style.width=(100*Number(user[key])/maximum)+'%';
      bar.append(part);
    }
    row.append(el('span',user.email||user.id),bar,el('strong',size(total(user))));
    return row;
  }));
}
async function loadOverview() {
  const data=await api('overview',{search,offset});
  if(!current) return;
  q('#metrics').replaceChildren(...[['Registered accounts',data.total,'All current accounts'],['Recently active',data.active,'Workspace activity in the last 10 minutes'],['Locked accounts',data.locked,'Accounts with restricted access']].map(([label,count,description])=>{
    const metric=el('div');
    metric.className='metric';
    metric.append(el('span',label),el('strong',count),el('small',description));
    return metric;
  }));
  const counts=data.activity.map(day=>day.count);
  const maximum=Math.max(1,...counts);
  const peak=Math.max(0,...counts);
  const today=counts.at(-1)??0;
  q('#activity-summary').textContent=today+' active today · '+peak+' on the busiest day';
  q('#account-results').textContent=data.matching?('Showing '+(offset+1)+'–'+(offset+data.users.length)+' of '+data.matching+' accounts'):'No matching accounts';
  q('#chart').replaceChildren(...data.activity.map(day=>{
    const column=el('div');
    const bar=el('i');
    bar.setAttribute('aria-hidden','true');
    bar.style.height=(100*day.count/maximum)+'%';
    column.append(el('strong',day.count),bar,el('time',day.day.slice(5)));
    return column;
  }));
  q('#users').replaceChildren(...data.users.map(user=>{
    const row=el('tr');
    const state=accountState(user);
    const badge=el('span',state);
    badge.className='status-tag '+state.toLowerCase().replaceAll(' ','-');
    const stateCell=el('td');
    stateCell.append(badge);
    row.append(el('td',user.email||user.id),stateCell,...[dayTime(user.created_at),dayTime(user.last_sign_in_at),dayTime(user.last_active),size(user.database_bytes),size(user.attachment_bytes)].map(text=>el('td',text)));
    const cell=el('td');
    cell.append(button('Inspect',()=>openAccount(user)));
    row.append(cell);
    labelCells(row,['Account','Status','Created','Last sign-in','Last active','Database','Attachments']);
    return row;
  }));
  if(!data.users.length) {
    const row=el('tr'), cell=el('td','No matching accounts.');
    cell.colSpan=8;
    row.append(cell);
    q('#users').append(row);
  }
  pager(q('#paging'),offset>0&&(()=>{offset-=25;return loadOverview();}),offset+25<data.matching&&(()=>{offset+=25;return loadOverview();}));
  storageChart(data.users);
  list(q('#audit'),data.audit.map(entry=>dayTime(entry.at)+' · '+entry.action.replaceAll('_',' ')+(entry.subject?' · '+entry.subject:'')),'No admin actions yet.');
}
function labelCells(row,labels) {
  labels.forEach((label,index)=>{row.cells[index].dataset.label=label;});
}
async function loadHealth() {
  if(!current||healthInFlight) return;
  const revision=healthRevision;
  const started=performance.now();
  healthInFlight=true;
  try {
    const health=unwrap(await client.rpc('ariba_site_health'));
    if(revision!==healthRevision||!current) return;
    const duration=Math.round(performance.now()-started);
    q('#health-status').textContent='Database responded · '+duration+' ms round trip · Checked '+dayTime(health.checked_at);
    const samples=health.samples||[],first=samples[0],last=samples.at(-1);
    const forecast=k=>samples.length<2?'Collecting data':(Math.max(0,(last[k]-first[k])*30/((Date.parse(last.day)-Date.parse(first.day))/86400000))/1e6).toFixed(1)+' MB';
    q('#health-metrics').replaceChildren(...[
      ['30-day database growth',forecast('db'),'Projected from owner checks'],
      ['30-day file growth',forecast('files'),samples.length+' sampled days'],
      ['Database',(health.db_bytes/1e6).toFixed(1)+' MB','Total database size'],
      ['File storage',(health.file_bytes/1e6).toFixed(1)+' MB',health.file_count+' stored objects'],
      ['New threads',health.posts_24h,'Last 24 hours'],['Replies',health.replies_24h,'Last 24 hours'],
      ['Open reports',health.open_reports,'Awaiting moderation']
    ].map(([label,value,hint])=>{
      const metric=el('div');
      metric.className='metric';
      metric.append(el('span',label),el('strong',value),el('small',hint));
      return metric;
    }));
    const timings=q('#health-timings');
    timings.replaceChildren();
    for(const name of ['Workspace','Community']) {
      const sample=health.timings.find(entry=>entry.surface===name);
      const ms=value=>value==null?'—':value+' ms';
      const row=el('tr');
      row.append(...[name,sample?.samples??0,ms(sample?.median_ready),ms(sample?.p95_ready),ms(sample?.median_ttfb)].map(value=>el('td',value)));
      labelCells(row,['Page','Samples','Median ready','95th percentile ready','Median first byte']);
      timings.append(row);
    }
  } catch {
    if(revision===healthRevision&&current) q('#health-status').textContent='Site health check unavailable. Displayed metrics may be stale.';
  } finally {healthInFlight=false;}
}
q('#refresh-health').onclick=event=>run(event.currentTarget,loadHealth);
function accountState(user) {
  return user.owner?'Owner':user.deleting?'Deletion pending':user.locked?'Locked':user.email_confirmed_at?'Verified':'Unverified';
}
async function openAccount(user) {
  closeAccount();
  account=user;
  rows=0;
  images=0;
  q('#detail-title').textContent=user.email||user.id;
  q('#account-summary').replaceChildren(...[
    ['Status',accountState(user)],['Created',dayTime(user.created_at)],['Last sign-in',dayTime(user.last_sign_in_at)],
    ['Last active',dayTime(user.last_active)],['Database',size(user.database_bytes)],['Attachments',size(user.attachment_bytes)]
  ].map(([label,value])=>{
    const entry=el('div');
    entry.append(el('dt',label),el('dd',value));
    return entry;
  }));
  const actions=q('#account-actions');
  if(!user.owner) {
    if(!user.deleting && user.email) actions.append(button('Send password reset',()=>openConfirm('reset')));
    if(!user.deleting) actions.append(button(user.locked?'Unlock account':'Lock account',()=>openConfirm(user.locked?'unlock':'lock')));
    if(user.email) actions.append(button(user.deleting?'Resume deletion':'Delete account',()=>openConfirm('delete'),true));
  }
  await loadDetail(user);
  if(account===user) q('#detail').focus();
}
async function loadDetail(user) {
  const data=await api('detail',{target:user.id,rows,images});
  if(account!==user) return;
  list(q('#logins'),data.logins.map(dayTime),'No sign-ins available in the Auth audit history.');
  const collections=q('#collections');
  collections.replaceChildren();
  for(const item of data.rows) collections.append(button(item.storage_key+' · '+size(item.bytes),()=>showPayload(user,item.storage_key,0)));
  if(!data.rows.length) collections.append(el('p','No workspace collections on this page.'));
  const rowNav=el('div');
  rowNav.className='actions';
  pager(rowNav,rows>0&&(()=>{rows-=25;return loadDetail(user);}),data.rows.length===25&&(()=>{rows+=25;return loadDetail(user);}));
  collections.append(rowNav);
  const attachments=q('#attachments');
  attachments.replaceChildren();
  for(const item of data.images) attachments.append(button(item.name,async()=>{
    const blob=await api('image',{target:user.id,id:item.id});
    if(account!==user) return;
    clearPreview();
    preview=URL.createObjectURL(blob);
    const img=el('img');
    img.src=preview;
    img.alt=item.name;
    q('#preview').append(button('Close preview',clearPreview),img);
  }));
  if(!data.images.length) attachments.append(el('p','No evidence files on this page.'));
  const imageNav=el('div');
  imageNav.className='actions';
  pager(imageNav,images>0&&(()=>{images-=25;return loadDetail(user);}),data.images.length===25&&(()=>{images+=25;return loadDetail(user);}));
  attachments.append(imageNav);
  q('#detail').hidden=false;
}
async function showPayload(user,key,start) {
  const data=await api('payload',{target:user.id,key,offset:start});
  if(account!==user) return;
  const panel=q('#payload');
  panel.replaceChildren(el('h4',key),el('pre',data===null?'Collection no longer exists.':JSON.stringify(data.items??data.value,null,2)));
  const navigation=el('div');
  navigation.className='actions';
  pager(navigation,start>0&&(()=>showPayload(user,key,start-5)),data?.total>start+5&&(()=>showPayload(user,key,start+5)));
  panel.append(navigation);
}
const actionCopy={
  lock:['Lock account','This revokes current sessions and blocks workspace access. You can unlock the account later.'],
  unlock:['Unlock account','This account can sign in again.'],
  reset:['Send password reset','Supabase will email a password reset link to this account.'],
  delete:['Delete permanently','This permanently deletes this account, its projects, tracker items, transport requests, and uploaded screenshots. This cannot be undone.']
};
function openConfirm(action) {
  pendingAction=action;
  q('#confirm-form').reset();
  q('#confirm-title').textContent=actionCopy[action][0];
  q('#confirm-info').textContent=(account.email||account.id)+' — '+actionCopy[action][1];
  q('#confirm-button').textContent=actionCopy[action][0];
  q('#confirm-button').className=action==='delete'?'danger':'';
  q('#confirm-button').disabled=action==='delete';
  q('#confirm-entry').hidden=action!=='delete';
  q('#confirm-status').textContent='';
  confirmation.showModal();
  q('#cancel').focus();
}
q('#confirm-entry input').addEventListener('input',event=>{q('#confirm-button').disabled=event.target.value!==account?.email;});
q('#cancel').onclick=()=>confirmation.close();
confirmation.addEventListener('cancel',event=>{if(q('#cancel').disabled)event.preventDefault();});
q('#confirm-form').onsubmit=event=>{
  event.preventDefault();
  const action=pendingAction;
  const target=account?.id;
  const confirm=event.target.elements.confirmation.value;
  if(!target || (action==='delete' && confirm!==account.email)) return;
  run(event.submitter,async()=>{
    q('#cancel').disabled=true;
    try {
      const result=await api(action,{target,confirm});
      confirmation.close();
      closeAccount();
      offset=0;
      await loadOverview();
      status.textContent=result.pending?'The account is locked. Use Resume deletion to finish removing its attachments.':
        {delete:'Account deleted.',reset:'Password reset email requested.',lock:'Account locked.',unlock:'Account unlocked.'}[action];
    } finally {q('#cancel').disabled=false;}
  },q('#confirm-status'));
};
q('#refresh-overview').onclick=event=>run(event.currentTarget,loadOverview);
q('#search').onsubmit=event=>{
  event.preventDefault();
  search=event.target.elements.email.value;
  offset=0;
  closeAccount();
  run(event.submitter,loadOverview);
};
q('#copy').onsubmit=event=>{
  event.preventDefault();
  run(event.submitter,async()=>{
    await api('copy',{values:Object.fromEntries(new FormData(event.target))});
    await loadOverview();
    status.textContent='Headings published.';
  });
};
q('#enroll').onclick=()=>run(q('#enroll'),async()=>{
  const factor=unwrap(await client.auth.mfa.enroll({factorType:'totp',issuer:'Ariba Integration Desk'}));
  factorId=factor.id;
  q('#setup-key').textContent=factor.totp.secret;
  q('#setup').hidden=false;
  q('#enroll').hidden=true;
  q('#mfa').hidden=false;
});
q('#mfa').onsubmit=event=>{
  event.preventDefault();
  run(event.submitter,async()=>{
    unwrap(await client.auth.mfa.challengeAndVerify({factorId,code:event.target.elements.code.value}));
    event.target.reset();
    q('#setup-key').textContent='';
    q('#setup').hidden=true;
    current=true;
    const pending=document.createElement('div');
    pending.className='sk sk-stack';pending.role='status';pending.setAttribute('aria-label','Loading account activity');
    pending.innerHTML='<div class="sk-metrics"><div class="sk-tile sk-lines"><i class="mid"></i><i class="short"></i><i class="graph"></i></div><div class="sk-tile sk-lines"><i class="mid"></i><i class="short"></i><i class="graph"></i></div><div class="sk-tile sk-lines"><i class="mid"></i><i class="short"></i><i class="graph"></i></div><div class="sk-tile sk-lines"><i class="mid"></i><i class="short"></i><i class="graph"></i></div></div><div class="sk-tile sk-stack"><i class="short"></i><div class="sk-chart"><i class=""></i><i class=""></i><i class=""></i><i class=""></i><i class=""></i><i class=""></i><i class=""></i><i class=""></i><i class=""></i><i class=""></i><i class=""></i><i class=""></i></div></div><div class="sk-tile"><div class="sk-row"><i class="face"></i><div class="sk-lines"><i class="mid"></i><i class="short"></i></div></div><div class="sk-row"><i class="face"></i><div class="sk-lines"><i class="mid"></i><i class="short"></i></div></div><div class="sk-row"><i class="face"></i><div class="sk-lines"><i class="mid"></i><i class="short"></i></div></div></div>';
    verify.after(pending);verify.hidden=true;
    let copy;
    try{[,copy]=await Promise.all([loadOverview(),readCopy(client)])}
    catch(error){verify.hidden=false;throw error}
    finally{pending.remove()}
    if(!current)return;
    for(const [key,value] of Object.entries(copy)) if(q('#copy').elements.namedItem(key)) q('#copy').elements.namedItem(key).value=value;
    verify.hidden=true;
    dashboard.hidden=false;
    clearInterval(healthTimer);
    void loadHealth();
    healthTimer=setInterval(()=>{if(!document.hidden) void loadHealth();},30000);
    stopPresence?.();
    stopPresence=trackPresence(client,count=>{q('#admin-online').textContent=count??'—';});
    clearTimeout(expiry);
    expiry=setTimeout(()=>lockConsole('Admin access expired. Verify again to continue.'),14*60*1000);
  });
};
async function start() {
  const {session}=unwrap(await client.auth.getSession());
  if(!session || !unwrap(await client.rpc('ariba_is_owner'))) throw Error('Sign in to the workspace with the owner account to open this console.');
  watchIdle(client,session.user.id);
  const factors=unwrap(await client.auth.mfa.listFactors());
  factorId=factors.totp.find(factor=>factor.status==='verified')?.id;
  verify.hidden=false;
  q('#enroll').hidden=Boolean(factorId);
  q('#mfa').hidden=!factorId;
  status.textContent=factorId?'Use a fresh code from your authenticator.':'Set up an authenticator to protect owner access.';
  client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')location.replace('/');});
}
start().catch(error=>{status.textContent=error.message;}).finally(()=>document.querySelector('[data-boot]')?.remove());
