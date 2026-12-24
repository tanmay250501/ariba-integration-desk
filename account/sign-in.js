import {checkNewPassword,passwordGuide} from './password-check.js';

export function passwordField(name,label,autocomplete='new-password'){
  return `<div class="access-password">
    <label>${label}<input name="${name}" type="password" autocomplete="${autocomplete}" required></label>
    <button type="button" class="access-reveal">Show</button>
  </div>`;
}

export function bindPasswords(form){
  const fields=[...form.querySelectorAll('.access-password')];
  function display(field,visible){
    const input=field.querySelector('input'), button=field.querySelector('button');
    input.type=visible?'text':'password';
    button.textContent=visible?'Hide':'Show';
    button.setAttribute('aria-label',button.textContent+' '+field.querySelector('label').textContent.trim().toLowerCase());
  }
  for(const field of fields){
    field.querySelector('button').onclick=()=>display(field,field.querySelector('input').type==='password');
  }
  const clear=()=>fields.forEach(field=>{
    field.querySelector('input').value='';
    display(field,false);
  });
  clear();
  return clear;
}

export function matchPasswords(form,status){
  const {password,confirmation}=form.elements;
  if(password.value===confirmation.value)return true;
  status.textContent='Passwords don’t match. Enter the same password in both fields.';
  confirmation.setAttribute('aria-invalid','true');
  confirmation.oninput=()=>{confirmation.removeAttribute('aria-invalid');status.textContent='';confirmation.oninput=null};
  confirmation.focus();
  return false;
}

