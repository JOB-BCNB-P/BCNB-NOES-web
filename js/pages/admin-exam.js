// Admin: one exam — status workflow, readiness, rounds (capacity), examinees, proctor assignments.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc, cleanMessage, writeResult } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, openDialog, askReason, queryParam, examStatusBadge, fmtDateTime,
  toLocalInput, fromLocalInput } from '../core/ui.js';
import { adminNav } from './admin-nav.js';
import { EVENT_LABELS } from '../core/anti-cheat.js';

const me = await requireAccess(['admin']);
const examId = queryParam('id');
const main = renderShell({ identity: me, onSignOut: () => signOut(), nav: adminNav('exams') });
const MAX_CONCURRENT = 200;
let exam, schedules = [];

async function draw() {
  loading(main);
  const e = await supabase.from('v_exam_overview').select('*').eq('id', examId).single();
  if (e.error) return clear(main).append(el('div', { class: 'alert alert-error' }, cleanMessage(e.error.message)));
  exam = e.data;
  const s = await supabase.from('v_schedule_load').select('*').eq('exam_id', examId).order('starts_at');
  schedules = s.data || [];
  clear(main).append(
    el('div', { class: 'toolbar', style: 'justify-content:space-between' },
      el('div', {}, el('div', { class: 'muted small' }, `${exam.subject_code} ${exam.subject_name}`), el('h1', {}, exam.title)),
      el('div', { class: 'toolbar' }, examStatusBadge(exam.status), statusActions(),
        el('a', { class: 'btn btn-ghost btn-sm', href: `../author/exam.html?id=${examId}` }, 'ดูข้อสอบ'),
        el('a', { class: 'btn btn-ghost btn-sm', href: `../proctor/monitor.html?exam=${examId}` }, 'ติดตามการสอบ'),
        el('a', { class: 'btn btn-ghost btn-sm', href: `../reports/?exam=${examId}#scores` }, 'รายงาน / ประกาศผล'))),
    await readiness(), roundsCard(), await examineesCard(), await proctorsCard(),
    await pendingCard(), await strikesCard(), await antiCheatCard());
}

function statusActions() {
  const act = (label, to, cls = 'btn-primary', needReason = false) => el('button', { class: `btn ${cls} btn-sm`, type: 'button', onclick: async () => {
    const reason = needReason ? await askReason(`${label}: ${exam.title}`, label, cls) : await askReason(`${label}: ${exam.title}`, label, cls, false);
    if (reason === null) return;
    try { await rpc('admin_set_exam_status', { p_exam_id: examId, p_status: to, p_reason: reason || null }); toast('เปลี่ยนสถานะแล้ว', 'ok'); draw(); }
    catch (err) { toast(err.message, 'error', 10000); }
  } }, label);
  switch (exam.status) {
    case 'draft': return act('กำหนดเวลาสอบ (ล็อกข้อสอบ)', 'scheduled');
    case 'scheduled': return el('div', { class: 'toolbar' }, act('เปิดสอบ', 'open'), act('กลับเป็นร่าง', 'draft', 'btn-ghost'));
    case 'open': return act('ปิดสอบ', 'closed', 'btn-danger');
    case 'closed': return el('div', { class: 'toolbar' }, act('เปิดสอบซ้ำ', 'open', 'btn-ghost', true), act('เก็บถาวร', 'archived', 'btn-ghost'));
    default: return null;
  }
}

async function readiness() {
  const card = el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:6px' }, el('h2', {}, 'ความพร้อมของข้อสอบ'));
  try {
    const rows = await rpc('validate_exam', { p_exam_id: examId });
    card.append(el('div', { class: 'toolbar', style: 'gap:6px 18px' }, rows.map((r) =>
      el('span', { class: 'small', style: `color:${r.ok ? 'var(--success)' : 'var(--critical)'}` }, `${r.ok ? '✓' : '✕'} ${r.message}`))));
  } catch (err) { card.append(el('div', { class: 'alert alert-error' }, err.message)); }
  return card;
}

