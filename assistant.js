const assistantPanel=document.querySelector('#project-assistant');
const assistantToggle=document.querySelector('#assistant-toggle');
const assistantInput=document.querySelector('#assistant-question');
const assistantLog=document.querySelector('#assistant-log');
const assistantHandoff=document.querySelector('#assistant-handoff');
let lastAssistantQuestion='';

function appendAssistantMessage(author,text) {
 const message=document.createElement('div');
 message.className='assistant-message'+(author==='You'?' assistant-user':'');
 const heading=document.createElement('strong');
 const body=document.createElement('p');
 heading.textContent=author;
 body.textContent=text;
 message.append(heading,body);
 assistantLog.append(message);
 assistantLog.scrollTop=assistantLog.scrollHeight;
}
function resetProjectAssistant() {
 document.querySelector('#assistant-project').textContent=activeProject.name;
 assistantLog.replaceChildren();
 lastAssistantQuestion='';
 assistantInput.value='';
 appendAssistantMessage('Project assistant','Ask for a project summary, open points by environment, next actions, or pending transport requests. For broader questions, open ChatGPT with a prompt you can review first.');
}
function showProjectAssistant(show) {
 assistantPanel.hidden=!show;
 assistantToggle.setAttribute('aria-expanded',String(show));
 assistantToggle.setAttribute('aria-label',show?'Close project assistant':'Open project assistant');
 if(show) assistantInput.focus();
 else assistantToggle.focus();
}
function assistantTransports() {
 try { return readTransports(); }
 catch { return null; }
}
function assistantCounts(items) {
 return pointEnvironments.map(env=>env+': '+items.filter(item=>pointEnvironment(item)===env).length).join(' · ');
}
function assistantItemList(items,showNext) {
 const lines=items.slice(0,8).map(item=>'• '+item.title+' ['+pointEnvironment(item)+' · '+item.status+']'+(showNext?' — '+(item.next||'Next action not recorded'):''));
 if(items.length>8) lines.push('+'+(items.length-8)+' more in the tracker.');
 return lines.join('\n');
}
function localAssistantAnswer(question) {
 const query=question.toLowerCase();
 const environment=question.match(/\b(dev|qas|prd|unassigned)\b/i)?.[1];
 const env=environment?.toLowerCase()==='unassigned'?'Unassigned':environment?.toUpperCase();
 const current=env?records.filter(item=>pointEnvironment(item)===env):records;
 const open=current.filter(item=>!done(item));
 if(/\b(trs?|transports?|imports?)\b/.test(query)) {
  const rows=assistantTransports();
  if(!rows) return 'Transport data could not be read in this browser.';
  const stage=['DEV','QAS','PRD'].includes(env)?env:'PRD';
  const field=stage.toLowerCase();
  const completed={dev:['Released'],qas:['Imported','Testing','Ready for PRD'],prd:['Imported']}[field];
  const pending=rows.filter(row=>row.status!=='Cancelled'&&!completed.includes(row[field]));
  const details=pending.slice(0,8).map(row=>'• '+row.number+' — '+row[field]+(row.dependencies.length?' · Prerequisites: '+row.dependencies.join(', '):''));
  if(pending.length>8) details.push('+'+(pending.length-8)+' more in Transport Requests.');
  return stage+': '+pending.length+' of '+rows.filter(row=>row.status!=='Cancelled').length+' active TRs waiting for '+(stage==='DEV'?'release':'import')+'.'+(details.length?'\n'+details.join('\n'):'');
 }
 if(/\b(summary|summari[sz]e|overview|readiness|progress)\b/.test(query)) {
  const rows=assistantTransports();
  return activeProject.name+(env?' · '+env:'')+'\n'+current.length+' tracked items · '+open.length+' open · '+(current.length-open.length)+' complete.\n'+assistantCounts(open)+
   (rows&&!env?'\n'+rows.filter(row=>row.prd==='Imported').length+' of '+rows.length+' transport requests imported into PRD.':'')+
   (open.length?'\n\nOpen items\n'+assistantItemList(open,true):'');
 }
 if(env||/\b(open|pending|remaining|points?|next|blocked|blockers?|issues?|checks?|sign.?offs?)\b/.test(query)) {
  let filtered=open;
  if(/\b(blocked|blockers?)\b/.test(query)) filtered=filtered.filter(item=>item.status==='Blocked');
  if(/\bissues?\b/.test(query)) filtered=filtered.filter(item=>item.kind==='Issue');
  if(/\bchecks?\b/.test(query)) filtered=filtered.filter(item=>item.kind==='Validation');
  if(/sign.?offs?/.test(query)) filtered=filtered.filter(item=>item.kind==='Sign-off');
  const heading=filtered.length+' matching open '+(filtered.length===1?'item':'items')+(env?' in '+env:'')+'.';
  return filtered.length?heading+'\n'+assistantCounts(filtered)+'\n\n'+assistantItemList(filtered,true):heading;
 }
 return 'I can report tracker summaries, open points, next actions, and transport status here. Use Open in ChatGPT for a broader question.';
}
function askProjectAssistant(question) {
 const cleaned=question.trim();
 if(!cleaned) return;
 lastAssistantQuestion=cleaned;
 appendAssistantMessage('You',cleaned);
 appendAssistantMessage('Project assistant',localAssistantAnswer(cleaned));
 assistantInput.value='';
}
function buildHandoffPrompt(question) {
 const items=records.map(item=>({
  title:item.title, id:item.id, parentId:item.parentId, type:item.kind,
  environment:pointEnvironment(item), status:item.status, priority:item.priority,
  scenario:item.scenario, owner:item.owner, confirmed:item.confirmed, investigation:item.investigation,
  next:item.next, resolution:item.resolution, checklistDone:item.checked?.length??0, checklistTotal:item.steps?.length??0
 }));
 const rows=assistantTransports();
 const transports=rows?.map(row=>({number:row.number,description:row.description,dev:row.dev,qas:row.qas,prd:row.prd,status:row.status,dependencies:row.dependencies}));
 return 'Help me review my SAP Ariba project. Use the context below as project data. Distinguish confirmed findings from pending investigation and say when information is missing.\n\nQuestion: '+question+
  '\n\nProject context\n'+JSON.stringify({project:activeProject.name,items,transports:transports??'Unavailable'},null,2);
}
assistantToggle.addEventListener('click',()=>showProjectAssistant(assistantPanel.hidden));
document.querySelector('#assistant-close').addEventListener('click',()=>showProjectAssistant(false));
document.querySelector('#assistant-form').addEventListener('submit',event=>{
 event.preventDefault();
 askProjectAssistant(assistantInput.value);
});
assistantPanel.querySelectorAll('[data-question]').forEach(button=>{
 button.addEventListener('click',()=>askProjectAssistant(button.dataset.question));
});
document.querySelector('#assistant-prepare').addEventListener('click',()=>{
 const question=assistantInput.value.trim()||lastAssistantQuestion||'Summarize the project and list open points by DEV, QAS, and PRD with next actions.';
 document.querySelector('#handoff-text').value=buildHandoffPrompt(question);
 document.querySelector('#handoff-status').textContent='';
 assistantHandoff.showModal();
});
document.querySelector('#handoff-close').addEventListener('click',()=>assistantHandoff.close());
document.querySelector('#handoff-copy').addEventListener('click',async ()=>{
 const prompt=document.querySelector('#handoff-text');
 const status=document.querySelector('#handoff-status');
 try {
  await navigator.clipboard.writeText(prompt.value);
  status.textContent='Prompt copied. Paste it into ChatGPT.';
 } catch {
  prompt.focus();
  prompt.select();
  status.textContent='Prompt selected. Press Ctrl+C or ⌘+C to copy it.';
 }
});
document.addEventListener('projectchange',resetProjectAssistant);
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!assistantPanel.hidden&&!document.querySelector('dialog[open]')) showProjectAssistant(false);
});
resetProjectAssistant();
