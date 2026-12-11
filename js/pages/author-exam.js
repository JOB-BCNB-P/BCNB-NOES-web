// Author: exam builder — settings, pass criteria (exam + per CLO), blueprint, set generation, preview, readiness.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc, cleanMessage, writeResult } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, queryParam, examStatusBadge, QUESTION_TYPES } from '../core/ui.js';
import { confirmDelete } from '../core/author-actions.js';

const id = await requireAccess(['exam_author', 'admin']);
const examId = queryParam('id');
let exam, clos = [], criteria = [], pool = [], sets = [];
const main = renderShell({ identity: id, onSignOut: () => signOut(), nav: [{ href: './', label: '← รายวิชาของฉัน' }, { href: '#', label: 'ชุดข้อสอบ', current: true }] });

async function load() {
  loading(main);
  const e = await supabase.from('examinations').select('*, subjects(id, code, name_th)').eq('id', examId).single();
  if (e.error) { clear(main).append(el('div', { class: 'alert alert-error' }, cleanMessage(e.error.message))); return false; }
  exam = e.data;
  const [c, cr, q, s] = await Promise.all([
    supabase.from('course_learning_outcomes').select('id, code, description').eq('subject_id', exam.subject_id).eq('active', true).order('sort_order').order('code'),
    supabase.from('exam_clo_criteria').select('id, clo_id, pass_percent').eq('exam_id', examId),
    supabase.from('questions').select('id, difficulty, blueprint_tag, group_id, question_banks!inner(subject_id), question_clos(course_learning_outcomes(code))')
      .eq('question_banks.subject_id', exam.subject_id).eq('active', true),
    supabase.from('exam_questions').select('set_no, sort_order, points, questions(stem, type, question_clos(course_learning_outcomes(code)))').eq('exam_id', examId).order('set_no').order('sort_order'),
  ]);
  clos = c.data || []; criteria = cr.data || [];
  pool = (q.data || []).map((x) => ({ ...x, clos: x.question_clos.map((y) => y.course_learning_outcomes?.code) }));
  sets = s.data || [];
  return true;
}

const locked = () => exam.status !== 'draft';

async function draw() {
  if (!(await load())) return;
  clear(main).append(
    el('div', { class: 'toolbar', style: 'justify-content:space-between' },
      el('div', {}, el('div', { class: 'muted small' }, `${exam.subjects.code} ${exam.subjects.name_th}`), el('h1', {}, exam.title)),
      el('div', { class: 'toolbar', style: 'gap:8px' }, examStatusBadge(exam.status),
        locked() ? null : el('button', { class: 'btn btn-ghost btn-sm btn-del', type: 'button', onclick: async () => {
          if (await confirmDelete('exam', examId, exam.title)) location.replace(`subject.html?id=${exam.subject_id}#exams`); } }, 'ลบชุดข้อสอบนี้'))),
    locked() ? el('div', { class: 'alert alert-info' }, 'ข้อสอบถูกล็อกแล้ว (กำหนดเวลาสอบแล้ว) — แก้ไขโครงสร้าง ชุดข้อสอบ และ Blueprint ไม่ได้ ติดต่อผู้ดูแลระบบหากต้องกลับเป็นร่าง') : null,
    settingsCard(), criteriaCard(), blueprintCard(), setsCard(), await readinessCard());
}

