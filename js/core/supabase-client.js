// Single shared Supabase client (PKCE OAuth flow, persisted session, auto refresh).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from '../config.js';
import { friendlyError } from './errors.js';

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

export function cleanMessage(msg = '') { return friendlyError(msg); }

// An UPDATE that row-level security filters out returns no error and changes nothing. Call .select('id') on the
// update and pass the result here: zero rows becomes a clear "no permission" error instead of a false "saved".
export function writeResult({ data, error }) {
  if (error) return { data: null, error };
  if (Array.isArray(data) && data.length === 0) return { data, error: { message: 'NOES: permission denied (row not visible)', code: '42501' } };
  return { data, error: null };
}
