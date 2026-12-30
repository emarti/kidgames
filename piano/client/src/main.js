import '@fontsource/nunito/latin-800.css';
import '@fontsource/nunito/latin-900.css';
import './style.css';
import './valley.js';
import * as audio from './audio.js';
import { score, diagram } from './score.js';
import { connect } from './net.js';

const $ = id => document.getElementById(id);
const topics = {
  song: 'Finish the song', meter: 'Rhythm & phrasing', key: 'Keyboard', missing: 'Keyboard',
  interval: 'Intervals', low: 'Note reading', rhythm: 'Rhythm', compare: 'Read the music',
  listen: 'Ear training', blocked: 'Harmonic intervals', scale: 'Five-finger scales',
  symbol: 'Musical signs', measure: 'Measure finder', read: 'Note reading', grand: 'Grand staff', sum: 'Rhythm',
};
const lessons = ['First steps', 'Reading music', 'Chords & expression', 'Level 1 exam practice', 'Introducing Level 2A'];
const songLabels = ['','First endings','More endings','Two missing notes','Three missing notes'];
let state, playing, keys = new Map();
const send = connect(receive, (message, error) => {
  if (error) $('error').textContent = message;
  else {
    $('connection').hidden = !message;
    $('connection').textContent = message;
    if (message) stop();
  }
});
const command = (type, data) => send(type, { round: state.round, ...data });
const input = (action, data) => command('input', { action, ...data });
function button(parent, text, action, className = '') {
  const b = document.createElement('button');
  b.textContent = text;
  b.className = className;
  b.onclick = action;
  parent.append(b);
  return b;
}

// Vite resolves the URLs at build time. Fetch only the current question.
const recordings = import.meta.glob('./prompts/*.mp3', { eager: true, import: 'default' });
function recording(prompt) {
  const name = prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return recordings['./prompts/' + name + '.mp3'];
}
const canSpeak = Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
let narration;
function finishReading() {
  narration = null;
  $('read').classList.remove('playing');
  $('read').setAttribute('aria-label', 'Read question aloud');
}

$('read').onclick = () => {
  const wasReading = Boolean(narration);
  stop();
  if (wasReading) return;
  $('speechError').hidden = true;
  $('read').classList.add('playing');
  $('read').setAttribute('aria-label', 'Stop reading');
  const prompt = state.question.prompt;
  const url = recording(prompt);
  if (!url) return speak(prompt);
  const clip = new Audio(url);
  narration = clip;
  clip.onended = () => { if (narration === clip) finishReading(); };
  clip.play().catch(() => {
    if (narration === clip) speak(prompt);
  });
};

function speak(prompt) {
  if (!canSpeak) {
    $('speechError').hidden = false;
    finishReading();
    return;
  }
  const text = prompt.replaceAll('4/4', 'four four').replace('V7', 'five seven').replace(/\bA\b/g, 'Ay');
  const request = new SpeechSynthesisUtterance(text);
  request.lang = 'en-US';
  request.rate = .98;
  narration = request;
  request.onend = request.onerror = event => {
    if (request !== narration) return;
    if (event.type === 'error') $('speechError').hidden = false;
    finishReading();
  };
  window.speechSynthesis.speak(request);
}

function stop() {
  if (narration) {
    const current = narration;
    finishReading();
    if (current instanceof HTMLAudioElement) current.pause();
    else window.speechSynthesis.cancel();
  }
  audio.stop();
  if (playing) {
    $('music').classList.remove('listening');
    playing.textContent = playing.dataset.label;
    playing.classList.remove('playing');
    if (playing.dataset.description) playing.setAttribute('aria-label', playing.dataset.description);
    playing = null;
  }
  document.querySelectorAll('.lit,.sounding').forEach(el => el.classList.remove('lit', 'sounding'));
}

function flash(pitch, seconds) {
  if (pitch?.includes('b')) pitch = 'CDFGA'['DEGAB'.indexOf(pitch[0])] + '#' + pitch.at(-1);
  const key = keys.get(pitch);
  if (!key || key.classList.contains('missing')) return;
  clearTimeout(key.timer);
  key.classList.add('lit');
  key.timer = setTimeout(() => key.classList.remove('lit'), seconds * 1000);
}

function listen(parent, text, piece, area = $('music')) {
  const b = button(parent, '▶  ' + text, () => {
    const cancel = playing === b;
    stop();
    if (cancel) return;
    const music = typeof piece === 'function' ? piece() : piece;
    playing = b;
    $('music').classList.add('listening');
    b.textContent = '■  Stop';
    b.classList.add('playing');
    if (b.dataset.description) b.setAttribute('aria-label', 'Stop example');
    audio.play(music, (index, pitches, seconds) => {
      if (music.kind === 'listen' || music.ear) return;
      area.querySelector('.sounding')?.classList.remove('sounding');
      area.querySelector('[data-index="' + index + '"]')?.classList.add('sounding');
      // The reference performance should never light up a missing key.
      if (!music.holes?.includes(index) && !music.targets) {
        for (const pitch of [pitches].flat()) flash(pitch, seconds);
      }

    }, stop);
  }, 'play');
  b.dataset.label = b.textContent;
  return b;
}

