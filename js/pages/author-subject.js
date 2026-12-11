// Author: one subject — CLOs, question bank (editor + CSV import), exams. Admin also manages co-authors here.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc, cleanMessage, writeResult } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, openDialog, queryParam, examStatusBadge, QUESTION_TYPES } from '../core/ui.js';
import { confirmDelete, editSubject } from '../core/author-actions.js';
import { parseCSV, toQuestionRecords, questionCsvTemplate } from '../core/csv.js';

const id = await requireAccess(['exam_author', 'admin']);
const subjectId = queryParam('id');
const isAdmin = id.roles.includes('admin');
let subject, clos = [], banks = [], bankId = null;
let main;

function shell() {
  const tab = (location.hash || '#bank').slice(1);
  main = renderShell({
    identity: id, onSignOut: () => signOut(),
    nav: [
      { href: './', label: '← รายวิชาของฉัน' },
      { href: '#clo', label: 'CLO ของรายวิชา', current: tab === 'clo' },
      { href: '#bank', label: 'คลังข้อสอบ', current: tab === 'bank' },
      { href: '#exams', label: 'ชุดข้อสอบ', current: tab === 'exams' },
      ...(isAdmin ? [{ href: '#authors', label: 'ผู้จัดทำข้อสอบ', current: tab === 'authors' }] : []),
    ],
  });
  return tab;
}

async function loadBase() {
  const [s, c, b] = await Promise.all([
    supabase.from('subjects').select('id, code, name_th').eq('id', subjectId).single(),
    supabase.from('course_learning_outcomes').select('*').eq('subject_id', subjectId).order('sort_order').order('code'),
    supabase.from('question_banks').select('id, name').eq('subject_id', subjectId).order('created_at'),
  ]);
  if (s.error) throw s.error;
  subject = s.data; clos = c.data || []; banks = b.data || [];
  if (!bankId && banks.length) bankId = banks[0].id;
}

function header(title, ...actions) {
  return el('div', { class: 'toolbar', style: 'justify-content:space-between' },
    el('div', {}, el('div', { class: 'muted small toolbar', style: 'gap:6px' }, `${subject.code} ${subject.name_th}`,
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', title: 'แก้ไขรหัส/ชื่อรายวิชา', onclick: async () => { if (await editSubject(subject)) route(); } }, 'แก้ไขรายวิชา')),
      el('h1', {}, title)),
    el('div', { class: 'toolbar' }, actions));
}

async function route() {
  const tab = shell();
  loading(main);
  try { await loadBase(); } catch (e) { clear(main).append(el('div', { class: 'alert alert-error' }, cleanMessage(e.message))); return; }
  if (tab === 'clo') return showClos();
  if (tab === 'exams') return showExams();
  if (tab === 'authors' && isAdmin) return showAuthors();
  return showBank();
}

// ---------------- CLO ----------------
function showClos() {
  clear(main).append(header('CLO ของรายวิชา', el('button', { class: 'btn btn-primary', type: 'button', onclick: () => editClo(null) }, '+ เพิ่ม CLO')),
    el('p', { class: 'muted small', style: 'margin:0' }, 'CLO ใช้กำหนดให้ข้อสอบแต่ละข้อ และใช้คำนวณผลการสอบราย CLO'));
  const tbody = el('tbody', {}, clos.map((c) => el('tr', {},
    el('td', {}, el('b', {}, c.code)), el('td', {}, c.description),
    el('td', {}, el('span', { class: `badge ${c.active ? 'badge-ok' : 'badge-neutral'}` }, c.active ? 'ใช้งาน' : 'ปิดใช้งาน')),
    el('td', {}, el('div', { class: 'toolbar', style: 'gap:6px;flex-wrap:nowrap' },
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => editClo(c) }, 'แก้ไข'),
      el('button', { class: 'btn btn-ghost btn-sm btn-del', type: 'button', onclick: async () => { if (await confirmDelete('clo', c.id, `${c.code} — ${c.description}`)) route(); } }, 'ลบ'))))));
  main.append(clos.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['รหัส', 'คำอธิบาย', 'สถานะ', ''].map((h) => el('th', {}, h)))), tbody))
    : el('div', { class: 'card' }, 'ยังไม่มี CLO'));
}

