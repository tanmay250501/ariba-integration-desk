(()=>{
 const root=document.documentElement;
 const system=matchMedia('(prefers-color-scheme: dark)');
 const read=k=>{try{return localStorage.getItem('desk-'+k)}catch{}};
 const save=(k,v)=>{try{localStorage.setItem('desk-'+k,v)}catch{}};
 let theme=read('theme')||'dark';
 function apply(){root.classList.toggle('night',!shell.hidden&&(theme==='dark'||theme==='system'&&system.matches))}
 const shell=document.querySelector(".shell");
 if(!shell)return;
 new MutationObserver(apply).observe(shell,{attributes:true,attributeFilter:["hidden"]});
 apply();system.addEventListener('change',apply);
 const header=document.querySelector('.shell header>div');
 if(!header)return;
 const toggle=document.createElement('button');
 toggle.className='iconbtn rail-switch';toggle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>';
 function rail(v){root.classList.toggle('quiet',v);toggle.title=v?'Expand sidebar':'Collapse sidebar';toggle.setAttribute('aria-label',toggle.title);toggle.setAttribute('aria-expanded',String(!v))}
 rail(read('rail')!=='0');toggle.onclick=()=>{rail(!root.classList.contains('quiet'));save('rail',root.classList.contains('quiet')?'1':'0')};header.prepend(toggle);
 document.querySelector('#header-new').before(document.querySelector('#assistant-toggle'));
 const mark=shell.querySelector('.brandmark');
 mark.tabIndex=0;mark.role='button';mark.title='Toggle sidebar';mark.setAttribute('aria-label',mark.title);
 mark.onclick=()=>toggle.click();
 mark.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle.click()}};
 for(const a of shell.querySelectorAll('aside a')){a.title=a.textContent.trim();a.setAttribute('aria-label',a.title)}
 const search=shell.querySelector('#desk-search');
 search.title='Search project';search.setAttribute('aria-label',search.title);
 search.insertAdjacentHTML('afterbegin','<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>');
 
 const label=document.createElement('label');label.className='appearance';
 label.innerHTML='Appearance<select aria-label="Appearance"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select>';
 const select=label.querySelector('select');select.value=theme;
 select.onchange=()=>{theme=select.value;save('theme',theme);apply()};
 document.querySelector('.asidefoot').before(label);
})();

// Keep account actions reachable when the sidebar is collapsed.
(()=>{
 const trigger=document.createElement('button');
 trigger.className='desk-profile';
 trigger.setAttribute('aria-label','Account and appearance');
 trigger.setAttribute('aria-haspopup','dialog');
 trigger.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
 const panel=document.createElement('dialog');
 panel.id='desk-profile';
 panel.setAttribute('aria-labelledby','profile-heading');
 panel.innerHTML='<div><strong id="profile-heading">Account</strong><button aria-label="Close account menu">×</button></div><p></p><label>Appearance<select><option value="dark">Dark</option><option value="light">Light</option><option value="system">System</option></select></label><button data-settings>Security &amp; sessions</button><button data-exit></button>';
 document.body.append(panel);
 document.querySelector('#header-new').after(trigger);
 const appearance=document.querySelector('.appearance select');
 const theme=panel.querySelector('select');
 const exit=document.querySelector('#account-exit');
 trigger.onclick=()=>{
  panel.querySelector('p').textContent=document.querySelector('#account-identity').textContent;
  panel.querySelector('[data-exit]').textContent=exit.textContent;
  panel.querySelector('[data-settings]').hidden=!window.deskSession||!window.projectCentre;
  theme.value=appearance.value;
  panel.showModal();
 };
 theme.onchange=()=>{appearance.value=theme.value;appearance.dispatchEvent(new Event('change'))};
 panel.querySelector('button').onclick=()=>panel.close();
 panel.querySelector('[data-settings]').onclick=()=>{panel.close();window.projectCentre('Settings')};
 panel.querySelector('[data-exit]').onclick=()=>{panel.close();exit.click()};
})();
