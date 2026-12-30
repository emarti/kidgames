import { reviewQuestion } from './piano_theory.js';
import { bonusSongs, lesson, validPitch } from './piano_music.js';

export function newGameState() {
  const state = { players: {}, tick: 0, round: 0, paused: false, reasonPaused: null };
  start(state, 1, false);
  return state;
}

function start(s, level, songsOnly, bonus = false) {
  s.level = level;
  s.songsOnly = level > 1 && songsOnly;
  s.bonus = bonus;
  s.deck = bonus ? bonusSongs() : lesson(level, s.songsOnly);
  s.index = 0;
  s.review = false;
  s.missed = [];
  s.lessonTotal = s.deck.length;
  resetQuestion(s);
}

function resetQuestion(s) {
  s.round++;
  s.feedback = null;
  s.choice = null;
  s.fills = (s.deck[s.index]?.holes ?? []).map(() => null);
  s.slot = 0;
}

export function clientState({ deck, ...s }) {
  const current = deck[s.index];
  let question = null;
  if (current) {
    const { answer, hint, ...visible } = current;
    question = visible;
    if (s.feedback === 'retry') question.hint = hint;
  }
  return { ...s, question, total: deck.length };
}

// Round guards against two players pressing Next together.
export function act(s, msg) {
  if (msg.round !== s.round) return false;
  if (msg.type === 'select_level') {
    if (!Number.isInteger(msg.level) || msg.level < 1 || msg.level > 5) return false;
    start(s, msg.level, msg.songsOnly === true);
    return true;
  }
  if (msg.type === 'bonus_songs') {
    if (s.level !== 5 || s.index !== s.deck.length || s.bonus || s.paused) return false;
    start(s, 5, true, true);
    return true;
  }
  if (msg.type === 'restart') {
    start(s, s.level, s.songsOnly, s.bonus);
    return true;
  }
  if (msg.type === 'pause' || msg.type === 'resume') {
    s.paused = msg.type === 'pause';
    s.reasonPaused = s.paused ? 'paused' : null;
    return true;
  }
  const q = s.deck[s.index];
  if (!q || s.paused || msg.type !== 'input') return false;
  if (msg.action === 'next') {
    if (q.holes) {
      const line = q.bars.flat();
      const wrong = q.holes.findIndex((n, i) => line[n].pitch !== s.fills[i]);
      if (wrong >= 0) {
        if (!s.songsOnly && !s.review && !s.missed.includes(s.index)) s.missed.push(s.index);
        s.feedback = 'retry';
        s.slot = wrong;
        return true;
      }
    } else if (s.feedback !== 'right') return false;
    s.index++;
    // Revisit each missed skill once. Corrections in this pass
    // stay on the same question and cannot extend the queue.
    if (s.index === s.deck.length && !s.review && s.missed.length) {
      s.deck = s.missed.map(index => {
        const missed = s.deck[index];
        return missed.holes ? missed : reviewQuestion(s.level, missed);
      });
      s.index = 0;
      s.review = true;
    }
    resetQuestion(s);
    return true;
  }
  if (q.holes) {
    if (msg.action === 'slot' && Number.isInteger(msg.slot) && msg.slot >= 0 && msg.slot < s.fills.length) {
      s.slot = msg.slot;
    } else if (msg.action === 'note' && validPitch(msg.pitch) && msg.slot === s.slot) {
      s.fills[s.slot] = msg.pitch;
      const empty = s.fills.indexOf(null);
      if (empty !== -1) s.slot = empty;
    } else return false;
    s.feedback = null;
    return true;
  }
  if (s.feedback === 'right' || msg.action !== 'answer' || !q.choices.includes(msg.choice)) return false;
  if (!s.review && s.choice === null && msg.choice !== q.answer) s.missed.push(s.index);
  s.choice = msg.choice;
  s.feedback = s.choice === q.answer ? 'right' : 'retry';
  return true;
}
