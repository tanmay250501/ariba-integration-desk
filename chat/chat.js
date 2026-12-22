import {watchIdle} from '/account/idle.js';
import { reviewDraft, checkHeader } from '/guard.js';
import { createClient } from '/vendor/supabase-js@2.89.0/client.js';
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
const reactionOptions=[['👍','Like'],['❤️','Love'],['😂','Laugh'],['🎉','Celebrate'],['👀','Looking'],['✅','Done']];
let userId, replyDraft, mentionDraft=new Map(), mentionMatch, lastSeen, seenPending;
let groupsById=new Map();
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
emojiToggle.onclick=()=>{closeMentions();setEmojiPicker(emojiPicker.hidden);};
document.addEventListener('pointerdown',event=>{
 if(!emojiPicker.hidden&&!emojiPicker.contains(event.target)&&!emojiToggle.contains(event.target))setEmojiPicker(false);
});
emojiPicker.addEventListener('keydown',event=>{
 if(event.key==='Escape'){setEmojiPicker(false);emojiToggle.focus();}
});

function showView(shared) {
 closeMessagePopover();
 q('#chat-panel').hidden=shared;sharedPanel.hidden=!shared;
 q('#chat-view').setAttribute('aria-pressed',String(!shared));
 q('#shared-view').setAttribute('aria-pressed',String(shared));
 setEmojiPicker(false);clearTimeout(sharedTimer);sharedRevision++;
 closeMentions();
 if(shared){stopTyping();void loadShared();}
}
q('#chat-view').onclick=()=>showView(false);
q('#shared-view').onclick=()=>showView(true);

