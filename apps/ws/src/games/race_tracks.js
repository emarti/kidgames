// Race track definitions (data only).
//
// A track is a closed loop "unrolled" into a side-view strip. Every feature is
// positioned by `s`: distance along the lap in world units (0 = start/finish).
// The minimap polyline gives the real-world shape; clients map s/lapLength to
// arc-length along it. Corner and tunnel zones are anchored to polyline
// vertices so the minimap and the road always agree.
//
// Adding a track = adding an entry to TRACK_DEFS (the third slot is reserved).

// Monaco-ish outline (normalized 0..1, y down). Vertex extras:
//   corner: soft speed cap (u/s) around that vertex, name: sign text,
//   tunnelStart/tunnelEnd: tunnel span between those vertices.
const MONACO_POINTS = [
  { x: 0.30, y: 0.62 },                                        // start/finish
  { x: 0.42, y: 0.58 },
  { x: 0.50, y: 0.52, corner: 330, name: 'Sainte Devote' },
  { x: 0.60, y: 0.36 },                                        // Beau Rivage climb
  { x: 0.70, y: 0.18, corner: 400, name: 'Massenet' },
  { x: 0.78, y: 0.14, corner: 400, name: 'Casino' },
  { x: 0.86, y: 0.24, corner: 320, name: 'Mirabeau' },
  { x: 0.83, y: 0.36, corner: 210, name: 'Hairpin' },
  { x: 0.92, y: 0.44, corner: 330, name: 'Portier', tunnelStart: true },
  { x: 0.84, y: 0.60 },                                        // in the tunnel
  { x: 0.70, y: 0.74, tunnelEnd: true },
  { x: 0.60, y: 0.80, corner: 300, name: 'Chicane' },
  { x: 0.42, y: 0.86, corner: 380, name: 'Tabac' },
  { x: 0.28, y: 0.84, corner: 350, name: 'Swimming Pool' },
  { x: 0.14, y: 0.80, corner: 260, name: 'Rascasse' },
  { x: 0.10, y: 0.70, corner: 320, name: 'Noghes' },
  { x: 0.18, y: 0.64 },
];

function ovalPoints() {
  // Stadium shape: two straights joined by semicircles, sampled.
  const pts = [];
  const cx = 0.5;
  const cy = 0.5;
  const halfStraight = 0.26;
  const r = 0.30;
  const n = 10;
  // Start/finish on the front (bottom) straight, heading right.
  pts.push({ x: cx - 0.05, y: cy + r });
  pts.push({ x: cx + halfStraight, y: cy + r });
  for (let i = 1; i < n; i += 1) {
    const a = Math.PI / 2 - (Math.PI * i) / n;
    pts.push({ x: cx + halfStraight + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  pts.push({ x: cx + halfStraight, y: cy - r });
  pts.push({ x: cx - halfStraight, y: cy - r });
  for (let i = 1; i < n; i += 1) {
    const a = -Math.PI / 2 - (Math.PI * i) / n;
    pts.push({ x: cx - halfStraight + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  pts.push({ x: cx - halfStraight, y: cy + r });
  return pts;
}

const TRACK_DEFS = {
  daytona: {
    id: 'daytona',
    name: 'Speedway Oval',
    theme: 'speedway',
    lapLength: 17000,
    points: ovalPoints(),
    // Banked turns are visual only (no speed caps on the oval).
    banked: [
      { f0: 0.17, f1: 0.38 },
      { f0: 0.62, f1: 0.83 },
    ],
    tunnels: [{ s0: 10200, s1: 11400 }],
    bumps: [7400, 13300],
    slingshots: [{ s: 8300, lanes: [1] }],
    coneGroups: [
      { s: 4300, lanes: [0, 1] },
      { s: 6000, lanes: [2] },
      { s: 11900, lanes: [1] },
      { s: 12700, lanes: [0, 2] },
      { s: 15600, lanes: [1, 2] },
    ],
    itemSpots: [2600, 9500],
  },
  monaco: {
    id: 'monaco',
    name: 'Monaco',
    theme: 'harbor',
    lapLength: 14000,
    points: MONACO_POINTS,
    banked: [],
    tunnels: null, // derived from tunnelStart/tunnelEnd vertices
    bumps: [3300, 9700],
    slingshots: [{ s: 12600, lanes: [0, 2] }],
    coneGroups: [
      { s: 2200, lanes: [1] },
      { s: 4200, lanes: [0, 2] },
      { s: 5600, lanes: [1] },
      { s: 8000, lanes: [0] },
      { s: 10600, lanes: [1, 2] },
      { s: 12000, lanes: [0, 1] },
    ],
    itemSpots: [1500, 6600, 11200],
  },
};

export const TRACK_IDS = Object.keys(TRACK_DEFS);
export const DEFAULT_TRACK_ID = 'daytona';

function polylineFractions(points) {
  const lens = [0];
  let total = 0;
  for (let i = 1; i <= points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i % points.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    lens.push(total);
  }
  return lens.map((len) => len / total); // length points.length + 1 (closing)
}

function buildTrack(def) {
  const L = def.lapLength;
  const fr = polylineFractions(def.points);

  const corners = [];
  def.points.forEach((p, i) => {
    if (!p.corner) return;
    const s = Math.round(fr[i] * L);
    corners.push({ s0: s - 450, s1: s + 250, s, speedCap: p.corner, name: p.name ?? '' });
  });

  let tunnels = def.tunnels;
  if (!tunnels) {
    tunnels = [];
    let start = null;
    def.points.forEach((p, i) => {
      if (p.tunnelStart) start = Math.round(fr[i] * L) + 200;
      if (p.tunnelEnd && start != null) {
        tunnels.push({ s0: start, s1: Math.round(fr[i] * L) });
        start = null;
      }
    });
  }

  const banked = (def.banked ?? []).map((b) => ({ s0: Math.round(b.f0 * L), s1: Math.round(b.f1 * L) }));

  return {
    id: def.id,
    name: def.name,
    theme: def.theme,
    lapLength: L,
    minimapPath: def.points.map((p) => [p.x, p.y]),
    corners,
    banked,
    tunnels,
    bumps: def.bumps.map((s) => ({ s })),
    slingshots: def.slingshots.map((sl) => ({ s: sl.s, lanes: [...sl.lanes] })),
    coneGroups: def.coneGroups.map((g) => ({ s: g.s, lanes: [...g.lanes] })),
    itemSpots: def.itemSpots.map((s) => ({ s })),
  };
}

export const TRACKS = Object.fromEntries(TRACK_IDS.map((id) => [id, buildTrack(TRACK_DEFS[id])]));

export function getTrack(id) {
  return TRACKS[id] ?? TRACKS[DEFAULT_TRACK_ID];
}
