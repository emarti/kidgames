// One generator per lesson slot. Randomness changes the exercise inside a
// slot, never which skills the lesson covers. All beats are quarter units.
const pick = items => items[Math.floor(Math.random() * items.length)];
const letters = [...'CDEFGAB'];
const abc = [...'ABC'];
const bass = 'G2 A2 B2 C3 D3 E3 F3 G3 A3 B3 C4'.split(' ');
const treble = 'C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5'.split(' ');
const sizes = ['2nd', '3rd', '4th', '5th'];
const event = (pitch, beats = 1) => ({ pitch, beats });
const line = (pitches, beats = 1) => pitches.map(p => event(p, beats));
const from = (pitches, indexes) => indexes.map(i => pitches[i]);

function mix(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const other = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[other]] = [copy[other], copy[i]];
  }
  return copy;
}

function options(answer, pool, count = 4) {
  return mix([answer, ...mix(pool.filter(c => c !== answer)).slice(0, count - 1)]);
}

function quiz(kind, prompt, answer, choices, hint, extra = {}) {
  return { kind, prompt, answer, choices, hint, ...extra };
}

function compare(prompt, pieces, hint, extra = {}) {
  // Keep the right example and distractors together as their order changes.
  const examples = mix(pieces);
  return quiz('compare', prompt, abc[examples.indexOf(pieces[0])], abc.slice(0, pieces.length), hint, { examples, ...extra });
}

function key(missing = false) {
  const name = pick(letters);
  const pitch = name + '4';
  return quiz(missing ? 'missing' : 'key', missing ? 'Which key is missing?' : 'Name the golden key',
    name, options(name, letters), 'C is just left of two black keys. Count up from C.',
    { targets: [pitch], bars: [[event(pitch, 2)]] });
}

function blackKeys(flat = false) {
  const names = flat ? ['D♭', 'E♭', 'G♭', 'A♭', 'B♭'] : ['C♯', 'D♯', 'F♯', 'G♯', 'A♯'];
  const sets = ['012', '013', '014', '023', '024', '034', '123', '124', '134', '234'];
  const set = pick(sets);
  const label = s => [...s].map(i => names[i]).join('  ');
  const targets = [...set].map(i => 'CDFGA'[i] + '#4');
  return quiz('key', 'Name the three gold keys using ' + (flat ? 'flats' : 'sharps'),
    label(set), options(set, sets).map(label),
    flat ? 'Look one key to the right of each flat.' : 'Look one key to the left of each sharp.',
    { targets, bars: [line(targets)] });
}

function read(clef, accidental = '') {
  const pitches = clef === 'bass' ? bass : treble;
  const pool = accidental === '#' ? [...'CDFGA'] : accidental === 'b' ? [...'DEGAB'] : letters;
  const p = pick(pitches.filter(n => pool.includes(n[0])));
  const name = p[0] + accidental;
  const choices = accidental ? mix([name, p[0], p[0] + (accidental === '#' ? 'b' : '#'), pick(pool.filter(n => n !== p[0])) + accidental])
    : options(name, letters);
  const hint = accidental ? 'A sharp raises a note. A flat lowers it.' :
    clef === 'bass' ? 'Bass lines go G, B, D, F, A from the bottom.' : 'Treble spaces spell F, A, C, E from the bottom.';
  return quiz('read', 'What is this note?', name, choices, hint, { clef, bars: [[event(name + p[1], 2)]] });
}

function grand(ledger = false) {
  const a = pick(ledger ? ['A3', 'C4', 'A5'] : treble);
  const b = pick(ledger ? ['E2', 'C4', 'E4'] : bass);
  const pair = a[0] + '  ' + b[0];
  const other = n => pick(letters.filter(c => c !== n[0]));
  return quiz('grand', 'Name the top note, then the bottom note', pair,
    mix([pair, a[0] + '  ' + other(b), other(a) + '  ' + b[0], other(a) + '  ' + other(b)]),
    'Read the treble staff first. Middle C sits between the two staffs.',
    { bars: [[event(a, 4)]], lower: b });
}

