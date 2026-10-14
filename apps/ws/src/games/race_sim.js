// Race — authoritative side-scrolling kart race simulation.
//
// Position model: every car has `dist`, its total distance from the start line
// (negative on the starting grid). `s = mod(dist, lapLength)` is the position on
// the current lap and `lap = floor(dist / lapLength)` the completed laps.
// `lane` is continuous: 0 (far/top) .. 2 (near/bottom). The road shows three
// painted lanes, but a car can sit anywhere in between.

import { DEFAULT_TRACK_ID, TRACKS, TRACK_IDS, getTrack } from './race_tracks.js';

export const PLAYER_IDS = [1, 2, 3, 4];
export const LANES = 3;
export const COLORS = ['blue', 'red', 'silver', 'gold', 'yellow'];
export const COLOR_HEX = {
  blue: '#3b82f6',
  red: '#ef4444',
  silver: '#c0c7d0',
  gold: '#d4a017',
  yellow: '#facc15',
};
export const CAR_TYPES = {
  // Only slightly different on purpose. accel/top/steer: multipliers;
  // mass: bump weight; push: extra bump strength; kick: how far cones fly.
  civic: { accel: 1.03, top: 1.015, steer: 1.0, mass: 1.0, push: 1.0, kick: 1.0 },
  hotdog: { accel: 1.0, top: 1.0, steer: 1.0, mass: 1.05, push: 1.0, kick: 1.1 },
  bumper: { accel: 1.0, top: 1.0, steer: 1.0, mass: 1.0, push: 1.2, kick: 1.0 },
  semi: { accel: 0.97, top: 0.985, steer: 1.0, mass: 1.15, push: 1.1, kick: 1.4 },
};
export const CAR_TYPE_IDS = Object.keys(CAR_TYPES);
export const ITEM_KINDS = ['solar', 'fire', 'rain'];
export const LAP_OPTIONS = [3, 5, 7];
export const DEFAULT_LAPS = 3;
export const BOT_DIFFICULTIES = ['easy', 'medium'];

// Scales every speed/acceleration (and corner caps) together. 1.65 makes a
// 3-lap race about 60 s; car-type ratios are unchanged.
export const SPEED_SCALE = 1.65;
export const BASE_MAX_SPEED = 520 * SPEED_SCALE; // u/s
export const BASE_ACCEL = 260 * SPEED_SCALE; // u/s^2
export const BRAKE_DECEL = 700 * SPEED_SCALE;
export const COAST_DECEL = 120 * SPEED_SCALE;
export const OVER_SPEED_DECEL = 420 * SPEED_SCALE; // easing down when above the current max
export const CORNER_DECEL = 520 * SPEED_SCALE;
export const CAR_LEN = 120;
export const CRUISE_FRAC = 0.5; // with no gas or brake, cars roll at half speed
export const STEER_SPEED = 4; // lanes per second while Up/Down is held
export const CONE_HIT = 0.4; // lane distance at which a car hits a cone
export const PICKUP_HIT = 0.5; // ... picks up an item / catches a slingshot
export const CAR_WIDTH = 0.6; // lane distance at which two cars touch

export const COUNTDOWN_MS = 3000;
export const FINISH_GRACE_MS = 45000;
export const BUMP_AIR_MS = 200;
export const SLING_HOLD_MS = 400;
export const SLING_BOOST_MS = 1200;
export const SLING_BOOST_MULT = 1.9;
export const SOLAR_MS = 3000;
export const SOLAR_MULT = 1.25;
export const FIRE_MS = 1200;
export const FIRE_MULT = 1.8;
export const RAIN_MS = 3000;
export const RAIN_MULT = 0.6;
export const CATCHUP_MAX = 0.10;
export const BOT_SPEED_MULT = 0.95; // computer cars are a bit slower so kids win
export const CONE_RESPAWN_MS = 6000;
export const ITEM_RESPAWN_MS = 4000;
export const BUMP_COOLDOWN_MS = 300;
export const BUMP_SLOWDOWN = 0.85;

