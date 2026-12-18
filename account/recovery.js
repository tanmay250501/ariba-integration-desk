import {checkNewPassword,passwordGuide} from './password-check.js';
export function showRecovery(host,client) {
  const panel=document.createElement('section');
  panel.className='access-panel access-recovery';
  panel.innerHTML='<h1>Reset your password</h1><p role="status">Checking your reset link…</p><form class="access-form" hidden><label>New password<input type="password" name="password" minlength="12" autocomplete="new-password" required></label><div id="reset-guide"></div><label>Confirm password<input type="password" name="confirmation" minlength="12" autocomplete="new-password" required></label><button type="submit" class="primary access-submit">Save new password</button></form><a class="access-link" href="/">Return to sign in</a>';
  host.replaceChildren(panel);
  const status=panel.querySelector('[role=status]');
  const form=panel.querySelector('form');
  passwordGuide(form.elements.password,panel.querySelector('#reset-guide'));
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='PASSWORD_RECOVERY'&&session) {
      status.textContent='Enter a new password with at least 12 characters.';
      form.hidden=false;
    }
  });
  client.auth.getSession().then(({data,error})=>{
    if(error||!data.session) status.textContent='This reset link is expired or invalid. Ask the workspace owner to send a fresh link.';
  });
  form.onsubmit=async event=>{
    event.preventDefault();
    if(form.elements.password.value!==form.elements.confirmation.value) {
      status.textContent='The passwords must match.';
      return;
    }
    event.submitter.disabled=true;
    try {
      const password=form.elements.password.value;
      await checkNewPassword(password,status);
      if(password!==form.elements.password.value||password!==form.elements.confirmation.value)throw Error('Password changed during the check. Submit again.');
      const {error}=await client.auth.updateUser({password});
      if(error) throw error;
      await client.auth.signOut({scope:'global'});
      form.reset();
      form.hidden=true;
      status.textContent='Password updated. Return to sign in with your new password.';
    } catch(error) {
      status.textContent=error.message||'Your password could not be changed.';
    } finally {event.submitter.disabled=false;}
  };
}
