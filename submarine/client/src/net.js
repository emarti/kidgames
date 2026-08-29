export class Net extends EventTarget {
  constructor() {
    super();
    this.socket = null;
    this.connected = false;
    this.ready = false;
    this._outbox = [];
    this.playerId = null;
    this.roomId = null;
    this.latestState = null;
    this.staticState = null;
    this.latestSnapshot = null;
  }

  connect() {
    if (this.socket) return;

    const configuredUrlRaw = import.meta.env.VITE_WS_URL ?? import.meta.env.VITE_API_URL;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const defaultDevUrl = 'ws://localhost:8080';
    const defaultProdUrl = `${protocol}://${window.location.host}/games/submarine/ws`;

    let wsUrl = defaultProdUrl;
    if (configuredUrlRaw) {
      let u = String(configuredUrlRaw);
      if (u.startsWith('http://')) u = `ws://${u.slice(7)}`;
      if (u.startsWith('https://')) u = `wss://${u.slice(8)}`;
      try {
        const url = new URL(u);
        if (!/\/ws\/?$/.test(url.pathname)) url.pathname = '/games/submarine/ws';
        wsUrl = url.toString();
      } catch {
        wsUrl = u;
      }
    } else if (import.meta.env.DEV) {
      wsUrl = defaultDevUrl;
    }

    this.socket = new WebSocket(wsUrl);

    this.socket.onopen = () => {
      this.connected = true;
      this.ready = false;
      this.socket.send(JSON.stringify({ type: 'hello', gameId: 'submarine', protocol: 1 }));
      this.dispatchEvent(new Event('connected'));
    };

    this.socket.onmessage = (event) => {
      try {
        this._handleMessage(JSON.parse(event.data));
      } catch (error) {
        console.error('Net parse error', error);
      }
    };

    this.socket.onclose = () => {
      this.connected = false;
      this.ready = false;
      this._outbox = [];
      this.socket = null;
      this.dispatchEvent(new Event('disconnected'));
    };
  }

  send(type, payload = {}) {
    if (!this.socket || !this.connected) return;
    const msg = { type, ...payload };
    if (!this.ready) {
      this._outbox.push(msg);
      return;
    }
    try {
      this.socket.send(JSON.stringify(msg));
    } catch {
      // ignore send races around reconnect/close
    }
  }

  _flushOutbox() {
    if (!this.socket || !this.ready) return;
    while (this._outbox.length > 0) {
      const msg = this._outbox.shift();
      try {
        this.socket.send(JSON.stringify(msg));
      } catch {
        break;
      }
    }
  }

  _handleMessage(msg) {
    if (msg.type === 'hello_ack') {
      this.ready = true;
      this._flushOutbox();
      return;
    }
    if (msg.type === 'room_joined') {
      this.roomId = msg.roomId;
      this.playerId = msg.playerId;
      this.staticState = msg.staticState ?? this.staticState;
      if (msg.snapshot) this._applySnapshot(msg.snapshot);
      else if (msg.state) this.latestState = msg.state;
      this.dispatchEvent(new CustomEvent('room_joined', { detail: msg }));
      return;
    }
    if (msg.type === 'snapshot') {
      const state = this._applySnapshot(msg.snapshot);
      this.dispatchEvent(new CustomEvent('state', { detail: state }));
      return;
    }
    if (msg.type === 'state') {
      this.latestState = msg.state;
      this.dispatchEvent(new CustomEvent('state', { detail: msg.state }));
      return;
    }
    if (msg.type === 'room_list') {
      this.dispatchEvent(new CustomEvent('room_list', { detail: msg.rooms }));
      return;
    }
    if (msg.type === 'error') {
      this.dispatchEvent(new CustomEvent('net_error', { detail: msg.message }));
    }
  }

  _applySnapshot(snapshot) {
    const entities = snapshot.entities ?? {};
    const players = {};
    for (const [id, metadata] of Object.entries(snapshot.players ?? {})) {
      const vessel = snapshot.vessels?.[id];
      const contact = snapshot.contacts?.[id];
      players[id] = vessel
        ? { ...metadata, ...vessel }
        : contact ? { ...metadata, x: contact.x, y: contact.y, contactOnly: true } : metadata;
    }
    const contacts = {};
    for (const [id, player] of Object.entries(snapshot.players ?? {})) {
      const exact = snapshot.vessels?.[id];
      const approximate = snapshot.contacts?.[id];
      contacts[id] = exact
        ? { strength: 1, level: 'exact' }
        : approximate
          ? { strength: approximate.strength, level: approximate.level }
          : { strength: 0, level: 'hidden' };
    }
    this.latestSnapshot = snapshot;
    this.latestState = {
      ...(this.staticState ?? {}),
      tick: snapshot.tick,
      paused: snapshot.paused,
      reasonPaused: snapshot.reasonPaused,
      settings: snapshot.settings,
      visibilityMode: snapshot.visibilityMode,
      players,
      torpedoes: entities.torpedoes ?? [],
      depthCharges: entities.depthCharges ?? [],
      missiles: entities.missiles ?? [],
      pulses: entities.pulses ?? [],
      bubbles: entities.bubbles ?? [],
      hitEffects: entities.hitEffects ?? [],
      visibility: { mode: snapshot.visibilityMode, teams: this._localVisibility(contacts, players) },
      serverTime: snapshot.serverTime,
      snapshotSeq: snapshot.seq,
      inputAcks: snapshot.inputAcks ?? {},
    };
    return this.latestState;
  }

  _localVisibility(contacts, players) {
    const teams = {};
    for (const team of this.staticState?.teams ?? ['orange', 'gray', 'blue', 'yellow', 'water']) {
      teams[team] = { contacts: {} };
    }
    const localTeam = players?.[this.playerId]?.team;
    if (localTeam && teams[localTeam]) teams[localTeam].contacts = contacts;
    return teams;
  }
}
