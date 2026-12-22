export async function renderEditor(c,copy,{rpc,clear,put,options,button,cRef,load,catalog,status,state}){
 const lessons=c?await rpc('edit',{id:c.id}):[];
 clear();
 const box=put('<section class="box"><h2>'+(copy?'Revised course':c?'Edit draft':'Create a course')+'</h2><p>Each course is an ordered learning journey. Use fictional examples and remove client data, credentials and confidential links before publishing.</p></section>');
 const field=(host,label,value='',size=120,rows=0)=>{
  const l=document.createElement('label');l.textContent=label;const f=document.createElement(rows?'textarea':'input');f.value=value;f.maxLength=size;f.required=true;
  if(rows)f.rows=rows;l.append(f);host.append(l);return f
 };
 const title=field(box,'Course title',c?.title),topic=field(box,'Topic',c?.topic,60);
 const level=put('<label>Level<select>'+options(['Beginner','Intermediate','Advanced'],c?.level)+'</select></label>',box).lastElementChild;
 const summary=field(box,'Course overview',c?.summary,500,3);
 const list=put('<div></div>',box);
 function number(){Array.from(list.children).forEach((el,i)=>el.querySelector('legend').textContent='Lesson '+(i+1))}
 function add(l={}){
  if(list.children.length>=40)throw Error('Limit each course to 40 lessons.');
  const f=put('<fieldset><legend></legend></fieldset>',list);
  const title=field(f,'Lesson title',l.title,140),minutes=field(f,'Minutes',l.minutes??5);
  minutes.type='number';minutes.min=1;minutes.max=600;
  const body=field(f,'Lesson text',l.body,30000,9),link=field(f,'Resource or video URL (optional HTTPS)',l.link,2000);
  link.type='url';link.pattern='https://.+';link.required=false;
  const question=field(f,'Knowledge check question',l.question,500,2);
  const choices=['A','B','C'].map((k,i)=>field(f,'Choice '+k,l.choices?.[i],300));
  const answer=put('<label>Correct choice<select>'+options(['A','B','C'])+'</select></label>',f).lastElementChild;answer.selectedIndex=l.answer??0;
  f.collect=()=>({title:title.value.trim(),body:body.value.trim(),minutes:Number(minutes.value),link:link.value.trim(),question:question.value.trim(),choices:choices.map(x=>x.value.trim()),answer:answer.selectedIndex});
  const tools=put('<div class="tools"></div>',f);
  button('↑ Move up',()=>{if(f.previousElementSibling){list.insertBefore(f,f.previousElementSibling);state.dirty=true;number()}},tools);
  button('↓ Move down',()=>{if(f.nextElementSibling){list.insertBefore(f.nextElementSibling,f);state.dirty=true;number()}},tools);
  button('Remove',()=>{if(list.children.length>1&&confirm('Remove this lesson from the draft?')){f.remove();state.dirty=true;number()}},tools);
  number()
 }
 if(lessons.length)lessons.forEach(add);else add();
 box.oninput=()=>state.dirty=true;
 const tools=put('<div class="tools"></div>',box);
 button('+ Add lesson',()=>{add();state.dirty=true;list.lastChild.querySelector('input').focus()},tools);
 button('Save draft',async()=>{
  for(const field of box.querySelectorAll('input,textarea'))if(!field.reportValidity())return;
  const x={...(c&&!copy?cRef(c):{}),title:title.value,summary:summary.value,topic:topic.value,level:level.value,lessons:Array.from(list.children,f=>f.collect())};
  await rpc('save',x);state.dirty=false;await load();catalog('Teach');status.textContent='Draft saved. Publish when you are ready to share with all signed-in learners.'
 },tools,true);
 button('Cancel',()=>{if(!state.dirty||confirm('Discard unsaved changes?')){state.dirty=false;catalog('Teach')}},tools)
}
