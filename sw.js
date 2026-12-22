// Cache only the public interface. Account data and API calls never enter this cache.
const assets=['/skeleton.css','/loading.js','/appearance-start.js','/','/index.html','/hub.css','/thumb.js','/workbook.js','/desk-icon.svg','/desk.webmanifest','/hub.js','/desk.js','/desk.css','/data.js','/projects.js','/app.js','/backup.js','/guard.js','/style.css','/studio.css','/xml.js','/button-wait.js','/project-tools.js','/assistant.js','/transports.js','/evidence.js','/account/password-check.js','/vendor/supabase-js@2.89.0/client.js','/account/idle.css','/account/idle.js','/account/start.js','/account/storage.js','/account/access.css','/account/config.js','/account/presence.js','/account/recovery.js','/account/sign-in.js','/account/telemetry.js','/account/copy.js'];
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=='GET'||url.origin!==location.origin||!assets.includes(url.pathname)||url.search)return;
 e.respondWith((async()=>{const cache=await caches.open('desk-interface-v1');
 try{const response=await fetch(e.request);if(response.ok&&!response.redirected)cache.put(e.request,response.clone()).catch(()=>{});return response}
 catch{return await cache.match(e.request)||Response.error()}})());
});