const DEFAULT_CARS = { 1: 'civic', 2: 'hotdog', 3: 'bumper', 4: 'semi' };
const DEFAULT_COLORS = { 1: 'blue', 2: 'red', 3: 'yellow', 4: 'silver' };
// Starting grid: [lane, row]
const GRID = { 1: [0, 0], 2: [2, 0], 3: [1, 1], 4: [0, 2] };
const GRID_ROW_GAP = 170;

function mod(a, n) {
  return ((a % n) + n) % n;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// First occurrence of lap-position `f` strictly after `a`, if it is <= `b`.
function crossing(a, b, f, L) {
  const n = f + L * Math.floor((a - f) / L + 1);
  return n <= b ? n : null;
}

function makeInput() {
  return { gas: false, brake: false, steer: 0, pendingItem: false, seq: 0 };
}

function makePlayer(pid) {
  return {
    id: pid,
    connected: false,
    bot: false,
    botDifficulty: 'easy',
    paused: true,
    color: DEFAULT_COLORS[pid],
    carType: DEFAULT_CARS[pid],
    lane: GRID[pid][0],
    dist: gridDist(pid),
    s: 0,
    lap: 0,
    speed: 0,
    place: pid,
    finished: false,
    finishedAt: 0,
    finishTimeMs: 0,
    heldItem: null,
    solarUntil: 0,
    fireUntil: 0,
    rainUntil: 0,
    airUntil: 0,
    slingUntil: 0,
    slingBoostUntil: 0,
    lastBumpAt: 0,
    lastConeAt: 0,
    lastItemUsed: null,
    lastItemUsedAt: 0,
    input: makeInput(),
    botNextThinkAt: 0,
    botUseItemAt: 0,
    botTargetLane: null,
  };
}

function gridDist(pid) {
  return -60 - GRID[pid][1] * GRID_ROW_GAP;
}

function buildCones(track) {
  const cones = [];
  let id = 1;
  for (const g of track.coneGroups) {
    for (const lane of g.lanes) {
      for (const off of [0, 90]) {
        cones.push({ id: id++, s: g.s + off, lane, knockedAt: 0, knockVx: 0, knockVy: 0, knockSpin: 0 });
      }
    }
  }
  return cones;
}

function shuffled(arr, rand = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildItemSpots(track, rand = Math.random) {
  return track.itemSpots.map((spot) => ({
    s: spot.s,
    lanes: shuffled(ITEM_KINDS, rand).map((kind) => ({ kind, takenAt: 0 })),
  }));
}

export function newGameState(trackId = DEFAULT_TRACK_ID) {
  const track = getTrack(trackId);
  const state = {
    tick: 0,
    paused: true,
    reasonPaused: 'start',
    phase: 'grid',
    trackId: track.id,
    laps: DEFAULT_LAPS,
    countdownEndsAt: 0,
    raceStartedAt: 0,
    firstFinishAt: 0,
    finishOrder: [],
    lastStepAt: 0,
    serverTime: 0,
    cones: buildCones(track),
    itemSpots: buildItemSpots(track),
    players: Object.fromEntries(PLAYER_IDS.map((pid) => [pid, makePlayer(pid)])),
  };
  for (const pid of PLAYER_IDS) updateDerived(state, state.players[pid]);
  return state;
}

export function staticClientState() {
  return {
    tracks: TRACKS,
    trackIds: TRACK_IDS,
    colors: COLORS,
    colorHex: COLOR_HEX,
    carTypes: CAR_TYPE_IDS,
    lapOptions: LAP_OPTIONS,
    lanes: LANES,
    carLen: CAR_LEN,
    timings: {
      countdownMs: COUNTDOWN_MS,
      bumpAirMs: BUMP_AIR_MS,
      slingHoldMs: SLING_HOLD_MS,
      coneRespawnMs: CONE_RESPAWN_MS,
      itemRespawnMs: ITEM_RESPAWN_MS,
    },
  };
}

function track(state) {
  return getTrack(state.trackId);
}

function updateDerived(state, p) {
  const L = track(state).lapLength;
  p.s = mod(p.dist, L);
  p.lap = Math.floor(p.dist / L);
}

function placeOnGrid(state, p) {
  p.lane = GRID[p.id][0];
  p.dist = gridDist(p.id);
  p.speed = 0;
  resetRaceProgress(p);
  updateDerived(state, p);
}

function placeAtStartLine(state, p) {
  // Late join: start line, middle lane.
  p.lane = 1;
  p.dist = -20;
  p.speed = 0;
  resetRaceProgress(p);
  updateDerived(state, p);
}

function resetRaceProgress(p) {
  p.finished = false;
  p.finishedAt = 0;
  p.finishTimeMs = 0;
  p.heldItem = null;
  p.solarUntil = 0;
  p.fireUntil = 0;
  p.rainUntil = 0;
  p.airUntil = 0;
  p.slingUntil = 0;
  p.slingBoostUntil = 0;
  p.lastBumpAt = 0;
  p.lastConeAt = 0;
  p.lastItemUsed = null;
  p.lastItemUsedAt = 0;
  p.input = makeInput();
  p.botNextThinkAt = 0;
  p.botUseItemAt = 0;
  p.botTargetLane = null;
}

function isRacingPhase(state) {
  return state.phase === 'countdown' || state.phase === 'racing';
}

// ---------- connection / lobby ----------

export function setPlayerConnected(state, playerId, connected) {
  const p = state.players[playerId];
  if (!p) return;
  p.connected = Boolean(connected);
  p.bot = false;
  p.paused = true;
  if (connected) {
    if (state.phase === 'grid') placeOnGrid(state, p);
    else placeAtStartLine(state, p);
  } else {
    state.finishOrder = state.finishOrder.filter((id) => id !== playerId);
    p.input = makeInput();
    p.speed = 0;
  }
  updatePauseState(state);
  if (!connected) maybeStartCountdown(state, Date.now());
}

export function claimHumanSlot(state) {
  for (const pid of PLAYER_IDS) {
    if (!state.players[pid].connected) return pid;
  }
  for (const pid of PLAYER_IDS) {
    if (state.players[pid].bot) {
      setPlayerConnected(state, pid, false);
      return pid;
    }
  }
  return null;
}

export function pauseGame(state, playerId) {
  const p = state.players[playerId];
  if (!p || p.bot) return false;
  p.paused = true;
  p.input = makeInput();
  p.speed = 0; // parks
  updatePauseState(state);
  return true;
}

export function resumeGame(state, playerId, now = Date.now()) {
  const p = state.players[playerId];
  if (!p) return false;
  p.paused = false;
  updatePauseState(state);
  maybeStartCountdown(state, now);
  return true;
}

// Any player may skip waiting for everyone: also marks them ready.
export function startNow(state, playerId, now = Date.now()) {
  const p = state.players[playerId];
  if (!p) return false;
  p.paused = false;
  updatePauseState(state);
  if (state.phase !== 'grid') return true;
  beginCountdown(state, now);
  return true;
}

function humans(state) {
  return PLAYER_IDS.map((pid) => state.players[pid]).filter((p) => p.connected && !p.bot);
}

function maybeStartCountdown(state, now) {
  if (state.phase !== 'grid') return;
  const hs = humans(state);
  if (hs.length > 0 && hs.every((p) => !p.paused)) beginCountdown(state, now);
}

function beginCountdown(state, now) {
  state.phase = 'countdown';
  state.countdownEndsAt = now + COUNTDOWN_MS;
}

// "Race Again": back to the grid; everyone gets the setup screen again.
export function restart(state) {
  resetToGrid(state, { repause: true });
}

function resetToGrid(state, { repause }) {
  const t = track(state);
  state.phase = 'grid';
  state.countdownEndsAt = 0;
  state.raceStartedAt = 0;
  state.firstFinishAt = 0;
  state.finishOrder = [];
  state.cones = buildCones(t);
  state.itemSpots = buildItemSpots(t);
  for (const pid of PLAYER_IDS) {
    const p = state.players[pid];
    placeOnGrid(state, p);
    if (repause && p.connected && !p.bot) p.paused = true;
  }
  updatePauseState(state);
  updatePlaces(state);
}

export function selectColor(state, playerId, color) {
  const p = state.players[playerId];
  if (!p || !COLORS.includes(color)) return false;
  p.color = color;
  return true;
}

export function selectCar(state, playerId, carType) {
  const p = state.players[playerId];
  if (!p || !CAR_TYPES[carType]) return false;
  p.carType = carType;
  return true;
}

export function selectTrack(state, trackId) {
  if (state.phase !== 'grid' || !TRACKS[trackId]) return false;
  state.trackId = trackId;
  resetToGrid(state, { repause: false });
  return true;
}

export function setLaps(state, laps) {
  const n = Number(laps);
  if (state.phase !== 'grid' || !LAP_OPTIONS.includes(n)) return false;
  state.laps = n;
  return true;
}

// ---------- bots ----------

export function addBot(state, options = {}) {
  let pid = Number(options.playerId);
  if (!state.players[pid] || state.players[pid].connected) {
    pid = PLAYER_IDS.find((id) => !state.players[id].connected) ?? null;
  }
  if (!pid) return null;
  const p = state.players[pid];
  p.connected = true;
  p.bot = true;
  p.paused = false;
  p.botDifficulty = BOT_DIFFICULTIES.includes(options.difficulty) ? options.difficulty : 'easy';
  if (CAR_TYPES[options.carType]) p.carType = options.carType;
  if (COLORS.includes(options.color)) p.color = options.color;
  if (state.phase === 'grid') placeOnGrid(state, p);
  else placeAtStartLine(state, p);
  updatePauseState(state);
  return pid;
}

export function removeBot(state, playerId = null) {
  const pid = playerId
    ? Number(playerId)
    : [...PLAYER_IDS].reverse().find((id) => state.players[id].bot);
  const p = state.players[pid];
  if (!p?.bot) return false;
  setPlayerConnected(state, pid, false);
  return true;
}

export function configureBot(state, playerId, options = {}) {
  const p = state.players[Number(playerId)];
  if (!p?.bot) return false;
  if (CAR_TYPES[options.carType]) p.carType = options.carType;
  if (COLORS.includes(options.color)) p.color = options.color;
  if (BOT_DIFFICULTIES.includes(options.difficulty)) p.botDifficulty = options.difficulty;
  return true;
}

// ---------- input ----------

export function applyInput(state, playerId, msg = {}) {
  const p = state.players[playerId];
  if (!p || p.bot) return;
  p.input.gas = Boolean(msg.gas);
  p.input.brake = Boolean(msg.brake);
  const steer = Number(msg.steer);
  p.input.steer = steer === -1 || steer === 1 ? steer : 0;
  if (msg.item) p.input.pendingItem = true;
  if (Number.isFinite(Number(msg.seq))) p.input.seq = Number(msg.seq);
}

// ---------- client view ----------

const CLIENT_PLAYER_FIELDS = [
  'id', 'connected', 'bot', 'paused', 'color', 'carType', 'place',
  'finished', 'finishTimeMs', 'heldItem', 'solarUntil', 'fireUntil', 'rainUntil', 'airUntil',
  'slingUntil', 'slingBoostUntil', 'lastBumpAt', 'lastItemUsed', 'lastItemUsedAt',
];

const round1 = (v) => Math.round(v * 10) / 10;

// Compact broadcast state: drops server-only fields and idle cone data.
export function clientState(state) {
  const players = {};
  for (const pid of PLAYER_IDS) {
    const p = state.players[pid];
    if (!p.connected) {
      players[pid] = { id: pid, connected: false };
      continue;
    }
    const out = {};
    for (const f of CLIENT_PLAYER_FIELDS) out[f] = p[f];
    out.dist = round1(p.dist);
    out.speed = round1(p.speed);
    out.lane = Math.round(p.lane * 100) / 100;
    out.lap = p.lap;
    players[pid] = out;
  }
  return {
    tick: state.tick,
    paused: state.paused,
    reasonPaused: state.reasonPaused,
    phase: state.phase,
    trackId: state.trackId,
    laps: state.laps,
    countdownEndsAt: state.countdownEndsAt,
    raceStartedAt: state.raceStartedAt,
    finishOrder: state.finishOrder,
    serverTime: state.serverTime,
    cones: state.cones.map((c) => (c.knockedAt
      ? { id: c.id, s: c.s, lane: c.lane, knockedAt: c.knockedAt, knockVx: c.knockVx, knockVy: c.knockVy, knockSpin: c.knockSpin, hitBy: c.hitBy }
      : { id: c.id, s: c.s, lane: c.lane })),
    itemSpots: state.itemSpots.map((spot) => ({
      s: spot.s,
      lanes: spot.lanes.map((slot) => (slot.takenAt ? { kind: slot.kind, takenAt: slot.takenAt } : { kind: slot.kind })),
    })),
    players,
  };
}

// ---------- step ----------

export function hasRunningPlayers(state) {
  if (state.phase === 'grid') return false;
  return PLAYER_IDS.some((pid) => state.players[pid].connected);
}

export function step(state, now = Date.now()) {
  const dt = state.lastStepAt ? clamp((now - state.lastStepAt) / 1000, 0, 0.1) : 0.05;
  state.lastStepAt = now;
  state.serverTime = now;
  state.tick += 1;

  if (state.phase === 'countdown' && now >= state.countdownEndsAt) {
    state.phase = 'racing';
    state.raceStartedAt = now;
  }

  respawnObjects(state, now);

  if (state.phase === 'racing' || state.phase === 'finished') {
    for (const pid of PLAYER_IDS) {
      const p = state.players[pid];
      if (p.connected && p.bot) runBot(state, p, now);
    }
    const leaderDist = leaderProgress(state);
    for (const pid of PLAYER_IDS) {
      const p = state.players[pid];
      if (!p.connected || p.paused) continue;
      moveCar(state, p, now, dt, leaderDist);
    }
    resolveCarBumps(state, now);
    for (const pid of PLAYER_IDS) updateDerived(state, state.players[pid]);
    if (state.phase === 'racing') checkFinish(state, now);
  }
  updatePlaces(state);
}

function respawnObjects(state, now) {
  for (const c of state.cones) {
    if (c.knockedAt && now - c.knockedAt >= CONE_RESPAWN_MS) {
      c.knockedAt = 0;
      c.knockVx = 0;
      c.knockVy = 0;
      c.knockSpin = 0;
    }
  }
  for (const spot of state.itemSpots) {
    for (const slot of spot.lanes) {
      if (slot.takenAt && now - slot.takenAt >= ITEM_RESPAWN_MS) slot.takenAt = 0;
    }
  }
}

function raceLength(state) {
  return state.laps * track(state).lapLength;
}

function leaderProgress(state) {
  let best = -Infinity;
  const total = raceLength(state);
  for (const pid of PLAYER_IDS) {
    const p = state.players[pid];
    if (!p.connected) continue;
    best = Math.max(best, Math.min(p.dist, total));
  }
  return best;
}

export function maxSpeedFor(state, p, now, leaderDist = p.dist) {
  const type = CAR_TYPES[p.carType] ?? CAR_TYPES.hotdog;
  let max = BASE_MAX_SPEED * type.top;
  if (p.bot) max *= BOT_SPEED_MULT;
  if (now < p.solarUntil) max *= SOLAR_MULT;
  if (now < p.fireUntil) max *= FIRE_MULT;
  if (now < p.slingBoostUntil) max *= SLING_BOOST_MULT;
  if (now < p.rainUntil) max *= RAIN_MULT;
  // Catch-up helps trailing players only; computer cars stay 5% slower.
  if (!p.bot && !p.finished && state.phase === 'racing') {
    const L = track(state).lapLength;
    const gap = Math.max(0, leaderDist - p.dist);
    max *= 1 + CATCHUP_MAX * clamp(gap / (0.25 * L), 0, 1);
  }
  return max;
}

function cornerCapAt(state, s) {
  for (const c of track(state).corners) {
    if (s >= c.s0 && s <= c.s1) return c.speedCap * SPEED_SCALE;
  }
  return null;
}

function moveCar(state, p, now, dt, leaderDist) {
  const type = CAR_TYPES[p.carType] ?? CAR_TYPES.hotdog;
  const t = track(state);
  const L = t.lapLength;
  const canAct = state.phase === 'racing';

  // Slingshot hold -> launch.
  if (p.slingUntil) {
    if (now < p.slingUntil) {
      p.speed = 0;
      return;
    }
    p.slingUntil = 0;
    p.slingBoostUntil = now + SLING_BOOST_MS;
    p.speed = BASE_MAX_SPEED * type.top * SLING_BOOST_MULT;
  }

  const airborne = now < p.airUntil;

  // Steering (held): slide across the road, anywhere between the edges.
  if (!airborne) {
    let move = p.input.steer * STEER_SPEED * type.steer * dt;
    if (p.bot && p.botTargetLane != null) {
      const diff = p.botTargetLane - p.lane;
      move = Math.sign(diff) * Math.min(Math.abs(diff), STEER_SPEED * type.steer * dt);
    }
    p.lane = clamp(p.lane + move, 0, LANES - 1);
  }

  // Items (edge-triggered).
  if (p.input.pendingItem) {
    p.input.pendingItem = false;
    if (canAct && !p.finished && p.heldItem) useItem(state, p, now);
  }

  // Speed.
  const max = maxSpeedFor(state, p, now, leaderDist);
  const fireOn = now < p.fireUntil || now < p.slingBoostUntil;
  const gas = p.input.gas || now < p.fireUntil;
  if (!airborne) {
    if (p.speed > max) {
      p.speed = Math.max(max, p.speed - OVER_SPEED_DECEL * dt);
    } else if (p.input.brake && !fireOn) {
      p.speed = Math.max(0, p.speed - BRAKE_DECEL * dt);
    } else {
      // Gas pulls toward full speed; hands off, the car cruises at half speed.
      const target = gas ? max : max * CRUISE_FRAC;
      if (p.speed < target) p.speed = Math.min(target, p.speed + BASE_ACCEL * type.accel * dt);
      else p.speed = Math.max(target, p.speed - COAST_DECEL * dt);
    }
    const cap = fireOn ? null : cornerCapAt(state, mod(p.dist, L));
    if (cap != null) {
      const typedCap = cap * type.top;
      if (p.speed > typedCap) p.speed = Math.max(typedCap, p.speed - CORNER_DECEL * dt);
    }
  }

  const from = p.dist;
  let to = from + p.speed * dt;

  // Features crossed this tick (in order of position).
  // Bumps: all lanes.
  if (!airborne) {
    for (const b of t.bumps) {
      if (crossing(from, to, b.s, L) != null) {
        p.airUntil = now + BUMP_AIR_MS;
        break;
      }
    }
  }
  const nowAirborne = now < p.airUntil;

  // Cones: same lane, on the ground. Just for fun, no penalty.
  if (!nowAirborne) {
    for (const c of state.cones) {
      if (c.knockedAt || Math.abs(c.lane - p.lane) >= CONE_HIT) continue;
      if (crossing(from, to, c.s, L) == null) continue;
      const kick = type.kick;
      c.knockedAt = now;
      c.knockVx = Math.round((p.speed * 0.9 + 120) * kick);
      c.knockVy = -Math.round((260 + p.speed * 0.35) * kick);
      c.knockSpin = Math.round((8 + Math.random() * 10) * (Math.random() < 0.5 ? -1 : 1));
      c.hitBy = p.id;
      p.lastConeAt = now;
    }
  }

  // Item pickups: first come, one held item at a time.
  if (canAct && !p.finished && !p.heldItem) {
    for (const spot of state.itemSpots) {
      const slot = spot.lanes[Math.round(p.lane)];
      if (!slot || slot.takenAt || Math.abs(Math.round(p.lane) - p.lane) >= PICKUP_HIT) continue;
      if (crossing(from, to, spot.s, L) == null) continue;
      p.heldItem = slot.kind;
      slot.takenAt = now;
      slot.takenBy = p.id;
      break;
    }
  }

  // Slingshots: same lane, on the ground.
  if (!nowAirborne && canAct) {
    for (const sl of t.slingshots) {
      if (!sl.lanes.some((l) => Math.abs(l - p.lane) < PICKUP_HIT)) continue;
      const at = crossing(from, to, sl.s, L);
      if (at == null) continue;
      to = at;
      p.speed = 0;
      p.slingUntil = now + SLING_HOLD_MS;
      break;
    }
  }

  p.dist = to;
}

function useItem(state, p, now) {
  const kind = p.heldItem;
  p.heldItem = null;
  p.lastItemUsed = kind;
  p.lastItemUsedAt = now;
  const type = CAR_TYPES[p.carType] ?? CAR_TYPES.hotdog;
  if (kind === 'solar') {
    p.solarUntil = now + SOLAR_MS;
  } else if (kind === 'fire') {
    p.fireUntil = now + FIRE_MS;
    p.speed = Math.max(p.speed, BASE_MAX_SPEED * type.top * 1.5);
  } else if (kind === 'rain') {
    for (const pid of PLAYER_IDS) {
      const other = state.players[pid];
      if (other === p || !other.connected) continue;
      other.rainUntil = now + RAIN_MS;
    }
  }
}

function resolveCarBumps(state, now) {
  const L = track(state).lapLength;
  const cars = PLAYER_IDS.map((pid) => state.players[pid]).filter((p) => (
    p.connected && !p.paused && !p.slingUntil && now >= p.airUntil
  ));
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) {
      const a = cars[i];
      const b = cars[j];
      if (Math.abs(a.lane - b.lane) >= CAR_WIDTH) continue;
      const d = mod(a.dist - b.dist + L / 2, L) - L / 2; // >0: a ahead of b
      if (Math.abs(d) >= CAR_LEN) continue;
      const front = d >= 0 ? a : b;
      const rear = d >= 0 ? b : a;
      const ft = CAR_TYPES[front.carType] ?? CAR_TYPES.hotdog;
      const rt = CAR_TYPES[rear.carType] ?? CAR_TYPES.hotdog;
      const fw = ft.mass * ft.push;
      const rw = rt.mass * rt.push;
      const overlap = CAR_LEN - Math.abs(d);
      rear.dist -= overlap * (fw / (fw + rw));
      front.dist += overlap * (rw / (fw + rw));
      if (now - rear.lastBumpAt >= BUMP_COOLDOWN_MS) {
        // The heavier/pushier the car in front, the more the rear car slows.
        const slow = clamp(BUMP_SLOWDOWN - 0.05 * (fw / rw - 1), 0.7, 0.92);
        rear.speed *= slow;
        front.speed += 25 * SPEED_SCALE * rt.push;
        rear.lastBumpAt = now;
        front.lastBumpAt = now;
      }
    }
  }
}

