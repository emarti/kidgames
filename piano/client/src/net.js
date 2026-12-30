export function connect(receive, status) {
  const url = import.meta.env.VITE_WS_URL ?? (import.meta.env.DEV ? 'ws://localhost:8080' :
    (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/games/piano/ws');
  let ws, room = sessionStorage.getItem('piano.room'), ready = false;
  function send(type, data = {}) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, ...data }));
  }
  function open() {
    ws = new WebSocket(url);
    ws.onopen = () => send('hello', { gameId: 'piano', protocol: 1 });
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'hello_ack') send(room ? 'join_room' : 'create_room', { roomId: room });
      if (msg.type === 'error') {
        if (!ready) send('create_room');
        else status(msg.message, true);
      }
      if (msg.type === 'room_joined') {
        ready = true;
        room = msg.roomId;
        sessionStorage.setItem('piano.room', room);
        status('');
        receive(msg.state, room, true);
      }
      if (msg.type === 'state') receive(msg.state, room);
    };
    ws.onclose = () => {
      ready = false;
      status('Reconnecting…');
      setTimeout(open, 2000);
    };
  }
  open();
  return send;
}
