// Single shared Supabase client (PKCE OAuth flow, persisted session, auto refresh).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from '../config.js';

if (CONFIG.SUPABASE_URL.includes('YOUR-PROJECT-REF')) {
  console.warn('NOES: set SUPABASE_URL and SUPABASE_ANON_KEY in js/config.js');
}

export const supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'noes-auth',
  },
});

// Calls a Postgres RPC and throws a readable Error (Thai message when the server sent one).
export async function rpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    const err = new Error(cleanMessage(error.message));
    err.code = error.code;
    err.raw = error;
    throw err;
  }
  return data;
}

export function cleanMessage(msg = '') {
  const m = String(msg).replace(/^NOES:\s*/, '');
  if (/permission denied|row-level security/i.test(m)) return 'ท่านไม่มีสิทธิ์ดำเนินการนี้';
  if (/Could not find the function|schema cache/i.test(m))
    return 'ฐานข้อมูลยังไม่ได้ติดตั้งส่วนนี้ (ยังไม่ได้รัน migration ใน Supabase) — แจ้งผู้ดูแลระบบให้รันไฟล์ migration ล่าสุด';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต';
  return m;
}