function checkFinish(state, now) {
  const total = raceLength(state);
  for (const pid of PLAYER_IDS) {
    const p = state.players[pid];
    if (!p.connected || p.finished || p.dist < total) continue;
    p.finished = true;
    p.finishedAt = now;
    p.finishTimeMs = now - state.raceStartedAt;
    p.heldItem = null;
    state.finishOrder.push(pid);
    if (!state.firstFinishAt) state.firstFinishAt = now;
  }
  const active = PLAYER_IDS.map((pid) => state.players[pid]).filter((p) => p.connected && !p.paused);
  const allDone = active.length > 0 && active.every((p) => p.finished);
  const graceOver = state.firstFinishAt && now - state.firstFinishAt >= FINISH_GRACE_MS;
  if (state.finishOrder.length > 0 && (allDone || graceOver)) {
    state.phase = 'finished';
  }
}

function updatePlaces(state) {
  const cars = PLAYER_IDS.map((pid) => state.players[pid]).filter((p) => p.connected);
  cars.sort((a, b) => {
    const ai = state.finishOrder.indexOf(a.id);
    const bi = state.finishOrder.indexOf(b.id);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return b.dist - a.dist;
  });
  cars.forEach((p, i) => { p.place = i + 1; });
}

function updatePauseState(state) {
  const active = PLAYER_IDS.some((pid) => {
    const p = state.players[pid];
    return p.connected && !p.bot && !p.paused;
  });
  state.paused = !active;
  if (active) state.reasonPaused = null;
  else state.reasonPaused = state.phase === 'grid' ? 'start' : 'paused';
}

