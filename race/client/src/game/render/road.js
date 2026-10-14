// Road surface, track features, lane objects (cones, items, slingshots), tunnels.
//
// `view` (built by PlayScene each frame):
//   W, H, k (px per world unit), camDist, anchorX, L (lap length),
//   horizonY, roadTop, roadBottom, laneH, groundY(lane), laneK(lane),
//   sx(s) -> screen x of lap position s (nearest wrap copy),
//   dx(dist) -> screen x of an absolute distance.

export const CONE_GRAVITY = 1100;
export const CONE_FLY_S = 1.6;

function visibleDistRange(view, margin = 300) {
  return [
    view.camDist - view.anchorX / view.k - margin,
    view.camDist + (view.W - view.anchorX) / view.k + margin,
  ];
}

// Screen span of a [s0, s1] zone (nearest copy, no wrap split).
export function zoneX(view, z) {
  const x0 = view.sx(z.s0);
  return [x0, x0 + (z.s1 - z.s0) * view.k];
}

function onScreen(view, x, pad = 200) {
  return x > -pad && x < view.W + pad;
}

export function inZone(zones, s) {
  return (zones ?? []).some((z) => s >= z.s0 && s <= z.s1);
}

export function drawRoad(g, view, track) {
  const { W, roadTop, roadBottom, laneH, k } = view;

  // Asphalt + shoulders
  g.fillStyle(0x4b5563, 1);
  g.fillRect(0, roadTop, W, roadBottom - roadTop);
  g.fillStyle(0x6b7280, 1);
  g.fillRect(0, roadTop, W, 6);
  g.fillStyle(0x22c55e, 1);
  g.fillRect(0, roadBottom, W, view.H - roadBottom);

  const [d0, d1] = visibleDistRange(view);

  // Lane dashes (world-anchored so they scroll)
  g.fillStyle(0xf8fafc, 0.85);
  const dash = 140;
  for (let d = Math.floor(d0 / dash) * dash; d < d1; d += dash) {
    const x = view.dx(d);
    for (let l = 1; l < 3; l += 1) {
      g.fillRect(x, roadTop + laneH * l - 2, 70 * k, 4);
    }
  }

  // Edge lines, and red/white kerbs in corners / banked turns
  g.fillStyle(0xffffff, 1);
  g.fillRect(0, roadTop + 6, W, 3);
  g.fillRect(0, roadBottom - 4, W, 4);
  const kerbZones = [...(track.corners ?? []), ...(track.banked ?? [])];
  const block = 40;
  for (const z of kerbZones) {
    const [x0, x1] = zoneX(view, z);
    if (x1 < -50 || x0 > W + 50) continue;
    let n = 0;
    for (let x = x0; x < x1; x += block * k, n += 1) {
      g.fillStyle(n % 2 ? 0xffffff : 0xef4444, 1);
      g.fillRect(x, roadTop + 2, block * k, 9);
      g.fillRect(x, roadBottom - 9, block * k, 9);
    }
  }

  // Start / finish: checkered band across the road
  const sfx = view.sx(0);
  if (onScreen(view, sfx)) {
    const sq = Math.max(6, 14 * k);
    const cols = 3;
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r * sq < roadBottom - roadTop; r += 1) {
        g.fillStyle((r + c) % 2 ? 0x111827 : 0xffffff, 1);
        g.fillRect(sfx + c * sq - (cols * sq) / 2, roadTop + r * sq, sq, Math.min(sq, roadBottom - roadTop - r * sq));
      }
    }
  }

  // Bumps: a striped hump in every lane
  for (const b of track.bumps ?? []) {
    const x = view.sx(b.s);
    if (!onScreen(view, x)) continue;
    for (let l = 0; l < 3; l += 1) {
      const y = view.groundY(l);
      const kk = view.laneK(l);
      g.fillStyle(0xfacc15, 1);
      g.fillEllipse(x, y, 70 * kk, 20 * kk);
      g.fillStyle(0x111827, 1);
      g.fillRect(x - 8 * kk, y - 9 * kk, 6 * kk, 9 * kk);
      g.fillRect(x + 8 * kk, y - 9 * kk, 6 * kk, 9 * kk);
      g.fillStyle(0x4b5563, 1);
      g.fillRect(x - 40 * kk, y, 80 * kk, 10 * kk);
    }
  }
}

