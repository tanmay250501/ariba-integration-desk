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
      <p role="status"></p>
    </form>
    <button type="button" class="textbtn">Open browser-saved projects to make a backup</button>
  `;
  const password = gate.querySelector('[name=password]');
  const form = gate.querySelector('form');
  const status = gate.querySelector('[role=status]');
  const signup = gate.querySelector('[value=signup]');
  const localBackup = gate.querySelector('[type=button]');
  signup.addEventListener('focus', () => { password.autocomplete = 'new-password'; });
  signup.addEventListener('blur', () => { password.autocomplete = 'current-password'; });
  signup.addEventListener('pointerdown', () => { password.autocomplete = 'new-password'; });
  localBackup.addEventListener('click', onLocalBackup);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const creating = event.submitter?.value === 'signup';
    const controls = [...form.elements, localBackup];
    const credentials = {email: form.elements.email.value.trim(), password: password.value};
    controls.forEach(control => { control.disabled = true; });
    status.textContent = creating ? 'Creating your account…' : 'Signing in…';
    try {
      const { data, error } = creating
        ? await client.auth.signUp({...credentials,options:{emailRedirectTo:location.origin+'/'}})
        : await client.auth.signInWithPassword(credentials);
      if (error) throw error;
      password.value = '';
      if (data.session) await onAuthenticated(data.session);
      else status.textContent = 'Check your email to confirm your account, then sign in.';
    } catch (error) {
      status.textContent = error.message || 'Unable to sign in. Try again.';
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  });
  return gate;
}
