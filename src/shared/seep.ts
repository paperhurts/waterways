// Water moving through a Ground surface: drifting drops with short tails, the same
// moving water as the ocean page's currents.

import type { XY } from "./geo";
import type { Flowing, Ground } from "./surface";
import type { Viewport } from "./viewport";

/** Points kept in each drop's tail, and the seconds between them. */
const TAIL = 15;
const TICK = 0.09;
const FADES = [0.95, 0.7, 0.46, 0.27, 0.13];

export interface SeepStyle {
  /** Overall strength, 0 to 1. */
  alpha: number;
  /** Screen speed on a middling slope, px a second. */
  speed: number;
  /** Fate codes drawn bright; null draws every drop alike. */
  bright: number[] | null;
  /** Share of the drops to move and draw, 0 to 1 (default all). */
  share?: number;
}

export class SeepLayer {
  private x: Float32Array;
  private y: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private head = 0;
  private clock = 0;

  constructor(private ground: Ground, private view: Viewport, private count: number) {
    this.x = new Float32Array(count * TAIL);
    this.y = new Float32Array(count * TAIL);
    this.age = new Float32Array(count);
    this.life = new Float32Array(count);
  }

  /** Scatter every drop afresh over what's on screen. */
  seed(): void {
    for (let i = 0; i < this.count; i++) this.sprout(i, true);
  }

  private sprout(i: number, midlife: boolean): void {
    const { ground, view } = this;
    let p: XY = [0, 0];
    for (let k = 0; k < 12; k++) {
      p = ground.toGrid([(Math.random() * view.W - view.cam.tx) / view.scale, (Math.random() * view.H - view.cam.ty) / view.scale]);
      if (ground.inside(p) && ground.edge(p) >= 0.3) break;
    }
    if (!ground.inside(p)) p = [3 + Math.random() * (ground.nx - 6), 3 + Math.random() * (ground.ny - 6)];
    this.x.fill(p[0], i * TAIL, (i + 1) * TAIL);
    this.y.fill(p[1], i * TAIL, (i + 1) * TAIL);
    this.life[i] = 4 + Math.random() * 6;
    this.age[i] = midlife ? Math.random() * this.life[i] : 0;
  }

  /** Move the drops by `dt` seconds (0 to hold still) and draw them. */
  draw(c: CanvasRenderingContext2D, f: Flowing, style: SeepStyle, dt: number): void {
    const { ground, view } = this;
    const { X, Y } = view;
    this.clock += dt;
    const tick = this.clock > TICK;
    const last = this.head;
    if (tick) {
      this.clock = 0;
      this.head = (this.head + 1) % TAIL;
    }
    const [ox, oy] = ground.toMap([0, 0]);
    const [ux, uy] = ground.toMap([1, 1]);
    const cellX = ux - ox;
    const cellY = uy - oy;
    const step = style.speed / view.scale;
    const paths = [0, 1].map(() => FADES.map(() => new Path2D()));
    const n = Math.round(this.count * (style.share ?? 1));
    for (let i = 0; i < n; i++) {
      const o = i * TAIL;
      let c0 = this.x[o + last];
      let r0 = this.y[o + last];
      this.age[i] += dt;
      const cell = ground.cellAt([c0, r0]);
      if (this.age[i] > this.life[i] || (f.outlet[cell] && this.age[i] > 0.35)) {
        this.sprout(i, false);
        continue;
      }
      const go = step * dt * (0.55 + 0.75 * Math.min(1.2, ground.sample(f.slope, [c0, r0]) / 1.6));
      c0 += (ground.sample(f.dx, [c0, r0]) * go) / cellX;
      r0 += (ground.sample(f.dy, [c0, r0]) * go) / Math.abs(cellY);
      if (!ground.inside([c0, r0])) {
        this.sprout(i, false);
        continue;
      }
      this.x[o + this.head] = c0;
      this.y[o + this.head] = r0;
      const fade = Math.min(1, this.age[i] / 0.6, (this.life[i] - this.age[i]) / 0.8) * ground.edge([c0, r0]);
      if (fade < 0.12) continue;
      let sx = X(ox + c0 * cellX);
      let sy = Y(oy + r0 * cellY);
      if (sx < -40 || sy < -40 || sx > view.W + 40 || sy > view.H + 40) {
        this.sprout(i, false);
        continue;
      }
      const dim = fade > 0.7 ? 0 : fade > 0.4 ? 1 : 2;
      const group = paths[style.bright?.includes(f.fate[cell]) ? 1 : 0];
      for (let t = 1; t < TAIL; t++) {
        const j = o + ((this.head + TAIL - t) % TAIL);
        const tx = X(ox + this.x[j] * cellX);
        const ty = Y(oy + this.y[j] * cellY);
        const p = group[Math.min(FADES.length - 1, Math.floor((t - 1) / 2.9) + dim)];
        p.moveTo(sx, sy);
        p.lineTo(tx, ty);
        sx = tx;
        sy = ty;
      }
    }
    c.save();
    // Each tail is many short strokes, so round caps would cost far more than they show.
    c.lineCap = "butt";
    for (const on of [0, 1]) {
      c.strokeStyle = on ? "#d8fff6" : "#9adbe0";
      c.lineWidth = on ? 1.7 : 1.2;
      FADES.forEach((a, k) => {
        c.globalAlpha = a * style.alpha * (on ? 1 : 0.6);
        c.stroke(paths[on][k]);
      });
    }
    c.restore();
  }

  /** Run the water ahead, so a still picture has tails that show which way it goes. */
  warm(c: CanvasRenderingContext2D, f: Flowing, style: SeepStyle): void {
    this.seed();
    for (let i = 0; i < 26; i++) this.draw(c, f, { ...style, alpha: 0 }, TICK + 0.01);
  }
}
