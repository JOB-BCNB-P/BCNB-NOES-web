// Exam author / admin: subjects they author and their exams — create, edit and delete subjects.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast } from '../core/ui.js';
import { confirmDelete, editSubject } from '../core/author-actions.js';

const id = await requireAccess(['exam_author', 'admin']);
const main = renderShell({
  identity: id,
  onSignOut: () => signOut(),
  nav: [{ href: '#', label: 'รายวิชาของฉัน', current: true }],
});

async function load() {
  loading(main);
  const { data, error } = await supabase
    .from('subjects')
    .select('id, code, name_th, examinations(id, title, status, pass_percent)')
    .order('code');
  clear(main).append(el('div', { class: 'toolbar', style: 'justify-content:space-between' },
    el('h1', {}, 'รายวิชาที่ฉันจัดทำข้อสอบ'),
    el('button', { class: 'btn btn-primary', type: 'button', onclick: openCreate }, '+ สร้างรายวิชาที่จะสอบ')));
  if (error) { main.append(el('div', { class: 'alert alert-error' }, error.message)); return; }
  // RLS returns every active subject name; keep only those this user authors (exams visible = authored)
  const mine = id.roles.includes('admin') ? data : data.filter((s) => authored.has(s.id));
  if (!mine.length) { main.append(el('div', { class: 'card' }, 'ยังไม่มีรายวิชา กด "สร้างรายวิชาที่จะสอบ" เพื่อเริ่ม')); return; }
  for (const s of mine) {
    main.append(el('section', { class: 'card' },
      el('div', { class: 'toolbar', style: 'justify-content:space-between;align-items:flex-start' },
        el('div', {}, el('div', { class: 'muted small' }, s.code), el('h2', {}, el('a', { href: `subject.html?id=${s.id}` }, s.name_th))),
        el('div', { class: 'toolbar', style: 'gap:6px' },
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => { if (await editSubject(s)) load(); } }, 'แก้ไข'),
          el('button', { class: 'btn btn-ghost btn-sm btn-del', type: 'button', onclick: async () => { if (await confirmDelete('subject', s.id, `${s.code} ${s.name_th}`)) load(); } }, 'ลบ'))),
      el('div', { class: 'toolbar', style: 'margin-top:6px' }, ['clo:CLO', 'bank:คลังข้อสอบ', 'exams:ชุดข้อสอบ'].map((t) => { const [h, l] = t.split(':'); return el('a', { class: 'btn btn-ghost btn-sm', href: `subject.html?id=${s.id}#${h}` }, l); })),
      el('ul', { class: 'small', style: 'margin:8px 0 0;padding-left:18px' },
        (s.examinations || []).length ? s.examinations.map((e) => el('li', {}, el('a', { href: `exam.html?id=${e.id}` }, e.title), ` · สถานะ ${e.status} · เกณฑ์ผ่าน ${e.pass_percent}% · `,
          el('a', { href: `grading.html?exam=${e.id}` }, 'ตรวจอัตนัย'), ' · ', el('a', { href: `../reports/?exam=${e.id}#scores` }, 'รายงาน')))
          : el('li', { class: 'muted' }, 'ยังไม่มีชุดข้อสอบ'))));
  }
}

let authored = new Set();
async function loadAuthored() {
  const { data } = await supabase.from('subject_authors').select('subject_id').eq('profile_id', id.profile.id);
  authored = new Set((data || []).map((r) => r.subject_id));
}

function openCreate() {
  const code = el('input', { class: 'input', required: true, maxlength: 30, id: 'f-code' });
  const name = el('input', { class: 'input', required: true, maxlength: 200, id: 'f-name' });
  const dlg = el('dialog', { 'aria-labelledby': 'dlg-title' },
    el('form', { method: 'dialog' },
      el('div', { class: 'dialog-body' }, el('h2', { id: 'dlg-title' }, 'สร้างรายวิชาที่จะสอบ'),
        el('label', { class: 'field', for: 'f-code' }, 'รหัสวิชา', code),
        el('label', { class: 'field', for: 'f-name' }, 'ชื่อรายวิชา', name)),
      el('div', { class: 'dialog-actions' },
        el('button', { class: 'btn btn-ghost', value: 'cancel', formnovalidate: true }, 'ยกเลิก'),
        el('button', { class: 'btn btn-primary', value: 'ok' }, 'สร้าง'))));
  document.body.append(dlg);
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue === 'ok') {
      const { error } = await supabase.from('subjects').insert({ code: code.value.trim(), name_th: name.value.trim() });
      if (error) toast(error.code === '23505' ? 'รหัสวิชานี้มีอยู่แล้ว' : error.message, 'error');
      else { toast('สร้างรายวิชาแล้ว', 'ok'); await loadAuthored(); await load(); }
    }
    dlg.remove();
  });
  dlg.showModal();
}

await loadAuthored();
await load();
