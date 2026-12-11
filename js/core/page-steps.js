// "ขั้นตอนในหน้านี้" — the steps for the page the user is on, shown at the top of each menu page (instead of a
// separate guide page), with a link to the next menu in the workflow. Collapsible; the choice is remembered per page.
import { el, clear } from './ui.js';

// key = path from the site root (+ #tab where a page has tabs). step: [title, detail, roles?]
// next: { label, href (from site root), roles? }
const PAGES = {
  'admin/': {
    title: 'ลำดับการทำงานของผู้ดูแลระบบ',
    steps: [
      ['จัดการผู้ใช้งาน', 'เพิ่มผู้ใช้ กำหนดบทบาท ชั้นปีและห้องของนักศึกษา'],
      ['จัดการรายวิชาและข้อสอบ', 'สร้างรายวิชา → CLO → คลังข้อสอบ → ชุดข้อสอบ และกำหนดผู้จัดทำข้อสอบ'],
      ['การสอบทั้งหมด', 'รอบสอบ → เลือกนักศึกษาเข้าสอบ → มอบหมายผู้คุมสอบ → ตั้งค่า → กำหนดเวลา → เปิดสอบ'],
      ['ติดตามการสอบวันนี้', 'ดูสถานะผู้สอบแบบสด จัดการแจ้งเตือน'],
      ['เหตุการณ์ / Incident', 'พิจารณาและปิดเรื่องหลังสอบ'],
      ['รายงานและวิเคราะห์ผล', 'ประกาศผล และส่งออกรายงาน'],
      ['เจ้าหน้าที่และ Audit', 'ตรวจสอบการทำงานของเจ้าหน้าที่'],
    ],
    next: { label: 'เริ่มที่ 1. จัดการผู้ใช้งาน', href: 'admin/users.html' },
  },
  'admin/users.html': {
    steps: [
      ['เพิ่มผู้ใช้งาน', 'กด "+ เพิ่มผู้ใช้งาน" หรือ "นำเข้าจากไฟล์ CSV" (อีเมล @bcn.ac.th)'],
      ['กำหนดบทบาท', 'ผู้ดูแลระบบ / ผู้จัดทำข้อสอบ / ผู้คุมสอบ / นักศึกษา (หนึ่งคนมีได้หลายบทบาท)'],
      ['ใส่ชั้นปีและห้องของนักศึกษา', 'ใช้ตอนเลือกนักศึกษาเข้าสอบ เช่น ชั้นปีที่ 2 ห้อง A'],
      ['ตรวจสิทธิ์ด้วยรูปดวงตา 👁', 'ดูเมนูและข้อมูลที่ผู้ใช้นั้นเห็นจริง (อ่านอย่างเดียว)'],
      ['เมื่อขึ้นปีการศึกษาใหม่', 'กด "เลื่อนชั้นปี" ทีละรุ่น'],
    ],
    next: { label: '2. จัดการรายวิชาและข้อสอบ', href: 'author/' },
  },
  'author/': {
    steps: [
      ['สร้างรายวิชา', 'กด "+ สร้างรายวิชาที่จะสอบ" ใส่รหัสวิชาและชื่อรายวิชา'],
      ['เปิดรายวิชา', 'คลิกชื่อรายวิชา แล้วทำตามเมนูย่อย 1 → 4 ทางซ้าย'],
    ],
    next: { label: 'เปิดรายวิชา → 1. CLO ของรายวิชา', href: null },
  },
  'author/subject.html#clo': {
    steps: [
      ['เพิ่ม CLO', 'กด "+ เพิ่ม CLO" รหัสเป็นภาษาอังกฤษ/ตัวเลข ไม่เว้นวรรค เช่น CLO1'],
      ['ใส่คำอธิบาย', 'ผลลัพธ์การเรียนรู้ที่คาดหวังของรายวิชา'],
      ['ครบทุก CLO แล้ว', 'ไปสร้างข้อสอบในคลังข้อสอบ'],
    ],
    next: { label: '2. คลังข้อสอบ', href: '#bank' },
  },
  'author/subject.html#bank': {
    steps: [
      ['สร้างคลังข้อสอบ', 'กด "+ คลังใหม่" (ครั้งแรกเท่านั้น)'],
      ['เพิ่มข้อสอบ', 'กด "+ เพิ่มข้อสอบ" เลือกประเภท พิมพ์โจทย์ ตัวเลือก และติ๊กคำตอบที่ถูก'],
      ['ผูก CLO ทุกข้อ', 'ข้อที่ยังไม่มี CLO จะมีแถบสีส้ม'],
      ['ข้อสอบจำนวนมาก', 'บันทึก Excel เป็น "CSV UTF-8" แล้วกด "นำเข้า CSV"'],
    ],
    next: { label: '3. ชุดข้อสอบ', href: '#exams' },
  },
  'author/subject.html#exams': {
    steps: [
      ['สร้างชุดข้อสอบ', 'กด "+ สร้างชุดข้อสอบ" ใส่ชื่อ เวลา จำนวนข้อต่อชุด และจำนวนชุด'],
      ['ตั้งค่าในหน้าชุดข้อสอบ', 'กด "แก้ไข" → เกณฑ์ผ่าน → Blueprint → สร้างชุด → ตรวจความพร้อม'],
      ['หลังปิดสอบ', 'กด "ตรวจอัตนัย" เพื่อให้คะแนนข้ออัตนัย'],
    ],
    next: { label: 'ผู้ดูแลระบบ: การสอบทั้งหมด (จัดรอบและนักศึกษา)', href: 'admin/exams.html', roles: ['admin'] },
  },
  'author/subject.html#authors': {
    steps: [
      ['เพิ่มผู้จัดทำข้อสอบ', 'เลือกอาจารย์ที่มีบทบาท "ผู้จัดทำข้อสอบ" ให้รับผิดชอบรายวิชานี้'],
      ['ผู้จัดทำข้อสอบเห็นเฉพาะวิชาที่ได้รับมอบหมาย', 'ตรวจได้ด้วยรูปดวงตาในหน้าจัดการผู้ใช้งาน'],
    ],
  },
  'author/exam.html': {
    steps: [
      ['ตั้งค่าชุดข้อสอบ', 'เวลา สลับข้อ/ตัวเลือก การแสดงคะแนนและเฉลย คำชี้แจง'],
      ['เกณฑ์ผ่าน', 'ทั้งฉบับ และราย CLO (เว้นว่าง = ใช้เกณฑ์ทั้งฉบับ)'],
      ['Blueprint', 'จำนวนข้อตาม CLO / แท็ก / ความยาก'],
      ['บันทึกและสร้างชุดข้อสอบ', 'แล้วเปิดดูตัวอย่างแต่ละชุด'],
      ['ตรวจความพร้อม', 'ทุกรายการต้องเป็น ✓ แล้วแจ้งผู้ดูแลระบบ'],
    ],
    next: { label: 'ผู้ดูแลระบบ: การสอบทั้งหมด', href: 'admin/exams.html', roles: ['admin'] },
  },
  'author/grading.html': {
    steps: [
      ['ให้คะแนน', 'พิมพ์คะแนนแล้วกด Enter (ค่าเริ่มต้นซ่อนชื่อนักศึกษา)'],
      ['ตรวจครบทุกข้อ', 'แจ้งผู้ดูแลระบบให้ประกาศผล'],
    ],
  },
  'admin/exams.html': {
    steps: [
      ['เลือกการสอบ', 'กด "จัดการ" ที่การสอบที่ผู้จัดทำข้อสอบแจ้งว่าพร้อม'],
    ],
  },
  'admin/exam.html': {
    steps: [
      ['ตรวจความพร้อม', 'ทุกรายการต้องเป็น ✓'],
      ['เพิ่มรอบสอบ', 'ห้อง เวลาเริ่ม–สิ้นสุด ความจุ (≤ 200)'],
      ['เลือกนักศึกษาเข้าสอบ', 'กด "เลือกนักศึกษา" → เลือกชั้นปี/ห้อง → ติ๊กรายชื่อ'],
      ['มอบหมายผู้คุมสอบ', 'เลือกอาจารย์ รอบสอบ และสิทธิ์'],
      ['ตั้งค่าการป้องกันการทุจริต', 'เช่น โหมดเข้มงวด (ออกจากหน้าข้อสอบ = ล็อก)'],
      ['กำหนดเวลาสอบ', 'ข้อสอบจะถูกล็อก'],
      ['เปิดสอบ / ปิดสอบ / เก็บถาวร', 'ตามเวลาจริงของการสอบ'],
    ],
    next: { label: '4. ติดตามการสอบวันนี้', href: 'proctor/' },
  },
  'proctor/': {
    steps: [
      ['เลือกวิชาที่คุมสอบ', 'เห็นเฉพาะวิชาและช่วงเวลาที่ได้รับมอบหมาย (ประมาณ 30 นาทีก่อนเปิดห้อง)'],
      ['เปิดหน้าติดตามห้องสอบ', 'คลิกการ์ดวิชา'],
    ],
    next: { label: 'คลิกการ์ดวิชาเพื่อเริ่มคุมสอบ', href: null },
  },
  'proctor/monitor.html': {
    steps: [
      ['เปิดเสียงไซเรน', 'แตะปุ่ม "🔊 แตะเพื่อเปิดเสียงไซเรน" ตั้งแต่เริ่ม'],
      ['ตรวจรายชื่อ', 'ดู "ยังไม่เข้าสอบ" และกรองตามห้อง/กลุ่ม'],
      ['ดูแจ้งเตือน', '🔔 = เตือนครั้งที่ 1 · 🚨 = หมดสิทธิ์สอบ → เดินไปตรวจสอบที่โต๊ะนักศึกษา'],
      ['พิจารณาเหตุการณ์', 'แผงขวา → รอพิจารณา → ยืนยัน / ไม่ยืนยัน (ใส่เหตุผล)'],
      ['ช่วยเหลือนักศึกษา', 'คลิกชื่อ → ส่งข้อความ / ปลดล็อก / เพิ่มเวลา / คืนสิทธิ์สอบ'],
      ['หลังสอบ', 'บันทึกหมายเหตุ แล้วดูรายงาน Anti-Cheating'],
    ],
  },
  'admin/incidents.html': {
    steps: [
      ['เปิดเหตุการณ์ที่ยังไม่ปิด', 'อ่านหลักฐาน และคำชี้แจงของนักศึกษา/ผู้คุมสอบ'],
      ['บันทึกผลการพิจารณา', 'แล้วปิดเรื่อง'],
    ],
    next: { label: '6. รายงานและวิเคราะห์ผล', href: 'reports/' },
  },
  'reports/': {
    steps: [
      ['เลือกการสอบ', 'แล้วเลือกแท็บรายงาน'],
      ['ประกาศผล (ผู้ดูแลระบบ)', 'แท็บ ผลสอบรายบุคคล → "ประกาศผล" หลังตรวจอัตนัยครบ', ['admin']],
      ['ส่งออก', 'Excel / CSV / PDF'],
    ],
  },
  'admin/staff.html': {
    steps: [
      ['ดูกิจกรรมที่ควรตรวจสอบ', 'เป็นการแจ้งเตือน ไม่ใช่การตัดสินว่าผิด'],
      ['ดูรายละเอียด', 'Timeline และ Audit Log แสดงค่าก่อน → หลัง'],
      ['ตรวจความสมบูรณ์ของ Log', 'ยืนยันว่าไม่มีการแก้ไขย้อนหลัง'],
    ],
  },
  'student/#exams': {
    steps: [
      ['เปิดโหมดห้ามรบกวน', 'ไม่ใช่โหมดเครื่องบิน และปิด "อนุญาตสายเรียกซ้ำ"'],
      ['กด "เข้าห้องสอบ"', 'เมื่อถึงเวลาเปิดห้อง อ่านระเบียบแล้วกดเริ่มทำข้อสอบ'],
      ['ห้ามออกจากหน้าข้อสอบ', 'การสลับแอป/แท็บถูกบันทึกและอาจถูกล็อกหรือหมดสิทธิ์สอบ'],
      ['ส่งข้อสอบ', 'ตรวจข้อที่ยังไม่ตอบ แล้วกดส่ง'],
    ],
    next: { label: '2. ผลคะแนนสอบ', href: 'student/#results' },
  },
  'student/#results': {
    steps: [['ดูผลสอบ', 'แสดงเมื่อผู้ดูแลระบบประกาศผลแล้ว']],
  },
};