// Signs and banners above the road; returns labels to render as text.
export function drawRoadside(g, view, track) {
  const labels = [];
  const { roadTop, horizonY } = view;
  const k = view.k;

  // Start/finish gantry
  const sfx = view.sx(0);
  if (onScreen(view, sfx, 300)) {
    const top = horizonY - 40;
    g.fillStyle(0x334155, 1);
    g.fillRect(sfx - 4, top, 8, roadTop - top);
    g.fillStyle(0xffffff, 1);
    g.fillRect(sfx - 90, top - 6, 180, 34);
    g.lineStyle(3, 0x111827, 1);
    g.strokeRect(sfx - 90, top - 6, 180, 34);
    labels.push({ text: 'START / FINISH', x: sfx, y: top + 11, size: 16, color: '#111827' });
  }

  // Corner warning signs
  for (const c of track.corners ?? []) {
    const x = view.sx(c.s0 - 120);
    if (!onScreen(view, x, 200)) continue;
    const y = roadTop - 12;
    g.lineStyle(4, 0x334155, 1);
    g.lineBetween(x, y, x, y - 60);
    g.fillStyle(0xfacc15, 1);
    g.fillRoundedRect(x - 46, y - 104, 92, 48, 8);
    g.lineStyle(3, 0x111827, 1);
    g.strokeRoundedRect(x - 46, y - 104, 92, 48, 8);
    // Chevrons
    g.fillStyle(0x111827, 1);
    for (let i = 0; i < 3; i += 1) {
      const cx = x - 22 + i * 18;
      g.fillTriangle(cx, y - 98, cx + 12, y - 90, cx, y - 82);
    }
    labels.push({ text: c.name || 'SLOW', x, y: y - 68, size: 12, color: '#111827' });
  }

  // Banked-turn banners
  for (const z of track.banked ?? []) {
    const [x0] = zoneX(view, z);
    if (!onScreen(view, x0, 200)) continue;
    labels.push({ text: 'BANKED TURN', x: x0 + 120 * k, y: roadTop - 20, size: 14, color: '#ffffff', stroke: '#111827' });
  }
  return labels;
}

// ---------- lane objects ----------

function drawConeShape(g, x, y, kk, rot = 0, alpha = 1) {
  // Cone ~30 units tall, base at (x, y).
  const pts = [
    [-14, 0], [14, 0], [5, 30], [-5, 30],
  ];
  const band = [[-9.5, 10], [9.5, 10], [7.5, 17], [-7.5, 17]];
  const tr = ([u, v]) => {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const lx = u * kk;
    const ly = -v * kk + 15 * kk;
    return { x: x + lx * c - ly * s, y: y - 15 * kk + lx * s + ly * c };
  };
  g.fillStyle(0xf97316, alpha);
  g.fillPoints(pts.map(tr), true);
  g.fillStyle(0xffffff, alpha);
  g.fillPoints(band.map(tr), true);
  g.fillStyle(0x1f2937, alpha);
  g.fillPoints([[-17, 0], [17, 0], [17, -3], [-17, -3]].map(tr), true);
}