async function loadShared(append=false) {
 if(!room||sharedPanel.hidden)return;
 const revision=++sharedRevision, selected=room.id;
 if(!append) {
  sharedList.replaceChildren();sharedMore.hidden=true;
  sharedStatus.textContent='';
  const placeholders=el('li',undefined,'sk');
  placeholders.setAttribute('aria-label','Loading shared files');placeholders.role='status';
  placeholders.innerHTML='<div class="sk-row"><i class="face"></i><div class="sk-lines"><i class="mid"></i><i class="short"></i></div></div>'.repeat(4);
  sharedList.append(placeholders);
 }
 try {
  const rows=result(await client.rpc('ariba_chat_shared',{
   room:selected,before_id:append?sharedCursor:null,keyword:sharedSearch.value,kind:sharedKind
  }));
  if(revision!==sharedRevision||selected!==room?.id)return;
  sharedList.querySelector('.sk')?.remove();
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
  if(revision===sharedRevision)sharedList.querySelector('.sk')?.remove();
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

const mentionPicker=q('#mention-picker'), mentionToggle=q('#mention-toggle');
function closeMentions() {
 mentionPicker.hidden=true;mentionMatch=null;
 mentionToggle.setAttribute('aria-expanded','false');
}
function showMentions() {
 const end=composer.selectionStart;
 const match=composer.value.slice(0,end).match(/(?:^|\s)@([^@\n]{0,80})$/u);
 if(!match||composer.selectionStart!==composer.selectionEnd){closeMentions();return;}
 const people=memberRows.filter(person=>!person.mine&&person.name.toLowerCase().includes(match[1].toLowerCase())).slice(0,8);
 if(!people.length){closeMentions();return;}
 mentionMatch={start:end-match[1].length-1,end};
 mentionPicker.replaceChildren(...people.map(person=>{
  const choice=el('button',person.name);choice.type='button';
  choice.onpointerdown=event=>event.preventDefault();
  choice.onclick=()=>{
   if(!mentionMatch)return;
   const label='@'+person.name, {start,end}=mentionMatch;
   if(composer.value.length-end+start+label.length+1>composer.maxLength)return;
   composer.setRangeText(label+' ',start,end,'end');
   mentionDraft.set(label,{id:person.id,label});
   closeMentions();composer.focus();
   composer.dispatchEvent(new Event('input',{bubbles:true}));
  };
  return choice;
 }));
 mentionPicker.hidden=false;mentionToggle.setAttribute('aria-expanded','true');
}
mentionToggle.onclick=()=>{
 if(!mentionPicker.hidden){closeMentions();return;}
 setEmojiPicker(false);
 const start=composer.selectionStart,end=composer.selectionEnd;
 const prefix=start>0&&!/\s/u.test(composer.value[start-1])?' @':'@';
 if(composer.value.length-end+start+prefix.length>composer.maxLength)return;
 composer.setRangeText(prefix,start,end,'end');composer.focus();showMentions();
};
composer.addEventListener('keydown',event=>{
 if(mentionPicker.hidden)return;
 if(event.key==='Escape'){event.preventDefault();closeMentions();}
 if(event.key==='ArrowDown'){event.preventDefault();mentionPicker.firstElementChild?.focus();}
});
mentionPicker.addEventListener('keydown',event=>{
 if(event.key==='Escape'){closeMentions();composer.focus();}
 if(event.key==='ArrowDown'||event.key==='ArrowUp') {
  event.preventDefault();
  const next=event.key==='ArrowDown'?event.target.nextElementSibling:event.target.previousElementSibling;
  (next||composer).focus();
 }
});
document.addEventListener('pointerdown',event=>{
 if(!mentionPicker.contains(event.target)&&!mentionToggle.contains(event.target)&&event.target!==composer)closeMentions();
});
function setReply(message) {
 replyDraft=message;sendDraft=null;
 q('#reply-draft').hidden=!message;
 q('#reply-copy').textContent=message?'Replying to '+(message.mine?'you':message.name)+' · '+(message.body||message.filename||'Attachment').slice(0,100):'';
}
q('#cancel-reply').onclick=()=>{setReply(null);composer.focus();};
function appendTaggedText(parent,body,tags) {
 let rest=body;
 while(rest) {
  const hit=tags.map(tag=>({tag,index:rest.indexOf(tag.label)})).filter(hit=>hit.index>=0)
   .sort((a,b)=>a.index-b.index||b.tag.label.length-a.tag.label.length)[0];
  if(!hit){parent.append(rest);break;}
  parent.append(rest.slice(0,hit.index),el('span',hit.tag.label,hit.tag.id===userId?'mention mention-me':'mention'));
  rest=rest.slice(hit.index+hit.tag.label.length);
 }
}
async function openOriginal(id) {
 const existing=messages.querySelector('[data-message-id="'+id+'"]');
 if(existing){
  existing.scrollIntoView({block:'nearest'});existing.focus({preventScroll:true});return;
 }
 const revision=openRevision;
 const data=await read(room.id,(BigInt(id)+1n).toString());
 if(revision!==openRevision)return;
 const original=data.messages.find(item=>item.id===id);
 if(!original)throw Error('The original message is no longer available.');
 const content=q('#original-content'), body=el('p');
 appendTaggedText(body,original.body||'',original.mentions||[]);
 content.replaceChildren(el('strong',original.mine?'You':original.name),body);
 if(original.attachment)content.append(btn(original.filename||'Download attachment',()=>downloadFile(original)));
 q('#original-message').showModal();
}
function reactionButton(message,emoji,name,active,count) {
 const b=btn(emoji+(count?' '+count:''),async()=>{
  if(b.closest('#message-popover'))closeMessagePopover(true);
  if(!room)return;
  const selected=room.id, revision=openRevision;
  await write('react',{room:selected,message:message.id,emoji,active:!active});
  const data=await read(selected,(BigInt(message.id)+1n).toString());
  const current=data.messages.find(item=>item.id===message.id);
  const wrapper=shown.get(message.id);
  if(revision===openRevision&&current&&wrapper)updateReactions(wrapper,current);
 });
 b.title=name;b.setAttribute('aria-label',name+(count?', '+count+' reactions':''));b.setAttribute('aria-pressed',String(active));
 return b;
}
const messagePopover=q('#message-popover');
let popoverTrigger, noticeTimer;
function chatNotice(text) {
 const notice=q('#chat-notice');
 notice.textContent=text;
 clearTimeout(noticeTimer);
 noticeTimer=setTimeout(()=>{notice.textContent='';},3500);
}
function closeMessagePopover(restoreFocus=false) {
 if(!popoverTrigger)return;
 const trigger=popoverTrigger;
 popoverTrigger=null;
 trigger.setAttribute('aria-expanded','false');
 messagePopover.hidden=true;
 messagePopover.replaceChildren();
 if(restoreFocus&&trigger.isConnected)trigger.focus({preventScroll:true});
}
function showMessagePopover(trigger,label,choices) {
 if(popoverTrigger===trigger){closeMessagePopover(true);return;}
 closeMessagePopover();
 popoverTrigger=trigger;
 trigger.setAttribute('aria-expanded','true');
 messagePopover.setAttribute('aria-label',label);
 messagePopover.classList.toggle('reaction-popover',label==='More reactions');
 messagePopover.replaceChildren(...choices);
 messagePopover.hidden=false;
 const {right,top,bottom}=trigger.getBoundingClientRect();
 const {offsetWidth:width,offsetHeight:height}=messagePopover;
 const x=Math.max(8,Math.min(innerWidth-width-8,right-width));
 const y=bottom+height+14<=innerHeight?bottom+6:Math.max(8,top-height-6);
 messagePopover.style.left=x+'px';
 messagePopover.style.top=y+'px';
 choices[0]?.focus({preventScroll:true});
}
document.addEventListener('pointerdown',event=>{
 if(popoverTrigger&&!messagePopover.contains(event.target)&&!popoverTrigger.contains(event.target))closeMessagePopover();
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&popoverTrigger){event.preventDefault();closeMessagePopover(true);}
});
messages.addEventListener('scroll',()=>closeMessagePopover());
window.addEventListener('resize',()=>closeMessagePopover());

function replyTo(message) {
 if(!sending){setReply(message);composer.focus();}
}
const searchDialog=q('#search-dialog'), searchForm=q('#search-messages'), searchRows=q('#search-results');
const searchNotice=q('#search-notice'), searchMore=q('#search-more');
let searchKeyword,searchCursor,searchRevision=0,editDraft;
q('#message-search').onclick=()=>{
 searchRevision++;searchForm.reset();searchRows.replaceChildren();
 searchMore.hidden=true;searchNotice.textContent='';searchDialog.showModal();
};
searchDialog.addEventListener('close',()=>{searchRevision++;});
async function findMessages(append=false) {
 const revision=++searchRevision, group=room.id;
 if(!append){searchKeyword=searchForm.elements.keyword.value.trim();searchRows.replaceChildren();}
 searchMore.hidden=true;
 if(searchKeyword.length<2){searchNotice.textContent='Enter at least two characters.';return;}
 searchNotice.textContent='Searching…';
 try {
  const rows=result(await client.rpc('ariba_chat_search',{room:group,keyword:searchKeyword,before_id:append?searchCursor:null}));
  if(revision!==searchRevision||group!==room?.id||!searchDialog.open)return;
  const page=rows.slice(0,30);
  for(const row of page) {
   const entry=el('li');
   const choice=btn('',async()=>{
    searchDialog.close();showView(false);await openOriginal(row.id);
   });
   choice.append(el('strong',row.name),el('small',time.format(new Date(row.created_at))),el('span',row.excerpt));
   entry.append(choice);searchRows.append(entry);
  }
  searchCursor=page.at(-1)?.id;searchMore.hidden=rows.length<=30;
  searchNotice.textContent=searchRows.childElementCount?'':'No matching messages.';
 } catch(error) {
  if(revision===searchRevision)searchNotice.textContent=error.message||'Search is unavailable.';
 }
}
searchForm.onsubmit=event=>{event.preventDefault();void findMessages();};
searchMore.onclick=()=>void findMessages(true);

const editDialog=q('#edit-message'), editForm=q('#edit-message-form');
function editMessage(message) {
 editDraft={...message,group:room.id};
 editForm.elements.body.value=message.body;
 editForm.querySelector('[role=status]').textContent='';
 editDialog.showModal();
}
editForm.onsubmit=event=>{
 event.preventDefault();
 const draft=editDraft;
 if(!draft||draft.group!==room?.id)return;
 const notice=editForm.querySelector('[role=status]');
 const body=editForm.elements.body.value.trim();
 if(body===draft.body){editDialog.close();return;}
 if(!reviewDraft(body))return;
 if(!body&&!draft.attachment){notice.textContent='Enter a message before saving.';return;}
 run(event.submitter,async()=>{
  const edited_at=result(await client.rpc('ariba_chat_edit',{room:draft.group,target_message:draft.id,new_body:body,
   expected_body:draft.body,expected_edit:draft.edited_at||null}));
  if(room?.id!==draft.group)return;
  const updated={...draft,body,edited_at,mentions:(draft.mentions||[]).filter(tag=>body.includes(tag.label))};
  const wrapper=shown.get(draft.id);
  if(wrapper)updateMessageText(wrapper,updated);
  editDialog.close();chatNotice('Message updated.');
 },notice);
};

function openMessageActions(trigger,message) {
 const item=(icon,label,action)=>{
  const choice=btn('',async()=>{closeMessagePopover(true);await action();});
  const glyph=el('span',icon,'action-icon');glyph.setAttribute('aria-hidden','true');
  choice.append(glyph,el('span',label));return choice;
 };
 const actions=[
  item('↩','Reply in chat',()=>replyTo(message)),
  item('+','Create issue',()=>{
   const source=new URLSearchParams({group:room.id,message:message.id});
   location.assign('/#create-issue?'+source);
  }),
  item('+','Add reaction',()=>{
   const reactions=JSON.parse(trigger.closest('.bubble').dataset.reactions||'[]');
   showMessagePopover(trigger,'More reactions',reactionOptions.map(([emoji,name])=>
    reactionButton(message,emoji,name,Boolean(reactions.find(r=>r.emoji===emoji&&r.mine)))));

  }),
  item('↗','Copy message link',async()=>{
   const url=new URL(location.pathname,location.origin);
   url.hash=new URLSearchParams({group:room.id,message:message.id}).toString();
   await navigator.clipboard.writeText(url.href);chatNotice('Message link copied.');
  })
 ];
 if(message.mine)actions.push(item('✎','Edit message',()=>editMessage(message)));
 if(message.body)actions.push(item('▤','Copy message text',async()=>{
  await navigator.clipboard.writeText(message.body);chatNotice('Message text copied.');
 }));
 if(message.attachment)actions.push(item('↓','Download attachment',()=>downloadFile(message)));
 showMessagePopover(trigger,'Message actions',actions);
}
const chatIcons={
 search:'<circle cx="10.8" cy="10.8" r="5.8"/><path d="m15 15 4 4"/>',
 emoji:'<circle cx="12" cy="12" r="8"/><path d="M8.7 14.1a4 4 0 0 0 6.6 0M9.3 10h.1m5.2 0h.1"/>',
 attach:'<path d="m8 13 6.6-6.6a2.6 2.6 0 0 1 3.7 3.7l-8 8a4 4 0 0 1-5.7-5.7l8-8m-2 10 5.8-5.8"/>',
 reply:'<path d="m9 5-5 5 5 5m-5-5h9a5 5 0 0 1 5 5v3"/>',
 more:'<path d="M5 12h.2m6.7 0h.2m6.7 0h.2" stroke-width="2.7"/>'
};
function applyIcon(control,icon) {
 control.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+chatIcons[icon]+'</svg>';
}
for(const [id,icon,label] of [
 ['message-search','search','Search this conversation'],['emoji-toggle','emoji','Choose emoji'],['attach','attach','Attach file']
]) {
 const control=q('#'+id);applyIcon(control,icon);control.title=label;control.setAttribute('aria-label',label);
}

function iconButton(symbol,label) {
 const control=el('button',symbol);control.type='button';control.title=label;
 control.setAttribute('aria-label',label);
 return control;
}
function updateReactions(wrapper,message) {
 const reactions=message.reactions||[], signature=JSON.stringify(reactions);
 if(wrapper.dataset.reactions===signature)return;
 wrapper.dataset.reactions=signature;
 const host=wrapper.querySelector('.message-reactions');
 host.replaceChildren(...reactions.map(r=>reactionButton(message,r.emoji,reactionOptions.find(([emoji])=>emoji===r.emoji)?.[1]||'Reaction',r.mine,r.count)));
 const quick=wrapper.querySelector('.quick-reactions');
 const focusedIndex=[...quick.children].indexOf(document.activeElement);
 const makeChoice=([emoji,name])=>reactionButton(message,emoji,name,Boolean(reactions.find(r=>r.emoji===emoji&&r.mine)));
 quick.replaceChildren(...reactionOptions.slice(0,4).map(makeChoice));
 if(focusedIndex>=0)quick.children[focusedIndex]?.focus({preventScroll:true});
 wrapper.querySelector('.more-reactions').onclick=event=>showMessagePopover(event.currentTarget,'More reactions',reactionOptions.map(makeChoice));
}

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
 groupsById=new Map(groups.filter(group=>group.accepted).map(group=>[group.id,group]));
 const signature=JSON.stringify(groups.map(({id,name,accepted,owned,unread_mentions})=>[id,name,accepted,owned,unread_mentions]));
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
   if(group.unread_mentions)b.append(el('span','@ '+group.unread_mentions,'mention-count'));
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
 q('#jump-latest')?.remove();
 closeMessagePopover();
 for(const dialog of [searchDialog,editDialog,q('#original-message')])if(dialog.open)dialog.close();
 stopTyping();clearSignals();
 openRevision++;
 room=null;lastTyping=0;setReply(null);closeMentions();mentionDraft.clear();showView(false);sharedList.replaceChildren();
 q('#conversation').hidden=true;q('#no-room').hidden=false;q('#chat').classList.remove('open');
 q('#members-dialog').close();
 if(preview.open)preview.close();
 q('#room-list [aria-current=true]')?.setAttribute('aria-current','false');
}
const bell=document.createElement('button');
bell.type='button';bell.title='In-app notification preference';
const alertKey=()=> 'desk-chat-alert:'+userId+':'+room.id;
function updateBell(){bell.textContent=localStorage.getItem(alertKey())||'All alerts';bell.setAttribute('aria-label','Message alerts · '+bell.textContent+'. Press to change.')}
bell.onclick=()=>{const choices=['All alerts','Mentions','Muted'];localStorage.setItem(alertKey(),choices[(choices.indexOf(bell.textContent)+1)%3]);updateBell();q('#jump-latest')?.remove()};
const pref=el('label','New messages while reading earlier chat · ');pref.append(bell);
 q('#members-dialog').append(pref);
