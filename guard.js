// Keep draft inspection local. No matches or excerpts leave the browser.
export function reviewDraft(text) {
 const sensitive=/<(?:[\w.-]+:)?(?:SharedSecret|Password|Token|IBAN)\b|\b(?:password|api[-_ ]?key|secret|authorization|access_token)["']?\s*[:=]\s*\S|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+\S{10,}|\b[\w.+-]+@[\w.-]+\.\w{2,}/i;
 return !sensitive.test(text)||confirm('This draft may contain credentials, banking details or an email address. Cancel to redact it. Share with this audience anyway?');
}
export async function checkHeader(file,type=file.type){
 const b=new Uint8Array(await file.slice(0,64).arrayBuffer());
 const ascii=String.fromCharCode(...b);
 const begins=(...prefix)=>prefix.every((v,i)=>b[i]===v);
 const valid={
  'image/png':begins(137,80,78,71,13,10,26,10),
  'image/jpeg':begins(255,216,255),
  'image/gif':/^GIF8[79]a/.test(ascii),
  'image/webp':ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP',
  'image/avif':ascii.slice(4,8)==='ftyp'&&/avif|avis/.test(ascii),
  'image/bmp':ascii.startsWith('BM'),
  'application/pdf':ascii.startsWith('%PDF-'),
  'application/zip':begins(80,75,3,4)||begins(80,75,5,6)
 };
 if(!b.length||valid[type]===false||(type.startsWith('application/vnd.openxmlformats-')&&!begins(80,75,3,4)))
  throw Error('File header does not match its format. Check the file and try again.');
}
