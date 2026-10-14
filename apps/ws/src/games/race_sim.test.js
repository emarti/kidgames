import test from 'node:test';
import assert from 'node:assert/strict';
import * as Sim from './race_sim.js';
import { TRACKS } from './race_tracks.js';

const T0 = 1_000_000;

// Room with player 1 connected, racing on a stripped-down copy of the track
// state (no cones/items/features unless a test adds them).
function racingState({ players = [1], trackId = 'daytona' } = {}) {
  const state = Sim.newGameState(trackId);
  for (const pid of players) Sim.setPlayerConnected(state, pid, true);
  for (const pid of players) Sim.resumeGame(state, pid, T0);
  assert.equal(state.phase, 'countdown');
  state.lastStepAt = T0;
  Sim.step(state, T0 + Sim.COUNTDOWN_MS);
  assert.equal(state.phase, 'racing');
  state.cones = [];
  state.itemSpots = [];
  return state;
}

// Steps the sim in 50ms ticks from state.lastStepAt for `ms`.
function run(state, ms) {
  let now = state.lastStepAt;
  const end = now + ms;
  while (now < end) {
    now += 50;
    Sim.step(state, now);
  }
  return now;
}

function noFeatures(state) {
  // Mutates the shared TRACKS object for one test; callers restore it.
  const t = TRACKS[state.trackId];
  const saved = { bumps: t.bumps, slingshots: t.slingshots, corners: t.corners };
  t.bumps = [];
  t.slingshots = [];
  t.corners = [];
  return () => Object.assign(t, saved);
}

test('countdown waits for all humans to be ready; start_now skips the wait', () => {
  const state = Sim.newGameState();
  Sim.setPlayerConnected(state, 1, true);
  Sim.setPlayerConnected(state, 2, true);
  Sim.resumeGame(state, 1, T0);
  assert.equal(state.phase, 'grid');
  Sim.resumeGame(state, 2, T0);
  assert.equal(state.phase, 'countdown');

  const other = Sim.newGameState();
  Sim.setPlayerConnected(other, 1, true);
  Sim.setPlayerConnected(other, 2, true);
  Sim.startNow(other, 2, T0);
  assert.equal(other.phase, 'countdown');
  assert.equal(other.players[2].paused, false);
});

test('cars do not move on the grid or during the countdown', () => {
  const state = Sim.newGameState();
  Sim.setPlayerConnected(state, 1, true);
  Sim.resumeGame(state, 1, T0);
  Sim.applyInput(state, 1, { gas: true });
  const start = state.players[1].dist;
  state.lastStepAt = T0;
  run(state, 2000);
  assert.equal(state.players[1].dist, start);
});

test('gas accelerates up to max speed; brake stops; laps wrap', () => {
  const state = racingState();
  const restore = noFeatures(state);
  try {
    const p = state.players[1];
    Sim.applyInput(state, 1, { gas: true });
    run(state, 4000);
    assert.ok(p.speed > Sim.BASE_MAX_SPEED * 0.95, `speed ${p.speed}`);
    assert.ok(p.speed <= Sim.BASE_MAX_SPEED * 1.12 + 1e-6);

    const L = TRACKS[state.trackId].lapLength;
    p.dist = L - 10;
    run(state, 100);
    assert.equal(p.lap, 1);
    assert.ok(p.s < 100);

    Sim.applyInput(state, 1, { brake: true });
    run(state, 2000);
    assert.equal(p.speed, 0);
  } finally {
    restore();
  }
});

test('finishing sets place, and the race ends when every active car is done', () => {
  const state = racingState({ players: [1, 2] });
  const restore = noFeatures(state);
  try {
    const L = TRACKS[state.trackId].lapLength;
    const total = state.laps * L;
    state.players[1].dist = total - 5;
    state.players[1].speed = 400;
    state.players[2].dist = total - 2000;
    state.players[2].speed = 400;
    run(state, 100);
    assert.equal(state.players[1].finished, true);
    assert.deepEqual(state.finishOrder, [1]);
    assert.equal(state.players[1].place, 1);
    assert.equal(state.players[2].place, 2);
    assert.equal(state.phase, 'racing');

    state.players[2].dist = total - 5;
    run(state, 100);
    assert.deepEqual(state.finishOrder, [1, 2]);
    assert.equal(state.phase, 'finished');

    Sim.restart(state);
    assert.equal(state.phase, 'grid');
    assert.equal(state.players[1].dist < 0, true);
    assert.equal(state.players[1].paused, true);
  } finally {
    restore();
  }
});