async function openRoom(group) {
 if(sending) return;
 closeMessagePopover();
 for(const dialog of [searchDialog,editDialog,q('#original-message')])if(dialog.open)dialog.close();
 stopTyping();clearSignals();
 openRevision++;
 room=group;q('#jump-latest')?.remove();updateBell();lastSeen=undefined;seenPending=undefined;setReply(null);closeMentions();mentionDraft.clear();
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
 const pending=document.createElement('div');
 pending.className='sk';pending.role='status';pending.setAttribute('aria-label','Loading messages');
 pending.innerHTML='<div class="sk-bubbles"><i class=""></i><i class=""></i><i class=""></i><i class=""></i></div>';
 messages.append(pending);
 try{await refreshRoom(true)}finally{pending.remove()}
}
function messageNode(message) {
 const wrapper=el('article',undefined,'bubble'+(message.mine?' mine':''));
 wrapper.dataset.messageId=message.id;wrapper.tabIndex=-1;
 const header=el('header');
 const date=el('time',time.format(new Date(message.created_at)));date.dateTime=message.created_at;
 header.append(el('strong',message.mine?'You':message.name),date);
 if(message.mine)header.append(btn('Seen by…',async e=>{
  const {data,error}=await client.rpc('desk_work',{op:'receipts',x:{id:message.id}});
  header.lastElementChild.textContent=error?'Retry':'Read by '+data;
 }));
 wrapper.append(header);
 if(message.reply){const quote=btn('↪ '+message.reply.name+' · '+message.reply.excerpt,()=>openOriginal(message.reply.id));quote.className='quoted-message';wrapper.append(quote);}
 wrapper.append(el('p',undefined,'message-body'));
 if(message.attachment) wrapper.append(btn('↓ '+(message.filename||'Download file'),()=>downloadFile(message)));
 const tools=el('div',undefined,'message-tools');
 tools.setAttribute('role','group');tools.setAttribute('aria-label','Message controls');
 const more=iconButton('','More reactions');applyIcon(more,'emoji');more.className='more-reactions';
 const reply=iconButton('','Reply to message');applyIcon(reply,'reply');reply.onclick=()=>replyTo(wrapper.messageData);
 const options=iconButton('','Message actions');applyIcon(options,'more');options.className='message-menu-toggle';
 for(const control of [more,options]){
  control.setAttribute('aria-controls','message-popover');control.setAttribute('aria-expanded','false');
 }
 options.onclick=event=>openMessageActions(event.currentTarget,wrapper.messageData);
 tools.append(el('div',undefined,'quick-reactions'),more,reply,options);
 wrapper.append(el('div',undefined,'message-reactions'),tools);updateMessageText(wrapper,message);updateReactions(wrapper,message);
 return wrapper;
}
function updateMessageText(wrapper,message) {
 const prior=wrapper.messageData;
 wrapper.messageData=message;
 if(prior?.body!==message.body||prior?.edited_at!==message.edited_at) {
  const body=wrapper.querySelector('.message-body');
  body.replaceChildren();
  appendTaggedText(body,message.body||'',message.mentions||[]);
  body.hidden=!message.body;
  wrapper.querySelector('.edited-label')?.remove();
  if(message.edited_at)wrapper.querySelector('header').append(el('small','Edited','edited-label'));
 }
 if(message.reply&&prior?.reply?.excerpt!==message.reply.excerpt) {
  wrapper.querySelector('.quoted-message').textContent=message.reply.name+' · '+message.reply.excerpt;
 }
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
 if(memberRows.some(m=>m.typing))setTimeout(()=>{if(memberRows===data.members){for(const m of memberRows)m.typing=false;displayTyping();}},5100);
 const online=memberRows.filter(m=>m.online).length;
 q('#member-status').textContent=memberRows.length+' members · '+online+' online';
 displayTyping();
 if(q('#members-dialog').open) showMembers();
 for(const message of data.messages) {
  const existing=shown.get(message.id);
  if(existing){updateMessageText(existing,message);updateReactions(existing,message);}
 }
 const latest=data.messages.at(-1)?.id;
 if(!before&&latest&&!document.hidden&&sharedPanel.hidden&&latest!==lastSeen&&latest!==seenPending) {
  seenPending=latest;
  write('seen',{room:room.id,message:latest}).then(()=>{
   if(revision===openRevision)lastSeen=latest;
  }).catch(()=>{}).finally(()=>{if(revision===openRevision&&seenPending===latest)seenPending=undefined;});
 }
 const unseen=data.messages.filter(message=>!shown.has(message.id));
 const bottom=messages.scrollHeight-messages.scrollTop-messages.clientHeight<70;
 if(unseen.length) {
  if(!before&&!initial&&!bottom&&bell.textContent!=='Muted'&&unseen.some(m=>!m.mine&&(bell.textContent==='All alerts'||m.mentions?.some(tag=>tag.id===userId||tag.user_id===userId)))){
   const jump=btn('New messages ↓',()=>{messages.scrollTop=messages.scrollHeight;jump.remove()});
   q('#jump-latest')?.remove();jump.id='jump-latest';q('#typing').after(jump);
  }
  const oldHeight=messages.scrollHeight;
  const nodes=unseen.map(messageNode);
  if(before) messages.prepend(...nodes);
  else messages.append(...nodes);
  unseen.forEach((message,index)=>shown.set(message.id,nodes[index]));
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
let typingTimer,typingQueue=Promise.resolve();
const liveSignals=new Map();
function displayTyping(){
 const names=memberRows.filter(m=>!m.mine&&m.id!==userId&&(liveSignals.get(m.id)?.active??m.typing)).map(m=>m.name);
 const label=names.length>2?names.length+' people are typing…':names.length===2?names.join(' and ')+' are typing…':names.length?names[0]+' is typing…':'';
 if(q('#typing').textContent!==label)q('#typing').textContent=label;
}
function clearSignals(){
 for(const item of liveSignals.values())clearTimeout(item.timer);
 liveSignals.clear();
}
function signal({payload}){
 if(!room||payload?.room!==room.id||payload.sender===userId||typeof payload.active!=='boolean')return;
 const id=payload.sender;
 clearTimeout(liveSignals.get(id)?.timer);
 const timer=setTimeout(()=>{
  liveSignals.delete(id);
  const m=memberRows.find(m=>m.id===id);
  if(m)m.typing=false;
  displayTyping();
 },payload.active?5100:3600);
 liveSignals.set(id,{active:payload.active,timer});
 displayTyping();
}
function stopTyping(){
 clearTimeout(typingTimer);
 if(!lastTyping||!room)return;
 lastTyping=0;
 const group_id=room.id;
 typingQueue=typingQueue.then(()=>client.rpc('ariba_stop_typing',{group_id})).catch(()=>{});
}
composer.oninput=()=>{
 showMentions();
 if(!room||!composer.value.trim())return stopTyping();
 clearTimeout(typingTimer);
 typingTimer=setTimeout(stopTyping,2200);
 if(Date.now()-lastTyping<2400)return;
 lastTyping=Date.now();
 const id=room.id;
 typingQueue=typingQueue.then(()=>write('typing',{room:id})).catch(()=>{});
};
composer.addEventListener('blur',stopTyping);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopTyping()});
window.addEventListener('pagehide',stopTyping);
q('#send').onsubmit=event=>{
 event.preventDefault();
 if(!room||sending)return;
 const currentRoom=room.id, body=composer.value.trim(), selected=fileDraft;
 if((!body&&!selected)||!reviewDraft(body))return;
 stopTyping();
 if(!sendDraft||sendDraft.body!==body||sendDraft.file!==selected) {
  sendDraft={id:crypto.randomUUID(),body,file:selected,path:sendDraft?.file===selected?sendDraft.path:undefined};
 }
 const draft=sendDraft;
 const reply=replyDraft?.id, mentions=[...mentionDraft.values()].filter(tag=>body.includes(tag.label)).slice(0,15);
 run(event.submitter,async()=>{
  sending=true;setEmojiPicker(false);closeMentions();
  for(const control of [composer,emojiToggle,mentionToggle,q('#cancel-reply'),q('#attach'),q('#clear-file')])control.disabled=true;
  try {
   if(selected&&!draft.path) {
    await checkHeader(selected.file,selected.type);
    const prepared=await write('prepare_file',{room:currentRoom,name:selected.file.name});
    try {result(await bucket.upload(prepared.path,selected.file,{contentType:selected.type,upsert:false}));}
    catch(error) {await bucket.remove([prepared.path]).catch(()=>{});throw error;}
    draft.path=prepared.path;
   }
   await write('send',{room:currentRoom,body,attachment:draft.path,request_id:draft.id,reply_to:reply,mentions});
   composer.value='';clearAttachment();setReply(null);mentionDraft.clear();
   await refreshRoom();
   messages.scrollTop=messages.scrollHeight;
  } finally {
   sending=false;
   for(const control of [composer,emojiToggle,mentionToggle,q('#cancel-reply'),q('#attach'),q('#clear-file')])control.disabled=false;
  }
 });
};
let pendingRefresh=false,refreshTimer;
function scheduleRefresh(){
 if(document.hidden||refreshTimer)return;
 refreshTimer=setTimeout(()=>{refreshTimer=null;void pulse();},200);
}
async function pulse() {
 if(document.hidden)return;
 if(refreshing){pendingRefresh=true;return;}
 refreshing=true;
 try {await showGroups();await refreshRoom();}
 catch(error){
  if(error.code==='42501'&&room){closeRoom();status.textContent='You no longer have access to this group.';}
  else if(!room) status.textContent=error.message||'Group Chat is unavailable.';
 } finally {refreshing=false;if(pendingRefresh){pendingRefresh=false;scheduleRefresh();}}
}
function syncChatViewport() {
 const viewport=window.visualViewport;
 if(!viewport||viewport.scale!==1)return;
 document.documentElement.style.setProperty('--chat-viewport',Math.round(viewport.height)+'px');
}
window.visualViewport?.addEventListener('resize',syncChatViewport);
syncChatViewport();

