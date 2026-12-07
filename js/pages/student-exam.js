// Student exam page: per-student paper, server timer, batched auto-save with offline queue, safe submit.
import { requireAccess } from '../core/auth.js';
import { supabase, rpc } from '../core/supabase-client.js';
import { el, clear, toast, openDialog, queryParam, fmtDate, fmtTime, fmtDateTime, fmtCountdown, QUESTION_TYPES } from '../core/ui.js';
import { createStore, mergeServer, setAnswer, pendingItems, applyAck, isAnswered, cleanAnswer, deviceId } from '../core/exam-sync.js';
import { createGuard, EVENT_LABELS, fullscreenSupported, isFullscreen, enterFullscreen } from '../core/anti-cheat.js';
import { unlockAudio, beep } from '../core/sound.js';

await requireAccess(['student']);
const sessionId = queryParam('session');
const device = deviceId();
const root = document.getElementById('app');
const store = createStore(sessionId);
const idxKey = `noes.exam.idx.${sessionId}`;

let paper = null;            // start_exam result (questions + session details)
let state = {};              // answers by exam_question id
let idx = 0;                 // current question index
let offset = 0;              // server clock − local clock (ms)
let deadline = 0;            // server deadline (ms, server clock)
let syncing = false, submitting = false, syncTimer = null, retryMs = 2000;
let saveState = 'saved';
const intervals = [];
const imgCache = new Map();
const ui = {};
let guard = null;            // anti-cheat detector (Phase 6)
let knownStrikes = 0;

const serverNow = () => Date.now() + offset;
function syncClock(r) {
  if (r?.server_now) offset = new Date(r.server_now).getTime() - Date.now();
  if (r?.deadline) deadline = new Date(r.deadline).getTime();
}
function stopAll() {
  guard?.stop(); guard = null;
  intervals.splice(0).forEach(clearInterval);
  clearTimeout(syncTimer);
  window.removeEventListener('beforeunload', beforeUnload);
}

// ---------------------------------------------------------------- boot / status screens
async function boot() {
  stopAll();
  clear(root).append(el('div', { class: 'center-page' }, el('div', { class: 'spinner', 'aria-label': 'กำลังโหลดข้อสอบ' })));
  if (!sessionId) return statusScreen({ code: 'ERROR', message: 'ไม่พบรหัสการสอบ กรุณาเข้าจากเมนู "ข้อสอบ"' });
  let r;
  try {
    r = await rpc('start_exam', { p_session_id: sessionId, p_device_id: device, p_device_info: {
      ua: navigator.userAgent.slice(0, 200), screen: `${screen.width}x${screen.height}`,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lang: navigator.language } });
  } catch (e) {
    return statusScreen({ code: 'ERROR', message: navigator.onLine ? e.message : 'ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณาตรวจสอบแล้วลองอีกครั้ง' });
  }
  handle(r);
}

function handle(r) {
  syncClock(r);
  checkStrike(r);
  showProctorMessages(r);
  if (r.code === 'TEMP_LOCKED' || r.lock_seconds_left > 0) { showLeaveLock(r); if (r.code === 'TEMP_LOCKED') return; }
  else if (leaveLock.pending && r.code === 'IN_PROGRESS' && r.logged !== undefined) hideLeaveLock();  // event answer: no lock this time
  if (r.code === 'IN_PROGRESS' && r.questions) return startPaper(r);
  if (r.code === 'IN_PROGRESS') return; // heartbeat/save during the exam
  if (r.code === 'SUBMITTED') store.clear();
  statusScreen(r);
}

const SCREENS = {
  NOT_OPEN: ['ยังไม่ถึงเวลาเข้าห้องสอบ', 'info'],
  CLOSED: ['หมดเวลาเข้าสอบ', 'neutral'],
  SUBMITTED: ['ส่งข้อสอบเรียบร้อยแล้ว', 'ok'],
  DISQUALIFIED: ['หมดสิทธิ์สอบในรายวิชานี้', 'bad'],
  LOCKED: ['การสอบถูกระงับชั่วคราว', 'warn'],
  OTHER_DEVICE: ['กำลังสอบบนอุปกรณ์อื่น', 'warn'],
  ERROR: ['ไม่สามารถเปิดข้อสอบได้', 'bad'],
};

