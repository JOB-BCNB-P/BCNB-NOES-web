// Small alert sounds made with the Web Audio API (no audio files).
// Browsers only allow sound after the user has tapped the page once, so call unlockAudio() from a click/tap.
let ctx = null;

export function unlockAudio() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  } catch { return false; }
}
export const audioReady = () => !!ctx && ctx.state === 'running';

function tone(freqFrom, freqTo, start, dur, vol, type = 'sine') {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freqFrom, start);
  o.frequency.linearRampToValueAtTime(freqTo, start + dur);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.03);
  g.gain.setValueAtTime(vol, start + dur - 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(start); o.stop(start + dur + 0.02);
}

// soft short "ติ๊ด" for the student's own device (does not disturb the room)
export function beep() {
  if (!audioReady()) return;
  const t = ctx.currentTime;
  tone(880, 880, t, 0.12, 0.08);
}

// siren for the proctor's screen: rising/falling sweep, ~2.4 s
export function siren() {
  if (!audioReady()) return;
  const t = ctx.currentTime;
  for (let i = 0; i < 3; i++) {
    tone(650, 1250, t + i * 0.8, 0.4, 0.18, 'sawtooth');
    tone(1250, 650, t + i * 0.8 + 0.4, 0.4, 0.18, 'sawtooth');
  }
}
