// Answer store + sync rules for the exam page (pure logic, unit-tested in tests/frontend/exam-sync.test.mjs).
// Every change gets a client_seq that only grows; the server keeps the highest seq per question,
// so retries, reconnects and a second tab can never overwrite a newer answer with an older one.

export function nextSeq(last = 0, now = Date.now()) {
  return Math.max(now * 100, last + 1); // ≤ 15 digits until year 2286
}

// state: { [questionId]: { answer, flagged, seq, ackSeq } } — pending when seq > ackSeq
export function mergeServer(local = {}, serverAnswers = []) {
  const out = { ...local };
  for (const a of serverAnswers) {
    const mine = out[a.question_id];
    const seq = Number(a.client_seq) || 0;
    if (!mine || seq >= mine.seq) out[a.question_id] = { answer: a.answer ?? null, flagged: !!a.flagged, seq, ackSeq: seq };
    else out[a.question_id] = { ...mine, ackSeq: Math.max(mine.ackSeq || 0, seq) };
  }
  return out;
}

export function setAnswer(state, questionId, patch, now = Date.now()) {
  const cur = state[questionId] || { answer: null, flagged: false, seq: 0, ackSeq: 0 };
  const maxSeq = Object.values(state).reduce((m, v) => Math.max(m, v.seq || 0), 0);
  return { ...state, [questionId]: { ...cur, ...patch, seq: nextSeq(maxSeq, now) } };
}

export function pendingItems(state, limit = 200) {
  return Object.entries(state)
    .filter(([, v]) => v.seq > (v.ackSeq || 0))
    .slice(0, limit)
    .map(([question_id, v]) => ({ question_id, answer: v.answer ?? null, flagged: !!v.flagged, client_seq: v.seq }));
}

export function applyAck(state, acked = []) {
  const out = { ...state };
  for (const a of acked) {
    const cur = out[a.question_id];
    if (cur) out[a.question_id] = { ...cur, ackSeq: Math.max(cur.ackSeq || 0, Number(a.client_seq) || 0) };
  }
  return out;
}

// answered = has a non-empty answer (blank text / empty selections count as unanswered)
export function isAnswered(answer) {
  if (!answer || typeof answer !== 'object') return false;
  if ('option_id' in answer) return !!answer.option_id;
  if ('option_ids' in answer) return Array.isArray(answer.option_ids) && answer.option_ids.length > 0;
  if ('pairs' in answer) return answer.pairs && Object.values(answer.pairs).some(Boolean);
  if ('text' in answer) return String(answer.text || '').trim() !== '';
  return false;
}

// normalise what the UI produced: empty answers are sent as null
export function cleanAnswer(answer) {
  return isAnswered(answer) ? answer : null;
}

// persistence: localStorage when available, memory otherwise (private mode / blocked storage)
export function createStore(sessionId, storage = safeStorage()) {
  const key = `noes.exam.${sessionId}`;
  let memory = {};
  return {
    load() {
      if (!storage) return { ...memory };
      try { return JSON.parse(storage.getItem(key) || '{}') || {}; } catch { return { ...memory }; }
    },
    save(state) {
      memory = state;
      try { storage?.setItem(key, JSON.stringify(state)); return true; } catch { return false; }
    },
    clear() {
      memory = {};
      try { storage?.removeItem(key); } catch { /* ignore */ }
    },
  };
}

function safeStorage() {
  try {
    const s = globalThis.localStorage;
    s.setItem('noes.probe', '1'); s.removeItem('noes.probe');
    return s;
  } catch { return null; }
}

export function deviceId(storage = safeStorage()) {
  try {
    let id = storage?.getItem('noes.device-id');
    if (!id) { id = crypto.randomUUID(); storage?.setItem('noes.device-id', id); }
    if (id) return id;
  } catch { /* fall through */ }
  globalThis.__noesDevice ||= crypto.randomUUID();
  return globalThis.__noesDevice;
}