function statusScreen(r) {
  hideLeaveLock();
  stopAll();
  paper = null;
  if (isFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
  const [title, tone] = SCREENS[r.code] || SCREENS.ERROR;
  const card = el('section', { class: `card status-card status-${tone}`, role: 'status' },
    el('div', { class: 'muted small' }, [r.subject_code, r.subject_name].filter(Boolean).join(' ')),
    el('h1', {}, title),
    r.message && r.message !== title ? el('p', { style: 'margin:0' }, r.message) : null);

  if (r.code === 'NOT_OPEN' && r.opens_at) {
    const cd = el('p', { class: 'num', style: 'margin:0;font-size:20px;font-weight:600' });
    card.append(el('p', { style: 'margin:0' }, `สอบวันที่ ${fmtDate(r.starts_at)} เวลา ${fmtTime(r.starts_at)}–${fmtTime(r.ends_at)} น. · เปิดห้องสอบ ${fmtTime(r.opens_at)} น.`), cd);
    const tick = () => {
      const ms = new Date(r.opens_at).getTime() - serverNow();
      cd.textContent = ms > 0 ? `เปิดห้องในอีก ${fmtCountdown(ms)}` : 'กำลังเปิดห้องสอบ…';
      if (ms <= 0) { stopAll(); setTimeout(boot, 1500 + Math.random() * 3000); } // spread 200 students over a few seconds
    };
    tick(); intervals.push(setInterval(tick, 1000));
  }
  if (r.code === 'SUBMITTED') {
    card.append(el('p', { class: 'small', style: 'margin:0' },
      r.submitted_at ? `ส่งเมื่อ ${fmtDateTime(r.submitted_at)} น.` : '', r.answer_count != null ? ` · ตอบ ${r.answer_count} ข้อ` : ''),
      el('p', { class: 'small muted', style: 'margin:0' }, 'ดูผลได้ที่เมนู "ผลคะแนนสอบ" เมื่อประกาศผล'));
  }
  if (r.code === 'LOCKED') {
    card.append(el('p', { class: 'small muted', style: 'margin:0' }, 'คำตอบที่ทำไว้ถูกเก็บไว้แล้ว ระบบจะพากลับเข้าข้อสอบอัตโนมัติเมื่อผู้คุมสอบปลดล็อก'));
    intervals.push(setInterval(async () => {
      try { const h = await rpc('exam_heartbeat', { p_session_id: sessionId, p_device_id: device }); if (h.code !== 'LOCKED') boot(); } catch { /* keep waiting */ }
    }, 15_000));
  }
  const actions = el('div', { class: 'toolbar' });
  if (['OTHER_DEVICE', 'ERROR', 'CLOSED'].includes(r.code)) actions.append(el('button', { class: 'btn btn-primary', type: 'button', onclick: boot }, 'ลองอีกครั้ง'));
  actions.append(el('a', { class: 'btn btn-ghost', href: './' }, 'กลับหน้าข้อสอบ'));
  if (r.code === 'SUBMITTED') actions.append(el('a', { class: 'btn btn-ghost', href: './#results' }, 'ผลคะแนนสอบ'));
  card.append(actions);
  clear(root).append(el('div', { class: 'center-page' }, card));
}

// ---------------------------------------------------------------- exam layout
function startPaper(r) {
  paper = r;
  state = mergeServer(store.load(), r.answers || []);
  store.save(state);
  let saved = 0;
  try { saved = Number(sessionStorage.getItem(idxKey)) || 0; } catch { /* ignore */ }
  idx = Math.min(Math.max(saved, 0), paper.questions.length - 1);

  ui.timer = el('div', { class: 'exam-timer num', role: 'timer', 'aria-live': 'off' });
  ui.save = el('div', { class: 'save-pill', 'aria-live': 'polite' });
  ui.net = el('div', { class: 'net-pill' });
  ui.nav = el('div', { class: 'qnav', role: 'navigation', 'aria-label': 'เลือกข้อ' });
  ui.progress = el('div', { class: 'small muted' });
  ui.question = el('section', { class: 'card qcard', 'aria-live': 'polite' });
  ui.warning = el('div');

  clear(root).append(
    el('header', { class: 'exam-top' },
      el('div', { class: 'exam-title' }, el('div', { class: 'small muted' }, `${paper.subject_code} ${paper.subject_name}`), el('b', {}, paper.exam_title)),
      el('div', { class: 'small exam-who' }, `${paper.student_code} · ${paper.student_name || ''}`),
      el('div', { class: 'exam-status' }, ui.net, ui.save, ui.timer)),
    el('div', { class: 'exam-body' },
      el('main', { class: 'exam-main' }, ui.warning, ui.question),
      el('aside', { class: 'exam-side card' }, el('h2', {}, 'ข้อสอบ'), ui.progress, ui.nav,
        el('div', { class: 'qnav-legend small' }, el('span', { class: 'lg lg-ans' }, 'ตอบแล้ว'), el('span', { class: 'lg lg-flag' }, 'ทำเครื่องหมาย'), el('span', { class: 'lg' }, 'ยังไม่ตอบ')),
        el('button', { class: 'btn btn-primary', type: 'button', style: 'width:100%', onclick: () => submit(false) }, 'ส่งข้อสอบ'))));

  knownStrikes = paper.strike_count || 0;
  drawStrikeBanner(paper);
  root.append(el('div', { class: 'watermark', 'aria-hidden': 'true' },
    Array.from({ length: 24 }, () => el('span', {}, paper.watermark || paper.student_code))));
  guard = createGuard({ sessionId, deviceId: device, rpc, onState: (x) => handle(x), onNotice: notice, onFullscreenLost: () => showGate(false) });
  guard.start();
  const fsNeeded = paper.anti_cheat?.fullscreen_required && fullscreenSupported();
  let seen = false;
  try { seen = sessionStorage.getItem(`noes.rules.${sessionId}`) === '1'; } catch { /* ignore */ }
  if (!seen || (fsNeeded && !isFullscreen())) showGate(true);
  drawNav(); drawQuestion(); setNet(navigator.onLine); setSave(pendingItems(state).length ? 'pending' : 'saved');

  intervals.push(setInterval(tick, 1000));
  intervals.push(setInterval(() => sync(), (paper.autosave_seconds || 10) * 1000));
  intervals.push(setInterval(heartbeat, (paper.heartbeat_seconds || 30) * 1000));
  window.addEventListener('beforeunload', beforeUnload);
  tick();
  if (pendingItems(state).length) scheduleSync(500);
}

window.addEventListener('online', () => { setNet(true); if (paper) scheduleSync(300); });
window.addEventListener('offline', () => setNet(false));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && paper) sync(); });