async function editClo(c) {
  // NB: '-' must be escaped — browsers compile `pattern` with the `v` flag and silently ignore an invalid pattern
  const code = el('input', { class: 'input', required: true, maxlength: 20, pattern: '[A-Za-z0-9._\\-]{1,20}', value: c?.code || `CLO${clos.length + 1}`,
    title: 'ภาษาอังกฤษ ตัวเลข และ . _ - ไม่เว้นวรรค เช่น CLO1', placeholder: 'เช่น CLO1', autocapitalize: 'characters', spellcheck: false });
  // tidy what people usually type: spaces, Thai digits, lower case ("clo ๑" → "CLO1")
  code.addEventListener('input', () => {
    const v = code.value.replace(/\s+/g, '').replace(/[๐-๙]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d))).toUpperCase();
    if (v !== code.value) code.value = v;
  });
  const desc = el('textarea', { class: 'input', required: true, rows: 3, maxlength: 1000 }, c?.description || '');
  const order = el('input', { class: 'input', type: 'number', min: 0, max: 99, value: c?.sort_order ?? clos.length + 1 });
  const active = el('input', { type: 'checkbox', checked: c ? c.active : true });
  const form = await openDialog(c ? 'แก้ไข CLO' : 'เพิ่ม CLO', el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'รหัส CLO', code, el('span', { class: 'small muted' }, 'ภาษาอังกฤษ/ตัวเลข ไม่เว้นวรรค เช่น CLO1, CLO2')), el('label', { class: 'field' }, 'ลำดับ', order)),
    el('label', { class: 'field' }, 'คำอธิบาย', desc), el('label', { class: 'check' }, active, 'ใช้งาน')));
  if (!form) return;
  const row = { subject_id: subjectId, code: code.value.trim(), description: desc.value.trim(), sort_order: Number(order.value), active: active.checked };
  const { error } = c ? writeResult(await supabase.from('course_learning_outcomes').update(row).eq('id', c.id).select('id'))
    : await supabase.from('course_learning_outcomes').insert(row);
  if (error) toast(error.code === '23505' ? 'รหัส CLO ซ้ำ' : cleanMessage(error.message), 'error');
  else { toast('บันทึกแล้ว', 'ok'); route(); }
}

// ---------------- Question bank ----------------
const filters = { q: '', type: '', clo: '', active: 'true' };

async function showBank() {
  const bankSel = el('select', { class: 'input', 'aria-label': 'เลือกคลังข้อสอบ' }, banks.map((b) => el('option', { value: b.id, selected: b.id === bankId }, b.name)));
  bankSel.addEventListener('change', () => { bankId = bankSel.value; showBank(); });
  clear(main).append(header('คลังข้อสอบ',
    el('button', { class: 'btn btn-ghost', type: 'button', onclick: newBank }, '+ คลังใหม่'),
    bankId ? el('button', { class: 'btn btn-ghost', type: 'button', onclick: importQuestions }, 'นำเข้า CSV') : null,
    bankId ? el('button', { class: 'btn btn-primary', type: 'button', onclick: () => editQuestion(null) }, '+ เพิ่มข้อสอบ') : null));
  if (!banks.length) { main.append(el('div', { class: 'card' }, 'ยังไม่มีคลังข้อสอบ กด "+ คลังใหม่" เพื่อเริ่ม')); return; }
  if (!clos.length) main.append(el('div', { class: 'alert alert-info' }, 'ยังไม่มี CLO — เพิ่ม CLO ก่อน เพื่อกำหนดให้ข้อสอบแต่ละข้อ'));

  const search = el('input', { class: 'input', type: 'search', placeholder: 'ค้นหาโจทย์หรือแท็ก', value: filters.q, style: 'flex:1 1 240px', 'aria-label': 'ค้นหาโจทย์' });
  const typeSel = el('select', { class: 'input', 'aria-label': 'ประเภท' }, el('option', { value: '' }, 'ทุกประเภท'),
    Object.entries(QUESTION_TYPES).map(([k, v]) => el('option', { value: k, selected: filters.type === k }, v)));
  const cloSel = el('select', { class: 'input', 'aria-label': 'CLO' }, el('option', { value: '' }, 'ทุก CLO'), el('option', { value: '-', selected: filters.clo === '-' }, 'ยังไม่กำหนด CLO'),
    clos.map((c) => el('option', { value: c.code, selected: filters.clo === c.code }, c.code)));
  const actSel = el('select', { class: 'input', 'aria-label': 'สถานะ' }, el('option', { value: 'true', selected: filters.active === 'true' }, 'ใช้งาน'),
    el('option', { value: 'false', selected: filters.active === 'false' }, 'ปิดใช้งาน'));
  const host = el('div');
  const redraw = () => { Object.assign(filters, { q: search.value, type: typeSel.value, clo: cloSel.value, active: actSel.value }); drawQuestions(host); };
  [search, typeSel, cloSel, actSel].forEach((x) => x.addEventListener(x === search ? 'input' : 'change', redraw));
  const curBank = banks.find((b) => b.id === bankId);
  const bankTools = el('div', { class: 'toolbar', style: 'gap:6px;align-self:flex-end' },
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => renameBank(curBank) }, 'แก้ไขชื่อคลัง'),
    el('button', { class: 'btn btn-ghost btn-sm btn-del', type: 'button', onclick: async () => {
      if (await confirmDelete('bank', curBank.id, curBank.name)) { bankId = null; route(); } } }, 'ลบคลัง'));
  main.append(el('div', { class: 'toolbar' }, el('label', { class: 'field', style: 'min-width:220px' }, 'คลัง', bankSel), bankTools, search, typeSel, cloSel, actSel), host);
  await loadQuestions();
  drawQuestions(host);
}

