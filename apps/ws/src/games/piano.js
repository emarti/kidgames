import { normalizeRoomCode } from '../shared.js';
import { countConnectedPlayers, generateRoomIdUnique, pickOpenPlayerId, safeBroadcast, send } from './room_utils.js';
import { act, clientState, newGameState } from './piano_sim.js';

export function createPianoHost() {
  const rooms = new Map();
  setInterval(() => {
    for (const [id, room] of rooms) {
      if (!room.clients.length && Date.now() - room.emptySince > 600000) rooms.delete(id);
    }
  }, 60000).unref();

  function broadcast(room) {
    room.state.tick++;
    safeBroadcast(room, { type: 'state', state: clientState(room.state) });
  }

  function onClose(ws) {
    const room = rooms.get(ws.room);
    if (!room) return;
    room.clients = room.clients.filter(c => c !== ws);
    room.state.players[ws.playerId].connected = false;
    ws.room = ws.playerId = null;
    if (room.clients.length) broadcast(room);
    else room.emptySince = Date.now();
  }

  function handleMessage(ws, msg) {
    if (msg.type === 'get_rooms') {
      const list = [...rooms.values()].filter(r => r.clients.length)
        .map(r => ({ id: r.id, players: countConnectedPlayers(r.state) }));
      return send(ws, { type: 'room_list', rooms: list });
    }
    if (msg.type === 'create_room' || msg.type === 'join_room') {
      const create = msg.type === 'create_room';
      const id = create ? generateRoomIdUnique(rooms) : normalizeRoomCode(msg.roomId);
      if (create && rooms.has(id)) return send(ws, { type: 'error', message: 'Please try again.' });
      if (create) rooms.set(id, { id, clients: [], state: newGameState() });
      const room = rooms.get(id);
      if (!room) return send(ws, { type: 'error', message: 'Room not found. Check the four digits.' });
      if (ws.room !== id) {
        const pid = pickOpenPlayerId(room.state);
        if (!pid) return send(ws, { type: 'error', message: 'That room is full.' });
        onClose(ws);
        room.clients.push(ws);
        ws.room = id;
        ws.playerId = pid;
        room.state.players[pid] = { connected: true };
      }
      send(ws, { type: 'room_joined', playerId: ws.playerId, roomId: id, state: clientState(room.state) });
      broadcast(room);
      return;
    }
    const room = rooms.get(ws.room);
    if (room && act(room.state, msg)) broadcast(room);
  }

  return { gameId: 'piano', onConnect(ws) { ws.room = ws.playerId = null; }, onClose, handleMessage };
}
