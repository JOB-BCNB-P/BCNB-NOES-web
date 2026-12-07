// Admin user management: list, add/edit, roles, suspend/activate, revoke sessions, CSV import.
// All writes go through SECURITY DEFINER RPCs that re-check user.manage and write the audit trail.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, fmtDateTime, icon, ROLE_LABELS, STATUS_LABELS } from '../core/ui.js';
import { parseCSV, toUserRecords, userCsvTemplate } from '../core/csv.js';
import { adminNav } from './admin-nav.js';

const me = await requireAccess(['admin']);
const main = renderShell({ identity: me, onSignOut: () => signOut(), nav: adminNav('users') });

const PAGE = 50;
let users = [];
const state = { q: '', role: '', status: '', year: '', room: '', page: 0 };
const groupText = (u) => [u.year_level ? `ปี ${u.year_level}` : null, u.class_group ? (u.year_level ? `ห้อง ${u.class_group}` : u.class_group) : null].filter(Boolean).join(' ') || '—';

const STATUS_BADGE = { active: 'badge-ok', pending: 'badge-warn', suspended: 'badge-bad' };

async function load() {
  loading(main);
  const { data, error } = await supabase.from('v_admin_users').select('*').order('email');
  if (error) { clear(main).append(el('div', { class: 'alert alert-error' }, error.message)); return; }
  users = data;
  draw();
}

function filtered() {
  const q = state.q.trim().toLowerCase();
  return users.filter((u) =>
    (!q || [u.email, u.full_name, u.student_code].some((v) => (v || '').toLowerCase().includes(q))) &&
    (!state.role || (u.roles || []).includes(state.role)) &&
    (!state.status || u.status === state.status) &&
    (!state.year || String(u.year_level || '') === state.year) &&
    (!state.room || (u.class_group || '').toUpperCase() === state.room));
}

function draw() {
  const search = el('input', { class: 'input', type: 'search', placeholder: 'ค้นหาอีเมล ชื่อ หรือรหัสนักศึกษา', value: state.q, 'aria-label': 'ค้นหาผู้ใช้งาน', style: 'flex:1 1 260px' });
  search.addEventListener('input', () => { state.q = search.value; state.page = 0; drawTable(); });
  const roleSel = el('select', { class: 'input', 'aria-label': 'กรองตามบทบาท' },
    el('option', { value: '' }, 'ทุกบทบาท'), Object.entries(ROLE_LABELS).map(([k, v]) => el('option', { value: k, selected: state.role === k }, v)));
  roleSel.addEventListener('change', () => { state.role = roleSel.value; state.page = 0; drawTable(); });
  const statusSel = el('select', { class: 'input', 'aria-label': 'กรองตามสถานะ' },
    el('option', { value: '' }, 'ทุกสถานะ'), Object.entries(STATUS_LABELS).map(([k, v]) => el('option', { value: k, selected: state.status === k }, v)));
  statusSel.addEventListener('change', () => { state.status = statusSel.value; state.page = 0; drawTable(); });
  const yearSel = el('select', { class: 'input', 'aria-label': 'กรองตามชั้นปี' }, el('option', { value: '' }, 'ทุกชั้นปี'),
    [1, 2, 3, 4, 5, 6].map((y) => el('option', { value: String(y), selected: state.year === String(y) }, `ชั้นปีที่ ${y}`)));
  yearSel.addEventListener('change', () => { state.year = yearSel.value; state.page = 0; drawTable(); });
  const rooms = [...new Set(users.map((u) => (u.class_group || '').toUpperCase()).filter(Boolean))].sort();
  const roomSel = el('select', { class: 'input', 'aria-label': 'กรองตามห้อง' }, el('option', { value: '' }, 'ทุกห้อง'),
    rooms.map((r) => el('option', { value: r, selected: state.room === r }, `ห้อง ${r}`)));
  roomSel.addEventListener('change', () => { state.room = roomSel.value; state.page = 0; drawTable(); });

  clear(main).append(
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h1', {}, 'จัดการผู้ใช้งาน'),
      el('div', { class: 'toolbar' },
        el('button', { class: 'btn btn-ghost', type: 'button', onclick: promoteYear }, 'เลื่อนชั้นปี'),
        el('button', { class: 'btn btn-ghost', type: 'button', onclick: openImport }, 'นำเข้าจากไฟล์ CSV'),
        el('button', { class: 'btn btn-primary', type: 'button', onclick: () => openUser(null) }, '+ เพิ่มผู้ใช้งาน'))),
    el('p', { class: 'muted small', style: 'margin:0' }, 'ผู้ใช้ต้องได้รับการลงทะเบียนที่นี่ก่อนจึงเข้าสู่ระบบได้ · ระบบผูกบัญชี Google ให้อัตโนมัติเมื่อผู้ใช้เข้าสู่ระบบครั้งแรกด้วยอีเมลเดียวกัน'),
    el('div', { class: 'toolbar' }, search, roleSel, statusSel, yearSel, roomSel),
    el('div', { id: 'table-host' }));
  drawTable();
}

