import {checkNewPassword,passwordGuide} from './password-check.js';
// Supabase owns credentials and session tokens. Render this gate before loading tracker scripts.
export function showAccountGate(client, { onAuthenticated, onLocalBackup }) {
  const gate = document.createElement('section');
  gate.className = 'access-layout';
  gate.setAttribute('aria-labelledby', 'access-heading');
  gate.innerHTML = `
    <div class="access-brand">
      <div class="access-identity"><img src="/desk-blue.png" width="40" height="40" alt=""><span id="account-title">Ariba Integration Desk</span></div>
      <div class="access-intro">
        <p class="access-kicker">SAP Ariba workspace</p>
        <p class="access-display">From investigation <br>to go-live.</p>
        <p>Track integration issues, transport requests, and production readiness in one workspace.</p>
      </div>
    </div>
    <div class="access-panel">
      <div class="access-modes" role="group" aria-label="Account access">
        <button type="button" data-mode="signin" aria-pressed="true">Sign in</button>
        <button type="button" data-mode="signup" aria-pressed="false">Create account</button>
      </div>
      <h1 id="access-heading">Welcome back</h1>
      <p class="access-description">Sign in to access your saved projects.</p>
      <form class="access-form">
        <label>Email address<input name="email" type="email" autocomplete="username" required></label>
        <div class="access-password">
          <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
          <button type="button" class="access-reveal" aria-label="Show password" aria-pressed="false">Show</button>
        </div>
        <p id="access-password-hint" hidden>Use at least 12 characters.</p>
        <button class="primary access-submit" type="submit" value="signin">Sign in</button>
        <p class="access-status" role="status"></p>
        <button type="submit" value="resend" formnovalidate class="access-link">Resend confirmation email</button>
      </form>
      <button type="button" class="access-link access-backup">Open browser-saved projects to make a backup</button>
    </div>
  `;
  const password = gate.querySelector('[name=password]');
  const form = gate.querySelector('form');
  const status = gate.querySelector('[role=status]');
  const authError = new URLSearchParams(location.search).get('error_code');
  if(authError==='otp_expired') status.textContent='The email link is no longer valid. You can try signing in or request a fresh link below.';
  const localBackup = gate.querySelector('.access-backup');
  const modes = [...gate.querySelectorAll('[data-mode]')];
  const reveal = gate.querySelector('.access-reveal');
  const submit = gate.querySelector('.access-submit');
  const hint = gate.querySelector('#access-password-hint');
  const updateGuide=passwordGuide(password,hint);
  function showPassword(visible) {
    password.type = visible ? 'text' : 'password';
    reveal.textContent = visible ? 'Hide' : 'Show';
    reveal.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    reveal.setAttribute('aria-pressed', String(visible));
  }
  reveal.addEventListener('click', () => showPassword(password.type === 'password'));
  modes.forEach(button => button.addEventListener('click', () => {
    if (submit.value === button.dataset.mode) return;
    const creating = button.dataset.mode === 'signup';
    modes.forEach(mode => mode.setAttribute('aria-pressed', String(mode === button)));
    submit.value = button.dataset.mode;
    submit.textContent = creating ? 'Create account' : 'Sign in';
    gate.querySelector('#access-heading').textContent = creating ? 'Create your account' : 'Welcome back';
    gate.querySelector('.access-description').textContent = creating ? 'Use your email address to get started.' : 'Sign in to access your saved projects.';
    password.autocomplete = creating ? 'new-password' : 'current-password';
    password.value = '';updateGuide();
    hint.hidden = !creating;
    if (creating) password.setAttribute('aria-describedby', hint.id);
    else password.removeAttribute('aria-describedby');
    showPassword(false);
    status.textContent = '';
  }));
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
    const controls = [...form.elements, ...modes, localBackup].filter(control=>control!==event.submitter);
    const credentials = {email: form.elements.email.value.trim(), password: password.value};
    controls.forEach(control => { control.disabled = true; });
    status.textContent = resending ? 'Requesting a new confirmation email…' : creating ? 'Creating your account…' : 'Signing in…';
    try {
      if(resending) {
        const { error }=await withButtonWait(event.submitter,()=>client.auth.resend({type:'signup',email:credentials.email,options:{emailRedirectTo:location.origin+'/'}}));
        if(error) throw error;
        status.textContent='If your account is awaiting confirmation, check your inbox for a fresh link.';
        return;
      }
      const { data, error } = await withButtonWait(event.submitter,async()=>{
        if(creating) await checkNewPassword(credentials.password,status);
        const result=creating
          ? await client.auth.signUp({...credentials,options:{emailRedirectTo:location.origin+'/'}})
          : await client.auth.signInWithPassword(credentials);
        if(result.data?.session) await onAuthenticated(result.data.session);
        return result;
      });
      if (error) throw error;
      password.value = '';updateGuide();
      showPassword(false);
      if (!data.session) status.textContent = 'Check your email to confirm your account, then sign in.';
    } catch (error) {
      status.textContent = error.message || 'Unable to sign in. Try again.';
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  });
  return gate;
}
