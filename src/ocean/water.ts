// The water: the sea's height painted as shaded blue, its contour lines, and the streaks
// that show the currents.

import { type Camera, latOf, worldY } from "./camera";
import { contours, type Contour } from "./contours";
import { type Field, sample } from "./currents";

type Rgb = [number, number, number];

/** Low water to high: near-black blue through teal to pale foam. */
const DEPTHS: [number, Rgb][] = [
  [0, [4, 27, 42]], [0.2, [6, 50, 71]], [0.4, [10, 82, 104]], [0.58, [20, 117, 137]],
  [0.75, [58, 160, 170]], [0.9, [128, 204, 200]], [1, [196, 238, 226]],
];
const SHADES = 400;
const RAMP: Rgb[] = Array.from({ length: SHADES + 1 }, (_, i) => {
  const v = i / SHADES;
  const j = Math.min(DEPTHS.length - 2, DEPTHS.filter(([at]) => at <= v).length - 1);
  const [a, from] = DEPTHS[j];
  const [b, to] = DEPTHS[j + 1];
  return from.map((q, n) => q + ((to[n] - q) * (v - a)) / (b - a)) as Rgb;
});
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const cubic = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/** The sea's height as an image: the grid made four times finer, lit from the northwest, in Mercator. */
function paint(f: Field): HTMLCanvasElement {
  const fine = 4;
  const { rows, cols, z } = f;
  const w = (cols - 1) * fine + 1;
  const h = (rows - 1) * fine + 1;
  const wide = new Float32Array(w * rows);
  for (let r = 0; r < rows; r++) {
    for (let x = 0; x < w; x++) {
      const i = Math.min(cols - 2, Math.floor(x / fine));
      const o = r * cols;
      wide[r * w + x] = cubic(z[o + Math.max(0, i - 1)], z[o + i], z[o + i + 1], z[o + Math.min(cols - 1, i + 2)], x / fine - i);
    }
  }
  const q = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const i = Math.min(rows - 2, Math.floor(y / fine));
    const row = (n: number) => clamp(n, 0, rows - 1) * w;
    const [a, b, c, d] = [row(i - 1), row(i), row(i + 1), row(i + 2)];
    for (let x = 0; x < w; x++) q[y * w + x] = cubic(wide[a + x], wide[b + x], wide[c + x], wide[d + x], y / fine - i);
  }
  const flat = document.createElement("canvas");
  flat.width = w;
  flat.height = h;
  const c = flat.getContext("2d")!;
  const im = c.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const gx = q[y * w + Math.min(w - 1, x + 1)] - q[y * w + Math.max(0, x - 1)];
      const gy = q[Math.min(h - 1, y + 1) * w + x] - q[Math.max(0, y - 1) * w + x];
      const light = clamp(1 + (gx * 0.55 - gy * 0.75) * 7, 0.66, 1.42);
      const rgb = RAMP[clamp(Math.round(((q[i] - f.low) / (f.high - f.low)) * SHADES), 0, SHADES)];
      const o = ((h - 1 - y) * w + x) * 4;
      for (let n = 0; n < 3; n++) im.data[o + n] = rgb[n] * light;
      im.data[o + 3] = 255;
    }
  }
  c.putImageData(im, 0, 0);
  // Stretch rows of equal latitude into Mercator.
  const out = document.createElement("canvas");
  out.width = w;
  out.height = Math.round(h * 1.15);
  const m = out.getContext("2d")!;
  m.imageSmoothingQuality = "high";
  const top = worldY(f.latE);
  const bottom = worldY(f.lat0);
  for (let y = 0; y < out.height; y++) {
    const lat = latOf(top + ((bottom - top) * (y + 0.5)) / out.height);
    m.drawImage(flat, 0, clamp(((f.latE - lat) / (f.latE - f.lat0)) * h - 0.5, 0, h - 1), w, 1, 0, y, w, 1);
  }
  return out;
}

/** Points each streak remembers, how often it adds one, and its brightness from head to tail. */
const TRAIL = 15;
const TRAIL_S = 0.085;
const TAIL_ALPHA = [0.9, 0.66, 0.44, 0.25, 0.12];
/** Slow, middling, and fast water (m/s from), drawn brighter and wider. */
const PACES = [
  { from: 0, color: "#8fd3d6", alpha: 0.5, width: 1.1 },
  { from: 0.3, color: "#b4f5ea", alpha: 0.75, width: 1.5 },
  { from: 0.8, color: "#f0fffb", alpha: 1, width: 2.1 },
];

export class Water {
  private image: HTMLCanvasElement;
  private lines: Contour[];
  private n = 0;
  private x = new Float32Array(0);
  private y = new Float32Array(0);
  private age = new Float32Array(0);
  private life = new Float32Array(0);
  private head = 0;
  private since = 0;
  /** Share of the streaks to draw; lowered when frames run slow. */
  load = 1;

  constructor(private f: Field, private cam: Camera) {
    this.image = paint(f);
    this.lines = contours(f.z, f.cols, f.rows, 0.1);
  }