function press(pitch) {
  if (state.paused || keys.get(pitch)?.disabled) return;
  if (playing || narration) stop();
  audio.strike(pitch);
  flash(pitch, .32);
  if (state.question?.holes) input('note', { pitch, slot: state.slot });
}

function keyboard(q) {
  keys = new Map();
  $('keys').replaceChildren();
  const bass = q?.clef === 'bass' || q?.examples?.[0].clef === 'bass';
  const base = bass ? 2 : 4;
  // A single octave gives early songs bigger touch targets. Keep enough
  // range for every note in the phrase, even when the high note is hidden.
  const songTop = q?.holes ? Math.max(...q.bars.flat().map(({ pitch }) =>
    7 * (Number(pitch.at(-1)) - 4) + 'CDEFGAB'.indexOf(pitch[0]))) : 0;
  // Shift to F4–F5 for the high beginner phrase instead of shrinking the keys.
  const first = q?.holes && q.bars.length === 2 && songTop > 7 ? 3 : 0;
  // Use broad touch targets when the exercise fits one octave.
  const pitches = [q, ...(q?.examples ?? [])].flatMap(piece =>
    piece?.bars?.flat().flatMap(n => n.pitch ?? []) ?? []);
  const fitsOctave = !bass && !q?.lower && !q?.examples?.some(p => p.mark === '8va') &&
    pitches.every(p => p.endsWith('4') || p === 'C5');
  const count = q?.holes ? (songTop - first <= 7 ? 8 : 12) : fitsOctave ? 8 : 15;
  $('keys').style.setProperty('--count', count);
  function add(pitch, i, black) {
    const target = q?.targets?.includes(pitch);
    const b = button($('keys'), black ? '♯' : pitch[0], e => {
      if (!e.detail) press(pitch);
    }, black ? 'black' : 'white');
    keys.set(pitch, b);
    b.style.setProperty('--i', i);
    b.setAttribute('aria-label', q?.targets ? 'Key ' + keys.size : pitch);
    b.onpointerdown = e => { if (e.button === 0) press(pitch); };
    if (q?.targets && !target) b.textContent = '';
    if (target) {
      b.classList.add(q.kind === 'missing' ? 'missing' : 'target');
      b.textContent = q.kind === 'missing' ? '?' : '★';
      b.disabled = q.kind === 'missing';
    }
  }
  for (let i = 0; i < count; i++) {
    const name = 'CDEFGAB'[(first + i) % 7];
    const octave = base + Math.floor((first + i) / 7);
    add(name + octave, i, false);
    if (!'EB'.includes(name) && i < count - 1) add(name + '#' + octave, i + 1, true);
  }
  $('names').disabled = Boolean(q?.targets);
  $('names').parentElement.hidden = Boolean(q?.targets);
  $('keys').classList.toggle('unnamed', !$('names').checked || Boolean(q?.targets));
  $('caption').textContent = q?.holes ? 'Tap a key to fill the selected spot' :
    q?.targets ? 'Listen and look at the keys' : 'Try the keys';
}

function answerButton(parent, choice, label = '') {
  const b = button(parent, label, () => {
    stop();
    // Safari needs the tap to unlock audio before the server confirms the answer.
    audio.unlock();
    input('answer', { choice });
  });
  b.dataset.choice = choice;
  return b;
}

function drawScore(q) {
  const area = $('music');
  area.replaceChildren();
  if (q.examples) {
    if (q.symbols) {
      const model = document.createElement('div');
      model.className = 'symbols';
      model.textContent = q.symbols.join('  |  ');
      area.append(model);
    } else if (q.bars && !q.ear && !q.sharedAudio) {
      const model = document.createElement('div');
      model.className = 'model';
      area.append(model);
      score(model, q, state);
      listen(model, 'Tune', q, model);
    }
    const examples = document.createElement('div');
    examples.className = 'examples';
    area.append(examples);
    examples.setAttribute('role', 'group');
    examples.setAttribute('aria-label', 'Choose a picture');
    for (const [i, piece] of q.examples.entries()) {
      const sample = document.createElement('div');
      examples.append(sample);
      const tile = answerButton(sample, q.choices[i]);
      tile.className = 'tile';
      const description = piece.arrow || (piece.signOnly && piece.mark) ||
        (piece.keys ? 'Keyboard' : 'Music') + ' ' + (i+1);
      tile.setAttribute('aria-label', description);
      if (piece.arrow || piece.signOnly || piece.keys) diagram(tile, piece);
      else score(tile, piece, state);
      if (!q.ear && !q.sharedAudio) {
        const play = listen(sample, 'Play', piece, sample);
        play.dataset.description = 'Play example ' + (i+1);
        play.setAttribute('aria-label', play.dataset.description);
      }
    }
  } else if (q.kind === 'listen' || q.soundOnly) {
    const wave = document.createElement('div');
    wave.className = 'wave';
    for (const height of [23,46,75,51,97,67,32,64,82,46,19,45,73,96,53,75,44,28]) {
      const bar = document.createElement('i');
      bar.style.height = height + '%';
      wave.append(bar);
    }
    area.append(wave);
  } else if (q.targets) {
    area.innerHTML = '<div class="keyHint">' + (q.kind === 'missing' ? '?' : '★') + '</div>';
  } else {
    score(area, q, state, slot => input('slot', { slot }));
  }
}

