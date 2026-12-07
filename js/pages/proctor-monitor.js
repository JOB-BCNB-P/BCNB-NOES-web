// Live monitor for one exam: many students at once, progress, connection, risk, strikes, alerts, pending review,
// student timeline and proctor tools. Realtime (topic exam:<id>) triggers a refresh; polling every 10 s is the fallback.
// A new strike / disqualification shows a bell 🔔 / siren 🚨 at the student's name and sounds a siren on THIS screen.
import { requireAccess, signOut } from '../core/auth.js';
import { supabase, rpc, cleanMessage } from '../core/supabase-client.js';
import { el, clear, renderShell, loading, toast, openDialog, askReason, queryParam, fmtDateTime, fmtTime } from '../core/ui.js';
import { unlockAudio, audioReady, siren } from '../core/sound.js';
import { SESSION_LABELS, RISK_LABELS, ALL_EVENT_LABELS, REVIEW_LABELS, parseDevice, fmtDuration, fmtAgo, sortRows, toCSV } from '../core/monitor-util.js';

const id = await requireAccess(['proctor', 'admin']);
const examId = queryParam('exam');
const isAdmin = id.roles.includes('admin');
const main = renderShell({ identity: id, onSignOut: () => signOut(), nav: [
  { href: './', label: '← การสอบวันนี้' }, { href: '#', label: 'ติดตามการสอบ', current: true },
  ...(isAdmin ? [{ href: `../admin/exam.html?id=${examId}`, label: 'จัดการการสอบ (Admin)' }] : []),
] });

let rows = [], alerts = [], pending = [], exam = null, rights = { extend: false, unlock: false, strike: false };
const f = { q: '', room: '', group: '', status: '', risk: '', offline: false, sort: 'code' };
let fetchedAt = Date.now(), refreshTimer = null, firstLoad = true;
const ui = {};
const SOUND_KEY = 'noes-proctor-siren';
let soundOn = (() => { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } })();
let prevState = null;              // session_id → "strikes|status" from the previous refresh
const fresh = new Map();           // session_id → time the alert started (row animation)
function soundButton() {
  const b = el('button', { class: 'btn btn-ghost btn-sm sound-btn', type: 'button' });
  const paint = () => {
    const needsTap = soundOn && !audioReady();
    b.textContent = !soundOn ? '🔇 เสียงไซเรน: ปิด' : needsTap ? '🔊 แตะเพื่อเปิดเสียงไซเรน' : '🔊 เสียงไซเรน: เปิด';
    b.classList.toggle('needs-tap', needsTap);
    b.setAttribute('aria-pressed', String(soundOn));
  };
  b.addEventListener('click', () => {
    if (soundOn && !audioReady()) unlockAudio();
    else { soundOn = !soundOn; if (soundOn) unlockAudio(); try { localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off'); } catch { /* ignore */ } }
    setTimeout(paint, 50);
  });
  document.addEventListener('pointerdown', () => { if (soundOn) { unlockAudio(); setTimeout(paint, 50); } }, { once: true });
  paint();
  return b;
}
// compare with the previous refresh: new strike → bell, new disqualification → siren
function detectNewAlerts(list) {
  const now = new Map(list.map((r) => [r.session_id, `${r.strike_count}|${r.status}`]));
  if (prevState) {
    let alarm = false;
    for (const r of list) {
      const before = prevState.get(r.session_id);
      if (before === undefined || before === now.get(r.session_id)) continue;
      const [bs] = before.split('|');
      if (r.strike_count > Number(bs) || (r.status === 'terminated_due_to_misconduct' && !before.endsWith('terminated_due_to_misconduct'))) {
        fresh.set(r.session_id, Date.now()); alarm = true;
      }
    }
    if (alarm && soundOn) siren();
  }
  prevState = now;
}
function alertIcon(r) {
  const isNew = Date.now() - (fresh.get(r.session_id) || 0) < 60_000;
  if (r.status === 'terminated_due_to_misconduct')
    return el('span', { class: `alert-icon siren-icon${isNew ? ' is-new' : ''}`, title: 'หมดสิทธิ์สอบ (Strike 2/2)', role: 'img', 'aria-label': 'หมดสิทธิ์สอบ' }, '🚨', el('span', {}, 'หมดสิทธิ์'));
  if (r.strike_count >= 1)
    return el('span', { class: `alert-icon bell-icon${isNew ? ' is-new' : ''}`, title: `เตือนครั้งที่ ${r.strike_count}/2`, role: 'img', 'aria-label': `เตือนครั้งที่ ${r.strike_count}` }, '🔔', el('span', {}, `เตือน ${r.strike_count}/2`));
  return null;
}

async function init() {
  loading(main);
  const e = await supabase.from('examinations').select('id, title, duration_minutes, subjects(code, name_th)').eq('id', examId).maybeSingle();
  exam = e.data;
  [rights.extend, rights.unlock, rights.strike] = await Promise.all(['extend', 'unlock', 'strike'].map((r) =>
    rpc('proctor_has_right', { p_exam_id: examId, p_right: r }).catch(() => false)));
  ui.tiles = el('div', { class: 'tiles' });
  ui.filters = el('div', { class: 'toolbar' });
  ui.table = el('div', { class: 'table-wrap monitor-table' });
  ui.side = el('aside', { class: 'monitor-side' });
  ui.updated = el('span', { class: 'small muted', 'aria-live': 'polite' });
  clear(main).append(
    el('div', { class: 'toolbar', style: 'justify-content:space-between' },
      el('div', {}, el('div', { class: 'muted small' }, exam ? `${exam.subjects?.code} ${exam.subjects?.name_th}` : ''), el('h1', {}, exam?.title || 'ติดตามการสอบ')),
      el('div', { class: 'toolbar' }, ui.updated,
        rights.extend ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: extendRoom }, 'เพิ่มเวลาทั้งห้อง') : null,
        soundButton(),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: exportCsv }, 'Export CSV'),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => refresh() }, 'รีเฟรช'))),
    ui.tiles, ui.filters, el('div', { class: 'monitor-grid' }, el('div', {}, ui.table), ui.side));
  await refresh();
  subscribe();
  setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 10_000);
  setInterval(tickRemaining, 1000);
}

