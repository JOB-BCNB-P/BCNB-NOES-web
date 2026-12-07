// Admin: staff monitoring dashboard, staff activity timeline, admin audit trail, integrity check.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, fmtDateTime, fmtDate } from '../core/ui.js';
import { toCSV } from '../core/monitor-util.js';
import { adminNav } from './admin-nav.js';

const id = await requireAccess(['admin']);
const main = renderShell({ identity: id, onSignOut: () => signOut(), nav: adminNav('staff') });
const PAGE = 100;
const ACTIONS = {
  login: 'เข้าสู่ระบบ', logout: 'ออกจากระบบ', monitor_open: 'เปิดหน้าติดตามการสอบ', view_student: 'ดูข้อมูลนักศึกษา',
  warn_student: 'ส่งคำเตือนนักศึกษา', session_lock: 'ระงับ Session', session_unlock: 'ปลดล็อก Session',
  device_change_allowed: 'อนุญาตเปลี่ยนเครื่อง', extend_time: 'เพิ่มเวลา (รายคน)', extend_time_room: 'เพิ่มเวลา (ทั้งห้อง)',
  note_add: 'บันทึกหมายเหตุ', alert_ack: 'รับทราบการแจ้งเตือน', event_confirm: 'ยืนยันเหตุการณ์', event_dismiss: 'ไม่ยืนยันเหตุการณ์',
  strike_revoke: 'ยกเลิก Strike', session_reinstate: 'คืนสิทธิ์สอบ', incident_update: 'พิจารณา Incident', export: 'Export ข้อมูล',
  anticheat_configure: 'ตั้งค่า Anti-Cheating', suspicious_unlocks: 'แจ้งเตือน: ปลดล็อกหลายครั้ง',
};
const f = { days: 7, tab: 'staff', actor: '', action: '', from: '', to: '', suspiciousOnly: false, page: 0 };

async function draw() {
  loading(main);
  let d;
  try { d = await rpc('staff_dashboard', { p_days: f.days }); } catch (e) { clear(main).append(el('div', { class: 'alert alert-error' }, e.message)); return; }
  const days = el('select', { class: 'input', 'aria-label': 'ช่วงเวลา' }, [[1, 'วันนี้'], [7, '7 วัน'], [30, '30 วัน'], [90, '90 วัน']].map(([v, l]) => el('option', { value: v, selected: f.days === v }, l)));
  days.addEventListener('change', () => { f.days = Number(days.value); draw(); });
  const t = (label, v, tone) => el('div', { class: `tile${tone ? ` tile-${tone}` : ''}` }, el('div', { class: 'tile-v num' }, String(v ?? 0)), el('div', { class: 'small' }, label));
  const maxDay = Math.max(1, ...d.per_day.map((x) => x.actions));
  clear(main).append(
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h1', {}, 'เจ้าหน้าที่และ Audit Trail'),
      el('div', { class: 'toolbar' }, days, el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: verify }, 'ตรวจความสมบูรณ์ของ Log'))),
    el('div', { class: 'tiles' },
      t('ผู้คุมสอบ', d.proctors), t('ผู้ดูแลระบบ', d.admins), t('ผู้จัดทำข้อสอบ', d.authors), t('กำลังใช้งานตอนนี้', d.active_now, 'info'),
      t('การเข้าสู่ระบบ', d.logins), t('ปลดล็อก Session', d.unlocks), t('เพิ่มเวลา', d.extends), t('Export ข้อมูล', d.exports),
      t('เปลี่ยนคะแนน', d.score_changes, d.score_changes ? 'warn' : null), t('แก้ไขข้อมูลสำคัญ', d.important_changes)),
    el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:8px' }, el('h2', {}, 'จำนวนการดำเนินการต่อวัน'),
      d.per_day.length ? el('div', { class: 'daybars' }, d.per_day.map((x) => el('div', { class: 'daybar', title: `${fmtDate(x.day)}: ${x.actions}` },
        el('span', { style: `height:${Math.round((x.actions / maxDay) * 100)}%` }), el('small', {}, String(x.actions)), el('em', {}, x.day.slice(5)))))
        : el('p', { class: 'muted small', style: 'margin:0' }, 'ยังไม่มีข้อมูล')),
    el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:8px' },
      el('h2', {}, `กิจกรรมที่ควรตรวจสอบ (${d.suspicious.length})`),
      el('p', { class: 'muted small', style: 'margin:0' }, 'ระบบเพียงแจ้งให้ตรวจสอบ ไม่ใช่การตัดสินว่าเจ้าหน้าที่กระทำผิด'),
      d.suspicious.length ? el('div', { class: 'table-wrap', style: 'max-height:280px;overflow:auto' }, el('table', { class: 'data' },
        el('thead', {}, el('tr', {}, ['เวลา', 'ผู้ดำเนินการ', 'กิจกรรม', 'เหตุผลที่แจ้ง'].map((h) => el('th', {}, h)))),
        el('tbody', {}, d.suspicious.map((s) => el('tr', {}, el('td', { class: 'num small' }, fmtDateTime(s.at)),
          el('td', {}, el('a', { href: '#', onclick: (e) => { e.preventDefault(); f.actor = s.actor || ''; f.tab = 'staff'; f.page = 0; drawLog(); } }, s.actor || 'ระบบ')),
          el('td', {}, ACTIONS[s.what] || s.what), el('td', { class: 'small' }, s.reason || '—'))))))
        : el('p', { class: 'muted small', style: 'margin:0' }, 'ไม่พบ')),
    el('div', { id: 'log' }));
  drawLog();
}