function beforeUnload(e) {
  if (paper && pendingItems(state).length) { e.preventDefault(); e.returnValue = ''; }
}

function tick() {
  if (!paper) return;
  const ms = deadline - serverNow();
  ui.timer.textContent = ms > 0 ? `เหลือเวลา ${fmtClock(ms)}` : 'หมดเวลา';
  ui.timer.className = `exam-timer num${ms < 60_000 ? ' t-critical' : ms < 300_000 ? ' t-warn' : ''}`;
  if (ms <= 0 && !submitting) submit(true);
}
function fmtClock(ms) {
  const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
}

function setNet(on) {
  if (!ui.net) return;
  ui.net.textContent = on ? 'ออนไลน์' : 'ออฟไลน์';
  ui.net.className = `net-pill ${on ? 'on' : 'off'}`;
}
function setSave(s) {
  saveState = s;
  if (!ui.save) return;
  const n = pendingItems(state).length;
  const txt = { saved: 'บันทึกแล้ว', saving: 'กำลังบันทึก…', pending: `รอบันทึก ${n} ข้อ`,
    failed: `บันทึกไม่สำเร็จ · เก็บไว้ในเครื่อง ${n} ข้อ` }[s];
  ui.save.textContent = txt;
  ui.save.className = `save-pill s-${s}`;
}

