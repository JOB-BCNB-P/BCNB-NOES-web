// Admin: read-only "view as user". Shows the menu and the data a user sees, evaluated on the server with that
// user's identity for one call (admin_preview_user). The admin cannot act as the user; every preview is logged.
import { requireAccess, signOut } from '../core/auth.js';
import { rpc, cleanMessage } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, fmtDateTime, fmtTime, icon, roleMenu, examStatusBadge, queryParam, ROLE_LABELS, STATUS_LABELS } from '../core/ui.js';
import { adminNav } from './admin-nav.js';

const me = await requireAccess(['admin']);
const main = renderShell({ identity: me, onSignOut: () => signOut(), nav: adminNav('users') });
const userId = queryParam('user');

const SESSION_TH = { not_started: 'ยังไม่เริ่ม', in_progress: 'กำลังสอบ', locked: 'ถูกระงับชั่วคราว', submitted: 'ส่งแล้ว',
  auto_submitted: 'ส่งอัตโนมัติ', terminated_due_to_misconduct: 'หมดสิทธิ์สอบ', absent: 'ขาดสอบ' };
const yes = (b, t) => el('span', { class: `badge ${b ? 'badge-ok' : 'badge-neutral'}` }, `${t}: ${b ? 'ได้' : 'ไม่ได้'}`);
const section = (title, ...body) => el('section', { class: 'card pv-card', style: 'display:flex;flex-direction:column;gap:10px' }, el('h2', {}, title), ...body);
const table = (heads, rows, empty) => rows.length
  ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, heads.map((h) => el('th', {}, h)))),
    el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, c)))))))
  : el('div', { class: 'muted' }, empty);

// The user's sidebar, drawn from the same menu definition the real pages use.
function menuPreview(roles) {
  const items = roleMenu(roles);
  return el('div', { class: 'pv-phone', 'aria-label': 'เมนูที่ผู้ใช้เห็น' },
    el('div', { class: 'pv-phone-bar' }, el('span', {}), el('span', {}), el('span', {})),
    items.length ? el('div', { class: 'pv-menu' }, items.map((n) => n.children
      ? el('div', {}, el('div', { class: 'pv-item' }, icon(n.icon), n.label), n.children.map((c) => el('div', { class: 'pv-item pv-sub' }, c.label)))
      : el('div', { class: 'pv-item' }, icon(n.icon), n.label)))
      : el('div', { class: 'muted small', style: 'padding:12px' }, 'ไม่มีเมนู — ผู้ใช้ไม่มีบทบาทใด เข้าระบบแล้วจะเห็นข้อความ "ไม่มีสิทธิ์"'));
}

