export function recordReady(client,surface,startedAt) {
 const navigation=performance.getEntriesByType('navigation')[0];
 const ready=Math.round(performance.now()-startedAt);
 const ttfb=Math.round(navigation?.responseStart??0);
 if(document.hidden||!ttfb||ready<0||ready>120000||ttfb>120000) return;
 client.rpc('ariba_record_page_timing',{surface_name:surface,ready,ttfb}).then(()=>{},()=>{});
}