// ---------------- rounds ----------------
function roundsCard() {
  const editable = ['draft', 'scheduled'].includes(exam.status);
  return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h2', {}, 'รอบสอบและห้องสอบ'),
      editable ? el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => editRound(null) }, '+ เพิ่มรอบสอบ') : null),
    el('p', { class: 'muted small', style: 'margin:0' }, `ห้องละไม่เกิน 200 คน · ผู้สอบในช่วงเวลาที่ทับซ้อนกัน (ทุกวิชา) รวมไม่เกิน ${MAX_CONCURRENT} คน`),
    schedules.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['ห้อง', 'กลุ่ม', 'เปิดห้อง', 'เวลาสอบ', 'ลงทะเบียน/ความจุ', 'ผู้สอบพร้อมกันสูงสุด', ''].map((h) => el('th', {}, h)))),
      el('tbody', {}, schedules.map((s) => el('tr', {},
        el('td', {}, s.room || '—'), el('td', {}, s.class_group || '—'),
        el('td', { class: 'num small' }, fmtDateTime(s.access_opens_at || s.starts_at)),
        el('td', { class: 'num small' }, `${fmtDateTime(s.starts_at)} – ${fmtDateTime(s.ends_at).split(' ').pop()}`),
        el('td', { class: 'num' }, `${s.registered} / ${s.capacity}`),
        el('td', {}, el('span', { class: `badge ${s.peak_concurrent > MAX_CONCURRENT * 0.9 ? 'badge-warn' : 'badge-ok'}` }, `${s.peak_concurrent} / ${MAX_CONCURRENT}`)),
        el('td', {}, editable ? el('div', { class: 'toolbar', style: 'gap:6px;flex-wrap:nowrap' },
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => editRound(s) }, 'แก้ไข'),
          s.registered ? null : el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => deleteRound(s) }, 'ลบ')) : null))))))
      : el('p', { class: 'muted', style: 'margin:0' }, 'ยังไม่มีรอบสอบ'));
}

async function editRound(s) {
  const room = el('input', { class: 'input', value: s?.room || '', maxlength: 100 });
  const group = el('input', { class: 'input', value: s?.class_group || '', maxlength: 50 });
  const start = el('input', { class: 'input', type: 'datetime-local', required: true, value: toLocalInput(s?.starts_at) });
  const end = el('input', { class: 'input', type: 'datetime-local', required: true, value: toLocalInput(s?.ends_at) });
  const opens = el('input', { class: 'input', type: 'datetime-local', value: toLocalInput(s?.access_opens_at) });
  const cap = el('input', { class: 'input', type: 'number', min: 1, max: 200, required: true, value: s?.capacity ?? 200 });
  const form = await openDialog(s ? 'แก้ไขรอบสอบ' : 'เพิ่มรอบสอบ', el('div', { class: 'form-grid' },
    el('label', { class: 'field' }, 'ห้องสอบ', room), el('label', { class: 'field' }, 'กลุ่มเรียน', group),
    el('label', { class: 'field' }, 'เวลาเริ่มสอบ', start), el('label', { class: 'field' }, 'เวลาสิ้นสุด', end),
    el('label', { class: 'field' }, 'เวลาเปิดห้องสอบ (เว้นว่าง = เวลาเริ่มสอบ)', opens), el('label', { class: 'field' }, 'ความจุ (≤ 200)', cap)));
  if (!form) return;
  const row = { exam_id: examId, room: room.value.trim() || null, class_group: group.value.trim() || null, starts_at: fromLocalInput(start.value),
    ends_at: fromLocalInput(end.value), access_opens_at: fromLocalInput(opens.value), capacity: Number(cap.value) };
  const { error } = s ? writeResult(await supabase.from('examination_schedules').update(row).eq('id', s.id).select('id')) : await supabase.from('examination_schedules').insert(row);
  if (error) toast(cleanMessage(error.message), 'error', 10000); else { toast('บันทึกรอบสอบแล้ว', 'ok'); draw(); }
}

async function deleteRound(s) {
  const form = await openDialog('ลบรอบสอบ', el('p', {}, `ลบรอบสอบห้อง ${s.room || '—'} เวลา ${fmtDateTime(s.starts_at)}?`), 'ลบ', 'btn-danger');
  if (!form) return;
  const { error } = await supabase.from('examination_schedules').delete().eq('id', s.id);
  if (error) toast(cleanMessage(error.message), 'error'); else draw();
}

// ---------------- examinees ----------------
async function examineesCard() {
  const { data } = await supabase.from('exam_sessions')
    .select('id, set_no, status, schedule_id, students(student_code, class_group, year_level, profiles(full_name, email))').eq('exam_id', examId).order('created_at');
  const rows = data || [];
  const roomOf = (sid) => schedules.find((s) => s.id === sid)?.room || '—';
  const editable = ['draft', 'scheduled'].includes(exam.status);
  return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h2', {}, `ผู้มีสิทธิ์สอบ (${rows.length} คน)`),
      editable && schedules.length ? el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: register }, '+ เลือกนักศึกษา') : null),
    rows.length ? el('div', { class: 'table-wrap', style: 'max-height:420px;overflow:auto' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['รหัส', 'ชื่อ-สกุล', 'ชั้นปี / ห้องเรียน', 'ห้องสอบ', 'ชุด', 'สถานะ', ''].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((r) => el('tr', {},
        el('td', { class: 'num' }, r.students?.student_code), el('td', {}, r.students?.profiles?.full_name || r.students?.profiles?.email),
        el('td', {}, [r.students?.year_level ? `ปี ${r.students.year_level}` : null, r.students?.class_group].filter(Boolean).join(' ห้อง ') || '—'), el('td', {}, roomOf(r.schedule_id)), el('td', { class: 'num' }, String(r.set_no ?? '—')),
        el('td', { class: 'small' }, r.status),
        el('td', {}, r.status === 'not_started' && editable ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => {
          const reason = await askReason(`ยกเลิกการลงทะเบียน ${r.students?.student_code}`, 'ยกเลิกการลงทะเบียน', 'btn-danger');
          if (!reason) return;
          try { await rpc('admin_unregister_examinee', { p_session_id: r.id, p_reason: reason }); draw(); } catch (err) { toast(err.message, 'error'); }
        } }, 'ยกเลิก') : null))))))
      : el('p', { class: 'muted', style: 'margin:0' }, schedules.length ? 'ยังไม่มีผู้ลงทะเบียน' : 'เพิ่มรอบสอบก่อนลงทะเบียนผู้สอบ'));
}