async function refresh() {
  try {
    const [r, a, p] = await Promise.all([
      rpc('monitor_exam', { p_exam_id: examId, p_log: firstLoad }),
      supabase.from('risk_alerts').select('id, session_id, level, score, message, created_at').eq('exam_id', examId)
        .is('acknowledged_at', null).order('created_at', { ascending: false }).limit(50),
      supabase.from('exam_events').select('id, session_id, event_type, client_ts, server_ts, duration_ms, meta').eq('exam_id', examId)
        .eq('review_status', 'pending_review').order('server_ts', { ascending: false }).limit(100),
    ]);
    firstLoad = false;
    rows = r; alerts = a.data || []; pending = p.data || [];
    detectNewAlerts(rows);
    fetchedAt = Date.now();
    ui.updated.textContent = `อัปเดต ${fmtTime(new Date().toISOString())} น.`;
    drawTiles(); drawFilters(); drawTable(); drawSide();
  } catch (e) {
    ui.updated.textContent = `อัปเดตไม่สำเร็จ: ${e.message}`;
  }
}

function subscribe() {
  try {
    supabase.realtime.setAuth?.();
    supabase.channel(`exam:${examId}`, { config: { private: true } })
      .on('broadcast', { event: 'change' }, () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 1500); })
      .subscribe();
  } catch { /* polling continues */ }
}

const nameOf = (sid) => { const r = rows.find((x) => x.session_id === sid); return r ? `${r.student_code} ${r.full_name || ''}` : '—'; };