test('a paused car parks and keeps its position; it is ignored for the finish', () => {
  const state = racingState({ players: [1, 2] });
  const restore = noFeatures(state);
  try {
    const p2 = state.players[2];
    p2.dist = 3000;
    p2.speed = 400;
    Sim.pauseGame(state, 2);
    run(state, 1000);
    assert.equal(p2.speed, 0);
    assert.equal(p2.dist, 3000);

    const total = state.laps * TRACKS[state.trackId].lapLength;
    state.players[1].dist = total - 5;
    state.players[1].speed = 400;
    run(state, 100);
    assert.equal(state.phase, 'finished');
  } finally {
    restore();
  }
});

test('a late joiner appears at the start line and can race', () => {
  const state = racingState();
  Sim.setPlayerConnected(state, 2, true);
  const p2 = state.players[2];
  assert.equal(p2.lane, 1);
  assert.ok(p2.dist <= 0 && p2.dist > -100);
  Sim.resumeGame(state, 2, state.lastStepAt);
  assert.equal(state.phase, 'racing');
  Sim.applyInput(state, 2, { gas: true });
  run(state, 500);
  assert.ok(p2.speed > 0);
});

test('steering is continuous while held and stops at the road edge', () => {
  const state = racingState();
  const p = state.players[1];
  p.lane = 1;
  Sim.applyInput(state, 1, { steer: -1 });
  run(state, 100);
  assert.ok(p.lane < 1 && p.lane > 0, `between lanes: ${p.lane}`);
  Sim.applyInput(state, 1, { steer: 0 });
  const held = p.lane;
  run(state, 300);
  assert.equal(p.lane, held, 'stays put between lanes when released');
  Sim.applyInput(state, 1, { steer: -1 });
  run(state, 1000);
  assert.equal(p.lane, 0);
});

test('hands off, a car cruises at half speed; gas goes faster; brake slows', () => {
  const state = racingState();
  const restore = noFeatures(state);
  try {
    const p = state.players[1];
    const max = Sim.maxSpeedFor(state, p, state.lastStepAt);
    run(state, 4000);
    assert.ok(Math.abs(p.speed - max * Sim.CRUISE_FRAC) < 1, `cruise ${p.speed}`);
    Sim.applyInput(state, 1, { gas: true });
    run(state, 3000);
    assert.ok(p.speed > max * 0.9);
    Sim.applyInput(state, 1, { brake: true });
    run(state, 1000);
    assert.equal(p.speed, 0);
  } finally {
    restore();
  }
});

test('a car between lanes slips past cones in both lanes', () => {
  const state = racingState();
  const restore = noFeatures(state);
  try {
    const p = state.players[1];
    p.lane = 0.5; p.dist = 1000; p.speed = 300;
    state.cones = [
      { id: 1, s: 1040, lane: 0, knockedAt: 0, knockVx: 0, knockVy: 0, knockSpin: 0 },
      { id: 2, s: 1040, lane: 1, knockedAt: 0, knockVx: 0, knockVy: 0, knockSpin: 0 },
    ];
    run(state, 500);
    assert.ok(p.dist > 1040);
    assert.ok(state.cones.every((c) => !c.knockedAt));
  } finally {
    restore();
  }
});

test('hitting a cone knocks it flying with no slowdown; it respawns', () => {
  const state = racingState();
  const restore = noFeatures(state);
  try {
    const p = state.players[1];
    p.lane = 1;
    p.dist = 1000;
    p.speed = 400;
    state.cones = [{ id: 1, s: 1010, lane: 1, knockedAt: 0, knockVx: 0, knockVy: 0, knockSpin: 0 }];
    Sim.applyInput(state, 1, { gas: true });
    const hitAt = run(state, 50);
    assert.equal(state.cones[0].knockedAt, hitAt);
    assert.ok(state.cones[0].knockVx > 0);
    assert.ok(p.speed >= 400);
    run(state, Sim.CONE_RESPAWN_MS + 100);
    assert.equal(state.cones[0].knockedAt, 0);
  } finally {
    restore();
  }
});

