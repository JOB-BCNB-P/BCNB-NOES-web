// Admin: every exam across subjects (concurrent multi-subject overview).
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, cleanMessage } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, fmtDateTime, examStatusBadge, EXAM_STATUS } from '../core/ui.js';
import { adminNav } from './admin-nav.js';

const id = await requireAccess(['admin']);
const main = renderShell({ identity: id, onSignOut: () => signOut(), nav: adminNav('exams') });
loading(main);

const { data, error } = await supabase.from('v_exam_overview').select('*').order('first_start', { ascending: true, nullsFirst: false });
const state = { status: '', q: '' };

function draw() {
  const search = el('input', { class: 'input', type: 'search', placeholder: 'ค้นหารายวิชาหรือชื่อการสอบ', value: state.q, style: 'flex:1 1 260px', 'aria-label': 'ค้นหา' });
  const st = el('select', { class: 'input', 'aria-label': 'สถานะ' }, el('option', { value: '' }, 'ทุกสถานะ'),
    Object.entries(EXAM_STATUS).map(([k, [l]]) => el('option', { value: k, selected: state.status === k }, l)));
  const host = el('div');
  const redraw = () => {
    state.q = search.value; state.status = st.value;
    const q = state.q.toLowerCase();
    const rows = (data || []).filter((e) => (!state.status || e.status === state.status)
      && (!q || `${e.subject_code} ${e.subject_name} ${e.title}`.toLowerCase().includes(q)));
    clear(host).append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['รายวิชา', 'การสอบ', 'สถานะ', 'รอบแรก', 'รอบ', 'ผู้สอบ', 'ผู้คุมสอบ', 'ข้อ×ชุด', ''].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((e) => el('tr', {},
        el('td', {}, `${e.subject_code} ${e.subject_name}`), el('td', {}, e.title), el('td', {}, examStatusBadge(e.status)),
        el('td', { class: 'num small' }, fmtDateTime(e.first_start)), el('td', { class: 'num' }, String(e.schedule_count)),
        el('td', { class: 'num' }, String(e.examinee_count)), el('td', { class: 'num' }, String(e.proctor_count)),
        el('td', { class: 'num' }, `${e.questions_per_set}×${e.sets_count}`),
        el('td', {}, el('a', { class: 'btn btn-ghost btn-sm', href: `exam.html?id=${e.id}` }, 'จัดการ'))))))));
  };
  search.addEventListener('input', redraw); st.addEventListener('change', redraw);
  clear(main).append(el('h1', {}, 'การสอบทั้งหมด'),
    el('p', { class: 'muted small', style: 'margin:0' }, 'เปิดสอบหลายรายวิชาพร้อมกันได้ · แต่ละการสอบมีรอบสอบ ผู้สอบ และผู้คุมสอบของตนเอง · ผู้สอบในช่วงเวลาที่ทับซ้อนกันรวมไม่เกิน 200 คน'),
    el('div', { class: 'toolbar' }, search, st), host);
  redraw();
}

if (error) clear(main).append(el('div', { class: 'alert alert-error' }, cleanMessage(error.message)));
else draw();