function settingsCard() {
  const f = {
    title: el('input', { class: 'input', value: exam.title, maxlength: 200, required: true }),
    duration_minutes: el('input', { class: 'input', type: 'number', min: 1, max: 600, value: exam.duration_minutes }),
    questions_per_set: el('input', { class: 'input', type: 'number', min: 1, max: 500, value: exam.questions_per_set, disabled: locked() }),
    sets_count: el('input', { class: 'input', type: 'number', min: 1, max: 20, value: exam.sets_count, disabled: locked() }),
    pass_percent: el('input', { class: 'input', type: 'number', min: 0, max: 100, step: '0.5', value: exam.pass_percent }),
    score_visibility: el('select', { class: 'input' }, [['after_release', 'หลังประกาศผล'], ['immediately', 'ทันทีหลังส่ง'], ['never', 'ไม่แสดง']].map(([v, l]) => el('option', { value: v, selected: exam.score_visibility === v }, l))),
    key_visibility: el('select', { class: 'input' }, [['never', 'ไม่แสดงเฉลย'], ['after_release', 'หลังประกาศผล']].map(([v, l]) => el('option', { value: v, selected: exam.key_visibility === v }, l))),
    instructions: el('textarea', { class: 'input', rows: 3, maxlength: 3000 }, exam.instructions || ''),
  };
  const checks = {
    shuffle_questions: el('input', { type: 'checkbox', checked: exam.shuffle_questions, disabled: locked() }),
    shuffle_options: el('input', { type: 'checkbox', checked: exam.shuffle_options, disabled: locked() }),
    allow_backtrack: el('input', { type: 'checkbox', checked: exam.allow_backtrack }),
  };
  const save = async () => {
    const row = { title: f.title.value.trim(), duration_minutes: +f.duration_minutes.value, pass_percent: +f.pass_percent.value,
      score_visibility: f.score_visibility.value, key_visibility: f.key_visibility.value, instructions: f.instructions.value, allow_backtrack: checks.allow_backtrack.checked };
    if (!locked()) Object.assign(row, { questions_per_set: +f.questions_per_set.value, sets_count: +f.sets_count.value,
      shuffle_questions: checks.shuffle_questions.checked, shuffle_options: checks.shuffle_options.checked });
    const { error } = writeResult(await supabase.from('examinations').update(row).eq('id', examId).select('id'));
    if (error) toast(cleanMessage(error.message), 'error'); else { toast('บันทึกการตั้งค่าแล้ว', 'ok'); draw(); }
  };
  return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' }, el('h2', {}, '1. ตั้งค่าข้อสอบ'),
    el('div', { class: 'form-grid' },
      el('label', { class: 'field' }, 'ชื่อการสอบ', f.title), el('label', { class: 'field' }, 'เวลาทำข้อสอบ (นาที)', f.duration_minutes),
      el('label', { class: 'field' }, 'จำนวนข้อต่อชุด', f.questions_per_set), el('label', { class: 'field' }, 'จำนวนชุด', f.sets_count),
      el('label', { class: 'field' }, 'เกณฑ์ผ่านทั้งฉบับ (%)', f.pass_percent), el('label', { class: 'field' }, 'การแสดงคะแนน', f.score_visibility),
      el('label', { class: 'field' }, 'การแสดงเฉลย', f.key_visibility)),
    el('div', {}, el('label', { class: 'check' }, checks.shuffle_questions, 'สลับลำดับข้อรายบุคคล'),
      el('label', { class: 'check' }, checks.shuffle_options, 'สลับลำดับตัวเลือก'), el('label', { class: 'check' }, checks.allow_backtrack, 'ย้อนกลับไปแก้คำตอบได้')),
    el('label', { class: 'field' }, 'คำชี้แจงการสอบ (แสดงเมื่อเปิดห้องสอบ)', f.instructions),
    el('div', {}, el('button', { class: 'btn btn-primary', type: 'button', onclick: save }, 'บันทึกการตั้งค่า')));
}