function lowest() {
  // Each pattern contains exactly one 0. Vary its bar, the low note and the contour.
  const start = pick([0, 1, 2, 3, 4]);
  const shape = mix([[2, 0, 1], [4, 3, 5], [1, 3, 2], [5, 6, 4]]);
  const altered = pick([1, 2, 3]);
  const bars = shape.map((indices, bar) => {
    const pitches = from(bass.slice(start), indices);
    // Change a higher note only, leaving the requested lowest letter unambiguous.
    if (bar === altered) {
      const i = indices.indexOf(Math.max(...indices));
      const pitch = pitches[i];
      const sign = 'EB'.includes(pitch[0]) ? 'b' : 'CF'.includes(pitch[0]) ? '#' : pick(['#','b']);
      pitches[i] = pitch[0] + sign + pitch[1];
    }
    const long = pick([0, 1, 2]);
    return pitches.map((p, i) => event(p, i === long ? 2 : 1));
  });
  return quiz('low', 'What is the lowest note in all four measures?', bass[start][0], letters,
    'Find the lowest notehead. The bottom line in bass clef is G.',
    { clef: 'bass', bars, meter: '4/4' });
}

function measure(prompt, bars, answer, hint, extra = {}) {
  return quiz('measure', prompt, String(answer + 1), ['1', '2', '3', '4'], hint,
    { bars, numbered: true, meter: '4/4', ...extra });
}

function skips() {
  const patterns = mix([pick([[0, 2, 4, 2], [4, 2, 0, 2], [1, 3, 1, 3]]),
    [0, 1, 2, 3], [4, 2, 1, 3], [1, 3, 3, 1]]);
  const clef = pick(['bass', 'treble']);
  const pitches = (clef === 'bass' ? bass : treble).slice(pick([0, 1, 2, 3]));
  const bars = patterns.map(pattern => line(from(pitches, pattern)));
  return measure('Which measure has only skips?', bars,
    patterns.findIndex(p => Math.abs(p[2] - p[1]) === 2),
    'Each skip jumps over one letter. Check every move inside the measure.', { clef });
}

function interval(mode = 'melodic') {
  const steps = mode === 'step' ? [1, 2] : [1, 2, 3, 4];
  const size = pick(steps);
  const i = pick([0, 1, 2, 3]);
  const clef = mode === 'step' ? 'treble' : pick(['bass', 'treble']);
  const pitches = clef === 'bass' ? bass : treble;
  // Keep the listening pairs diatonic without the ambiguous F–B tritone.
  const start = mode === 'ear' && ['BF','FB'].includes(pitches[i][0] + pitches[i+size][0]) ? 0 : i;
  const pair = mix(from(pitches, [start, start + size]));
  const bars = [line(pair, 2)];
  if (mode === 'step') {
    const example = n => ({ bars: [line(from(pitches, [i, i + n]), 2)] });
    return compare('Which pair shows a ' + (size === 1 ? 'step?' : 'skip?'),
      [example(size), example(3 - size)], 'A skip jumps over one letter. A step goes to the next one.');
  }
  if (mode === 'octave') {
    return compare('Which pair is an octave apart?', [7, 3, 4].map(d =>
      ({ clef, bars: [line(from(pitches,[i,i+d]), 2)] })), 'An octave goes from one letter to the same letter higher up.');
  }
  return quiz(mode === 'ear' ? 'listen' : 'interval', mode === 'ear' ? 'Listen. Which interval do you hear?' : 'Name this interval',
    sizes[size - 1], sizes, 'Count both end notes. An octave goes to the same letter again.',
    { clef, bars: mode === 'ear' ? [line(pair)] : bars });
}

function blocked() {
  const clef = pick(['bass', 'treble']);
  const pitches = clef === 'bass' ? bass : treble;
  const order = mix([0, 1, 2, 3]);
  const bar = order.map(n => {
    const i = pick([0, 1, 2, 3]);
    return event(from(pitches, [i, i + n + 1]));
  });
  const label = arr => from(sizes, arr).join(' · ');
  const [a,b,c,d] = order;
  return quiz('blocked', 'Name the four intervals in order', label(order),
    mix([order, [b,a,c,d], [a,b,d,c], [a,c,b,d]].map(label)),
    'Read each stack from bottom to top. Count lines and spaces, including both notes.', { clef, bars: [bar] });
}