// Choose examinees: pick year level (and room), then tick names from the list. Pasting codes is still possible.
async function register() {
  const [{ data: studs, error }, { data: taken }] = await Promise.all([
    supabase.from('students').select('student_code, class_group, year_level, cohort, profiles(full_name, email, status)')
      .eq('active', true).order('year_level', { ascending: true, nullsFirst: false }).order('student_code').limit(5000),
    supabase.from('exam_sessions').select('students(student_code)').eq('exam_id', examId),
  ]);
  if (error) return toast(cleanMessage(error.message), 'error');
  const already = new Set((taken || []).map((t) => t.students?.student_code));
  const all = (studs || []).filter((x) => x.profiles?.status !== 'suspended');
  const years = [...new Set(all.map((x) => x.year_level).filter(Boolean))].sort();
  const picked = new Set();

  const round = el('select', { class: 'input', required: true }, schedules.map((s) => el('option', { value: s.id }, `${s.room || '—'} · ${fmtDateTime(s.starts_at)} · ว่าง ${s.capacity - s.registered}`)));
  const year = el('select', { class: 'input' }, el('option', { value: '' }, 'ทุกชั้นปี'),
    years.map((y) => el('option', { value: String(y) }, `ชั้นปีที่ ${y}`)), el('option', { value: 'none' }, 'ยังไม่ระบุชั้นปี'));
  if (years.length) year.value = String(years[0]);
  const room = el('select', { class: 'input' });
  const search = el('input', { class: 'input', type: 'search', placeholder: 'ค้นหารหัส / ชื่อ' });
  const allBox = el('input', { type: 'checkbox', 'aria-label': 'เลือกทั้งหมดที่แสดง' });
  const listHost = el('div', { class: 'pick-list', role: 'group', 'aria-label': 'รายชื่อนักศึกษา' });
  const count = el('div', { class: 'pick-count' });
  const codes = el('textarea', { class: 'input', rows: 3, placeholder: 'หนึ่งรหัสต่อบรรทัด หรือคั่นด้วยจุลภาค' });

  const inYear = () => all.filter((x) => !year.value || (year.value === 'none' ? !x.year_level : String(x.year_level) === year.value));
  const fillRooms = () => {
    const rooms = [...new Set(inYear().map((x) => (x.class_group || '').toUpperCase()).filter(Boolean))].sort();
    room.replaceChildren(el('option', { value: '' }, 'ทุกห้อง'), ...rooms.map((r) => el('option', { value: r }, `ห้อง ${r}`)));
  };
  const visible = () => {
    const q = search.value.trim().toLowerCase();
    return inYear().filter((x) => (!room.value || (x.class_group || '').toUpperCase() === room.value)
      && (!q || x.student_code.toLowerCase().includes(q) || (x.profiles?.full_name || '').toLowerCase().includes(q)));
  };
  const seat = () => { const s = schedules.find((r) => r.id === round.value); return s ? s.capacity - s.registered : 0; };
  const paintCount = () => {
    const extra = codes.value.split(/[\s,;]+/).filter(Boolean).length;
    const n = picked.size + extra;
    count.textContent = `เลือกแล้ว ${n} คน · ห้องสอบว่าง ${seat()} ที่`;
    count.classList.toggle('over', n > seat());
  };
  const paint = () => {
    const rows = visible();
    const free = rows.filter((x) => !already.has(x.student_code));
    allBox.checked = free.length > 0 && free.every((x) => picked.has(x.student_code));
    allBox.indeterminate = !allBox.checked && free.some((x) => picked.has(x.student_code));
    listHost.replaceChildren(...(rows.length ? rows.map((x) => {
      const done = already.has(x.student_code);
      const cb = el('input', { type: 'checkbox', checked: done || picked.has(x.student_code), disabled: done });
      cb.addEventListener('change', () => { cb.checked ? picked.add(x.student_code) : picked.delete(x.student_code); paint(); });
      return el('label', { class: `pick-row${done ? ' done' : ''}` }, cb,
        el('span', { class: 'num pick-code' }, x.student_code),
        el('span', { class: 'pick-name' }, x.profiles?.full_name || x.profiles?.email || '—'),
        el('span', { class: 'small muted pick-group' }, [x.year_level ? `ปี ${x.year_level}` : null, x.class_group ? `ห้อง ${x.class_group}` : null].filter(Boolean).join(' ') || '—'),
        done ? el('span', { class: 'badge badge-ok' }, 'ลงทะเบียนแล้ว') : null);
    }) : [el('div', { class: 'muted', style: 'padding:14px' }, all.length ? 'ไม่พบนักศึกษาตามเงื่อนไข' : 'ยังไม่มีนักศึกษาในระบบ — เพิ่มที่เมนูจัดการผู้ใช้งาน')]));
    paintCount();
  };
  allBox.addEventListener('change', () => { for (const x of visible()) if (!already.has(x.student_code)) allBox.checked ? picked.add(x.student_code) : picked.delete(x.student_code); paint(); });
  year.addEventListener('change', () => { fillRooms(); paint(); });
  [room, round].forEach((x) => x.addEventListener('change', paint));
  search.addEventListener('input', paint);
  codes.addEventListener('input', paintCount);
  fillRooms(); paint();

  const form = await openDialog('เลือกนักศึกษาเข้าสอบ', el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'รอบสอบ', round), el('label', { class: 'field' }, '1. ชั้นปี', year),
      el('label', { class: 'field' }, '2. ห้อง', room), el('label', { class: 'field' }, 'ค้นหา', search)),
    el('div', { class: 'pick-head' }, el('label', { class: 'check', style: 'margin:0' }, allBox, '3. เลือกทั้งหมดที่แสดง'), count),
    listHost,
    el('details', {}, el('summary', { class: 'small' }, 'หรือวางรหัสนักศึกษาเพิ่มเติม'), el('div', { style: 'margin-top:8px' }, codes)),
    el('p', { class: 'muted small', style: 'margin:0' }, 'ระบบแบ่งชุดข้อสอบให้เท่า ๆ กัน และตรวจความจุห้องกับเพดานผู้สอบพร้อมกันก่อนบันทึก')),
  'ลงทะเบียนผู้ที่เลือก', 'btn-primary', { wide: true });
  if (!form) return;
  const chosen = [...new Set([...picked, ...codes.value.split(/[\s,;]+/).filter(Boolean)])];
  if (!chosen.length) return toast('ยังไม่ได้เลือกนักศึกษา', 'error');
  try {
    const res = await rpc('admin_register_examinees', { p_exam_id: examId, p_schedule_id: round.value, p_student_codes: chosen });
    const ok = res.filter((r) => r.ok).length;
    toast(`ลงทะเบียนสำเร็จ ${ok} คน · ไม่สำเร็จ ${res.length - ok} คน`, ok === res.length ? 'ok' : 'error', 8000);
    if (ok !== res.length) {
      await openDialog('รายการที่ลงทะเบียนไม่สำเร็จ', el('div', { class: 'table-wrap', style: 'max-height:360px;overflow:auto' }, el('table', { class: 'data' },
        el('thead', {}, el('tr', {}, el('th', {}, 'รหัส'), el('th', {}, 'เหตุผล'))),
        el('tbody', {}, res.filter((r) => !r.ok).map((r) => el('tr', {}, el('td', { class: 'num' }, r.student_code), el('td', {}, r.message)))))), null);
    }
    draw();
  } catch (err) { toast(err.message, 'error', 10000); }
}