function criteriaCard() {
  const inputs = clos.map((c) => {
    const cur = criteria.find((x) => x.clo_id === c.id);
    return { c, cur, input: el('input', { class: 'input', type: 'number', min: 0, max: 100, step: '0.5', value: cur?.pass_percent ?? '', placeholder: String(exam.pass_percent), style: 'width:100px', 'aria-label': `เกณฑ์ ${c.code}` }) };
  });
  const save = async () => {
    for (const { c, cur, input } of inputs) {
      const v = input.value.trim();
      let r = { error: null };
      if (!v && cur) r = await supabase.from('exam_clo_criteria').delete().eq('id', cur.id);
      else if (v && cur) r = writeResult(await supabase.from('exam_clo_criteria').update({ pass_percent: +v }).eq('id', cur.id).select('id'));
      else if (v) r = await supabase.from('exam_clo_criteria').insert({ exam_id: examId, clo_id: c.id, pass_percent: +v });
      if (r.error) return toast(cleanMessage(r.error.message), 'error');
    }
    toast('บันทึกเกณฑ์ราย CLO แล้ว', 'ok'); draw();
  };
  const count = (code) => pool.filter((q) => q.clos.includes(code)).length;
  return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' }, el('h2', {}, '2. เกณฑ์ผ่านราย CLO'),
    el('p', { class: 'muted small', style: 'margin:0' }, `เว้นว่าง = ใช้เกณฑ์ทั้งฉบับ (${exam.pass_percent}%)`),
    clos.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['CLO', 'คำอธิบาย', 'ข้อในคลัง', 'เกณฑ์ผ่าน (%)'].map((h) => el('th', {}, h)))),
      el('tbody', {}, inputs.map(({ c, input }) => el('tr', {}, el('td', {}, el('b', {}, c.code)), el('td', {}, c.description),
        el('td', { class: 'num' }, String(count(c.code))), el('td', {}, input))))))
      : el('div', { class: 'alert alert-info' }, 'รายวิชานี้ยังไม่มี CLO'),
    clos.length ? el('div', {}, el('button', { class: 'btn btn-primary', type: 'button', onclick: save }, 'บันทึกเกณฑ์')) : null);
}

