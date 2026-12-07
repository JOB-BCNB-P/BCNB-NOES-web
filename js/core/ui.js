// Safe DOM helpers: every piece of text goes in through textContent, never innerHTML.

// node.append() that skips null/undefined/false (native append would insert the text "null")
const nativeAppend = Element.prototype.append;
function safeAppend(node) {
  node.append = (...children) => nativeAppend.apply(node, children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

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
  for (const c of children.flat()) {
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
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: onSignOut, title: 'ออกจากระบบ' }, icon('logout', 18), el('span', { class: 'hide-xs' }, 'ออกจากระบบ'))));

  const link = (n, child = false) => {
    const label = String(n.label).replace(/^←\s*/, '');
    return el('a', { class: child ? 'nav-link nav-sub' : 'nav-link', href: n.href, 'aria-current': n.current ? 'page' : null, title: label,
      onclick: () => { if (!desktopMQ.matches) setDrawer(false); } },
    child ? null : icon(n.icon || guessIcon(n.label)), el('span', { class: 'nav-label' }, label));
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
    el('div', { class: 'nav-list' }, nav.map((n, i) => (n.children ? group(n, i) : link(n)))));
  const backdrop = el('div', { class: 'nav-backdrop', 'aria-hidden': 'true', onclick: () => setDrawer(false) });
  const main = el('main', { class: 'content', id: 'main' });
  root.append(topbar, el('div', { class: 'shell' }, sidenav, backdrop, main));
  syncToggle();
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