// ---------------- proctors ----------------
async function proctorsCard() {
  const { data } = await supabase.from('proctor_assignments')
    .select('id, schedule_id, valid_from, valid_to, revoked_at, can_extend_time, can_unlock, can_confirm_strike, profiles!proctor_assignments_proctor_id_fkey(full_name, email)')
    .eq('exam_id', examId).order('created_at');
  const rows = data || [];
  const roomOf = (sid) => (sid ? schedules.find((s) => s.id === sid)?.room || 'รอบที่ระบุ' : 'ทุกรอบ');
  return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h2', {}, 'ผู้คุมสอบ'),
      el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: assign, disabled: !schedules.length }, '+ มอบหมายผู้คุมสอบ')),
    el('p', { class: 'muted small', style: 'margin:0' }, 'ผู้คุมสอบเห็นเฉพาะการสอบนี้ และเฉพาะช่วงเวลาที่มอบหมาย (ค่าเริ่มต้น: 30 นาทีก่อนเปิดห้อง ถึง 60 นาทีหลังสอบเสร็จ)'),
    rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['ผู้คุมสอบ', 'รอบ', 'ช่วงเวลามอบหมาย', 'สิทธิ์', 'สถานะ', ''].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((r) => el('tr', {},
        el('td', {}, r.profiles?.full_name || r.profiles?.email), el('td', {}, roomOf(r.schedule_id)),
        el('td', { class: 'num small' }, `${fmtDateTime(r.valid_from)} – ${fmtDateTime(r.valid_to)}`),
        el('td', { class: 'small' }, [r.can_extend_time && 'เพิ่มเวลา', r.can_unlock && 'ปลดล็อก', r.can_confirm_strike && 'ยืนยัน Strike'].filter(Boolean).join(' · ')),
        el('td', {}, el('span', { class: `badge ${r.revoked_at ? 'badge-neutral' : 'badge-ok'}` }, r.revoked_at ? 'ยกเลิกแล้ว' : 'มอบหมายอยู่')),
        el('td', {}, r.revoked_at ? null : el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => {
          const reason = await askReason('ยกเลิกการมอบหมายผู้คุมสอบ', 'ยกเลิกการมอบหมาย', 'btn-danger');
          if (!reason) return;
          try { await rpc('admin_revoke_proctor', { p_assignment_id: r.id, p_reason: reason }); draw(); } catch (err) { toast(err.message, 'error'); }
        } }, 'ยกเลิก'))))))) : el('p', { class: 'muted', style: 'margin:0' }, 'ยังไม่ได้มอบหมายผู้คุมสอบ'));
}