async function start() {
 const {data,error}=await client.auth.getUser();
 if(error||!data.user) {status.textContent='';q('#signed-out').hidden=false;return;}
  watchIdle(client,data.user.id);
 userId=data.user.id;
 await showGroups();document.querySelector('[data-boot]')?.remove();q('#chat').hidden=false;status.textContent='';
 const target=new URLSearchParams(location.hash.slice(1));
 if(target.has('group')) {
  const linkedGroup=groupsById.get(target.get('group'));
  const message=target.get('message');
  if(!linkedGroup)status.textContent='This message is available to members of its group.';
  else if(message&&/^\d{1,18}$/.test(message)) {
   try {await openRoom(linkedGroup);await openOriginal(message);}
   catch(error) {status.textContent=error.message||'The linked message could not open.';}
  }
 }
 const stopPresence=trackPresence(client);
 let connected=false,lastCheck=Date.now();
 const live=client.channel('desk-typing:'+userId,{config:{private:true}})
  .on('broadcast',{event:'typing'},signal)
  .on('broadcast',{event:'change'},scheduleRefresh)
  .subscribe(state=>{
   connected=state==='SUBSCRIBED';
   if(connected)scheduleRefresh();
  });
 const timer=setInterval(()=>{
  if(document.hidden||(connected&&Date.now()-lastCheck<20000))return;
  lastCheck=Date.now();void pulse();
 },3000);
 document.addEventListener('visibilitychange',pulse);
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(session?.user.id&&session.user.id!==data.user.id)){
   clearInterval(timer);clearTimeout(refreshTimer);clearSignals();void client.removeChannel(live);stopPresence();location.reload();
  }
 });
}
start().catch(error=>{status.textContent=error.message||'Group Chat could not load.';}).finally(()=>document.querySelector('[data-boot]')?.remove());
