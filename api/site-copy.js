// Cache only publicly readable branding. No user credentials or chat data.
const key='ariba:public:site-copy:v1';
module.exports=async function handler(req,res){
 if(req.method!=='GET')return res.status(405).end();
 const url=process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL;
 const token=process.env.UPSTASH_REDIS_REST_TOKEN||process.env.KV_REST_API_TOKEN;
 if(!url||!token||!url.startsWith('https://'))return res.status(204).end();
 const redis=async command=>{
  const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(600)});
  if(!r.ok)throw Error();
  return (await r.json()).result;
 };
 try{
  const cached=await redis(['GET',key]);
  let rows;
  if(cached)rows=JSON.parse(cached);
  else{
   const r=await fetch('https://tuosukqyxznlztkkrmxe.supabase.co/rest/v1/ariba_site_copy?select=key,value',{headers:{apikey:'sb_publishable_auPGsdE77nlx4dMInPgDEw_NJKkYsq_'},signal:AbortSignal.timeout(1400)});
   if(!r.ok)throw Error();
   rows=await r.json();
   await redis(['SET',key,JSON.stringify(rows),'EX',60]);
  }
  res.setHeader('Cache-Control','public, max-age=10, s-maxage=15');
  res.setHeader('X-Desk-Cache',cached?'HIT':'MISS');
  return res.status(200).json(rows);
 }catch{return res.status(204).end()}
};