let questions = [];
async function loadQuestions() {
  const { data, error } = await supabase.from('questions')
    .select('id, type, stem, points, difficulty, blueprint_tag, group_id, active, version, image_path, explanation, accepted_answers, question_options(id, label, is_correct, match_key, pin_last, sort_order, image_path), question_clos(course_learning_outcomes(code))')
    .eq('bank_id', bankId).order('created_at');
  if (error) { toast(cleanMessage(error.message), 'error'); questions = []; return; }
  questions = data.map((q) => ({ ...q, clo_codes: q.question_clos.map((x) => x.course_learning_outcomes?.code).filter(Boolean),
    question_options: [...q.question_options].sort((a, b) => a.sort_order - b.sort_order) }));
}

function drawQuestions(host) {
  const q = filters.q.trim().toLowerCase();
  const list = questions.filter((x) => String(x.active) === filters.active
    && (!filters.type || x.type === filters.type)
    && (!filters.clo || (filters.clo === '-' ? !x.clo_codes.length : x.clo_codes.includes(filters.clo)))
    && (!q || x.stem.toLowerCase().includes(q) || (x.blueprint_tag || '').toLowerCase().includes(q)));
  const tbody = el('tbody', {}, list.map((x, i) => el('tr', { class: x.clo_codes.length ? null : 'row-warn', title: x.clo_codes.length ? null : 'ยังไม่ผูก CLO' },
    el('td', { class: 'num' }, String(i + 1)),
    el('td', { style: 'max-width:520px' }, el('div', { style: 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, x.stem),
      x.group_id ? el('span', { class: 'badge badge-neutral' }, 'สถานการณ์ร่วม') : null),
    el('td', { class: 'small' }, QUESTION_TYPES[x.type]),
    el('td', {}, x.clo_codes.length ? x.clo_codes.map((c) => el('span', { class: 'badge badge-info', style: 'margin-right:4px' }, c)) : el('span', { class: 'badge badge-warn' }, 'ไม่มี CLO')),
    el('td', { class: 'num' }, String(x.points)), el('td', { class: 'num' }, x.difficulty ?? '—'), el('td', { class: 'small' }, x.blueprint_tag || '—'),
    el('td', {}, el('div', { class: 'toolbar', style: 'gap:6px;flex-wrap:nowrap' },
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => editQuestion(x) }, 'แก้ไข'),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => copyQuestion(x) }, 'คัดลอก'),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => toggleActive(x) }, x.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'),
      el('button', { class: 'btn btn-ghost btn-sm btn-del', type: 'button', onclick: async () => {
        if (await confirmDelete('question', x.id, x.stem.slice(0, 80))) { await loadQuestions(); drawQuestions(host); } } }, 'ลบ'))))));
  clear(host).append(el('p', { class: 'muted small', style: 'margin:0 0 8px' }, `${list.length} ข้อ`),
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['#', 'โจทย์', 'ประเภท', 'CLO', 'คะแนน', 'ความยาก', 'แท็ก', ''].map((h) => el('th', {}, h)))), tbody)));
}

