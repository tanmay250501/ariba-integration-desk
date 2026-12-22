// Use a non-sensitive hint for the initial layout only.
try{
 const root=document.documentElement;
 const mode=localStorage.getItem('desk-theme');
 if(mode==='light'||(mode==='system'&&matchMedia('(prefers-color-scheme:light)').matches))root.classList.add('sk-light');
 if(!document.querySelector('.shell:not([hidden])')&&!location.search.includes('workspace=browser')&&!localStorage.getItem('desk-has-session'))root.classList.add('sk-visitor');
}catch{}