function drawTable() {
  const host = document.getElementById('table-host');
  const list = filtered();
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  state.page = Math.min(state.page, pages - 1);
  const slice = list.slice(state.page * PAGE, state.page * PAGE + PAGE);
  const tbody = el('tbody', {}, slice.map(row));
  clear(host).append(
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['อีเมล', 'ชื่อ-สกุล', 'บทบาท', 'รหัสนักศึกษา', 'ชั้นปี / ห้อง', 'สถานะ', 'เข้าใช้ล่าสุด', 'Session', 'การจัดการ'].map((h) => el('th', {}, h)))),
      tbody)),
    el('div', { class: 'toolbar', style: 'justify-content:space-between;margin-top:10px' },
      el('span', { class: 'muted small' }, `ทั้งหมด ${list.length} คน`),
      el('div', { class: 'toolbar' },
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: state.page === 0, onclick: () => { state.page--; drawTable(); } }, 'ก่อนหน้า'),
        el('span', { class: 'small' }, `หน้า ${state.page + 1} / ${pages}`),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: state.page >= pages - 1, onclick: () => { state.page++; drawTable(); } }, 'ถัดไป'))));
}

function row(u) {
  const self = u.id === me.profile.id;
  return el('tr', {},
    el('td', {}, u.email, u.has_signed_in ? null : el('div', { class: 'muted small' }, 'ยังไม่เคยเข้าสู่ระบบ')),
    el('td', {}, u.full_name || '—'),
    el('td', {}, (u.roles || []).map((r) => el('span', { class: 'badge badge-info', style: 'margin:0 4px 4px 0' }, ROLE_LABELS[r] || r))),
    el('td', { class: 'num' }, u.student_code || '—'),
    el('td', { class: 'small', style: 'white-space:nowrap' }, (u.roles || []).includes('student') ? groupText(u) : '—'),
    el('td', {}, el('span', { class: `badge ${STATUS_BADGE[u.status]}` }, STATUS_LABELS[u.status])),
    el('td', { class: 'num small' }, fmtDateTime(u.last_seen_at)),
    el('td', { class: 'num' }, String(u.active_sessions ?? 0)),
    el('td', {}, el('div', { class: 'toolbar', style: 'gap:6px;flex-wrap:nowrap' },
      el('a', { class: 'btn btn-ghost btn-sm btn-icon btn-eye', href: `preview.html?user=${u.id}`, title: `ดูมุมมองของ ${u.full_name || u.email}`,
        'aria-label': `ดูมุมมองของ ${u.full_name || u.email} (อ่านอย่างเดียว)` }, icon('eye', 18)),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openUser(u) }, 'แก้ไข'),
      u.status === 'suspended'
        ? el('button', { class: 'btn btn-outline btn-sm', type: 'button', onclick: () => setStatus(u, 'active') }, 'เปิดใช้งาน')
        : el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: self, onclick: () => setStatus(u, 'suspended') }, 'ระงับ'),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: !u.active_sessions, onclick: () => revoke(u) }, 'ยกเลิก Session'))));
}