export function showAccountGate(client,{onAuthenticated,onLocalBackup,requestReset,expired}){
  const gate=document.createElement('section');
  gate.className='access-layout';
  gate.setAttribute('aria-labelledby','access-heading');
  gate.innerHTML=`
    <div class="access-brand">
      <div class="access-identity"><img src="/desk-blue.png" width="40" height="40" alt=""><span id="account-title">Ariba Integration Desk</span></div>
      <div class="access-intro">
        <p class="access-kicker">SAP Ariba workspace</p>
        <p class="access-display">From investigation<br> to go-live.</p>
        <p>Track issues, manage transports and check readiness across your SAP Ariba projects.</p>
      </div>
    </div>
    <div class="access-panel">
      <div class="access-modes" role="group" aria-label="Account access">
        <button type="button" data-mode="signin">Sign in</button>
        <button type="button" data-mode="signup">Create account</button>
      </div>
      <h1 id="access-heading" tabindex="-1"></h1>
      <p class="access-description"></p>
      <form class="access-form">
        <label>Email address<input name="email" type="email" autocomplete="username" placeholder="you@example.com" autocapitalize="none" spellcheck="false" required></label>
        ${passwordField('password','Password','current-password')}
        <div id="access-password-hint"></div>
        ${passwordField('confirmation','Confirm password')}
        <button type="button" class="access-link forgot">Forgot password?</button>
        <p class="access-status" id="entry-status" role="status"></p>
        <button class="primary access-submit" type="submit"></button>
      </form>
      <button type="button" class="access-link resend">Resend confirmation email</button>
      <button type="button" class="access-link back">← Back to sign in</button>
      <details><summary>Browser backup</summary><button type="button" class="access-link access-backup">Open browser-saved projects to make a backup</button></details>
    </div>`;
  const get=s=>gate.querySelector(s);
  const form=get('form'), {email,password,confirmation}=form.elements;
  const status=get('.access-status'),submit=get('.access-submit'),resend=get('.resend');
  const heading=get('h1'),hint=get('#access-password-hint');
  const guide=passwordGuide(password,hint),clear=bindPasswords(form);
  confirmation.setAttribute('aria-describedby',status.id);
  let mode,busy=false;
  const views={
    signin:['Welcome back','Sign in to open your workspace.','Sign in'],
    signup:['Create your account','Use your email to get started.','Create account'],
    reset:['Reset password','Enter your account email to request a password reset link.','Send reset link']
  };
  function view(next,focus=true){
    if(busy||mode===next)return;
    mode=next;
    const creating=mode==='signup',reset=mode==='reset';
    [heading.textContent,get('.access-description').textContent,submit.textContent]=views[mode];
    get('.access-modes').hidden=reset;
    gate.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
    for(const input of [password,confirmation]){
      const hidden=reset||(input===confirmation&&!creating);
      input.closest('.access-password').hidden=hidden;
      input.disabled=hidden;
    }
    password.autocomplete=creating?'new-password':'current-password';
    if(creating)password.setAttribute('aria-describedby',hint.id);
    else password.removeAttribute('aria-describedby');
    hint.hidden=!creating;
    get('.forgot').hidden=mode!=='signin';
    get('.back').hidden=!reset;
    resend.hidden=reset;
    get('details').hidden=mode!=='signin';
    clear();guide();
    confirmation.removeAttribute('aria-invalid');
    status.textContent='';
    if(focus)email.focus();
  }
  gate.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>view(b.dataset.mode));
  get('.forgot').onclick=()=>view('reset');
  get('.back').onclick=()=>view('signin');
  get('.access-backup').onclick=onLocalBackup;
  view(new URLSearchParams(location.search).has('forgot')?'reset':'signin',false);
  if(expired)status.textContent='This link expired. Choose Forgot password or resend your confirmation email.';
  const cooldown={};
  async function run(action,button){
    if(busy||!email.reportValidity())return;
    const address=email.value.trim();
    const wait=Math.ceil(((cooldown[action]||0)-Date.now())/1000);
    if(wait>0){status.textContent='Please wait '+wait+' seconds before requesting another email.';return}
    if(action==='signup'&&!matchPasswords(form,status))return;
    const credentials={email:address,password:password.value};
    const controls=[...gate.querySelectorAll('button:enabled,input:enabled')];
    busy=true;
    controls.forEach(c=>c.disabled=true);
    status.textContent=action==='signin'?'Signing in…':action==='signup'?'Creating account…':'Requesting email…';
    try{
      await withButtonWait(button,async()=>{
        if(action==='reset'||action==='resend'){
          const {error}=action==='reset'?await requestReset(address):
            await client.auth.resend({type:'signup',email:address,options:{emailRedirectTo:location.origin+'/'}});
          if(error&&error.code!=='user_not_found')throw error;
          cooldown[action]=Date.now()+60000;
          status.textContent=action==='reset'?'If an account exists, check your inbox and spam folder for a reset link.':'If confirmation is pending, check your inbox and spam folder for a new link.';
          return;
        }
        if(action==='signup')await checkNewPassword(credentials.password,status);
        const {data,error}=action==='signup'
          ?await client.auth.signUp({...credentials,options:{emailRedirectTo:location.origin+'/'}})
          :await client.auth.signInWithPassword(credentials);
        if(error)throw error;
        clear();guide();
        if(data.session)await onAuthenticated(data.session);
        else status.textContent='Check your email for a confirmation link, then sign in.';
      });
    }catch(error){
      if(error.status===429)status.textContent='Too many requests. Wait a few minutes and try again.';
      else if(error.code==='invalid_credentials'||error.message==='Invalid login credentials')status.textContent='Email or password incorrect. Try again or reset your password.';
      else if(error.code==='email_not_confirmed')status.textContent='Confirm your email first. You can request another link below.';
      else if(action==='reset'||action==='resend')status.textContent='Couldn’t request the email. Check your connection and try again.';
      else status.textContent=error.message||'Could not continue. Please try again.';
    }finally{
      controls.forEach(c=>c.disabled=false);
      busy=false;
    }
  }
  resend.onclick=()=>run('resend',resend);
  form.onsubmit=e=>{e.preventDefault();void run(mode,submit)};
  return gate;
}
