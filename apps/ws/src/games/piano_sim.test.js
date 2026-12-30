import test from 'node:test';
import assert from 'node:assert/strict';
import { act, newGameState, clientState } from './piano_sim.js';
import { createPianoHost } from './piano.js';
import { theoryLesson, reviewQuestion } from './piano_theory.js';
import { lesson, validPitch } from './piano_music.js';

test('all lessons and song practice can be completed, with retries and simultaneous Next', () => {
  const s = newGameState();
  const input = (action, fields) => act(s, { type: 'input', round: s.round, action, ...fields });
  for (const level of [1, 2, 3, 4, 5]) {
    for (const songsOnly of [false, true]) {
      assert.ok(act(s, { type: 'select_level', level, songsOnly, round: s.round }));
      assert.equal(s.songsOnly, songsOnly && level > 1);
      if (!s.songsOnly) assert.equal(s.deck.length, level === 1 ? 10 : 16);
      const songCount = s.deck.filter(q => q.holes).length;
      assert.equal(songCount, s.songsOnly ? s.deck.length : level === 1 ? 0 : 1);
      for (const q of s.deck) {
        const round = s.round;
        const visible = clientState(s);
        assert.equal(visible.deck, undefined);
        assert.equal(visible.question.answer, undefined);
        if (q.holes) {
          assert.equal(q.holes.length, [0, 0, 1, 1, 2, 3][level]);
          assert.equal(q.bars.length, level <= 3 ? 2 : 4);
          for (const bar of q.bars) {
            assert.equal(bar.reduce((sum, n) => sum + n.beats, 0), 4);
            assert.ok(bar.every(n => validPitch(n.pitch)));
          }
          const notes = q.bars.flat();
          assert.equal(q.holes.at(-1), notes.length - 1);
          assert.equal(input('note', { slot: 0, pitch: 'E#4' }), false);
          for (const slot of q.holes.keys()) {
            assert.ok(input('note', { slot, pitch: slot ? notes[q.holes[slot]].pitch : 'C6' }));
          }
          input('next');
          assert.equal(s.round, round);
          assert.equal(s.slot, 0);
          assert.ok(input('note', { slot: 0, pitch: notes[q.holes[0]].pitch }));
        } else {
          assert.equal(s.songsOnly, false);
          assert.ok(q.choices.includes(q.answer));
          assert.equal(input('next'), false);
          assert.ok(input('answer', { choice: q.choices.find(c => c !== q.answer) }));
          assert.ok(clientState(s).question.hint);
          assert.ok(input('answer', { choice: q.answer }));
          assert.equal(s.feedback, 'right');
        }
        assert.ok(input('next'));
        assert.equal(act(s, { type: 'input', action: 'next', round }), false);
      }
      if (!s.songsOnly) {
        assert.ok(s.review);
        assert.equal(s.missed.length, s.lessonTotal);
        for (const q of s.deck) {
          if (q.holes) {
            const notes = q.bars.flat();
            q.holes.forEach((index, slot) => assert.ok(input('note', { slot, pitch: notes[index].pitch })));
          } else assert.ok(input('answer', { choice: q.answer }));
          assert.ok(input('next'));
        }
      }
      assert.equal(clientState(s).question, null);
    }
  }
});

test('beginner songs fit five neighboring white keys with one missing ending', () => {
  for (const level of [2, 3]) {
    for (const q of lesson(level, true)) {
      const notes = q.bars.flat();
      const positions = notes.map(n => 'C4 D4 E4 F4 G4 A4 B4 C5 D5'.split(' ').indexOf(n.pitch));
      assert.ok(Math.min(...positions) >= 0);
      assert.ok(Math.max(...positions) - Math.min(...positions) < 5);
      assert.ok(notes.every(n => [1, 2, 4].includes(n.beats)));
      assert.deepEqual(q.holes, [notes.length - 1]);
    }
  }
});

test('song sets move up a level, with four gaps optional after level 5', () => {
  assert.deepEqual(lesson(1).filter(q => q.holes || q.kind === 'missing'), []);
  const firstSongs = [2, 3, 4, 5].map(level => lesson(level, true)[0].title);
  assert.deepEqual(firstSongs, ['500-Year-Old Melody', 'Twinkle, Twinkle, Little Star', 'Ode to Joy', 'Jingle Bells']);
  const s = newGameState();
  const send = (type, data) => act(s, { type, round: s.round, ...data });
  assert.equal(send('bonus_songs'), false);
  send('select_level', { level: 5, songsOnly: true });
  assert.equal(send('bonus_songs'), false);
  function finishSongs(count) {
    for (const q of s.deck) {
      assert.equal(q.holes.length, count);
      for (const [slot, index] of q.holes.entries()) {
        assert.ok(send('input', { action: 'note', slot, pitch: q.bars.flat()[index].pitch }));
      }
      assert.ok(send('input', { action: 'next' }));
    }
    assert.equal(clientState(s).question, null);
  }
  finishSongs(3);
  assert.ok(send('bonus_songs'));
  assert.equal(clientState(s).question.title, 'New World Symphony');
  send('restart');
  assert.equal(s.bonus, true);
  finishSongs(4);
  assert.equal(send('bonus_songs'), false);
  send('select_level', { level: 1 });
  assert.equal(s.bonus, false);
});