// ---------- dialogs ----------
function dialog(title, body, okLabel, okClass = 'btn-primary') {
  return new Promise((resolve) => {
    const form = el('form', { method: 'dialog' },
      el('div', { class: 'dialog-body' }, el('h2', {}, title), body),
      el('div', { class: 'dialog-actions' },
        el('button', { class: 'btn btn-ghost', value: 'cancel', formnovalidate: true }, 'ยกเลิก'),
        el('button', { class: `btn ${okClass}`, value: 'ok' }, okLabel)));
    const dlg = el('dialog', {}, form);
    document.body.append(dlg);
    dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'ok' ? form : null); dlg.remove(); });
    dlg.showModal();
  });
}

async function askReason(title, okLabel, okClass) {
  const ta = el('textarea', { class: 'input', name: 'reason', required: true, rows: 3, maxlength: 500 });
  const form = await dialog(title, el('label', { class: 'field' }, 'เหตุผล (บันทึกใน Audit Log)', ta), okLabel, okClass);
  return form ? ta.value.trim() : null;
}

async function openUser(u) {
  const isNew = !u;
  const email = el('input', { class: 'input', type: 'email', required: true, value: u?.email || '', readonly: !isNew, pattern: '.+@bcn\\.ac\\.th$', title: 'ต้องเป็นอีเมล @bcn.ac.th' });
  const name = el('input', { class: 'input', value: u?.full_name || '', maxlength: 200 });
  const status = el('select', { class: 'input' }, Object.entries(STATUS_LABELS).map(([k, v]) => el('option', { value: k, selected: (u?.status || 'active') === k }, v)));
  const roleBoxes = Object.entries(ROLE_LABELS).map(([k, v]) => {
    const cb = el('input', { type: 'checkbox', value: k, checked: (u?.roles || []).includes(k) });
    return { k, cb, label: el('label', { class: 'check' }, cb, v) };
  });
  const code = el('input', { class: 'input', value: u?.student_code || '', maxlength: 30 });
  const program = el('input', { class: 'input', value: u?.program_code || '', maxlength: 30 });
  const group = el('input', { class: 'input', value: u?.class_group || '', maxlength: 30, placeholder: 'เช่น A หรือ B' });
  const year = el('select', { class: 'input' }, el('option', { value: '' }, '— ไม่ระบุ —'),
    [1, 2, 3, 4, 5, 6].map((y) => el('option', { value: String(y), selected: u?.year_level === y }, `ชั้นปีที่ ${y}`)));
  const cohort = el('input', { class: 'input', value: u?.cohort || '', maxlength: 10 });
  const studentBox = el('fieldset', {}, el('legend', {}, 'ข้อมูลนักศึกษา'),
    el('div', { class: 'form-grid' },
      el('label', { class: 'field' }, 'รหัสนักศึกษา *', code), el('label', { class: 'field' }, 'รหัสหลักสูตร', program),
      el('label', { class: 'field' }, 'ชั้นปี', year), el('label', { class: 'field' }, 'ห้อง', group), el('label', { class: 'field' }, 'รุ่น (ปีที่เข้าศึกษา)', cohort)));
  const syncStudent = () => studentBox.classList.toggle('hidden', !roleBoxes.find((r) => r.k === 'student').cb.checked);
  roleBoxes.forEach((r) => r.cb.addEventListener('change', syncStudent));
  syncStudent();
  const reason = el('input', { class: 'input', maxlength: 300, placeholder: 'เช่น ลงทะเบียนนักศึกษาใหม่ ภาคเรียนที่ 2' });

  const body = el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'อีเมล (@bcn.ac.th) *', email), el('label', { class: 'field' }, 'ชื่อ-สกุล', name)),
    el('fieldset', {}, el('legend', {}, 'บทบาท *'), roleBoxes.map((r) => r.label)),
    studentBox,
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'สถานะ', status), el('label', { class: 'field' }, 'เหตุผลการเปลี่ยนแปลง', reason)));

  const form = await dialog(isNew ? 'เพิ่มผู้ใช้งาน' : 'แก้ไขผู้ใช้งาน', body, 'บันทึก');
  if (!form) return;
  const roles = roleBoxes.filter((r) => r.cb.checked).map((r) => r.k);
  if (!roles.length) { toast('ต้องเลือกบทบาทอย่างน้อย 1 บทบาท', 'error'); return; }
  try {
    await rpc('admin_save_user', { p: {
      email: email.value.trim().toLowerCase(), full_name: name.value.trim(), roles, status: status.value,
      student_code: code.value.trim(), program_code: program.value.trim(), class_group: group.value.trim().toUpperCase(), year_level: year.value || null,
      cohort: cohort.value.trim(), reason: reason.value.trim(),
    } });
    toast('บันทึกแล้ว', 'ok');
    await load();
  } catch (e) {
    toast(e.message, 'error', 7000);
  }
}

