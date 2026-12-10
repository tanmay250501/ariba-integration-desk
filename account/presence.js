// Only visible, signed-in tabs report presence. The server deduplicates by account.
export function trackPresence(client, onCount) {
 let previous=0;
 let pending=false;
 let stopped=false;
 async function pulse() {
  if(stopped||document.hidden||pending||Date.now()-previous<10000) return;
  previous=Date.now();
  pending=true;
  try {
   const {data,error}=await client.rpc('ariba_online_presence',{want_count:Boolean(onCount)});
   if(!stopped&&onCount) onCount(error?null:data);
  } catch {
   if(!stopped&&onCount) onCount(null);
  } finally { pending=false; }
 }
 const timer=setInterval(pulse,25000);
 document.addEventListener('visibilitychange',pulse);
 pulse();
 return ()=>{
  stopped=true;
  clearInterval(timer);
  document.removeEventListener('visibilitychange',pulse);
 };
}
