import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm';
import { supabaseUrl, supabaseKey } from '/account/config.js';
import { trackPresence } from '/account/presence.js';

const client=createClient(supabaseUrl,supabaseKey,{auth:{flowType:'pkce'}});
const bucket=client.storage.from('ariba-chat-files');
const q=selector=>document.querySelector(selector);
const status=q('#status'), messages=q('#messages'), memberNotice=q('#member-notice');
const time=new Intl.DateTimeFormat(undefined,{dateStyle:'short',timeStyle:'short'});
const fileTypes={
 png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', gif:'image/gif',
 pdf:'application/pdf', txt:'text/plain', csv:'text/csv', zip:'application/zip',
 doc:'application/msword', xls:'application/vnd.ms-excel', ppt:'application/vnd.ms-powerpoint',
 docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};
let room, roomSignature, memberSignature, openRevision=0, lastTyping=0;
let shown=new Map(), fileDraft, sendDraft, memberRows=[], refreshing=false, sending=false;
const composer=q('#message'), attachmentInput=q('#file');
const sharedPanel=q('#shared-panel'), sharedSearch=q('#shared-search'), sharedStatus=q('#shared-status');
const sharedList=q('#shared-list'), sharedMore=q('#shared-more');
const emojiPicker=q('#emoji-picker'), emojiToggle=q('#emoji-toggle');
const preview=q('#image-preview'), previewImage=q('#preview-image');
const sharedFilters=[...sharedPanel.querySelectorAll('[data-kind]')];
let sharedKind='all', sharedCursor, sharedRevision=0, sharedTimer;

function setEmojiPicker(open) {
 emojiPicker.hidden=!open;
 emojiToggle.setAttribute('aria-expanded',String(open));
 if(open)emojiPicker.firstElementChild.focus();
}
for(const [emoji,name] of [
 ['😀','Grinning face'],['😄','Smiling face'],['😂','Laughing face'],['🙂','Slight smile'],
 ['😊','Happy face'],['🤔','Thinking face'],['😅','Relieved smile'],['🙌','Celebration'],
 ['👍','Thumbs up'],['👎','Thumbs down'],['👏','Clapping'],['🙏','Thanks'],
 ['❤️','Heart'],['🎉','Party popper'],['🚀','Rocket'],['✅','Check mark'],
 ['⚠️','Warning'],['❌','Cross mark'],['👀','Eyes'],['💡','Light bulb'],
 ['🔧','Wrench'],['📎','Paperclip'],['📌','Pushpin'],['🔥','Fire']
]) {
 const choice=el('button',emoji);
 choice.type='button';choice.title=name;choice.setAttribute('aria-label',name);
 choice.onclick=()=>{
  const {selectionStart:start,selectionEnd:end,value}=composer;
  if(value.length-end+start+emoji.length<=composer.maxLength) {
   composer.setRangeText(emoji,start,end,'end');
   composer.dispatchEvent(new Event('input',{bubbles:true}));
  }
  setEmojiPicker(false);composer.focus();
 };
 emojiPicker.append(choice);
}
emojiToggle.onclick=()=>setEmojiPicker(emojiPicker.hidden);
document.addEventListener('pointerdown',event=>{
 if(!emojiPicker.hidden&&!emojiPicker.contains(event.target)&&!emojiToggle.contains(event.target))setEmojiPicker(false);
});
emojiPicker.addEventListener('keydown',event=>{
 if(event.key==='Escape'){setEmojiPicker(false);emojiToggle.focus();}
});

function showView(shared) {
 q('#chat-panel').hidden=shared;sharedPanel.hidden=!shared;
 q('#chat-view').setAttribute('aria-pressed',String(!shared));
 q('#shared-view').setAttribute('aria-pressed',String(shared));
 setEmojiPicker(false);clearTimeout(sharedTimer);sharedRevision++;
 if(shared)void loadShared();
}
q('#chat-view').onclick=()=>showView(false);
q('#shared-view').onclick=()=>showView(true);