// ---------------------------------------------------------------- navigator + question
function drawNav() {
  const qs = paper.questions;
  const answered = qs.filter((q) => isAnswered(state[q.id]?.answer)).length;
  ui.progress.textContent = `ตอบแล้ว ${answered} จาก ${qs.length} ข้อ`;
  clear(ui.nav).append(...qs.map((q, i) => {
    const a = state[q.id];
    const cls = ['qbtn', isAnswered(a?.answer) && 'q-ans', a?.flagged && 'q-flag', i === idx && 'q-cur'].filter(Boolean).join(' ');
    return el('button', { class: cls, type: 'button', disabled: !paper.allow_backtrack && i < idx,
      'aria-label': `ข้อ ${q.no}${isAnswered(a?.answer) ? ' ตอบแล้ว' : ''}${a?.flagged ? ' ทำเครื่องหมาย' : ''}`,
      'aria-current': i === idx ? 'step' : null, onclick: () => go(i) }, String(q.no));
  }));
}

function go(i) {
  if (i < 0 || i >= paper.questions.length) return;
  if (!paper.allow_backtrack && i < idx) return;
  idx = i;
  try { sessionStorage.setItem(idxKey, String(idx)); } catch { /* ignore */ }
  drawNav(); drawQuestion();
  ui.question.focus?.();
  if (pendingItems(state).length) scheduleSync(300);
}

function update(qid, patch) {
  state = setAnswer(state, qid, patch);
  store.save(state);
  setSave('pending');
  drawNav();
  scheduleSync(1500);
}

function drawQuestion() {
  const q = paper.questions[idx];
  const cur = state[q.id] || {};
  const ans = cur.answer || {};
  const body = el('div', { class: 'qbody' });
  const name = `q-${q.id}`;

  if (q.type === 'mcq' || q.type === 'true_false') {
    body.append(el('div', { class: 'opts', role: 'radiogroup' }, q.options.map((o) => {
      const inp = el('input', { type: 'radio', name, value: o.id, checked: ans.option_id === o.id });
      inp.addEventListener('change', () => update(q.id, { answer: { option_id: o.id } }));
      return el('label', { class: 'opt' }, inp, el('span', {}, o.label, o.image_path ? image(o.image_path) : null));
    })), el('button', { class: 'btn btn-ghost btn-sm', type: 'button', style: 'align-self:flex-start',
      onclick: () => { update(q.id, { answer: null }); drawQuestion(); } }, 'ล้างคำตอบ'));
  } else if (q.type === 'multiple_response') {
    const chosen = new Set(ans.option_ids || []);
    body.append(el('p', { class: 'small muted', style: 'margin:0' }, 'เลือกได้มากกว่า 1 คำตอบ'),
      el('div', { class: 'opts' }, q.options.map((o) => {
        const inp = el('input', { type: 'checkbox', value: o.id, checked: chosen.has(o.id) });
        inp.addEventListener('change', () => {
          if (inp.checked) chosen.add(o.id); else chosen.delete(o.id);
          update(q.id, { answer: cleanAnswer({ option_ids: q.options.map((x) => x.id).filter((x) => chosen.has(x)) }) });
        });
        return el('label', { class: 'opt' }, inp, el('span', {}, o.label, o.image_path ? image(o.image_path) : null));
      })));
  } else if (q.type === 'matching') {
    const pairs = { ...(ans.pairs || {}) };
    body.append(el('p', { class: 'small muted', style: 'margin:0' }, 'จับคู่รายการทางซ้ายกับคำตอบทางขวา'),
      el('div', { class: 'match' }, q.options.map((o) => {
        const sel = el('select', { class: 'input', 'aria-label': `คู่ของ ${o.label}` }, el('option', { value: '' }, '— เลือก —'),
          (q.choices || []).map((c) => el('option', { value: c, selected: pairs[o.id] === c }, c)));
        sel.addEventListener('change', () => {
          if (sel.value) pairs[o.id] = sel.value; else delete pairs[o.id];
          update(q.id, { answer: cleanAnswer({ pairs: { ...pairs } }) });
        });
        return el('div', { class: 'match-row' }, el('div', {}, o.label, o.image_path ? image(o.image_path) : null), sel);
      })));
  } else if (q.type === 'short_answer') {
    const inp = el('input', { class: 'input', maxlength: 500, value: ans.text || '', 'aria-label': 'คำตอบ', autocomplete: 'off', spellcheck: 'false', 'data-answer': 'short' });
    inp.addEventListener('input', () => update(q.id, { answer: cleanAnswer({ text: inp.value }) }));
    body.append(inp);
  } else if (q.type === 'essay') {
    const count = el('div', { class: 'small muted', style: 'text-align:right' });
    const ta = el('textarea', { class: 'input', rows: 10, maxlength: 10000, 'aria-label': 'คำตอบอัตนัย', spellcheck: 'false', 'data-answer': 'essay' }, ans.text || '');
    const upd = () => { count.textContent = `${ta.value.length.toLocaleString('th-TH')} / 10,000 ตัวอักษร`; };
    ta.addEventListener('input', () => { upd(); update(q.id, { answer: cleanAnswer({ text: ta.value }) }); });
    upd();
    body.append(ta, count);
  }

  const last = idx === paper.questions.length - 1;
  clear(ui.question).append(
    el('div', { class: 'qhead' },
      el('div', {}, el('b', {}, `ข้อ ${q.no}`), el('span', { class: 'muted small' }, ` จาก ${paper.questions.length} · ${QUESTION_TYPES[q.type]} · ${Number(q.points)} คะแนน`)),
      q.group_id ? el('span', { class: 'badge badge-info' }, 'สถานการณ์ร่วม') : null),
    el('div', { class: 'qstem' }, q.stem),
    q.image_path ? image(q.image_path, 'qimg') : null,
    body,
    el('div', { class: 'qfoot' },
      el('button', { class: 'btn btn-ghost', type: 'button', disabled: idx === 0 || !paper.allow_backtrack, onclick: () => go(idx - 1) }, '← ย้อนกลับ'),
      el('button', { class: `btn ${cur.flagged ? 'btn-outline' : 'btn-ghost'}`, type: 'button', 'aria-pressed': cur.flagged ? 'true' : 'false',
        onclick: () => { update(q.id, { flagged: !cur.flagged }); drawQuestion(); } }, cur.flagged ? '★ ยกเลิกเครื่องหมาย' : '☆ ทำเครื่องหมาย'),
      last ? el('button', { class: 'btn btn-primary', type: 'button', onclick: () => submit(false) }, 'ส่งข้อสอบ')
        : el('button', { class: 'btn btn-primary', type: 'button', onclick: () => go(idx + 1) }, 'ถัดไป →')));
  ui.question.setAttribute('tabindex', '-1');
}

