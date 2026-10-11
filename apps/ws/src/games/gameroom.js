/**
 * gameroom.js — Multi-game board game room host.
 *
 * Supports multiple game types via delegated sim modules. Only the game
 * selected for the room is active at a time.
 *
 * Currently implemented sim: go
 * Planned: checkers, chess, morris, cchk, foxgeese, hex, reversi
 */

import * as GoSim from './go_sim.js';
import { suggestMove as goHintSuggest } from './go_hint.js';
import * as MorrisSim from './morris_sim.js';
import * as FoxGeeseSim from './foxgeese_sim.js';
import * as PiratesBulgarsSim from './piratesbulgars_sim.js';
import * as HexSim from './hex_sim.js';
import * as CheckersSim from './checkers_sim.js';
import * as ChessSim from './chess_sim.js';
import * as CchkSim from './cchk_sim.js';
import { Worker } from 'worker_threads';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const _dir = dirname(fileURLToPath(import.meta.url));
const WORKER_SCRIPT = join(_dir, 'mcts_worker.js');

// Run a synchronous MCTS hint in a Worker thread so the main event loop
// (comet ticks, snake ticks, etc.) is never blocked during the search.
function mctsInWorker(hintModuleRelPath, state) {
  return new Promise((resolve, reject) => {
    const moduleUrl = new URL(hintModuleRelPath, import.meta.url).href;
    const worker = new Worker(WORKER_SCRIPT, { workerData: { module: moduleUrl, state } });
    worker.once('message', (msg) => {
      if (msg.error) reject(new Error(msg.error));
      else resolve(msg);
    });
    worker.once('error', reject);
  });
}
import { normalizeRoomCode } from '../shared.js';
import {
  countConnectedPlayers,
  generateRoomIdUnique,
  nowMs,
  safeBroadcast,
  send,
} from './room_utils.js';

// ─── Game registry ────────────────────────────────────────────────────────────

const GAME_TYPES = ['go', 'checkers', 'chess', 'morris', 'cchk', 'foxgeese', 'hex', 'piratesbulgars'];
const IMPLEMENTED = new Set(['go', 'checkers', 'chess', 'morris', 'cchk', 'foxgeese', 'piratesbulgars', 'hex']);

// Build initial sim state for a given game type.
function newGameSimState(gameType, opts = {}) {
  if (gameType === 'go')              return GoSim.newGameState();
  if (gameType === 'morris')          return MorrisSim.newGameState();
  if (gameType === 'foxgeese')        return FoxGeeseSim.newGameState();
  if (gameType === 'piratesbulgars')  return PiratesBulgarsSim.newGameState();
  if (gameType === 'hex')             return HexSim.newGameState();
  if (gameType === 'checkers')        return CheckersSim.newGameState();
  if (gameType === 'chess')            return ChessSim.newGameState();
  if (gameType === 'cchk')             return CchkSim.newGameState(opts.activeColors);
  // Placeholder: other games return null until their sim modules are added.
  return null;
}

// ─── Room model ───────────────────────────────────────────────────────────────

function newRoomState() {
  return {
    tick: 0,
    gameType: null,       // null until host selects a game
    players: {
      1: { connected: false, side: null },
      2: { connected: false, side: null },
      3: { connected: false, side: null },
      4: { connected: false, side: null },
    },
    computer: { color: null, level: 'medium' },  // null = off, 'black' or 'white'
    game: null,           // the active game's sim state
  };
}

/**
 * Execute a game action with temporary "both"-side color override.
 * If the player's side is 'both', temporarily sets their sim color to
 * `actingColor`, runs the action, and restores on failure.
 */
function withBothSide(room, ws, actingColor, actionFn) {
  const playerSide = room.state.players[ws.playerId]?.side;
  if (playerSide === 'both') {
    const original = room.state.game.players[ws.playerId].color;
    room.state.game.players[ws.playerId].color = actingColor;
    const result = actionFn();
    if (!result.ok) room.state.game.players[ws.playerId].color = original;
    return result;
  }
  return actionFn();
}

/**
 * Execute a cchk action. Handles 'all'-side (move for any non-computer color)
 * and blocks moves when it is a computer-controlled color's turn.
 */
