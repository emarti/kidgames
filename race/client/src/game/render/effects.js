// Per-car item/obstacle effects and celebration confetti.

// Drawn before the car: ground shadow, fire jets, speed lines, sunbeam.
export function drawCarUnderFx(g, car, fx, timeMs) {
  const { x, groundY, kk, liftPx } = car;

  // Shadow (shrinks when airborne)
  const shrink = 1 - Math.min(0.5, liftPx / (80 * kk));
  g.fillStyle(0x000000, 0.25 * shrink);
  g.fillEllipse(x, groundY + 2, 120 * kk * shrink, 12 * kk);

  if (fx.solar) {
    // Cone of bright sunlight from the sky onto the car.
    const topY = 0;
    const halfTop = 26 * kk;
    const halfBot = 80 * kk;
    g.fillStyle(0xfff59d, 0.28);
    g.fillTriangle(x - halfTop, topY, x + halfTop, topY, x + halfBot, groundY);
    g.fillTriangle(x - halfTop, topY, x - halfBot, groundY, x + halfBot, groundY);
    g.fillStyle(0xffffff, 0.18);
    g.fillTriangle(x - halfTop * 0.4, topY, x + halfTop * 0.4, topY, x, groundY);
  }

  if (fx.fire || fx.sling) {
    const rearX = x - 60 * kk;
    const midY = groundY - 26 * kk - liftPx;
    const flick = 0.75 + 0.25 * Math.sin(timeMs / 40);
    if (fx.fire) {
      const len = 110 * kk * flick;
      g.fillStyle(0xef4444, 0.9);
      g.fillTriangle(rearX, midY - 16 * kk, rearX, midY + 12 * kk, rearX - len, midY);
      g.fillStyle(0xf97316, 0.95);
      g.fillTriangle(rearX, midY - 10 * kk, rearX, midY + 7 * kk, rearX - len * 0.7, midY);
      g.fillStyle(0xfde047, 1);
      g.fillTriangle(rearX, midY - 5 * kk, rearX, midY + 3 * kk, rearX - len * 0.4, midY);
    }
    // Speed lines
    g.lineStyle(Math.max(1, 3 * kk), 0xffffff, 0.75);
    for (let i = 0; i < 4; i += 1) {
      const ly = groundY - (12 + i * 14) * kk - liftPx;
      const off = ((timeMs / 3 + i * 47) % 60) * kk;
      g.lineBetween(rearX - 40 * kk - off, ly, rearX - 130 * kk - off, ly);
    }
  }
}

// Drawn after the car: rain cloud, ghosting for parked cars.
export function drawCarOverFx(g, car, fx, timeMs) {
  const { x, groundY, kk, liftPx } = car;
  if (fx.rain) {
    const cy = groundY - 120 * kk - liftPx + Math.sin(timeMs / 250) * 3;
    g.fillStyle(0x475569, 0.95);
    g.fillCircle(x - 26 * kk, cy, 18 * kk);
    g.fillCircle(x, cy - 10 * kk, 24 * kk);
    g.fillCircle(x + 26 * kk, cy, 18 * kk);
    g.fillRect(x - 26 * kk, cy, 52 * kk, 16 * kk);
    g.lineStyle(Math.max(1, 2.5 * kk), 0x38bdf8, 0.9);
    for (let i = 0; i < 6; i += 1) {
      const dx = (i - 2.5) * 12 * kk;
      const fall = ((timeMs / 4 + i * 37) % (70 * kk));
      g.lineBetween(x + dx, cy + 18 * kk + fall, x + dx - 3 * kk, cy + 28 * kk + fall);
    }
  }
}

const CONFETTI_COLORS = [0xff3b30, 0xff9500, 0xffcc00, 0x34c759, 0x0a84ff, 0xbf5af2];

export class Confetti {
  constructor() {
    this.parts = [];
  }

  burst(x, y, n = 40) {
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const sp = 150 + Math.random() * 350;
      this.parts.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 250,
        life: 1.6 + Math.random() * 1.2,
        age: 0,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        size: 4 + Math.random() * 5,
      });
    }
  }

  // Fireworks over a few seconds across the screen.
  celebrate(scene, W, H) {
    for (let i = 0; i < 10; i += 1) {
      scene.time.delayedCall(i * 280, () => {
        this.burst(W * (0.15 + Math.random() * 0.7), H * (0.15 + Math.random() * 0.35));
      });
    }
  }

  update(g, dt) {
    if (this.parts.length === 0) return;
    const next = [];
    for (const p of this.parts) {
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy += 600 * dt;
      p.vx *= 0.99;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.fillStyle(p.color, 1 - p.age / p.life);
      g.fillRect(p.x, p.y, p.size, p.size * 0.6);
      next.push(p);
    }
    this.parts = next;
  }
}
