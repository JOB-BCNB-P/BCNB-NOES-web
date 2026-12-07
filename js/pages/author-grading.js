// Author: grade essay answers one by one (optionally blind), totals and CLO results recompute on every save.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, queryParam, fmtDateTime } from '../core/ui.js';

const id = await requireAccess(['exam_author', 'admin']);
const examId = queryParam('exam');
const main = renderShell({ identity: id, onSignOut: () => signOut(), nav: [
  { href: './', label: '← รายวิชาของฉัน' }, { href: '#', label: 'ตรวจข้ออัตนัย', current: true },
  { href: `../reports/?exam=${examId}#scores`, label: 'รายงานผลสอบ' }] });
let queue = [], idx = 0, blind = true, onlyUngraded = true, exam = null;

async function load() {
  loading(main);
  exam = (await supabase.from('examinations').select('title, subjects(code, name_th)').eq('id', examId).maybeSingle()).data;
  try { queue = await rpc('grading_queue', { p_exam_id: examId, p_only_ungraded: onlyUngraded }); }
  catch (e) { clear(main).append(el('div', { class: 'alert alert-error' }, e.message)); return; }
  idx = Math.min(idx, Math.max(0, queue.length - 1));
  draw();
}

function draw() {
  const blindBox = el('input', { type: 'checkbox', checked: blind });
  blindBox.addEventListener('change', () => { blind = blindBox.checked; draw(); });
  const ungr = el('input', { type: 'checkbox', checked: onlyUngraded });
  ungr.addEventListener('change', () => { onlyUngraded = ungr.checked; idx = 0; load(); });
  clear(main).append(
    el('div', {}, el('div', { class: 'muted small' }, exam ? `${exam.subjects?.code} ${exam.subjects?.name_th}` : ''), el('h1', {}, `ตรวจข้ออัตนัย — ${exam?.title || ''}`)),
    el('div', { class: 'toolbar' }, el('label', { class: 'check' }, blindBox, 'ซ่อนชื่อนักศึกษา (ตรวจแบบปกปิด)'),
      el('label', { class: 'check' }, ungr, 'เฉพาะที่ยังไม่ตรวจ'), el('span', { class: 'small muted' }, `${queue.length} คำตอบ`)));
  if (!queue.length) {
    main.append(el('div', { class: 'card' }, onlyUngraded ? 'ตรวจครบทุกคำตอบแล้ว — ผู้ดูแลระบบประกาศผลได้ที่หน้ารายงาน' : 'ไม่มีคำตอบอัตนัย'));
    return;
  }
  const a = queue[idx];
  const pts = el('input', { class: 'input', type: 'number', min: 0, max: a.max_points, step: '0.5', value: a.awarded_points ?? '', style: 'width:120px', 'aria-label': 'คะแนน', required: true });
  const comment = el('input', { class: 'input', maxlength: 300, placeholder: 'หมายเหตุการให้คะแนน (ไม่บังคับ)', style: 'flex:1' });
  const save = async (next) => {
    const v = Number(pts.value);
    if (pts.value === '' || Number.isNaN(v) || v < 0 || v > Number(a.max_points)) { toast(`คะแนนต้องอยู่ระหว่าง 0–${a.max_points}`, 'error'); pts.focus(); return; }
    try {
      const r = await rpc('grade_essay', { p_answer_id: a.answer_id, p_points: v, p_comment: comment.value || null });
      toast(`บันทึกแล้ว · คะแนนรวม ${r.score}/${r.max_score} (${r.percent}%)`, 'ok');
      if (onlyUngraded) { queue.splice(idx, 1); idx = Math.min(idx, queue.length - 1); }
      else { a.awarded_points = v; a.graded_at = new Date().toISOString(); if (next) idx = Math.min(idx + 1, queue.length - 1); }
      draw();
    } catch (e) { toast(e.message, 'error', 8000); }
  };
  pts.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(true); });
  main.append(el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', { class: 'toolbar', style: 'justify-content:space-between' },
      el('b', {}, `คำตอบที่ ${idx + 1} / ${queue.length} · ข้อ ${a.question_no} · เต็ม ${a.max_points} คะแนน`),
      el('span', { class: 'small muted' }, blind ? `ผู้สอบ #${String(idx + 1).padStart(3, '0')}` : `${a.student_code} ${a.full_name || ''}`)),
    el('div', { class: 'small muted' }, 'โจทย์'), el('div', { style: 'white-space:pre-line' }, a.stem),
    el('div', { class: 'small muted' }, 'คำตอบของนักศึกษา'),
    el('div', { style: 'white-space:pre-wrap;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:12px;min-height:120px' }, a.answer_text || ''),
    a.graded_at ? el('div', { class: 'small muted' }, `ตรวจแล้ว ${fmtDateTime(a.graded_at)} โดย ${a.graded_by_name || '—'} · ${a.awarded_points} คะแนน`) : null,
    el('div', { class: 'toolbar' }, el('label', { class: 'field' }, 'คะแนน', pts), comment),
    el('div', { class: 'toolbar', style: 'justify-content:space-between' },
      el('button', { class: 'btn btn-ghost', type: 'button', disabled: idx === 0, onclick: () => { idx--; draw(); } }, '← ก่อนหน้า'),
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => save(true) }, 'บันทึกและไปข้อต่อไป (Enter)'),
      el('button', { class: 'btn btn-ghost', type: 'button', disabled: idx >= queue.length - 1, onclick: () => { idx++; draw(); } }, 'ถัดไป →'))));
  pts.focus();
}

load();
