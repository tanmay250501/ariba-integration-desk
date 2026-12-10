const projectListKey = 'ariba-desk-projects-v1';
const activeProjectKey = 'ariba-desk-active-project';
const defaultProject = {id:'default',name:'Default Project'};
let projects = [defaultProject];
let activeProject = defaultProject;
try {
 const savedProjects=JSON.parse(workspaceStorage.getItem(projectListKey));
 if(savedProjects?.some(project=>project.id===defaultProject.id)) projects=savedProjects;
 const selected=workspaceStorage.isAccount?JSON.parse(workspaceStorage.getItem(activeProjectKey)):workspaceStorage.getItem(activeProjectKey);
 const hasData=project=>['ariba-desk-records-v2','ariba-desk-transports-v1'].some(key=>
  (JSON.parse(workspaceStorage.getItem(projectStorageKey(key,project)))||[]).length>0);
 activeProject=projects.find(project=>project.id===selected)
  ??projects.find(hasData)??projects.find(project=>project.id!==defaultProject.id)??projects[0];
} catch {
 // The default workspace is still available when browser storage is unavailable.
}
function projectStorageKey(base,project=activeProject) {
 return project.id===defaultProject.id?base:base+':'+project.id;
}
function renderProjects() {
 document.querySelector('#project-select').innerHTML=projects.map(project=>'<option value="'+escape(project.id)+'"'+(project.id===activeProject.id?' selected':'')+'>'+escape(project.name)+'</option>').join('');
}
async function switchProject(project) {
 activeProject=project;
 try {
  if(workspaceStorage.isAccount) await workspaceStorage.setItem(activeProjectKey,JSON.stringify(project.id));
  else workspaceStorage.setItem(activeProjectKey,project.id);
 }
 catch { notify('This project selection could not be saved.'); }
 records=readRecords();
 renderProjects();
 render();
 document.dispatchEvent(new Event('projectchange'));
}
function initProjectEvents() {
 renderProjects();
 const editor=document.querySelector('#project-editor');
 const projectForm=document.querySelector('#project-form');
 const error=document.querySelector('#project-error');
 let renaming=false;
 function openProjectEditor(rename) {
  renaming=rename;
  document.querySelector('#project-title').textContent=rename?'Rename project':'New project';
  projectForm.elements.name.value=rename?activeProject.name:'';
  error.hidden=true;
  editor.showModal();
 }
 document.querySelector('#project-select').addEventListener('change',event=>{
  const project=projects.find(item=>item.id===event.target.value);
  if(project) switchProject(project);
 });
 document.querySelector('#new-project').addEventListener('click',()=>openProjectEditor(false));
 document.querySelector('#rename-project').addEventListener('click',()=>openProjectEditor(true));
 document.querySelector('#cancel-project').addEventListener('click',()=>editor.close());
 projectForm.addEventListener('submit',async event=>{
  event.preventDefault();
  const name=projectForm.elements.name.value.trim();
  const id=renaming?activeProject.id:crypto.randomUUID();
  if(!name||projects.some(project=>project.id!==id&&project.name.toLowerCase()===name.toLowerCase())) {
   error.textContent=name?'Use a different project name.':'Enter a project name.';
   error.hidden=false;
   return;
  }
  const project={id,name};
  const updated=renaming?projects.map(item=>item.id===id?project:item):[...projects,project];
  try { await withButtonWait(event.submitter,()=>workspaceStorage.setItem(projectListKey,JSON.stringify(updated))); }
  catch(failure) {
   error.textContent=failure.message||'The project could not be saved.';
   error.hidden=false;
   return;
  }
  projects=updated;
  editor.close();
  await switchProject(project);
  notify(renaming?'Project renamed':'Project created');
 });
}