// Move a cohort up one year when THAT group starts its new academic year (each year group has its own term dates).
async function promoteYear() {
  const cohorts = [...new Set(users.map((u) => u.cohort).filter(Boolean))].sort();
  const cohort = el('select', { class: 'input' }, el('option', { value: '' }, 'ทุกรุ่น'), cohorts.map((c) => el('option', { value: c }, `รุ่น ${c}`)));
  const from = el('select', { class: 'input' }, [1, 2, 3, 4, 5].map((y) => el('option', { value: String(y) }, `ชั้นปีที่ ${y}`)));
  const to = el('select', { class: 'input' }, [2, 3, 4, 5, 6].map((y) => el('option', { value: String(y) }, `ชั้นปีที่ ${y}`)));
  const count = el('div', { class: 'alert alert-info' });
  const recount = () => {
    const n = users.filter((u) => u.year_level === Number(from.value) && (!cohort.value || u.cohort === cohort.value) && u.status !== 'suspended').length;
    count.textContent = `จะเลื่อนนักศึกษา ${n} คน จากชั้นปีที่ ${from.value} เป็นชั้นปีที่ ${to.value}`;
  };
  from.addEventListener('change', () => { to.value = String(Math.min(6, Number(from.value) + 1)); recount(); });
  [to, cohort].forEach((x) => x.addEventListener('change', recount));
  recount();
  const reason = el('input', { class: 'input', required: true, minlength: 3, maxlength: 300, placeholder: 'เช่น เปิดภาคเรียนปีการศึกษาใหม่ของรุ่น 2568' });
  const form = await dialog('เลื่อนชั้นปี', el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('p', { class: 'small muted', style: 'margin:0' }, 'แต่ละชั้นปีเปิด–ปิดภาคเรียนไม่ตรงกัน จึงเลื่อนทีละรุ่นเมื่อรุ่นนั้นเริ่มปีการศึกษาใหม่ ห้อง (A/B) ไม่เปลี่ยน'),
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'รุ่น', cohort), el('label', { class: 'field' }, 'จาก', from), el('label', { class: 'field' }, 'เป็น', to)),
    count, el('label', { class: 'field' }, 'เหตุผล (จำเป็น)', reason)), 'เลื่อนชั้นปี');
  if (!form) return;
  try {
    const n = await rpc('admin_promote_year_level', { p_cohort: cohort.value || null, p_from: Number(from.value), p_to: Number(to.value), p_reason: reason.value.trim() });
    toast(`เลื่อนชั้นปีแล้ว ${n} คน`, 'ok');
    await load();
  } catch (e) { toast(e.message, 'error', 7000); }
}

async function setStatus(u, status) {
  const reason = await askReason(status === 'suspended' ? `ระงับบัญชี ${u.email}` : `เปิดใช้งานบัญชี ${u.email}`,
    status === 'suspended' ? 'ระงับบัญชี' : 'เปิดใช้งาน', status === 'suspended' ? 'btn-danger' : 'btn-primary');
  if (!reason) return;
  try {
    await rpc('admin_set_user_status', { p_profile_id: u.id, p_status: status, p_reason: reason });
    toast(status === 'suspended' ? 'ระงับบัญชีและยกเลิก Session แล้ว' : 'เปิดใช้งานแล้ว', 'ok');
    await load();
  } catch (e) { toast(e.message, 'error', 7000); }
}

