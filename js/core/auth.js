// Authentication flow, page guards and session watch.
// Every decision is re-checked on the server (whoami / RLS); this file only routes the user.
import { supabase, rpc } from './supabase-client.js';
import { CONFIG } from '../config.js';

export const APP_ROOT = new URL('../../', import.meta.url);
export const appUrl = (path = '') => new URL(path, APP_ROOT).href;

export const HOME_BY_ROLE = Object.freeze({
  admin: 'admin/', exam_author: 'author/', proctor: 'proctor/', student: 'student/',
});

export const STATUS_MESSAGES = Object.freeze({
  AUTH_DOMAIN: 'ระบบอนุญาตให้เข้าสู่ระบบด้วยอีเมลของวิทยาลัยที่ลงท้ายด้วย @bcn.ac.th เท่านั้น',
  AUTH_NOT_APPROVED: 'บัญชีของท่านยังไม่ได้รับสิทธิ์เข้าใช้งานระบบ กรุณาติดต่อผู้ดูแลระบบ',
  AUTH_SUSPENDED: 'บัญชีของท่านถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
  SESSION_REVOKED: 'การเข้าสู่ระบบนี้ถูกยกเลิกโดยผู้ดูแลระบบ กรุณาเข้าสู่ระบบใหม่',
  SESSION_EXPIRED: 'หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่',
  SIGNED_OUT: 'ออกจากระบบ NOES เรียบร้อยแล้ว — บัญชี Google ในเบราว์เซอร์นี้ยังเข้าสู่ระบบอยู่ หากใช้เครื่องร่วมกับผู้อื่น โปรดออกจากบัญชี Google ด้วย',
});

export async function signInWithGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: appUrl('index.html'),
      // hd only narrows Google's account chooser; the domain is enforced on the server
      queryParams: { hd: CONFIG.ALLOWED_DOMAIN, prompt: 'select_account' },
    },
  });
  if (error) throw error;
}

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function jwtSessionId(session) {
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).session_id || null;
  } catch {
    return null;
  }
}

function deviceId() {
  const KEY = 'noes-device-id';
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

export async function whoami() {
  return rpc('whoami');
}

// registers this auth session once per browser tab session
export async function registerSession(session) {
  const sid = jwtSessionId(session) || 'nosid';
  const flag = `noes-registered-${sid}`;
  if (sessionStorage.getItem(flag)) return;
  await rpc('register_session', { p_device_hash: deviceId() });
  sessionStorage.setItem(flag, '1');
}

export function goToLogin(code) {
  const url = new URL(appUrl('index.html'));
  if (code) url.searchParams.set('msg', code);
  location.replace(url.href);
}

// Wipes personal data left in this tab before leaving. Kept on purpose: the device id (multi-device check) and
// unsynced exam answers/anti-cheat events, which only that student's authenticated session can send.
function clearPrivatePageData() {
  try { sessionStorage.clear(); } catch { /* storage unavailable */ }
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  const app = document.getElementById('app');
  if (app) app.replaceChildren();
  document.title = 'NOES';
}

let signingOut = false;
export async function signOut(code = 'SIGNED_OUT') {
  signingOut = true;
  stopWatch();
  try { await rpc('end_session'); } catch { /* session may already be invalid */ }   // ends this app session on the server
  try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* token already gone */ } // removes this browser's NOES login only
  clearPrivatePageData();
  goToLogin(code);
}

let watchTimer = null;
function stopWatch() {
  if (watchTimer) clearInterval(watchTimer);
  watchTimer = null;
}

export function startSessionWatch() {
  stopWatch();
  const check = async () => {
    try {
      const r = await rpc('touch_session');
      if (r.suspended) return signOut('AUTH_SUSPENDED');
      if (r.revoked) return signOut('SESSION_REVOKED');
    } catch { /* offline: try again next round */ }
  };
  watchTimer = setInterval(check, CONFIG.SESSION_CHECK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && !signingOut) goToLogin('SESSION_EXPIRED');
  });
}

// Page guard: resolves with the identity when the user may see this page, otherwise redirects.
export async function requireAccess(allowedRoles) {
  const session = await getSession();
  if (!session) { goToLogin(); return new Promise(() => {}); }
  let id;
  try {
    id = await whoami();
  } catch {
    goToLogin('SESSION_EXPIRED');
    return new Promise(() => {});
  }
  if (id.status !== 'OK') {
    await supabase.auth.signOut({ scope: 'local' });
    goToLogin(id.status);
    return new Promise(() => {});
  }
  if (allowedRoles && !id.roles.some((r) => allowedRoles.includes(r))) {
    location.replace(appUrl(id.home.replace(/^\//, '')));
    return new Promise(() => {});
  }
  await registerSession(session);
  startSessionWatch();
  return id;
}