const scales = {
  C: ['C4','D4','E4','F4','G4'], G: ['G4','A4','B4','C5','D5'],
  D: ['D4','E4','F#4','G4','A4'], A: ['A4','B4','C#5','D5','E5'],
};
function five(root, minor = false) {
  const pitches = [...scales[root]];
  if (minor) pitches[2] = { C: 'Eb4', G: 'Bb4', D: 'F4', A: 'C5' }[root];
  return pitches;
}

function transpose(advanced = false) {
  const [a,b] = advanced ? mix(['D','A']) : mix(['C','G']);
  const pattern = pick([[0,2,3,1], [0,1,3,4], [0,2,4,3], [4,3,1,0], [3,1,2,0], [0,0,2,4]]);
  const [i,j,k,l] = pattern;
  const rhythm = pick([[1,1,1,1], [2,1,1,2], [1,2,2,1]]);
  const piece = (root, indexes) => ({ bars: [from(five(root), indexes).map((p,n) => event(p, rhythm[n]))] });
  return compare('Which pattern moves this tune from ' + a + ' to ' + b + '?',
    [piece(b,pattern), piece(b,[i,k,j,l]), piece(b,[i,j,l,k])],
    'Keep the same steps and jumps in the new key.', piece(a,pattern));
}

function fingerScale(root) {
  const descending = pick([true, false]);
  const pitches = five(root);
  const other = five(root === 'C' ? 'G' : 'C');
  const wrong = [...pitches];
  const i = pick([1,2,3]);
  wrong[i] = wrong[i-1];
  const pieces = [pitches, other, wrong].map(notes => ({ bars: [line(descending ? notes.reverse() : notes)] }));
  return compare('Which is the ' + root + ' five-finger scale going ' + (descending ? 'down' : 'up') + '?',
    pieces, 'Move one letter at a time. ' + root + ' is the lowest note.');
}

function degree(dominant) {
  const root = pick(['C', 'G']);
  return quiz('scale', 'Which note is the ' + (dominant ? 'dominant' : 'tonic') + ' in ' + root + '?',
    five(root)[dominant ? 4 : 0][0], mix(five(root).map(p => p[0])),
    'The tonic is the first note. The dominant is the fifth.', { bars: [line(five(root))] });
}

function chord(root) {
  const triads = { G: ['G2','B2','D3'], C: ['C3','E3','G3'], F: ['F3','A3','C4'], D: ['D3','F#3','A3'] };
  const others = mix(Object.keys(triads).filter(n => n !== root)).slice(0, 2);
  return compare('Which is a ' + root + ' chord?', [root, ...others].map(n =>
    ({ clef: 'bass', bars: [[event(triads[n], 4)]] })), 'Read the bottom note of each stack in bass clef.');
}

function harmony(v7) {
  const root = pick(['C', 'G']);
  const pitches = root === 'C' ? bass.slice(3) : bass;
  const pairs = v7 ? [[3,4], [2,3], [0,1]] : [[0,2,4], [1,3,5], [2,4,6]];
  const pieces = pairs.map(indices => ({ clef: 'bass', bars: [[event(from(pitches, indices),4)]] }));
  return compare('Which is the ' + (v7 ? 'two-note V7' : 'tonic chord') + ' in ' + root + '?',
    pieces, 'The tonic chord uses notes 1, 3 and 5. The short V7 uses notes 4 and 5.');
}

function duration(beats, rest = false) {
  const name = ['', 'quarter', 'half', 'dotted half', 'whole'][beats] + (rest ? ' rest' : ' note');
  const pitch = rest ? null : pick(treble.slice(2, 8));
  return quiz('rhythm', beats === 3 ? 'How many quarter notes equal this note?' : 'How many beats in 4/4?',
    String(beats), ['1','2','3','4'], 'It’s a ' + name + '. ' + (beats === 3 ? 'A dot adds half the original length.' : 'Count the clicks.'),
    { bars: [[event(pitch, beats)]] });
}

function restPair(all = false) {
  const beats = all ? mix([1,2,4]).slice(0,2) : [2,4];
  const longer = pick([true, false]);
  beats.sort((a,b) => longer ? b-a : a-b);
  return compare('Which rest is ' + (longer ? 'longer' : 'shorter') + '?',
    beats.map(n => ({ kind: 'rhythm', bars: [[event(null,n)]] })),
    'A whole rest hangs down. A half rest sits on the line. A quarter rest curls.');
}

