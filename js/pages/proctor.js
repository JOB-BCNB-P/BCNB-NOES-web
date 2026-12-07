// Proctor / admin: today's exams that the caller may monitor, several subjects at once.
import { requireAccess, signOut } from '../core/auth.js';
import { rpc } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, fmtDateTime, fmtTime, examStatusBadge } from '../core/ui.js';

const RISK_TH = Object.freeze({ low: 'ต่ำ', medium: 'ปานกลาง', high: 'สูง', critical: 'วิกฤต' });

const id = await requireAccess(['proctor', 'admin']);
const isAdmin = id.roles.includes('admin');
const main = renderShell({
  identity: id, onSignOut: () => signOut(),
  nav: [
    { href: './', label: 'ติดตามการสอบวันนี้', current: true },
    { href: '../reports/#anticheat', label: 'รายงาน Anti-Cheating' },
    ...(isAdmin ? [{ href: '../admin/', label: '← ผู้ดูแลระบบ' }] : []),
  ],
});
let timer;

async function draw() {
  if (!main.firstChild) loading(main);
  let rows;
  try { rows = await rpc('monitor_overview'); } catch (e) { clear(main).append(el('div', { class: 'alert alert-error' }, e.message)); return; }
  const tot = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
  clear(main).append(
    el('div', {}, el('h1', {}, 'ติดตามการสอบวันนี้'),
      el('p', { class: 'muted small', style: 'margin:4px 0 0' }, isAdmin ? 'ทุกรายวิชาที่สอบวันนี้หรือกำลังเปิดสอบ' : 'เฉพาะการสอบที่ได้รับมอบหมายและอยู่ในช่วงเวลาที่มอบหมาย')),
    el('div', { class: 'tiles' },
      tile('กำลังสอบ', tot('in_progress'), 'info'), tile('ส่งแล้ว', tot('submitted'), 'ok'), tile('ยังไม่เข้าสอบ', tot('not_started')),
      tile('ออฟไลน์', tot('offline'), tot('offline') ? 'warn' : null), tile('หมดสิทธิ์สอบ', tot('disqualified'), tot('disqualified') ? 'bad' : null),
      tile('รอพิจารณา', tot('pending_events'), tot('pending_events') ? 'warn' : null)));
  if (!rows.length) { main.append(el('div', { class: 'card' }, 'วันนี้ไม่มีการสอบที่ท่านติดตามได้')); return; }
  for (const r of rows) {
    main.append(el('a', { class: 'card exam-card', href: `monitor.html?exam=${r.exam_id}` },
      el('div', { class: 'toolbar', style: 'justify-content:space-between' },
        el('div', {}, el('div', { class: 'muted small' }, `${r.subject_code} ${r.subject_name}`), el('h2', {}, r.exam_title)),
        examStatusBadge(r.exam_status)),
      el('div', { class: 'small muted' }, `${fmtDateTime(r.first_start)}–${fmtTime(r.last_end)} น. · ${r.rooms || '—'}`),
      el('div', { class: 'mini-stats' },
        stat('ผู้มีสิทธิ์', r.registered), stat('กำลังสอบ', r.in_progress), stat('ส่งแล้ว', r.submitted),
        stat('ยังไม่เข้า', r.not_started), stat('ออฟไลน์', r.offline, r.offline ? 'warn' : ''),
        stat('ระงับ', r.locked, r.locked ? 'warn' : ''), stat('หมดสิทธิ์', r.disqualified, r.disqualified ? 'bad' : ''),
        stat('รอพิจารณา', r.pending_events, r.pending_events ? 'warn' : ''), stat('แจ้งเตือน', r.open_alerts, r.open_alerts ? 'warn' : '')),
      el('div', { class: 'risk-bar', title: 'ระดับความเสี่ยง (เครื่องมือคัดกรอง ไม่ใช่หลักฐาน)' },
        ['low', 'medium', 'high', 'critical'].map((k) => el('span', { class: `rb rb-${k}`, style: `flex:${r[`risk_${k}`] || 0}`,
          title: `${RISK_TH[k]}: ${r[`risk_${k}`] || 0} คน` }, r[`risk_${k}`] ? String(r[`risk_${k}`]) : ''))),
      el('div', { class: 'risk-legend', 'aria-label': 'คำอธิบายระดับความเสี่ยง' },
        ['low', 'medium', 'high', 'critical'].map((k) => el('span', { class: `lg-${k}` }, `${RISK_TH[k]} ${r[`risk_${k}`] || 0}`)))));
  }
}

function tile(label, value, tone) {
  return el('div', { class: `tile${tone ? ` tile-${tone}` : ''}` }, el('div', { class: 'tile-v num' }, String(value)), el('div', { class: 'small' }, label));
}
function stat(label, value, tone = '') {
  return el('div', { class: `ms ${tone}` }, el('b', { class: 'num' }, String(value ?? 0)), el('span', {}, label));
}

draw();
timer = setInterval(() => { if (document.visibilityState === 'visible') draw(); }, 30_000);
window.addEventListener('pagehide', () => clearInterval(timer));