function myTune() {
  const q = state.question;
  let index = 0;
  return { ...q, bars: q.bars.map(bar => bar.map(note => {
    const slot = q.holes.indexOf(index++);
    return slot < 0 ? note : { ...note, pitch: state.fills[slot] };
  })) };
}

function newQuestion(q) {
  stop();
  keyboard(q);
  for (const id of ['music','controls','answers','feedback']) $(id).replaceChildren();
  $('paper').dataset.kind = q?.kind ?? 'finish';
  $('paper').dataset.skill = q?.skill ?? '';
  $('paper').classList.toggle('short-song', Boolean(q?.holes && q.bars.length === 2));
  $('category').textContent = (state.review && q ? 'Review · ' : '') +
    (q?.title || (q?.ear && 'Ear training') || topics[q?.kind] || 'Level ' + state.level);
  $('read').hidden = !q || (!canSpeak && !recording(q.prompt));
  $('speechError').hidden = true;
  $('steps').setAttribute('aria-label', state.review ? 'Review progress' : 'Lesson progress');
  $('actions').classList.toggle('wide', Boolean(q?.choices?.some(c => c.length > 5)));
  $('actions').classList.toggle('letters', q?.choices?.length === 7);
  $('prompt').textContent = q?.prompt || 'Beautifully played!';
  $('next').hidden = !q;
  if (!q) {
    $('music').textContent = '★ ★ ★';
    if (!state.songsOnly) {
      const count = state.missed.length;
      $('feedback').className = 'right';
      $('feedback').textContent = (state.lessonTotal - count) + ' of ' + state.lessonTotal + ' right on the first try' +
        (count ? ' · ' + count + ' reviewed' : '!');
    }
    button($('answers'), 'Play again', () => command('restart'));
    if (state.level === 5 && !state.bonus) {
      button($('answers'), 'Bonus songs', () => command('bonus_songs'), 'play');
    }
    if (state.level < 5) button($('answers'), 'Level ' + (state.level + 1), () =>
      command('select_level', { level: state.level + 1, songsOnly: state.songsOnly }), 'play');
    return;
  }
  drawScore(q);
  if (!q.examples || q.ear || q.sharedAudio) listen(q.examples ? $('answers') : $('controls'), q.holes ? 'Hear song' : 'Listen', q);
  if (q.holes) {
    listen($('controls'), 'My version', myTune).id = 'mine';
    q.holes.forEach((_, slot) => button($('answers'), '?', () => input('slot', { slot })));
  } else if (!q.examples) {
    for (const choice of q.choices) {
      answerButton($('answers'), choice, choice.replaceAll('#', '♯').replace(/^([A-G])b$/, '$1♭'));
    }
  }
}

