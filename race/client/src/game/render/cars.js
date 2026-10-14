// Cartoon side-view cars, drawn facing right with Phaser Graphics.
//
// drawCar(g, type, x, y, k, color, opts)
//   x: car center, y: ground line (bottom of the wheels), k: pixels per world
//   unit (a car is ~120 units long). color: 0xRRGGBB body color.
//   opts: { wheelAngle, bob, alpha, silhouette, lights }

const OUTLINE = 0x1f2937;
const GLASS = 0xbfe9ff;
const TIRE = 0x111827;
const HUB = 0xd1d5db;

export const CAR_LABELS = {
  civic: 'Hatchback',
  bumper: 'Bumper Car',
  semi: 'Semi Truck',
  hotdog: 'Hot Dog',
};

function shade(color, f) {
  const r = Math.min(255, Math.max(0, Math.round(((color >> 16) & 255) * f)));
  const gg = Math.min(255, Math.max(0, Math.round(((color >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((color & 255) * f)));
  return (r << 16) | (gg << 8) | b;
}

// Local helper: u(x) converts car-local units (car is 120 long, origin at center
// bottom) into screen coordinates.
function ctx(g, x, y, k, opts) {
  const alpha = opts.alpha ?? 1;
  const sil = Boolean(opts.silhouette);
  const bob = opts.bob ?? 0;
  return {
    X: (u) => x + u * k,
    Y: (v) => y - v * k + bob,
    S: (n) => n * k,
    fill: (c, a = 1) => g.fillStyle(sil ? 0x0b1020 : c, a * alpha),
    line: (w, c, a = 1) => g.lineStyle(Math.max(1, w * k), sil ? 0x334155 : c, a * alpha),
    alpha,
    sil,
  };
}

function wheel(g, c, cx, r, angle) {
  c.fill(TIRE);
  g.fillCircle(c.X(cx), c.Y(r), c.S(r));
  c.fill(HUB);
  g.fillCircle(c.X(cx), c.Y(r), c.S(r * 0.5));
  c.line(2, 0x6b7280);
  const dx = Math.cos(angle) * r * 0.45;
  const dy = Math.sin(angle) * r * 0.45;
  g.lineBetween(c.X(cx - dx), c.Y(r - dy), c.X(cx + dx), c.Y(r + dy));
  g.lineBetween(c.X(cx - dy), c.Y(r + dx), c.X(cx + dy), c.Y(r - dx));
}

function poly(g, c, pts) {
  g.fillPoints(pts.map(([u, v]) => ({ x: c.X(u), y: c.Y(v) })), true);
}

function polyStroke(g, c, pts) {
  g.strokePoints(pts.map(([u, v]) => ({ x: c.X(u), y: c.Y(v) })), true);
}

function lights(g, c, frontU, frontV, rearU, rearV, on) {
  c.fill(0xfff7c2);
  g.fillCircle(c.X(frontU), c.Y(frontV), c.S(3.2));
  g.fillStyle(0xef4444, c.alpha);
  g.fillCircle(c.X(rearU), c.Y(rearV), c.S(2.8));
  if (on) {
    // Headlight beam + glowing tail light (tunnels).
    g.fillStyle(0xfff3a3, 0.28 * c.alpha);
    g.fillTriangle(
      c.X(frontU), c.Y(frontV),
      c.X(frontU + 170), c.Y(frontV + 26),
      c.X(frontU + 170), c.Y(frontV - 22),
    );
    g.fillStyle(0xfff3a3, 0.9 * c.alpha);
    g.fillCircle(c.X(frontU), c.Y(frontV), c.S(4.2));
    g.fillStyle(0xff3b30, 0.35 * c.alpha);
    g.fillCircle(c.X(rearU), c.Y(rearV), c.S(9));
    g.fillStyle(0xff3b30, c.alpha);
    g.fillCircle(c.X(rearU), c.Y(rearV), c.S(3.4));
  }
}

function drawCivic(g, c, color, o) {
  const a = o.wheelAngle ?? 0;
  // Body: hatchback with sloped rear.
  c.fill(color);
  poly(g, c, [[-56, 10], [56, 10], [58, 22], [50, 30], [22, 33], [6, 50], [-34, 50], [-52, 36], [-58, 24]]);
  c.line(2.4, OUTLINE);
  polyStroke(g, c, [[-56, 10], [56, 10], [58, 22], [50, 30], [22, 33], [6, 50], [-34, 50], [-52, 36], [-58, 24]]);
  // Windows
  c.fill(GLASS);
  poly(g, c, [[-29, 46], [-12, 46], [-12, 34], [-44, 34]]);
  poly(g, c, [[-7, 46], [4, 46], [17, 34], [-7, 34]]);
  // Stripe + door line
  c.fill(shade(color, 0.75));
  g.fillRect(c.X(-56), c.Y(20), c.S(112), c.S(3));
  c.line(1.5, shade(color, 0.6));
  g.lineBetween(c.X(-10), c.Y(33), c.X(-10), c.Y(12));
  // Spoiler (EX-T sporty touch)
  c.fill(shade(color, 0.6));
  g.fillRect(c.X(-46), c.Y(53), c.S(14), c.S(3));
  wheel(g, c, -34, 11, a);
  wheel(g, c, 36, 11, a);
  lights(g, c, 55, 24, -57, 28, o.lights);
}

function drawSemi(g, c, color, o) {
  const a = o.wheelAngle ?? 0;
  // Trailer (behind, white-ish with colored stripe).
  c.fill(0xf1f5f9);
  g.fillRect(c.X(-76), c.Y(76), c.S(98), c.S(62));
  c.line(2.4, OUTLINE);
  g.strokeRect(c.X(-76), c.Y(76), c.S(98), c.S(62));
  c.fill(color);
  g.fillRect(c.X(-76), c.Y(46), c.S(98), c.S(8));
  // Hitch
  c.fill(0x4b5563);
  g.fillRect(c.X(18), c.Y(18), c.S(10), c.S(5));
  // Cab
  c.fill(color);
  poly(g, c, [[24, 12], [70, 12], [72, 32], [66, 36], [62, 64], [30, 66], [24, 60]]);
  c.line(2.4, OUTLINE);
  polyStroke(g, c, [[24, 12], [70, 12], [72, 32], [66, 36], [62, 64], [30, 66], [24, 60]]);
  c.fill(GLASS);
  poly(g, c, [[44, 58], [60, 58], [63, 40], [44, 40]]);
  // Exhaust stack
  c.fill(0x9ca3af);
  g.fillRect(c.X(26), c.Y(80), c.S(4), c.S(16));
  // Grille
  c.fill(0xe5e7eb);
  g.fillRect(c.X(68), c.Y(30), c.S(4), c.S(14));
  wheel(g, c, -62, 10, a);
  wheel(g, c, -40, 10, a);
  wheel(g, c, 34, 11, a);
  wheel(g, c, 58, 11, a);
  lights(g, c, 71, 22, -76, 20, o.lights);
}

function drawBumper(g, c, color, o) {
  // Fairground bumper car: round tub, fat rubber bumper, pole with sparks.
  c.fill(0x111827);
  g.fillRoundedRect(c.X(-52), c.Y(22), c.S(104), c.S(18), c.S(9));
  c.fill(color);
  g.fillRoundedRect(c.X(-46), c.Y(48), c.S(92), c.S(30), c.S(14));
  c.line(2.4, OUTLINE);
  g.strokeRoundedRect(c.X(-46), c.Y(48), c.S(92), c.S(30), c.S(14));
  // Seat back + driver bump
  c.fill(shade(color, 0.7));
  g.fillRoundedRect(c.X(-30), c.Y(62), c.S(18), c.S(18), c.S(6));
  c.fill(0xfcd34d);
  g.fillCircle(c.X(-4), c.Y(60), c.S(9)); // helmet-ish head
  // Steering wheel
  c.line(2, 0x111827);
  g.lineBetween(c.X(8), c.Y(50), c.X(16), c.Y(58));
  // Pole + spark
  c.line(2.5, 0x9ca3af);
  g.lineBetween(c.X(-36), c.Y(60), c.X(-36), c.Y(100));
  if (!c.sil) {
    g.lineStyle(Math.max(1, c.S(2)), 0xfde047, c.alpha);
    const rot = (o.wheelAngle ?? 0) * 0.5;
    for (let i = 0; i < 4; i += 1) {
      const ang = rot + (i * Math.PI) / 4;
      const dx = Math.cos(ang) * 7;
      const dy = Math.sin(ang) * 7;
      g.lineBetween(c.X(-36 - dx), c.Y(102 - dy), c.X(-36 + dx), c.Y(102 + dy));
    }
  }
  // Small hidden wheels
  c.fill(TIRE);
  g.fillCircle(c.X(-30), c.Y(5), c.S(5));
  g.fillCircle(c.X(30), c.Y(5), c.S(5));
  lights(g, c, 46, 38, -46, 38, o.lights);
}

function drawHotdog(g, c, color, o) {
  const a = o.wheelAngle ?? 0;
  // Bun/chassis in the chosen color.
  c.fill(color);
  g.fillRoundedRect(c.X(-58), c.Y(36), c.S(116), c.S(26), c.S(12));
  c.line(2.4, OUTLINE);
  g.strokeRoundedRect(c.X(-58), c.Y(36), c.S(116), c.S(26), c.S(12));
  // The hot dog (sausage) riding on top.
  c.fill(0xc2410c);
  g.fillEllipse(c.X(-6), c.Y(48), c.S(124), c.S(30));
  c.line(2, 0x7c2d12);
  g.strokeEllipse(c.X(-6), c.Y(48), c.S(124), c.S(30));
  // Mustard squiggle
  if (!c.sil) {
    g.lineStyle(Math.max(1, 2.4 * c.S(1)), 0xfacc15, c.alpha);
    const pts = [];
    for (let i = 0; i <= 12; i += 1) pts.push({ x: c.X(-52 + i * 8), y: c.Y(56 + (i % 2 ? 3 : -2)) });
    g.strokePoints(pts, false);
  }
  // Windshield at the front
  c.fill(GLASS);
  poly(g, c, [[38, 34], [52, 34], [56, 24], [38, 24]]);
  wheel(g, c, -36, 10, a);
  wheel(g, c, 36, 10, a);
  lights(g, c, 57, 20, -57, 22, o.lights);
}

const DRAWERS = { civic: drawCivic, semi: drawSemi, bumper: drawBumper, hotdog: drawHotdog };

export function drawCar(g, type, x, y, k, color, opts = {}) {
  const c = ctx(g, x, y, k, opts);
  (DRAWERS[type] ?? drawCivic)(g, c, color, opts);
}

export function hexToInt(hex) {
  return parseInt(String(hex ?? '#888888').replace('#', ''), 16);
}
