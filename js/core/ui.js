import { friendlyError } from './errors.js';
import { renderPageSteps } from './page-steps.js';
// Safe DOM helpers: every piece of text goes in through textContent, never innerHTML.

// node.append() that skips null/undefined/false (native append would insert the text "null")
const nativeAppend = Element.prototype.append;
function safeAppend(node) {
  node.append = (...children) => nativeAppend.apply(node, children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

let currentRoles = null;
const REDUCED_MOTION = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Save the drawn top bar + sidebar for the next page of this tab (see js/core/shell-cache.js).
function saveShell(root) {
  try {
    const copy = root.cloneNode(true);
    copy.querySelectorAll('dialog, .toast-host').forEach((n) => n.remove());
    const c = copy.querySelector('.content');
    if (c) c.replaceChildren();
    copy.querySelector('.page-steps-host')?.replaceChildren();
    sessionStorage.setItem('noes-shell', copy.innerHTML);
  } catch { /* storage full or unavailable: pages still work, just without the instant frame */ }
}

// In-page tab changes (#hash): fade the new content in.
window.addEventListener('hashchange', () => {
  const host = document.querySelector('.page-steps-host');
  if (host && currentRoles) renderPageSteps(host, currentRoles, assetBase());
  const c = document.querySelector('.content');
  if (!c || REDUCED_MOTION()) return;
  c.classList.remove('swap'); void c.offsetWidth; c.classList.add('swap');
  setTimeout(() => c.classList.remove('swap'), 400);
});

// Soft ripple where a button or menu item is pressed (pure decoration; ignored with reduced motion).
document.addEventListener('pointerdown', (e) => {
  const t = e.target.closest?.('.btn, .nav-link, .guide-tab, .qbtn, .opt');
  if (!t || t.disabled || REDUCED_MOTION()) return;
  const r = t.getBoundingClientRect();
  const d = Math.max(r.width, r.height) * 2;
  const dot = document.createElement('span');
  dot.className = 'ripple';
  dot.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  t.append(dot);
  setTimeout(() => dot.remove(), 600);
}, { passive: true });

export function el(tag, attrs = {}, ...children) {
  const node = safeAppend(document.createElement(tag));
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return safeAppend(node);
}

let toastHost;
export function toast(message, kind = 'info', ms = 4000) {
  if (kind === 'error') { message = friendlyError(message); ms = Math.max(ms, 6000); }  // never show raw database text
  if (!toastHost) {
    toastHost = el('div', { class: 'toast-host', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastHost);
  }
  const t = el('div', { class: `toast ${kind}` }, message);
  toastHost.append(t);
  setTimeout(() => t.remove(), ms);
}

const TZ = 'Asia/Bangkok';
export function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }).format(new Date(iso));
}
export function fmtDate(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }).format(new Date(iso));
}
export function fmtTime(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
}
export function fmtCountdown(ms) {
  if (ms <= 0) return 'ขณะนี้';
  const m = Math.floor(ms / 60000);
  const h = Math.floor(m / 60);
  return h > 0 ? `อีก ${h} ชม. ${m % 60} นาที` : `อีก ${m} นาที`;
}

export const ROLE_LABELS = Object.freeze({
  admin: 'ผู้ดูแลระบบ',
  exam_author: 'เจ้าหน้าที่จัดทำข้อสอบ',
  proctor: 'ผู้คุมสอบ',
  student: 'นักศึกษา',
});
export const STATUS_LABELS = Object.freeze({ active: 'ใช้งาน', pending: 'รออนุมัติ', suspended: 'ระงับ' });

