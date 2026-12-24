import {checkNewPassword,passwordGuide} from './password-check.js';
import {passwordField,bindPasswords,matchPasswords} from './sign-in.js';

export function showRecovery(host,client){
  const panel=document.createElement('section');
  panel.className='access-panel access-recovery';
  panel.innerHTML=`
    <div class="access-identity"><img src="/desk-blue.png" width="36" height="36" alt="">Integration Desk</div>
    <h1>Reset your password</h1>
    <p id="reset-status" class="access-status" role="status">Checking your reset link…</p>
    <form class="access-form" hidden>
      ${passwordField('password','New password')}
      <div id="reset-guide"></div>
      ${passwordField('confirmation','Confirm password')}
      <button type="submit" class="primary access-submit">Save new password</button>
    </form>
    <a class="access-link fresh" href="/?forgot" hidden>Request a new link</a>
    <a class="access-link" href="/">Return to sign in</a>`;
  host.replaceChildren(panel);
  const status=panel.querySelector('[role=status]'),form=panel.querySelector('form');
  const {password,confirmation}=form.elements;
  password.setAttribute('aria-describedby','reset-guide');
  confirmation.setAttribute('aria-describedby','reset-status');
  passwordGuide(password,panel.querySelector('#reset-guide'));
  const clear=bindPasswords(form);
  let active=false,busy=false;
  function invalid(){
    history.replaceState(null,'','/');
    active=false;
    clear();
    form.hidden=true;
    panel.querySelector('.fresh').hidden=false;
    status.textContent='We couldn’t verify this link. It may have expired or already been used.';
  }
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='PASSWORD_RECOVERY'&&session){
      active=true;
      status.textContent='Choose a unique password for your workspace.';
      form.hidden=false;
      password.focus();
    }
  });
  client.auth.getSession().then(({data,error})=>{
    if(error||!data.session)invalid();
  }).catch(invalid);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(!active||busy||!matchPasswords(form,status))return;
    busy=true;
    const value=password.value;
    for(const c of form.elements)c.disabled=true;
    try{
      await withButtonWait(form.querySelector('[type=submit]'),async()=>{
        await checkNewPassword(value,status);
        status.textContent='Saving your new password…';
        const {error}=await client.auth.updateUser({password:value});
        if(error)throw error;
        active=false;
        clear();
        form.hidden=true;
        panel.querySelector('h1').textContent='Password updated';
        const result=await client.auth.signOut({scope:'global'}).catch(()=>({error:true}));
        status.textContent=result.error?'Password saved. We could not confirm sign-out on other devices.':'Sign in with your new password.';
      });
    }catch(error){
      if(error.status===401||error.code==='session_not_found')invalid();
      else status.textContent=error.message||'Could not save your password. Try again.';
    }finally{
      for(const c of form.elements)c.disabled=false;
      busy=false;
    }
  };
}
