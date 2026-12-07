// Admin overview: users by role/status and recent staff activity.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, fmtDateTime, ROLE_LABELS } from '../core/ui.js';
import { adminNav } from './admin-nav.js';

const id = await requireAccess(['admin']);
const main = renderShell({ identity: id, onSignOut: () => signOut(), nav: adminNav('home') });
loading(main);

const [users, logs] = await Promise.all([
  supabase.from('v_admin_users').select('roles, status, active_sessions'),
  supabase.from('staff_activity_logs').select('created_at, actor_email, action_type, result').order('seq', { ascending: false }).limit(10),
]);

clear(main).append(el('h1', {}, 'ภาพรวมระบบ'));
if (users.error) main.append(el('div', { class: 'alert alert-error' }, users.error.message));
else {
  const u = users.data;
  const count = (fn) => u.filter(fn).length;
  const cards = [
    ['ผู้ใช้งานทั้งหมด', u.length],
    ['กำลังใช้งาน (12 ชม.)', count((x) => x.active_sessions > 0)],
    ['รออนุมัติ', count((x) => x.status === 'pending')],
    ['ถูกระงับ', count((x) => x.status === 'suspended')],
    ...Object.keys(ROLE_LABELS).map((r) => [ROLE_LABELS[r], count((x) => (x.roles || []).includes(r))]),
  ];
  main.append(el('div', { class: 'form-grid' }, cards.map(([label, n]) =>
    el('div', { class: 'card' }, el('div', { class: 'muted small' }, label), el('div', { class: 'num', style: 'font-size:28px;font-weight:700' }, n)))));
}

main.append(el('h2', {}, 'กิจกรรมล่าสุดของเจ้าหน้าที่'));
if (logs.error) main.append(el('div', { class: 'alert alert-error' }, logs.error.message));
else {
  const tbody = el('tbody', {}, logs.data.map((l) => el('tr', {},
    el('td', { class: 'num' }, fmtDateTime(l.created_at)), el('td', {}, l.actor_email || 'ระบบ'),
    el('td', {}, l.action_type), el('td', {}, l.result))));
  main.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['เวลา', 'ผู้ดำเนินการ', 'กิจกรรม', 'ผล'].map((h) => el('th', {}, h)))), tbody)));
}
