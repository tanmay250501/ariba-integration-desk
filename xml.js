let carry='';
function xmlFields(source) {
 if(!source.trim()||source.length>1000000||/<!ENTITY/i.test(source))throw Error('Enter XML up to 1 million characters without entity declarations.');
 const doc=new DOMParser().parseFromString(source,'application/xml');
 if(doc.querySelector('parsererror'))throw Error('Check the XML syntax and try again.');
 const output=new Map();
 function walk(node,path) {
  if(path.length>4000||output.size>25000)throw Error('Use a smaller XML excerpt.');
  for(const attr of node.attributes)if(!attr.name.startsWith('xmlns'))output.set(path+'/@'+attr.name,attr.value);
  if(!node.children.length)output.set(path,node.textContent.trim());
  const counters=new Map();
  for(const child of node.children) {
   const name=child.localName;
   const index=(counters.get(name)||0)+1;counters.set(name,index);
   walk(child,path+'/'+name+'['+index+']');
  }
 }
 walk(doc.documentElement,'/'+doc.documentElement.localName);
 return output;
}
function formatPayload(source,indent) {
 if(!source.trim())throw Error('Paste XML or open a file first.');
 if(source.length>1000000||/<!ENTITY/i.test(source))throw Error('Use up to 1 million characters without entity declarations.');
 const doc=new DOMParser().parseFromString(source,'application/xml');
 const error=doc.querySelector('parsererror');
 if(error)throw Error('Invalid XML. '+error.textContent.trim().slice(0,240));
 if(indent===null)return '';
 const newline=indent?'\n':'';
 let budget=4000000;
 function arrange(el,depth){
  if(depth>150)throw Error('XML nesting exceeds 150 levels.');
  const nodes=Array.from(el.childNodes);
  if(el.getAttribute('xml:space')==='preserve'||!nodes.some(n=>n.nodeType!==3)||
    nodes.some(n=>n.nodeType===4||(n.nodeType===3&&/[^ \t\r\n]/.test(n.data))))return;
  const pad=newline+indent.repeat(depth);
  for(const node of nodes){
   if(node.nodeType===3){node.remove();continue;}
   if((budget-=pad.length+indent.length)<0)throw Error('Formatted output too large. Try a smaller excerpt.');
   if(indent)el.insertBefore(doc.createTextNode(pad+indent),node);
   if(node.nodeType===1)arrange(node,depth+1);
  }
  if(indent)el.appendChild(doc.createTextNode(pad));
 }
 arrange(doc.documentElement,0);
 const declaration=source.match(/^\uFEFF?<\?xml\s[^?]*\?>/)?.[0];
 const serializer=new XMLSerializer();
 return [declaration,...Array.from(doc.childNodes,n=>serializer.serializeToString(n))].filter(Boolean).join(newline);
}
function renderFormatter(){
 main.innerHTML=`<h1>XML Formatter</h1><p class="subtitle">Format, compact or check XML locally in this tab. Up to 1 million characters.</p>
 <section class="panel xml-format">
 <div class="actions"><button class="secondary" id="xf-open">Open file</button><input type="file" hidden accept=".xml,.cxml,.txt" id="xf-file">
 <button class="secondary" id="xf-sample">Sample PO</button><button class="secondary" id="xf-clear">Clear</button><button class="secondary" id="xf-full">Focus mode</button>
 <select aria-label="Indentation" id="xf-indent"><option value="2">2 spaces</option><option value="4">4 spaces</option><option value="tab">Tabs</option></select>
 <button class="secondary" id="xf-compare">Compare XML</button><button class="secondary" id="xf-check">Validate</button><button class="secondary" id="xf-mini">Minify</button><button class="primary" id="xf-format">Format XML</button></div>
 <p role="status"></p><div class="compare-grid"><label>Input XML<textarea rows="17" spellcheck="false" autocapitalize="off" placeholder="Paste your XML here…"></textarea></label>
 <label>Output XML<textarea readonly rows="17" spellcheck="false" placeholder="Your result will appear here"></textarea></label></div>
 <div class="actions"><button class="secondary" id="xf-copy" disabled>Copy output</button><button class="secondary" id="xf-save" disabled>Download XML</button></div>
 <details><summary>Inspect XML and mask sensitive fields</summary><div class="actions">
 <button class="secondary" id="xf-inspect">Numbered preview</button><button class="secondary" id="xf-tree">Tree</button><button class="secondary" id="xf-mask">Mask input into output</button></div>
 <div class="actions"><input type="search" id="xf-query" aria-label="XPath" placeholder="XPath, e.g. //Item"><button class="secondary" id="xf-find">Run XPath</button></div>
 <div id="xf-preview"></div></details></section>`;
 const [input,out]=main.querySelectorAll('.xml-format textarea'),status=main.querySelector('.xml-format [role=status]');
 const get=id=>main.querySelector('#xf-'+id),file=get('file'),copy=get('copy'),save=get('save'),indent=get('indent');
 get('compare').onclick=()=>{carry=input.value;go('XML comparison')};
 if(carry){input.value=carry;carry=''}
 const preview=get('preview');
 get('full').onclick=()=>{
  const on=preview.closest('.xml-format').classList.toggle('expanded');
  get('full').textContent=on?'Exit focus':'Focus mode';
 };
 get('inspect').onclick=()=>{
  run(indent.value==='tab'?'\t':' '.repeat(Number(indent.value)));
  if(!out.value)return;
  const lines=out.value.split('\n',1001);
  preview.innerHTML=lines.slice(0,1000).map(line=>'<div>'+escape(line).replace(/&lt;[^&]*?&gt;|&lt;\/?[\w:.-]+/g,tag=>'<b>'+tag+'</b>')+'</div>').join('');
  status.textContent=lines.length>1000?'Preview limited to 1,000 lines. Full text is in Output XML.':'Numbered preview below output.';
  preview.scrollIntoView({block:'nearest'});
 };
 function inspectXml(){
  reset();formatPayload(input.value,null);
  return new DOMParser().parseFromString(input.value,'application/xml');
 }
 get('tree').onclick=()=>{
  try{
   const doc=inspectXml();
   function branch(el){
    const item=document.createElement('details'),title=document.createElement('summary');
    title.textContent=el.nodeName+' '+Array.from(el.attributes,a=>a.name+'="'+a.value+'"').join(' ');
    item.append(title);
    item.ontoggle=()=>{
     if(!item.open||item.childNodes.length>1)return;
     let count=0;
     for(const child of el.childNodes){
      if(++count>500){item.append('Preview limited to 500 children.');break}
      if(child.nodeType===1)item.append(branch(child));
      else if(child.textContent.trim())item.append(document.createTextNode(child.textContent));
     }
    };
    return item;
   }
   const root=branch(doc.documentElement);preview.append(root);root.open=true;
   status.textContent='Expand elements below to inspect values.';
  }catch(e){status.textContent=e.message}
 };
 get('find').onclick=()=>{
  try{
   const doc=inspectXml(),expr=get('query').value.trim();
   const result=doc.evaluate(expr,doc,prefix=>doc.documentElement.lookupNamespaceURI(prefix),0,null);
   if(result.resultType<=3){status.textContent=String([null,'numberValue','stringValue','booleanValue'].map((key,i)=>i===result.resultType?result[key]:'').join(''));return}
   let node,count=0;
   while((node=result.iterateNext())&&count<100){
    const row=document.createElement('div');row.textContent=node.nodeName+' · '+(node.textContent||'').slice(0,500);preview.append(row);count++;
   }
   status.textContent=node?'First 100 matches':count+' matches';
  }catch(e){status.textContent=e.message}
 };
 get('mask').onclick=()=>{
  try{
   const doc=inspectXml(),secret=/password|secret|token|authorization|email|iban|apikey|credential/i;
   let count=0;
   for(const el of Array.from(doc.getElementsByTagName('*'))){
    if(secret.test(el.localName)){el.textContent='[MASKED]';count++}
    for(const a of el.attributes)if(!a.name.startsWith('xmlns')&&secret.test(a.localName)){a.value='[MASKED]';count++}
   }
   out.value=new XMLSerializer().serializeToString(doc);copy.disabled=save.disabled=false;
   status.textContent=count+' fields masked by name in output only. Review before sharing. Other sensitive values may remain.';
  }catch(e){status.textContent=e.message}
 };
 function reset(){preview.replaceChildren();out.value='';copy.disabled=save.disabled=true;status.textContent='';}
 input.oninput=reset;
 function run(mode){
  reset();
  try{
   out.value=formatPayload(input.value,mode);
   copy.disabled=save.disabled=!out.value;
   status.textContent=mode===null?'Well-formed XML.':(mode?'Formatted':'Minified')+' · '+out.value.length.toLocaleString()+' characters';
  }catch(e){status.textContent=e.message;}
 }
 get('format').onclick=()=>run(indent.value==='tab'?'\t':' '.repeat(Number(indent.value)));
 get('mini').onclick=()=>run('');
 get('check').onclick=()=>run(null);
 get('clear').onclick=()=>{reset();input.value='';input.focus();};
 get('sample').onclick=()=>{
  if(input.value&&!confirm('Replace your input with a sample PO?'))return;
  input.value='<PurchaseOrder number="4500000123"><Supplier>Example Ltd</Supplier><Item line="10"><Material>MAT-100</Material><Quantity>5</Quantity><UnitPrice currency="INR">250.00</UnitPrice></Item></PurchaseOrder>';
  get('format').click();
 };
 get('open').onclick=()=>file.click();
 file.onchange=async()=>{
  const f=file.files[0];file.value='';if(!f)return;
  try{
   if(f.size>4000000)throw Error();
   const value=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
   if(value.length>1000000)throw Error();
   input.value=value;get('format').click();
  }catch{status.textContent='Choose a UTF-8 XML file up to 1 million characters.';}
 };
 copy.onclick=async()=>{
  try{await navigator.clipboard.writeText(out.value);status.textContent='Output copied.';}
  catch{out.focus();out.select();status.textContent='Output selected. Use Copy on your device.';}
 };
 save.onclick=()=>{
  const a=document.createElement('a');
  const xml=out.value.replace(/^(<\?xml\s[^?]*?encoding\s*=\s*["'])[^"']+/i,'$1UTF-8');
  a.href=URL.createObjectURL(new Blob([xml],{type:'application/xml;charset=utf-8'}));
  a.download='payload.xml';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 };
}
function renderComparison() {
 main.innerHTML='<h1>XML comparison</h1><p class="subtitle">Compare values and attributes by element name and sibling position. Payloads stay in this tab.</p>'+
 '<form class="panel compare-form"><div class="compare-grid"><label>Reference XML<textarea required rows="9" spellcheck="false"></textarea></label>'+
 '<label>Test XML<textarea required rows="9" spellcheck="false"></textarea></label></div>'+
 '<div class="actions"><button type="reset" class="secondary">Clear</button><button class="primary" type="submit">Compare</button></div>'+
 '<p role="status"></p><div class="differences"></div></form>';
 const panel=main.querySelector('.compare-form'),result=panel.querySelector('.differences'),status=panel.querySelector('[role=status]');
 if(carry){panel.querySelector('textarea').value=carry;carry=''}
 const format=document.createElement('button');format.type='button';format.className='secondary';format.textContent='Format reference';
 format.onclick=()=>{carry=panel.querySelector('textarea').value;go('XML Formatter')};panel.querySelector('.actions').prepend(format);
 panel.onreset=()=>{status.textContent='';result.replaceChildren();};
 panel.onsubmit=event=>{
  event.preventDefault();result.replaceChildren();
  try {
   const [left,right]=Array.from(panel.querySelectorAll('textarea'),input=>xmlFields(input.value));
   const paths=[...new Set([...left.keys(),...right.keys()])].filter(key=>left.get(key)!==right.get(key));
   status.textContent=paths.length+(paths.length===1?' difference':' differences')+(paths.length>250?' · Showing the first 250':'');
   for(const path of paths.slice(0,250)) {
    const line=document.createElement('div');
    const title=document.createElement('code');title.textContent=path;line.append(title);
    const a=left.get(path),b=right.get(path);
    let start=0,end=0;
    if(a&&b){
     while(start<Math.min(a.length,b.length)&&a[start]===b[start])start++;
     while(end<Math.min(a.length,b.length)-start&&a.at(-end-1)===b.at(-end-1))end++;
    }
    for(const [n,value] of [a,b].entries()){
     const cell=document.createElement('code'),mark=document.createElement('mark'),label=document.createElement('small');
     label.textContent=n?'Test':'Reference';mark.textContent=value===undefined?'Missing':value.slice(start,value.length-end)||'∅';
     cell.append(label,value?.slice(0,start)||'',mark,end?value.slice(-end):'');line.append(cell)
    }
    result.append(line);
   }
  }catch(error){status.textContent=error.message;}
 };
}

export {renderComparison,renderFormatter};