async function newBank() {
  const name = el('input', { class: 'input', required: true, maxlength: 200 });
  const form = await openDialog('สร้างคลังข้อสอบ', el('label', { class: 'field' }, 'ชื่อคลัง', name), 'สร้าง');
  if (!form) return;
  const { data, error } = await supabase.from('question_banks').insert({ subject_id: subjectId, name: name.value.trim() }).select('id').single();
  if (error) return toast(cleanMessage(error.message), 'error');
  bankId = data.id;
  route();
}

async function renameBank(b) {
  const name = el('input', { class: 'input', required: true, maxlength: 200, value: b.name });
  const form = await openDialog('แก้ไขชื่อคลังข้อสอบ', el('label', { class: 'field' }, 'ชื่อคลัง', name), 'บันทึก');
  if (!form) return;
  const { data, error } = await supabase.from('question_banks').update({ name: name.value.trim() }).eq('id', b.id).select('id');
  if (error) return toast(cleanMessage(error.message), 'error');
  if (!data || !data.length) return toast('บันทึกไม่สำเร็จ — ท่านไม่มีสิทธิ์แก้ไขคลังนี้', 'error');
  toast('บันทึกแล้ว', 'ok'); route();
}

async function toggleActive(x) {
  const { error } = writeResult(await supabase.from('questions').update({ active: !x.active }).eq('id', x.id).select('id'));
  if (error) return toast(cleanMessage(error.message), 'error');
  await loadQuestions(); showBank();
}

async function copyQuestion(x) {
  try { await rpc('author_copy_question', { p_question_id: x.id }); toast('คัดลอกเป็นข้อใหม่แล้ว', 'ok'); await loadQuestions(); showBank(); }
  catch (e) { toast(e.message, 'error'); }
}