function drawTiles() {
  const c = (fn) => rows.filter(fn).length;
  const t = (label, v, tone) => el('div', { class: `tile${tone ? ` tile-${tone}` : ''}` }, el('div', { class: 'tile-v num' }, String(v)), el('div', { class: 'small' }, label));
  const offline = c((r) => ['in_progress', 'locked'].includes(r.status) && !r.online);
  clear(ui.tiles).append(
    t('ผู้มีสิทธิ์สอบ', rows.length), t('กำลังสอบ', c((r) => r.status === 'in_progress'), 'info'),
    t('ส่งแล้ว', c((r) => ['submitted', 'auto_submitted'].includes(r.status)), 'ok'), t('ยังไม่เข้าสอบ', c((r) => r.status === 'not_started')),
    t('ออฟไลน์', offline, offline ? 'warn' : null), t('พบเหตุการณ์', c((r) => r.event_count > 0)),
    t('ความเสี่ยงสูง/วิกฤต', c((r) => ['high', 'critical'].includes(r.risk_level)), c((r) => ['high', 'critical'].includes(r.risk_level)) ? 'warn' : null),
    t('หมดสิทธิ์สอบ', c((r) => r.status === 'terminated_due_to_misconduct'), c((r) => r.status === 'terminated_due_to_misconduct') ? 'bad' : null));
}

function drawFilters() {
  if (ui.filters.firstChild) return; // build once, keep focus while typing
  const rooms = [...new Set(rows.map((r) => r.room).filter(Boolean))];
  const groups = [...new Set(rows.map((r) => r.class_group).filter(Boolean))];
  const sel = (key, label, opts) => {
    const s = el('select', { class: 'input', 'aria-label': label }, el('option', { value: '' }, label), opts.map(([v, l]) => el('option', { value: v }, l)));
    s.addEventListener('change', () => { f[key] = s.value; drawTable(); });
    return s;
  };
  const q = el('input', { class: 'input', type: 'search', placeholder: 'ค้นหารหัส ชื่อ อีเมล', style: 'flex:1 1 200px', 'aria-label': 'ค้นหา' });
  q.addEventListener('input', () => { f.q = q.value.toLowerCase(); drawTable(); });
  const off = el('input', { type: 'checkbox' });
  off.addEventListener('change', () => { f.offline = off.checked; drawTable(); });
  const sort = el('select', { class: 'input', 'aria-label': 'เรียงตาม' }, [['code', 'เรียง: รหัส'], ['risk', 'เรียง: ความเสี่ยง'], ['strike', 'เรียง: Strike/รอพิจารณา'],
    ['progress', 'เรียง: ความคืบหน้าน้อย'], ['remaining', 'เรียง: เวลาเหลือน้อย']].map(([v, l]) => el('option', { value: v }, l)));
  sort.addEventListener('change', () => { f.sort = sort.value; drawTable(); });
  ui.filters.append(q,
    rooms.length > 1 ? sel('room', 'ทุกห้อง', rooms.map((r) => [r, r])) : null,
    groups.length > 1 ? sel('group', 'ทุกกลุ่มเรียน', groups.map((g) => [g, g])) : null,
    sel('status', 'ทุกสถานะ', Object.entries(SESSION_LABELS).map(([k, [l]]) => [k, l])),
    sel('risk', 'ทุกระดับความเสี่ยง', Object.entries(RISK_LABELS).map(([k, [l]]) => [k, l])),
    el('label', { class: 'check', style: 'margin:0' }, off, 'เฉพาะออฟไลน์'), sort);
}

function visible() {
  return sortRows(rows.filter((r) => (!f.q || `${r.student_code} ${r.full_name} ${r.email}`.toLowerCase().includes(f.q))
    && (!f.room || r.room === f.room) && (!f.group || r.class_group === f.group) && (!f.status || r.status === f.status)
    && (!f.risk || r.risk_level === f.risk) && (!f.offline || (['in_progress', 'locked'].includes(r.status) && !r.online))), f.sort);
}

function remainingOf(r) {
  if (r.remaining_seconds == null) return null;
  return Math.max(0, r.remaining_seconds - Math.floor((Date.now() - fetchedAt) / 1000));
}
function tickRemaining() {
  ui.table.querySelectorAll('[data-rem]').forEach((td) => {
    const r = rows.find((x) => x.session_id === td.dataset.rem);
    if (r) td.textContent = fmtDuration(remainingOf(r));
  });
}