  drawSea(c: CanvasRenderingContext2D, strong: boolean): void {
    const { f, cam } = this;
    c.fillStyle = "#05202c";
    c.fillRect(0, 0, cam.W, cam.H);
    c.imageSmoothingQuality = "high";
    const [x, y] = [cam.X(f.lon0), cam.Y(f.latE)];
    c.drawImage(this.image, x, y, cam.X(f.lonE) - x, cam.Y(f.lat0) - y);
    c.strokeStyle = "#d9fff6";
    c.lineWidth = 1;
    c.lineJoin = "round";
    c.globalAlpha = strong ? 0.4 : 0.22;
    c.beginPath();
    for (const { lines } of this.lines) {
      for (const line of lines) {
        if (line.length < 14) continue;
        line.forEach(([q, r], i) => {
          const px = cam.X(f.lon0 + q * f.step);
          const py = cam.Y(f.lat0 + r * f.step);
          if (i) c.lineTo(px, py);
          else c.moveTo(px, py);
        });
      }
    }
    c.stroke();
    c.globalAlpha = 1;
  }

  seed(): void {
    this.n = this.cam.phone ? 1050 : 2300;
    this.x = new Float32Array(this.n * TRAIL);
    this.y = new Float32Array(this.n * TRAIL);
    this.age = new Float32Array(this.n);
    this.life = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) this.sprout(i, true);
  }

  /** Start a streak somewhere on screen, likelier in fast water. */
  private sprout(i: number, anyAge = false): void {
    const { cam, f } = this;
    const left = cam.phone ? 0 : cam.safe.l;
    let at: [number, number] = [0, 0];
    let v: [number, number] | null = null;
    for (let tries = 0; tries < 9; tries++) {
      at = cam.at(left + Math.random() * (cam.W - left), Math.random() * (cam.phone ? cam.safe.b + 30 : cam.H));
      v = sample(f, ...at);
      if (v && Math.random() < 0.16 + Math.hypot(...v) * 1.5) break;
    }
    this.x.fill(at[0], i * TRAIL, (i + 1) * TRAIL);
    this.y.fill(at[1], i * TRAIL, (i + 1) * TRAIL);
    this.life[i] = 2.5 + Math.random() * 4.5;
    this.age[i] = v ? (anyAge ? Math.random() * this.life[i] : 0) : this.life[i];
  }

  /** Move the streaks and draw them. `dt` of 0 redraws them where they are. */
  drawFlow(c: CanvasRenderingContext2D, dt: number, alpha: number): void {
    const { cam, f } = this;
    c.clearRect(0, 0, cam.W, cam.H);
    this.since += dt;
    const grow = this.since > TRAIL_S;
    const prev = this.head;
    if (grow) {
      this.since = 0;
      this.head = (this.head + 1) % TRAIL;
    }
    const paths = PACES.map(() => TAIL_ALPHA.map(() => new Path2D()));
    // Streaks run far faster than the water, and only a little faster zoomed in.
    const scale = cam.zoom ** 0.35 / cam.view.k;
    for (let i = 0; i < this.n * this.load; i++) {
      const o = i * TRAIL;
      let x = this.x[o + prev];
      let y = this.y[o + prev];
      this.age[i] += dt;
      const v = this.age[i] < this.life[i] ? sample(f, x, y) : null;
      if (!v) {
        this.sprout(i);
        continue;
      }
      const speed = Math.hypot(...v) || 1e-6;
      const q = ((7 + 40 * Math.min(1.5, speed)) * scale * dt) / speed;
      x += v[0] * q * 1.13;
      y += v[1] * q;
      this.x[o + this.head] = x;
      this.y[o + this.head] = y;
      const fade = Math.min(1, this.age[i] / 0.5, (this.life[i] - this.age[i]) / 0.7);
      if (fade < 0.1) continue;
      let sx = cam.X(x);
      let sy = cam.Y(y);
      if (sx < -40 || sx > cam.W + 40 || sy < -40 || sy > cam.H + 40) {
        this.age[i] = this.life[i];
        continue;
      }
      const pace = paths[speed > PACES[2].from ? 2 : speed > PACES[1].from ? 1 : 0];
      const dim = fade > 0.7 ? 0 : fade > 0.4 ? 1 : 2;
      for (let t = 1; t < TRAIL; t++) {
        const j = o + ((this.head + TRAIL - t) % TRAIL);
        const nx = cam.X(this.x[j]);
        const ny = cam.Y(this.y[j]);
        const p = pace[Math.min(4, Math.floor((t - 1) / 2.9) + dim)];
        p.moveTo(sx, sy);
        p.lineTo(nx, ny);
        sx = nx;
        sy = ny;
      }
    }
    c.lineCap = "round";
    PACES.forEach((pace, g) => {
      c.strokeStyle = pace.color;
      c.lineWidth = pace.width;
      TAIL_ALPHA.forEach((a, b) => {
        c.globalAlpha = a * pace.alpha * alpha;
        c.stroke(paths[g][b]);
      });
    });
    c.globalAlpha = 1;
  }

  /** Lay full streaks without animating, for reduced motion. */
  settle(c: CanvasRenderingContext2D, alpha: number): void {
    for (let i = 0; i < 26; i++) {
      this.since = 1;
      this.drawFlow(c, 0.09, alpha);
    }
  }
}