async function draw() {
  loading(main, 'กำลังเตรียมมุมมองของผู้ใช้…');
  let d;
  try { d = await rpc('admin_preview_user', { p_profile_id: userId }); } catch (e) {
    clear(main).append(el('a', { class: 'btn btn-ghost btn-sm', href: 'users.html', style: 'align-self:flex-start' }, '← กลับไปจัดการผู้ใช้งาน'),
      el('div', { class: 'alert alert-error' }, cleanMessage(e.message || String(e))));
    return;
  }
  const p = d.profile, roles = d.roles || [], live = d.live;
  const name = p.full_name || p.email;
  const notes = [];
  if (p.status !== 'active') notes.push(`บัญชีสถานะ "${STATUS_LABELS[p.status] || p.status}" — ผู้ใช้เข้าระบบไม่ได้ จึงยังไม่เห็นข้อมูลใด ๆ`);
  else if (!p.has_signed_in) notes.push('ผู้ใช้ยังไม่เคยเข้าสู่ระบบ — แสดงได้เฉพาะบทบาท เมนู และการมอบหมาย ข้อมูลที่ผู้ใช้จะเห็นจริงจะตรวจได้หลังผู้ใช้เข้าสู่ระบบครั้งแรก');
  if (live && live.error) notes.push(`ประเมินมุมมองไม่สำเร็จ: ${live.error}`);

  clear(main).append(
    el('a', { class: 'btn btn-ghost btn-sm', href: 'users.html', style: 'align-self:flex-start' }, '← กลับไปจัดการผู้ใช้งาน'),
    el('div', { class: 'pv-banner', role: 'status' },
      el('span', { class: 'pv-eye' }, icon('eye', 26)),
      el('div', { class: 'pv-banner-text' },
        el('div', { class: 'small' }, 'กำลังดูตัวอย่างในมุมมองของ'),
        el('h1', {}, name), el('div', { class: 'small' }, `${p.email} · ${roles.map((r) => ROLE_LABELS[r] || r).join(', ') || 'ไม่มีบทบาท'}`),
        el('div', { class: 'small pv-ro' }, '👁 อ่านอย่างเดียว · ไม่ได้เข้าสู่ระบบแทนผู้ใช้ และทำรายการแทนไม่ได้ · ระบบบันทึกการเปิดดูนี้ใน Staff Log')),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: draw }, 'รีเฟรช')),
    notes.map((n) => el('div', { class: 'alert alert-info' }, n)),
    el('div', { class: 'pv-grid' },
      el('div', { class: 'pv-side' }, el('h2', { class: 'pv-side-title' }, 'เมนูที่ผู้ใช้เห็น'), menuPreview(roles),
        el('div', { class: 'muted small' }, `ข้อมูล ณ ${fmtDateTime(d.generated_at)}`)),
      el('div', { class: 'pv-main' },
        section('บทบาทและสิทธิ์ที่ได้รับ',
          el('div', { class: 'toolbar', style: 'gap:6px' }, roles.length ? roles.map((r) => el('span', { class: 'badge badge-info' }, ROLE_LABELS[r] || r)) : el('span', { class: 'badge badge-neutral' }, 'ไม่มีบทบาท')),
          d.permissions?.length ? el('details', {}, el('summary', { class: 'small' }, `สิทธิ์ย่อย ${d.permissions.length} รายการ`),
            el('div', { class: 'toolbar', style: 'gap:4px;margin-top:8px' }, d.permissions.map((x) => el('code', { class: 'pv-perm' }, x)))) : null,
          d.student ? el('div', { class: 'small' }, `รหัสนักศึกษา ${d.student.student_code} · กลุ่มเรียน ${d.student.class_group || '—'} · รุ่น ${d.student.cohort || '—'}`) : null),
        live?.is_admin ? section('ผู้ดูแลระบบ', el('div', { class: 'alert alert-info' }, 'ผู้ใช้นี้เป็นผู้ดูแลระบบ จึงเห็นข้อมูลทุกส่วนของระบบ')) : null,
        roles.includes('student') ? [
          section('นักศึกษา: เมนู "ข้อสอบ" — รายวิชาที่เห็นวันนี้',
            live ? table(['รายวิชา', 'การสอบ', 'ห้อง', 'เวลา', 'สถานะ', 'เข้าห้องสอบ'], (live.student_exams || []).map((x) => [
              `${x.subject_code} ${x.subject_name}`, x.exam_title, x.room || '—', `${fmtTime(x.starts_at)}–${fmtTime(x.ends_at)}`,
              SESSION_TH[x.session_status] || x.session_status,
              el('span', { class: `badge ${x.can_enter ? 'badge-ok' : 'badge-neutral'}` }, x.can_enter ? 'เข้าได้ตอนนี้' : 'ยังเข้าไม่ได้')]),
              'วันนี้ผู้ใช้ไม่เห็นรายวิชาที่ต้องสอบ (รายวิชาของวันอื่นจะแสดงเมื่อถึงวันสอบ)') : el('div', { class: 'muted' }, '—')),
          section('นักศึกษา: เมนู "ผลคะแนนสอบ" — ผลที่ประกาศแล้ว',
            live ? table(['รายวิชา', 'การสอบ', 'คะแนน', 'ผล', 'ประกาศเมื่อ'], (live.student_results || []).map((x) => [
              `${x.subject_code} ${x.subject_name}`, x.exam_title, `${x.score}/${x.max_score} (${x.percent}%)`,
              el('span', { class: `badge ${x.passed ? 'badge-ok' : 'badge-bad'}` }, x.passed ? 'ผ่าน' : 'ไม่ผ่าน'), fmtDateTime(x.released_at)]),
              'ยังไม่มีผลสอบที่ประกาศให้ผู้ใช้เห็น') : el('div', { class: 'muted' }, '—'))] : null,
        roles.includes('proctor') ? [
          section('ผู้คุมสอบ: เมนู "ติดตามการสอบวันนี้" — ที่เห็นตอนนี้',
            live ? table(['รายวิชา', 'การสอบ', 'สถานะ', 'ห้อง', 'เริ่ม', 'ผู้มีสิทธิ์สอบ'], (live.monitor_now || []).map((x) => [
              x.subject, x.exam_title, examStatusBadge(x.exam_status), x.rooms || '—', fmtDateTime(x.first_start), String(x.registered)]),
              'ตอนนี้ผู้ใช้ไม่เห็นการสอบใด (เห็นเฉพาะช่วงเวลาที่ได้รับมอบหมาย)') : el('div', { class: 'muted' }, '—')),
          section('ผู้คุมสอบ: การมอบหมายทั้งหมด',
            table(['รายวิชา / การสอบ', 'ห้อง', 'ช่วงที่เห็นได้', 'สิทธิ์', 'ตอนนี้'], (d.proctor_assignments || []).map((a) => [
              el('div', {}, el('b', {}, a.exam_title), el('div', { class: 'muted small' }, a.subject)), a.room || 'ทุกห้อง',
              `${fmtDateTime(a.valid_from)} – ${fmtDateTime(a.valid_to)}`,
              el('div', { class: 'toolbar', style: 'gap:4px' }, yes(a.can_extend_time, 'เพิ่มเวลา'), yes(a.can_unlock, 'ปลดล็อก'), yes(a.can_confirm_strike, 'ยืนยัน Strike')),
              el('span', { class: `badge ${a.active_now ? 'badge-ok' : 'badge-neutral'}` }, a.active_now ? 'เห็นได้' : 'นอกช่วงเวลา')]),
              'ยังไม่ได้รับมอบหมายให้คุมสอบ'))] : null,
        roles.includes('exam_author') ? section('ผู้จัดทำข้อสอบ: เมนู "รายวิชาของฉัน"',
          live ? table(['รหัสวิชา', 'ชื่อรายวิชา', 'ชุดข้อสอบ', 'ข้อสอบในคลัง'], (live.author_subjects || []).map((s) => [s.code, s.name, String(s.exams), String(s.questions)]),
            'ผู้ใช้ยังไม่ได้รับผิดชอบรายวิชาใด') : el('div', { class: 'muted' }, '—')) : null)));
}

if (!userId) clear(main).append(el('div', { class: 'alert alert-error' }, 'ไม่ได้ระบุผู้ใช้'));
else draw();