function drawTable() {
  const list = visible();
  const badge = ([l, c]) => el('span', { class: `badge ${c}` }, l);
  clear(ui.table).append(el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['รหัส / ชื่อ / อุปกรณ์', 'สถานะ', 'เริ่ม', 'เหลือ', 'ความคืบหน้า', 'บันทึกล่าสุด', 'Event', 'Risk', 'Strike'].map((h) => el('th', {}, h)))),
    el('tbody', {}, list.map((r) => {
      const d = parseDevice(r.device?.ua);
      const live = ['in_progress', 'locked'].includes(r.status);
      return el('tr', { class: `mrow${r.strike_count ? ' has-strike' : ''}${Date.now() - (fresh.get(r.session_id) || 0) < 60_000 ? ' row-alarm' : ''}`, tabindex: '0', onclick: () => detail(r.session_id),
        onkeydown: (e) => { if (e.key === 'Enter') detail(r.session_id); } },
        el('td', { class: 'mname' }, el('div', { class: 'mname-top' }, el('b', {}, r.student_code), alertIcon(r)), el('div', { class: 'small' }, r.full_name || r.email),
          el('div', { class: 'small muted' }, [r.room, r.class_group].filter(Boolean).join(' · ')),
          r.device ? el('div', { class: 'small muted' }, `${d.type} · ${d.browser} · ${d.os}`) : null),
        el('td', {}, badge(SESSION_LABELS[r.status] || [r.status, 'badge-neutral']),
          live ? el('div', { class: `small ${r.online ? 'on-dot' : 'off-dot'}` }, r.online ? 'ออนไลน์' : 'ออฟไลน์') : null),
        el('td', { class: 'num small' }, r.started_at ? fmtTime(r.started_at) : '—'),
        el('td', { class: 'num', 'data-rem': live ? r.session_id : null }, live ? fmtDuration(remainingOf(r)) : '—'),
        el('td', { style: 'min-width:120px', title: `ยังไม่ตอบ ${Math.max(0, (r.total || 0) - r.answered)} ข้อ · ทำเครื่องหมาย ${r.flagged} ข้อ` },
          el('div', { class: 'num small' }, `${r.answered}/${r.total || '—'} ข้อ (${r.progress_pct}%)`, r.flagged ? ` ★${r.flagged}` : ''),
          el('div', { class: 'pbar', role: 'progressbar', 'aria-valuenow': r.progress_pct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
            el('span', { style: `width:${r.progress_pct}%` }))),
        el('td', { class: 'small' }, r.save_state === 'failed' ? el('span', { class: 'badge badge-bad' }, 'ล้มเหลว') : fmtAgo(r.last_saved_at)),
        el('td', { class: 'num' }, String(r.event_count), r.pending_events ? el('div', { class: 'badge badge-warn' }, `รอ ${r.pending_events}`) : null),
        el('td', {}, el('span', { class: 'num' }, String(r.risk_score)), ' ', badge(RISK_LABELS[r.risk_level] || ['—', 'badge-neutral'])),
        el('td', { class: 'num' }, el('span', { class: `strike s${r.strike_count}` }, `${r.strike_count}/2`)));
    }))),
  el('p', { class: 'small muted', style: 'margin:8px 0 0' }, `แสดง ${list.length} จาก ${rows.length} คน · คลิกแถวเพื่อดูรายละเอียดและ Event Timeline · Risk เป็นเครื่องมือคัดกรอง ไม่ใช่หลักฐานการทุจริต`));
}