function tiedCount() {
  const pitch = pick(treble.slice(2,6));
  const beats = mix(pick([[1,1],[1,2],[2,2],[3,1]]));
  return quiz('sum', 'How many beats do the tied notes last?', String(beats[0]+beats[1]),
    ['1','2','3','4'], 'A tie joins both lengths into one sound.',
    { tie: true, bars: [beats.map(n => event(pitch,n))] });
}

function sum(eighths = false) {
  const beats = eighths ? [.5, .5, pick([1,2]), pick([1,2])] : [pick([1,2]), pick([1,2]), 1];
  const bar = beats.map((n, i) => event(i === beats.length - 1 ? null : 'G4', n));
  return quiz('sum', 'How many beats in all, including the rest?', String(beats.reduce((a,b) => a+b)),
    ['2','3','4','5'], 'Count the silence too. A quarter rest lasts one beat.', { bars: [bar] });
}

function meter(eighths = false) {
  const n = pick([2,3,4]);
  const beats = { 2: [[1,1],[2]], 3: [[1,2],[2,1]], 4: [[1,1,2],[3,1]] }[n];
  if (eighths) beats[0].splice(0, 1, .5, .5);
  const bars = beats.map((bar,i) => bar.map((b,j) => event(treble[2+i+j], b)));
  return quiz('meter', 'What is the time signature?', n + '/4', ['2/4','3/4','4/4'],
    'Count quarter-note beats in one measure.' + (eighths ? ' Two eighths make a beat.' : ''), { bars });
}

function upbeat() {
  const n = pick([3,4]);
  const notes = treble.slice(pick([0,1,2,3]));
  const bars = [[event(notes[0])], line(notes.slice(1,n+1)), [event(notes[1], n-1)]];
  return compare('Which picture highlights the upbeat?', [0,1,n+1].map(highlight =>
    ({ bars, meter: n + '/4', highlight })), 'The upbeat leads into beat one of the first full measure.',
    { bars, meter: n + '/4', sharedAudio: true });
}

function curve() {
  const slur = pick([true,false]);
  const [a,b] = mix(treble.slice(2,6));
  const pieces = [
    { style: 'Legato', bars: [line([a,b], 2)] },
    { tie: true, bars: [line([a,a], 2)] },
    { style: 'Staccato', bars: [line([a,b], 2)] },
  ];
  if (!slur) [pieces[0], pieces[1]] = [pieces[1], pieces[0]];
  return compare('Which example has a ' + (slur ? 'slur' : 'tie') + '?', pieces,
    'A tie holds the same pitch. A slur connects different pitches smoothly.');
}

const prompts = {
  p: 'Which marking means soft?', f: 'Which marking means loud?',
  mp: 'Which marking means medium soft?', mf: 'Which marking means medium loud?',
  accent: 'Which note has an accent?', fermata: 'Which note should you hold longer?',
  'rit.': 'Which music slows down?', '8va': 'Which music should you play an octave higher?',
  staccato: 'Which notes should sound short and light?',
};

function symbol(mark) {
  const dynamics = ['p','f','mp','mf'];
  if (dynamics.includes(mark)) {
    const pair = mark.length === 1 ? ['p','f'] : ['mp','mf'];
    return compare(prompts[mark], [mark, pair.find(m => m !== mark)].map(m =>
      ({ mark: m, signOnly: true, bars: [line(['E4','G4'])] })),
      'Piano is soft. Forte is loud. Mezzo means medium.');
  }
  const hint = { accent: 'An accent gives one note extra force.', fermata: 'A fermata stretches a sound.',
    'rit.': 'Ritardando changes the speed little by little.', '8va': 'The 8 above the staff moves you up eight notes.',
    staccato: 'A staccato dot leaves space between sounds.' }[mark];
  const single = mark === 'accent' || mark === 'fermata';
  const notes = single ? [pick(treble.slice(2,6))] : mix(treble.slice(2,6));
  const pool = single ? ['accent','fermata','staccato'] : ['rit.','8va','staccato'];
  return compare(prompts[mark], [mark,...pool.filter(m => m !== mark)].map(m =>
    ({ mark: m, bars: [line(notes)] })), hint);
}