export function drawItemIcon(g, kind, x, y, size, alpha = 1) {
  const s = size / 40;
  if (kind === 'solar') {
    // Little sun over a solar panel
    g.fillStyle(0xfde047, alpha);
    g.fillCircle(x + 8 * s, y - 10 * s, 8 * s);
    g.lineStyle(Math.max(1, 2 * s), 0xfacc15, alpha);
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI) / 4;
      g.lineBetween(x + 8 * s + Math.cos(a) * 10 * s, y - 10 * s + Math.sin(a) * 10 * s,
        x + 8 * s + Math.cos(a) * 14 * s, y - 10 * s + Math.sin(a) * 14 * s);
    }
    g.fillStyle(0x1d4ed8, alpha);
    g.fillPoints([
      { x: x - 16 * s, y: y + 14 * s }, { x: x + 10 * s, y: y + 14 * s },
      { x: x + 4 * s, y: y + 2 * s }, { x: x - 12 * s, y: y + 2 * s },
    ], true);
    g.lineStyle(Math.max(1, 1.2 * s), 0x93c5fd, alpha);
    g.lineBetween(x - 4 * s, y + 2 * s, x - 3 * s, y + 14 * s);
    g.lineBetween(x - 14 * s, y + 8 * s, x + 7 * s, y + 8 * s);
  } else if (kind === 'fire') {
    g.fillStyle(0xef4444, alpha);
    g.fillCircle(x, y + 6 * s, 11 * s);
    g.fillTriangle(x - 11 * s, y + 4 * s, x + 11 * s, y + 4 * s, x + 2 * s, y - 18 * s);
    g.fillStyle(0xf97316, alpha);
    g.fillCircle(x, y + 8 * s, 7.5 * s);
    g.fillTriangle(x - 7 * s, y + 6 * s, x + 7 * s, y + 6 * s, x + 1 * s, y - 9 * s);
    g.fillStyle(0xfde047, alpha);
    g.fillCircle(x, y + 10 * s, 4 * s);
  } else if (kind === 'rain') {
    g.fillStyle(0x64748b, alpha);
    g.fillCircle(x - 8 * s, y - 2 * s, 8 * s);
    g.fillCircle(x + 2 * s, y - 7 * s, 10 * s);
    g.fillCircle(x + 11 * s, y - 1 * s, 7 * s);
    g.fillRect(x - 8 * s, y - 2 * s, 19 * s, 8 * s);
    g.lineStyle(Math.max(1, 2 * s), 0x38bdf8, alpha);
    for (let i = 0; i < 3; i += 1) {
      const dx = (i - 1) * 8 * s;
      g.lineBetween(x + dx, y + 9 * s, x + dx - 3 * s, y + 17 * s);
    }
  }
}

// Things that live in one lane; drawn interleaved with cars for depth.
export function drawLaneObjects(g, view, state, track, lane, serverNow, timeMs, heldCars) {
  const y = view.groundY(lane);
  const kk = view.laneK(lane);

  // Slingshots (posts + band)
  for (const sl of track.slingshots ?? []) {
    if (!sl.lanes.includes(lane)) continue;
    const x = view.sx(sl.s) + 70 * kk;
    if (!onScreen(view, x)) continue;
    const top = y - 70 * kk;
    g.lineStyle(Math.max(2, 7 * kk), 0x92400e, 1);
    g.lineBetween(x, y, x, top + 20 * kk);
    g.lineBetween(x, top + 20 * kk, x - 12 * kk, top);
    g.lineBetween(x, top + 20 * kk, x + 12 * kk, top);
    // Band: stretched back to a held car, otherwise slack.
    const held = heldCars?.find((h) => h.lane === lane && Math.abs(h.x - (x - 70 * kk)) < 220 * kk);
    g.lineStyle(Math.max(2, 4 * kk), 0xdc2626, 1);
    if (held) {
      g.lineBetween(x - 12 * kk, top, held.rearX, held.rearY);
      g.lineBetween(x + 12 * kk, top, held.rearX, held.rearY);
    } else {
      g.lineBetween(x - 12 * kk, top, x - 30 * kk, top + 30 * kk);
      g.lineBetween(x - 30 * kk, top + 30 * kk, x + 12 * kk, top);
    }
  }

  // Item pickups
  for (const spot of state.itemSpots ?? []) {
    const slot = spot.lanes?.[lane];
    if (!slot) continue;
    const x = view.sx(spot.s);
    if (!onScreen(view, x)) continue;
    const bob = Math.sin(timeMs / 300 + lane) * 5 * kk;
    const iy = y - 52 * kk + bob;
    const taken = slot.takenAt && serverNow - slot.takenAt < (view.itemRespawnMs ?? 4000);
    if (taken) {
      g.lineStyle(2, 0xffffff, 0.25);
      g.strokeCircle(x, iy, 24 * kk);
      continue;
    }
    g.fillStyle(0xffffff, 0.35);
    g.fillCircle(x, iy, 26 * kk);
    g.lineStyle(3, 0xffffff, 0.9);
    g.strokeCircle(x, iy, 26 * kk);
    drawItemIcon(g, slot.kind, x, iy, 40 * kk);
  }

  // Standing cones
  for (const c of state.cones ?? []) {
    if (c.lane !== lane || c.knockedAt) continue;
    const x = view.sx(c.s);
    if (!onScreen(view, x)) continue;
    drawConeShape(g, x, y, kk);
  }
}

