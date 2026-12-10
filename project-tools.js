const projectToolViews = ['Line-item Reconciliation','Retry Decision Log'];
const retryChecks = ['Not checked','No existing document found','Existing document found','Inconclusive'];
const retryDecisions = ['Hold','Approved to retry','Do not retry','Retry completed'];
const comparisonFields = [
 ['quantity','Qty'],['price','Unit price'],['unit','Price unit'],['discount','Discount'],['tax','Tax']
];

function validProjectTools(value) {
 const text=(value,max=250)=>typeof value==='string'&&value.length<=max;
 const fields=(entry,keys)=>keys.every(key=>text(entry[key],key==='notes'?2000:250));
 const base=entry=>entry&&text(entry.id,80)&&entry.id&&text(entry.title,120)&&entry.title.trim()
  &&text(entry.updatedAt,40)&&Number.isFinite(Date.parse(entry.updatedAt));
 const ids=new Set();
 const unique=entry=>!ids.has(entry.id)&&Boolean(ids.add(entry.id));
 const validSide=side=>side&&comparisonFields.every(([key])=>text(side[key],32));
 return value&&Array.isArray(value.comparisons)&&value.comparisons.length<=60
  &&Array.isArray(value.retries)&&value.retries.length<=120
  &&value.comparisons.every(entry=>base(entry)&&unique(entry)&&fields(entry,['aribaRef','sapRef','aribaCurrency','sapCurrency','notes'])
   &&/^[A-Z]{3}$/.test(entry.aribaCurrency)&&/^[A-Z]{3}$/.test(entry.sapCurrency)
   &&Array.isArray(entry.lines)&&entry.lines.length>0&&entry.lines.length<=100
   &&entry.lines.every(line=>line&&text(line.ref,100)&&validSide(line.ariba)&&validSide(line.sap)))
  &&value.retries.every(entry=>base(entry)&&unique(entry)&&fields(entry,['environment','message','businessRef','document','evidence','decision','check','approver','retryRef','notes'])
   &&environments.includes(entry.environment)&&retryChecks.includes(entry.check)&&retryDecisions.includes(entry.decision));
}
function getProjectTools(project=activeProject) {
 return project.integrationTools??{comparisons:[],retries:[]};
}
function toolType(view) { return view===projectToolViews[0]?'comparisons':'retries'; }
function toolInput(name,label,value='',attrs='') {
 return '<label>'+label+'<input name="'+name+'" value="'+escape(value)+'" '+attrs+'></label>';
}
function toolSelect(name,label,value,choices) {
 return '<label>'+label+'<select name="'+name+'">'+options(choices,value)+'</select></label>';
}
function noteInput(value) {
 return '<label class="wide">Notes<textarea name="notes" maxlength="2000">'+escape(value)+'</textarea></label>';
}
function readAmount(raw) {
 return typeof raw==='string'&&/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw.trim())
  &&Math.abs(Number(raw))<=1e12?Number(raw):null;
}
function makeCurrency(code) {
 return new Intl.NumberFormat(undefined,{style:'currency',currency:code});
}
function calculateLine(side,currency) {
 if(!side.quantity.trim()&&!side.price.trim()&&!side.unit.trim()&&!side.discount.trim()&&!side.tax.trim()) return null;
 const qty=readAmount(side.quantity), price=readAmount(side.price);
 const unit=side.unit.trim()?readAmount(side.unit):1;
 const discount=side.discount.trim()?readAmount(side.discount):0;
 const tax=side.tax.trim()?readAmount(side.tax):0;
 if(qty===null||price===null||unit===null||unit<=0||discount===null||tax===null) return null;
 const scale=10**makeCurrency(currency).resolvedOptions().maximumFractionDigits;
 const raw=(qty*price/unit-discount+tax)*scale;
 if(!Number.isFinite(raw)||Math.abs(raw)>Number.MAX_SAFE_INTEGER) return null;
 return Math.round(Math.abs(raw)+Number.EPSILON*Math.abs(raw))*Math.sign(raw)/scale;
}
function comparisonLineMarkup(line={ref:'',ariba:{},sap:{}}) {
 const cells=['ariba','sap'].map(side=>{
  const system=side==='ariba'?'SAP Ariba':'S/4HANA';
  const group='<td class="tool-mobile-group">'+system+'</td>';
  const fields=comparisonFields.map(([key,label])=>
   '<td><label class="tool-line-field"><span class="tool-mobile-label" aria-hidden="true">'+label+'</span>'+
   '<input type="text" inputmode="decimal" maxlength="32" data-side="'+side+'" name="'+key+'" aria-label="'+system+' '+label+'" value="'+escape(line[side][key])+'"></label></td>').join('');
  return group+fields+'<td class="tool-line-total"><span class="tool-mobile-label" aria-hidden="true">Total</span><span data-side-total="'+side+'">—</span></td>';
 }).join('');
 return '<tr><td class="tool-reference"><label class="tool-line-field"><span class="tool-mobile-label" aria-hidden="true">Line reference</span><input type="text" name="ref" maxlength="100" aria-label="Line reference" value="'+escape(line.ref)+'"></label></td>'+cells+
 '<td class="tool-delta"><span class="tool-mobile-label" aria-hidden="true">Difference (S/4HANA − SAP Ariba)</span><span class="comparison-delta">—</span></td>'+
 '<td class="tool-remove"><button type="button" class="secondary" data-tool-remove-line aria-label="Remove line"><span aria-hidden="true">×</span><span class="tool-mobile-label" aria-hidden="true">Remove line</span></button></td></tr>';
}
function comparisonForm(entry={}) {
 return toolInput('title','Comparison name',entry.title,'required maxlength="120"')+
  toolInput('aribaRef','SAP Ariba award reference',entry.aribaRef,'maxlength="250"')+
  toolInput('sapRef','S/4HANA PO reference',entry.sapRef,'maxlength="250"')+
  toolInput('aribaCurrency','SAP Ariba currency',entry.aribaCurrency??'INR','required maxlength="3" pattern="[A-Za-z]{3}"')+
  toolInput('sapCurrency','S/4HANA currency',entry.sapCurrency??'INR','required maxlength="3" pattern="[A-Za-z]{3}"')+
  '<div class="wide"><p class="muted">Line total = quantity × unit price ÷ price unit − discount amount + tax amount. Leave price unit blank for 1. Use a period for decimals.</p>'+
  '<details class="tool-paste"><summary>Paste rows from Excel</summary><label>Tab-separated rows, without a header<textarea id="comparison-paste" rows="3" placeholder="Line, then SAP Ariba values, then S/4HANA values"></textarea></label>'+
  '<p class="muted">Column order on each side is quantity, unit price, price unit, discount amount, tax amount.</p><button class="secondary" type="button" data-tool-paste>Replace table with pasted rows</button></details>'+
  '<div class="tablewrap tool-table"><table><thead><tr><th rowspan="2" scope="col">Line</th><th colspan="6" scope="colgroup">SAP Ariba</th><th colspan="6" scope="colgroup">S/4HANA</th><th rowspan="2" scope="col">Difference</th><th rowspan="2" scope="col">Remove</th></tr><tr>'+
  [...comparisonFields,[null,'Total'],...comparisonFields,[null,'Total']].map(([,label])=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead>'+
  '<tbody id="comparison-lines">'+(entry.lines??[undefined]).map(comparisonLineMarkup).join('')+'</tbody></table></div>'+
  '<div class="tool-footer"><button type="button" class="secondary" data-tool-add-line>+ Add line</button><p class="muted" id="comparison-result" aria-live="polite"></p></div></div>'+noteInput(entry.notes);
}
function retryForm(entry={}) {
 return toolInput('title','Decision title',entry.title,'required maxlength="120"')+
  toolSelect('environment','Environment',entry.environment??'QAS',environments)+
  toolInput('message','Original message ID',entry.message,'required maxlength="250"')+
  toolInput('businessRef','Business reference',entry.businessRef,'required maxlength="250"')+
  toolSelect('check','Duplicate check',entry.check??retryChecks[0],retryChecks)+
  toolInput('document','Existing SAP document reference',entry.document,'maxlength="250"')+
  toolInput('evidence','Check evidence or ticket reference',entry.evidence,'maxlength="250"')+
  toolSelect('decision','Decision',entry.decision??retryDecisions[0],retryDecisions)+
  toolInput('approver','Approved by',entry.approver,'maxlength="250"')+
  toolInput('retryRef','Retry message ID or outcome reference',entry.retryRef,'maxlength="250"')+
  noteInput(entry.notes)+'<p class="wide muted">Use this log to capture the decision and outcome. Reprocess any SAP message in the source system.</p>';
}
function comparisonRows(form) {
 return Array.from(form.querySelectorAll('#comparison-lines tr'),row=>{
  const line={ref:row.querySelector('[name=ref]').value.trim(),ariba:{},sap:{}};
  for(const input of row.querySelectorAll('[data-side]')) line[input.dataset.side][input.name]=input.value.trim();
  return line;
 });
}
function updateComparison(form) {
 const a=form.elements.aribaCurrency.value.toUpperCase(), b=form.elements.sapCurrency.value.toUpperCase();
 const output=form.querySelector('#comparison-result');
 const valid=/^[A-Z]{3}$/.test(a)&&/^[A-Z]{3}$/.test(b);
 const rows=comparisonRows(form);
 let complete=0, aribaTotal=0, sapTotal=0;
 form.querySelectorAll('.comparison-delta').forEach((cell,i)=>{
  const left=valid?calculateLine(rows[i].ariba,a):null;
  const right=valid?calculateLine(rows[i].sap,b):null;
  cell.closest('tr').querySelector('[data-side-total=ariba]').textContent=left===null?'—':makeCurrency(a).format(left);
  cell.closest('tr').querySelector('[data-side-total=sap]').textContent=right===null?'—':makeCurrency(b).format(right);
  cell.classList.remove('tool-difference');
  if(left===null||right===null) { cell.textContent='—'; return; }
  complete++;
  aribaTotal+=left;
  sapTotal+=right;
  cell.textContent=a===b?makeCurrency(a).format(right-left):'Different currencies';
  cell.classList.toggle('tool-difference',a===b&&Math.abs(right-left)>1e-8);
 });
 output.textContent=!valid?'Enter three-letter currency codes.':complete===0?'Enter both sides of a line to compare.':
  'Matched '+complete+' of '+rows.length+' lines · SAP Ariba '+makeCurrency(a).format(aribaTotal)+' · S/4HANA '+makeCurrency(b).format(sapTotal)+
   (a===b?' · Difference '+makeCurrency(a).format(sapTotal-aribaTotal):' · Currency conversion is required before comparing totals.');
}
function validateRetry(entry) {
 if(!entry.message||!entry.businessRef) throw Error('Enter the original message ID and business reference.');
 if(entry.check==='Existing document found'&&!entry.document) throw Error('Record the existing SAP document reference.');
 if(['Approved to retry','Retry completed'].includes(entry.decision)&&
    (entry.check!=='No existing document found'||!entry.approver||!entry.evidence)) {
  throw Error('Record a clear duplicate check, its evidence, and the approver before marking a retry approved or completed.');
 }
 if(entry.decision==='Retry completed'&&!entry.retryRef) throw Error('Record the retry message ID or outcome reference.');
}
function renderProjectTool(view) {
 const type=toolType(view);
 const items=getProjectTools()[type];
 const comparison=type==='comparisons';
 const action=comparison?'New comparison':'Log retry decision';
 const subtitle=comparison?'Compare award and PO values line by line.':'Record duplicate checks, approval, and retry outcomes.';
 main.innerHTML='<div class="pagehead"><h1>'+view+'</h1><p class="subtitle">'+subtitle+'</p></div>'+
 '<section class="panel"><div class="panelhead"><h2>Saved '+(comparison?'comparisons':'decisions')+'</h2><button type="button" class="primary" data-tool-open>'+icon('plus')+' '+action+'</button></div>'+
 (items.length?'<div class="tool-list">'+[...items].reverse().map(entry=>'<div><button type="button" class="textbtn" data-tool-open="'+escape(entry.id)+'">'+escape(entry.title)+'</button><small class="muted">'+
 (comparison?escape(entry.aribaRef||'SAP Ariba')+' → '+escape(entry.sapRef||'S/4HANA')+' · '+entry.lines.length+' lines':escape(entry.environment)+' · '+escape(entry.businessRef)+' · '+escape(entry.decision))+
 '</small></div>').join('')+'</div>':'<p class="empty">No saved entries for this project.</p>')+'</section>';
 const editor=document.createElement('dialog');
 editor.className='project-tool-dialog';
 editor.setAttribute('aria-labelledby','tool-title');
 main.append(editor);
 main.querySelectorAll('[data-tool-open]').forEach(button=>button.onclick=()=>{
  const existing=items.find(entry=>entry.id===button.dataset.toolOpen);
  const projectId=activeProject.id;
  editor.innerHTML='<form><div class="formtop"><h2 id="tool-title">'+(existing?(comparison?'Edit comparison':'Edit retry decision'):action)+'</h2></div>'+
   '<div class="formbody">'+(comparison?comparisonForm(existing):retryForm(existing))+'<p class="wide" role="status"></p></div>'+
   '<div class="formbottom"><div class="actions"><button type="button" data-tool-close class="secondary">Cancel</button><button type="submit" class="primary">Save</button></div></div></form>';
  const form=editor.querySelector('form');
  const status=form.querySelector('[role=status]');
  const close=form.querySelector('[data-tool-close]');
  let saving=false;
  close.onclick=()=>editor.close();
  editor.oncancel=event=>{if(saving)event.preventDefault();};
  if(comparison) {
   form.oninput=()=>updateComparison(form);
   form.onclick=event=>{
    const target=event.target.closest('button');
    const body=form.querySelector('#comparison-lines');
    if(target?.hasAttribute('data-tool-add-line')&&body.rows.length<100) {
     body.insertAdjacentHTML('beforeend',comparisonLineMarkup());
     body.lastElementChild.querySelector('input').focus();
    }
    if(target?.hasAttribute('data-tool-remove-line')&&body.rows.length>1) target.closest('tr').remove();
    if(target?.hasAttribute('data-tool-paste')) {
     const text=form.querySelector('#comparison-paste').value;
     const parsed=text.split(/\r?\n/).filter(row=>row.trim()).map(row=>row.split('\t'));
     if(!parsed.length||parsed.length>100||parsed.some(row=>row.length!==11)) {
      status.textContent='Paste 1–100 rows with 11 tab-separated columns, without a header.';
      return;
     }
     body.innerHTML=parsed.map(([ref,...values])=>comparisonLineMarkup({ref:ref.slice(0,100),
      ariba:Object.fromEntries(comparisonFields.map(([key],i)=>[key,values[i].slice(0,32)])),
      sap:Object.fromEntries(comparisonFields.map(([key],i)=>[key,values[i+5].slice(0,32)]))})).join('');
     status.textContent='';
    }
    updateComparison(form);
   };
   updateComparison(form);
  }
  form.onsubmit=async event=>{
   event.preventDefault();
   if(saving||activeProject.id!==projectId) return;
   status.textContent='';
   const entry={...Object.fromEntries(new FormData(form)),id:existing?.id??crypto.randomUUID(),updatedAt:new Date().toISOString()};
   entry.title=entry.title.trim();
   // Reconciliation row inputs have repeated names. Store them only in the lines array.
   for(const key of ['ref',...comparisonFields.map(([field])=>field)]) delete entry[key];
   try {
    if(comparison) {
     entry.aribaCurrency=entry.aribaCurrency.trim().toUpperCase();
     entry.sapCurrency=entry.sapCurrency.trim().toUpperCase();
     entry.lines=comparisonRows(form);
     if(!entry.lines.some(line=>calculateLine(line.ariba,entry.aribaCurrency)!==null||calculateLine(line.sap,entry.sapCurrency)!==null)) {
      throw Error('Enter a quantity and unit price on at least one side of a line.');
     }
    } else {
     for(const key of ['message','businessRef','document','evidence','approver','retryRef']) entry[key]=entry[key].trim();
     validateRetry(entry);
    }
    const stored=getProjectTools();
    const updatedEntries=existing?stored[type].map(value=>value.id===entry.id?entry:value):[...stored[type],entry];
    const integrationTools={...stored,[type]:updatedEntries};
    if(!validProjectTools(integrationTools)) throw Error('Check required fields and entry limits before saving.');
    const project={...activeProject,integrationTools};
    const updated=projects.map(value=>value.id===projectId?project:value);
    saving=true;
    close.disabled=true;
    await withButtonWait(event.submitter,()=>workspaceStorage.setItem(projectListKey,JSON.stringify(updated)));
    projects=updated;
    activeProject=project;
    editor.close();
    render();
    notify('Saved to '+project.name);
   } catch(error) { status.textContent=error.message||'Unable to save.'; }
   finally { saving=false; close.disabled=false; }
  };
  editor.showModal();
 });
}