async function revoke(u) {
  const reason = await askReason(`ยกเลิก Session ของ ${u.email}`, 'ยกเลิก Session', 'btn-danger');
  if (!reason) return;
  try {
    const n = await rpc('admin_revoke_sessions', { p_profile_id: u.id, p_reason: reason });
    toast(`ยกเลิก ${n} Session แล้ว ผู้ใช้จะถูกออกจากระบบภายใน 1 นาที`, 'ok');
    await load();
  } catch (e) { toast(e.message, 'error', 7000); }
}

// ---------- CSV import ----------
async function openImport() {
  const file = el('input', { type: 'file', accept: '.csv,text/csv', class: 'input' });
  const preview = el('div');
  let records = [];
  const tpl = URL.createObjectURL(new Blob([userCsvTemplate()], { type: 'text/csv;charset=utf-8' }));
  file.addEventListener('change', async () => {
    clear(preview);
    const f = file.files[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { preview.append(el('div', { class: 'alert alert-error' }, 'ไฟล์ใหญ่เกิน 2 MB')); return; }
    const parsed = toUserRecords(parseCSV(await f.text()));
    if (parsed.errors.length) { preview.append(el('div', { class: 'alert alert-error' }, parsed.errors.join(' · '))); return; }
    records = parsed.records;
    try {
      const res = await rpc('admin_import_users', { p_rows: records, p_dry_run: true });
      preview.append(resultTable(res, 'ผลการตรวจสอบ (ยังไม่บันทึก)'));
    } catch (e) { preview.append(el('div', { class: 'alert alert-error' }, e.message)); }
  });
  const body = el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('p', { class: 'small', style: 'margin:0' }, 'คอลัมน์: email, full_name, roles, student_code, program_code, year_level (ชั้นปี 1–6), class_group (ห้อง A/B), cohort (รุ่น), status · หลายบทบาทคั่นด้วย | เช่น proctor|exam_author · ', el('a', { href: tpl, download: 'noes-users-template.csv' }, 'ดาวน์โหลดไฟล์ตัวอย่าง')),
    el('label', { class: 'field' }, 'เลือกไฟล์ CSV (UTF-8)', file), preview);
  const form = await dialog('นำเข้าผู้ใช้งานจากไฟล์ CSV', body, 'นำเข้ารายการที่ถูกต้อง');
  URL.revokeObjectURL(tpl);
  if (!form || !records.length) return;
  try {
    const res = await rpc('admin_import_users', { p_rows: records, p_dry_run: false });
    const ok = res.filter((r) => r.ok).length;
    toast(`นำเข้าสำเร็จ ${ok} รายการ · ไม่สำเร็จ ${res.length - ok} รายการ`, ok === res.length ? 'ok' : 'error', 8000);
    await load();
    if (ok !== res.length) await dialog('รายการที่นำเข้าไม่สำเร็จ', resultTable(res.filter((r) => !r.ok), ''), 'ปิด');
  } catch (e) { toast(e.message, 'error', 7000); }
}

function resultTable(rows, caption) {
  const ok = rows.filter((r) => r.ok).length;
  return el('div', {},
    caption ? el('p', { class: 'small', style: 'margin:0 0 6px' }, `${caption}: ผ่าน ${ok} · ไม่ผ่าน ${rows.length - ok}`) : null,
    el('div', { class: 'table-wrap', style: 'max-height:320px;overflow:auto' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['แถว', 'อีเมล', 'ผล'].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((r) => el('tr', {},
        el('td', { class: 'num' }, String(r.row_no)), el('td', {}, r.email || '—'),
        el('td', {}, el('span', { class: `badge ${r.ok ? 'badge-ok' : 'badge-bad'}` }, r.message))))))));
}

await load();