// question editor with type-specific option rows
async function editQuestion(x) {
  const type = el('select', { class: 'input' }, Object.entries(QUESTION_TYPES).map(([k, v]) => el('option', { value: k, selected: (x?.type || 'mcq') === k }, v)));
  const stem = el('textarea', { class: 'input', rows: 4, required: true, maxlength: 5000 }, x?.stem || '');
  const points = el('input', { class: 'input', type: 'number', min: 0, max: 1000, step: '0.5', value: x?.points ?? 1 });
  const diff = el('select', { class: 'input' }, el('option', { value: '' }, '—'), [1, 2, 3, 4, 5].map((d) => el('option', { value: d, selected: x?.difficulty === d }, `${d}`)));
  const tag = el('input', { class: 'input', maxlength: 60, value: x?.blueprint_tag || '', placeholder: 'เช่น vital-signs' });
  const explanation = el('textarea', { class: 'input', rows: 2, maxlength: 3000 }, x?.explanation || '');
  const accepted = el('textarea', { class: 'input', rows: 2, placeholder: 'หนึ่งคำตอบต่อบรรทัด' }, (x?.accepted_answers || []).join('\n'));
  const cloBoxes = clos.filter((c) => c.active || x?.clo_codes.includes(c.code)).map((c) => {
    const cb = el('input', { type: 'checkbox', value: c.code, checked: x?.clo_codes.includes(c.code) });
    return { cb, node: el('label', { class: 'check', title: c.description }, cb, c.code) };
  });
  const image = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'input' });
  let imagePath = x?.image_path || '';
  const optsHost = el('div', { style: 'display:flex;flex-direction:column;gap:8px' });
  let opts = (x?.question_options || []).map((o) => ({ label: o.label, is_correct: o.is_correct, match_key: o.match_key || '', pin_last: o.pin_last }));
  const defaults = { mcq: 4, multiple_response: 4, true_false: 2, matching: 3 };
  const acceptedBox = el('label', { class: 'field' }, 'คำตอบที่ยอมรับ (ตรวจอัตโนมัติ)', accepted);

  function drawOptions() {
    const t = type.value;
    acceptedBox.classList.toggle('hidden', t !== 'short_answer');
    clear(optsHost);
    if (!defaults[t]) { optsHost.append(el('p', { class: 'muted small', style: 'margin:0' }, t === 'essay' ? 'อัตนัย: ผู้จัดทำข้อสอบตรวจให้คะแนนหลังสอบ' : '')); return; }
    if (t === 'true_false' && opts.length !== 2) opts = [{ label: 'ถูก', is_correct: true }, { label: 'ผิด', is_correct: false }];
    while (opts.length < defaults[t] && t !== 'true_false') opts.push({ label: '', is_correct: false, match_key: '' });
    opts.forEach((o, i) => {
      const label = el('input', { class: 'input', value: o.label, required: true, placeholder: t === 'matching' ? 'ด้านซ้าย' : `ตัวเลือกที่ ${i + 1}`, style: 'flex:1' });
      label.addEventListener('input', () => { o.label = label.value; });
      const row = el('div', { class: 'toolbar', style: 'flex-wrap:nowrap' });
      if (t === 'matching') {
        const mk = el('input', { class: 'input', value: o.match_key || '', required: true, placeholder: 'คู่ที่ถูกต้อง (ด้านขวา)', style: 'flex:1' });
        mk.addEventListener('input', () => { o.match_key = mk.value; });
        row.append(label, el('span', { 'aria-hidden': 'true' }, '↔'), mk);
      } else {
        const mark = el('input', { type: t === 'multiple_response' ? 'checkbox' : 'radio', name: 'correct', checked: o.is_correct, 'aria-label': `ตัวเลือกที่ ${i + 1} ถูกต้อง` });
        mark.addEventListener('change', () => { if (t !== 'multiple_response') opts.forEach((p) => { p.is_correct = false; }); o.is_correct = mark.checked; });
        const pin = el('input', { type: 'checkbox', checked: o.pin_last, title: 'ไม่สลับ (เช่น ถูกทุกข้อ)' });
        pin.addEventListener('change', () => { o.pin_last = pin.checked; });
        row.append(el('label', { class: 'check', style: 'margin:0' }, mark, 'ถูก'), label, el('label', { class: 'check small', style: 'margin:0' }, pin, 'ไม่สลับ'));
      }
      if (t !== 'true_false') row.append(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'ลบตัวเลือก', onclick: () => { opts.splice(i, 1); drawOptions(); } }, 'ลบ'));
      optsHost.append(row);
    });
    if (t !== 'true_false') optsHost.append(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', style: 'align-self:flex-start', onclick: () => { opts.push({ label: '', is_correct: false, match_key: '' }); drawOptions(); } }, '+ เพิ่มตัวเลือก'));
  }
  type.addEventListener('change', () => { opts = []; drawOptions(); });
  drawOptions();

  const body = el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'ประเภท', type), el('label', { class: 'field' }, 'คะแนน', points),
      el('label', { class: 'field' }, 'ระดับความยาก (1–5)', diff), el('label', { class: 'field' }, 'แท็ก Blueprint', tag)),
    el('label', { class: 'field' }, 'โจทย์', stem),
    el('label', { class: 'field' }, `รูปประกอบ${imagePath ? ' (มีแล้ว — เลือกใหม่เพื่อแทนที่)' : ''}`, image),
    el('fieldset', {}, el('legend', {}, 'ตัวเลือก / คำตอบ'), optsHost, acceptedBox),
    el('fieldset', {}, el('legend', {}, 'CLO ของข้อนี้'), cloBoxes.length ? cloBoxes.map((b) => b.node) : el('span', { class: 'muted small' }, 'ยังไม่มี CLO')),
    el('label', { class: 'field' }, 'คำอธิบายเฉลย (แสดงเมื่อเปิดเผยเฉลย)', explanation));

  const form = await openDialog(x ? `แก้ไขข้อสอบ (ฉบับที่ ${x.version})` : 'เพิ่มข้อสอบ', body, 'บันทึก', 'btn-primary', { wide: true });
  if (!form) return;
  try {
    const f = image.files[0];
    if (f) {
      if (f.size > 2 * 1024 * 1024) throw new Error('รูปต้องไม่เกิน 2 MB');
      const path = `${subjectId}/${crypto.randomUUID()}.${(f.name.split('.').pop() || 'png').toLowerCase()}`;
      const up = await supabase.storage.from('question-images').upload(path, f, { contentType: f.type });
      if (up.error) throw up.error;
      imagePath = path;
    }
    await rpc('author_save_question', { p: {
      id: x?.id, bank_id: bankId, type: type.value, stem: stem.value, points: points.value, difficulty: diff.value || null,
      blueprint_tag: tag.value, explanation: explanation.value, image_path: imagePath, group_id: x?.group_id || null,
      clo_codes: cloBoxes.filter((b) => b.cb.checked).map((b) => b.cb.value),
      accepted_answers: type.value === 'short_answer' ? accepted.value.split('\n').map((s) => s.trim()).filter(Boolean) : null,
      options: defaults[type.value] ? opts.map((o) => ({ label: o.label.trim(), is_correct: !!o.is_correct, match_key: o.match_key || null, pin_last: !!o.pin_last })) : [],
    } });
    toast('บันทึกข้อสอบแล้ว', 'ok');
    await loadQuestions(); showBank();
  } catch (e) { toast(cleanMessage(e.message), 'error', 8000); }
}