// ---------- icons (built with createElementNS from constant path data — no innerHTML) ----------
const ICONS = Object.freeze({
  menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  chevron: ['M6 9l6 6 6-6'],
  home: ['M3 10.5 12 3l9 7.5', 'M5 9.5V21h14V9.5', 'M10 21v-6h4v6'],
  users: ['M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20', 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    'M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35', 'M15.5 4.15a3.5 3.5 0 0 1 0 6.7'],
  clipboard: ['M9 3.5h6v3H9z', 'M15 5h3.5v16h-13V5H9', 'M9 12h6', 'M9 16h4'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  chart: ['M4 20V11', 'M10 20V4', 'M16 20v-7', 'M21 20H3'],
  alert: ['M12 3.5 2.5 20h19L12 3.5z', 'M12 10v4', 'M12 17h.01'],
  shield: ['M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z', 'M9 12l2 2 4-4'],
  book: ['M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15z', 'M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5'],
  check: ['M4 12.5 9 17.5 20 6.5'],
  back: ['M19 12H5', 'M11 6l-6 6 6 6'],
  list: ['M9 6h12', 'M9 12h12', 'M9 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
  target: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 12h.01'],
  database: ['M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3z', 'M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5', 'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'],
  award: ['M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12z', 'M8.5 14 7 22l5-3 5 3-1.5-8'],
  logout: ['M15 4h4v16h-4', 'M10 17l5-5-5-5', 'M15 12H3'],
  help: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M9.5 9.2a2.6 2.6 0 0 1 5 1c0 1.8-2.5 2.2-2.5 3.8', 'M12 17h.01'],
});
export function icon(name, size = 20) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ico' })) svg.setAttribute(k, String(v));
  for (const d of ICONS[name] || ICONS.list) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
// Picks an icon from the menu label when a nav item does not name one.
function guessIcon(label) {
  const rules = [[/←/, 'back'], [/ภาพรวม/, 'home'], [/ผู้ใช้|ผู้จัดทำ/, 'users'], [/ติดตาม/, 'eye'], [/Anti-Cheating|เหตุการณ์|Incident/i, 'alert'],
    [/รายงาน/, 'chart'], [/Audit|เจ้าหน้าที่/, 'shield'], [/ตรวจ/, 'check'], [/คลัง/, 'database'], [/CLO/, 'target'], [/ผลคะแนน/, 'award'],
    [/สอบ/, 'clipboard'], [/รายวิชา/, 'book']];
  return (rules.find(([re]) => re.test(label)) || [null, 'list'])[1];
}

// ---------- sidebar state ----------
const NAV_KEY = 'noes-nav-collapsed', GROUP_KEY = 'noes-nav-groups';
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
const desktopMQ = window.matchMedia('(min-width: 1024px)');
const html = document.documentElement;
function setDrawer(open) {
  html.classList.toggle('nav-open', open);
  const btn = document.querySelector('.nav-toggle');
  if (btn && !desktopMQ.matches) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) document.querySelector('.sidenav a, .sidenav button')?.focus({ preventScroll: true });
}
function setCollapsed(c) {
  html.classList.toggle('nav-collapsed', c);
  store.set(NAV_KEY, c);
  const btn = document.querySelector('.nav-toggle');
  if (btn && desktopMQ.matches) btn.setAttribute('aria-expanded', c ? 'false' : 'true');
}
let shellListeners = false;
function bindShellListeners() {
  if (shellListeners) return;
  shellListeners = true;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && html.classList.contains('nav-open')) { setDrawer(false); document.querySelector('.nav-toggle')?.focus(); } });
  desktopMQ.addEventListener('change', () => { setDrawer(false); syncToggle(); });
}
function syncToggle() {
  const btn = document.querySelector('.nav-toggle');
  if (!btn) return;
  btn.setAttribute('aria-expanded', desktopMQ.matches ? String(!html.classList.contains('nav-collapsed')) : String(html.classList.contains('nav-open')));
}

// Path prefix to the site root ('' or '../'), taken from how this page links base.css.
function assetBase() {
  const href = document.querySelector('link[rel="stylesheet"][href$="css/base.css"]')?.getAttribute('href') || 'css/base.css';
  return href.slice(0, -'css/base.css'.length);
}