function blueprintCard() {
  let rules = Array.isArray(exam.blueprint) ? exam.blueprint.map((r) => ({ ...r })) : [];
  const host = el('div', { style: 'display:flex;flex-direction:column;gap:8px' });
  const sumNote = el('p', { class: 'small', style: 'margin:0' });
  const available = (r) => pool.filter((q) => (!r.clo_code || q.clos.includes(r.clo_code)) && (!r.blueprint_tag || q.blueprint_tag === r.blueprint_tag)
    && (!r.difficulty || q.difficulty === Number(r.difficulty))).length;
  const redraw = () => {
    clear(host);
    rules.forEach((r, i) => {
      const clo = el('select', { class: 'input', disabled: locked(), 'aria-label': 'CLO' }, el('option', { value: '' }, 'ทุก CLO'), clos.map((c) => el('option', { value: c.code, selected: r.clo_code === c.code }, c.code)));
      const tag = el('input', { class: 'input', value: r.blueprint_tag || '', placeholder: 'แท็ก (ไม่บังคับ)', disabled: locked(), 'aria-label': 'แท็ก' });
      const diff = el('select', { class: 'input', disabled: locked(), 'aria-label': 'ความยาก' }, el('option', { value: '' }, 'ทุกระดับ'), [1, 2, 3, 4, 5].map((d) => el('option', { value: d, selected: Number(r.difficulty) === d }, `ยาก ${d}`)));
      const cnt = el('input', { class: 'input', type: 'number', min: 1, value: r.count || 1, style: 'width:90px', disabled: locked(), 'aria-label': 'จำนวนข้อ' });
      const avail = el('span', { class: 'small num' });
      const sync = () => {
        Object.assign(r, { clo_code: clo.value || null, blueprint_tag: tag.value.trim() || null, difficulty: diff.value ? Number(diff.value) : null, count: Number(cnt.value) || 0 });
        const a = available(r);
        avail.textContent = `มีในคลัง ${a} ข้อ`;
        avail.style.color = a < r.count ? 'var(--critical)' : 'var(--muted)';
        updateSum();
      };
      [clo, tag, diff, cnt].forEach((x) => x.addEventListener('input', sync));
      host.append(el('div', { class: 'toolbar' }, clo, tag, diff, cnt, el('span', { class: 'small' }, 'ข้อ'), avail,
        locked() ? null : el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { rules.splice(i, 1); redraw(); } }, 'ลบ')));
      sync();
    });
    if (!locked()) host.append(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', style: 'align-self:flex-start', onclick: () => { rules.push({ count: 1 }); redraw(); } }, '+ เพิ่มเกณฑ์'));
    updateSum();
  };
  const updateSum = () => {
    const sum = rules.reduce((s, r) => s + (Number(r.count) || 0), 0);
    sumNote.textContent = `รวม ${sum} ข้อ จากที่ต้องการ ${exam.questions_per_set} ข้อต่อชุด`;
    sumNote.style.color = sum === exam.questions_per_set ? 'var(--success)' : 'var(--critical)';
  };
  const save = async () => {
    const clean = rules.filter((r) => r.count > 0).map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== '')));
    const { error } = writeResult(await supabase.from('examinations').update({ blueprint: clean }).eq('id', examId).select('id'));
    if (error) toast(cleanMessage(error.message), 'error'); else { toast('บันทึก Blueprint แล้ว', 'ok'); draw(); }
  };
  const generate = async () => {
    try {
      const res = await rpc('author_generate_exam_sets', { p_exam_id: examId });
      toast(`สร้าง ${res.length} ชุดแล้ว (${res.map((r) => `ชุด ${r.set_no}: ${r.question_count} ข้อ ${r.total_points} คะแนน`).join(' · ')})`, 'ok', 8000);
      draw();
    } catch (e) { toast(e.message, 'error', 10000); }
  };
  redraw();
  return el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' }, el('h2', {}, '3. Blueprint และการสร้างชุดข้อสอบ'),
    el('p', { class: 'muted small', style: 'margin:0' }, 'กำหนดจำนวนข้อตาม CLO / แท็ก / ระดับความยาก ระบบสุ่มข้อจากคลังให้ทุกชุดมีสัดส่วนเท่ากัน ข้อที่ใช้สถานการณ์ร่วมจะถูกเลือกไปพร้อมกันทั้งกลุ่ม'),
    host, sumNote,
    locked() ? null : el('div', { class: 'toolbar' }, el('button', { class: 'btn btn-ghost', type: 'button', onclick: save }, 'บันทึก Blueprint'),
      el('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { await save(); await generate(); } }, 'บันทึกและสร้างชุดข้อสอบ')));
}

function setsCard() {
  const bySet = {};
  for (const r of sets) (bySet[r.set_no] ||= []).push(r);
  const nos = Object.keys(bySet).map(Number);
  const card = el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' }, el('h2', {}, '4. ชุดข้อสอบที่สร้างแล้ว'));
  if (!nos.length) { card.append(el('p', { class: 'muted', style: 'margin:0' }, 'ยังไม่ได้สร้างชุดข้อสอบ')); return card; }
  const host = el('div');
  const show = (n) => {
    clear(host).append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['#', 'โจทย์', 'ประเภท', 'CLO', 'คะแนน'].map((h) => el('th', {}, h)))),
      el('tbody', {}, bySet[n].map((r, i) => el('tr', {}, el('td', { class: 'num' }, String(i + 1)),
        el('td', { style: 'max-width:520px' }, el('div', { style: 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, r.questions?.stem)),
        el('td', { class: 'small' }, QUESTION_TYPES[r.questions?.type] || ''),
        el('td', {}, (r.questions?.question_clos || []).map((x) => el('span', { class: 'badge badge-info', style: 'margin-right:4px' }, x.course_learning_outcomes?.code))),
        el('td', { class: 'num' }, String(r.points))))))));
  };
  card.append(el('div', { class: 'toolbar' }, nos.map((n) => {
    const pts = bySet[n].reduce((s, r) => s + Number(r.points), 0);
    return el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => show(n) }, `ชุดที่ ${n} · ${bySet[n].length} ข้อ · ${pts} คะแนน`);
  })), host);
  show(nos[0]);
  return card;
}

async function readinessCard() {
  const card = el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:8px' }, el('h2', {}, '5. ตรวจความพร้อม'));
  try {
    const rows = await rpc('validate_exam', { p_exam_id: examId });
    card.append(el('ul', { style: 'margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px' },
      rows.map((r) => el('li', { style: `color:${r.ok ? 'var(--success)' : 'var(--critical)'}` }, `${r.ok ? '✓' : '✕'} ${r.message}`))));
    card.append(el('p', { class: 'muted small', style: 'margin:0' }, 'เมื่อพร้อม ผู้ดูแลระบบจะกำหนดรอบสอบ ลงทะเบียนผู้สอบ มอบหมายผู้คุมสอบ และเปลี่ยนสถานะเป็น "กำหนดเวลาแล้ว"'));
  } catch (e) { card.append(el('div', { class: 'alert alert-error' }, e.message)); }
  return card;
}

draw();