async function importQuestions() {
  const file = el('input', { type: 'file', accept: '.csv,text/csv', class: 'input' });
  const preview = el('div');
  let records = [];
  const tpl = URL.createObjectURL(new Blob([questionCsvTemplate()], { type: 'text/csv;charset=utf-8' }));
  file.addEventListener('change', async () => {
    clear(preview);
    const f = file.files[0];
    if (!f) return;
    const parsed = toQuestionRecords(parseCSV(await f.text()));
    if (parsed.errors.length) return preview.append(el('div', { class: 'alert alert-error' }, parsed.errors.join(' · ')));
    records = parsed.records;
    try {
      const res = await rpc('author_import_questions', { p_bank_id: bankId, p_rows: records, p_dry_run: true });
      const bad = res.filter((r) => !r.ok);
      preview.append(el('p', { class: 'small' }, `ตรวจแล้ว ${res.length} ข้อ · ถูกต้อง ${res.length - bad.length} · ต้องแก้ ${bad.length}`),
        bad.length ? el('div', { class: 'table-wrap', style: 'max-height:260px;overflow:auto' }, el('table', { class: 'data' },
          el('thead', {}, el('tr', {}, el('th', {}, 'แถว'), el('th', {}, 'ปัญหา'))),
          el('tbody', {}, bad.map((r) => el('tr', {}, el('td', { class: 'num' }, String(r.row_no + 1)), el('td', {}, r.message)))))) : null);
    } catch (e) { preview.append(el('div', { class: 'alert alert-error' }, e.message)); }
  });
  const form = await openDialog('นำเข้าข้อสอบจาก CSV', el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('p', { class: 'small', style: 'margin:0' }, 'บันทึกจาก Excel เป็น "CSV UTF-8" · ตัวเลือกคั่นด้วย | · คำตอบที่ถูกระบุเป็นลำดับ (1|3) หรือ ก/ข/ค · ',
      el('a', { href: tpl, download: 'noes-questions-template.csv' }, 'ดาวน์โหลดไฟล์ตัวอย่าง (ครบ 6 ประเภท)')),
    el('label', { class: 'field' }, 'ไฟล์ CSV', file), preview), 'นำเข้าข้อที่ถูกต้อง', 'btn-primary', { wide: true });
  URL.revokeObjectURL(tpl);
  if (!form || !records.length) return;
  try {
    const res = await rpc('author_import_questions', { p_bank_id: bankId, p_rows: records, p_dry_run: false });
    const ok = res.filter((r) => r.ok).length;
    toast(`นำเข้าสำเร็จ ${ok} ข้อ · ไม่สำเร็จ ${res.length - ok} ข้อ`, ok === res.length ? 'ok' : 'error', 8000);
    await loadQuestions(); showBank();
  } catch (e) { toast(e.message, 'error'); }
}

