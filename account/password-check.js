// SHA-1 is only the lookup format for Pwned Passwords. Never store the digest.
export async function checkNewPassword(value,status) {
  if(Array.from(value).length<12) throw Error('Use at least 12 characters for your new password.');
  status.textContent='Checking for known password leaks…';
  let exposed;
  try {
    const digest=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(value));
    const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
    const response=await fetch('https://api.pwnedpasswords.com/range/'+hex.slice(0,5),{
      headers:{'Add-Padding':'true'},credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000)
    });
    if(!response.ok) throw Error();
    const rows=(await response.text()).trim().split(/\r?\n/);
    if(!rows.every(row=>/^[0-9a-f]{35}:\d+$/i.test(row))) throw Error();
    exposed=rows.some(row=>row.slice(0,35).toUpperCase()===hex.slice(5)&&Number(row.slice(36))>0);
  } catch {
    if(!confirm('The password leak check is unavailable. Continue without checking this password?')) throw Error('Password check unavailable. Please retry.');
  }
  if(exposed) throw Error('This password has appeared in a data breach. Choose a different, unique password.');
  status.textContent='';
}

export function passwordGuide(input,host) {
  host.classList.add('password-guide');
  host.innerHTML='<span></span><progress max="12" value="0" aria-label="Minimum password length"></progress><small>On submit, we check for leaks with Have I Been Pwned using only a five-character hash prefix.</small>';
  const update=()=>{
    const n=Array.from(input.value).length;
    host.querySelector('progress').value=Math.min(n,12);
    host.querySelector('span').textContent=n>=12?'Minimum length met':'Use at least 12 characters · '+n+'/12';
  };
  input.addEventListener('input',update);
  update();
  return update;
}