// ---------- bots ----------

function runBot(state, p, now) {
  const t = track(state);
  const L = t.lapLength;
  p.input.gas = true;
  p.input.brake = false;
  if (state.phase !== 'racing' || p.finished) {
    if (p.finished) p.input.gas = p.speed < BASE_MAX_SPEED * 0.5;
    return;
  }

  const s = mod(p.dist, L);
  // Brake for corners a little ahead.
  for (const c of t.corners) {
    const ahead = mod(c.s0 - s, L);
    if ((ahead < 260 * SPEED_SCALE || (s >= c.s0 && s <= c.s1)) && p.speed > (c.speedCap + 30) * SPEED_SCALE) {
      p.input.gas = false;
      p.input.brake = true;
    }
  }

  // Use items after a short think.
  if (p.heldItem) {
    if (!p.botUseItemAt) p.botUseItemAt = now + 500 + Math.random() * 1500;
    if (now >= p.botUseItemAt) {
      const leading = p.place === 1;
      if (p.heldItem !== 'rain' || !leading || now - p.botUseItemAt > 6000) {
        p.input.pendingItem = true;
        p.botUseItemAt = 0;
      }
    }
  }

  if (now < p.botNextThinkAt) return;
  p.botNextThinkAt = now + (p.botDifficulty === 'medium' ? 220 : 380) + Math.random() * 200;

  // Lane choice: avoid cones; seek an item if empty-handed.
  const look = 650 * SPEED_SCALE;
  const laneScore = (lane) => {
    let score = 0;
    for (const c of state.cones) {
      if (c.knockedAt || Math.abs(c.lane - lane) >= CONE_HIT + 0.2) continue;
      const ahead = mod(c.s - s, L);
      if (ahead > 0 && ahead < look) score -= 3;
    }
    if (!p.heldItem) {
      for (const spot of state.itemSpots) {
        const ahead = mod(spot.s - s, L);
        if (ahead > 0 && ahead < look * 1.3 && !spot.lanes[lane]?.takenAt) score += 2;
      }
    }
    for (const sl of t.slingshots) {
      const ahead = mod(sl.s - s, L);
      if (ahead > 0 && ahead < look && sl.lanes.includes(lane)) score += 1;
    }
    if (lane !== Math.round(p.lane)) score -= 0.5; // mild preference to stay put
    return score;
  };
  const here = Math.round(p.botTargetLane ?? p.lane);
  let best = here;
  let bestScore = laneScore(here);
  for (const lane of [here - 1, here + 1]) {
    if (lane < 0 || lane >= LANES) continue;
    const sc = laneScore(lane);
    if (sc > bestScore) {
      best = lane;
      bestScore = sc;
    }
  }
  p.botTargetLane = best;
}