async function drawLog() {
  const host = document.getElementById('log');
  const tabs = el('div', { class: 'toolbar', role: 'tablist' }, [['staff', 'Staff Activity Timeline'], ['audit', 'Admin Audit Log (ก่อน/หลังเปลี่ยนแปลง)']].map(([k, l]) =>
    el('button', { class: `btn btn-sm ${f.tab === k ? 'btn-primary' : 'btn-ghost'}`, type: 'button', role: 'tab', 'aria-selected': f.tab === k ? 'true' : 'false',
      onclick: () => { f.tab = k; f.page = 0; drawLog(); } }, l)));
  const actor = el('input', { class: 'input', type: 'search', placeholder: 'อีเมลผู้ดำเนินการ', value: f.actor, 'aria-label': 'ผู้ดำเนินการ' });
  const action = f.tab === 'staff'
    ? el('select', { class: 'input', 'aria-label': 'ประเภทกิจกรรม' }, el('option', { value: '' }, 'ทุกกิจกรรม'), Object.entries(ACTIONS).map(([k, l]) => el('option', { value: k, selected: f.action === k }, l)))
    : el('select', { class: 'input', 'aria-label': 'ตาราง' }, el('option', { value: '' }, 'ทุกตาราง'),
      ['profiles', 'user_roles', 'role_permissions', 'examinations', 'examination_schedules', 'questions', 'exam_questions', 'exam_results',
        'anti_cheat_settings', 'proctor_assignments', 'incident_reports', 'exam_disciplinary_actions', 'exam_sessions', 'system_settings']
        .map((k) => el('option', { value: k, selected: f.action === k }, k)));
  const from = el('input', { class: 'input', type: 'date', value: f.from, 'aria-label': 'ตั้งแต่วันที่' });
  const to = el('input', { class: 'input', type: 'date', value: f.to, 'aria-label': 'ถึงวันที่' });
  const susp = el('input', { type: 'checkbox', checked: f.suspiciousOnly });
  const apply = () => { Object.assign(f, { actor: actor.value.trim(), action: action.value, from: from.value, to: to.value, suspiciousOnly: susp.checked, page: 0 }); drawLog(); };
  const out = el('div');
  clear(host).append(el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' }, tabs,
    el('div', { class: 'toolbar' }, actor, action, from, to, el('label', { class: 'check', style: 'margin:0' }, susp, f.tab === 'staff' ? 'เฉพาะที่ถูกแจ้ง' : 'เฉพาะที่ควรตรวจสอบ'),
      el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: apply }, 'ค้นหา'),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: exportLog }, 'Export CSV')), out));
  const { data, error } = await query().range(f.page * PAGE, f.page * PAGE + PAGE - 1);
  if (error) return out.append(el('div', { class: 'alert alert-error' }, error.message));
  out.append(f.tab === 'staff' ? staffTable(data) : auditTable(data),
    el('div', { class: 'toolbar' },
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: f.page === 0, onclick: () => { f.page--; drawLog(); } }, '← ก่อนหน้า'),
      el('span', { class: 'small muted' }, `หน้า ${f.page + 1}`),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: data.length < PAGE, onclick: () => { f.page++; drawLog(); } }, 'ถัดไป →')));
}

function query(cols) {
  let q = f.tab === 'staff'
    ? supabase.from('staff_activity_logs').select(cols || 'seq, created_at, actor_email, actor_role, action_type, exam_id, session_id, ip_address, user_agent, details, result')
    : supabase.from('admin_audit_logs').select(cols || 'seq, created_at, actor_email, table_name, action, record_id, reason, suspicious, suspicious_reason, before_data, after_data');
  if (f.actor) q = q.ilike('actor_email', `%${f.actor}%`);
  if (f.action) q = f.tab === 'staff' ? q.eq('action_type', f.action) : q.eq('table_name', f.action);
  if (f.from) q = q.gte('created_at', `${f.from}T00:00:00+07:00`);
  if (f.to) q = q.lte('created_at', `${f.to}T23:59:59+07:00`);
  if (f.suspiciousOnly) q = f.tab === 'staff' ? q.eq('result', 'flagged') : q.eq('suspicious', true);
  return q.order('seq', { ascending: false });
}

