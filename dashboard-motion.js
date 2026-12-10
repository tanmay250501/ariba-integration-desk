import { animate } from './vendor/motion-mini.js';

export function playDashboardMotion(hero) {
 if (!hero.isConnected || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
 const sweep=hero.querySelector('.hero-signal');
 const markers=hero.querySelectorAll('.hero-marker');
 if (!sweep || !markers.length) return;

 const animations=[
  animate(sweep,{opacity:[0,.78,0],transform:['translateX(-55%)','translateX(58%)']},{
   duration:.72,ease:'easeOut'
  }),
  ...Array.from(markers).slice(0,3).map((marker,index)=>animate(marker,{
   opacity:[0,.8,.28],transform:['scale(.7)','scale(1.08)','scale(1)']
  },{duration:.43,delay:index*.065,ease:'easeOut'}))
 ];
 const preference=matchMedia('(prefers-reduced-motion: reduce)');
 function stopOnPreference(event) {
  if(event.matches) animations.forEach(animation=>animation.cancel());
 }
 preference.addEventListener('change',stopOnPreference);
 Promise.allSettled(animations.map(animation=>Promise.resolve(animation))).finally(()=>{
  preference.removeEventListener('change',stopOnPreference);
 });
}