function withCchkSide(room, ws, actionFn) {
  const game    = room.state.game;
  const config  = room.state.cchkConfig;
  const actingColor = game.turn;
  // Block human from moving on a computer's turn.
  if (config?.computerColors?.includes(actingColor)) return { ok: false, error: 'Computer turn' };
  const playerSide = room.state.players[ws.playerId]?.side;
  if (playerSide === 'all') {
    // Temporarily assign the acting color so the sim's player-color check passes.
    const original = game.players[ws.playerId].color;
    game.players[ws.playerId].color = actingColor;
    const result = actionFn();
    if (!result.ok) game.players[ws.playerId].color = original;
    return result;
  }
  return actionFn();
}

/** Returns true if the computer should move next (works for all game types). */
function _isComputerTurn(room, gameType, game) {
  if (gameType === 'chess' && game.startingPreset === null) return false;
  const act = _actingColor(gameType, game);
  if (gameType === 'cchk') return room.state.cchkConfig?.computerColors?.includes(act) ?? false;
  return room.state.computer?.color === act;
}

/** Apply a Go engine result and guarantee that the computer turn advances. */
function _finishGoComputerMove(room, gen, suggestedMove, hintFailed = false) {
  if (room._computerMoveGen !== gen) return;
  const game = room.state.game;
  if (!game || game.gameOver || room.state.gameType !== 'go') return;
  if (room.state.computer?.color !== game.turn) return;

  // A null successful result is GNU Go deliberately passing. On engine
  // failure, prefer a deterministic legal move and pass only if none exists.
  let move = hintFailed ? GoSim.findLegalComputerMove(game) : suggestedMove;
  let result = move
    ? GoSim.computerPlaceStone(game, move.x, move.y)
    : GoSim.computerPassTurn(game);

  // Final guard against malformed/stale engine output or a rule mismatch.
  // Never leave the room parked forever on the computer's turn.
  if (!result.ok) {
    console.warn('[gameroom] rejected computer Go suggestion:', result.error);
    move = GoSim.findLegalComputerMove(game);
    result = move
      ? GoSim.computerPlaceStone(game, move.x, move.y)
      : GoSim.computerPassTurn(game);
  }
  if (!result.ok) {
    console.warn('[gameroom] legal Go fallback failed; passing:', result.error);
    result = GoSim.computerPassTurn(game);
  }
  if (!result.ok) {
    console.error('[gameroom] unable to finish computer Go turn:', result.error);
    return;
  }

  room.state.tick++;
  room.updatedAt = nowMs();
  safeBroadcast(room, { type: 'state', state: room.state });
  maybeComputerMove(room);
}

// ─── Computer auto-move ───────────────────────────────────────────────────────

/**
 * If the computer is enabled and it's the computer's turn, schedule an
 * MCTS-powered move after a short UX delay.  A generation counter prevents
 * stale results from being applied after undo / restart / toggle.
 */
function _actingColor(gameType, game) {
  if (gameType === 'morris' && game.phase === 'removing') return game.pendingRemove;
  if ((gameType === 'foxgeese' || gameType === 'piratesbulgars' || gameType === 'checkers') && game.pendingJump !== null) {
    return gameType === 'foxgeese' ? 'black' : gameType === 'piratesbulgars' ? 'white' : game.turn;
  }
  return game.turn;
}

