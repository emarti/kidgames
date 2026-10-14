import Phaser from 'phaser';
import { createTouchControls, isTouchDevice } from '@games/touch-controls';
import { drawBackground } from '../render/background.js';
import {
  drawRoad, drawRoadside, drawLaneObjects, drawFlyingCones, drawTunnelBack, drawTunnelFront,
  drawItemIcon, inZone,
} from '../render/road.js';
import { drawCar, hexToInt, CAR_LABELS } from '../render/cars.js';
import { drawCarUnderFx, drawCarOverFx, Confetti } from '../render/effects.js';
import { Hud, TextPool, ordinal } from '../render/hud.js';
import * as sfx from '../audio/sfx.js';

const BASE_MAX_SPEED = 520 * 1.65; // matches the server's SPEED_SCALE
const STEER_SPEED = 4; // lanes/s, matches the server
const EXTRAP_CAP_MS = 150;
const INPUT_HEARTBEAT_MS = 300;
const AIR_LIFT = 46; // world units at the top of a bump hop
const SLING_PULLBACK = 60;

const ITEM_NAMES = { solar: 'Sunshine', fire: 'Fire Blast', rain: 'Rain Cloud' };

function mod(a, n) {
  return ((a % n) + n) % n;
}

export default class PlayScene extends Phaser.Scene {
  constructor() {
    super({ key: 'PlayScene' });
  }