function image(path, cls = 'oimg') {
  const img = el('img', { class: cls, alt: 'ภาพประกอบ', loading: 'lazy' });
  const set = (url) => { img.src = url; };
  if (imgCache.has(path)) set(imgCache.get(path));
  else supabase.storage.from('question-images').createSignedUrl(path, 3600).then(({ data }) => {
    if (data?.signedUrl) { imgCache.set(path, data.signedUrl); set(data.signedUrl); }
  });
  return img;
}

// ---------------------------------------------------------------- sync / heartbeat
function scheduleSync(ms) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync(), ms);
}

async function sync() {
  if (!paper || syncing || submitting) return;
  const items = pendingItems(state);
  if (!items.length) { if (saveState !== 'saved') setSave('saved'); return; }
  syncing = true;
  setSave('saving');
  try {
    const r = await rpc('save_answers', { p_session_id: sessionId, p_device_id: device, p_items: items, p_batch_id: crypto.randomUUID() });
    syncClock(r);
    if (r.acked) { state = applyAck(state, r.acked); store.save(state); }
    if (r.code !== 'IN_PROGRESS') { syncing = false; return handle(r); }
    retryMs = 2000;
    setNet(true);
    setSave(pendingItems(state).length ? 'pending' : 'saved');
    if (pendingItems(state).length) scheduleSync(500);
  } catch {
    setSave('failed');
    retryMs = Math.min(retryMs * 2, 30_000);
    scheduleSync(retryMs + Math.random() * 1000);
  } finally {
    syncing = false;
  }
}

async function heartbeat() {
  if (!paper || submitting) return;
  try {
    const r = await rpc('exam_heartbeat', { p_session_id: sessionId, p_device_id: device });
    setNet(true);
    syncClock(r);
    if (r.code !== 'IN_PROGRESS') handle(r);
  } catch { setNet(false); }
}