function maybeComputerMove(room) {
  const gameType = room.state.gameType;
  if (!['go', 'checkers', 'chess', 'morris', 'cchk', 'foxgeese', 'piratesbulgars', 'hex'].includes(gameType)) return;
  const game = room.state.game;
  if (!game || game.gameOver) return;
  if (!_isComputerTurn(room, gameType, game)) return;

  room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
  const gen = room._computerMoveGen;

  setTimeout(() => {
    // Stale check — state may have changed during the delay.
    if (room._computerMoveGen !== gen) return;
    const g = room.state.game;
    if (!g || g.gameOver) return;
    if (!_isComputerTurn(room, gameType, g)) return;

    const level = room.state.computer?.level ?? 'medium';
    const snap = JSON.parse(JSON.stringify(g));

    if (gameType === 'go') {
      // Go uses GNU Go subprocess directly (not a worker).
      goHintSuggest(snap, level)
        .then((move) => _finishGoComputerMove(room, gen, move))
        .catch((e) => {
          console.error('[gameroom] computer Go hint error:', e);
          _finishGoComputerMove(room, gen, null, true);
        });
      return;
    }

    // MCTS worker for Morris, FoxGeese, PiratesBulgars, Hex.
    snap._computerLevel = level;
    const hintFile = gameType === 'morris'        ? './morris_hint.js'
                   : gameType === 'foxgeese'       ? './foxgeese_hint.js'
                   : gameType === 'piratesbulgars' ? './piratesbulgars_hint.js'
                   : gameType === 'checkers'        ? './checkers_hint.js'
                   : gameType === 'chess'            ? './chess_hint.js'
                   : gameType === 'cchk'             ? './cchk_hint.js'
                   : './hex_hint.js';

    mctsInWorker(hintFile, snap)
      .then((result) => {
        // Stale check — undo/toggle may have happened while MCTS ran.
        if (room._computerMoveGen !== gen) return;
        const g2 = room.state.game;
        if (!g2 || g2.gameOver) return;
        if (!_isComputerTurn(room, gameType, g2)) return;

        const move = result.move;
        let res;
        if (gameType === 'hex') {
          if (!move) return;
          res = HexSim.computerPlaceStone(g2, move.row, move.col);
        } else if (gameType === 'morris') {
          if (!move) return;
          if      (move.type === 'place')  res = MorrisSim.computerPlacePiece(g2, move.pointIndex);
          else if (move.type === 'move')   res = MorrisSim.computerMovePiece(g2, move.from, move.to);
          else if (move.type === 'remove') res = MorrisSim.computerRemovePiece(g2, move.pointIndex);
          else return;
        } else if (gameType === 'foxgeese') {
          if (!move) return;
          res = FoxGeeseSim.computerMovePiece(g2, move.from, move.to);
        } else if (gameType === 'piratesbulgars') {
          if (!move) {
            // MCTS returned null during pendingJump — end the sequence early.
            if (g2.pendingJump !== null) res = PiratesBulgarsSim.computerEndJump(g2);
            else return;
          } else {
            res = PiratesBulgarsSim.computerMovePiece(g2, move.from, move.to);
          }
        } else if (gameType === 'checkers') {
          if (!move) return;
          res = CheckersSim.computerMovePiece(g2, move.from, move.to);
        } else if (gameType === 'chess') {
          if (!move) return;
          res = ChessSim.computerMovePiece(g2, move.from, move.to, move.promotion ?? 'Q');
        } else if (gameType === 'cchk') {
          if (!move) return;
          res = CchkSim.computerMovePiece(g2, move.from, move.path ?? [move.to]);
        }
        if (!res || !res.ok) { console.error('[gameroom] computer move failed:', res?.error); return; }
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        // Chain — handles multi-step sequences (mill removal, multi-jump) automatically.
        maybeComputerMove(room);
      })
      .catch((e) => { console.error(`[gameroom] computer ${gameType} MCTS error`, e); });
  }, 500);
}

// ─── Host factory ─────────────────────────────────────────────────────────────