function direction() {
  const up = pick([true,false]);
  const pattern = pick([[0,1,2,4],[1,3,4,5],[0,2,3,5]]);
  const pitches = from(treble, pattern);
  const pieces = [up,!up].map(rising => ({
    arrow: rising ? 'up' : 'down', bars: [line(rising ? pitches : [...pitches].reverse())],
  }));
  return compare('Listen. Which way do the notes go?', pieces,
    'Compare the first sound with the last.', { bars: pieces[0].bars, ear: true });
}

function articulation(level) {
  const notes = treble.slice(pick([2,3,4]));
  const smooth = 'Legato', short = 'Staccato';
  const styles = [[smooth,smooth], [short,short]];
  if (level > 1) styles.push(mix([smooth,short]));
  const pieces = styles.map(pair => ({
    bars: pair.map((style,i) => line(from(notes, i ? [2,1,0] : [0,1,2])).map(n => ({ ...n, style }))),
  }));
  // Always practice a change in touch before the randomized exam question.
  const ordered = level === 3 ? pieces.reverse() : mix(pieces);
  return compare('Listen. Which picture matches the music?', ordered,
    'Legato connects notes. Staccato leaves gaps. Listen to both halves.',
    { bars: ordered[0].bars, ear: true });
}

function rhythmEar(eighths = false) {
  const patterns = eighths ? [[.5,.5,1,2],[1,.5,.5,2],[2,1,.5,.5]] : [[1,1,2],[1,2,1],[2,1,1]];
  const pitch = eighths ? ['E4','G4','B4'] : 'G4';
  const pieces = mix(patterns).map(pattern => ({ bars: [pattern.map(n => event(pitch, n))] }));
  return compare('Listen. Which rhythm do you hear?', pieces, 'Tap the beat. Find the long sound.',
    { bars: pieces[0].bars, ear: true });
}

function hairpin() {
  const index = pick([0,1,2,3]);
  const grow = pick([true,false]);
  const bars = letters.slice(0,4).map(n => line([n+'4',n+'4'], 2));
  return measure('Which measure has a ' + (grow ? 'crescendo' : 'diminuendo') + '?', bars, index,
    'A crescendo opens to the right. A diminuendo gets narrower.', { hairpin: { index, grow } });
}

function distance() {
  const whole = pick([true,false]);
  const wholeSteps = mix([['C4','D4'],['F4','G4'],['F#4','G#4'],['D#4','F4']]);
  const halfSteps = mix([['E4','F4'],['B4','C5'],['D4','D#4'],['F#4','G4']]);
  const [right, wrong] = whole ? [wholeSteps,halfSteps] : [halfSteps,wholeSteps];
  return compare('Which keyboard shows a ' + (whole ? 'whole' : 'half') + ' step?',
    [right[0],wrong[0],wrong[1]].map(keys => ({ keys, bars: [line(keys)] })),
    'A whole step has exactly one key between the two, counting black keys too.');
}

function higher() {
  const sharp = pick([true,false]);
  const n = pick(sharp ? [...'CDFGA'] : [...'DEGAB']);
  const altered = n + (sharp ? '#' : 'b');
  return quiz('interval', 'Which note is higher?', sharp ? altered : n, mix([n, altered]),
    'A sharp raises a note. A flat lowers it.', { bars: [[event(n + '4', 2), event(altered + '4', 2)]] });
}

function quality(minor, triad = false) {
  const [root, other] = mix(Object.keys(scales));
  const pieces = [[root,minor],[root,!minor],[other,minor]].map(([key,m]) => {
    const pitches = five(key,m);
    return { bars: [triad ? [event(from(pitches,[0,2,4]), 4)] : line(pitches)] };
  });
  return compare('Which is the ' + root + (minor ? ' minor' : ' major') + (triad ? ' chord?' : ' five-finger scale?'),
    pieces, 'Find the starting note. The minor third is a half step lower than the major third.');
}