function staffTable(rows) {
  return el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['#', 'เวลา', 'ผู้ดำเนินการ', 'บทบาท', 'กิจกรรม', 'รายละเอียด', 'IP', 'ผล'].map((h) => el('th', {}, h)))),
    el('tbody', {}, rows.map((r) => el('tr', {}, el('td', { class: 'num small' }, String(r.seq)), el('td', { class: 'num small' }, fmtDateTime(r.created_at)),
      el('td', {}, el('a', { href: '#', onclick: (e) => { e.preventDefault(); f.actor = r.actor_email || ''; f.page = 0; drawLog(); } }, r.actor_email || 'ระบบ')),
      el('td', { class: 'small' }, r.actor_role || '—'), el('td', {}, ACTIONS[r.action_type] || r.action_type),
      el('td', { class: 'small', style: 'max-width:340px;word-break:break-word' }, summarize(r.details)),
      el('td', { class: 'num small' }, r.ip_address || '—'),
      el('td', {}, el('span', { class: `badge ${r.result === 'flagged' ? 'badge-warn' : r.result === 'success' ? 'badge-ok' : 'badge-bad'}` }, r.result)))))));
}

function auditTable(rows) {
  return el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['#', 'เวลา', 'ผู้ดำเนินการ', 'ตาราง', 'การกระทำ', 'เหตุผล', 'ควรตรวจสอบ', ''].map((h) => el('th', {}, h)))),
    el('tbody', {}, rows.map((r) => el('tr', {}, el('td', { class: 'num small' }, String(r.seq)), el('td', { class: 'num small' }, fmtDateTime(r.created_at)),
      el('td', {}, r.actor_email || 'ระบบ'), el('td', { class: 'small' }, r.table_name), el('td', {}, r.action),
      el('td', { class: 'small' }, r.reason || '—'),
      el('td', {}, r.suspicious ? el('span', { class: 'badge badge-warn', title: r.suspicious_reason || '' }, r.suspicious_reason || 'ใช่') : ''),
      el('td', {}, el('details', {}, el('summary', { class: 'small' }, 'ก่อน/หลัง'),
        el('pre', { class: 'small diff' }, diff(r.before_data, r.after_data)))))))));
}

function summarize(d) {
  if (!d || typeof d !== 'object') return '';
  return Object.entries(d).filter(([, v]) => v !== null && v !== '').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ').slice(0, 300);
}
function diff(a, b) {
  const keys = [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter((k) => k !== 'updated_at');
  return keys.filter((k) => JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k]))
    .map((k) => `${k}: ${JSON.stringify(a?.[k] ?? null)} → ${JSON.stringify(b?.[k] ?? null)}`).join('\n') || '(ไม่มีการเปลี่ยนแปลงค่า)';
}

async function exportLog() {
  const { data, error } = await query().limit(5000);
  if (error) return toast(error.message, 'error');
  try { await rpc('log_export', { p_kind: f.tab === 'staff' ? 'staff_activity_csv' : 'admin_audit_csv', p_exam_id: null, p_rows: data.length }); }
  catch (e) { return toast(e.message, 'error'); }
  const csv = f.tab === 'staff'
    ? toCSV(['seq', 'เวลา', 'ผู้ดำเนินการ', 'บทบาท', 'กิจกรรม', 'exam_id', 'session_id', 'IP', 'User Agent', 'รายละเอียด', 'ผล'],
      data.map((r) => [r.seq, fmtDateTime(r.created_at), r.actor_email, r.actor_role, r.action_type, r.exam_id, r.session_id, r.ip_address, r.user_agent, JSON.stringify(r.details), r.result]))
    : toCSV(['seq', 'เวลา', 'ผู้ดำเนินการ', 'ตาราง', 'การกระทำ', 'record_id', 'เหตุผล', 'ควรตรวจสอบ', 'การเปลี่ยนแปลง'],
      data.map((r) => [r.seq, fmtDateTime(r.created_at), r.actor_email, r.table_name, r.action, r.record_id, r.reason, r.suspicious ? r.suspicious_reason : '', diff(r.before_data, r.after_data)]));
  const a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `noes-${f.tab}-log.csv` });
  document.body.append(a); a.click(); a.remove();
}

async function verify() {
  try {
    const [s, a] = await Promise.all([rpc('verify_audit_chain', { p_table: 'staff_activity_logs' }), rpc('verify_audit_chain', { p_table: 'admin_audit_logs' })]);
    const probs = [...s.map((x) => `staff #${x.seq}: ${x.problem}`), ...a.map((x) => `audit #${x.seq}: ${x.problem}`)];
    if (!probs.length) toast('Log ทั้งสองชุดสมบูรณ์ ไม่พบการแก้ไขย้อนหลัง (Hash Chain ถูกต้อง)', 'ok', 8000);
    else toast(`พบปัญหา ${probs.length} รายการ: ${probs.slice(0, 3).join(' · ')}`, 'error', 15000);
  } catch (e) { toast(e.message, 'error'); }
}

draw();