function drawSide() {
  clear(ui.side).append(
    el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:8px' },
      el('h2', {}, `แจ้งเตือน (${alerts.length})`),
      alerts.length ? alerts.map((a) => el('div', { class: `alert-item lv-${a.level}` },
        el('div', { class: 'small' }, el('b', {}, nameOf(a.session_id)), ` · ${fmtTime(a.created_at)}`),
        el('div', { class: 'small' }, a.message),
        el('div', { class: 'toolbar', style: 'gap:6px' },
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => detail(a.session_id) }, 'ดู'),
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => {
            try { await rpc('ack_risk_alert', { p_alert_id: a.id }); refresh(); } catch (e) { toast(e.message, 'error'); }
          } }, 'รับทราบ'))))
        : el('p', { class: 'muted small', style: 'margin:0' }, 'ไม่มีการแจ้งเตือนที่ยังไม่รับทราบ')),
    el('section', { class: 'card', style: 'display:flex;flex-direction:column;gap:8px' },
      el('h2', {}, `รอพิจารณา (${pending.length})`),
      pending.length ? pending.map((ev) => el('div', { class: 'alert-item lv-medium pending-item' },
        el('div', { class: 'small' }, el('b', {}, nameOf(ev.session_id)), ` · ${fmtTime(ev.client_ts || ev.server_ts)}`),
        el('div', { class: 'small' }, ALL_EVENT_LABELS[ev.event_type] || ev.event_type,
          ev.duration_ms != null ? ` · ${Math.round(ev.duration_ms / 1000)} วินาที` : '', ev.meta?.key ? ` · ${ev.meta.key}` : ''),
        reviewButtons(ev)))
        : el('p', { class: 'muted small', style: 'margin:0' }, 'ไม่มีเหตุการณ์รอพิจารณา')));
}

function reviewButtons(ev, after = refresh) {
  if (!rights.strike) return el('div', { class: 'small muted' }, 'ท่านไม่มีสิทธิ์ยืนยัน Strike');
  const go = (confirm) => async () => {
    const note = confirm ? await askReason(`ยืนยัน: ${ALL_EVENT_LABELS[ev.event_type] || ev.event_type} (นับเป็น Strike)`, 'ยืนยัน', 'btn-danger', false)
      : await askReason('ไม่ยืนยันเหตุการณ์นี้ (ระบุเหตุผล)', 'ไม่ยืนยัน', 'btn-primary');
    if (note === null) return;
    try {
      const r = await rpc('proctor_review_event', { p_event_id: ev.id, p_confirm: confirm, p_note: note || null });
      toast(confirm ? `ยืนยันแล้ว · Strike ${r.strike_count}/2${r.session_status === 'terminated_due_to_misconduct' ? ' · ยุติการสอบ' : ''}` : 'บันทึกแล้ว', 'ok', 6000);
      after();
    } catch (e) { toast(e.message, 'error', 8000); }
  };
  return el('div', { class: 'toolbar', style: 'gap:6px' },
    el('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: go(true) }, 'ยืนยัน'),
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: go(false) }, 'ไม่ยืนยัน'));
}

