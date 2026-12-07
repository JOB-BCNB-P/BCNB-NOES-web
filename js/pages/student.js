// Student: two menus only — "ข้อสอบ" (today's exams) and "ผลคะแนนสอบ" (total + CLO).
import { requireAccess, signOut } from '../core/auth.js';
import { rpc } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, fmtDate, fmtTime, fmtCountdown } from '../core/ui.js';

const id = await requireAccess(['student']);
let main;
let refreshTimer;

function render() {
  const tab = location.hash === '#results' ? 'results' : 'exams';
  main = renderShell({
    identity: id,
    onSignOut: () => signOut(),
    nav: [
      { href: '#exams', label: 'ข้อสอบ', current: tab === 'exams' },
      { href: '#results', label: 'ผลคะแนนสอบ', current: tab === 'results' },
    ],
  });
  clearInterval(refreshTimer);
  if (tab === 'results') showResults();
  else {
    showExams();
    refreshTimer = setInterval(showExams, 60_000); // unlocks the room automatically when it opens
  }
}

async function showExams() {
  if (!main.firstChild) loading(main);
  let rows;
  try {
    rows = await rpc('list_my_exams');
  } catch (e) {
    clear(main).append(el('div', { class: 'alert alert-error' }, e.message));
    return;
  }
  clear(main).append(
    el('div', {}, el('h1', {}, 'รายวิชาที่สอบวันนี้'), el('p', { class: 'muted small', style: 'margin:4px 0 0' }, fmtDate(new Date().toISOString()))));
  if (!rows.length) {
    main.append(el('div', { class: 'card' }, el('p', { style: 'margin:0' }, 'วันนี้ไม่มีรายวิชาที่ท่านต้องสอบ'),
      el('p', { class: 'muted small', style: 'margin:6px 0 0' }, 'รายวิชาของวันอื่นจะแสดงเมื่อถึงวันสอบ')));
    return;
  }
  for (const r of rows) main.append(examCard(r));
}

function examCard(r) {
  const open = r.can_enter;
  const done = ['submitted', 'auto_submitted'].includes(r.session_status);
  const dq = r.session_status === 'terminated_due_to_misconduct';
  const badge = dq ? el('span', { class: 'badge badge-bad' }, 'หมดสิทธิ์สอบในรายวิชานี้')
    : done ? el('span', { class: 'badge badge-neutral' }, 'ส่งข้อสอบแล้ว · รอประกาศผล')
    : open ? el('span', { class: 'badge badge-ok' }, 'เปิดให้เข้าห้องสอบแล้ว')
    : el('span', { class: 'badge badge-neutral' }, 'ยังไม่ถึงเวลาเข้าห้องสอบ');
  const card = el('section', { class: 'card', style: `display:flex;flex-direction:column;gap:10px;${open ? 'border:2px solid var(--primary)' : ''}` },
    el('div', {}, badge),
    el('div', {},
      el('div', { class: 'muted small' }, r.subject_code),
      el('h2', {}, r.subject_name),
      r.exam_title ? el('div', {}, r.exam_title) : null),
    el('div', { class: 'small' }, `${fmtDate(r.starts_at)} · ${fmtTime(r.starts_at)}–${fmtTime(r.ends_at)} น.`));
  if (r.exam_title) {
    card.append(el('div', { class: 'form-grid small' },
      el('div', {}, el('div', { class: 'muted' }, 'ห้องสอบ'), el('b', {}, r.room || '—')),
      el('div', {}, el('div', { class: 'muted' }, 'จำนวนข้อ'), el('b', {}, `${r.total_questions || '—'} ข้อ`)),
      el('div', {}, el('div', { class: 'muted' }, 'เวลาทำข้อสอบ'), el('b', {}, `${r.duration_minutes} นาที`))));
    if (r.instructions) card.append(el('p', { class: 'small', style: 'margin:0;white-space:pre-line' }, r.instructions));
  } else if (!done && !dq) {
    card.append(el('div', { class: 'alert alert-info' },
      `เปิดห้องสอบเวลา ${fmtTime(r.opens_at)} น. (${fmtCountdown(new Date(r.opens_at) - Date.now())}) รายละเอียดการสอบจะแสดงเมื่อเปิดห้อง`));
  }
  if (!done && !dq) {
    card.append(open
      ? el('a', { class: 'btn btn-primary', href: `exam.html?session=${r.session_id}` }, r.session_status === 'in_progress' ? 'กลับเข้าทำข้อสอบต่อ' : 'เข้าห้องสอบ')
      : el('button', { class: 'btn btn-primary', type: 'button', disabled: true }, 'เข้าห้องสอบได้เมื่อถึงเวลา'));
  }
  return card;
}

async function showResults() {
  loading(main);
  let rows;
  try {
    rows = await rpc('my_results');
  } catch (e) {
    clear(main).append(el('div', { class: 'alert alert-error' }, e.message));
    return;
  }
  clear(main).append(el('h1', {}, 'ผลคะแนนสอบที่ประกาศแล้ว'));
  if (!rows.length) {
    main.append(el('div', { class: 'card' }, 'ยังไม่มีผลสอบที่ประกาศ'));
    return;
  }
  for (const r of rows) main.append(resultCard(r));
}

function resultCard(r) {
  const clos = Array.isArray(r.clos) ? r.clos : [];
  const passedClos = clos.filter((c) => c.passed).length;
  const card = el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', {}, el('div', { class: 'muted small' }, r.subject_code), el('h2', {}, r.subject_name), el('div', {}, r.exam_title)),
    el('div', { style: 'display:flex;align-items:center;gap:16px;flex-wrap:wrap' },
      el('div', {}, el('div', { class: 'muted small' }, 'คะแนนรวม'),
        el('div', { class: 'num', style: 'font-size:28px;font-weight:700' }, `${fmtNum(r.score)} / ${fmtNum(r.max_score)}`)),
      el('div', { style: 'margin-left:auto;text-align:right' },
        el('span', { class: `badge ${r.passed ? 'badge-ok' : 'badge-bad'}`, style: 'font-size:14px' }, r.passed ? '✓ ผ่าน' : '✕ ไม่ผ่าน'),
        el('div', { class: 'muted small' }, `${fmtNum(r.percent)}% · เกณฑ์ผ่าน ${fmtNum(r.pass_percent)}%`))));
  if (clos.length) {
    const list = el('div', { style: 'display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--border);padding-top:12px' },
      el('div', { style: 'display:flex;justify-content:space-between' }, el('b', {}, 'ผลราย CLO'),
        el('span', { class: 'muted small' }, `ผ่าน ${passedClos} จาก ${clos.length} CLO`)));
    for (const c of clos) {
      list.append(el('div', { style: `padding:10px 12px;border-radius:10px;background:${c.passed ? '#F8FAFC' : 'var(--critical-bg)'}` },
        el('div', { style: 'display:flex;justify-content:space-between;gap:8px' }, el('b', {}, c.code),
          el('b', { style: `color:${c.passed ? 'var(--success)' : 'var(--critical)'}` }, c.passed ? '✓ ผ่าน' : '✕ ไม่ผ่าน')),
        el('div', { class: 'muted small' }, c.description),
        el('div', { class: 'small num' }, `${fmtNum(c.percent)}% (${fmtNum(c.score)}/${fmtNum(c.max_score)}) · เกณฑ์ ${fmtNum(c.pass_percent)}%`)));
    }
    card.append(list);
  }
  return card;
}

function fmtNum(v) {
  if (v === null || v === undefined) return '—';
  return Number(v).toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

window.addEventListener('hashchange', render);
render();
