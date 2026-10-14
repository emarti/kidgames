// Sky + parallax scenery. Layers scroll at a fraction of the camera speed.

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// Calls fn(screenX, index) for repeating elements of a layer.
function repeat(view, factor, period, fn) {
  const offset = view.camDist * view.k * factor;
  const first = Math.floor(offset / period) - 1;
  const count = Math.ceil(view.W / period) + 3;
  for (let i = first; i < first + count; i += 1) {
    fn(i * period - offset, i);
  }
}

const THEMES = {
  speedway: {
    skyTop: 0x3b82f6,
    skyBottom: 0xbfe8ff,
    far: 0x86efac,
    farDark: 0x4ade80,
    ground: 0x22c55e,
  },
  harbor: {
    skyTop: 0x38bdf8,
    skyBottom: 0xe0f2fe,
    far: 0x94a3b8,
    farDark: 0x64748b,
    ground: 0x16a34a,
  },
};

export function drawBackground(g, view, theme, timeMs) {
  const th = THEMES[theme] ?? THEMES.speedway;
  const { W, horizonY, roadTop } = view;

  g.fillGradientStyle(th.skyTop, th.skyTop, th.skyBottom, th.skyBottom, 1);
  g.fillRect(0, 0, W, horizonY);

  // Sun
  g.fillStyle(0xfff7ae, 0.5);
  g.fillCircle(W * 0.82, horizonY * 0.28, 46);
  g.fillStyle(0xfde047, 1);
  g.fillCircle(W * 0.82, horizonY * 0.28, 30);

  // Clouds (very slow)
  repeat(view, 0.06, 420, (x, i) => {
    const y = horizonY * (0.15 + 0.45 * hash(i));
    const s = 0.7 + hash(i + 9) * 0.7;
    g.fillStyle(0xffffff, 0.92);
    g.fillEllipse(x, y, 110 * s, 38 * s);
    g.fillEllipse(x + 34 * s, y - 14 * s, 74 * s, 40 * s);
    g.fillEllipse(x - 30 * s, y - 6 * s, 60 * s, 30 * s);
  });

  if (theme === 'harbor') drawHarborFar(g, view, th, timeMs);
  else drawSpeedwayFar(g, view, th);

  // Strip between horizon and road
  g.fillStyle(th.ground, 1);
  g.fillRect(0, horizonY, W, roadTop - horizonY);

  if (theme === 'harbor') drawHarborNear(g, view);
  else drawSpeedwayNear(g, view);
}

function drawSpeedwayFar(g, view, th) {
  const { horizonY } = view;
  // Rolling hills
  repeat(view, 0.2, 360, (x, i) => {
    const h = 50 + hash(i) * 60;
    g.fillStyle(i % 2 ? th.far : th.farDark, 1);
    g.fillEllipse(x + 180, horizonY + 8, 420, h * 2);
  });
}

function drawSpeedwayNear(g, view) {
  const { horizonY, roadTop } = view;
  const standH = Math.max(30, (roadTop - horizonY) * 0.9);
  // Grandstands with a cheering crowd + flags.
  repeat(view, 0.5, 300, (x, i) => {
    const y0 = roadTop - standH;
    g.fillStyle(0x94a3b8, 1);
    g.fillRect(x, y0, 260, standH);
    g.fillStyle(0x64748b, 1);
    g.fillRect(x, y0 - 8, 260, 10);
    const crowd = [0xef4444, 0xfacc15, 0x3b82f6, 0xffffff, 0x22c55e, 0xf97316];
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 18; c += 1) {
        g.fillStyle(crowd[Math.floor(hash(i * 100 + r * 20 + c) * crowd.length)], 1);
        g.fillCircle(x + 10 + c * 14, y0 + 8 + r * (standH / 4.4), 4);
      }
    }
    // Flag pole
    g.lineStyle(2, 0x334155, 1);
    g.lineBetween(x + 250, y0 - 8, x + 250, y0 - 40);
    g.fillStyle(i % 2 ? 0xef4444 : 0x111827, 1);
    g.fillTriangle(x + 250, y0 - 40, x + 274, y0 - 34, x + 250, y0 - 28);
  });
}

function drawHarborFar(g, view, th, timeMs) {
  const { horizonY } = view;
  // Mountains behind the city
  repeat(view, 0.1, 380, (x, i) => {
    const h = 70 + hash(i) * 70;
    g.fillStyle(i % 2 ? th.far : th.farDark, 1);
    g.fillTriangle(x, horizonY, x + 190, horizonY - h, x + 380, horizonY);
  });
  // Sea band with yachts
  const seaTop = horizonY - 14;
  g.fillStyle(0x0ea5e9, 1);
  g.fillRect(0, seaTop, view.W, 20);
  repeat(view, 0.25, 260, (x, i) => {
    if (hash(i + 3) < 0.4) return;
    const bob = Math.sin(timeMs / 600 + i) * 2;
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(x + 20, seaTop + 6 + bob, x + 70, seaTop + 6 + bob, x + 60, seaTop + 14 + bob);
    g.fillRect(x + 30, seaTop + bob, 22, 6);
    g.lineStyle(2, 0x334155, 1);
    g.lineBetween(x + 40, seaTop + bob, x + 40, seaTop - 26 + bob);
    g.fillStyle(0xf8fafc, 1);
    g.fillTriangle(x + 41, seaTop - 26 + bob, x + 41, seaTop - 2 + bob, x + 58, seaTop - 2 + bob);
  });
}

function drawHarborNear(g, view) {
  const { horizonY, roadTop } = view;
  const pastel = [0xfde68a, 0xfecaca, 0xfbcfe8, 0xfed7aa, 0xe9d5ff, 0xfef3c7];
  repeat(view, 0.5, 170, (x, i) => {
    const h = (roadTop - horizonY) * (0.9 + hash(i) * 1.6);
    const w = 120 + hash(i + 1) * 40;
    const y0 = roadTop - h;
    g.fillStyle(pastel[Math.floor(hash(i + 2) * pastel.length)], 1);
    g.fillRect(x, y0, w, h);
    g.fillStyle(0xb45309, 1);
    g.fillRect(x - 4, y0 - 6, w + 8, 8);
    g.fillStyle(0x7dd3fc, 1);
    for (let r = 0; r < Math.floor(h / 26); r += 1) {
      for (let c = 0; c < Math.floor(w / 26); c += 1) {
        g.fillRect(x + 8 + c * 26, y0 + 10 + r * 26, 12, 14);
      }
    }
    // Casino dome every so often
    if (i % 5 === 0) {
      g.fillStyle(0x99f6e4, 1);
      g.fillEllipse(x + w / 2, y0 - 6, w * 0.6, 40);
    }
    // Palm tree
    if (hash(i + 7) > 0.5) {
      const px = x + w + 20;
      g.lineStyle(5, 0x92400e, 1);
      g.lineBetween(px, roadTop, px + 6, roadTop - 60);
      g.fillStyle(0x15803d, 1);
      for (let a = 0; a < 5; a += 1) {
        const ang = -Math.PI / 2 + (a - 2) * 0.6;
        g.fillEllipse(px + 6 + Math.cos(ang) * 18, roadTop - 60 + Math.sin(ang) * 10 + 6, 36, 10);
      }
    }
  });
}
