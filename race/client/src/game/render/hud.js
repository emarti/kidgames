// HUD: lap/place, held item, minimap, countdown lights, off-screen arrows.

import { drawItemIcon } from './road.js';

export function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

// Reusable Text objects for per-frame labels.
export class TextPool {
  constructor(scene, depth) {
    this.scene = scene;
    this.depth = depth;
    this.items = [];
    this.used = 0;
  }

  begin() {
    this.used = 0;
  }

  add(text, x, y, { size = 14, color = '#ffffff', stroke = null, origin = 0.5 } = {}) {
    let t = this.items[this.used];
    if (!t) {
      t = this.scene.add.text(0, 0, '', { fontFamily: 'Arial, sans-serif', fontStyle: 'bold' }).setDepth(this.depth);
      this.items.push(t);
    }
    this.used += 1;
    t.setText(text);
    t.setFontSize(size);
    t.setColor(color);
    t.setStroke(stroke ?? '#000000', stroke ? 4 : 0);
    t.setOrigin(origin);
    t.setPosition(x, y);
    t.setVisible(true);
    return t;
  }

  end() {
    for (let i = this.used; i < this.items.length; i += 1) this.items[i].setVisible(false);
  }
}

function polylineCumulative(path) {
  const cum = [0];
  let total = 0;
  for (let i = 1; i <= path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i % path.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
    cum.push(total);
  }
  return { cum, total };
}

