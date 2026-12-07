// Helpers for monitoring pages (pure; unit-tested in tests/frontend/monitor-util.test.mjs).
import { EVENT_LABELS } from './anti-cheat.js';

export const SESSION_LABELS = Object.freeze({
  not_started: ['ยังไม่เข้าสอบ', 'badge-neutral'], in_progress: ['กำลังสอบ', 'badge-info'], locked: ['ถูกระงับ', 'badge-warn'],
  submitted: ['ส่งแล้ว', 'badge-ok'], auto_submitted: ['ส่งอัตโนมัติ', 'badge-ok'],
  terminated_due_to_misconduct: ['หมดสิทธิ์สอบ', 'badge-bad'],
});
export const RISK_LABELS = Object.freeze({
  low: ['ต่ำ', 'badge-ok'], medium: ['ปานกลาง', 'badge-info'], high: ['สูง', 'badge-warn'], critical: ['วิกฤต', 'badge-bad'],
});
export const ALL_EVENT_LABELS = Object.freeze({
  ...EVENT_LABELS, exam_started: 'เริ่มทำข้อสอบ', exam_resumed: 'กลับเข้าทำข้อสอบ', exam_submitted: 'ส่งข้อสอบ',
  window_focus: 'กลับเข้าหน้าต่างข้อสอบ', network_reconnect: 'อินเทอร์เน็ตกลับมา', navigation: 'เปลี่ยนหน้า',
  multiple_device_login: 'เข้าสอบจากอุปกรณ์อื่นพร้อมกัน', suspicious_session: 'Session น่าสงสัย',
  late_answer_sync: 'คำตอบมาถึงหลังปิดการสอบ', heartbeat_gap: 'ขาดการติดต่อ',
});
export const REVIEW_LABELS = Object.freeze({ logged: '', pending_review: 'รอพิจารณา', confirmed: 'ยืนยันแล้ว', dismissed: 'ไม่ยืนยัน' });

// rough device summary for display only — never evidence (Master Prompt §10.9)
export function parseDevice(ua = '') {
  const s = String(ua);
  const os = /iPhone|iPad|iPod/.test(s) ? 'iOS' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows'
    : /Mac OS X|Macintosh/.test(s) ? 'macOS' : /CrOS/.test(s) ? 'ChromeOS' : /Linux/.test(s) ? 'Linux' : '—';
  const browser = /Edg\//.test(s) ? 'Edge' : /SamsungBrowser/.test(s) ? 'Samsung Internet' : /Firefox\//.test(s) ? 'Firefox'
    : /CriOS|Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : '—';
  const type = /iPad|Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s)) ? 'แท็บเล็ต'
    : /Mobi|iPhone|Android/.test(s) ? 'มือถือ' : s ? 'คอมพิวเตอร์' : '—';
  return { type, browser, os };
}

export function fmtDuration(sec) {
  if (sec == null) return '—';
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export function fmtAgo(iso, now = Date.now()) {
  if (!iso) return '—';
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < 10) return 'เมื่อสักครู่';
  if (s < 60) return `${s} วินาทีที่แล้ว`;
  if (s < 3600) return `${Math.floor(s / 60)} นาทีที่แล้ว`;
  return `${Math.floor(s / 3600)} ชม. ที่แล้ว`;
}

// CSV with UTF-8 BOM so Excel shows Thai correctly; cells that look like formulas are neutralised
export function toCSV(headers, rows) {
  const esc = (v) => {
    let t = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return '﻿' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
}

export function sortRows(rows, key) {
  const by = {
    code: (a, b) => String(a.student_code).localeCompare(String(b.student_code)),
    risk: (a, b) => (b.risk_score - a.risk_score) || (b.strike_count - a.strike_count),
    progress: (a, b) => a.progress_pct - b.progress_pct,
    remaining: (a, b) => (a.remaining_seconds ?? 1e9) - (b.remaining_seconds ?? 1e9),
    strike: (a, b) => (b.strike_count - a.strike_count) || (b.pending_events - a.pending_events),
  }[key] || (() => 0);
  return [...rows].sort(by);
}
