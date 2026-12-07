// Admin: incident reports (system disqualifications, proctor notes) — review, statement, decision.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, openDialog, fmtDateTime } from '../core/ui.js';
import { adminNav } from './admin-nav.js';

const id = await requireAccess(['admin']);
const main = renderShell({ identity: id, onSignOut: () => signOut(), nav: adminNav('incidents') });
const STATUS = { open: ['เปิด', 'badge-warn'], under_review: ['กำลังพิจารณา', 'badge-info'], closed: ['ปิดแล้ว', 'badge-neutral'] };
const CATEGORY = { disqualification: 'ยุติการสอบ (Strike 2/2)', note: 'หมายเหตุ', technical: 'ปัญหาทางเทคนิค', misconduct: 'พฤติกรรมไม่เหมาะสม', other: 'อื่น ๆ' };
const f = { status: 'open', category: '' };

async function draw() {
  loading(main);
  let q = supabase.from('incident_reports')
    .select('id, category, description, status, source, created_at, decision, student_statement, decided_at, exam_id, session_id, examinations(title, subjects(code, name_th)), exam_sessions(status, strike_count, students(student_code, profiles(full_name)))')
    .order('created_at', { ascending: false }).limit(300);
  if (f.status) q = q.eq('status', f.status);
  if (f.category) q = q.eq('category', f.category);
  const { data, error } = await q;
  const st = el('select', { class: 'input', 'aria-label': 'สถานะ' }, el('option', { value: '' }, 'ทุกสถานะ'), Object.entries(STATUS).map(([k, [l]]) => el('option', { value: k, selected: f.status === k }, l)));
  const cat = el('select', { class: 'input', 'aria-label': 'ประเภท' }, el('option', { value: '' }, 'ทุกประเภท'), Object.entries(CATEGORY).map(([k, l]) => el('option', { value: k, selected: f.category === k }, l)));
  st.addEventListener('change', () => { f.status = st.value; draw(); });
  cat.addEventListener('change', () => { f.category = cat.value; draw(); });
  clear(main).append(el('h1', {}, 'เหตุการณ์และ Incident Report'),
    el('p', { class: 'muted small', style: 'margin:0' }, 'บันทึกคำชี้แจงของนักศึกษาและผลการพิจารณา · การคืนสิทธิ์สอบทำที่หน้า "จัดการการสอบ" ส่วน Strike'),
    el('div', { class: 'toolbar' }, st, cat));
  if (error) return main.append(el('div', { class: 'alert alert-error' }, error.message));
  if (!data.length) return main.append(el('div', { class: 'card' }, 'ไม่มีรายการ'));
  main.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['เวลา', 'รายวิชา / การสอบ', 'นักศึกษา', 'ประเภท', 'ที่มา', 'สถานะ', ''].map((h) => el('th', {}, h)))),
    el('tbody', {}, data.map((r) => el('tr', {},
      el('td', { class: 'num small' }, fmtDateTime(r.created_at)),
      el('td', {}, el('div', { class: 'small muted' }, `${r.examinations?.subjects?.code || ''} ${r.examinations?.subjects?.name_th || ''}`), r.examinations?.title || '—'),
      el('td', {}, r.exam_sessions ? `${r.exam_sessions.students?.student_code || ''} ${r.exam_sessions.students?.profiles?.full_name || ''}` : '—'),
      el('td', {}, CATEGORY[r.category] || r.category),
      el('td', { class: 'small' }, { system: 'ระบบ', proctor: 'ผู้คุมสอบ', admin: 'ผู้ดูแลระบบ' }[r.source] || r.source),
      el('td', {}, el('span', { class: `badge ${(STATUS[r.status] || [])[1]}` }, (STATUS[r.status] || [r.status])[0])),
      el('td', {}, el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => open(r) }, 'พิจารณา'))))))));
}

async function open(r) {
  const { data: acts } = await supabase.from('incident_actions').select('action, note, created_at, profiles!incident_actions_actor_id_fkey(full_name, email)')
    .eq('incident_id', r.id).order('created_at');
  const status = el('select', { class: 'input' }, Object.entries(STATUS).map(([k, [l]]) => el('option', { value: k, selected: r.status === k }, l)));
  const statement = el('textarea', { class: 'input', rows: 3, maxlength: 3000 }, r.student_statement || '');
  const decision = el('textarea', { class: 'input', rows: 3, maxlength: 3000 }, r.decision || '');
  const form = await openDialog('พิจารณาเหตุการณ์', el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', { class: 'small' }, el('b', {}, CATEGORY[r.category] || r.category), ` · ${fmtDateTime(r.created_at)}`),
    el('pre', { class: 'small', style: 'white-space:pre-wrap;margin:0;background:var(--surface-2);padding:10px;border-radius:8px' }, r.description),
    r.exam_sessions ? el('p', { class: 'small', style: 'margin:0' }, `สถานะการสอบของนักศึกษา: ${r.exam_sessions.status} · Strike ${r.exam_sessions.strike_count}/2 · `,
      el('a', { href: `exam.html?id=${r.exam_id}` }, 'ไปหน้าจัดการการสอบ (ยกเลิก Strike/คืนสิทธิ์)')) : null,
    (acts || []).length ? el('details', {}, el('summary', { class: 'small' }, `ประวัติการดำเนินการ (${acts.length})`),
      el('ul', { class: 'small', style: 'margin:6px 0 0' }, acts.map((a) => el('li', {}, `${fmtDateTime(a.created_at)} · ${a.profiles?.full_name || a.profiles?.email || 'ระบบ'} · ${a.action}${a.note ? ` — ${a.note}` : ''}`)))) : null,
    el('label', { class: 'field' }, 'คำชี้แจงของนักศึกษา', statement),
    el('label', { class: 'field' }, 'ผลการพิจารณา (จำเป็นเมื่อปิดเรื่อง)', decision),
    el('label', { class: 'field', style: 'max-width:240px' }, 'สถานะ', status)), 'บันทึก', 'btn-primary', { wide: true });
  if (!form) return;
  try {
    await rpc('admin_update_incident', { p_incident_id: r.id, p_status: status.value, p_decision: decision.value || null, p_student_statement: statement.value || null });
    toast('บันทึกแล้ว', 'ok'); draw();
  } catch (e) { toast(e.message, 'error', 8000); }
}

draw();
