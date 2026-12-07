// Reports & analytics: exam scores (total + CLO), summary statistics, item analysis, anti-cheating, individual student.
// Export: CSV / Excel / PDF (print). Access is decided by the server for each report.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, queryParam, fmtDateTime, fmtDate, QUESTION_TYPES, openDialog } from '../core/ui.js';
import { SESSION_LABELS, RISK_LABELS, ALL_EVENT_LABELS } from '../core/monitor-util.js';
import { exportRows, printPdf } from '../core/export.js';

const id = await requireAccess(['admin', 'exam_author', 'proctor']);
const isAdmin = id.roles.includes('admin');
const canScores = isAdmin || id.roles.includes('exam_author');
const TABS = [
  ...(canScores ? [['scores', 'ผลสอบรายบุคคล'], ['summary', 'สรุปผลและ CLO'], ['items', 'วิเคราะห์ข้อสอบ']] : []),
  ['anticheat', 'รายงาน Anti-Cheating'],
  ...(isAdmin ? [['student', 'รายงานรายนักศึกษา']] : []),
];
let examId = queryParam('exam');
let tab = (location.hash || `#${TABS[0][0]}`).slice(1);
if (!TABS.some(([k]) => k === tab)) tab = TABS[0][0];
const home = isAdmin ? '../admin/' : id.roles.includes('exam_author') ? '../author/' : '../proctor/';
const main = renderShell({ identity: id, onSignOut: () => signOut(), nav: [{ href: home, label: '← กลับ' }, { href: '#', label: 'รายงาน', current: true }] });

async function examOptions() {
  const { data } = await supabase.from('examinations').select('id, title, status, subjects(code, name_th)').in('status', ['open', 'closed', 'archived', 'scheduled'])
    .order('created_at', { ascending: false }).limit(300);
  return data || [];
}