// ---------- role-based main menu (the same on every page, so it never "disappears") ----------
// Paths are relative to the site root; `also` lists sub-pages that belong to the item.
export function roleMenu(roles) {
  // menus are listed — and numbered — in the order the work is done
  const has = (r) => roles.includes(r);
  const items = [];
  if (has('admin')) {
    items.push(
      { href: 'admin/', label: 'ภาพรวมระบบ', icon: 'home' },
      { href: 'admin/users.html', label: 'จัดการผู้ใช้งาน', icon: 'users', step: 1, also: ['admin/preview.html'] },
      { id: 'exam', label: 'การสอบ', icon: 'clipboard', children: [
        { href: 'author/', label: 'จัดการรายวิชาและข้อสอบ', step: 2, also: ['author/subject.html', 'author/exam.html', 'author/grading.html'] },
        { href: 'admin/exams.html', label: 'การสอบทั้งหมด', step: 3, also: ['admin/exam.html'] },
        { href: 'proctor/', label: 'ติดตามการสอบวันนี้', step: 4, also: ['proctor/monitor.html'] },
      ] },
      { id: 'report', label: 'หลังสอบ', icon: 'chart', children: [
        { href: 'admin/incidents.html', label: 'เหตุการณ์ / Incident', step: 5 },
        { href: 'reports/', label: 'รายงานและวิเคราะห์ผล', step: 6 },
        { href: 'admin/staff.html', label: 'เจ้าหน้าที่และ Audit', step: 7 },
      ] });
    return items;
  }
  let n = 0;
  if (has('exam_author')) items.push({ href: 'author/', label: 'รายวิชาของฉัน', icon: 'book', step: ++n, also: ['author/subject.html', 'author/exam.html', 'author/grading.html'] });
  if (has('proctor')) items.push({ href: 'proctor/', label: 'ติดตามการสอบวันนี้', icon: 'eye', step: ++n, also: ['proctor/monitor.html'] });
  if (has('exam_author') || has('proctor')) items.push({ href: 'reports/', label: 'รายงาน', icon: 'chart', step: ++n });
  if (has('student')) items.push({ href: 'student/#exams', label: 'ข้อสอบ', icon: 'clipboard', step: ++n }, { href: 'student/#results', label: 'ผลคะแนนสอบ', icon: 'award', step: ++n });
  return items;
}
const normPath = (p) => p.replace(/\/index\.html$/, '/');
// Marks `current` on the role menu from the page URL (exact page first, then sub-pages listed in `also`).
function markCurrent(items, base) {
  const here = normPath(location.pathname), hash = location.hash || '';
  const abs = (h) => new URL(base + h, location.href);
  const flat = items.flatMap((i) => i.children || [i]);
  const exact = flat.filter((i) => { const u = abs(i.href); return normPath(u.pathname) === here && (!u.hash || u.hash === (hash || '#exams')); });
  const hit = exact[0] || flat.find((i) => (i.also || []).some((a) => normPath(abs(a).pathname) === here));
  for (const i of flat) i.current = i === hit;
  for (const i of flat) i.href = base + i.href;
  return items;
}
// Page-specific entries (tabs such as CLO / คลังข้อสอบ) that the role menu does not already cover.
function pageItems(nav, mainItems) {
  const covered = new Set(mainItems.flatMap((i) => i.children || [i]).map((i) => new URL(i.href, location.href).href));
  return nav.flatMap((n) => n.children || [n]).filter((n) => !/^←/.test(String(n.label)) && n.href !== '#'
    && !(n.href && n.href !== '#' && covered.has(new URL(n.href, location.href).href)));
}

// "Do you want to sign out?" — signs out only after the user confirms.
let signOutBusy = false;
async function confirmSignOut(onSignOut) {
  if (signOutBusy || document.querySelector('dialog[open]')) return;
  const form = await openDialog('ท่านต้องการออกจากระบบหรือไม่?',
    el('p', { class: 'muted', style: 'margin:0' }, 'ระบบจะสิ้นสุดการใช้งาน NOES บนเบราว์เซอร์นี้ และกลับไปที่หน้าเข้าสู่ระบบ การเข้าใช้งานครั้งถัดไปต้องยืนยันตัวตนด้วยบัญชี Google ของวิทยาลัยอีกครั้ง'),
    'ยืนยันออกจากระบบ', 'btn-danger', { cancelLabel: 'ยกเลิก' });
  if (!form) return;
  signOutBusy = true;
  const btn = document.querySelector('.topbar-user .btn');
  if (btn) { btn.disabled = true; btn.lastChild.textContent = 'กำลังออกจากระบบ…'; }
  await onSignOut();
}
// Back/forward cache could show a signed-out page from memory: reload so the page guard checks the login again.
window.addEventListener('pageshow', (e) => { if (e.persisted && document.querySelector('.topbar')) location.reload(); });