export function drawFlyingCones(g, view, state, serverNow) {
  for (const c of state.cones ?? []) {
    if (!c.knockedAt) continue;
    const t = (serverNow - c.knockedAt) / 1000;
    if (t < 0 || t > CONE_FLY_S) continue;
    const kk = view.laneK(c.lane);
    const x = view.sx(c.s) + c.knockVx * t * kk;
    const h = -c.knockVy * t - 0.5 * CONE_GRAVITY * t * t;
    const y = view.groundY(c.lane) - h * kk;
    drawConeShape(g, x, y, kk, c.knockSpin * t * 0.6, 1 - Math.max(0, (t - 1.2) / 0.4));
  }
}

// ---------- tunnels ----------

export function tunnelTopY(view) {
  return view.horizonY - 6;
}

export function drawTunnelBack(g, view, track, timeMs) {
  const top = tunnelTopY(view);
  for (const z of track.tunnels ?? []) {
    const [x0, x1] = zoneX(view, z);
    if (x1 < 0 || x0 > view.W) continue;
    g.fillStyle(0x0b1020, 0.86);
    g.fillRect(x0, top, x1 - x0, view.roadBottom - top);
    // Wall lights streaking past
    const step = 180 * view.k;
    const first = Math.ceil((Math.max(0, x0) - x0) / step);
    for (let i = first; x0 + i * step < Math.min(x1, view.W); i += 1) {
      const lx = x0 + i * step;
      g.fillStyle(0xfbbf24, 0.9);
      g.fillRect(lx, top + 14, 26 * view.k, 6);
      g.fillStyle(0xfbbf24, 0.12);
      g.fillTriangle(lx - 10, top + 20, lx + 26 * view.k + 10, top + 20, lx + 13 * view.k, view.roadTop);
    }
    // Faint lane dashes so the road reads inside
    g.fillStyle(0xf8fafc, 0.12 + 0.03 * Math.sin(timeMs / 200));
    g.fillRect(x0, view.roadTop + view.laneH - 2, x1 - x0, 3);
    g.fillRect(x0, view.roadTop + view.laneH * 2 - 2, x1 - x0, 3);
  }
}

export function drawTunnelFront(g, view, track, theme) {
  const top = tunnelTopY(view);
  const wall = 34 * view.k;
  const rock = theme === 'harbor' ? 0xa8a29e : 0x78716c;
  for (const z of track.tunnels ?? []) {
    const [x0, x1] = zoneX(view, z);
    if (x1 + wall < 0 || x0 - wall > view.W) continue;
    // Roof with grass/rock on top
    g.fillStyle(rock, 1);
    g.fillRect(x0 - wall, top - 46, x1 - x0 + wall * 2, 46);
    g.fillStyle(theme === 'harbor' ? 0x16a34a : 0x22c55e, 1);
    g.fillRect(x0 - wall, top - 54, x1 - x0 + wall * 2, 10);
    // Portals (cut-away arch edges)
    g.fillStyle(0x57534e, 1);
    g.fillRect(x0 - wall, top - 46, wall, view.roadTop - top + 46);
    g.fillRect(x1, top - 46, wall, view.roadTop - top + 46);
    g.lineStyle(3, 0x292524, 1);
    g.strokeRect(x0 - wall, top - 46, x1 - x0 + wall * 2, 46);
    // Arch stones
    g.fillStyle(0xd6d3d1, 1);
    for (const px of [x0 - wall, x1]) {
      for (let i = 0; i < 4; i += 1) g.fillRect(px + 4, top - 40 + i * 14, wall - 8, 8);
    }
  }
}
