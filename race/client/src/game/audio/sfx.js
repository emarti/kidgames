// Synthesized Web Audio SFX for Race (no audio files). Pattern from
// maze/client/src/game/audio/sfx.js: lazy context, master gain, iOS unlock.

const STORAGE_KEY = 'race:soundsEnabled';
const MASTER_VOLUME = 0.08;

let enabledCache;
let audioContext;
let masterGain;
let noiseBuf;
let engine = null;

export function getEnabled() {
  if (enabledCache === undefined) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      enabledCache = raw === null ? true : raw === '1';
    } catch {
      enabledCache = true;
    }
  }
  return enabledCache;
}

export function setEnabled(on) {
  enabledCache = Boolean(on);
  try {
    localStorage.setItem(STORAGE_KEY, enabledCache ? '1' : '0');
  } catch {
    // ignore
  }
  if (!enabledCache) stopEngine();
}

function ctx() {
  if (!getEnabled()) return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) {
    audioContext = new Ctor();
    masterGain = audioContext.createGain();
    masterGain.gain.value = MASTER_VOLUME;
    masterGain.connect(audioContext.destination);
  }
  return audioContext.state === 'running' ? audioContext : null;
}

export async function ensureUnlocked() {
  if (!getEnabled()) return false;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return false;
  if (!audioContext) ctx();
  if (audioContext?.state === 'suspended') {
    try {
      await audioContext.resume();
    } catch {
      return false;
    }
  }
  return audioContext?.state === 'running';
}

function t0(c) {
  return c.currentTime + 0.005;
}

function tone(c, { type = 'sine', from, to = from, start = 0, dur = 0.2, peak = 0.6, attack = 0.01 }) {
  const t = t0(c) + start;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(masterGain);
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

function noise(c, { start = 0, dur = 0.3, from = 400, to = 3000, peak = 0.5, q = 1 }) {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
  }
  const t = t0(c) + start;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(masterGain);
  src.start(t);
  src.stop(t + dur + 0.05);
}

// ---------- engine hum ----------

export function updateEngine(speedFrac, running) {
  const c = ctx();
  if (!c || !running) {
    stopEngine();
    return;
  }
  if (!engine) {
    const o = c.createOscillator();
    const o2 = c.createOscillator();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    o.type = 'sawtooth';
    o2.type = 'square';
    f.type = 'lowpass';
    f.frequency.value = 500;
    g.gain.value = 0.0001;
    o.connect(f);
    o2.connect(f);
    f.connect(g);
    g.connect(masterGain);
    o.start();
    o2.start();
    engine = { o, o2, f, g };
  }
  const s = Math.max(0, Math.min(2, speedFrac));
  const t = c.currentTime;
  engine.o.frequency.setTargetAtTime(55 + s * 95, t, 0.08);
  engine.o2.frequency.setTargetAtTime(27 + s * 48, t, 0.08);
  engine.f.frequency.setTargetAtTime(350 + s * 700, t, 0.1);
  engine.g.gain.setTargetAtTime(0.12 + s * 0.1, t, 0.1);
}

export function stopEngine() {
  if (!engine) return;
  const e = engine;
  engine = null;
  try {
    const t = audioContext.currentTime;
    e.g.gain.setTargetAtTime(0.0001, t, 0.05);
    e.o.stop(t + 0.3);
    e.o2.stop(t + 0.3);
  } catch {
    // ignore
  }
}

// ---------- one-shots ----------

export function playBoing() {
  const c = ctx();
  if (!c) return;
  tone(c, { type: 'sine', from: 180, to: 620, dur: 0.12, peak: 0.7 });
  tone(c, { type: 'sine', from: 620, to: 240, start: 0.1, dur: 0.22, peak: 0.6 });
}

export function playBump() {
  const c = ctx();
  if (!c) return;
  tone(c, { type: 'triangle', from: 300, to: 700, dur: 0.18, peak: 0.6 });
}

export function playCarBump() {
  const c = ctx();
  if (!c) return;
  tone(c, { type: 'square', from: 140, to: 90, dur: 0.12, peak: 0.4 });
  noise(c, { dur: 0.1, from: 300, to: 200, peak: 0.4 });
}

export function playTwang() {
  const c = ctx();
  if (!c) return;
  tone(c, { type: 'sawtooth', from: 520, to: 110, dur: 0.45, peak: 0.5 });
  tone(c, { type: 'triangle', from: 260, to: 70, dur: 0.5, peak: 0.4 });
  noise(c, { dur: 0.6, from: 400, to: 3500, peak: 0.3 });
}

export function playWhoosh() {
  const c = ctx();
  if (!c) return;
  noise(c, { dur: 0.9, from: 300, to: 4000, peak: 0.8, q: 0.7 });
  tone(c, { type: 'sawtooth', from: 90, to: 260, dur: 0.6, peak: 0.25 });
}

export function playSparkle() {
  const c = ctx();
  if (!c) return;
  [1047, 1319, 1568, 2093].forEach((f, i) => tone(c, { type: 'triangle', from: f, start: i * 0.07, dur: 0.25, peak: 0.4 }));
}

export function playWahWah() {
  const c = ctx();
  if (!c) return;
  [392, 370, 349, 311].forEach((f, i) => tone(c, {
    type: 'square', from: f, to: f * 0.97, start: i * 0.22, dur: i === 3 ? 0.55 : 0.2, peak: 0.25,
  }));
}

export function playPickup() {
  const c = ctx();
  if (!c) return;
  tone(c, { type: 'triangle', from: 660, start: 0, dur: 0.1, peak: 0.5 });
  tone(c, { type: 'triangle', from: 990, start: 0.08, dur: 0.18, peak: 0.5 });
}

export function playBeep(high = false) {
  const c = ctx();
  if (!c) return;
  tone(c, { type: 'square', from: high ? 880 : 440, dur: high ? 0.5 : 0.18, peak: 0.35 });
}

export function playFanfare() {
  const c = ctx();
  if (!c) return;
  const notes = [523, 523, 523, 784, 659, 784, 1047];
  const starts = [0, 0.14, 0.28, 0.42, 0.7, 0.84, 1.0];
  notes.forEach((f, i) => tone(c, {
    type: 'sawtooth', from: f, start: starts[i], dur: i === notes.length - 1 ? 0.7 : 0.14, peak: 0.3,
  }));
}