export function createGameRoomHost() {
  const rooms = new Map(); // roomId -> { id, state, clients: [], updatedAt }

  const ROOM_EXPIRE_MS = 30 * 60 * 1000;

  // Turn-based — expiry-only tick loop.
  setInterval(() => {
    const now = nowMs();
    const toDelete = [];
    for (const [roomId, room] of rooms) {
      if (room.clients.length === 0 && now - room.updatedAt > ROOM_EXPIRE_MS) {
        toDelete.push(roomId);
      }
    }
    for (const id of toDelete) {
      rooms.delete(id);
      console.log(`[ws][gameroom] Room ${id} expired`);
    }
  }, 5000);

  // ── Lifecycle ────────────────────────────────────────────────────────────────

  function onConnect(ws) {
    ws.room = null;
    ws.playerId = null;
  }

  function onClose(ws) {
    if (!ws.room) return;
    const room = rooms.get(ws.room);
    if (!room) return;

    room.clients = room.clients.filter((c) => c !== ws);
    if (ws.playerId) {
      room.state.players[ws.playerId].connected = false;
      // Also tell the active sim.
      if (room.state.gameType === 'go' && room.state.game) {
        GoSim.setPlayerConnected(room.state.game, ws.playerId, false);
      } else if (room.state.gameType === 'morris' && room.state.game) {
        MorrisSim.setPlayerConnected(room.state.game, ws.playerId, false);
      } else if (room.state.gameType === 'foxgeese' && room.state.game) {
        FoxGeeseSim.setPlayerConnected(room.state.game, ws.playerId, false);
      } else if (room.state.gameType === 'piratesbulgars' && room.state.game) {
        PiratesBulgarsSim.setPlayerConnected(room.state.game, ws.playerId, false);
      } else if (room.state.gameType === 'hex' && room.state.game) {
        HexSim.setPlayerConnected(room.state.game, ws.playerId, false);
      } else if (room.state.gameType === 'chess' && room.state.game) {
        ChessSim.setPlayerConnected(room.state.game, ws.playerId, false);
      }
    }
    room.updatedAt = nowMs();
    safeBroadcast(room, { type: 'state', state: room.state });
    ws.room = null;
    ws.playerId = null;
  }

  // ── Message router ───────────────────────────────────────────────────────────

  function handleMessage(ws, msg) {
    switch (msg.type) {

      case 'get_rooms': {
        const list = [];
        for (const [id, r] of rooms) {
          list.push({
            id,
            players: countConnectedPlayers(r.state),
            gameType: r.state.gameType,
          });
        }
        send(ws, { type: 'room_list', rooms: list });
        break;
      }

      case 'create_room': {
        const roomId = generateRoomIdUnique(rooms);
        const state  = newRoomState();
        const room   = { id: roomId, state, clients: [ws], updatedAt: nowMs() };
        rooms.set(roomId, room);

        ws.room = roomId;
        ws.playerId = 1;
        state.players[1].connected = true;

        send(ws, { type: 'room_joined', roomId, playerId: 1, state });
        break;
      }

      case 'join_room': {
        const roomId = normalizeRoomCode(msg.roomId);
        if (!roomId) {
          send(ws, { type: 'error', message: 'Invalid room code (must be 4 digits)' });
          return;
        }
        const room = rooms.get(roomId);
        if (!room) {
          send(ws, { type: 'error', message: 'Room not found' });
          return;
        }
        if (room.clients.includes(ws) && ws.playerId) {
          send(ws, { type: 'room_joined', roomId, playerId: ws.playerId, state: room.state });
          return;
        }
        if (ws.room && ws.room !== roomId) onClose(ws);

        let pid = null;
        for (const p of [1, 2, 3, 4]) {
          if (!room.state.players[p].connected) { pid = p; break; }
        }
        if (!pid) {
          send(ws, { type: 'error', message: 'Room full' });
          return;
        }

        if (!room.clients.includes(ws)) room.clients.push(ws);
        ws.room = roomId;
        ws.playerId = pid;
        room.state.players[pid].connected = true;
        if (room.state.gameType === 'go' && room.state.game) {
          GoSim.setPlayerConnected(room.state.game, pid, true);
        } else if (room.state.gameType === 'morris' && room.state.game) {
          MorrisSim.setPlayerConnected(room.state.game, pid, true);
        } else if (room.state.gameType === 'foxgeese' && room.state.game) {
          FoxGeeseSim.setPlayerConnected(room.state.game, pid, true);
        } else if (room.state.gameType === 'piratesbulgars' && room.state.game) {
          PiratesBulgarsSim.setPlayerConnected(room.state.game, pid, true);
        } else if (room.state.gameType === 'hex' && room.state.game) {
          HexSim.setPlayerConnected(room.state.game, pid, true);
        }

        // Auto-assign a side if none is taken yet (player can always change it).
        if (room.state.gameType === 'cchk' && room.state.game) {
          // cchk uses 'all' side by default (player can change to a specific color).
          room.state.players[pid].side = 'all';
          CchkSim.selectColor(room.state.game, pid, null);
        } else {
          const _joinSims = { go: GoSim, morris: MorrisSim, foxgeese: FoxGeeseSim, piratesbulgars: PiratesBulgarsSim, hex: HexSim };
          if (_joinSims[room.state.gameType] && room.state.game) {
            const Sim = _joinSims[room.state.gameType];
            const playerList = Object.values(room.state.players);
            const hasBlack = playerList.some(p => p.side === 'black');
            const hasWhite = playerList.some(p => p.side === 'white');
            const autoSide = !hasBlack ? 'black' : !hasWhite ? 'white' : null;
            if (autoSide) {
              room.state.players[pid].side = autoSide;
              Sim.selectColor(room.state.game, pid, autoSide);
            }
          }
        }

        room.updatedAt = nowMs();

        send(ws, { type: 'room_joined', roomId, playerId: pid, state: room.state });
        safeBroadcast(room, { type: 'state', state: room.state });
        break;
      }

      // ── Game selection ───────────────────────────────────────────────────────

      case 'select_game': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room) return;
        const gameType = String(msg.gameType ?? '');
        if (!GAME_TYPES.includes(gameType)) {
          send(ws, { type: 'error', message: `Unknown game: ${gameType}` });
          return;
        }
        if (!IMPLEMENTED.has(gameType)) {
          send(ws, { type: 'error', message: `${gameType} is not yet implemented` });
          return;
        }
        room.state.gameType = gameType;
        // cchk: initialize config and create game with active colors.
        if (gameType === 'cchk') {
          const cfg = { activeColors: CchkSim.CCHK_COLORS.slice(), computerColors: [] };
          room.state.cchkConfig = cfg;
          room.state.game = CchkSim.newGameState(cfg.activeColors);
          // Auto-assign side='all' to first connected player.
          for (const p of [1, 2, 3, 4]) {
            if (room.state.players[p].connected) {
              room.state.players[p].side = 'all';
              CchkSim.selectColor(room.state.game, p, null);
              break;
            }
          }
        } else {
          room.state.game = newGameSimState(gameType);
        }
        // Reset all player sides when game changes.
        for (const p of [1, 2, 3, 4]) {
          if (gameType !== 'cchk') room.state.players[p].side = null;
        }
        // Re-sync player connections into the new sim.
        const _selectSims = { go: GoSim, morris: MorrisSim, foxgeese: FoxGeeseSim, piratesbulgars: PiratesBulgarsSim, hex: HexSim };
        if (_selectSims[gameType]) {
          const Sim = _selectSims[gameType];
          for (const p of [1, 2, 3, 4]) {
            if (room.state.players[p].connected) {
              Sim.setPlayerConnected(room.state.game, p, true);
            }
          }
          // Auto-assign the first connected player to black.
          for (const p of [1, 2, 3, 4]) {
            if (room.state.players[p].connected) {
              room.state.players[p].side = 'black';
              Sim.selectColor(room.state.game, p, 'black');
              break;
            }
          }
        }
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      // ── Side selection (generalises select_color) ────────────────────────────

      case 'cchk_toggle_color': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || room.state.gameType !== 'cchk') return;
        const color = String(msg.color ?? '');
        if (!['red','orange','blue','green','yellow','purple'].includes(color)) return;
        const cfg = room.state.cchkConfig;
        const idx = cfg.activeColors.indexOf(color);
        if (idx >= 0) {
          cfg.activeColors.splice(idx, 1);
        } else {
          // Insert in canonical order.
          const order = ['red','orange','blue','green','yellow','purple'];
          cfg.activeColors = order.filter(c => cfg.activeColors.includes(c) || c === color);
        }
        // Remove from computerColors if now inactive.
        cfg.computerColors = cfg.computerColors.filter(c => cfg.activeColors.includes(c));
        // Add/remove color on the live board without resetting.
        if (idx >= 0) {
          CchkSim.removeColor(room.state.game, color);
        } else {
          CchkSim.addColor(room.state.game, color);
        }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'cchk_toggle_computer': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || room.state.gameType !== 'cchk') return;
        const color = String(msg.color ?? '');
        if (!['red','orange','blue','green','yellow','purple'].includes(color)) return;
        const cfg = room.state.cchkConfig;
        // Only allow toggling colors that are actually active.
        if (!cfg.activeColors.includes(color)) return;
        const idx = cfg.computerColors.indexOf(color);
        if (idx >= 0) cfg.computerColors.splice(idx, 1);
        else cfg.computerColors.push(color);
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'select_side': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || !room.state.game) return;
        const side = msg.side ?? null;
        room.state.players[ws.playerId].side = side;
        // Sync into the active sim's own player state.
        // 'both'/'all' are room-level concepts; the sim gets null (spectator/unset).
        const _sideSims = { go: GoSim, checkers: CheckersSim, chess: ChessSim, cchk: CchkSim, morris: MorrisSim, foxgeese: FoxGeeseSim, piratesbulgars: PiratesBulgarsSim, hex: HexSim };
        if (_sideSims[room.state.gameType]) {
          const simColor = (side === 'both' || side === 'all') ? null : side;
          _sideSims[room.state.gameType].selectColor(room.state.game, ws.playerId, simColor);
        }
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        break;
      }

      // ── Morris game actions ───────────────────────────────────────────────────

      case 'place_piece': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || room.state.gameType !== 'morris' || !room.state.game) return;
        const pointIndex = Number(msg.pointIndex);
        const result = withBothSide(room, ws, room.state.game.turn, () =>
          MorrisSim.placePiece(room.state.game, ws.playerId, pointIndex)
        );
        if (!result.ok) { send(ws, { type: 'error', message: result.error }); return; }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'move_piece': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || !room.state.game) return;
        const from = Number(msg.from);
        const to   = Number(msg.to);
        let result;
        if (room.state.gameType === 'morris') {
          result = withBothSide(room, ws, room.state.game.turn, () =>
            MorrisSim.movePiece(room.state.game, ws.playerId, from, to)
          );
        } else if (room.state.gameType === 'foxgeese') {
          // actingColor = fox's turn; pendingJump keeps turn='black' so game.turn is always correct.
          result = withBothSide(room, ws, room.state.game.turn, () =>
            FoxGeeseSim.movePiece(room.state.game, ws.playerId, from, to)
          );
        } else if (room.state.gameType === 'piratesbulgars') {
          result = withBothSide(room, ws, room.state.game.turn, () =>
            PiratesBulgarsSim.movePiece(room.state.game, ws.playerId, from, to)
          );
        } else if (room.state.gameType === 'checkers') {
          result = withBothSide(room, ws, room.state.game.turn, () =>
            CheckersSim.movePiece(room.state.game, ws.playerId, from, to)
          );
        } else if (room.state.gameType === 'chess') {
          if (room.state.game.startingPreset === null) {
            send(ws, { type: 'error', message: 'Choose a chess starting preset first' });
            return;
          }
          const promotion = msg.promotion ?? 'Q';
          result = withBothSide(room, ws, room.state.game.turn, () =>
            ChessSim.movePiece(room.state.game, ws.playerId, from, to, promotion)
          );
        } else if (room.state.gameType === 'cchk') {
          const path = Array.isArray(msg.path) ? msg.path : [msg.to];
          result = withCchkSide(room, ws, () =>
            CchkSim.movePiece(room.state.game, ws.playerId, from, path)
          );
        } else {
          return;
        }
        if (!result.ok) { send(ws, { type: 'error', message: result.error }); return; }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'remove_piece': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || room.state.gameType !== 'morris' || !room.state.game) return;
        const pointIndex = Number(msg.pointIndex);
        const result = withBothSide(room, ws, room.state.game.pendingRemove, () =>
          MorrisSim.removePiece(room.state.game, ws.playerId, pointIndex)
        );
        if (!result.ok) { send(ws, { type: 'error', message: result.error }); return; }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      // ── Go-specific game actions ─────────────────────────────────────────────

      case 'place_stone': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || !room.state.game) return;
        let result;
        if (room.state.gameType === 'go') {
          const x = Number(msg.x);
          const y = Number(msg.y);
          result = withBothSide(room, ws, room.state.game.turn, () =>
            GoSim.placeStone(room.state.game, ws.playerId, x, y)
          );
        } else if (room.state.gameType === 'hex') {
          const row = Number(msg.row);
          const col = Number(msg.col);
          result = withBothSide(room, ws, room.state.game.turn, () =>
            HexSim.placeStone(room.state.game, ws.playerId, row, col)
          );
        } else {
          return;
        }
        if (!result.ok) { send(ws, { type: 'error', message: result.error }); return; }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'pass_turn': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || room.state.gameType !== 'go' || !room.state.game) return;
        const result = withBothSide(room, ws, room.state.game.turn, () =>
          GoSim.passTurn(room.state.game, ws.playerId)
        );
        if (!result.ok) { send(ws, { type: 'error', message: result.error }); return; }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'undo_move': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || !room.state.game) return;
        let result;
        if (room.state.gameType === 'go')           result = GoSim.undoMove(room.state.game);
        else if (room.state.gameType === 'morris')   result = MorrisSim.undoMove(room.state.game);
        else if (room.state.gameType === 'foxgeese') result = FoxGeeseSim.undoMove(room.state.game);
        else if (room.state.gameType === 'piratesbulgars') result = PiratesBulgarsSim.undoMove(room.state.game);
        else if (room.state.gameType === 'hex')      result = HexSim.undoMove(room.state.game);
        else if (room.state.gameType === 'checkers')  result = CheckersSim.undoMove(room.state.game);
        else if (room.state.gameType === 'chess')       result = ChessSim.undoMove(room.state.game);
        else if (room.state.gameType === 'cchk')        result = CchkSim.undoMove(room.state.game);
        else result = { ok: false, error: 'Undo not yet implemented for this game' };
        if (!result.ok) { send(ws, { type: 'error', message: result.error }); return; }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'redo_move': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || !room.state.game) return;
        let result;
        if (room.state.gameType === 'go')           result = GoSim.redoMove(room.state.game);
        else if (room.state.gameType === 'morris')   result = MorrisSim.redoMove(room.state.game);
        else if (room.state.gameType === 'foxgeese') result = FoxGeeseSim.redoMove(room.state.game);
        else if (room.state.gameType === 'piratesbulgars') result = PiratesBulgarsSim.redoMove(room.state.game);
        else if (room.state.gameType === 'hex')      result = HexSim.redoMove(room.state.game);
        else if (room.state.gameType === 'checkers')  result = CheckersSim.redoMove(room.state.game);
        else if (room.state.gameType === 'chess')       result = ChessSim.redoMove(room.state.game);
        else if (room.state.gameType === 'cchk')        result = CchkSim.redoMove(room.state.game);
        else result = { ok: false, error: 'Redo not yet implemented for this game' };
        if (!result.ok) { send(ws, { type: 'error', message: result.error }); return; }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'restart': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || !room.state.game) return;
        if (room.state.gameType === 'go')           GoSim.resetGame(room.state.game);
        else if (room.state.gameType === 'morris')   MorrisSim.resetGame(room.state.game);
        else if (room.state.gameType === 'foxgeese') FoxGeeseSim.resetGame(room.state.game);
        else if (room.state.gameType === 'piratesbulgars') PiratesBulgarsSim.resetGame(room.state.game);
        else if (room.state.gameType === 'hex')      HexSim.resetGame(room.state.game);
        else if (room.state.gameType === 'checkers')  CheckersSim.resetGame(room.state.game);
        else if (room.state.gameType === 'chess') {
          if (!ChessSim.isValidStartingPreset(msg.preset)) {
            send(ws, { type: 'error', message: 'Invalid chess starting preset' });
            return;
          }
          ChessSim.resetGame(room.state.game, msg.preset);
        }
        else if (room.state.gameType === 'cchk')        CchkSim.resetGame(room.state.game, room.state.cchkConfig?.activeColors);
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'toggle_flying': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || room.state.gameType !== 'morris' || !room.state.game) return;
        room.state.game.flyingAlways = !room.state.game.flyingAlways;
        MorrisSim.refreshPhase(room.state.game);
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        break;
      }

      case 'toggle_hex_size': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || room.state.gameType !== 'hex' || !room.state.game) return;
        const newSize = room.state.game.boardSize === 11 ? 9 : 11;
        HexSim.setBoardSize(room.state.game, newSize);
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      // ── Computer player ───────────────────────────────────────────────────────

      case 'set_computer': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room) return;
        const color = msg.color ?? null;
        if (color !== null && color !== 'black' && color !== 'white') {
          send(ws, { type: 'error', message: 'Invalid computer color' });
          return;
        }
        room.state.computer.color = color;
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      case 'set_computer_level': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room) return;
        const level = msg.level;
        if (level !== 'easy' && level !== 'medium' && level !== 'hard') {
          send(ws, { type: 'error', message: 'Invalid level' });
          return;
        }
        room.state.computer.level = level;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        break;
      }

      case 'request_hint': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || !room.state.game) return;
        if (room.state.game.gameOver) {
          send(ws, { type: 'hint', x: null, y: null, move: null });
          return;
        }
        const snap = JSON.parse(JSON.stringify(room.state.game));
        if (room.state.gameType === 'go') {
          goHintSuggest(snap).then((move) => {
            if (ws.room) safeBroadcast(room, { type: 'hint', x: move?.x ?? null, y: move?.y ?? null });
          }).catch((e) => {
            console.error('[gameroom] hint error', e);
            if (ws.room) safeBroadcast(room, { type: 'hint', x: null, y: null });
          });
        } else if (room.state.gameType === 'morris') {
          mctsInWorker('./morris_hint.js', snap)
            .then((result) => { if (ws.room) safeBroadcast(room, { type: 'hint', move: result.move ?? null }); })
            .catch((e) => { console.error('[gameroom] morris hint error', e); if (ws.room) safeBroadcast(room, { type: 'hint', move: null }); });
        } else if (room.state.gameType === 'foxgeese') {
          mctsInWorker('./foxgeese_hint.js', snap)
            .then((result) => { if (ws.room) safeBroadcast(room, { type: 'hint', move: result.move ?? null }); })
            .catch((e) => { console.error('[gameroom] foxgeese hint error', e); if (ws.room) safeBroadcast(room, { type: 'hint', move: null }); });
        } else if (room.state.gameType === 'piratesbulgars') {
          mctsInWorker('./piratesbulgars_hint.js', snap)
            .then((result) => { if (ws.room) safeBroadcast(room, { type: 'hint', move: result.move ?? null }); })
            .catch((e) => { console.error('[gameroom] piratesbulgars hint error', e); if (ws.room) safeBroadcast(room, { type: 'hint', move: null }); });
        } else if (room.state.gameType === 'hex') {
          mctsInWorker('./hex_hint.js', snap)
            .then((result) => { if (ws.room) safeBroadcast(room, { type: 'hint', move: result.move ?? null }); })
            .catch((e) => { console.error('[gameroom] hex hint error', e); if (ws.room) safeBroadcast(room, { type: 'hint', move: null }); });
        } else if (room.state.gameType === 'checkers') {
          mctsInWorker('./checkers_hint.js', snap)
            .then((result) => { if (ws.room) safeBroadcast(room, { type: 'hint', move: result.move ?? null }); })
            .catch((e) => { console.error('[gameroom] checkers hint error', e); if (ws.room) safeBroadcast(room, { type: 'hint', move: null }); });
        } else if (room.state.gameType === 'chess') {
          snap._isHint = true;
          mctsInWorker('./chess_hint.js', snap)
            .then((result) => { if (ws.room) safeBroadcast(room, { type: 'hint', move: result.move ?? null }); })
            .catch((e) => { console.error('[gameroom] chess hint error', e); if (ws.room) safeBroadcast(room, { type: 'hint', move: null }); });
        } else if (room.state.gameType === 'cchk') {
          mctsInWorker('./cchk_hint.js', snap)
            .then((result) => { if (ws.room) safeBroadcast(room, { type: 'hint', move: result.move ?? null }); })
            .catch((e) => { console.error('[gameroom] cchk hint error', e); if (ws.room) safeBroadcast(room, { type: 'hint', move: null }); });
        }
        break;
      }

      case 'end_jump': {
        if (!ws.room || !ws.playerId) return;
        const room = rooms.get(ws.room);
        if (!room || room.state.gameType !== 'piratesbulgars' || !room.state.game) return;
        const result = withBothSide(room, ws, 'white', () =>
          PiratesBulgarsSim.endJump(room.state.game, ws.playerId)
        );
        if (!result.ok) { send(ws, { type: 'error', message: result.error }); return; }
        room._computerMoveGen = (room._computerMoveGen ?? 0) + 1;
        room.state.tick++;
        room.updatedAt = nowMs();
        safeBroadcast(room, { type: 'state', state: room.state });
        maybeComputerMove(room);
        break;
      }

      default:
        break;
    }
  }

  return {
    gameId: 'gameroom',
    onConnect,
    onClose,
    handleMessage,
  };
}