async function loadShared(append=false) {
 if(!room||sharedPanel.hidden)return;
 const revision=++sharedRevision, selected=room.id;
 if(!append) {
  sharedList.replaceChildren();sharedMore.hidden=true;
  sharedStatus.textContent='Loading shared files…';
 }
 try {
  const rows=result(await client.rpc('ariba_chat_shared',{
   room:selected,before_id:append?sharedCursor:null,keyword:sharedSearch.value,kind:sharedKind
  }));
  if(revision!==sharedRevision||selected!==room?.id)return;
  const page=rows.slice(0,40);
  sharedCursor=page.at(-1)?.id;
  for(const file of page) {
   const row=el('li',undefined,'shared-file');
   const badge=el('span',(file.filename?.split('.').at(-1)||'File').slice(0,5).toUpperCase(),'shared-file-icon');
   badge.setAttribute('aria-hidden','true');
   const info=el('div',undefined,'shared-file-info');
   const date=el('time',time.format(new Date(file.created_at)));date.dateTime=file.created_at;
   const meta=el('p', (file.mine?'You':file.name)+' · ');
   meta.append(date);
   info.append(el('strong',file.filename||'Attachment'),meta);
   const download=btn('↓ Download',()=>downloadFile(file),sharedStatus);
   download.setAttribute('aria-label','Download '+(file.filename||'attachment'));
   row.append(badge,info);
   if(/[.](png|jpe?g|gif|webp)$/i.test(file.filename||'')) {
    row.append(btn('Preview',async()=>{
     const revision=openRevision;
     const blob=result(await bucket.download(file.attachment));
     if(revision!==openRevision||sharedPanel.hidden)return;
     q('#preview-title').textContent=file.filename;
     previewImage.alt=file.filename;
     if(previewImage.src.startsWith('blob:'))URL.revokeObjectURL(previewImage.src);
     previewImage.src=URL.createObjectURL(blob);
     if(!preview.open)preview.showModal();
    },sharedStatus));
   }
   row.append(download);sharedList.append(row);
  }
  sharedMore.hidden=rows.length<=40;
  sharedStatus.textContent=sharedList.childElementCount?'':'No shared files match this view.';
 } catch(error) {
  if(revision===sharedRevision&&selected===room?.id)sharedStatus.textContent=error.message||'Shared files could not load.';
 }
}
preview.addEventListener('close',()=>{
 if(previewImage.src.startsWith('blob:'))URL.revokeObjectURL(previewImage.src);
 previewImage.removeAttribute('src');
});
sharedMore.onclick=event=>run(event.currentTarget,()=>loadShared(true),sharedStatus);
sharedSearch.oninput=()=>{
 sharedRevision++;clearTimeout(sharedTimer);
 sharedMore.hidden=true;
 sharedTimer=setTimeout(()=>void loadShared(),250);
};
for(const filter of sharedFilters)filter.onclick=()=>{
 sharedKind=filter.dataset.kind;
 for(const choice of sharedFilters)choice.setAttribute('aria-pressed',String(choice===filter));
 clearTimeout(sharedTimer);void loadShared();
};