// ---------------------------------------------------------------- proctor messages (Phase 7)
function showProctorMessages(r) {
  const msgs = Array.isArray(r?.messages) ? r.messages : [];
  if (!msgs.length) return;
  openDialog('ข้อความจากผู้คุมสอบ', el('div', { style: 'display:flex;flex-direction:column;gap:8px' },
    msgs.map((m) => el('div', { class: 'alert alert-info', role: 'alert' }, el('div', { class: 'small muted' }, `${fmtTime(m.at)} น.`), m.text))),
  'รับทราบ', 'btn-primary', { cancel: false });
}

// ---------------------------------------------------------------- anti-cheat UI (Phase 6)
function drawStrikeBanner(r) {
  if (!ui.warning) return;
  clear(ui.warning);
  if ((r.strike_count || 0) === 1) {
    ui.warning.append(el('div', { class: 'alert alert-error', role: 'alert' },
      el('b', {}, 'คำเตือนครั้งที่ 1'), r.last_strike?.label ? ` (${r.last_strike.label})` : '',
      ' — หากพบการกระทำผิดอีก 1 ครั้ง ระบบจะยุติการสอบและหมดสิทธิ์สอบในรายวิชานี้'));
  }
}

function checkStrike(r) {
  if (typeof r?.strike_count !== 'number' || r.strike_count <= knownStrikes) return;
  knownStrikes = r.strike_count;
  if (r.code !== 'IN_PROGRESS' && r.code !== 'LOCKED') return; // DISQUALIFIED shows its own screen
  drawStrikeBanner(r);
  if (r.lock_seconds_left > 0) return; // the lock screen carries the warning
  openDialog('คำเตือนครั้งที่ 1', el('div', { style: 'display:flex;flex-direction:column;gap:10px' },
    el('p', { style: 'margin:0' }, `ระบบตรวจพบการกระทำที่ผิดระเบียบการสอบ${r.last_strike?.label ? `: ${r.last_strike.label}` : ''}`),
    el('div', { class: 'alert alert-error' }, 'หากพบอีก 1 ครั้ง ระบบจะยุติการสอบทันทีและหมดสิทธิ์สอบในรายวิชานี้'),
    el('p', { class: 'small muted', style: 'margin:0' }, 'คำตอบที่ทำไว้ยังอยู่ครบ ทำข้อสอบต่อได้ หากเป็นความผิดพลาดของอุปกรณ์ กรุณาแจ้งผู้คุมสอบ')),
  'รับทราบ', 'btn-primary', { cancel: false });
}

// ---------------------------------------------------------------- leave lock (strict mode)
// Strike 1 for leaving the page locks the paper for a few seconds. The countdown comes from the server, which also
// refuses answers until then — this screen is only the visible part of the lock.
const leaveLock = { el: null, timer: null, until: 0, pending: false };
function lockScreen() {
  if (leaveLock.el) return leaveLock.el;
  const n = el('div', { class: 'll-count num', 'aria-live': 'assertive' }, '…');
  const sub = el('div', { class: 'll-sub' }, 'กำลังตรวจสอบกับเซิร์ฟเวอร์…');
  leaveLock.el = el('div', { class: 'overlay ll-overlay', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'll-title' },
    el('div', { class: 'll-box' },
      el('div', { class: 'll-ring' }, el('span', { 'aria-hidden': 'true' }, '🔒')),
      el('h2', { id: 'll-title' }, 'ถูกล็อกชั่วคราว'),
      el('p', {}, 'ตรวจพบการออกจากหน้าข้อสอบ'),
      sub, n,
      el('p', { class: 'small' }, 'กรุณารอจนกว่าจะกลับเข้าสู่ข้อสอบ'),
      el('p', { class: 'll-warn small' }, 'หากออกจากหน้าข้อสอบอีกครั้ง ระบบจะยุติการสอบและหมดสิทธิ์สอบในรายวิชานี้ทันที'),
      el('p', { class: 'll-note' }, 'เหตุการณ์นี้ถูกบันทึกและแจ้งผู้คุมสอบแล้ว')));
  leaveLock.el._n = n; leaveLock.el._sub = sub;
  document.body.append(leaveLock.el);
  beep();
  return leaveLock.el;
}
function showLeaveLock(r) {
  const box = lockScreen();
  if (r) {
    leaveLock.pending = false;
    leaveLock.until = serverNow() + (r.lock_seconds_left || 0) * 1000;
    if (r.lock_until) leaveLock.until = new Date(r.lock_until).getTime();
    const no = r.last_strike?.strike_no || r.strike_count || 1;
    box._sub.textContent = `ครั้งที่ ${no} · ล็อก ${Math.max(1, Math.round((leaveLock.until - serverNow()) / 1000))} วินาที`;
  } else leaveLock.pending = true;  // shown at once on return; the server answer sets the real countdown
  clearInterval(leaveLock.timer);
  const step = () => {
    if (leaveLock.pending) return;
    const left = Math.ceil((leaveLock.until - serverNow()) / 1000);
    if (left <= 0) { hideLeaveLock(); scheduleSync(300); return; }
    box._n.textContent = String(left);
  };
  step();
  leaveLock.timer = setInterval(step, 250);
  // safety: if the server never answers (offline), release after 20 s; the server still enforces its own lock
  if (leaveLock.pending) setTimeout(() => { if (leaveLock.pending) hideLeaveLock(); }, 20_000);
}
function hideLeaveLock() {
  clearInterval(leaveLock.timer);
  leaveLock.el?.remove();
  leaveLock.el = null; leaveLock.pending = false;
}

