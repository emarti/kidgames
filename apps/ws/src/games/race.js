import * as Sim from './race_sim.js';
import { normalizeRoomCode } from '../shared.js';
import { countConnectedPlayers, generateRoomIdUnique, nowMs, safeBroadcast, send } from './room_utils.js';

export function createRaceHost() {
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
      if (Sim.hasRunningPlayers(room.state)) broadcastState(room);
    }

    for (const id of toDelete) {
      rooms.delete(id);
      console.log(`[ws][race] Room ${id} expired`);
    }
  }, TICK_MS);

  function onConnect(ws) {
    ws.room = null;
    ws.playerId = null;
  }

  function stateMsg(room) {
    room.state.serverTime = nowMs();
    return { type: 'state', state: Sim.clientState(room.state) };
  }

  function sendJoined(ws, room) {
    send(ws, {
      type: 'room_joined',
      roomId: room.id,
      playerId: ws.playerId,
      staticState: Sim.staticClientState(),
      state: stateMsg(room).state,
    });
  }

  function broadcastState(room) {
    safeBroadcast(room, stateMsg(room));
  }

  function onClose(ws) {
    if (!ws.room) return;
    const room = rooms.get(ws.room);
    if (!room) return;

    room.clients = room.clients.filter((client) => client !== ws);
    if (ws.playerId) Sim.setPlayerConnected(room.state, ws.playerId, false);
    room.updatedAt = nowMs();
    broadcastState(room);

    ws.room = null;
    ws.playerId = null;
  }

  // Runs `fn(room)` for a player in a room; broadcasts when it returns truthy.
  function withRoom(ws, fn) {
    const room = ws.room ? rooms.get(ws.room) : null;
    if (!room || !ws.playerId) return;
    if (fn(room)) broadcastState(room);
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
        if (ws.room) onClose(ws);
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
        broadcastState(room);
        break;
      }

      case 'pause':
        withRoom(ws, (room) => Sim.pauseGame(room.state, ws.playerId));
        break;

      case 'resume':
        withRoom(ws, (room) => Sim.resumeGame(room.state, ws.playerId, nowMs()));
        break;

      case 'start_now':
        withRoom(ws, (room) => Sim.startNow(room.state, ws.playerId, nowMs()));
        break;

      case 'restart':
        withRoom(ws, (room) => {
          Sim.restart(room.state);
          return true;
        });
        break;

      case 'select_color':
        withRoom(ws, (room) => Sim.selectColor(room.state, ws.playerId, msg.color));
        break;

      case 'select_car':
        withRoom(ws, (room) => Sim.selectCar(room.state, ws.playerId, msg.carType));
        break;

      case 'select_track':
        withRoom(ws, (room) => Sim.selectTrack(room.state, msg.trackId));
        break;

      case 'set_laps':
        withRoom(ws, (room) => Sim.setLaps(room.state, msg.laps));
        break;

      case 'add_bot':
        withRoom(ws, (room) => {
          const pid = Sim.addBot(room.state, msg);
          if (!pid) send(ws, { type: 'error', message: 'No empty computer slot' });
          return Boolean(pid);
        });
        break;

      case 'remove_bot':
        withRoom(ws, (room) => Sim.removeBot(room.state, msg.playerId));
        break;

      case 'configure_bot':
        withRoom(ws, (room) => Sim.configureBot(room.state, msg.playerId, msg));
        break;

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
    gameId: 'race',
    onConnect,
    onClose,
    handleMessage,
  };
}