test('cones in another lane are untouched', () => {
  const state = racingState();
  const restore = noFeatures(state);
  try {
    const p = state.players[1];
    p.lane = 0;
    p.dist = 1000;
    p.speed = 400;
    state.cones = [{ id: 1, s: 1010, lane: 1, knockedAt: 0, knockVx: 0, knockVy: 0, knockSpin: 0 }];
    run(state, 50);
    assert.equal(state.cones[0].knockedAt, 0);
  } finally {
    restore();
  }
});

test('bumps launch the car for 0.2s and airborne cars skip cones', () => {
  const state = racingState();
  const t = TRACKS[state.trackId];
  const restore = noFeatures(state);
  try {
    t.bumps = [{ s: 1005 }];
    const p = state.players[1];
    p.lane = 1;
    p.dist = 1000;
    p.speed = 400;
    state.cones = [{ id: 1, s: 1040, lane: 1, knockedAt: 0, knockVx: 0, knockVy: 0, knockSpin: 0 }];
    const at = run(state, 50);
    assert.equal(p.airUntil, at + Sim.BUMP_AIR_MS);
    run(state, 400);
    assert.ok(p.dist > 1040, 'car passed the cone');
    assert.equal(state.cones[0].knockedAt, 0, 'cone jumped over');
  } finally {
    restore();
  }
});

test('slingshot holds the car, then launches it fast', () => {
  const state = racingState();
  const t = TRACKS[state.trackId];
  const restore = noFeatures(state);
  try {
    t.slingshots = [{ s: 1010, lanes: [1] }];
    const p = state.players[1];
    p.lane = 1;
    p.dist = 1000;
    p.speed = 400;
    Sim.applyInput(state, 1, { gas: true });
    run(state, 50);
    assert.equal(p.dist, 1010);
    assert.ok(p.slingUntil > 0);
    run(state, 200);
    assert.equal(p.speed, 0);
    run(state, Sim.SLING_HOLD_MS);
    assert.ok(p.speed > Sim.BASE_MAX_SPEED * 1.5, `speed ${p.speed}`);
  } finally {
    restore();
  }
});

test('items: first come, one held at a time, respawn after 4s', () => {
  const state = racingState({ players: [1, 2] });
  const restore = noFeatures(state);
  try {
    state.itemSpots = [{ s: 1010, lanes: [{ kind: 'solar', takenAt: 0 }, { kind: 'fire', takenAt: 0 }, { kind: 'rain', takenAt: 0 }] }];
    const [p1, p2] = [state.players[1], state.players[2]];
    p1.lane = 1; p1.dist = 1000; p1.speed = 300;
    p2.lane = 1; p2.dist = 800; p2.speed = 300;
    run(state, 50);
    assert.equal(p1.heldItem, 'fire');
    run(state, 800);
    assert.equal(p2.heldItem, null, 'second car finds the slot empty');

    run(state, Sim.ITEM_RESPAWN_MS);
    assert.equal(state.itemSpots[0].lanes[1].takenAt, 0);
  } finally {
    restore();
  }
});

test('solar and fire speed up the user; rain slows everyone else', () => {
  const state = racingState({ players: [1, 2] });
  const restore = noFeatures(state);
  try {
    const [p1, p2] = [state.players[1], state.players[2]];
    p1.dist = 1000; p2.dist = 1000; p2.lane = 2; p1.lane = 0;
    const now = state.lastStepAt;
    const base1 = Sim.maxSpeedFor(state, p1, now);

    p1.heldItem = 'solar';
    Sim.applyInput(state, 1, { item: true });
    run(state, 50);
    assert.ok(Sim.maxSpeedFor(state, p1, state.lastStepAt) > base1 * 1.2);

    p1.heldItem = 'fire';
    Sim.applyInput(state, 1, { item: true });
    run(state, 50);
    assert.ok(p1.speed >= Sim.BASE_MAX_SPEED * 1.4);

    p1.heldItem = 'rain';
    Sim.applyInput(state, 1, { item: true });
    run(state, 50);
    assert.ok(p2.rainUntil > state.lastStepAt);
    assert.equal(p1.rainUntil, 0);
    const base2 = Sim.BASE_MAX_SPEED * Sim.CAR_TYPES[p2.carType].top;
    assert.ok(Sim.maxSpeedFor(state, p2, state.lastStepAt) < base2 * 0.7);
  } finally {
    restore();
  }
});

