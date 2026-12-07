// Browser-side detection for the exam page. The browser only REPORTS what it sees; the server decides
// scores, "pending review" and strikes (anti_cheat_settings). Events are queued in localStorage so that
// incidents during a network outage are still delivered, each with its own idempotency key.
// Limits (by design, see docs/phase6-anti-cheating.md): a web page cannot detect screenshots taken by the
// operating system or a phone camera, and cannot see other devices in the room.

export const EVENT_LABELS = Object.freeze({
  tab_switch: 'สลับหน้าจอ/แท็บ', window_blur: 'ออกจากหน้าต่างข้อสอบ', exit_fullscreen: 'ออกจากโหมดเต็มจอ',
  enter_fullscreen: 'กลับเข้าโหมดเต็มจอ', copy_attempt: 'พยายามคัดลอก', paste_attempt: 'พยายามวางข้อความ',
  paste_attempt_essay: 'วางข้อความในข้ออัตนัย', cut_attempt: 'พยายามตัดข้อความ', context_menu: 'คลิกขวา',
  drag_drop: 'ลากวาง', keyboard_shortcut: 'ใช้แป้นลัด', print_screen_key: 'กดปุ่ม Print Screen',
  network_disconnect: 'อินเทอร์เน็ตหลุด', orientation_change: 'หมุนหน้าจอ', page_reload: 'โหลดหน้าใหม่',
});

// events worth telling the student about immediately (others are logged quietly)
const NOTIFY = new Set(['tab_switch', 'exit_fullscreen', 'copy_attempt', 'paste_attempt', 'paste_attempt_essay',
  'cut_attempt', 'context_menu', 'drag_drop', 'keyboard_shortcut', 'print_screen_key']);

export function fullscreenSupported(doc = document) {
  return !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}
export function isFullscreen(doc = document) {
  return !!(doc.fullscreenElement || doc.webkitFullscreenElement);
}
export async function enterFullscreen(el = document.documentElement) {
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req) await req.call(el, { navigationUI: 'hide' });
}

// classify a shortcut; returns the event type or null (pure, unit-tested)
export function classifyKey(e, inField = false) {
  const k = (e.key || '').toLowerCase();
  if (k === 'printscreen') return 'print_screen_key';
  if (k === 'f12') return 'keyboard_shortcut';
  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return null;
  if (['c', 'v', 'x'].includes(k)) return null;          // reported by the clipboard events instead
  if (k === 'a' && inField) return null;                  // select-all inside one's own answer is harmless
  if (['a', 'p', 's', 'u'].includes(k)) return 'keyboard_shortcut';
  if (e.shiftKey && ['i', 'j', 'c'].includes(k)) return 'keyboard_shortcut'; // developer tools
  return null;
}

// where did a clipboard event happen? (pure, unit-tested)
export function classifyClipboard(kind, target) {
  if (kind === 'copy') return 'copy_attempt';
  if (kind === 'cut') return 'cut_attempt';
  const field = target?.closest?.('[data-answer]');
  return field?.dataset?.answer === 'essay' ? 'paste_attempt_essay' : 'paste_attempt';
}