function receive(next, room, joined) {
  const previous = state;
  const fresh = joined || state?.round !== next.round;
  state = next;
  if (joined) {
    $('rooms').close();
    $('level').disabled = $('room').disabled = $('pause').disabled = false;
  }
  const players = Object.values(state.players).filter(p => p.connected).length;
  $('room').querySelector('span').textContent = 'Room ' + room + (players > 1 ? ' · ' + players : '');
  $('share').textContent = 'Share code ' + room + ' or join another room.';
  if (state.paused) {
    stop();
    $('levels').close();
    $('rooms').close();
    if (!$('paused').open) $('paused').showModal();
  } else $('paused').close();

  const q = state.question;
  if (fresh) {
    $('level').textContent = state.bonus ? 'Bonus  ▾' : 'Level ' + state.level + '  ▾';
    const total = q ? state.total : state.lessonTotal;
    const index = q ? state.index : total;
    $('count').textContent = (state.review && q ? 'Review ' : '') + Math.min(index + 1, total) + ' / ' + total;
    $('steps').replaceChildren();
    for (let i = 0; i < total; i++) {
      const step = document.createElement('i');
      if (i < index) step.className = !state.review && state.missed.includes(i) ? 'missed' : 'done';
      if (i === index) step.className = 'now';
      $('steps').append(step);
    }
    newQuestion(q);
  }
  // A checked song advances immediately, sometimes to the first review slot.
  const completedSong = fresh && previous?.question?.holes &&
    (state.index > 0 || (state.review && !previous.review));
  const correctAnswer = state.feedback === 'right' && previous?.feedback !== 'right';
  if (!joined && (completedSong || correctAnswer)) {
    audio.celebrate();
    window.dispatchEvent(new Event('piano-win'));
  }
  if (!q) return;
  const right = state.feedback === 'right';
  $('feedback').className = state.feedback ?? '';
  $('feedback').textContent = right ? '✓  Well done!' : q.hint || '';
  const last = state.index + 1 === state.total;
  const reviewNext = last && !state.review && state.missed.length > 0;
  $('next').firstChild.textContent = reviewNext ? 'Review ' : last ? 'Finish ' : 'Next ';
  $('next').disabled = q.holes ? state.fills.includes(null) : !right;
  if (q.holes) {
    if (state.feedback === 'retry') {
      const expected = q.bars.flat()[q.holes[state.slot]].pitch;
      const actual = state.fills[state.slot];
      if (actual?.[0] === expected[0] && actual.at(-1) !== expected.at(-1)) {
        $('feedback').textContent = 'Try the other ' + expected[0] + ' key.';
      }
    }
    if (!fresh && (previous.slot !== state.slot || previous.fills.join() !== state.fills.join())) {
      if (playing || narration) stop();
      drawScore(q);
    }
    $('mine').disabled = !state.fills.some(Boolean);
    [...$('answers').children].forEach((b, i) => {
      b.textContent = state.fills[i]?.replace('#', '♯') || '?';
      b.className = state.slot === i ? 'selected' : '';
      b.setAttribute('aria-label', 'Edit note ' + (i + 1) + ', ' + b.textContent);
    });
  } else {
    for (const b of $('paper').querySelectorAll('[data-choice]')) {
      b.disabled = right;
      const selected = state.choice === b.dataset.choice;
      b.classList.toggle('right', selected && right);
      b.classList.toggle('retry', selected && !right);
      b.setAttribute('aria-pressed', String(selected));
    }
  }
}

$('names').onchange = () => $('keys').classList.toggle('unnamed', !$('names').checked);
$('next').onclick = () => {
  if (state.question?.holes) {
    stop();
    audio.unlock();
  }
  input('next');
};
function updateLevels() {
  const songs = $('songs').checked;
  [...$('list').children].forEach((b, i) => {
    b.hidden = !i && songs;
    b.textContent = (i+1) + '   ' + (songs ? songLabels : lessons)[i];
    if (!songs) {
      const tag = document.createElement('small');
      tag.textContent = 'Faber ' + (i === 4 ? '2A' : '1') + ' · ' + (i ? '15 questions + 1 song' : '10 questions');
      b.append(tag);
    }
  });
}
$('songs').onchange = updateLevels;
$('level').onclick = () => {
  stop();
  $('songs').checked = state.songsOnly;
  updateLevels();
  $('levels').showModal();
};
lessons.forEach((name, i) => button($('list'), (i + 1) + '   ' + name, () => {
  $('levels').close();
  command('select_level', { level: i + 1, songsOnly: $('songs').checked });
}));
$('pause').onclick = () => command('pause');
$('paused').oncancel = e => { e.preventDefault(); command('resume'); };
$('resume').onclick = () => command('resume');
$('restart').onclick = () => { command('resume'); command('restart'); };
$('room').onclick = () => { stop(); $('error').textContent = $('code').value = ''; $('rooms').showModal(); };
$('rooms').querySelector('form').onsubmit = e => {
  e.preventDefault();
  send('join_room', { roomId: $('code').value });
};
$('new').onclick = () => send('create_room');
document.querySelectorAll('.close').forEach(b => b.onclick = () => b.closest('dialog').close());
window.matchMedia('(max-width: 679px)').addEventListener('change', () => {
  if (state?.question?.bars?.length === 4) drawScore(state.question);
});
document.addEventListener('keydown', e => {
  if (!state || e.repeat || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (e.code === 'Space' && e.target === document.body) {
    e.preventDefault();
    if (state.question) $('paper').querySelector('#controls .play, #answers .play, .model .play')?.click();
  }
  const i = 'asdfghjkl'.indexOf(e.key.toLowerCase());
  if (i >= 0) {
    const key = [...keys].filter(([p]) => !p.includes('#'))[i];
    if (key) press(key[0]);
  }
});