  create() {
    this.net = this.game.net;
    this.myId = this.net.playerId;
    this.static = this.net.staticState;
    this._listeners = [];
    this.cars = new Map(); // pid -> render state
    this.inputState = { gas: false, brake: false, steer: 0 };
    this.touchHeld = { LEFT: false, RIGHT: false, UP: false, DOWN: false };
    this.inputSeq = 0;
    this.lastInputSentAt = 0;
    this.prevState = null;
    this.lastCountdownNum = null;
    this.lastStateSeen = null;

    this.bgG = this.add.graphics().setDepth(0);
    this.roadG = this.add.graphics().setDepth(2);
    this.signG = this.add.graphics().setDepth(4);
    this.worldG = this.add.graphics().setDepth(10);
    this.frontG = this.add.graphics().setDepth(20);
    this.fxG = this.add.graphics().setDepth(70);
    this.signLabels = new TextPool(this, 5);
    this.tagLabels = new TextPool(this, 25);
    this.hud = new Hud(this);
    this.confetti = new Confetti();

    this.createInput();
    this.createTouchControls_();
    this.createItemButton();
    this.createWaitingBanner();
    this.createPodiumUI();
    this.createSetupUI();
    this.createStatusText();

    const unlock = () => sfx.ensureUnlocked();
    this.input.on('pointerdown', unlock);
    this.input.keyboard.on('keydown', unlock);

    this.listen(this.net, 'disconnected', () => this.statusText.setText('Disconnected — reload the page'));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this);
    this.scale.on('resize', this.layoutFixedUI, this);
    this.layoutFixedUI();
  }

  listen(target, type, handler) {
    target.addEventListener(type, handler);
    this._listeners.push({ target, type, handler });
  }

  shutdown() {
    for (const { target, type, handler } of this._listeners) target.removeEventListener(type, handler);
    this._listeners = [];
    this.scale.off('resize', this.layoutFixedUI, this);
    sfx.stopEngine();
  }

  // ---------- state helpers ----------

  get state() {
    return this.net.latestState;
  }

  me() {
    return this.state?.players?.[this.myId] ?? null;
  }

  track() {
    return this.static.tracks[this.state?.trackId] ?? Object.values(this.static.tracks)[0];
  }

  renderDistOf(pid) {
    return this.cars.get(pid)?.rd;
  }

  // ---------- input ----------

  createInput() {
    const kb = this.input.keyboard;
    this.keys = kb.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.UP,
      down: Phaser.Input.Keyboard.KeyCodes.DOWN,
      left: Phaser.Input.Keyboard.KeyCodes.LEFT,
      right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
      w: Phaser.Input.Keyboard.KeyCodes.W,
      a: Phaser.Input.Keyboard.KeyCodes.A,
      s: Phaser.Input.Keyboard.KeyCodes.S,
      d: Phaser.Input.Keyboard.KeyCodes.D,
      space: Phaser.Input.Keyboard.KeyCodes.SPACE,
      x: Phaser.Input.Keyboard.KeyCodes.X,
      p: Phaser.Input.Keyboard.KeyCodes.P,
      esc: Phaser.Input.Keyboard.KeyCodes.ESC,
      enter: Phaser.Input.Keyboard.KeyCodes.ENTER,
    });
  }

  createTouchControls_() {
    this.touchEnabled = isTouchDevice();
    if (!this.touchEnabled) return;
    this.touch = createTouchControls(this, {
      onDirDown: (dir) => this.onTouchDir(dir, true),
      onDirUp: (dir) => this.onTouchDir(dir, false),
      onPause: () => this.togglePause(),
      alpha: 0.7,
      margin: 24,
      nativeTouchDirections: true,
      nativeTouchHitSlop: 12,
    });
  }

  onTouchDir(dir, down) {
    if (!(dir in this.touchHeld)) return;
    this.touchHeld[dir] = down;
    this.syncInput(true);
  }

  canDrive() {
    const me = this.me();
    return Boolean(me && !me.paused && (this.state.phase === 'racing' || this.state.phase === 'finished'));
  }

  itemEvent() {
    if (!this.canDrive()) return;
    this.sendInput({ item: true });
  }

  sendInput(extra = {}) {
    this.inputSeq += 1;
    this.lastInputSentAt = Date.now();
    this.net.send('input', { ...this.inputState, ...extra, seq: this.inputSeq });
  }

  syncInput(force = false) {
    const k = this.keys;
    const drive = this.canDrive();
    const gas = drive && (k.right.isDown || k.d.isDown || this.touchHeld.RIGHT);
    const brake = drive && (k.left.isDown || k.a.isDown || this.touchHeld.LEFT);
    const up = drive && (k.up.isDown || k.w.isDown || this.touchHeld.UP);
    const down = drive && (k.down.isDown || k.s.isDown || this.touchHeld.DOWN);
    const steer = up === down ? 0 : (up ? -1 : 1);
    const prev = this.inputState;
    const changed = gas !== prev.gas || brake !== prev.brake || steer !== prev.steer;
    this.inputState = { gas, brake, steer };
    const racing = this.state?.phase === 'racing' || this.state?.phase === 'finished';
    if (changed || force || (racing && Date.now() - this.lastInputSentAt > INPUT_HEARTBEAT_MS)) {
      this.sendInput();
    }
  }

  handleKeys() {
    const JD = Phaser.Input.Keyboard.JustDown;
    const k = this.keys;
    if (JD(k.p) || JD(k.esc)) this.togglePause();
    if (this.me()?.paused) {
      if (JD(k.enter)) this.net.send('resume');
      return;
    }
    if (JD(k.space) || JD(k.x)) this.itemEvent();
  }

  togglePause() {
    const me = this.me();
    if (!me) return;
    this.net.send(me.paused ? 'resume' : 'pause');
  }

  // ---------- fixed UI ----------

  createStatusText() {
    this.statusText = this.add.text(0, 0, '', {
      fontFamily: 'Arial, sans-serif', fontSize: '14px', color: '#ffffff', stroke: '#111827', strokeThickness: 4,
    }).setOrigin(0, 1).setDepth(61);
    this.helpText = this.add.text(0, 0, this.touchEnabled ? '' : '→ gas   ← brake   ↑ ↓ steer   Space item   P pause', {
      fontFamily: 'Arial, sans-serif', fontSize: '14px', color: '#ffffff', stroke: '#111827', strokeThickness: 4,
    }).setOrigin(0.5, 1).setDepth(61);
    if (!this.touchEnabled) {
      this.pauseBtn = this.makeButton(0, 0, 'Pause', () => this.togglePause(), { size: 18, bg: '#e5e7eb' })
        .setDepth(61);
    }
  }

  createItemButton() {
    const r = this.touchEnabled ? 54 : 40;
    this.itemBtn = this.add.container(0, 0).setDepth(62);
    this.itemBtnG = this.add.graphics();
    this.itemBtnLabel = this.add.text(0, r + 12, 'ITEM', {
      fontFamily: 'Arial, sans-serif', fontSize: '14px', fontStyle: 'bold', color: '#ffffff', stroke: '#111827', strokeThickness: 4,
    }).setOrigin(0.5);
    const hit = this.add.circle(0, 0, r + 6, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => this.itemEvent());
    this.itemBtn.add([this.itemBtnG, this.itemBtnLabel, hit]);
    this.itemBtnR = r;
  }

  drawItemButton(me) {
    const g = this.itemBtnG;
    const r = this.itemBtnR;
    g.clear();
    const has = Boolean(me?.heldItem);
    g.fillStyle(has ? 0xf59e0b : 0x64748b, has ? 0.95 : 0.55);
    g.fillCircle(0, 0, r);
    g.lineStyle(4, 0xffffff, has ? 1 : 0.6);
    g.strokeCircle(0, 0, r);
    if (has) drawItemIcon(g, me.heldItem, 0, 0, r * 1.2);
    const label = has ? (ITEM_NAMES[me.heldItem] ?? 'ITEM') : 'ITEM';
    if (this.itemBtnLabel.text !== label) this.itemBtnLabel.setText(label);
  }

  layoutFixedUI() {
    const { width: W, height: H } = this.scale;
    this.statusText?.setPosition(12, H - 8);
    this.helpText?.setPosition(W / 2, H - 8);
    this.pauseBtn?.setPosition(W - 60, 12 + Math.min(210, Math.max(120, W * 0.2)) * 0.7 + 30);
    const r = this.itemBtnR ?? 50;
    this.itemBtn?.setPosition(r + 24, H - r - 40);
    this.layoutSetupUI();
    this.layoutPodium();
    this.waitBanner?.setPosition(W / 2, H * 0.3);
  }

  makeButton(x, y, label, onClick, { size = 22, bg = '#facc15', color = '#111827', padX = 16, padY = 8 } = {}) {
    const t = this.add.text(x, y, label, {
      fontFamily: 'Arial, sans-serif', fontSize: `${size}px`, fontStyle: 'bold', color, backgroundColor: bg,
      padding: { x: padX, y: padY },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    t.on('pointerdown', () => {
      sfx.ensureUnlocked();
      onClick();
    });
    t._bg = bg;
    return t;
  }

  setSelected(btn, selected, enabled = true) {
    btn.setBackgroundColor(selected ? '#facc15' : '#cbd5e1');
    btn.setAlpha(enabled ? 1 : 0.4);
    if (enabled) btn.setInteractive({ useHandCursor: true });
    else btn.disableInteractive();
  }

  // ---------- waiting banner (ready on the grid) ----------

  createWaitingBanner() {
    this.waitBanner = this.add.container(0, 0).setDepth(80).setVisible(false);
    const bg = this.add.rectangle(0, 0, 440, 130, 0x111827, 0.8).setStrokeStyle(3, 0xffffff);
    const txt = this.add.text(0, -30, 'Waiting for the other racers…', {
      fontFamily: 'Arial, sans-serif', fontSize: '22px', fontStyle: 'bold', color: '#ffffff',
    }).setOrigin(0.5);
    const startNow = this.makeButton(0, 26, 'Start now! 🏁', () => this.net.send('start_now'), { bg: '#22c55e', color: '#ffffff' });
    this.waitBanner.add([bg, txt, startNow]);
  }

  // ---------- setup / pause overlay ----------

  createSetupUI() {
    const c = this.add.container(0, 0).setDepth(100).setVisible(false);
    this.setup = c;
    const PW = 800;
    const PH = 600;
    this.setupSize = { PW, PH };
    c.add(this.add.rectangle(0, 0, PW, PH, 0xffffff, 0.96).setStrokeStyle(4, 0x111827));
    this.setupTitle = this.add.text(0, -PH / 2 + 34, 'RACE SETUP', {
      fontFamily: 'Arial, sans-serif', fontSize: '34px', fontStyle: 'bold', color: '#ef4444', stroke: '#111827', strokeThickness: 3,
    }).setOrigin(0.5);
    c.add(this.setupTitle);

    const rowLabel = (y, text) => c.add(this.add.text(-PW / 2 + 24, y, text, {
      fontFamily: 'Arial, sans-serif', fontSize: '18px', fontStyle: 'bold', color: '#111827',
    }).setOrigin(0, 0.5));

    // Car type row (drawn icons)
    const carY = -170;
    rowLabel(carY, 'Car');
    this.carButtons = this.static.carTypes.map((type, i) => {
      const x = -190 + i * 150;
      const bg = this.add.rectangle(x, carY, 138, 96, 0xcbd5e1).setStrokeStyle(3, 0x111827)
        .setInteractive({ useHandCursor: true });
      bg.on('pointerdown', () => this.net.send('select_car', { carType: type }));
      const g = this.add.graphics();
      const label = this.add.text(x, carY + 34, CAR_LABELS[type] ?? type, {
        fontFamily: 'Arial, sans-serif', fontSize: '14px', fontStyle: 'bold', color: '#111827',
      }).setOrigin(0.5);
      c.add([bg, g, label]);
      return { type, bg, g, x, y: carY };
    });

    // Color row
    const colorY = -68;
    rowLabel(colorY, 'Color');
    this.colorButtons = this.static.colors.map((color, i) => {
      const x = -190 + i * 90;
      const ring = this.add.circle(x, colorY, 30, 0x111827, 0);
      const sw = this.add.circle(x, colorY, 24, hexToInt(this.static.colorHex[color])).setStrokeStyle(3, 0x111827)
        .setInteractive({ useHandCursor: true });
      sw.on('pointerdown', () => this.net.send('select_color', { color }));
      c.add([ring, sw]);
      return { color, ring, sw };
    });

    // Track row
    const trackY = 6;
    rowLabel(trackY, 'Track');
    this.trackButtons = this.static.trackIds.map((id, i) => {
      const btn = this.makeButton(-150 + i * 220, trackY, this.static.tracks[id].name, () => this.net.send('select_track', { trackId: id }), { size: 18 });
      c.add(btn);
      return { id, btn };
    });
    const soon = this.makeButton(-150 + this.static.trackIds.length * 220, trackY, '??? soon', () => {}, { size: 18, bg: '#e5e7eb', color: '#64748b' });
    soon.disableInteractive();
    c.add(soon);

    // Laps row
    const lapsY = 70;
    rowLabel(lapsY, 'Laps');
    this.lapButtons = this.static.lapOptions.map((n, i) => {
      const btn = this.makeButton(-190 + i * 90, lapsY, String(n), () => this.net.send('set_laps', { laps: n }), { size: 20 });
      c.add(btn);
      return { n, btn };
    });

    // Computer cars row
    const botY = 134;
    rowLabel(botY, 'Computer cars');
    const minus = this.makeButton(-30, botY, '−', () => this.net.send('remove_bot'), { size: 24, bg: '#cbd5e1' });
    this.botCountText = this.add.text(30, botY, '0', {
      fontFamily: 'Arial, sans-serif', fontSize: '24px', fontStyle: 'bold', color: '#111827',
    }).setOrigin(0.5);
    const plus = this.makeButton(90, botY, '+', () => this.net.send('add_bot', {}), { size: 24, bg: '#cbd5e1' });
    c.add([minus, this.botCountText, plus]);

    // Sounds row
    const soundY = 194;
    rowLabel(soundY, 'Sounds');
    this.soundOn = this.makeButton(-150, soundY, 'On', () => { sfx.setEnabled(true); sfx.ensureUnlocked(); this.refreshSetupUI(true); }, { size: 18 });
    this.soundOff = this.makeButton(-70, soundY, 'Off', () => { sfx.setEnabled(false); this.refreshSetupUI(true); }, { size: 18 });
    c.add([this.soundOn, this.soundOff]);

    // Bottom buttons
    const by = PH / 2 - 50;
    this.startBtn = this.makeButton(-150, by, 'Ready! ▶', () => this.net.send('resume'), { size: 28, bg: '#22c55e', color: '#ffffff', padX: 26, padY: 10 });
    this.startNowBtn = this.makeButton(110, by, 'Start now 🏁', () => this.net.send('start_now'), { size: 22, bg: '#0ea5e9', color: '#ffffff' });
    this.newRaceBtn = this.makeButton(110, by, 'New Race', () => this.net.send('restart'), { size: 22, bg: '#f97316', color: '#ffffff' });
    c.add([this.startBtn, this.startNowBtn, this.newRaceBtn]);

    this.layoutSetupUI();
  }

  layoutSetupUI() {
    if (!this.setup) return;
    const { width: W, height: H } = this.scale;
    const { PW, PH } = this.setupSize;
    const s = Math.min(1, (W - 16) / PW, (H - 16) / PH);
    this.setup.setScale(s);
    this.setup.setPosition(W / 2, H / 2);
  }

  refreshSetupUI(force = false) {
    const state = this.state;
    const me = this.me();
    if (!state || !me) return;
    const key = `${state.phase}|${me.paused}|${me.carType}|${me.color}|${state.trackId}|${state.laps}|${this.botCount(state)}|${sfx.getEnabled()}|${me.dist <= 0}`;
    if (!force && key === this._setupKey) return;
    this._setupKey = key;

    const grid = state.phase === 'grid';
    const joining = !grid && me.dist <= 0 && !me.finished;
    this.setupTitle.setText(grid ? 'RACE SETUP' : (joining ? 'JOIN THE RACE!' : 'PAUSED'));
    this.startBtn.setText(grid ? 'Ready! ▶' : (joining ? 'Go! ▶' : 'Resume ▶'));
    this.startNowBtn.setVisible(grid);
    this.newRaceBtn.setVisible(!grid);

    const meColor = hexToInt(this.static.colorHex[me.color]);
    for (const b of this.carButtons) {
      const sel = b.type === me.carType;
      b.bg.setFillStyle(sel ? 0xfacc15 : 0xe2e8f0);
      b.g.clear();
      const k = b.type === 'semi' ? 0.62 : 0.78;
      drawCar(b.g, b.type, b.x, b.y + 18, k, meColor, { wheelAngle: 0 });
    }
    for (const b of this.colorButtons) {
      b.ring.setStrokeStyle(4, 0x111827, b.color === me.color ? 1 : 0);
      b.sw.setScale(b.color === me.color ? 1.1 : 0.9);
    }
    for (const b of this.trackButtons) this.setSelected(b.btn, b.id === state.trackId, grid);
    for (const b of this.lapButtons) this.setSelected(b.btn, b.n === state.laps, grid);
    this.botCountText.setText(String(this.botCount(state)));
    this.setSelected(this.soundOn, sfx.getEnabled());
    this.setSelected(this.soundOff, !sfx.getEnabled());
  }

  botCount(state) {
    return Object.values(state.players ?? {}).filter((p) => p.connected && p.bot).length;
  }

  // ---------- podium ----------

  createPodiumUI() {
    this.podium = this.add.container(0, 0).setDepth(90).setVisible(false);
    this.podiumG = this.add.graphics();
    this.podiumTitle = this.add.text(0, -190, '🏆 RESULTS 🏆', {
      fontFamily: 'Arial, sans-serif', fontSize: '36px', fontStyle: 'bold', color: '#facc15', stroke: '#111827', strokeThickness: 6,
    }).setOrigin(0.5);
    this.podiumRows = [0, 1, 2, 3].map((i) => this.add.text(30, -110 + i * 66, '', {
      fontFamily: 'Arial, sans-serif', fontSize: '24px', fontStyle: 'bold', color: '#ffffff', stroke: '#111827', strokeThickness: 5,
    }).setOrigin(0, 0.5));
    this.raceAgainBtn = this.makeButton(0, 180, 'Race Again! 🏁', () => this.net.send('restart'), { size: 28, bg: '#22c55e', color: '#ffffff', padX: 26, padY: 10 });
    this.podium.add([this.podiumG, this.podiumTitle, ...this.podiumRows, this.raceAgainBtn]);
    this.layoutPodium();
  }

  layoutPodium() {
    if (!this.podium) return;
    const { width: W, height: H } = this.scale;
    this.podium.setPosition(W / 2, H / 2);
    this.podium.setScale(Math.min(1, (W - 16) / 620, (H - 16) / 460));
  }

  refreshPodium(state) {
    const g = this.podiumG;
    g.clear();
    g.fillStyle(0x111827, 0.85);
    g.fillRoundedRect(-300, -225, 600, 450, 24);
    g.lineStyle(4, 0xfacc15, 1);
    g.strokeRoundedRect(-300, -225, 600, 450, 24);
    const racers = Object.values(state.players).filter((p) => p.connected).sort((a, b) => a.place - b.place);
    const medal = [0xfacc15, 0xd1d5db, 0xd97706, 0x60a5fa];
    this.podiumRows.forEach((row, i) => {
      const p = racers[i];
      if (!p) {
        row.setText('');
        return;
      }
      const y = -110 + i * 66;
      g.fillStyle(medal[i] ?? 0x60a5fa, 1);
      g.fillCircle(-250, y, 22);
      drawCar(g, p.carType, -150, y + 22, p.carType === 'semi' ? 0.45 : 0.55, hexToInt(this.static.colorHex[p.color]), {});
      const who = p.id === this.myId ? 'You' : (p.bot ? `CPU ${p.id}` : `Player ${p.id}`);
      const time = p.finished ? `${(p.finishTimeMs / 1000).toFixed(1)}s` : 'still racing';
      row.setText(`${ordinal(p.place)}  ${who}   ${time}`);
      row.setX(-60);
    });
  }

  // ---------- main loop ----------

  update(time, delta) {
    const state = this.state;
    if (!state || !this.static) return;
    const dt = Math.min(0.1, delta / 1000);
    const serverNow = this.net.serverNow();
    const me = this.me();
    const track = this.track();
    const L = track.lapLength;

    this.handleKeys();
    this.syncInput();

    // Render positions (extrapolated + smoothed).
    const since = Math.min(EXTRAP_CAP_MS, Date.now() - this.net.stateReceivedAt) / 1000;
    const moving = state.phase === 'racing' || state.phase === 'finished';
    for (const p of Object.values(state.players)) {
      if (!p.connected) {
        this.cars.delete(p.id);
        continue;
      }
      let rc = this.cars.get(p.id);
      const held = serverNow < p.slingUntil;
      const target = p.dist + (moving && !p.paused && !held ? p.speed * since : 0);
      if (!rc) {
        rc = { rd: target, laneF: p.lane, wheel: 0 };
        this.cars.set(p.id, rc);
      }
      const diff = target - rc.rd;
      if (Math.abs(diff) > 600) rc.rd = target;
      else rc.rd += diff * Math.min(1, dt * 14);
      // Own car: predict steering from local input so it feels immediate.
      let laneTarget = p.lane;
      if (p.id === this.myId && moving && !p.paused && !held && serverNow >= p.airUntil) {
        laneTarget = Math.max(0, Math.min(2, p.lane + this.inputState.steer * STEER_SPEED * since));
      }
      rc.laneF += (laneTarget - rc.laneF) * Math.min(1, dt * 18);
      rc.wheel += (moving && !p.paused ? p.speed : 0) * dt / 11;
    }

    const myRc = this.cars.get(this.myId);
    const camDist = myRc?.rd ?? 0;
    const view = this.buildView(camDist, L);

    // Background + road
    this.bgG.clear();
    drawBackground(this.bgG, view, track.theme, time);
    this.roadG.clear();
    drawRoad(this.roadG, view, track);
    this.signG.clear();
    this.signLabels.begin();
    for (const l of drawRoadside(this.signG, view, track)) {
      this.signLabels.add(l.text, l.x, l.y, { size: l.size, color: l.color, stroke: l.stroke });
    }
    this.signLabels.end();
    drawTunnelBack(this.roadG, view, track, time);

    // Cars + lane objects, far lane first
    const g = this.worldG;
    g.clear();
    const carScreen = this.buildCarScreen(state, view, serverNow, L, track);
    const heldCars = carScreen.filter((c) => c.held).map((c) => ({
      lane: Math.round(c.laneF), x: c.x, rearX: c.x - 60 * c.kk, rearY: c.groundY - 25 * c.kk,
    }));
    for (let lane = 0; lane < 3; lane += 1) {
      drawLaneObjects(g, view, state, track, lane, serverNow, time, heldCars);
      for (const c of carScreen) {
        if (Math.round(c.laneF) !== lane) continue;
        if (c.x < -300 || c.x > view.W + 300) continue;
        this.drawOneCar(g, c, serverNow, time);
      }
    }
    this.frontG.clear();
    drawFlyingCones(this.frontG, view, state, serverNow);
    drawTunnelFront(this.frontG, view, track, track.theme);

    // Name tags
    this.tagLabels.begin();
    for (const c of carScreen) {
      if (c.x < -100 || c.x > view.W + 100) continue;
      const tagY = c.groundY - c.liftPx - 92 * c.kk - (c.fx.rain ? 70 * c.kk : 0);
      this.tagLabels.add(c.tag, c.x, tagY, {
        size: c.mine ? 18 : 14, color: c.mine ? '#facc15' : '#ffffff', stroke: '#111827',
      });
    }
    this.tagLabels.end();

    this.hud.update({ state, me, track, view, serverNow, colorHex: this.static.colorHex, carScreen });
    this.drawItemButton(me);
    this.fxG.clear();
    this.confetti.update(this.fxG, dt);

    this.updateOverlays(state, me, serverNow);
    this.playEvents(state, me, serverNow);
    sfx.updateEngine((myRc && me ? me.speed : 0) / BASE_MAX_SPEED, moving && me && !me.paused);
    this.prevState = state;
  }

  buildView(camDist, L) {
    const { width: W, height: H } = this.scale;
    const k = Math.max(0.45, Math.min(1.4, Math.min(W / 1000, H / 640)));
    const horizonY = H * 0.42;
    const roadTop = H * 0.56;
    const roadBottom = H * 0.95;
    const laneH = (roadBottom - roadTop) / 3;
    const anchorX = W * 0.22; // more road ahead at race speed
    return {
      W, H, k, camDist, anchorX, L, horizonY, roadTop, roadBottom, laneH,
      itemRespawnMs: this.static.timings?.itemRespawnMs,
      groundY: (l) => roadTop + laneH * (l + 0.8),
      laneK: (l) => k * (0.86 + 0.07 * l),
      dx: (d) => anchorX + (d - camDist) * k,
      sx: (s) => anchorX + (mod(s - camDist + L / 2, L) - L / 2) * k,
    };
  }

  buildCarScreen(state, view, serverNow, L, track) {
    const out = [];
    const airMs = this.static.timings?.bumpAirMs ?? 200;
    const holdMs = this.static.timings?.slingHoldMs ?? 400;
    for (const p of Object.values(state.players)) {
      const rc = this.cars.get(p.id);
      if (!p.connected || !rc) continue;
      const kk = view.laneK(rc.laneF);
      let lift = 0;
      if (serverNow < p.airUntil) {
        const prog = 1 - (p.airUntil - serverNow) / airMs;
        lift = Math.sin(Math.PI * Math.max(0, Math.min(1, prog))) * AIR_LIFT;
      }
      const held = serverNow < p.slingUntil;
      let pull = 0;
      if (held) {
        const prog = 1 - (p.slingUntil - serverNow) / holdMs;
        pull = SLING_PULLBACK * Math.sin(Math.max(0, Math.min(1, prog)) * Math.PI / 2);
      }
      // Cars a lap ahead/behind still draw at their physical spot on the loop.
      const x = view.sx(mod(rc.rd, L)) - pull * kk;
      const mine = p.id === this.myId;
      out.push({
        p,
        mine,
        x,
        laneF: rc.laneF,
        groundY: view.groundY(rc.laneF),
        kk,
        liftPx: lift * kk,
        held,
        paused: p.paused,
        color: p.color,
        wheel: rc.wheel,
        inTunnel: inZone(track.tunnels, mod(rc.rd, L)),
        tag: mine ? 'YOU' : (p.bot ? 'CPU' : `P${p.id}`),
        y: view.groundY(rc.laneF),
        fx: {
          solar: serverNow < p.solarUntil,
          fire: serverNow < p.fireUntil,
          sling: serverNow < p.slingBoostUntil,
          rain: serverNow < p.rainUntil,
        },
      });
    }
    // Far lane first; within a lane, the local car last (on top).
    out.sort((a, b) => a.laneF - b.laneF || (a.mine - b.mine));
    return out;
  }

  drawOneCar(g, c, serverNow, time) {
    const color = hexToInt(this.static.colorHex[c.color]);
    drawCarUnderFx(g, c, c.fx, time);
    const bob = Math.sin(time / 90 + c.p.id) * (c.p.speed > 20 ? 1.2 : 0.3);
    drawCar(g, c.p.carType, c.x, c.groundY - c.liftPx, c.kk, color, {
      wheelAngle: c.wheel,
      bob,
      alpha: c.paused ? 0.4 : 1,
      silhouette: c.inTunnel,
      lights: c.inTunnel,
    });
    drawCarOverFx(g, c, c.fx, time);
  }

  // ---------- overlays ----------

  updateOverlays(state, me, serverNow) {
    if (!me) return;
    const showSetup = me.paused;
    this.setup.setVisible(showSetup);
    if (showSetup) this.refreshSetupUI();

    const showPodium = state.phase === 'finished' && !me.paused;
    if (showPodium && (!this.podium.visible || state !== this._podiumState)) {
      this._podiumState = state;
      this.refreshPodium(state);
    }
    this.podium.setVisible(showPodium);

    this.waitBanner.setVisible(state.phase === 'grid' && !me.paused);

    // Center messages
    let center = '';
    let sub = '';
    if (state.phase === 'racing' && serverNow - state.raceStartedAt < 1200) center = 'GO!';
    else if (state.phase === 'countdown') center = String(Math.max(1, Math.ceil((state.countdownEndsAt - serverNow) / 1000)));
    else if (state.phase === 'racing' && me.finished) {
      center = `You finished ${ordinal(me.place)}!`;
      sub = 'Waiting for the others…';
    } else if (state.phase === 'racing' && serverNow < me.rainUntil) {
      sub = 'Rain cloud! Slow…';
    }
    if (showSetup || showPodium) {
      center = '';
      sub = '';
    }
    this.hud.setCenter(center, sub);
  }

  // ---------- sounds / celebrations from state changes ----------

  playEvents(state, me, serverNow) {
    const prev = this.prevState;
    if (!prev || prev === state || !me) {
      this.lastStateSeen = state;
      return;
    }
    if (this.lastStateSeen === state) return;
    this.lastStateSeen = state;
    const pm = prev.players?.[this.myId];
    if (!pm) return;

    // Countdown beeps
    if (state.phase === 'countdown') {
      const n = Math.max(1, Math.ceil((state.countdownEndsAt - serverNow) / 1000));
      if (n !== this.lastCountdownNum) {
        this.lastCountdownNum = n;
        sfx.playBeep(false);
      }
    } else if (state.phase === 'racing' && prev.phase === 'countdown') {
      this.lastCountdownNum = null;
      sfx.playBeep(true);
    }

    if (!pm.heldItem && me.heldItem) sfx.playPickup();
    if (me.lastItemUsedAt && me.lastItemUsedAt !== pm.lastItemUsedAt) {
      if (me.lastItemUsed === 'solar') sfx.playSparkle();
      else if (me.lastItemUsed === 'fire') sfx.playWhoosh();
      else sfx.playPickup();
    }
    if (me.rainUntil > pm.rainUntil && me.rainUntil > serverNow) sfx.playWahWah();
    if (me.airUntil > pm.airUntil) sfx.playBump();
    if (me.slingBoostUntil > pm.slingBoostUntil) sfx.playTwang();
    if (me.lastBumpAt > pm.lastBumpAt) sfx.playCarBump();

    const prevCones = new Map((prev.cones ?? []).map((c) => [c.id, c.knockedAt]));
    for (const c of state.cones ?? []) {
      if (c.knockedAt && prevCones.get(c.id) !== c.knockedAt && c.hitBy === this.myId) {
        sfx.playBoing();
        break;
      }
    }

    const { width: W, height: H } = this.scale;
    if (me.finished && !pm.finished) {
      sfx.playFanfare();
      this.confetti.burst(W * 0.3, H * 0.5, 60);
    }
    if (state.phase === 'finished' && prev.phase !== 'finished') {
      this.confetti.celebrate(this, W, H);
    }
  }
}