// Builds the common page frame and returns the <main> element to fill.
// nav items: { href, label, current, icon? } or a group { label, icon?, id?, children: [items] }
export function renderShell({ identity, nav = [], onSignOut }) {
  const root = document.getElementById('app');
  clear(root);
  bindShellListeners();
  html.classList.toggle('nav-collapsed', !!store.get(NAV_KEY, false));
  html.classList.remove('nav-open');
  const roles = (identity.roles || []).map((r) => ROLE_LABELS[r] || r).join(' · ');
  const who = identity.profile.full_name || identity.profile.email;
  const groups = store.get(GROUP_KEY, {});
  currentRoles = identity.roles || [];
  const mainItems = markCurrent(roleMenu(identity.roles || []), assetBase());
  const local = pageItems(nav, mainItems);
  const currentMain = mainItems.flatMap((i) => i.children || [i]).find((i) => i.current);
  if (currentMain && local.length) currentMain.pages = local;
  const looseLocal = currentMain ? [] : local;   // no matching menu item: fall back to a separate section

  const toggle = el('button', { class: 'nav-toggle', type: 'button', 'aria-controls': 'sidenav', 'aria-label': 'เปิด/ปิดเมนู',
    title: 'เปิด/ปิดเมนู', onclick: () => (desktopMQ.matches ? setCollapsed(!html.classList.contains('nav-collapsed')) : setDrawer(!html.classList.contains('nav-open'))) },
  icon('menu', 22));
  const brand = () => el('a', { class: 'brand', href: './' },
    el('img', { class: 'brand-logo', src: `${assetBase()}img/logo.png`, alt: 'ตราวิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ', width: 52, height: 45 }),
    el('span', { class: 'brand-text' }, el('span', { class: 'brand-name' }, 'ระบบสอบออนไลน์ NOES'),
      el('span', { class: 'brand-sub' }, 'วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ')));
  const topbar = el('header', { class: 'topbar' }, toggle, brand(),
    el('div', { class: 'topbar-user' },
      el('span', { class: 'chip', title: `${roles} · ${who}` }, `${roles} · ${who}`),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => confirmSignOut(onSignOut), title: 'ออกจากระบบ' }, icon('logout', 18), el('span', { class: 'hide-xs' }, 'ออกจากระบบ'))));

  const link = (n, child = false) => {
    const label = String(n.label).replace(/^←\s*/, '');
    const a = el('a', { class: child ? 'nav-link nav-sub' : 'nav-link', href: n.href, 'aria-current': n.current ? 'page' : null, title: label,
      onclick: () => { if (!desktopMQ.matches) setDrawer(false); } },
    child ? null : icon(n.icon || guessIcon(n.label)), n.step ? el('span', { class: 'nav-step', 'aria-label': `ขั้นที่ ${n.step}` }, String(n.step)) : null,
    el('span', { class: 'nav-label' }, label));
    if (!n.pages?.length) return a;
    // the selected menu's own sections (tabs of this page) appear right under it as a sub-menu
    return [a, el('div', { class: `nav-pages${child ? ' deep' : ''}`, role: 'group', 'aria-label': `เมนูย่อยของ ${label}` },
      n.pages.map((pg, i) => el('a', { class: 'nav-link nav-sub nav-page', href: pg.href, 'aria-current': pg.current ? 'page' : null,
        title: String(pg.label), onclick: () => { if (!desktopMQ.matches) setDrawer(false); } },
      n.pages.length > 1 ? el('span', { class: 'nav-page-no', 'aria-hidden': 'true' }, String(i + 1)) : null, el('span', { class: 'nav-label' }, String(pg.label)))))];
  };
  const group = (g, i) => {
    const gid = g.id || `g${i}`;
    const active = g.children.some((c) => c.current);
    const open = active || groups[gid] !== false; // groups start open; the user's choice is remembered
    const sub = el('div', { class: 'nav-children', id: `nav-${gid}`, role: 'group' },
      el('div', { class: 'nav-children-inner' }, g.children.map((c) => link(c, true))));
    const head = el('button', { class: `nav-link nav-group${active ? ' has-current' : ''}`, type: 'button', 'aria-expanded': open ? 'true' : 'false',
      'aria-controls': `nav-${gid}`, title: g.label,
      onclick: () => {
        if (desktopMQ.matches && html.classList.contains('nav-collapsed')) { setCollapsed(false); if (head.getAttribute('aria-expanded') === 'true') return; }
        const now = head.getAttribute('aria-expanded') !== 'true';
        head.setAttribute('aria-expanded', String(now));
        groups[gid] = now; store.set(GROUP_KEY, groups);
      } },
    icon(g.icon || guessIcon(g.label)), el('span', { class: 'nav-label' }, g.label), el('span', { class: 'nav-caret' }, icon('chevron', 18)));
    return el('div', { class: 'nav-section' }, head, sub);
  };
  const sidenav = el('nav', { class: 'sidenav', id: 'sidenav', 'aria-label': 'เมนูหลัก' },
    el('div', { class: 'drawer-head' }, brand(),
      el('button', { class: 'nav-close', type: 'button', 'aria-label': 'ปิดเมนู', onclick: () => { setDrawer(false); toggle.focus(); } }, icon('close', 22))),
    el('div', { class: 'drawer-user' }, el('b', {}, who), el('span', { class: 'small muted' }, roles)),
    el('div', { class: 'nav-list' }, mainItems.map((n, i) => (n.children ? group(n, i) : link(n)))),
    looseLocal.length ? el('div', { class: 'nav-local' }, el('div', { class: 'nav-heading' }, el('span', { class: 'nav-label' }, 'ในหน้านี้')),
      el('div', { class: 'nav-list' }, looseLocal.map((n) => link(n)))) : null);
  const backdrop = el('div', { class: 'nav-backdrop', 'aria-hidden': 'true', onclick: () => setDrawer(false) });
  const main = el('main', { class: 'content', id: 'main' });
  const stepsHost = el('div', { class: 'page-steps-host', hidden: true });
  const column = el('div', { class: 'content-col' }, stepsHost, main);
  const wasCached = root.hasAttribute('data-cached-shell');
  root.removeAttribute('data-cached-shell');
  root.append(topbar, el('div', { class: 'shell' }, sidenav, backdrop, column));
  renderPageSteps(stepsHost, identity.roles || [], assetBase());
  if (wasCached) main.classList.add('no-enter');           // the frame was already on screen: only the content fades in
  main.classList.add('entering');                          // first content of the page rises in gently
  setTimeout(() => main.classList.remove('entering'), 1500);
  syncToggle();
  saveShell(root);
  return main;
}