const HIDE_KEY = 'noes-steps-hidden';
const hidden = () => { try { return JSON.parse(localStorage.getItem(HIDE_KEY) || '{}'); } catch { return {}; } };

function pageKey(base) {
  const root = new URL(base || './', location.href).pathname;
  let p = location.pathname.startsWith(root) ? location.pathname.slice(root.length) : location.pathname;
  p = p.replace(/index\.html$/, '');
  if (p === 'author/subject.html') return `${p}#${['clo', 'exams', 'authors'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'bank'}`;
  if (p === 'student/') return `${p}#${location.hash === '#results' ? 'results' : 'exams'}`;
  return p;
}

export function renderPageSteps(host, roles, base) {
  const key = pageKey(base);
  const page = PAGES[key];
  clear(host);
  if (!page) { host.hidden = true; return; }
  const steps = page.steps.filter((s) => !s[2] || s[2].some((r) => roles.includes(r)));
  const next = page.next && (!page.next.roles || page.next.roles.some((r) => roles.includes(r))) ? page.next : null;
  const isHidden = !!hidden()[key];
  host.hidden = false;
  const body = el('div', { class: 'ps-body', id: 'ps-body' }, el('div', { class: 'ps-inner' },
    el('ol', { class: 'ps-steps' }, steps.map(([t, d]) => el('li', {}, el('b', {}, t), el('span', { class: 'muted' }, d)))),
    next ? (next.href
      ? el('a', { class: 'btn btn-outline btn-sm ps-next', href: next.href.startsWith('#') ? next.href : base + next.href }, `ขั้นต่อไป: ${next.label} →`)
      : el('div', { class: 'small muted ps-next' }, `ขั้นต่อไป: ${next.label}`)) : null));
  const toggle = el('button', { class: 'ps-toggle', type: 'button', 'aria-expanded': String(!isHidden), 'aria-controls': 'ps-body',
    onclick: () => {
      const h = hidden(); const now = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!now)); card.classList.toggle('collapsed', now);
      if (now) h[key] = 1; else delete h[key];
      try { localStorage.setItem(HIDE_KEY, JSON.stringify(h)); } catch { /* ignore */ }
    } },
  el('span', { class: 'ps-icon', 'aria-hidden': 'true' }, '🧭'),
  el('span', { class: 'ps-title' }, page.title || `ขั้นตอนในหน้านี้ (${steps.length} ขั้น)`),
  el('span', { class: 'ps-caret', 'aria-hidden': 'true' }, '⌃'));
  const card = el('section', { class: `page-steps${isHidden ? ' collapsed' : ''}`, 'aria-label': 'ขั้นตอนในหน้านี้' }, toggle, body);
  host.append(card);
}
