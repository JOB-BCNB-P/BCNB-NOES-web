// NOES — public runtime configuration (safe to publish).
// The publishable (anon) key is designed to be public: all access is enforced by RLS and RPC checks.
// NEVER put the service_role key here or anywhere in the frontend.
export const CONFIG = Object.freeze({
  SUPABASE_URL: 'https://cgwlfvvnawnplmmivybu.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_-B_oVU2PPIv9XGcx5QbcYQ_Q3QKeRLU',
  ALLOWED_DOMAIN: 'bcn.ac.th',
  // how often each open page asks the server whether its session is still valid (ms)
  SESSION_CHECK_MS: 60_000,
  APP_NAME: 'NOES',
  ORG_NAME: 'วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ',
});