export function loading(container, text = 'กำลังโหลด…') {
  clear(container).append(el('div', { class: 'card', 'aria-busy': 'true' }, el('div', { class: 'spinner', 'aria-hidden': 'true' }), el('p', { class: 'muted', style: 'text-align:center' }, text)));
}

// Modal dialog: resolves with the <form> when confirmed, null when cancelled.
export function openDialog(title, body, okLabel = 'บันทึก', okClass = 'btn-primary', { wide = false, cancel = true, cancelLabel = 'ยกเลิก' } = {}) {
  return new Promise((resolve) => {
    const form = el('form', { method: 'dialog' },
      el('div', { class: 'dialog-body' }, el('h2', {}, title), body),
      el('div', { class: 'dialog-actions' },
        cancel ? el('button', { class: 'btn btn-ghost', value: 'cancel', formnovalidate: true }, cancelLabel) : null,
        okLabel ? el('button', { class: `btn ${okClass}`, value: 'ok' }, okLabel) : null));
    const dlg = el('dialog', { style: wide ? 'width:min(920px,96vw)' : null }, form);
    document.body.append(dlg);
    dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'ok' ? form : null); dlg.remove(); });
    // smooth close: play the closing animation, then close (validation has already passed when submit fires)
    const smoothClose = (value) => {
      if (dlg.classList.contains('closing')) return;
      dlg.classList.add('closing');
      setTimeout(() => dlg.close(value), REDUCED_MOTION() ? 0 : 160);
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); smoothClose(e.submitter?.value || 'ok'); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); smoothClose('cancel'); });
    dlg.showModal();
  });
}

export async function askReason(title, okLabel = 'ยืนยัน', okClass = 'btn-primary', required = true) {
  const ta = el('textarea', { class: 'input', rows: 3, maxlength: 500, required });
  const form = await openDialog(title, el('label', { class: 'field' }, 'เหตุผล (บันทึกใน Audit Log)', ta), okLabel, okClass);
  return form ? ta.value.trim() : null;
}

export function queryParam(name) {
  return new URLSearchParams(location.search).get(name);
}

export const EXAM_STATUS = Object.freeze({
  draft: ['ร่าง', 'badge-neutral'], scheduled: ['กำหนดเวลาแล้ว', 'badge-info'], open: ['เปิดสอบ', 'badge-ok'],
  closed: ['ปิดสอบ', 'badge-warn'], archived: ['เก็บถาวร', 'badge-neutral'],
});
export function examStatusBadge(s) {
  const [label, cls] = EXAM_STATUS[s] || [s, 'badge-neutral'];
  return el('span', { class: `badge ${cls}` }, label);
}

export const QUESTION_TYPES = Object.freeze({
  mcq: 'ปรนัย (เลือก 1 คำตอบ)', multiple_response: 'เลือกหลายคำตอบ', true_false: 'ถูก / ผิด',
  matching: 'จับคู่', short_answer: 'ตอบสั้น', essay: 'อัตนัย',
});

// "2026-12-10T09:00" (Bangkok local input) <-> ISO
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
}
export function fromLocalInput(v) {
  return v ? new Date(v + ':00+07:00').toISOString() : null;
}
