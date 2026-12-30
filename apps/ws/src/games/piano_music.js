import { theoryLesson } from './piano_theory.js';

// Short reductions of traditional and classical themes. A token is
// pitch[:quarter beats]. Gap positions count backwards from the last note.
function tune(title, score, gaps = [1]) {
  const bars = score.split('|').map(bar => bar.trim().split(/ +/).map(token => {
    const [pitch, length = '1'] = token.split(':');
    return { pitch, beats: Number(length) };
  }));
  const size = bars.flat().length;
  return { title, bars, gaps: gaps.map(n => size - n) };
}

const old = tune('500-Year-Old Melody',
  'A4 B4 C5 D5 | E5 E5 F5 E5 | D5 D5 C5 B4 | A4:4', [9, 5, 3, 1]);
const star = tune('Twinkle, Twinkle, Little Star',
  'C4 C4 G4 G4 | A4 A4 G4:2 | F4 F4 E4 E4 | D4 D4 C4:2', [11, 8, 4, 1]);
const row = tune('Lightly Row',
  'G4 E4 E4:2 | F4 D4 D4:2 | C4 D4 E4 F4 | G4 G4 G4:2', [10, 7, 5, 1]);
const joy = tune('Ode to Joy',
  'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4 C4 C4:2', [12, 7, 4, 1]);
const bells = tune('Jingle Bells',
  'E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:0.5 | E4:4', [9, 6, 4, 1]);
const world = tune('New World Symphony',
  'E4:1.5 G4:0.5 G4:2 | E4:1.5 D4:0.5 C4:2 | D4:1.5 E4:0.5 G4:1.5 E4:0.5 | D4:4', [9, 6, 4, 1]);
const brother = tune('Frère Jacques',
  'C4 D4 E4 C4 | C4 D4 E4 C4 | E4 F4 G4:2 | E4 F4 G4:2', [11, 7, 4, 1]);

// Short phrases use at most five nearby white keys. Keep the final note
// as the only gap, including when the phrase ends with a long note.
function twoBars(piece, start) {
  const bars = piece.bars.slice(start, start + 2);
  return { title: piece.title, bars, gaps: [bars.flat().length - 1] };
}

export const repertoire = [
  [], // Level 1 has only theory and listening questions.
  [
    twoBars(old, 2),
    tune('Hot Cross Buns', 'E4 D4 C4:2 | E4 D4 C4:2'),
    tune('Mary Had a Little Lamb', 'E4 D4 C4 D4 | E4 E4 E4:2'),
  ],
  [twoBars(star, 2), twoBars(row, 0), twoBars(brother, 0), twoBars(joy, 2)],
  [joy, old, star],
  [bells, joy, brother, old],
];

export function bonusSongs() {
  return [world, bells, old, joy].map(t => song(4, t));
}

function song(count, { title, bars, gaps }) {
  return {
    kind: 'song', title, bars, meter: '4/4', holes: gaps.slice(-count),
    prompt: count === 1 ? 'Find the last note' : 'Find the ' + count + ' missing notes',
    hint: 'Listen for the marked spot. Try a key higher or lower.',
  };
}

export const validPitch = pitch => typeof pitch === 'string' && /^(?:[A-G]|[ACDFG]#)[45]$|^C6$/.test(pitch);

export function lesson(level, songsOnly = false) {
  if (level > 1) {
    const songs = repertoire[level - 1].map(t => song(Math.max(1, level - 2), t));
    if (songsOnly) return songs;
    return [...theoryLesson(level), songs[Math.floor(Math.random() * songs.length)]];
  }
  return theoryLesson(level);
}
