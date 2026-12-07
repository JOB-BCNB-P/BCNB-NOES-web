// Edit/delete helpers shared by the exam-author pages (admins and exam authors).
// Deleting always goes through the server function author_delete(), which refuses anything an exam,
// an answer or a result depends on, requires a reason and writes the audit trail.
import { supabase, rpc, cleanMessage } from './supabase-client.js';
import { el, openDialog, toast } from './ui.js';

const KIND_TH = Object.freeze({ subject: 'รายวิชา', clo: 'CLO', bank: 'คลังข้อสอบ', question: 'ข้อสอบ', exam: 'ชุดข้อสอบ' });
const WARN = Object.freeze({
  subject: 'จะลบ CLO คลังข้อสอบ ข้อสอบ และชุดข้อสอบฉบับร่างทั้งหมดของรายวิชานี้ — ทำได้เฉพาะเมื่อยังไม่มีชุดข้อสอบที่กำหนดเวลา/มีผู้สอบ',
  clo: 'ข้อสอบที่ผูกกับ CLO นี้ (เฉพาะที่ยังไม่ถูกใช้สอบ) จะถูกถอด CLO นี้ออก',
  bank: 'จะลบข้อสอบทุกข้อในคลังนี้ — ทำได้เมื่อยังไม่มีข้อใดถูกใช้ในชุดข้อสอบ',
  question: 'ทำได้เมื่อข้อนี้ยังไม่ถูกใช้ในชุดข้อสอบ ถ้าถูกใช้แล้วให้ "ปิดใช้งาน" แทน',
  exam: 'ทำได้เฉพาะชุดข้อสอบสถานะ "ร่าง" ที่ยังไม่มีผู้มีสิทธิ์สอบลงทะเบียน',
});

// Asks for confirmation + reason, deletes on the server, removes orphaned images. Resolves true when deleted.
export async function confirmDelete(kind, rowId, label) {
  const reason = el('textarea', { class: 'input', rows: 3, maxlength: 500, required: true, minlength: 3, placeholder: 'เช่น สร้างซ้ำ / พิมพ์ผิด / ไม่ใช้แล้ว' });
  const form = await openDialog(`ลบ${KIND_TH[kind]}นี้หรือไม่?`, el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('div', { class: 'alert alert-error' }, el('b', {}, `${KIND_TH[kind]}: ${label}`), el('br'), WARN[kind], el('br'), 'การลบไม่สามารถย้อนกลับได้ และจะถูกบันทึกใน Audit Log'),
    el('label', { class: 'field' }, 'เหตุผลในการลบ (จำเป็น)', reason)), 'ยืนยันลบ', 'btn-danger', { cancelLabel: 'ยกเลิก' });
  if (!form) return false;
  try {
    const r = await rpc('author_delete', { p_kind: kind, p_id: rowId, p_reason: reason.value.trim() });
    const images = (r && r.images) || [];
    if (images.length) {
      const { error } = await supabase.storage.from('question-images').remove(images);
      if (error) console.warn('NOES: image cleanup', error.message);
    }
    toast(`ลบ${KIND_TH[kind]}แล้ว`, 'ok');
    return true;
  } catch (e) {
    toast(cleanMessage(e.message || String(e)), 'error', 8000);
    return false;
  }
}

// Edit a subject's code and name (RLS: admins and the subject's authors).
export async function editSubject(s) {
  const code = el('input', { class: 'input', required: true, maxlength: 30, value: s.code });
  const name = el('input', { class: 'input', required: true, maxlength: 200, value: s.name_th });
  const form = await openDialog('แก้ไขรายวิชา', el('div', { style: 'display:flex;flex-direction:column;gap:12px' },
    el('label', { class: 'field' }, 'รหัสวิชา', code), el('label', { class: 'field' }, 'ชื่อรายวิชา', name)), 'บันทึก');
  if (!form) return false;
  const { data, error } = await supabase.from('subjects').update({ code: code.value.trim(), name_th: name.value.trim() }).eq('id', s.id).select('id');
  if (error) { toast(error.code === '23505' ? 'รหัสวิชานี้มีอยู่แล้ว' : cleanMessage(error.message), 'error'); return false; }
  if (!data || !data.length) { toast('บันทึกไม่สำเร็จ — ท่านไม่มีสิทธิ์แก้ไขรายวิชานี้', 'error'); return false; }  // RLS filtered the row
  toast('บันทึกแล้ว', 'ok');
  return true;
}
