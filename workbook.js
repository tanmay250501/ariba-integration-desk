// Minimal Open XML workbook. Inline text cells preserve leading zeroes and never execute formulas.
export function workbook(sheets){
 const data=[],central=[],encode=s=>new TextEncoder().encode(s);
 const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').slice(0,32767).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const bytes=(...fields)=>Uint8Array.from(fields.flatMap(([n,size=2])=>Array.from({length:size},(_,i)=>n>>>(8*i)&255)));
 const lookup=Array.from({length:256},(_,v)=>{for(let i=0;i<8;i++)v=(v>>>1)^((v&1)?0xedb88320:0);return v});
 let offset=0;
 function file(path,text){
  const content=encode(text),name=encode(path);
  let crc=-1;
  for(const b of content)crc=lookup[(crc^b)&255]^(crc>>>8);
  const common=[[20],[0],[0],[0],[33],[~crc,4],[content.length,4],[content.length,4],[name.length],[0]];
  const head=bytes([0x04034b50,4],...common);
  data.push(head,name,content);
  central.push(bytes([0x02014b50,4],[20],...common,[0],[0],[0],[0,4],[offset,4]),name);
  offset+=head.length+name.length+content.length;
 }
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const links=s=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+s+'</Relationships>';
 const each=fn=>sheets.map(([title],i)=>fn(i+1,title)).join('');
 file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+each(i=>'<Override PartName="/xl/worksheets/sheet'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>')+'</Types>');
 file('_rels/.rels',links('<Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/>'));
 file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+each((i,title)=>'<sheet name="'+xml(title)+'" sheetId="'+i+'" r:id="rId'+i+'"/>')+'</sheets></workbook>');
 file('xl/_rels/workbook.xml.rels',links(each(i=>'<Relationship Id="rId'+i+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+i+'.xml"/>')));
 sheets.forEach(([,rows],s)=>{
  file('xl/worksheets/sheet'+(s+1)+'.xml','<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+rows[0].map((v,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(/title|description|resolution|next|error|cause/i.test(v)?46:22)+'" customWidth="1"/>').join('')+'</cols><sheetData>'+rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map(v=>'<c t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData><autoFilter ref="A1:'+String.fromCharCode(64+rows[0].length)+rows.length+'"/></worksheet>');
 });
 const count=central.length/2;
 return new Blob([...data,...central,bytes([0x06054b50,4],[0],[0],[count],[count],[central.reduce((n,x)=>n+x.length,0),4],[offset,4],[0])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}