async function draw() {
  loading(main);
  const exams = await examOptions();
  if (!examId && exams.length) examId = exams[0].id;
  const exam = exams.find((e) => e.id === examId);
  const sel = el('select', { class: 'input', 'aria-label': 'เลือกการสอบ', style: 'min-width:320px' },
    exams.map((e) => el('option', { value: e.id, selected: e.id === examId }, `${e.subjects?.code || ''} ${e.title}`)));
  sel.addEventListener('change', () => { examId = sel.value; history.replaceState(null, '', `?exam=${examId}#${tab}`); draw(); });
  const host = el('div', { style: 'display:flex;flex-direction:column;gap:14px' });
  clear(main).append(
    el('div', { class: 'print-head' }, el('b', {}, 'วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ — ระบบ NOES'),
      el('div', {}, `${exam ? `${exam.subjects?.code} ${exam.subjects?.name_th} · ${exam.title}` : ''} · พิมพ์เมื่อ ${fmtDateTime(new Date().toISOString())} น.`)),
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h1', {}, 'รายงานและการวิเคราะห์'),
      tab !== 'student' ? sel : null),
    el('div', { class: 'rep-tabs', role: 'tablist' }, TABS.map(([k, l]) => el('button', { class: `btn btn-sm ${k === tab ? 'btn-primary' : 'btn-ghost'}`,
      type: 'button', role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', onclick: () => { tab = k; history.replaceState(null, '', `?exam=${examId || ''}#${k}`); draw(); } }, l))),
    host);
  if (!examId && tab !== 'student') return host.append(el('div', { class: 'card' }, 'ยังไม่มีการสอบ'));
  try {
    if (tab === 'scores') await scores(host, exam);
    else if (tab === 'summary') await summary(host, exam);
    else if (tab === 'items') await items(host, exam);
    else if (tab === 'anticheat') await anticheat(host, exam);
    else if (tab === 'student') await student(host);
  } catch (e) { host.append(el('div', { class: 'alert alert-error' }, e.message)); }
}

const fname = (exam, what) => `noes-${what}-${(exam?.subjects?.code || 'exam').replace(/[^\w-]/g, '')}`;
function exportBar(onExport, title) {
  return el('div', { class: 'toolbar no-print' },
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => onExport('xlsx') }, 'Excel'),
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => onExport('csv') }, 'CSV'),
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => printPdf(title) }, 'PDF / พิมพ์'));
}
const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(2)}%`);

// ---------------------------------------------------------------- scores (total + per CLO)
async function scores(host, exam) {
  const rows = await rpc('report_exam_scores', { p_exam_id: examId });
  const clos = [...new Set(rows.flatMap((r) => Object.keys(r.clo || {})))].sort();
  const headers = ['รหัส', 'ชื่อ-สกุล', 'กลุ่ม', 'ห้อง', 'การเข้าสอบ', 'คะแนน', 'เต็ม', 'ร้อยละ', 'ผล', 'ประกาศผล', 'Strike',
    ...clos.flatMap((c) => [`${c} (%)`, `${c} ผล`])];
  const data = rows.map((r) => [r.student_code, r.full_name, r.class_group || '', r.room || '', r.attendance, r.score ?? '', r.max_score ?? '',
    r.percent ?? '', r.passed == null ? '' : r.passed ? 'ผ่าน' : 'ไม่ผ่าน', r.released ? 'ประกาศแล้ว' : 'ยังไม่ประกาศ', `${r.strike_count}/2`,
    ...clos.flatMap((c) => [r.clo?.[c]?.percent ?? '', r.clo?.[c] ? (r.clo[c].passed ? 'ผ่าน' : 'ไม่ผ่าน') : ''])]);
  host.append(el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h2', {}, `ผลสอบรายบุคคล (${rows.length} คน)`),
      el('div', { class: 'toolbar' }, isAdmin ? releaseButtons(exam) : null,
        exportBar((format) => exportRows({ kind: 'scores', examId, filename: fname(exam, 'scores'), headers, rows: data, format, sheet: 'คะแนน' }), `ผลสอบ ${exam?.title || ''}`))),
    el('div', { class: 'table-wrap', style: 'max-height:70vh;overflow:auto' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, headers.map((h) => el('th', {}, h)))),
      el('tbody', {}, data.map((d, i) => el('tr', {}, d.map((v, j) => el('td', {
        class: typeof v === 'number' ? 'num' : (headers[j].endsWith('ผล') || headers[j] === 'ผล') ? (v === 'ผ่าน' ? 'pass' : v === 'ไม่ผ่าน' ? 'fail' : '') : '',
        style: rows[i].attendance !== 'เข้าสอบ' && j === 4 ? 'color:var(--warning);font-weight:600' : null }, String(v)))))))),
    el('p', { class: 'small muted', style: 'margin:0' }, 'ผู้ขาดสอบและผู้หมดสิทธิ์สอบไม่มีคะแนน · ผล CLO คิดจากเกณฑ์ผ่านรายการสอบ/ราย CLO ที่ผู้จัดทำข้อสอบตั้งไว้')));
}

function releaseButtons(exam) {
  const go = (release) => async () => {
    const reason = el('textarea', { class: 'input', rows: 2, placeholder: release ? 'จำเป็นเฉพาะกรณียังตรวจอัตนัยไม่ครบ' : 'เหตุผลที่ถอนการประกาศผล' });
    const form = await openDialog(release ? 'ประกาศผลสอบ' : 'ถอนการประกาศผล', el('div', { style: 'display:flex;flex-direction:column;gap:10px' },
      el('p', { style: 'margin:0' }, release ? 'นักศึกษาจะเห็นคะแนนรวมและผลราย CLO ในเมนู "ผลคะแนนสอบ"' : 'นักศึกษาจะไม่เห็นผลของการสอบนี้จนกว่าจะประกาศอีกครั้ง'),
      el('label', { class: 'field' }, 'เหตุผล (บันทึกใน Audit Log)', reason)), release ? 'ประกาศผล' : 'ถอนการประกาศ', release ? 'btn-primary' : 'btn-danger');
    if (!form) return;
    try {
      const r = await rpc('admin_release_results', { p_exam_id: examId, p_release: release, p_reason: reason.value.trim() || null });
      toast(`${release ? 'ประกาศผล' : 'ถอนการประกาศ'}แล้ว ${r.changed} คน`, 'ok'); draw();
    } catch (e) { toast(e.message, 'error', 10000); }
  };
  return el('div', { class: 'toolbar no-print' },
    el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: go(true) }, 'ประกาศผล'),
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: go(false) }, 'ถอนการประกาศ'));
}

// ---------------------------------------------------------------- summary
async function summary(host, exam) {
  const s = await rpc('report_exam_summary', { p_exam_id: examId });
  const t = (label, v, tone) => el('div', { class: `tile${tone ? ` tile-${tone}` : ''}` }, el('div', { class: 'tile-v num' }, String(v ?? '—')), el('div', { class: 'small' }, label));
  const maxH = Math.max(1, ...s.histogram.map((h) => h.count));
  host.append(
    el('div', { class: 'toolbar', style: 'justify-content:flex-end' }, exportBar((format) => exportRows({ kind: 'summary', examId, filename: fname(exam, 'summary'), format, sheet: 'สรุป',
      headers: ['รายการ', 'ค่า'], rows: [['ผู้มีสิทธิ์สอบ', s.registered], ['เข้าสอบ', s.attended], ['ขาดสอบ', s.absent], ['หมดสิทธิ์สอบ', s.disqualified],
        ['มีคะแนน', s.scored], ['ค่าเฉลี่ย (%)', s.mean], ['ส่วนเบี่ยงเบนมาตรฐาน', s.sd], ['มัธยฐาน (%)', s.median], ['ต่ำสุด (%)', s.min], ['สูงสุด (%)', s.max],
        ['ผ่าน (คน)', s.passed], ['อัตราผ่าน (%)', s.pass_rate],
        ...s.clo.map((c) => [`${c.code} เฉลี่ย % / ผ่าน`, `${c.mean_percent} / ${c.passed}/${c.n} (${c.pass_rate}%)`])] }), `สรุปผล ${exam?.title || ''}`)),
    el('div', { class: 'tiles' }, t('ผู้มีสิทธิ์สอบ', s.registered), t('เข้าสอบ', s.attended, 'info'), t('ขาดสอบ', s.absent, s.absent ? 'warn' : null),
      t('หมดสิทธิ์สอบ', s.disqualified, s.disqualified ? 'bad' : null), t('ค่าเฉลี่ย', pct(s.mean)), t('S.D.', s.sd ?? '—'), t('มัธยฐาน', pct(s.median)),
      t('ต่ำสุด / สูงสุด', `${s.min ?? '—'} / ${s.max ?? '—'}`), t('อัตราผ่าน', pct(s.pass_rate), 'ok'),
      t('อัตนัยรอตรวจ', s.ungraded_essays, s.ungraded_essays ? 'warn' : null)),
    el('section', { class: 'card' }, el('h2', {}, 'การกระจายคะแนน (ร้อยละ)'),
      el('div', { class: 'hist', role: 'img', 'aria-label': 'ฮิสโทแกรมคะแนน' }, s.histogram.map((h) => el('div', { title: `${h.from}–${h.to}%: ${h.count} คน` },
        el('small', {}, String(h.count)), el('span', { style: `height:${Math.round((h.count / maxH) * 100)}%` }), el('em', {}, `${h.from}–${h.to}`))))),
    el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:8px' }, el('h2', {}, 'ผลราย CLO'),
      s.clo.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
        el('thead', {}, el('tr', {}, ['CLO', 'คำอธิบาย', 'เฉลี่ย', 'เกณฑ์ผ่าน', 'ผ่าน', 'อัตราผ่าน'].map((h) => el('th', {}, h)))),
        el('tbody', {}, s.clo.map((c) => el('tr', {}, el('td', {}, el('b', {}, c.code)), el('td', {}, c.description), el('td', { class: 'num' }, pct(c.mean_percent)),
          el('td', { class: 'num' }, pct(c.pass_percent)), el('td', { class: 'num' }, `${c.passed}/${c.n}`),
          el('td', {}, el('div', { class: `hbar${c.pass_rate < 50 ? ' low' : ''}` }, el('span', { style: `width:${c.pass_rate || 0}%` })), el('span', { class: 'small num' }, pct(c.pass_rate))))))))
        : el('p', { class: 'muted', style: 'margin:0' }, 'ยังไม่มีผลราย CLO')));
}

// ---------------------------------------------------------------- item analysis
async function items(host, exam) {
  const rows = await rpc('report_item_analysis', { p_exam_id: examId });
  const sets = new Set(rows.map((r) => r.set_no)).size;
  const headers = ['ชุด', 'ข้อ', 'ประเภท', 'CLO', 'โจทย์', 'คะแนน', 'ผู้สอบ', 'ตอบ', 'ความยาก (p)', 'อำนาจจำแนก (D)', 'ข้อสังเกต', 'การเลือกตัวเลือก (ทั้งหมด/กลุ่มสูง/กลุ่มต่ำ)'];
  const optText = (r) => (r.options || []).map((o) => `${o.correct ? '✓' : ''}${o.label}: ${o.chosen}/${o.upper}/${o.lower}`).join(' | ');
  const data = rows.map((r) => [r.set_no, r.question_no, QUESTION_TYPES[r.question_type] || r.question_type, r.clo_codes || '', r.stem, r.points, r.n ?? 0, r.answered ?? 0,
    r.difficulty ?? '', r.discrimination ?? '', r.flag, optText(r)]);
  host.append(el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h2', {}, `วิเคราะห์ข้อสอบ (${rows.length} ข้อ · ${sets} ชุด)`),
      exportBar((format) => exportRows({ kind: 'item_analysis', examId, filename: fname(exam, 'item-analysis'), headers, rows: data, format, sheet: 'วิเคราะห์ข้อสอบ' }), `วิเคราะห์ข้อสอบ ${exam?.title || ''}`)),
    el('p', { class: 'small muted', style: 'margin:0' }, 'p = สัดส่วนคะแนนที่ได้ (0.2–0.8 เหมาะสม) · D = ผลต่างกลุ่มสูง 27% กับกลุ่มต่ำ 27% (≥ 0.2 ใช้ได้, ติดลบ ควรตรวจเฉลย) · ตัวลวงที่ดีควรถูกเลือกโดยกลุ่มต่ำมากกว่ากลุ่มสูง · ข้อมูลนี้มีเฉลย — ห้ามเผยแพร่'),
    el('div', { class: 'table-wrap', style: 'max-height:70vh;overflow:auto' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['ชุด/ข้อ', 'โจทย์', 'CLO', 'p', 'D', 'ข้อสังเกต', 'ตัวเลือก (ทั้งหมด / สูง / ต่ำ)'].map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map((r) => el('tr', {},
        el('td', { class: 'num' }, `${r.set_no}/${r.question_no}`),
        el('td', { style: 'max-width:380px' }, el('div', {}, r.stem), el('div', { class: 'small muted' }, `${QUESTION_TYPES[r.question_type]} · ตอบ ${r.answered ?? 0}/${r.n ?? 0}`)),
        el('td', { class: 'small' }, r.clo_codes || '—'),
        el('td', { class: 'num' }, r.difficulty ?? '—'), el('td', { class: 'num' }, r.discrimination ?? '—'),
        el('td', { class: 'small' }, el('span', { class: `badge ${r.flag === 'ใช้ได้' ? 'badge-ok' : 'badge-warn'}` }, r.flag)),
        el('td', {}, r.options ? el('div', { class: 'opt-dist' }, r.options.map((o) => el('div', { class: o.correct ? 'ok' : '' },
          `${o.correct ? '✓ ' : ''}${o.label}: ${o.chosen} / ${o.upper} / ${o.lower}`))) : el('span', { class: 'muted small' }, '—')))))))));
}

// ---------------------------------------------------------------- anti-cheating
async function anticheat(host, exam) {
  const rows = await rpc('report_anticheat', { p_exam_id: examId });
  const types = [...new Set(rows.flatMap((r) => Object.keys(r.by_type || {})))].sort();
  const headers = ['รหัส', 'ชื่อ-สกุล', 'สถานะ', 'Risk', 'ระดับ', 'Strike', 'Strike ที่มีผล', 'Event', 'รอพิจารณา', 'ยืนยัน', 'ไม่ยืนยัน', ...types.map((t) => ALL_EVENT_LABELS[t] || t)];
  const data = rows.map((r) => [r.student_code, r.full_name, (SESSION_LABELS[r.session_status] || [r.session_status])[0], r.risk_score,
    (RISK_LABELS[r.risk_level] || [''])[0], `${r.strike_count}/2`, (r.active_strikes || []).join(', '), r.events, r.pending, r.confirmed, r.dismissed,
    ...types.map((t) => r.by_type?.[t] || 0)]);
  host.append(el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
    el('div', { class: 'toolbar', style: 'justify-content:space-between' }, el('h2', {}, 'รายงาน Anti-Cheating'),
      exportBar((format) => exportRows({ kind: 'anticheat', examId, filename: fname(exam, 'anticheat'), headers, rows: data, format, sheet: 'Anti-Cheating' }), `Anti-Cheating ${exam?.title || ''}`)),
    el('p', { class: 'small muted', style: 'margin:0' }, 'Risk Score เป็นเครื่องมือช่วยคัดกรอง ไม่ใช่หลักฐานยืนยันการทุจริต · ดู Timeline รายบุคคลได้ที่หน้าติดตามการสอบ'),
    el('div', { class: 'table-wrap', style: 'max-height:70vh;overflow:auto' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, headers.map((h) => el('th', {}, h)))),
      el('tbody', {}, data.map((d) => el('tr', {}, d.map((v) => el('td', { class: typeof v === 'number' ? 'num' : '' }, String(v))))))))));
}

// ---------------------------------------------------------------- individual student (admin)
async function student(host) {
  const code = el('input', { class: 'input', placeholder: 'รหัสนักศึกษา', 'aria-label': 'รหัสนักศึกษา' });
  const out = el('div');
  const run = async () => {
    clear(out);
    if (!code.value.trim()) return;
    try {
      const rows = await rpc('report_student', { p_student_code: code.value.trim() });
      const headers = ['รายวิชา', 'การสอบ', 'วันที่สอบ', 'การเข้าสอบ', 'คะแนน', 'เต็ม', 'ร้อยละ', 'ผล', 'ประกาศผล', 'Strike', 'ผลราย CLO'];
      const data = rows.map((r) => [`${r.subject_code} ${r.subject_name}`, r.exam_title, r.exam_date ? fmtDate(r.exam_date) : '', r.attendance, r.score ?? '', r.max_score ?? '',
        r.percent ?? '', r.passed == null ? '' : r.passed ? 'ผ่าน' : 'ไม่ผ่าน', r.released ? 'ประกาศแล้ว' : 'ยังไม่ประกาศ', `${r.strike_count}/2`,
        Object.entries(r.clo || {}).map(([k, v]) => `${k} ${v.percent}% ${v.passed ? 'ผ่าน' : 'ไม่ผ่าน'}`).join(' · ')]);
      out.append(el('div', { class: 'toolbar', style: 'justify-content:flex-end' },
        exportBar((format) => exportRows({ kind: 'student_report', filename: `noes-student-${code.value.trim()}`, headers, rows: data, format, sheet: 'รายบุคคล' }), `รายงานนักศึกษา ${code.value.trim()}`)),
        rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, headers.map((h) => el('th', {}, h)))),
          el('tbody', {}, data.map((d) => el('tr', {}, d.map((v) => el('td', {}, String(v))))))))
          : el('p', { class: 'muted' }, 'ไม่พบข้อมูลการสอบของรหัสนี้'));
    } catch (e) { out.append(el('div', { class: 'alert alert-error' }, e.message)); }
  };
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  host.append(el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' }, el('h2', {}, 'รายงานคะแนนรายบุคคล (ทุกรายวิชา)'),
    el('div', { class: 'toolbar no-print' }, code, el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: run }, 'ค้นหา')), out));
}

window.addEventListener('hashchange', () => {
  const t = location.hash.slice(1);
  if (t !== tab && TABS.some(([k]) => k === t)) { tab = t; draw(); }
});
draw();