test('cars in the same lane bump apart; the rear car slows', () => {
  const state = racingState({ players: [1, 2] });
  const restore = noFeatures(state);
  try {
    const [p1, p2] = [state.players[1], state.players[2]];
    p1.lane = 1; p2.lane = 1;
    p1.dist = 2000; p1.speed = 300;
    p2.dist = 1950; p2.speed = 500;
    Sim.applyInput(state, 2, { gas: true });
    run(state, 50);
    const gap = p1.dist - p2.dist;
    assert.ok(gap >= Sim.CAR_LEN - 1e-6, `gap ${gap}`);
    assert.ok(p2.speed < 500);
  } finally {
    restore();
  }
});

test('trailing cars get a small catch-up bonus', () => {
  const state = racingState({ players: [1, 2] });
  const [p1, p2] = [state.players[1], state.players[2]];
  p1.carType = 'hotdog'; p2.carType = 'hotdog';
  p1.dist = 10000; p2.dist = 1000;
  const now = state.lastStepAt;
  const leader = Sim.maxSpeedFor(state, p1, now, 10000);
  const trailer = Sim.maxSpeedFor(state, p2, now, 10000);
  assert.ok(trailer > leader);
  assert.ok(trailer <= leader * (1 + Sim.CATCHUP_MAX) + 1e-6);
});

test('bots fill empty slots, drive, and humans can replace them', () => {
  const state = Sim.newGameState();
  Sim.setPlayerConnected(state, 1, true);
  const bot = Sim.addBot(state, {});
  assert.equal(bot, 2);
  Sim.resumeGame(state, 1, T0);
  assert.equal(state.phase, 'countdown', 'bots count as ready');
  state.lastStepAt = T0;
  run(state, Sim.COUNTDOWN_MS + 3000);
  assert.ok(state.players[2].dist > 500);

  Sim.addBot(state, {});
  Sim.addBot(state, {});
  assert.equal(Sim.claimHumanSlot(state), 2);
  assert.equal(state.players[2].bot, false);
});

test('track and lap settings only change on the grid', () => {
  const state = Sim.newGameState();
  Sim.setPlayerConnected(state, 1, true);
  assert.equal(Sim.setLaps(state, 3), true);
  assert.equal(Sim.setLaps(state, 4), false);
  assert.equal(Sim.selectTrack(state, 'monaco'), true);
  assert.equal(state.trackId, 'monaco');
  Sim.resumeGame(state, 1, T0);
  assert.equal(Sim.selectTrack(state, 'daytona'), false);
  assert.equal(Sim.setLaps(state, 7), false);
});

test('tracks have sane features inside the lap', () => {
  for (const t of Object.values(TRACKS)) {
    const inLap = (s) => s >= 0 && s < t.lapLength;
    assert.ok(t.itemSpots.length >= 2 && t.itemSpots.length <= 3, t.id);
    for (const f of [...t.itemSpots, ...t.bumps, ...t.slingshots, ...t.coneGroups]) assert.ok(inLap(f.s), `${t.id} ${f.s}`);
    for (const z of [...t.tunnels, ...t.corners]) assert.ok(z.s0 < z.s1, t.id);
    assert.ok(t.tunnels.length >= 1, t.id);
  }
});

test('client state is compact and omits server-only fields', () => {
  const state = racingState({ players: [1] });
  state.cones = [{ id: 1, s: 10, lane: 0, knockedAt: 0, knockVx: 0, knockVy: 0, knockSpin: 0 }];
  const view = Sim.clientState(state);
  assert.equal(view.players[1].input, undefined);
  assert.equal(view.players[1].botNextThinkAt, undefined);
  assert.deepEqual(view.players[2], { id: 2, connected: false });
  assert.deepEqual(view.cones[0], { id: 1, s: 10, lane: 0 });
  assert.equal(typeof view.players[1].dist, 'number');
});