test('rhythm and meter match playback, including rests', () => {
  for (let i = 0; i < 30; i++) {
    for (const level of [1, 2, 3, 4, 5]) {
      for (const q of lesson(level)) {
        if (q.kind === 'rhythm') assert.equal(q.bars[0][0].beats, Number(q.answer));
        if (q.skill === 'meter') {
          const [n, d] = q.answer.split('/').map(Number);
          for (const bar of q.bars) assert.equal(bar.reduce((s, e) => s + e.beats, 0), n * 4 / d);
        }
      }
    }
  }
});

test('rooms share progress, enforce capacity, pause, and rejoin', () => {
  const host = createPianoHost();
  const clients = Array.from({ length: 5 }, () => {
    const ws = { readyState: 1, OPEN: 1, send(data) { this.last = JSON.parse(data); } };
    host.onConnect(ws);
    return ws;
  });
  const [a, b, , , fifth] = clients;
  host.handleMessage(a, { type: 'create_room' });
  const join = { type: 'join_room', roomId: a.room };
  assert.match(a.room, /^\d{4}$/);
  for (const ws of clients.slice(1)) host.handleMessage(ws, join);
  assert.equal(fifth.last.type, 'error');
  const select = { type: 'select_level', level: 5, songsOnly: true, round: 1 };
  host.handleMessage(a, select);
  assert.equal(b.last.state.level, 5);
  host.handleMessage(b, { type: 'pause', round: 2 });
  const note = { type: 'input', action: 'note', slot: 0, pitch: 'E4', round: 2 };
  host.handleMessage(a, note);
  assert.equal(b.last.state.fills[0], null);
  host.handleMessage(b, { type: 'resume', round: 2 });
  host.handleMessage(a, note);
  host.onClose(b);
  host.handleMessage(fifth, join);
  assert.equal(fifth.last.state.fills[0], 'E4');
  assert.equal(fifth.playerId, 2);
});

test('misses are counted once, reviewed once and cleared on restart', () => {
  const s = newGameState();
  const send = (action, choice) => act(s, { type: 'input', round: s.round, action, choice });
  const deck = s.deck;
  const complete = (q, missed) => {
    assert.equal(clientState(s).question.hint, undefined);
    if (missed) {
      for (let i = 0; i < 3; i++) assert.ok(send('answer', q.choices.find(c => c !== q.answer)));
      assert.ok(clientState(s).question.hint);
    }
    assert.ok(send('answer', q.answer));
    assert.ok(send('next'));
  };
  deck.forEach((q, i) => complete(q, i === 1 || i === 9));
  assert.deepEqual(s.missed, [1,9]);
  assert.equal(s.lessonTotal, 10);
  assert.equal(clientState(s).total, 2);
  assert.deepEqual(s.deck.map(q => q.skill), ['treble','touch']);
  assert.notDeepEqual(s.deck[0], deck[1]);
  assert.notDeepEqual(s.deck[1], deck[9]);
  s.deck.forEach(q => complete(q, true));
  assert.deepEqual(s.missed, [1,9]);
  assert.equal(clientState(s).question, null);
  act(s, { type: 'restart', round: s.round });
  assert.deepEqual(s.missed, []);
  assert.equal(s.review, false);
  s.deck.forEach(q => complete(q, false));
  assert.equal(clientState(s).question, null);
  assert.equal(s.review, false);
});