export function createGuard({ sessionId, deviceId, rpc, onState, onNotice, onFullscreenLost, storage = globalThis.localStorage }) {
  const key = `noes.ev.${sessionId}`;
  let queue = load();
  let flushing = false, timer = null, active = false;
  let hiddenAt = null, blurAt = null, switchedDuringBlur = false, offlineAt = null, fsLostAt = null;
  const off = [];

  function load() { try { return JSON.parse(storage?.getItem(key) || '[]'); } catch { return []; } }
  function persist() { try { storage?.setItem(key, JSON.stringify(queue.slice(-500))); } catch { /* memory only */ } }

  function record(type, { duration = null, meta = {}, at = new Date() } = {}) {
    if (!active) return;
    queue.push({ client_event_id: crypto.randomUUID(), type, client_ts: at.toISOString(),
      duration_ms: duration == null ? null : Math.max(0, Math.round(duration)), meta });
    persist();
    if (NOTIFY.has(type)) onNotice?.(type);
    schedule(type === 'paste_attempt_essay' || type === 'tab_switch' ? 200 : 1500);
  }

  function schedule(ms) { clearTimeout(timer); timer = setTimeout(flush, ms); }

  async function flush() {
    if (flushing || !queue.length || !navigator.onLine) return;
    flushing = true;
    const batch = queue.slice(0, 50);
    try {
      const r = await rpc('log_exam_events', { p_session_id: sessionId, p_device_id: deviceId,
        p_events: batch.map(({ client_event_id, type, client_ts, duration_ms, meta }) => ({ client_event_id, type, client_ts, duration_ms, meta })) });
      const sent = new Set(batch.map((b) => b.client_event_id));
      queue = queue.filter((q) => !sent.has(q.client_event_id));
      persist();
      onState?.(r);
      if (queue.length) schedule(300);
    } catch {
      schedule(5000); // stays queued; ids make the retry safe
    } finally { flushing = false; }
  }

  const on = (target, ev, fn, opts) => { target.addEventListener(ev, fn, opts); off.push(() => target.removeEventListener(ev, fn, opts)); };
  const inField = (t) => !!t?.closest?.('input, textarea, select');

  function start() {
    if (active) return;
    active = true;
    on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); switchedDuringBlur = true; flush(); }
      else if (hiddenAt) { record('tab_switch', { duration: Date.now() - hiddenAt, at: new Date(hiddenAt) }); hiddenAt = null; }
    });
    on(window, 'blur', () => { if (document.visibilityState === 'visible') { blurAt = Date.now(); switchedDuringBlur = false; } });
    on(window, 'focus', () => {
      // a blur that was really a tab switch is already counted once as tab_switch
      if (blurAt && !switchedDuringBlur && Date.now() - blurAt > 1000) record('window_blur', { duration: Date.now() - blurAt, at: new Date(blurAt) });
      blurAt = null;
    });
    for (const kind of ['copy', 'cut', 'paste']) {
      on(document, kind, (e) => { e.preventDefault(); record(classifyClipboard(kind, e.target)); }, true);
    }
    on(document, 'contextmenu', (e) => { e.preventDefault(); record('context_menu'); }, true);
    on(document, 'dragstart', (e) => { e.preventDefault(); }, true);
    on(document, 'drop', (e) => { e.preventDefault(); record('drag_drop'); }, true);
    on(document, 'keydown', (e) => {
      const type = classifyKey(e, inField(e.target));
      if (type && type !== 'print_screen_key') { e.preventDefault(); record(type, { meta: { key: `${e.ctrlKey ? 'Ctrl+' : ''}${e.metaKey ? 'Cmd+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key}` } }); }
    }, true);
    on(document, 'keyup', (e) => { if ((e.key || '').toLowerCase() === 'printscreen') record('print_screen_key'); }, true);
    on(window, 'offline', () => { offlineAt = Date.now(); });
    on(window, 'online', () => {
      if (offlineAt) record('network_disconnect', { duration: Date.now() - offlineAt, at: new Date(offlineAt) });
      offlineAt = null;
      schedule(500);
    });
    const orient = () => record('orientation_change', { meta: { type: screen.orientation?.type || String(window.orientation ?? '') } });
    if (screen.orientation?.addEventListener) on(screen.orientation, 'change', orient); else on(window, 'orientationchange', orient);
    const fs = () => {
      if (isFullscreen()) {
        if (fsLostAt) record('enter_fullscreen', { duration: Date.now() - fsLostAt });
        fsLostAt = null;
      } else if (!fsLostAt) {
        fsLostAt = Date.now();
        record('exit_fullscreen');
        onFullscreenLost?.();
      }
    };
    on(document, 'fullscreenchange', fs);
    on(document, 'webkitfullscreenchange', fs);
    try {
      if (performance.getEntriesByType('navigation')[0]?.type === 'reload') record('page_reload');
    } catch { /* not supported */ }
    if (queue.length) schedule(500);
  }

  function stop() {
    active = false;
    clearTimeout(timer);
    off.splice(0).forEach((f) => f());
  }

  return { start, stop, record, flush, pending: () => queue.length };
}
