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

// Builds the common page frame and returns the <main> element to fill.
export function renderShell({ identity, nav = [], onSignOut }) {
  const root = document.getElementById('app');
  clear(root);
  const roles = (identity.roles || []).map((r) => ROLE_LABELS[r] || r).join(' · ');
  const topbar = el('header', { class: 'topbar' },
    el('a', { class: 'brand', href: '#' }, el('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'N'), el('span', { class: 'brand-name' }, 'NOES')),
    el('div', { class: 'topbar-user' },
      el('span', { class: 'chip' }, `${roles} · ${identity.profile.full_name || identity.profile.email}`),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: onSignOut }, 'ออกจากระบบ')));
  const sidenav = el('nav', { class: 'sidenav', 'aria-label': 'เมนูหลัก' },
    nav.map((n) => el('a', { href: n.href, 'aria-current': n.current ? 'page' : null }, n.label)));
  const main = el('main', { class: 'content', id: 'main' });
  root.append(topbar, el('div', { class: 'shell' }, sidenav, main));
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
