import { createCaptcha } from './captcha.js';
// Supabase owns credentials and session tokens. Render this gate before loading tracker scripts.
export function showAccountGate(client, { onAuthenticated, onLocalBackup }) {
  const gate = document.createElement('section');
  gate.className = 'panel';
  gate.setAttribute('aria-labelledby', 'account-title');
  gate.innerHTML = `
    <div class="pagehead"><h1 id="account-title">Ariba Integration Desk</h1>
      <p class="subtitle">Sign in to access your saved projects.</p>
    </div>
    <form class="stack">
      <label>Email<input name="email" type="email" autocomplete="username" required></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <div class="filterbar">
        <button class="primary" type="submit" value="signin">Sign in</button>
        <button class="secondary" type="submit" value="signup">Create account</button>
      </div>
      <button type="submit" value="resend" formnovalidate class="textbtn">Resend confirmation email</button>
      <div data-captcha hidden></div>
      <p role="status"></p>
    </form>
    <button type="button" class="textbtn">Open browser-saved projects to make a backup</button>
  `;
  const password = gate.querySelector('[name=password]');
  const form = gate.querySelector('form');
  const status = gate.querySelector('[role=status]');
  const captcha=createCaptcha(gate.querySelector('[data-captcha]'),status);
  const authError = new URLSearchParams(location.search).get('error_code');
  if(authError==='otp_expired') status.textContent='The email link is no longer valid. You can try signing in or request a fresh link below.';
  const localBackup = gate.querySelector('[type=button]');
  localBackup.addEventListener('click', onLocalBackup);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const creating = event.submitter?.value === 'signup';
    const resending = event.submitter?.value === 'resend';
    if(resending && !form.elements.email.reportValidity()) return;
    if(creating && password.value.length<12) {
      status.textContent='Use at least 12 characters for your new password.';
      password.focus();
      return;
    }
    const controls = [...form.elements, localBackup].filter(control=>control!==event.submitter);
    const credentials = {email: form.elements.email.value.trim(), password: password.value};
    controls.forEach(control => { control.disabled = true; });
    status.textContent = resending ? 'Requesting a new confirmation email…' : creating ? 'Creating your account…' : 'Signing in…';
    let captchaToken;
    try {
      captchaToken=await captcha.response();
      if(resending) {
        const { error }=await withButtonWait(event.submitter,()=>client.auth.resend({type:'signup',email:credentials.email,options:{emailRedirectTo:location.origin+'/',captchaToken}}));
        if(error) throw error;
        status.textContent='If your account is awaiting confirmation, check your inbox for a fresh link.';
        return;
      }
      const { data, error } = await withButtonWait(event.submitter,async()=>{
        const result=creating
          ? await client.auth.signUp({...credentials,options:{emailRedirectTo:location.origin+'/',captchaToken}})
          : await client.auth.signInWithPassword({...credentials,options:{captchaToken}});
        if(result.data?.session) await onAuthenticated(result.data.session);
        return result;
      });
      if (error) throw error;
      password.value = '';
      if (!data.session) status.textContent = 'Check your email to confirm your account, then sign in.';
    } catch (error) {
      status.textContent = error.message || 'Unable to sign in. Try again.';
    } finally {
      if(captchaToken) captcha.reset();
      controls.forEach(control => { control.disabled = false; });
    }
  });
  void captcha.show();
  return gate;
}