// ---------------- Exams ----------------
async function showExams() {
  const { data, error } = await supabase.from('examinations').select('id, title, status, duration_minutes, questions_per_set, sets_count, pass_percent').eq('subject_id', subjectId).order('created_at');
  clear(main).append(header('ชุดข้อสอบ', el('button', { class: 'btn btn-primary', type: 'button', onclick: newExam }, '+ สร้างชุดข้อสอบ')));
  if (error) return main.append(el('div', { class: 'alert alert-error' }, cleanMessage(error.message)));
  if (!data.length) return main.append(el('div', { class: 'card' }, 'ยังไม่มีชุดข้อสอบ'));
  main.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['ชื่อการสอบ', 'สถานะ', 'จำนวนข้อ/ชุด', 'จำนวนชุด', 'เวลา', 'เกณฑ์ผ่าน', ''].map((h) => el('th', {}, h)))),
    el('tbody', {}, data.map((e) => el('tr', {}, el('td', {}, e.title), el('td', {}, examStatusBadge(e.status)),
      el('td', { class: 'num' }, String(e.questions_per_set)), el('td', { class: 'num' }, String(e.sets_count)),
      el('td', { class: 'num' }, `${e.duration_minutes} นาที`), el('td', { class: 'num' }, `${e.pass_percent}%`),
      el('td', {}, el('div', { class: 'toolbar', style: 'gap:6px;flex-wrap:nowrap' },
        el('a', { class: 'btn btn-ghost btn-sm', href: `exam.html?id=${e.id}` }, e.status === 'draft' ? 'แก้ไข' : 'เปิด'),
        e.status === 'draft' ? el('button', { class: 'btn btn-ghost btn-sm btn-del', type: 'button', onclick: async () => {
          if (await confirmDelete('exam', e.id, e.title)) showExams(); } }, 'ลบ') : null))))))));
}

async function newExam() {
  const title = el('input', { class: 'input', required: true, maxlength: 200, placeholder: 'เช่น สอบกลางภาค' });
  const dur = el('input', { class: 'input', type: 'number', min: 1, max: 600, value: 60, required: true });
  const n = el('input', { class: 'input', type: 'number', min: 1, max: 500, value: 40, required: true });
  const sets = el('input', { class: 'input', type: 'number', min: 1, max: 20, value: 1, required: true });
  const form = await openDialog('สร้างชุดข้อสอบ', el('div', { class: 'form-grid' },
    el('label', { class: 'field' }, 'ชื่อการสอบ', title), el('label', { class: 'field' }, 'เวลาทำข้อสอบ (นาที)', dur),
    el('label', { class: 'field' }, 'จำนวนข้อต่อชุด', n), el('label', { class: 'field' }, 'จำนวนชุด', sets)), 'สร้าง');
  if (!form) return;
  const { data, error } = await supabase.from('examinations').insert({ subject_id: subjectId, title: title.value.trim(),
    duration_minutes: Number(dur.value), questions_per_set: Number(n.value), sets_count: Number(sets.value) }).select('id').single();
  if (error) return toast(cleanMessage(error.message), 'error');
  location.href = `exam.html?id=${data.id}`;
}

// ---------------- Co-authors (admin) ----------------
async function showAuthors() {
  const [{ data: rows }, { data: people }] = await Promise.all([
    supabase.from('subject_authors').select('id, profile_id, profiles!subject_authors_profile_id_fkey(email, full_name)').eq('subject_id', subjectId),
    supabase.from('v_admin_users').select('id, email, full_name, roles').contains('roles', ['exam_author']).eq('status', 'active').order('email'),
  ]);
  const sel = el('select', { class: 'input', 'aria-label': 'เลือกผู้จัดทำข้อสอบ' }, (people || []).filter((p) => !(rows || []).some((r) => r.profile_id === p.id))
    .map((p) => el('option', { value: p.id }, `${p.full_name || ''} ${p.email}`)));
  clear(main).append(header('ผู้จัดทำข้อสอบของรายวิชา'),
    el('div', { class: 'toolbar' }, sel, el('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
      if (!sel.value) return;
      const { error } = await supabase.from('subject_authors').insert({ subject_id: subjectId, profile_id: sel.value, added_by: id.profile.id });
      if (error) toast(cleanMessage(error.message), 'error'); else route();
    } }, 'เพิ่มผู้จัดทำ')),
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', {}, 'ผู้จัดทำ'), el('th', {}, ''))),
      el('tbody', {}, (rows || []).map((r) => el('tr', {}, el('td', {}, `${r.profiles?.full_name || ''} ${r.profiles?.email || ''}`),
        el('td', {}, el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => {
          const { error } = await supabase.from('subject_authors').delete().eq('id', r.id);
          if (error) toast(cleanMessage(error.message), 'error'); else route();
        } }, 'นำออก'))))))));
}

window.addEventListener('hashchange', route);
route();
