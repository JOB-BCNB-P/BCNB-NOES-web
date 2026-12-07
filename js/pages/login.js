import { supabase } from '../core/supabase-client.js';
import { signInWithGoogle, getSession, whoami, registerSession, appUrl, HOME_BY_ROLE, STATUS_MESSAGES } from '../core/auth.js';
import { el, ROLE_LABELS } from '../core/ui.js';

const $ = (id) => document.getElementById(id);

function show(msg, kind = 'error') {
  const box = $('message');
  box.textContent = msg;
  box.className = `alert alert-${kind}`;
}
function busy(on) {
  $('busy').classList.toggle('hidden', !on);
  $('google').disabled = on;
}

// Errors returned by Supabase/Auth hooks after the Google redirect (query or hash)
function oauthError() {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  return q.get('error_description') || h.get('error_description');
}

async function routeSignedIn() {
  busy(true);
  const id = await whoami();
  if (id.status !== 'OK') {
    await supabase.auth.signOut({ scope: 'local' });
    busy(false);
    show(id.message || STATUS_MESSAGES[id.status] || 'ไม่สามารถเข้าสู่ระบบได้');
    return;
  }
  const session = await getSession();
  await registerSession(session);
  const homes = id.roles.filter((r) => HOME_BY_ROLE[r]);
  if (homes.length > 1) {
    busy(false);
    $('google').classList.add('hidden');
    const box = $('chooser');
    box.classList.remove('hidden');
    for (const r of homes) {
      box.append(el('a', { class: 'btn btn-outline', href: appUrl(HOME_BY_ROLE[r]) }, ROLE_LABELS[r] || r));
    }
    return;
  }
  location.replace(appUrl(HOME_BY_ROLE[homes[0]] || id.home.replace(/^\//, '')));
}

$('google').addEventListener('click', async () => {
  try {
    busy(true);
    await signInWithGoogle();
  } catch (e) {
    busy(false);
    show('เริ่มการเข้าสู่ระบบไม่สำเร็จ: ' + (e.message || e));
  }
});

(async () => {
  const err = oauthError();
  if (err) show(decodeURIComponent(err.replace(/\+/g, ' ')));
  const code = new URLSearchParams(location.search).get('msg');
  if (code && STATUS_MESSAGES[code]) show(STATUS_MESSAGES[code], code === 'SIGNED_OUT' ? 'info' : 'error');
  try {
    const session = await getSession();
    if (session) await routeSignedIn();
  } catch (e) {
    busy(false);
    show('ตรวจสอบสิทธิ์ไม่สำเร็จ: ' + (e.message || e));
  }
})();
