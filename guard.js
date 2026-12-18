// Keep draft inspection local. No matches or excerpts leave the browser.
export function containsSecret(text) {
 return /<(?:[\w.-]+:)?(?:SharedSecret|Password|AccessToken|RefreshToken|Token|APIKey|IBAN)(?:\s[^>]*)?>\s*[^<\s*•]|\b(?:password|api[-_ ]?key|sharedsecret|client_secret|refresh_token|access_token)["']?\s*[:=]\s*["']?[a-z0-9_+./-]{6,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:Bearer|Authorization\s*:\s*Basic)\s+\S{14,}/i.test(text);
}
export function reviewDraft(text) {
 if(containsSecret(text)){
  alert('Remove the sensitive value before sharing. Use Project centre → Payloads → Mask XML, then review the result.');
  return false;
 }
 const sensitive=/<(?:[\w.-]+:)?(?:SharedSecret|Password|Token|IBAN)\b|\b(?:password|api[-_ ]?key|secret|authorization|access_token)["']?\s*[:=]\s*\S|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+\S{10,}|\b[\w.+-]+@[\w.-]+\.\w{2,}/i;
 return !sensitive.test(text)||confirm('This draft may contain credentials, banking details or an email address. Cancel to redact it. Share with this audience anyway?');
}
export async function checkHeader(file,type=file.type){
 const b=new Uint8Array(await file.slice(0,64).arrayBuffer());
 const ascii=String.fromCharCode(...b);
 const begins=(...prefix)=>prefix.every((v,i)=>b[i]===v);
 if(type==='text/plain'||type==='text/csv'){
  if(file.size>5*1024*1024)throw Error('Text attachments must be 5 MB or smaller.');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
  if(!text.trim()||text.includes('\0')||containsSecret(text))throw Error('Check the file for binary data or credentials. Share only redacted UTF-8 text.');
  return;
 }
 const office=begins(208,207,17,224,161,177,26,225);
 const valid={
  'application/msword':office,'application/vnd.ms-excel':office,'application/vnd.ms-powerpoint':office,
  'image/png':begins(137,80,78,71,13,10,26,10),
  'image/jpeg':begins(255,216,255),
  'image/gif':/^GIF8[79]a/.test(ascii),
  'image/webp':ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP',
  'image/avif':ascii.slice(4,8)==='ftyp'&&/avif|avis/.test(ascii),
  'image/bmp':ascii.startsWith('BM'),
  'application/pdf':ascii.startsWith('%PDF-'),
  'application/zip':begins(80,75,3,4)||begins(80,75,5,6)
 };
 if(!b.length||!(Object.hasOwn(valid,type)?valid[type]:type.startsWith('application/vnd.openxmlformats-')&&begins(80,75,3,4)))
  throw Error('File header does not match its format. Check the file and try again.');
 if(type.startsWith('image/')){
  const bitmap=await createImageBitmap(file);
  try{if(bitmap.width*bitmap.height>40000000)throw Error('Use an image under 40 megapixels.')}finally{bitmap.close()}
 }
}
