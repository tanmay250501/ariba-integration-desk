(()=>{
 const root=document.documentElement;
 const system=matchMedia('(prefers-color-scheme: dark)');
 const read=k=>{try{return localStorage.getItem('desk-'+k)}catch{}};
 const save=(k,v)=>{try{localStorage.setItem('desk-'+k,v)}catch{}};
 let theme=read('theme')||'system';
 function apply(){root.classList.toggle('night',!shell.hidden&&(theme==='dark'||theme==='system'&&system.matches))}
 const shell=document.querySelector(".shell");
 if(!shell)return;
 new MutationObserver(apply).observe(shell,{attributes:true,attributeFilter:["hidden"]});
 apply();system.addEventListener('change',apply);
 const header=document.querySelector('.shell header>div');
 if(!header)return;
 const toggle=document.createElement('button');
 toggle.className='iconbtn rail-switch';toggle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>';
 function rail(v){root.classList.toggle('quiet',v);toggle.title=v?'Show sidebar':'Hide sidebar';toggle.setAttribute('aria-label',toggle.title);toggle.setAttribute('aria-expanded',String(!v))}
 rail(read('rail')==='1');toggle.onclick=()=>{rail(!root.classList.contains('quiet'));save('rail',root.classList.contains('quiet')?'1':'0')};header.prepend(toggle);
 const label=document.createElement('label');label.className='appearance';
 label.innerHTML='Appearance<select aria-label="Appearance"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select>';
 const select=label.querySelector('select');select.value=theme;
 select.onchange=()=>{theme=select.value;save('theme',theme);apply()};
 document.querySelector('.asidefoot').before(label);
})();
