# Piano

Piano is a cooperative ear training, theory and sight reading game at /games/piano/.
Opening the page starts a room or rejoins the tab’s last room. Use Room to join
another player with their four digits. Progress, retries, fills and the current
gap are shared. Listening, trying keys outside a song and showing key names are local.

## Practice

Level opens a picker. Choosing a level builds a new lesson. One question
is generated for every skill in the level, with new pitches, distractors,
rhythms or examples on replay. Topics follow the publisher’s
[concept list](https://exams.pianoadventures.com/resources/faqs/theory-exams/),
[Level 1 guide](https://pianoadventures.com/piano-books/basic-piano-adventures/level-1/things-to-know/)
and [public demos](https://exams.pianoadventures.com/sample-theory-exam-questions/).
These are independent practice exercises. The full paid exams are not public.

| Level | Faber | Questions | Focus |
| --- | --- | --- | --- |
| 1 | Early 1 | 10 | Keys, both clefs, note and rest values, steps and skips, C five-finger scale, dynamics and listening |
| 2 | Developing 1 | 15 | Sharps and flats, skips by measure, melodic intervals, meter, dotted half, tie vs slur, accent, mp/mf, G five-finger scale, tonic and dominant |
| 3 | Completing 1 | 15 | Bass melody, black keys, octaves, harmonic intervals, transposition, upbeat, expression signs, I and two-note V7, rhythm and articulation by ear |
| 4 | Review 1 | 15 | All six exam sections, including four-bar reading, chord identification, transposition, listening and the public sample formats |
| 5 | Early 2A | 15 | Eighth notes, meter, phrases, crescendo/diminuendo, half and whole steps, ledger lines, major/minor scales and chords, lead sheets, rhythm by ear |

Levels 2–5 add one randomly chosen song after their 15 theory questions.
Level 1 has ten theory questions and no song. Each level has fixed skills.
Levels 1 and 2 show both signs in each dynamic pair. Level 2 compares half
and whole rests and Level 3 includes a quarter rest. Level 3 always plays
a change of articulation before the randomized Level 4 listening question.

Tap a picture to answer. Play below a picture previews it without submitting.
In ear training, Listen plays only the target. Letters, counts, intervals and
time signatures still have labeled buttons. The speaker reads the prompt alone.
It uses individual Sound recordings in `piano/client/src/prompts/` with
device speech as a fallback. The filename is the lowercased question with
each run of punctuation or spaces replaced by a hyphen and outer hyphens
removed. Include a recording for each new wording, key or chord variant.
Listen plays the music. The two controls stop one another. Space with focus
on the page replays the prompt music. Note names start off and are always
hidden when identifying keyboard keys. The keyboard accepts touch, pointer,
or A S D F G H J K L for the first nine white keys.

The server confirms a correct choice or song ending before the short
victory chime plays. Incorrect answers give a visual hint only. Correct it before moving on. The room
shares a first-try score. Each missed skill returns once at the end
with a related example or changed answer positions. The song counts as
missed on its first incorrect Next and returns with its gaps empty. The review also allows hints and corrections, but
does not queue more reviews. Restarting or switching lessons clears the score.
No individual student history is stored.

## Song practice

Check Practice missing-note songs to play a whole set separately, with
immediate corrections and no review round.
Levels 2–3 use two bars at 100 bpm, at most five neighboring white keys, and
one missing final note. Levels 4–5 use four bars at about 130 bpm with two
and three missing notes respectively.
Finish Level 5 in either mode to unlock optional bonus songs with four gaps.
The tunes use traditional and classical
melodies, including the La Mantovana tune for 500-Year-Old Melody. They do not
use the modern book arrangements or recordings. Repertoire reference
[2025 Piano Adventures list](https://exams.pianoadventures.com/wp-content/uploads/2025/03/Piano-Adventures-Exams-Repertoire-List-Primer-to-3B.pdf).

Hear song plays the model, including hidden notes, without showing those keys.
Press a key to replace the selected gap. Tap a gap or its button to edit it.
My version plays entries and leaves unfilled spots silent. Next checks exact
pitches including octave, selecting the first mismatch for another try.

## Implementation

- apps/ws/src/games/piano_theory.js defines the curriculum and its question generators.
  The first example passed to compare is the correct one before shuffling.
  Choice IDs correspond to positions. Render each example as a single
  accessible button and keep the preview control separate.
  The two-note V7 uses scale degrees 4 and 5 as in the publisher's
  [Level 1 material](https://pianoadventures.com/wp-content/uploads/sites/13/2019/11/PA-Level-1-Theory-Answer-Key.pdf#page=31).
- apps/ws/src/games/piano_music.js holds the song bank.
  Durations are in quarter notes. A dotted half is 3 and a dotted whole would be 6.
  Gap distances count back from the ending, which must be 1.
  Add new tunes to repertoire. Level 2 starts song practice with 500-Year-Old Melody.
- piano_sim.js owns the deck, validates commands and publishes the current
  question. Reference pitches and listening style are needed for local playback.
  Scoring is server-side. The deck and explicit answer field stay on the server.
- piano.js uses the common hello, create_room, join_room and get_rooms messages.
  The server broadcasts a new tick only on a change. Empty rooms expire after
  ten minutes. All controls carry round, incremented for each new question.
  Commands are select_level {level, songsOnly}, bonus_songs, restart, pause, resume and
  input with action answer {choice}, slot {slot}, note {slot,pitch}, or next.
- piano/client/src/main.js handles the DOM controls and net.js reconnects.
  valley.js draws the Phaser scene. score.js draws SVG using staff steps and
  audio.js schedules sampled notes and rhythm clicks on the Web Audio clock.
  To test a new symbol, check its printed position, timing and answer together.

For tablet checks, use touch input at 768×930 portrait and 1024×675
landscape to allow for browser controls. Check the grand staff, transposition
examples and harmonic intervals. Also check initial touch audio, repeated
narration, and rotating during a song on iPad Safari.

Use Docker Compose as described in LLM.md. Run the backend tests inside Docker
with `docker compose run --rm games-backend npm test` after building the backend.

## Piano samples

`piano/client/src/kawai.mp3` uses isolated Kawai grand piano keys from the
[Versilian Community Sample Library](https://github.com/sgossner/VCSL/tree/7f9e4b50cf48d03092cbcb8091c77bc67cd81409/Chordophones/Zithers/Grand%20Piano%2C%20Kawai/Sustains)
under [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
The source files are GPiano_sus_*_v2_rr1_Player.wav. The library labels middle C as C3.
The bank stores 23 stereo samples, trimmed to 3 seconds, level matched, faded
at the tail and padded with 250 ms of silence per slot. Keep the MIDI roots
and cent corrections in audio.js in sync with this order. Nearby keys use
a playback-rate change of at most one semitone plus the tuning correction.
Vite bundles the MP3. Playback falls back to oscillators during loading or
if the browser cannot fetch or decode it.