async function assign() {
  const { data: people } = await supabase.from('v_admin_users').select('id, email, full_name').contains('roles', ['proctor']).eq('status', 'active').order('email');
  if (!people?.length) return toast('ยังไม่มีผู้ใช้ที่มีบทบาทผู้คุมสอบ', 'error');
  const who = el('select', { class: 'input', required: true }, people.map((p) => el('option', { value: p.id }, `${p.full_name || ''} ${p.email}`)));
  const round = el('select', { class: 'input' }, el('option', { value: '' }, 'ทุกรอบของการสอบนี้'), schedules.map((s) => el('option', { value: s.id }, `${s.room || '—'} · ${fmtDateTime(s.starts_at)}`)));
  const from = el('input', { class: 'input', type: 'datetime-local' });
  const to = el('input', { class: 'input', type: 'datetime-local' });
  const perms = ['ext', 'unlock', 'strike'].map((k) => el('input', { type: 'checkbox', checked: true, value: k }));
  const form = await openDialog('มอบหมายผู้คุมสอบ', el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'ผู้คุมสอบ', who), el('label', { class: 'field' }, 'รอบสอบ', round),
      el('label', { class: 'field' }, 'เริ่มมอบหมาย (เว้นว่าง = อัตโนมัติ)', from), el('label', { class: 'field' }, 'สิ้นสุด (เว้นว่าง = อัตโนมัติ)', to)),
    el('div', {}, el('label', { class: 'check' }, perms[0], 'เพิ่มเวลาได้'), el('label', { class: 'check' }, perms[1], 'ปลดล็อก Session ได้'),
      el('label', { class: 'check' }, perms[2], 'ยืนยัน Strike ได้'))), 'มอบหมาย');
  if (!form) return;
  try {
    await rpc('admin_assign_proctor', { p_exam_id: examId, p_proctor_id: who.value, p_schedule_id: round.value || null,
      p_valid_from: fromLocalInput(from.value), p_valid_to: fromLocalInput(to.value),
      p_can_extend_time: perms[0].checked, p_can_unlock: perms[1].checked, p_can_confirm_strike: perms[2].checked });
    toast('มอบหมายแล้ว', 'ok'); draw();
  } catch (err) { toast(err.message, 'error', 8000); }
}

// ---------------------------------------------------------------- anti-cheating (Phase 6)
const studentOf = (sess) => sess ? `${sess.students?.student_code || ''} ${sess.students?.profiles?.full_name || ''}`.trim() : '—';