let noticeAt = 0;
function notice(type) {
  if (type === 'tab_switch' && paper?.anti_cheat?.leave_is_strike) { showLeaveLock(null); return; } // the lock screen says it all
  if (Date.now() - noticeAt < 1500) return; // one toast per burst
  noticeAt = Date.now();
  toast(`ระบบบันทึกเหตุการณ์: ${EVENT_LABELS[type] || type}`, 'error', 5000);
}

function showGate(initial) {
  if (document.querySelector('.gate')) return;
  const fsNeeded = paper?.anti_cheat?.fullscreen_required && fullscreenSupported();
  const go = el('button', { class: 'btn btn-primary', type: 'button', style: 'width:100%' },
    fsNeeded ? 'เข้าสู่โหมดเต็มจอและเริ่มทำข้อสอบ' : 'รับทราบและเริ่มทำข้อสอบ');
  const gate = el('div', { class: 'overlay gate', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'gate-title' },
    el('div', { class: 'card', style: 'max-width:520px;display:flex;flex-direction:column;gap:12px' },
      el('h2', { id: 'gate-title' }, initial ? 'ระเบียบการสอบออนไลน์' : 'กรุณากลับเข้าโหมดเต็มจอ'),
      initial ? el('ul', { class: 'small', style: 'margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px' },
        fsNeeded ? el('li', {}, 'ทำข้อสอบในโหมดเต็มจอตลอดเวลา การออกจากโหมดเต็มจอจะถูกบันทึก') : null,
        el('li', {}, 'ห้ามสลับไปหน้าจอ แท็บ หรือโปรแกรมอื่น'),
        el('li', {}, 'ห้ามคัดลอก ตัด หรือวางข้อความ — การวางข้อความในข้ออัตนัยนับเป็นการกระทำผิดทันที'),
        el('li', {}, 'ห้ามเข้าสอบจากอุปกรณ์มากกว่า 1 เครื่องพร้อมกัน'),
        el('li', {}, 'ห้ามจับภาพหน้าจอ — การกดปุ่ม Print Screen ถูกบันทึกและผู้คุมสอบอาจพิจารณาเป็นความผิด'),
        paper?.anti_cheat?.leave_is_strike ? el('li', { class: 'll-rule' }, el('b', {},
          `ออกจากหน้าข้อสอบหรือสลับแอป ครั้งที่ 1 = ล็อก ${paper.anti_cheat.leave_lock_seconds || 0} วินาทีและเตือน · ครั้งที่ 2 = หมดสิทธิ์สอบทันที`)) : null,
        el('li', {}, el('b', {}, 'กระทำผิดครั้งที่ 1 = คำเตือน · ครั้งที่ 2 = ยุติการสอบและหมดสิทธิ์สอบในรายวิชานี้')),
        el('li', {}, 'อินเทอร์เน็ตหลุดไม่นับเป็นความผิด คำตอบถูกเก็บไว้ในเครื่องและส่งให้เมื่อกลับมาออนไลน์'))
        : el('p', { style: 'margin:0' }, 'ระบบบันทึกการออกจากโหมดเต็มจอแล้ว กดปุ่มเพื่อกลับไปทำข้อสอบต่อ'),
      go));
  go.addEventListener('click', async () => {
    unlockAudio();
    try { if (fsNeeded && !isFullscreen()) await enterFullscreen(); } catch { toast('เบราว์เซอร์ไม่อนุญาตโหมดเต็มจอ กรุณาแจ้งผู้คุมสอบ', 'error'); }
    try { sessionStorage.setItem(`noes.rules.${sessionId}`, '1'); } catch { /* ignore */ }
    if (!fsNeeded || isFullscreen()) gate.remove();
  });
  document.body.append(gate);
  go.focus();
}