// ---------------------------------------------------------------- student detail + tools
async function detail(sessionId) {
  let t;
  try { t = await rpc('monitor_session_timeline', { p_session_id: sessionId }); } catch (e) { return toast(e.message, 'error'); }
  const s = t.session;
  const d = parseDevice(s.device?.ua);
  const close = () => document.querySelector('dialog[open]')?.close();
  const act = (label, cls, fn, show = true) => (show ? el('button', { class: `btn ${cls} btn-sm`, type: 'button', onclick: async () => {
    try { if (await fn() !== false) { close(); refresh(); } } catch (e) { toast(cleanMessage(e.message), 'error', 8000); }
  } }, label) : null);
  const live = ['in_progress', 'locked'].includes(s.status);

  const tools = el('div', { class: 'toolbar', style: 'gap:6px' },
    act('ส่งข้อความเตือน', 'btn-ghost', async () => {
      const m = await askReason('ข้อความถึงนักศึกษา (แสดงบนหน้าจอสอบ)', 'ส่งข้อความ'); if (!m) return false;
      await rpc('proctor_send_warning', { p_session_id: sessionId, p_message: m }); toast('ส่งแล้ว — นักศึกษาจะเห็นภายใน 30 วินาที', 'ok');
    }, live),
    act('ระงับชั่วคราว', 'btn-ghost', async () => {
      const r = await askReason('เหตุผลที่ระงับการสอบชั่วคราว', 'ระงับ', 'btn-danger'); if (!r) return false;
      await rpc('proctor_lock_session', { p_session_id: sessionId, p_reason: r });
    }, rights.unlock && s.status === 'in_progress'),
    act('ปลดล็อก', 'btn-primary', async () => {
      const reason = el('textarea', { class: 'input', rows: 2, required: true });
      const dev = el('input', { type: 'checkbox' });
      const form = await openDialog('ปลดล็อก Session', el('div', { style: 'display:flex;flex-direction:column;gap:10px' },
        el('label', { class: 'field' }, 'เหตุผล', reason), el('label', { class: 'check' }, dev, 'อนุญาตให้เปลี่ยนเครื่อง')), 'ปลดล็อก');
      if (!form) return false;
      await rpc('proctor_unlock_session', { p_session_id: sessionId, p_reason: reason.value, p_allow_device_change: dev.checked });
    }, rights.unlock && s.status === 'locked'),
    act('อนุญาตเปลี่ยนเครื่อง', 'btn-ghost', async () => {
      const r = await askReason('เหตุผลที่อนุญาตให้เปลี่ยนเครื่อง', 'อนุญาต'); if (!r) return false;
      await rpc('proctor_allow_device_change', { p_session_id: sessionId, p_reason: r }); toast('นักศึกษาเข้าจากเครื่องใหม่ได้แล้ว', 'ok');
    }, rights.unlock && live),
    act('เพิ่มเวลา', 'btn-ghost', async () => {
      const min = el('input', { class: 'input', type: 'number', min: 1, max: 60, value: 5, required: true });
      const reason = el('textarea', { class: 'input', rows: 2, required: true });
      const form = await openDialog(`เพิ่มเวลา — ${s.student_code}`, el('div', { class: 'form-grid' },
        el('label', { class: 'field' }, 'จำนวนนาที', min), el('label', { class: 'field' }, 'เหตุผล', reason)), 'เพิ่มเวลา');
      if (!form) return false;
      await rpc('proctor_extend_time', { p_session_id: sessionId, p_minutes: Number(min.value), p_reason: reason.value }); toast('เพิ่มเวลาแล้ว', 'ok');
    }, rights.extend && ['not_started', 'in_progress', 'locked'].includes(s.status)),
    act('คืนสิทธิ์สอบ', 'btn-primary', async () => {
      const last = [...(t.strikes || [])].filter((k) => k.status !== 'revoked').sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
      const lost = last?.at ? Math.min(60, Math.max(0, Math.ceil((Date.now() - new Date(last.at).getTime()) / 60000))) : 0;
      const reason = el('textarea', { class: 'input', rows: 3, required: true, minlength: 5, placeholder: 'เช่น โทรศัพท์มีสายเรียกเข้า ตรวจสอบแล้วไม่ได้ตั้งใจ' });
      const min = el('input', { class: 'input', type: 'number', min: 0, max: 60, value: lost });
      const all = el('input', { type: 'checkbox' });
      const form = await openDialog(`คืนสิทธิ์สอบ — ${s.student_code}`, el('div', { style: 'display:flex;flex-direction:column;gap:10px' },
        el('div', { class: 'alert alert-info' }, 'ใช้เมื่อตรวจสอบแล้วว่านักศึกษาออกจากหน้าข้อสอบโดยไม่ได้ตั้งใจ ระบบยกเลิก Strike ครั้งล่าสุด นักศึกษาเข้าสอบต่อได้ (เครื่องเดิมหรือเครื่องใหม่) และแจ้งผู้ดูแลระบบให้พิจารณาปิดเรื่อง'),
        el('label', { class: 'field' }, 'เหตุผล (จำเป็น)', reason),
        el('label', { class: 'field' }, `เวลาชดเชย (นาที) — เสียไปประมาณ ${lost} นาที`, min),
        el('label', { class: 'check' }, all, 'ยกเลิก Strike ทั้งหมด (ไม่ใช่เฉพาะครั้งล่าสุด)')), 'ยืนยันคืนสิทธิ์สอบ');
      if (!form) return false;
      await rpc('proctor_reinstate_session', { p_session_id: sessionId, p_reason: reason.value, p_extra_minutes: Number(min.value) || 0, p_revoke_all: all.checked });
      toast('คืนสิทธิ์สอบแล้ว — นักศึกษาเข้าสอบต่อได้', 'ok');
    }, rights.strike && s.status === 'terminated_due_to_misconduct'),
    act('บันทึกหมายเหตุ', 'btn-ghost', async () => {
      const note = el('textarea', { class: 'input', rows: 3, required: true });
      const cat = el('select', { class: 'input' }, [['note', 'หมายเหตุทั่วไป'], ['technical', 'ปัญหาทางเทคนิค'], ['misconduct', 'พฤติกรรมไม่เหมาะสม'], ['other', 'อื่น ๆ']].map(([v, l]) => el('option', { value: v }, l)));
      const form = await openDialog('บันทึกหมายเหตุ / รายงานเหตุการณ์', el('div', { style: 'display:flex;flex-direction:column;gap:10px' },
        el('label', { class: 'field' }, 'ประเภท', cat), el('label', { class: 'field' }, 'รายละเอียด', note)), 'บันทึก');
      if (!form) return false;
      await rpc('proctor_add_note', { p_exam_id: examId, p_session_id: sessionId, p_note: note.value, p_category: cat.value }); toast('บันทึกแล้ว', 'ok');
    }));

  const timeline = el('ol', { class: 'timeline' }, t.events.map((ev) => el('li', { class: ev.review_status !== 'logged' ? `rv-${ev.review_status}` : '' },
    el('span', { class: 'num small tl-time' }, fmtTime(ev.at)),
    el('span', {}, ALL_EVENT_LABELS[ev.type] || ev.type,
      ev.duration_ms != null ? el('span', { class: 'muted small' }, ` · ${Math.round(ev.duration_ms / 1000)} วินาที`) : null,
      ev.meta?.key ? el('span', { class: 'muted small' }, ` · ${ev.meta.key}`) : null,
      ev.score ? el('span', { class: 'muted small' }, ` · +${ev.score}`) : null,
      REVIEW_LABELS[ev.review_status] ? el('span', { class: 'badge badge-warn', style: 'margin-left:6px' }, REVIEW_LABELS[ev.review_status]) : null,
      ev.review_note ? el('div', { class: 'small muted' }, `หมายเหตุ: ${ev.review_note}`) : null),
    ev.review_status === 'pending_review' ? reviewButtons({ id: ev.id, event_type: ev.type }, () => { close(); refresh(); }) : null)));

  await openDialog(`${s.student_code} ${s.full_name || ''}`, el('div', { style: 'display:flex;flex-direction:column;gap:14px' },
    el('div', { class: 'form-grid small' },
      el('div', {}, el('div', { class: 'muted' }, 'สถานะ'), el('b', {}, (SESSION_LABELS[s.status] || [s.status])[0])),
      el('div', {}, el('div', { class: 'muted' }, 'ความคืบหน้า'), el('b', {}, `${s.answered}/${s.total} ข้อ · ★${s.flagged}`)),
      el('div', {}, el('div', { class: 'muted' }, 'Strike'), el('b', {}, `${s.strike_count}/2`)),
      el('div', {}, el('div', { class: 'muted' }, 'ความเสี่ยง'), el('b', {}, t.risk ? `${t.risk.score} (${(RISK_LABELS[t.risk.level] || [''])[0]})` : '0')),
      el('div', {}, el('div', { class: 'muted' }, 'เริ่ม / สิ้นสุด'), el('b', {}, `${s.started_at ? fmtTime(s.started_at) : '—'} / ${s.deadline ? fmtTime(s.deadline) : '—'}`),
        s.extra_minutes ? el('div', { class: 'muted' }, `เพิ่มเวลา ${s.extra_minutes} นาที`) : null),
      el('div', {}, el('div', { class: 'muted' }, 'อุปกรณ์'), el('b', {}, `${d.type} · ${d.browser} · ${d.os}`))),
    tools,
    el('h3', {}, 'Event Timeline'), t.events.length ? timeline : el('p', { class: 'muted small', style: 'margin:0' }, 'ยังไม่มีเหตุการณ์'),
    t.strikes.length ? el('div', {}, el('h3', {}, 'Strike'), el('ul', { class: 'small', style: 'margin:6px 0 0' }, t.strikes.map((k) =>
      el('li', {}, `${fmtDateTime(k.at)} · ครั้งที่ ${k.strike_no} · ${k.label} · ${k.decided_by_type === 'system' ? 'ระบบ' : 'ผู้คุมสอบ'}${k.status === 'revoked' ? ` · ยกเลิกแล้ว (${k.revoke_reason})` : ''}`)))) : null,
    t.notes.length ? el('div', {}, el('h3', {}, 'หมายเหตุ / Incident'), el('ul', { class: 'small', style: 'margin:6px 0 0' }, t.notes.map((n) =>
      el('li', {}, `${fmtDateTime(n.at)} · ${n.by || 'ระบบ'}: ${n.description}`)))) : null,
    t.staff_actions.length ? el('details', {}, el('summary', { class: 'small' }, `การดำเนินการของเจ้าหน้าที่ (${t.staff_actions.length})`),
      el('ul', { class: 'small', style: 'margin:6px 0 0' }, t.staff_actions.map((a) => el('li', {}, `${fmtDateTime(a.at)} · ${a.by} · ${a.action}`)))) : null,
    el('p', { class: 'small muted', style: 'margin:0' }, 'หน้านี้ไม่แสดงเนื้อหาคำตอบหรือเฉลย')), null, null, { wide: true, cancelLabel: 'ปิด' });
}