async function pendingCard() {
  const { data } = await supabase.from('exam_events')
    .select('id, event_type, client_ts, server_ts, duration_ms, meta, exam_sessions(students(student_code, profiles(full_name)))')
    .eq('exam_id', examId).eq('review_status', 'pending_review').order('server_ts', { ascending: false }).limit(200);
  const rows = data || [];
  const review = (ev, confirm) => async () => {
    const note = confirm ? await askReason(`ยืนยันเหตุการณ์: ${EVENT_LABELS[ev.event_type] || ev.event_type}`, 'ยืนยัน (นับเป็น Strike)', 'btn-danger', false)
      : await askReason('ไม่ยืนยันเหตุการณ์ (ระบุเหตุผล)', 'ไม่ยืนยัน', 'btn-primary');
    if (note === null) return;
    try {
      const r = await rpc('proctor_review_event', { p_event_id: ev.id, p_confirm: confirm, p_note: note || null });
      toast(confirm ? `ยืนยันแล้ว · Strike ${r.strike_count}/2${r.session_status === 'terminated_due_to_misconduct' ? ' · ยุติการสอบ' : ''}` : 'บันทึกการไม่ยืนยันแล้ว', 'ok', 6000);
      draw();
    } catch (err) { toast(err.message, 'error', 8000); }
  };
  return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
    el('h2', {}, `เหตุการณ์รอพิจารณา (${rows.length})`),
    el('p', { class: 'muted small', style: 'margin:0' }, 'เหตุการณ์เหล่านี้ยังไม่นับเป็น Strike จนกว่าผู้คุมสอบหรือผู้ดูแลระบบจะยืนยัน'),
    rows.length ? el('div', { class: 'table-wrap', style: 'max-height:360px;overflow:auto' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['เวลา', 'นักศึกษา', 'เหตุการณ์', 'ระยะเวลา', ''].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((ev) => el('tr', {},
        el('td', { class: 'num small' }, fmtDateTime(ev.client_ts || ev.server_ts)), el('td', {}, studentOf(ev.exam_sessions)),
        el('td', {}, EVENT_LABELS[ev.event_type] || ev.event_type, ev.meta?.key ? el('span', { class: 'muted small' }, ` (${ev.meta.key})`) : null),
        el('td', { class: 'num' }, ev.duration_ms != null ? `${Math.round(ev.duration_ms / 1000)} วินาที` : '—'),
        el('td', {}, el('div', { class: 'toolbar', style: 'gap:6px;flex-wrap:nowrap' },
          el('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: review(ev, true) }, 'ยืนยัน'),
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: review(ev, false) }, 'ไม่ยืนยัน'))))))))
      : el('p', { class: 'muted', style: 'margin:0' }, 'ไม่มีเหตุการณ์รอพิจารณา'));
}

async function strikesCard() {
  const { data } = await supabase.from('exam_disciplinary_actions')
    .select('id, strike_no, decided_by_type, evidence, status, revoke_reason, created_at, exam_sessions(status, students(student_code, profiles(full_name)))')
    .eq('exam_id', examId).order('created_at', { ascending: false });
  const rows = data || [];
  const revoke = (a) => async () => {
    const reason = el('textarea', { class: 'input', rows: 3, required: true, minlength: 5, maxlength: 500 });
    const reinstate = el('input', { type: 'checkbox', checked: true });
    const extra = el('input', { class: 'input', type: 'number', min: 0, max: 600, value: 0, style: 'width:120px' });
    const dq = a.exam_sessions?.status === 'terminated_due_to_misconduct';
    const form = await openDialog(`ยกเลิก Strike ${a.strike_no}/2 — ${studentOf(a.exam_sessions)}`, el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
      el('p', { class: 'small', style: 'margin:0' }, `เหตุการณ์: ${a.evidence?.label || '—'} · บันทึกโดย${a.decided_by_type === 'system' ? 'ระบบ (Auto-Strike)' : 'ผู้คุมสอบ'}`),
      el('label', { class: 'field' }, 'เหตุผล / ผลการพิจารณา (บันทึกใน Audit Log)', reason),
      dq ? el('label', { class: 'check' }, reinstate, 'คืนสิทธิ์ให้กลับเข้าสอบต่อ') : null,
      dq ? el('label', { class: 'field' }, 'เพิ่มเวลา (นาที)', extra) : null), 'ยกเลิก Strike', 'btn-danger');
    if (!form) return;
    try {
      const r = await rpc('admin_revoke_strike', { p_action_id: a.id, p_reason: reason.value.trim(), p_reinstate: dq && reinstate.checked, p_extra_minutes: Number(extra.value) || 0 });
      toast(r.reinstated ? 'ยกเลิก Strike และคืนสิทธิ์สอบแล้ว' : 'ยกเลิก Strike แล้ว', 'ok'); draw();
    } catch (err) { toast(err.message, 'error', 8000); }
  };
  return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
    el('h2', {}, 'Strike และการตัดสิทธิ์'),
    el('p', { class: 'muted small', style: 'margin:0' }, 'ครั้งที่ 1 = คำเตือน · ครั้งที่ 2 = ยุติการสอบ · ยกเลิก Strike/คืนสิทธิ์ได้เฉพาะผู้ดูแลระบบ พร้อมเหตุผล'),
    rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['เวลา', 'นักศึกษา', 'ครั้งที่', 'เหตุการณ์', 'ผู้บันทึก', 'สถานะ', ''].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((a) => el('tr', {},
        el('td', { class: 'num small' }, fmtDateTime(a.created_at)), el('td', {}, studentOf(a.exam_sessions)),
        el('td', { class: 'num' }, `${a.strike_no}/2`), el('td', {}, a.evidence?.label || '—'),
        el('td', { class: 'small' }, a.decided_by_type === 'system' ? 'ระบบ' : 'ผู้คุมสอบ'),
        el('td', {}, a.status === 'revoked' ? el('span', { class: 'badge badge-neutral', title: a.revoke_reason || '' }, 'ยกเลิกแล้ว')
          : el('span', { class: `badge ${a.strike_no === 2 ? 'badge-bad' : 'badge-warn'}` }, a.strike_no === 2 ? 'ยุติการสอบ' : 'คำเตือน')),
        el('td', {}, a.status === 'active' ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: revoke(a) }, 'ยกเลิก Strike') : null))))))
      : el('p', { class: 'muted', style: 'margin:0' }, 'ยังไม่มี Strike'));
}

