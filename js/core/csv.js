// CSV import helpers for user lists (pure functions; unit-tested with Node).

export const USER_CSV_HEADERS = ['email', 'full_name', 'roles', 'student_code', 'program_code', 'year_level', 'class_group', 'cohort', 'status'];

// RFC 4180-style parser: quotes, escaped quotes, commas/newlines inside quotes, CRLF, UTF-8 BOM.
export function parseCSV(text) {
  const src = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

// Converts CSV rows into user records for admin_import_users().
// roles may be separated by "|" or ";" (e.g. "proctor|exam_author").
export function toUserRecords(rows) {
  if (!rows.length) return { records: [], errors: ['ไฟล์ว่าง'] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const missing = ['email', 'roles'].filter((h) => !header.includes(h));
  if (missing.length) return { records: [], errors: [`ไม่พบคอลัมน์: ${missing.join(', ')}`] };
  const records = rows.slice(1).map((r) => {
    const o = {};
    header.forEach((h, i) => {
      if (USER_CSV_HEADERS.includes(h)) o[h] = (r[i] ?? '').trim();
    });
    o.email = (o.email || '').toLowerCase();
    o.roles = (o.roles || '').split(/[|;]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!o.status) delete o.status;
    for (const k of ['full_name', 'student_code', 'program_code', 'year_level', 'class_group', 'cohort']) if (!o[k]) delete o[k];
    return o;
  });
  return { records, errors: [] };
}

export function userCsvTemplate() {
  return '﻿' + [
    USER_CSV_HEADERS.join(','),
    'student01@bcn.ac.th,นางสาวตัวอย่าง ใจดี,student,6701001,BNS,1,A,2567,active',
    'teacher01@bcn.ac.th,อาจารย์ตัวอย่าง,proctor|exam_author,,,,,,active',
  ].join('\r\n');
}

// ---------- question import ----------
export const QUESTION_CSV_HEADERS = ['type', 'stem', 'points', 'difficulty', 'blueprint_tag', 'clo_codes', 'options',
  'correct', 'match_keys', 'accepted_answers', 'explanation', 'group_key'];

const TYPE_ALIASES = {
  mcq: 'mcq', 'ปรนัย': 'mcq', multiple_response: 'multiple_response', 'หลายคำตอบ': 'multiple_response',
  true_false: 'true_false', 'ถูกผิด': 'true_false', 'ถูก/ผิด': 'true_false', matching: 'matching', 'จับคู่': 'matching',
  short_answer: 'short_answer', 'ตอบสั้น': 'short_answer', essay: 'essay', 'อัตนัย': 'essay',
};
const THAI_LETTERS = ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ', 'ช', 'ซ'];
const split = (v) => String(v || '').split('|').map((s) => s.trim()).filter(Boolean);

// "1|3", "ก|ค", "a|c" -> zero-based indexes
export function parseCorrect(v) {
  return split(v).map((t) => {
    const lower = t.toLowerCase();
    if (/^\d+$/.test(t)) return Number(t) - 1;
    if (THAI_LETTERS.includes(t)) return THAI_LETTERS.indexOf(t);
    if (/^[a-h]$/.test(lower)) return lower.charCodeAt(0) - 97;
    return -1;
  });
}

// Converts CSV rows to payloads for author_import_questions(); the server re-validates every row.
export function toQuestionRecords(rows) {
  if (!rows.length) return { records: [], errors: ['ไฟล์ว่าง'] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const missing = ['type', 'stem'].filter((h) => !header.includes(h));
  if (missing.length) return { records: [], errors: [`ไม่พบคอลัมน์: ${missing.join(', ')}`] };
  const records = rows.slice(1).map((r) => {
    const o = {};
    header.forEach((h, i) => { if (QUESTION_CSV_HEADERS.includes(h)) o[h] = (r[i] ?? '').trim(); });
    const type = TYPE_ALIASES[(o.type || '').toLowerCase()] || TYPE_ALIASES[o.type] || o.type;
    const labels = split(o.options);
    const correct = new Set(parseCorrect(o.correct));
    const keys = split(o.match_keys);
    const q = {
      type, stem: o.stem,
      clo_codes: split(o.clo_codes),
      options: labels.map((label, i) => {
        const opt = { label, is_correct: correct.has(i) };
        if (type === 'matching') opt.match_key = keys[i] || '';
        return opt;
      }),
    };
    if (o.points) q.points = o.points;
    if (o.difficulty) q.difficulty = o.difficulty;
    if (o.blueprint_tag) q.blueprint_tag = o.blueprint_tag;
    if (o.explanation) q.explanation = o.explanation;
    if (o.group_key) q.group_key = o.group_key;
    if (type === 'short_answer') q.accepted_answers = split(o.accepted_answers);
    return q;
  });
  return { records, errors: [] };
}

export function questionCsvTemplate() {
  return '﻿' + [
    QUESTION_CSV_HEADERS.join(','),
    'mcq,"ข้อใดคือค่าปกติของอัตราการหายใจในผู้ใหญ่",1,2,vital-signs,CLO1,"12-20 ครั้ง/นาที|20-30 ครั้ง/นาที|30-40 ครั้ง/นาที|40-50 ครั้ง/นาที",1,,,,',
    'multiple_response,"ข้อใดเป็นอาการของภาวะช็อก (เลือกทุกข้อที่ถูก)",2,3,shock,CLO2,"ชีพจรเร็ว|ผิวเย็นซีด|ความดันโลหิตสูง|ปัสสาวะออกน้อย",1|2|4,,,,',
    'true_false,"การล้างมือเป็นวิธีป้องกันการติดเชื้อที่สำคัญที่สุด",1,1,infection,CLO1,"ถูก|ผิด",ก,,,,',
    'matching,"จับคู่อวัยวะกับหน้าที่",2,2,anatomy,CLO1,"หัวใจ|ปอด",,สูบฉีดเลือด|แลกเปลี่ยนก๊าซ,,,',
    'short_answer,"ค่าปกติของชีพจรผู้ใหญ่ (ครั้ง/นาที)",1,1,vital-signs,CLO1,,,,60-100|60–100,,',
    'essay,"อธิบายกระบวนการพยาบาล 5 ขั้นตอน",5,3,nursing-process,CLO2,,,,,"ให้คะแนนตามเกณฑ์ rubric",',
  ].join('\r\n');
}
