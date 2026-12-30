import pianoUrl from './kawai.mp3';
import triumphUrl from './triumph.mp3';

// VCSL Kawai grand, player position, velocity 2 (CC0). Each isolated key
// occupies a 3.25 s slot, including 250 ms of silence before the next key.
const roots = [36, 39, 42, 45, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82, 84];
// Measured pitch corrections, in cents, relative to A4 = 440 Hz.
const tuning = [17, 12, 7, 9, 10, 8, 3, 4, 9, 11, 8, 13, 8, 9, 1, 9, 3, 0, 2, 0, -3, -3, 1];
const slotSeconds = 3.25;
let context, bus, piano, triumph;
const sources = new Map();
let timers = [];

// Decode before the first tap without starting an audible AudioContext.
// The oscillators remain usable while loading or if MP3 decoding fails.
async function preload(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Audio sample request failed');
  const decoder = new OfflineAudioContext(2, 1, 44100);
  return decoder.decodeAudioData(await response.arrayBuffer());
}
preload(triumphUrl).then(buffer => {
  triumph = buffer;
}).catch(error => console.warn('Victory chime unavailable', error));

preload(pianoUrl).then(buffer => {
  if (buffer.duration < roots.length * slotSeconds - .1) throw new Error('Incomplete piano samples');
  piano = buffer;
}).catch(error => console.warn('Using synthesized piano', error));

function connect(source) {
  const envelope = context.createGain();
  source.connect(envelope).connect(bus);
  sources.set(source, envelope.gain);
  source.onended = () => sources.delete(source);
  return envelope.gain;
}

export function unlock() {
  context ??= new (window.AudioContext || window.webkitAudioContext)();
  if (!bus) {
    bus = context.createDynamicsCompressor();
    bus.connect(context.destination);
  }
  if (context.state !== 'running') context.resume();
}

// A finger hitting a key starts on pointerdown. Safari can defer permission
// until the corresponding touchend, especially on the first sound of a visit.
document.addEventListener('touchend', () => {
  if (context && context.state !== 'running') context.resume();
}, { passive: true });

export function stop() {
  for (const id of timers) clearTimeout(id);
  for (const [source, gain] of sources) {
    const now = context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0, now, .004);
    source.stop(now + .02);
  }
  timers = [];
  sources.clear();
}

export function celebrate() {
  // Don't queue a sound for a spectator whose device hasn't unlocked yet.
  if (!triumph || context?.state !== 'running') return;
  const source = context.createBufferSource();
  source.buffer = triumph;
  connect(source).value = .55;
  source.start();
}

function voice(hz, time, length, level, harmonic = 1) {
  const oscillator = context.createOscillator();
  oscillator.frequency.value = hz * harmonic * (1 + .00012 * (harmonic ** 2 - 1));
  const gain = connect(oscillator);
  gain.setValueAtTime(0, time);
  gain.linearRampToValueAtTime(level, time + .006);
  gain.exponentialRampToValueAtTime(level * .55, time + .045);
  gain.exponentialRampToValueAtTime(level * .55 * Math.exp(-length * harmonic), time + length);
  gain.exponentialRampToValueAtTime(.00001, time + length + .09);
  oscillator.start(time);
  oscillator.stop(time + length + .1);
}

export function strike(pitch, time, length = .65, volume = 1) {
  unlock();
  const midi = 12 * (+pitch.at(-1) + 1) + 'C D EF G A B'.indexOf(pitch[0]) + Number(pitch.includes('#')) - Number(pitch.includes('b'));
  time ??= context.currentTime;
  if (piano) {
    // The closest recorded key is at most one semitone away.
    const root = roots.reduce((a, b) => Math.abs(midi - a) <= Math.abs(midi - b) ? a : b);
    const slot = roots.indexOf(root);
    const source = context.createBufferSource();
    source.buffer = piano;
    source.playbackRate.value = 2 ** ((midi - root + tuning[slot] / 100) / 12);
    const gain = connect(source);
    const release = Math.min(.32, length * .65);
    gain.setValueAtTime(volume, time);
    gain.setValueAtTime(volume, time + length);
    gain.exponentialRampToValueAtTime(.0001, time + length + release);
    source.start(time, slot * slotSeconds, 3);
    source.stop(time + length + release);
    return;
  }
  const hz = 440 * 2 ** ((midi - 69) / 12);
  [.18, .095, .04, .018, .009].forEach((level, i) =>
    voice(hz, time, length, level * volume, i + 1));
}

export function play(piece, onNote, onEnd) {
  unlock();
  stop();
  const start = context.currentTime;
  const songBeat = piece.bars.length === 2 ? .6 : .46;
  const beat = piece.kind === 'rhythm' ? .66 : piece.kind === 'song' ? songBeat : .54;
  let elapsed = .04;
  const notes = piece.bars.flat();
  for (const [index, note] of notes.entries()) {
    const style = note.style ?? piece.style;
    const speed = piece.mark === 'rit.' ? 1 + index * .28 : 1;
    const duration = note.beats * beat * speed * (piece.mark === 'fermata' ? 2 : 1);
    const length = style === 'Staccato' || piece.mark === 'staccato' ? .22 : style === 'Legato' ? 1.03 : .82;
    let volume = { p: .22, mp: .45, mf: .7, f: 1, accent: 1.35 }[piece.mark] ?? 1;
    if (piece.hairpin) {
      const first = piece.hairpin.index * 2;
      const step = Math.max(0, Math.min(1, index - first));
      volume = .25 + .75 * (piece.hairpin.grow ? step : 1 - step);
    }
    if (piece.kind === 'rhythm') {
      for (let i = 0; i < note.beats; i++) voice(1250, start + elapsed + i * beat, .08, .08);
    }
    const pitches = [note.pitch, piece.lower].flat().filter(Boolean).map(p =>
      piece.mark === '8va' ? p[0] + (+p.at(-1) + 1) : p);
    // A two-note tie is one strike, with two printed playhead positions.
    if (!piece.tie || index === 0) {
      const sustain = piece.tie ? duration + notes[1].beats * beat : duration * length;
      for (const p of pitches) strike(p, start + elapsed, sustain, volume);
    }
    timers.push(setTimeout(() => onNote(index, pitches, duration * length), elapsed * 1000));
    elapsed += duration;
  }
  timers.push(setTimeout(onEnd, elapsed * 1000));
}