const TECHNICAL = new Set(['window_blur', 'network_disconnect', 'orientation_change']);
const PENDING_ONLY = new Set(['print_screen_key']); // may count as a strike only after a proctor confirms
const WEIGHT_KEYS = ['tab_switch', 'window_blur', 'exit_fullscreen', 'copy_attempt', 'paste_attempt', 'paste_attempt_essay',
  'cut_attempt', 'context_menu', 'keyboard_shortcut', 'print_screen_key', 'drag_drop', 'network_disconnect', 'page_reload',
  'multiple_device_login', 'suspicious_session'];
const STRIKE_KEYS = ['tab_switch', 'exit_fullscreen', 'copy_attempt', 'paste_attempt', 'paste_attempt_essay', 'cut_attempt',
  'keyboard_shortcut', 'drag_drop', 'print_screen_key', 'multiple_device_login'];

async function antiCheatCard() {
  const { data: c } = await supabase.from('anti_cheat_settings').select('*').eq('exam_id', examId).maybeSingle();
  const card = el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' }, el('h2', {}, 'ตั้งค่าการป้องกันการทุจริต'));
  if (!c) { card.append(el('p', { class: 'muted', style: 'margin:0' }, 'ไม่พบการตั้งค่า')); return card; }
  const label = (k) => EVENT_LABELS[k] || ({ multiple_device_login: 'เข้าสอบหลายอุปกรณ์', suspicious_session: 'Session น่าสงสัย' })[k] || k;
  const weights = Object.fromEntries(WEIGHT_KEYS.map((k) => [k, el('input', { class: 'input', type: 'number', min: 0, max: 999, value: c.event_weights?.[k] ?? 0, style: 'width:90px', 'aria-label': `คะแนน ${label(k)}` })]));
  const th = Object.fromEntries(['medium', 'high', 'critical'].map((k) => [k, el('input', { class: 'input', type: 'number', min: 1, max: 999, value: c.risk_thresholds?.[k], style: 'width:90px' })]));
  const policy = el('input', { type: 'checkbox', checked: c.strike_policy_enabled });
  const fs = el('input', { type: 'checkbox', checked: c.fullscreen_required });
  const minTab = el('input', { class: 'input', type: 'number', min: 0, max: 600, value: c.tab_switch_min_seconds, style: 'width:90px' });
  const strike = Object.fromEntries(STRIKE_KEYS.map((k) => [k, el('input', { type: 'checkbox', checked: c.strike_event_types.includes(k) })]));
  const auto = Object.fromEntries(STRIKE_KEYS.map((k) => [k, el('input', { type: 'checkbox', checked: c.auto_strike_event_types.includes(k), disabled: TECHNICAL.has(k) || PENDING_ONLY.has(k),
    title: PENDING_ONLY.has(k) ? 'ใช้แบบรอพิจารณาเท่านั้น' : null })]));
  const lockSecs = el('input', { class: 'input', type: 'number', min: 0, max: 600, value: c.leave_lock_seconds ?? 0, style: 'width:90px',
    'aria-label': 'ล็อกชั่วคราวกี่วินาที' });
  const strict = el('input', { type: 'checkbox', checked: c.strike_policy_enabled && c.auto_strike_event_types.includes('tab_switch') });
  // strict leave mode = leaving the page is an Auto-Strike: 1st → lock + warning, 2nd → disqualified
  const applyStrict = () => {
    if (strict.checked) {
      policy.checked = true; strike.tab_switch.checked = true; auto.tab_switch.checked = true;
      if (Number(minTab.value) > 1) minTab.value = 1;
      if (!Number(lockSecs.value)) lockSecs.value = 10;
    } else { auto.tab_switch.checked = false; lockSecs.value = 0; }
  };
  strict.addEventListener('change', applyStrict);
  const save = async () => {
    try {
      await rpc('admin_save_anticheat', { p_exam_id: examId, p: {
        event_weights: Object.fromEntries(Object.entries(weights).map(([k, i]) => [k, Number(i.value) || 0])),
        risk_thresholds: Object.fromEntries(Object.entries(th).map(([k, i]) => [k, Number(i.value)])),
        strike_policy_enabled: policy.checked, fullscreen_required: fs.checked, tab_switch_min_seconds: Number(minTab.value) || 0,
        leave_lock_seconds: Number(lockSecs.value) || 0,
        strike_event_types: STRIKE_KEYS.filter((k) => strike[k].checked),
        auto_strike_event_types: STRIKE_KEYS.filter((k) => auto[k].checked && strike[k].checked),
      } });
      toast('บันทึกการตั้งค่าแล้ว', 'ok'); draw();
    } catch (err) { toast(err.message, 'error', 8000); }
  };
  card.append(
    el('div', {}, el('label', { class: 'check' }, policy, 'เปิดใช้มาตรการ 2 Strike'), el('label', { class: 'check' }, fs, 'บังคับโหมดเต็มจอ (อุปกรณ์ที่รองรับ)')),
    el('div', { class: 'strict-box' },
      el('label', { class: 'check', style: 'font-weight:600' }, strict, '🔒 โหมดเข้มงวด: ออกจากหน้าข้อสอบ (สลับแอป/แท็บ) = ล็อกทันที และครั้งที่ 2 หมดสิทธิ์สอบ'),
      el('ul', { class: 'small', style: 'margin:0;padding-left:20px' },
        el('li', {}, 'ใช้ได้ทั้ง iPhone, iPad, Android และคอมพิวเตอร์ — ระบบรู้เมื่อนักศึกษากลับมาที่หน้าข้อสอบ (ห้ามการสลับแอปไม่ได้ แต่บันทึกและลงโทษได้)'),
        el('li', {}, 'ครั้งที่ 1: หน้าจอล็อกพร้อมนับถอยหลัง เซิร์ฟเวอร์ไม่รับคำตอบจนหมดเวลา เวลาสอบยังเดินต่อ'),
        el('li', {}, 'ครั้งที่ 2: ยุติการสอบทันที ผู้คุมสอบที่มีสิทธิ์ "ยืนยัน Strike" คืนสิทธิ์ได้หากตรวจแล้วไม่ได้ตั้งใจ'),
        el('li', {}, 'หน้าจอผู้คุมสอบขึ้นกระดิ่ง 🔔 / ไซเรน 🚨 ที่ชื่อนักศึกษา และมีเสียงแจ้งเตือนที่เครื่องผู้คุมสอบ')),
      el('label', { class: 'field', style: 'max-width:360px' }, 'ล็อกชั่วคราวกี่วินาที (ครั้งที่ 1)', lockSecs)),
    el('label', { class: 'field', style: 'max-width:360px' }, 'สลับหน้าจอนานกว่ากี่วินาทีจึงส่งให้พิจารณา', minTab),
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['เหตุการณ์', 'นับเป็น Strike (รอพิจารณา)', 'Auto-Strike (ไม่ต้องรอ)'].map((h) => el('th', {}, h)))),
      el('tbody', {}, STRIKE_KEYS.map((k) => el('tr', {}, el('td', {}, label(k)), el('td', {}, strike[k]), el('td', {}, auto[k])))))),
    el('p', { class: 'muted small', style: 'margin:0' }, 'เหตุการณ์ทางเทคนิค (Window Blur, อินเทอร์เน็ตหลุด, หมุนจอ) และการกด Print Screen นับเป็น Strike อัตโนมัติไม่ได้ ระบบตรวจซ้ำที่เซิร์ฟเวอร์ · Print Screen ตรวจได้เฉพาะบน Windows เท่านั้น ส่วนการจับภาพแบบอื่นตรวจจับไม่ได้'),
    el('details', {}, el('summary', {}, 'คะแนนความเสี่ยงและเกณฑ์ (Risk Score)'),
      el('div', { style: 'display:flex;flex-direction:column;gap:10px;margin-top:10px' },
        el('div', { class: 'toolbar' }, el('label', { class: 'field' }, 'ปานกลาง ≥', th.medium), el('label', { class: 'field' }, 'สูง ≥', th.high), el('label', { class: 'field' }, 'วิกฤต ≥', th.critical)),
        el('div', { class: 'form-grid' }, WEIGHT_KEYS.map((k) => el('label', { class: 'field' }, label(k), weights[k]))),
        el('p', { class: 'muted small', style: 'margin:0' }, 'Risk Score เป็นเครื่องมือช่วยคัดกรอง ไม่ใช่หลักฐานยืนยันการทุจริต'))),
    el('div', {}, el('button', { class: 'btn btn-primary', type: 'button', onclick: save }, 'บันทึกการตั้งค่า')));
  return card;
}

draw();
