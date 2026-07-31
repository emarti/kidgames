import * as Sim from './submarine_sim.js';
import { normalizeRoomCode } from '../shared.js';
import { countConnectedPlayers, generateRoomIdUnique, nowMs, send } from './room_utils.js';

export function createSubmarineHost() {
  const rooms = new Map(); // roomId -> { id, state, clients: [], updatedAt }
  const ROOM_EXPIRE_MS = 10 * 60 * 1000;
  const TICK_MS = 50;

  setInterval(() => {
    const now = nowMs();
    const toDelete = [];

    for (const [roomId, room] of rooms) {
      if (room.clients.length === 0) {
        if (now - room.updatedAt > ROOM_EXPIRE_MS) toDelete.push(roomId);
        continue;
      }

      room.updatedAt = now;
      Sim.step(room.state, now);
      if (Sim.hasRunningPlayers(room.state) && room.state.tick % 2 === 0) {
        broadcastSnapshot(room, now);
      }
    }

    for (const id of toDelete) {
      rooms.delete(id);
      console.log(`[ws][submarine] Room ${id} expired`);
    }
  }, TICK_MS);

  function onConnect(ws) {
    ws.room = null;
    ws.playerId = null;
  }

  function snapshotFor(room, ws, now = nowMs()) {
    const team = room.state.players?.[ws.playerId]?.team ?? 'red';
    room.snapshotSeq = (room.snapshotSeq ?? 0) + 1;
    return Sim.clientSnapshot(room.state, team, now, room.snapshotSeq, ws.playerId);
  }

  function sendJoined(ws, room) {
    send(ws, {
      type: 'room_joined',
      roomId: room.id,
      playerId: ws.playerId,
      staticState: Sim.staticClientState(room.state),
      snapshot: snapshotFor(room, ws),
    });
  }

  function broadcastSnapshot(room, now = nowMs()) {
    const byTeam = new Map();
    for (const client of room.clients) {
      if (client.readyState !== 1 || !client.playerId) continue;
      const team = room.state.players?.[client.playerId]?.team ?? 'red';
      const cacheKey = `${team}:${client.playerId}`;
      let data = byTeam.get(cacheKey);
      if (!data) {
        room.snapshotSeq = (room.snapshotSeq ?? 0) + 1;
        data = JSON.stringify({
          type: 'snapshot',
          snapshot: Sim.clientSnapshot(room.state, team, now, room.snapshotSeq, client.playerId),
        });
        byTeam.set(cacheKey, data);
      }
      client.send(data);
    }
  }

  function onClose(ws) {
    if (!ws.room) return;
    const room = rooms.get(ws.room);
    if (!room) return;

    room.clients = room.clients.filter((client) => client !== ws);
    if (ws.playerId) Sim.setPlayerConnected(room.state, ws.playerId, false);
    room.updatedAt = nowMs();
    broadcastSnapshot(room);

    ws.room = null;
    ws.playerId = null;
  }

  function handleMessage(ws, msg) {
    switch (msg.type) {
      case 'get_rooms': {
        const list = [];
        for (const [id, room] of rooms) {
          list.push({ id, players: countConnectedPlayers(room.state) });
        }
        send(ws, { type: 'room_list', rooms: list });
        break;
      }

      case 'create_room': {
        const roomId = generateRoomIdUnique(rooms);
        const state = Sim.newGameState();
        const room = { id: roomId, state, clients: [ws], updatedAt: nowMs() };
        rooms.set(roomId, room);

        ws.room = roomId;
        ws.playerId = 1;
        Sim.setPlayerConnected(state, 1, true);

        sendJoined(ws, room);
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
          ws.room = roomId;
          sendJoined(ws, room);
          return;
        }

        if (ws.room && ws.room !== roomId) onClose(ws);

        const pid = Sim.claimHumanSlot(room.state);
        if (!pid) {
          send(ws, { type: 'error', message: 'Room full' });
          return;
        }

        if (!room.clients.includes(ws)) room.clients.push(ws);
        ws.room = roomId;
        ws.playerId = pid;
        Sim.setPlayerConnected(room.state, pid, true);
        sendJoined(ws, room);
        broadcastSnapshot(room);
        break;
      }

      case 'pause': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && ws.playerId) {
          Sim.pauseGame(room.state, ws.playerId);
          broadcastSnapshot(room);
        }
        break;
      }

      case 'resume': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && ws.playerId) {
          Sim.resumeGame(room.state, ws.playerId);
          broadcastSnapshot(room);
        }
        break;
      }

      case 'restart': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room) {
          Sim.restart(room.state);
          broadcastSnapshot(room);
        }
        break;
      }

      case 'select_role': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && ws.playerId && Sim.selectRole(room.state, ws.playerId, msg.role)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'select_team': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && ws.playerId && Sim.selectTeam(room.state, ws.playerId, msg.team)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'select_visibility': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && Sim.selectVisibilityMode(room.state, msg.mode)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'set_fog': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && Sim.selectVisibilityMode(room.state, msg.enabled ? 'low' : 'clear')) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'set_wrap': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && Sim.setWrapEnabled(room.state, msg.enabled)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'set_bubbles': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && Sim.setBubblesEnabled(room.state, msg.enabled)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'set_reload': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && Sim.setReloadMs(room.state, msg.ms)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'set_speed': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && Sim.setSpeedMode(room.state, msg.mode)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'set_veteran_upgrades': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && Sim.setVeteranUpgradesEnabled(room.state, msg.enabled)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'add_bot': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (!room || !ws.playerId) break;
        const playerId = Sim.addBot(room.state, msg);
        if (playerId) {
          broadcastSnapshot(room);
        } else {
          send(ws, { type: 'error', message: 'No empty computer slot' });
        }
        break;
      }

      case 'remove_bot': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && ws.playerId && Sim.removeBot(room.state, msg.playerId)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'configure_bot': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && ws.playerId && Sim.configureBot(room.state, msg.playerId, msg)) {
          broadcastSnapshot(room);
        }
        break;
      }

      case 'input': {
        const room = ws.room ? rooms.get(ws.room) : null;
        if (room && ws.playerId) Sim.applyInput(room.state, ws.playerId, msg);
        break;
      }

      default:
        break;
    }
  }

  return {
    gameId: 'submarine',
    onConnect,
    onClose,
    handleMessage,
  };
}