test('each lesson covers its slots with varied examples and unambiguous choices', () => {
  const required = [
    'whiteKey treble noteValue steps direction bass rest dynamics cScale touch',
    'missingKey sharp flat melodic skips dottedHalf restPair meter curve accent mezzo gScale tonic dominant earInterval',
    'flats lowest octave blocked transpose sum upbeat fermata ritardando octaveSign cChord tonicChord dominantChord earRhythm articulation',
    'skips sharps lowest grand blocked transpose dottedHalf sum curve staccato gChord harmony degree earInterval articulation',
    'meter restPair sum hairpin phrase distance higher ledger blocked transpose minorScale majorScale triad leadSheet earRhythm',
  ];
  for (const [i, skills] of required.entries()) {
    const variants = new Map(skills.split(' ').map(skill => [skill, new Set()]));
    for (let n = 0; n < 80; n++) {
      const deck = theoryLesson(i+1);
      assert.deepEqual(deck.map(q => q.skill).sort(), [...variants.keys()].sort());
      for (const q of deck) {
        assert.equal(new Set(q.choices).size, q.choices.length);
        assert.ok(q.choices.includes(q.answer));
        assert.ok(q.prompt && q.hint);
        variants.get(q.skill).add(JSON.stringify([q.bars,q.examples,q.mark,q.answer]));
        if (q.skill === 'lowest') {
          assert.equal(q.clef, 'bass');
          assert.equal(q.bars.length, 4);
          const pitches = 'G2 A2 B2 C3 D3 E3 F3 G3 A3 B3 C4'.split(' ');
          const bottom = Math.min(...q.bars.flat().map(n => pitches.indexOf(n.pitch.replace(/[b#]/, ''))));
          assert.equal(q.answer, pitches[bottom][0]);
        }
        if (q.skill === 'skips') {
          const position = p => 7 * Number(p.at(-1)) + 'CDEFGAB'.indexOf(p[0]);
          q.bars.forEach((bar,j) => assert.equal(bar.every((n,k) =>
            !k || Math.abs(position(n.pitch) - position(bar[k-1].pitch)) === 2), j+1 === Number(q.answer)));
        }
        if (q.skill === 'curve') {
          const right = q.examples[q.choices.indexOf(q.answer)];
          assert.equal(!!right.tie, q.prompt.includes('tie'));
          for (const ex of q.examples) assert.equal(!!ex.tie, ex.bars[0][0].pitch === ex.bars[0][1].pitch);
        }
        if (q.skill === 'articulation') {
          const styles = new Set(q.bars.flat().map(n => n.style));
          if (i === 2) assert.equal(styles.size, 2);
        }
        if (q.skill === 'sum') assert.equal(q.bars.flat().reduce((a,n) => a+n.beats,0), Number(q.answer));
        if (q.ear) assert.deepEqual(q.bars, q.examples[q.choices.indexOf(q.answer)].bars);
      }
    }
    for (const [skill, set] of variants) assert.ok(set.size > 1, skill);
  }
});

test('visual answers cover each sign, rest and articulation and match the music', () => {
  for (let i = 0; i < 50; i++) {
    const levels = [1,2,3,4,5].map(theoryLesson);
    const get = (level, skill) => levels[level-1].find(q => q.skill === skill);
    const correct = q => q.examples[q.choices.indexOf(q.answer)];
    assert.deepEqual(new Set([get(1,'dynamics'),get(2,'mezzo')].flatMap(q => q.examples.map(p => p.mark))),
      new Set(['p','f','mp','mf']));
    const rests = [get(3,'sum').bars[0].at(-1), ...get(2,'restPair').examples.map(p => p.bars[0][0])];
    assert.ok(rests.every(n => !n.pitch));
    assert.deepEqual(new Set(rests.map(n => n.beats)), new Set([1,2,4]));
    assert.ok(get(4,'sum').tie);
    assert.ok(get(3,'dominantChord').examples.every(p => p.bars[0][0].pitch.length === 2));
    assert.equal(correct(get(3,'upbeat')).highlight, 0);
    assert.equal(get(5,'leadSheet').symbols.length, 2);
    for (const [j,level] of levels.entries()) {
      for (const q of level) {
        const retry = reviewQuestion(j+1,q);
        assert.equal(q.skill, retry.skill);
        assert.notDeepEqual(q, retry);
        assert.ok(retry.choices.includes(retry.answer));
        if (q.examples) {
          assert.equal(q.examples.length,q.choices.length);
          assert.equal(new Set(q.examples.map(p => JSON.stringify(p))).size,q.examples.length);
          if (q.ear) assert.deepEqual(correct(retry).bars,retry.bars);
        } else assert.ok(q.choices.every(c => !/[A-Za-z]{3,}/.test(c)),q.skill);
      }
    }
  }
});

test('only the final question is a song from Level 2, with one review per missed ending', () => {
  for (const level of [2,3,4,5]) {
    const s = newGameState();
    act(s, { type: 'select_level', round: s.round, level });
    assert.equal(s.deck.length,16);
    assert.ok(s.deck.slice(0,15).every(q => !q.holes));
    const ending = s.deck.at(-1);
    assert.equal(ending.holes.length, Math.max(1,level-2));
    const input = (action, data) => act(s, { type: 'input', action, round: s.round, ...data });
    for (const q of s.deck.slice(0,15)) {
      input('answer', { choice: q.answer });
      input('next');
    }
    for (let i = 0; i < 2; i++) {
      if (!i) ending.holes.forEach((_,slot) => input('note', { slot, pitch: 'C6' }));
      input('next');
      assert.equal(s.feedback,'retry');
      assert.deepEqual(s.missed,[15]);
    }
    ending.holes.forEach((index,slot) => {
      assert.ok(input('slot', { slot }));
      assert.ok(input('note', { slot, pitch: ending.bars.flat()[index].pitch }));
    });
    input('next');
    assert.equal(s.review,true);
    assert.deepEqual(s.deck,[ending]);
    assert.deepEqual(s.fills,ending.holes.map(() => null));
  }
});