function phrase() {
  const start = pick([0,1,2,3]);
  const count = pick([2,3]);
  const bars = Array.from({ length: count }, (_, i) => line(from(treble.slice(start+i), [0,1,3,2])));
  return quiz('meter', 'How many phrases do the curved lines show?', String(count), ['1','2','3','4'],
    'Each long curve groups one musical thought.', { style: 'Legato', bars });
}

function leadSheet() {
  const [first, second] = mix(Object.keys(scales));
  const minor = pick([true,false]);
  const symbol = (root,m) => root + (m ? 'm' : '');
  const chordBar = (root,m) => [event(from(five(root,m), [0,2,4]),4)];
  const pairs = [[first,second,minor], [first,second,!minor], [second,first,minor]];
  return compare('Which chords match both symbols?', pairs.map(([a,b,m]) =>
    ({ bars: [chordBar(a,!minor),chordBar(b,m)] })),
    'Read both chord names in order. A small m means minor.',
    { symbols: [symbol(first,!minor),symbol(second,minor)] });
}

// Each key is a guaranteed skill. Keep the first few questions approachable
// and make the fourth lesson cumulative across all six Level 1 sections.
const curriculum = [
  {
    whiteKey: () => key(), treble: () => read('treble'), noteValue: () => duration(pick([1,2,4])),
    steps: () => interval('step'), direction, bass: () => read('bass'), rest: () => duration(pick([1,2,4]),true),
    dynamics: () => symbol(pick(['p','f'])), cScale: () => fingerScale('C'), touch: () => articulation(1),
  },
  {
    missingKey: () => key(true), sharp: () => read('treble','#'), flat: () => read('bass','b'),
    melodic: () => interval(), skips, dottedHalf: () => duration(3), restPair: () => restPair(), meter: () => meter(),
    curve, accent: () => symbol('accent'), mezzo: () => symbol(pick(['mp','mf'])),
    gScale: () => fingerScale('G'), tonic: () => degree(false), dominant: () => degree(true), earInterval: () => interval('ear'),
  },
  {
    flats: () => blackKeys(true), lowest, octave: () => interval('octave'), blocked, transpose: () => transpose(),
    sum: () => sum(), upbeat, fermata: () => symbol('fermata'), ritardando: () => symbol('rit.'),
    octaveSign: () => symbol('8va'), cChord: () => chord('C'), tonicChord: () => harmony(false),
    dominantChord: () => harmony(true), earRhythm: () => rhythmEar(), articulation: () => articulation(3),
  },
  {
    skips, sharps: () => blackKeys(), lowest, grand: () => grand(), blocked, transpose: () => transpose(),
    dottedHalf: () => duration(3), sum: tiedCount, curve, staccato: () => symbol('staccato'),
    gChord: () => chord('G'), harmony: () => harmony(pick([true,false])), degree: () => degree(pick([true,false])),
    earInterval: () => interval('ear'), articulation: () => articulation(4),
  },
  {
    meter: () => meter(true), restPair: () => restPair(true), sum: () => sum(true), hairpin, phrase, distance, higher,
    ledger: () => grand(true), blocked, transpose: () => transpose(true),
    minorScale: () => quality(true), majorScale: () => quality(false), triad: () => quality(pick([true,false]), true),
    leadSheet, earRhythm: () => rhythmEar(true),
  },
];

export function theoryLesson(level) {
  return Object.entries(curriculum[level - 1]).map(([skill, make]) => ({ skill, ...make() }));
}

// Keep the missed skill, including the selected sign/key for recognition.
// Prefer a new example. With a fixed illustration, change its position.
export function reviewQuestion(level, previous) {
  const { skill } = previous;
  const make = curriculum[level - 1][skill];
  for (let attempt = 0; attempt < 12; attempt++) {
    const next = { skill, ...make() };
    if (next.prompt !== previous.prompt) continue;
    if (next.answer !== previous.answer || JSON.stringify(next.bars) !== JSON.stringify(previous.bars)) return next;
  }
  const choices = [...previous.choices];
  const i = choices.indexOf(previous.answer);
  const j = (i + 1) % choices.length;
  if (previous.examples) {
    const examples = [...previous.examples];
    [examples[i],examples[j]] = [examples[j],examples[i]];
    return { ...previous, examples, answer: choices[j] };
  }
  [choices[i],choices[j]] = [choices[j],choices[i]];
  return { ...previous, choices };
}