function el(tag,text,className) {
 const e=document.createElement(tag);
 if(text!==undefined)e.textContent=text;
 if(className)e.className=className;
 return e;
}
function btn(text,action,errorHost=status) {
 const b=el('button',text);b.type='button';
 b.onclick=()=>run(b,action,errorHost);
 return b;
}
async function run(control,action,errorHost=status) {
 control.disabled=true;errorHost.textContent='';
 try { await action(); }
 catch(error) { errorHost.textContent=error.message||'Something went wrong. Try again.'; }
 finally {control.disabled=false;}
}
function result({data,error}) {
 if(error) throw error;
 return data;
}
async function read(roomId=null,before=null) {
 return result(await client.rpc('ariba_chat_read',{room:roomId,before_id:before}));
}
async function write(operation,params={}) {
 return result(await client.rpc('ariba_chat_write',{operation,params}));
}
function avatar(title) {
 const letter=Array.from(title.trim())[0]?.toUpperCase()||'G';
 const item=el('span',letter,'avatar');item.setAttribute('aria-hidden','true');
 return item;
}
async function showGroups() {
 const groups=await read();
 const signature=JSON.stringify(groups.map(({id,name,accepted,owned})=>[id,name,accepted,owned]));
 if(signature===roomSignature) return;
 roomSignature=signature;
 const list=q('#room-list');
 list.replaceChildren();
 for(const group of groups) {
  if(group.accepted) {
   const b=btn('',()=>openRoom(group));
   b.className='group-row';b.dataset.group=group.id;
   b.setAttribute('aria-current',String(group.id===room?.id));
   b.append(avatar(group.name),el('span',group.name));
   list.append(b);
  } else {
   const invite=el('div',undefined,'invite-card');
   const actions=el('div',undefined,'dialog-actions');
   actions.append(btn('Decline',async()=>{await write('decline',{room:group.id});await showGroups();}),
    btn('Join',async()=>{await write('join',{room:group.id});await showGroups();await openRoom({...group,accepted:true});}));
   invite.append(el('strong',group.name),el('p','Group invitation'),actions);
   list.append(invite);
  }
 }
 if(!groups.length) list.append(el('p','Your groups and invitations will appear here.'));
}
function clearAttachment() {
 fileDraft=null;sendDraft=null;
 attachmentInput.value='';
 q('#attachment').textContent='';
 q('#clear-file').hidden=true;
}
function closeRoom() {
 openRevision++;
 room=null;lastTyping=0;showView(false);sharedList.replaceChildren();
 q('#conversation').hidden=true;q('#no-room').hidden=false;q('#chat').classList.remove('open');
 q('#members-dialog').close();
 if(preview.open)preview.close();
 q('#room-list [aria-current=true]')?.setAttribute('aria-current','false');
}
async function openRoom(group) {
 if(sending) return;
 openRevision++;
 room=group;
 showView(false);sharedList.replaceChildren();sharedSearch.value='';sharedKind='all';
 for(const choice of sharedFilters)choice.setAttribute('aria-pressed',String(choice.dataset.kind==='all'));
 shown=new Map();memberSignature=undefined;memberRows=[];lastTyping=0;sendDraft=null;
 messages.replaceChildren();
 composer.value='';clearAttachment();
 q('#typing').textContent='';q('#member-status').textContent='Loading group…';
 q('#older').hidden=true;
 q('#room-name').textContent=group.name;
 q('#conversation').hidden=false;q('#no-room').hidden=true;q('#chat').classList.add('open');
 for(const choice of q('#room-list').querySelectorAll('[data-group]'))choice.setAttribute('aria-current',String(choice.dataset.group===group.id));
 await refreshRoom(true);
}
function messageNode(message) {
 const wrapper=el('article',undefined,'bubble'+(message.mine?' mine':''));
 const header=el('header');
 const date=el('time',time.format(new Date(message.created_at)));date.dateTime=message.created_at;
 header.append(el('strong',message.mine?'You':message.name),date);
 wrapper.append(header);
 if(message.body) wrapper.append(el('p',message.body));
 if(message.attachment) wrapper.append(btn('↓ '+(message.filename||'Download file'),()=>downloadFile(message)));
 return wrapper;
}
async function downloadFile(file) {
 const blob=result(await bucket.download(file.attachment));
 const url=URL.createObjectURL(blob), a=el('a');
 a.href=url;a.download=file.filename||'attachment';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function showMembers() {
 const signature=JSON.stringify(memberRows.map(m=>[m.id,m.online,m.name]));
 if(signature===memberSignature) return;
 memberSignature=signature;
 const list=q('#members');
 list.replaceChildren(...memberRows.map(member=>{
  const line=el('li');
  line.append(el('span',member.name+(member.mine?' (you)':'')+(member.owner?' · Owner':'')+(member.online?' · Online':'')));
  if(room?.owned&&!member.owner) line.append(btn('Remove',async()=>{
   if(!confirm('Remove this member from the group?')) return;
   await write('remove',{room:room.id,member:member.id});
   await refreshRoom();
  },memberNotice));
  return line;
 }));
}
async function refreshRoom(initial=false,before=null) {
 if(!room) return;
 const revision=openRevision;
 const data=await read(room.id,before);
 if(revision!==openRevision||!room) return;
 memberRows=data.members;
 const online=memberRows.filter(m=>m.online).length;
 q('#member-status').textContent=memberRows.length+' members · '+online+' online';
 const typing=memberRows.filter(m=>m.typing).map(m=>m.name);
 const copy=typing.length>2?typing.length+' people are typing…':typing.length===2?typing.join(' and ')+' are typing…':typing.length===1?typing[0]+' is typing…':'';
 if(q('#typing').textContent!==copy)q('#typing').textContent=copy;
 if(q('#members-dialog').open) showMembers();
 const unseen=data.messages.filter(message=>!shown.has(message.id));
 const bottom=messages.scrollHeight-messages.scrollTop-messages.clientHeight<70;
 if(unseen.length) {
  const oldHeight=messages.scrollHeight;
  if(before) messages.prepend(...unseen.map(messageNode));
  else messages.append(...unseen.map(messageNode));
  for(const message of unseen) shown.set(message.id,message);
  if(before) messages.scrollTop+=messages.scrollHeight-oldHeight;
  else if(initial||bottom)messages.scrollTop=messages.scrollHeight;
 }
 if(initial||before) q('#older').hidden=data.messages.length<50;
 if(data.messages.length&& !before && shown.size===data.messages.length && data.messages.length===50)q('#older').hidden=false;
}
q('#older').onclick=event=>run(event.currentTarget,async()=>{
 const earliest=[...shown.keys()].reduce((a,b)=>BigInt(a)<BigInt(b)?a:b);
 await refreshRoom(false,earliest);
});
q('#close-room').onclick=()=>{if(!sending)closeRoom();};
q('#new-group').onclick=()=>q('#create-dialog').showModal();
q('#create-group').onsubmit=event=>{
 event.preventDefault();
 const name=event.target.elements.name.value.trim();
 run(event.submitter,async()=>{
  if(!name)throw Error('Enter a group name.');
  const created=await write('create',{name});
  q('#create-dialog').close();event.target.reset();
  await showGroups();
  await openRoom({id:created.room,name,accepted:true,owned:true});
 },event.target.querySelector('[role=status]'));
};
q('#group-details').onclick=()=>{
 if(!room)return;
 q('#members-dialog').showModal();
 q('#invite-form').hidden=!room.owned;q('#leave').hidden=room.owned;
 q('#invite-form').reset();q('#invite-results').replaceChildren();memberNotice.textContent='';
 memberSignature=undefined;showMembers();
};
q('#invite-form').onsubmit=event=>{
 event.preventDefault();
 const selected=room.id;
 run(event.submitter,async()=>{
  const names=await write('search',{room:selected,name:event.target.elements.name.value});
  const output=q('#invite-results');output.replaceChildren();
  if(!names.length) output.append(el('p','No matching eligible member.'));
  for(const user of names) {
   const row=el('div');
   row.append(el('span',user.name),btn('Invite',async()=>{
    await write('invite',{room:selected,member:user.id});
    row.remove();memberNotice.textContent='Invitation sent in Group Chat.';
   },memberNotice));
   output.append(row);
  }
 },memberNotice);
};
q('#leave').onclick=event=>run(event.currentTarget,async()=>{
 if(!confirm('Leave this group? You will need a new invitation to reopen it.'))return;
 await write('leave',{room:room.id});closeRoom();await showGroups();
},memberNotice);
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>q('#'+b.dataset.close).close();

q('#attach').onclick=()=>attachmentInput.click();
q('#clear-file').onclick=clearAttachment;
attachmentInput.onchange=()=>{
 const file=attachmentInput.files[0];if(!file)return;
 const type=fileTypes[file.name.split('.').at(-1).toLowerCase()];
 if(!type||file.size>10*1024*1024||file.name.length>180||!file.size){
  status.textContent='Choose a supported document, image, or ZIP up to 10 MB.';
  attachmentInput.value='';return;
 }
 fileDraft={file,type};sendDraft=null;
 q('#attachment').textContent=file.name;q('#clear-file').hidden=false;status.textContent='';
};
composer.oninput=()=>{
 if(!room||!composer.value.trim()||Date.now()-lastTyping<2500)return;
 lastTyping=Date.now();
 write('typing',{room:room.id}).catch(()=>{});
};
q('#send').onsubmit=event=>{
 event.preventDefault();
 if(!room||sending)return;
 const currentRoom=room.id, body=composer.value.trim(), selected=fileDraft;
 if(!body&&!selected)return;
 if(!sendDraft||sendDraft.body!==body||sendDraft.file!==selected) {
  sendDraft={id:crypto.randomUUID(),body,file:selected,path:sendDraft?.file===selected?sendDraft.path:undefined};
 }
 const draft=sendDraft;
 run(event.submitter,async()=>{
  sending=true;setEmojiPicker(false);
  for(const control of [composer,emojiToggle,q('#attach'),q('#clear-file')])control.disabled=true;
  try {
   if(selected&&!draft.path) {
    const prepared=await write('prepare_file',{room:currentRoom,name:selected.file.name});
    try {result(await bucket.upload(prepared.path,selected.file,{contentType:selected.type,upsert:false}));}
    catch(error) {await bucket.remove([prepared.path]).catch(()=>{});throw error;}
    draft.path=prepared.path;
   }
   await write('send',{room:currentRoom,body,attachment:draft.path,request_id:draft.id});
   composer.value='';clearAttachment();
   await refreshRoom();
   messages.scrollTop=messages.scrollHeight;
  } finally {
   sending=false;
   for(const control of [composer,emojiToggle,q('#attach'),q('#clear-file')])control.disabled=false;
  }
 });
};
async function pulse() {
 if(document.hidden||refreshing)return;
 refreshing=true;
 try {await showGroups();await refreshRoom();}
 catch(error){
  if(error.code==='42501'&&room){closeRoom();status.textContent='You no longer have access to this group.';}
  else if(!room) status.textContent=error.message||'Group Chat is unavailable.';
 } finally {refreshing=false;}
}
async function start() {
 const {data,error}=await client.auth.getUser();
 if(error||!data.user) {status.textContent='';q('#signed-out').hidden=false;return;}
 await showGroups();q('#chat').hidden=false;status.textContent='';
 const stopPresence=trackPresence(client);
 const timer=setInterval(()=>void pulse(),3000);
 document.addEventListener('visibilitychange',pulse);
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(session?.user.id&&session.user.id!==data.user.id)){
   clearInterval(timer);stopPresence();location.reload();
  }
 });
}
start().catch(error=>{status.textContent=error.message||'Group Chat could not load.';});