async function extendRoom() {
  const rooms = [...new Map(rows.filter((r) => r.schedule_id).map((r) => [r.schedule_id, r.room])).entries()];
  const room = el('select', { class: 'input' }, rooms.map(([sid, name]) => el('option', { value: sid }, name || 'ไม่ระบุห้อง')));
  const min = el('input', { class: 'input', type: 'number', min: 1, max: 60, value: 10, required: true });
  const reason = el('textarea', { class: 'input', rows: 2, required: true, placeholder: 'เช่น ไฟดับ 10 นาที' });
  const form = await openDialog('เพิ่มเวลาทั้งห้อง', el('div', { style: 'display:flex;flex-direction:column;gap:10px' },
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'ห้อง/รอบ', room), el('label', { class: 'field' }, 'จำนวนนาที', min)),
    el('label', { class: 'field' }, 'เหตุผล', reason),
    el('p', { class: 'small muted', style: 'margin:0' }, 'ใช้กับนักศึกษาทุกคนในรอบนั้นที่ยังไม่ส่งข้อสอบ')), 'เพิ่มเวลา');
  if (!form) return;
  try { const n = await rpc('proctor_extend_schedule', { p_schedule_id: room.value, p_minutes: Number(min.value), p_reason: reason.value }); toast(`เพิ่มเวลาให้ ${n} คนแล้ว`, 'ok'); refresh(); }
  catch (e) { toast(e.message, 'error', 8000); }
}

async function exportCsv() {
  const list = visible();
  const csv = toCSV(['รหัส', 'ชื่อ-สกุล', 'อีเมล', 'ห้อง', 'กลุ่ม', 'สถานะ', 'เริ่ม', 'ส่ง', 'ตอบแล้ว', 'ทั้งหมด', 'Event', 'Risk', 'ระดับ', 'Strike'],
    list.map((r) => [r.student_code, r.full_name, r.email, r.room, r.class_group, (SESSION_LABELS[r.status] || [r.status])[0],
      r.started_at ? fmtDateTime(r.started_at) : '', r.submitted_at ? fmtDateTime(r.submitted_at) : '', r.answered, r.total,
      r.event_count, r.risk_score, (RISK_LABELS[r.risk_level] || [''])[0], `${r.strike_count}/2`]));
  try { await rpc('log_export', { p_kind: 'monitor_csv', p_exam_id: examId, p_rows: list.length }); } catch (e) { return toast(e.message, 'error'); }
  const a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `noes-monitor-${exam?.subjects?.code || 'exam'}.csv` });
  document.body.append(a); a.click(); a.remove();
}

init();