// ---------------------------------------------------------------- submit
async function submit(auto) {
  if (submitting || !paper) return;
  if (!auto) {
    const qs = paper.questions;
    const blank = qs.filter((q) => !isAnswered(state[q.id]?.answer)).map((q) => q.no);
    const flagged = qs.filter((q) => state[q.id]?.flagged).map((q) => q.no);
    const ok = await openDialog('ยืนยันการส่งข้อสอบ', el('div', { style: 'display:flex;flex-direction:column;gap:8px' },
      el('p', { style: 'margin:0' }, `ตอบแล้ว ${qs.length - blank.length} จาก ${qs.length} ข้อ`),
      blank.length ? el('div', { class: 'alert alert-error' }, `ยังไม่ได้ตอบ ${blank.length} ข้อ: ข้อ ${blank.join(', ')}`) : null,
      flagged.length ? el('div', { class: 'alert alert-info' }, `ทำเครื่องหมายไว้ ${flagged.length} ข้อ: ข้อ ${flagged.join(', ')}`) : null,
      el('p', { class: 'small muted', style: 'margin:0' }, 'เมื่อส่งแล้วจะกลับมาแก้ไขคำตอบไม่ได้')), 'ยืนยันส่งข้อสอบ', 'btn-primary');
    if (!ok || !paper) return;
  }
  submitting = true;
  clearTimeout(syncTimer);
  const overlay = el('div', { class: 'overlay', role: 'alertdialog', 'aria-live': 'assertive' },
    el('div', { class: 'card', style: 'max-width:420px;text-align:center;display:flex;flex-direction:column;gap:10px' },
      el('div', { class: 'spinner', style: 'margin:0 auto' }),
      el('b', {}, auto ? 'หมดเวลา — กำลังส่งข้อสอบ' : 'กำลังส่งข้อสอบ…'),
      el('p', { class: 'small muted', style: 'margin:0' }, 'กรุณาอย่าปิดหน้านี้')));
  document.body.append(overlay);
  const batch = crypto.randomUUID();
  for (let attempt = 0; ; attempt++) {
    // wait for an in-flight auto-save to finish so its answers are included
    while (syncing) await new Promise((res) => setTimeout(res, 200));
    try {
      const r = await rpc('submit_exam', { p_session_id: sessionId, p_device_id: device, p_items: pendingItems(state, 500), p_batch_id: batch });
      overlay.remove();
      submitting = false;
      if (r.code === 'SUBMITTED') { store.clear(); try { sessionStorage.removeItem(idxKey); } catch { /* ignore */ } }
      return handle(r);
    } catch (e) {
      if (!auto && attempt >= 2) {
        overlay.remove(); submitting = false;
        toast(`ส่งไม่สำเร็จ: ${navigator.onLine ? e.message : 'ไม่มีอินเทอร์เน็ต'} — คำตอบยังอยู่ในเครื่อง กรุณาลองอีกครั้ง`, 'error', 8000);
        return;
      }
      overlay.querySelector('p').textContent = 'ยังเชื่อมต่อไม่ได้ ระบบจะลองส่งใหม่อัตโนมัติ คำตอบถูกเก็บไว้ในเครื่องแล้ว (แจ้งผู้คุมสอบได้)';
      await new Promise((res) => setTimeout(res, Math.min(5000 * (attempt + 1), 20_000)));
    }
  }
}

boot();
