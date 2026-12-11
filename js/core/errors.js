// Turns database / network error texts into clear Thai messages for users.
// Used by cleanMessage() (supabase-client.js) and by every error toast, so no raw English constraint text reaches the screen.

// check constraints and other named rules → what the user should fix
const CONSTRAINTS = {
  course_learning_outcomes_code_check: 'รหัส CLO ใช้ได้เฉพาะตัวอักษรภาษาอังกฤษ ตัวเลข และ . _ - ไม่เว้นวรรค ไม่เกิน 20 ตัว เช่น CLO1',
  course_learning_outcomes_subject_id_code_key: 'รหัส CLO นี้มีอยู่แล้วในรายวิชานี้',
  subjects_code_key: 'รหัสวิชานี้มีอยู่แล้ว',
  subject_authors_subject_id_profile_id_key: 'ผู้ใช้นี้เป็นผู้จัดทำข้อสอบของรายวิชานี้อยู่แล้ว',
  subjects_program_id_code_key: 'รหัสวิชานี้มีอยู่แล้ว',
  profiles_email_bcn: 'อีเมลต้องเป็นบัญชีของวิทยาลัย (@bcn.ac.th)',
  profiles_email_lowercase: 'อีเมลต้องเป็นตัวพิมพ์เล็กทั้งหมด',
  profiles_email_key: 'อีเมลนี้มีผู้ใช้งานแล้ว',
  students_student_code_key: 'รหัสนักศึกษานี้มีอยู่แล้ว',
  students_year_level_range: 'ชั้นปีต้องอยู่ระหว่าง 1–6',
  examination_schedules_capacity_check: 'ความจุห้องสอบต้องอยู่ระหว่าง 1–200 คน',
  schedule_window: 'เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่มสอบ',
  schedule_access: 'เวลาเปิดห้องสอบต้องไม่ช้ากว่าเวลาเริ่มสอบ',
  assignment_window: 'เวลาสิ้นสุดการมอบหมายต้องอยู่หลังเวลาเริ่ม',
  examinations_duration_minutes_check: 'เวลาทำข้อสอบต้องอยู่ระหว่าง 1–600 นาที',
  examinations_pass_percent_check: 'เกณฑ์ผ่านต้องอยู่ระหว่าง 0–100%',
  examinations_questions_per_set_check: 'จำนวนข้อต่อชุดต้องมากกว่า 0',
  examinations_sets_count_check: 'จำนวนชุดข้อสอบต้องอยู่ระหว่าง 1–20 ชุด',
  examinations_max_attempts_check: 'จำนวนครั้งที่สอบได้ต้องอยู่ระหว่าง 1–5 ครั้ง',
  exam_clo_criteria_pass_percent_check: 'เกณฑ์ผ่านราย CLO ต้องอยู่ระหว่าง 0–100%',
  questions_difficulty_check: 'ระดับความยากต้องอยู่ระหว่าง 1–5',
  questions_points_check: 'คะแนนต้องไม่ติดลบ',
  exam_questions_points_check: 'คะแนนต้องไม่ติดลบ',
  exam_answers_awarded_points_check: 'คะแนนที่ให้ต้องไม่ติดลบ',
  result_score_range: 'คะแนนต้องอยู่ระหว่าง 0 ถึงคะแนนเต็ม',
  exam_sessions_extra_minutes_check: 'เวลาที่เพิ่มรวมต้องไม่เกิน 600 นาที',
  anti_cheat_settings_tab_switch_min_seconds_check: 'เวลาขั้นต่ำของการสลับแท็บต้องอยู่ระหว่าง 0–600 วินาที',
  leave_lock_seconds_range: 'เวลาล็อกชั่วคราวต้องอยู่ระหว่าง 0–600 วินาที',
  auto_strike_subset: 'เหตุการณ์ Auto-Strike ต้องถูกเลือกเป็นเหตุการณ์ที่นับ Strike ด้วย',
  auto_strike_no_technical: 'เหตุการณ์ทางเทคนิค (เน็ตหลุด หมุนจอ ฯลฯ) ตั้งเป็น Auto-Strike ไม่ได้',
  auto_strike_no_printscreen: 'การกด Print Screen ตั้งเป็น Auto-Strike ไม่ได้ (ใช้แบบรอพิจารณา)',
  strike_no_network: 'เน็ตหลุด/เชื่อมต่อใหม่ นับเป็น Strike ไม่ได้',
};

// column names in "null value in column ..." messages
const COLUMNS = {
  code: 'รหัส', name_th: 'ชื่อ', title: 'ชื่อ', description: 'คำอธิบาย', stem: 'โจทย์', email: 'อีเมล', full_name: 'ชื่อ-สกุล',
  student_code: 'รหัสนักศึกษา', starts_at: 'เวลาเริ่มสอบ', ends_at: 'เวลาสิ้นสุด', duration_minutes: 'เวลาทำข้อสอบ', room: 'ห้องสอบ',
  name: 'ชื่อ', bank_id: 'คลังข้อสอบ', subject_id: 'รายวิชา',
};

export function friendlyError(msg = '') {
  const m = String(msg ?? '').replace(/^NOES:\s*/, '').trim();
  if (!m) return 'เกิดข้อผิดพลาด กรุณาลองใหม่';
  const named = m.match(/constraint "([^"]+)"/);
  if (named && CONSTRAINTS[named[1]]) return CONSTRAINTS[named[1]];
  if (/duplicate key value|23505/i.test(m)) return 'ข้อมูลนี้มีอยู่แล้ว (ซ้ำกับรายการเดิม)';
  const nul = m.match(/null value in column "([^"]+)"/);
  if (nul) return `กรุณากรอก${COLUMNS[nul[1]] || 'ข้อมูลที่จำเป็น'}ให้ครบ`;
  if (/violates check constraint/i.test(m)) return 'ข้อมูลไม่อยู่ในรูปแบบหรือช่วงที่กำหนด กรุณาตรวจสอบอีกครั้ง';
  if (/violates foreign key constraint/i.test(m))
    return /update or delete/i.test(m) ? 'ลบไม่ได้ เพราะมีข้อมูลอื่นอ้างอิงรายการนี้อยู่' : 'ข้อมูลที่อ้างอิงไม่มีอยู่ในระบบ';
  if (/value too long/i.test(m)) return 'ข้อความยาวเกินกำหนด';
  if (/invalid input syntax/i.test(m)) return 'รูปแบบข้อมูลไม่ถูกต้อง (เช่น ตัวเลขหรือวันที่)';
  if (/permission denied|row-level security|insufficient_privilege/i.test(m)) return 'ท่านไม่มีสิทธิ์ดำเนินการนี้';
  if (/Could not find the function|schema cache/i.test(m))
    return 'ฐานข้อมูลยังไม่ได้ติดตั้งส่วนนี้ (ยังไม่ได้รัน migration ใน Supabase) — แจ้งผู้ดูแลระบบให้รันไฟล์ migration ล่าสุด';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต';
  if (/JWT expired|invalid JWT|refresh token/i.test(m)) return 'การเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่';
  return m;
}