function pointAlong(path, cumInfo, frac) {
  const target = (((frac % 1) + 1) % 1) * cumInfo.total;
  const { cum } = cumInfo;
  for (let i = 1; i < cum.length; i += 1) {
    if (cum[i] >= target) {
      const a = path[i - 1];
      const b = path[i % path.length];
      const t = (target - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
  }
  return path[0];
}

const STYLE = { fontFamily: 'Arial, sans-serif', fontStyle: 'bold', stroke: '#111827', strokeThickness: 6 };

export class Hud {
  constructor(scene) {
    this.scene = scene;
    this.g = scene.add.graphics().setDepth(60);
    this.lapText = scene.add.text(16, 12, '', { ...STYLE, fontSize: '26px', color: '#ffffff' }).setDepth(61);
    this.placeText = scene.add.text(16, 44, '', { ...STYLE, fontSize: '48px', color: '#facc15' }).setDepth(61);
    this.centerText = scene.add.text(0, 0, '', { ...STYLE, fontSize: '64px', color: '#ffffff', align: 'center' })
      .setOrigin(0.5).setDepth(62);
    this.subText = scene.add.text(0, 0, '', { ...STYLE, fontSize: '22px', color: '#ffffff', align: 'center', strokeThickness: 5 })
      .setOrigin(0.5).setDepth(62);
    this.itemLabel = scene.add.text(0, 0, 'ITEM', { ...STYLE, fontSize: '13px', color: '#ffffff', strokeThickness: 3 })
      .setOrigin(0.5).setDepth(61);
    this.labels = new TextPool(scene, 61);
    this._mapCache = null;
  }

  minimapInfo(track) {
    if (this._mapCache?.id !== track.id) {
      this._mapCache = { id: track.id, ...polylineCumulative(track.minimapPath) };
    }
    return this._mapCache;
  }

  update({ state, me, track, view, serverNow, colorHex, carScreen }) {
    const g = this.g;
    g.clear();
    this.labels.begin();
    const { W, H } = view;

    // Lap + place
    if (me && state.phase !== 'grid') {
      const lap = Math.max(1, Math.min(state.laps, me.lap + 1));
      this.lapText.setText(me.finished ? 'FINISHED!' : `Lap ${lap}/${state.laps}`);
      this.placeText.setText(ordinal(me.place ?? 1));
    } else {
      this.lapText.setText(state.phase === 'grid' ? `${track.name} · ${state.laps} laps` : '');
      this.placeText.setText('');
    }

    // Held item slot
    const slotX = 16;
    const slotY = 110;
    const slot = 64;
    g.fillStyle(0x111827, 0.55);
    g.fillRoundedRect(slotX, slotY, slot, slot, 12);
    g.lineStyle(3, 0xffffff, 0.9);
    g.strokeRoundedRect(slotX, slotY, slot, slot, 12);
    if (me?.heldItem) {
      const pulse = 1 + 0.08 * Math.sin(serverNow / 150);
      drawItemIcon(g, me.heldItem, slotX + slot / 2, slotY + slot / 2, 46 * pulse);
    }
    this.itemLabel.setPosition(slotX + slot / 2, slotY + slot + 10);

    this.drawMinimap(g, state, track, W, colorHex);
    this.drawArrows(g, view, carScreen, colorHex);
    this.drawCountdown(g, state, serverNow, W, H);

    this.labels.end();
  }

  drawMinimap(g, state, track, W, colorHex) {
    const mw = Math.min(210, Math.max(120, W * 0.2));
    const mh = mw * 0.7;
    const x0 = W - mw - 14;
    const y0 = 12;
    g.fillStyle(0x0f172a, 0.55);
    g.fillRoundedRect(x0, y0, mw, mh, 12);
    const pad = 12;
    const P = ([u, v]) => ({ x: x0 + pad + u * (mw - pad * 2), y: y0 + pad + v * (mh - pad * 2) });
    const pts = track.minimapPath.map(P);
    g.lineStyle(7, 0x334155, 1);
    g.strokePoints(pts, true);
    g.lineStyle(3, 0xe5e7eb, 1);
    g.strokePoints(pts, true);
    const info = this.minimapInfo(track);
    // Tunnel spans darker
    for (const z of track.tunnels ?? []) {
      const seg = [];
      for (let i = 0; i <= 8; i += 1) {
        seg.push(P(pointAlong(track.minimapPath, info, (z.s0 + ((z.s1 - z.s0) * i) / 8) / track.lapLength)));
      }
      g.lineStyle(4, 0x111827, 1);
      g.strokePoints(seg, false);
    }
    // Start line
    const sp = P(pointAlong(track.minimapPath, info, 0));
    g.fillStyle(0xffffff, 1);
    g.fillRect(sp.x - 2, sp.y - 6, 4, 12);
    // Car dots (local car last, on top)
    const players = Object.values(state.players ?? {}).filter((p) => p.connected);
    players.sort((a, b) => (a.id === this.scene.myId) - (b.id === this.scene.myId));
    for (const p of players) {
      const d = this.scene.renderDistOf?.(p.id) ?? p.dist;
      const pt = P(pointAlong(track.minimapPath, info, d / track.lapLength));
      const mine = p.id === this.scene.myId;
      g.fillStyle(parseInt((colorHex[p.color] ?? '#888888').slice(1), 16), p.paused ? 0.4 : 1);
      g.fillCircle(pt.x, pt.y, mine ? 7 : 5);
      g.lineStyle(2, mine ? 0xffffff : 0x111827, 1);
      g.strokeCircle(pt.x, pt.y, mine ? 7 : 5);
    }
  }

  drawArrows(g, view, carScreen, colorHex) {
    for (const c of carScreen ?? []) {
      if (c.mine || c.paused) continue;
      if (c.x >= -40 && c.x <= view.W + 40) continue;
      const left = c.x < 0;
      const ax = left ? 22 : view.W - 22;
      const ay = c.y - 34;
      const col = parseInt((colorHex[c.color] ?? '#888888').slice(1), 16);
      g.fillStyle(col, 0.95);
      g.lineStyle(2, 0x111827, 1);
      const pts = left
        ? [{ x: ax - 14, y: ay }, { x: ax + 8, y: ay - 14 }, { x: ax + 8, y: ay + 14 }]
        : [{ x: ax + 14, y: ay }, { x: ax - 8, y: ay - 14 }, { x: ax - 8, y: ay + 14 }];
      g.fillPoints(pts, true);
      g.strokePoints(pts, true);
      this.labels.add(c.tag, left ? ax + 24 : ax - 24, ay, { size: 13, color: '#ffffff', stroke: '#111827' });
    }
  }

  drawCountdown(g, state, serverNow, W, H) {
    let lit = 0;
    let go = false;
    let show = false;
    if (state.phase === 'countdown') {
      const remain = state.countdownEndsAt - serverNow;
      lit = Math.max(1, Math.min(3, 4 - Math.ceil(remain / 1000)));
      show = true;
    } else if (state.phase === 'racing' && serverNow - state.raceStartedAt < 1200) {
      go = true;
      show = true;
    }
    this.centerText.setPosition(W / 2, H * 0.3);
    this.subText.setPosition(W / 2, H * 0.3 + 52);
    if (!show) return;
    const bw = 210;
    const bh = 80;
    const bx = W / 2 - bw / 2;
    const by = H * 0.08;
    g.fillStyle(0x111827, 0.92);
    g.fillRoundedRect(bx, by, bw, bh, 16);
    for (let i = 0; i < 3; i += 1) {
      const cx = bx + 40 + i * 65;
      const cy = by + bh / 2;
      let col = 0x374151;
      if (go) col = 0x22c55e;
      else if (i < lit) col = 0xef4444;
      g.fillStyle(col, 1);
      g.fillCircle(cx, cy, 24);
    }
  }

  setCenter(text, sub = '') {
    if (this.centerText.text !== text) this.centerText.setText(text);
    if (this.subText.text !== sub) this.subText.setText(sub);
  }

  destroy() {
    this.g.destroy();
  }
}
