// A groundwater surface as something water runs down: which way it flows at every
// point, where a drop ends up, and how it looks in the page's blue. Works on any
// packed grid of water levels (feet above sea level, row 0 south).

import { project, type XY } from "./geo";
import type { GridSpec } from "./types";

/** Where a drop leaves the ground. A page marks its own rivers with codes 1 to 3. */
export const EDGE = 4;
/** A hollow deeper than one contour step, where the map says water stops. */
export const HOLLOW = 5;

/** A closed hollow this deep (ft) is deeper than one 10-ft contour step, so it's kept; shallower ones are filled. */
const REAL_HOLLOW_FT = 10;
const NEIGHBORS: [dc: number, dr: number, dist: number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
/** 0 to 1 with a level start and finish, so shading shows no crease. */
const smooth = (t: number): number => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};

/** One surface, prepared: smoothed levels, the direction water moves, and where each cell's water comes out. */
export interface Flowing {
  z: Float32Array;
  /** Next cell downhill, or -1 at an outlet. */
  next: Int32Array;
  fate: Uint8Array;
  outlet: Uint8Array;
  /** Unit direction of travel, east and north. */
  dx: Float32Array;
  dy: Float32Array;
  /** Slope, in feet per cell. */
  slope: Float32Array;
}

export interface Trace {
  pts: XY[];
  fate: number;
  len: number;
}

export function blur(src: Float32Array, nx: number, ny: number, sigma: number): Float32Array<ArrayBuffer> {
  const R = Math.ceil(sigma * 3);
  const k: number[] = [];
  let w = 0;
  for (let i = -R; i <= R; i++) {
    const q = Math.exp((-i * i) / (2 * sigma * sigma));
    k.push(q);
    w += q;
  }
  const t = new Float32Array(nx * ny);
  const o = new Float32Array(nx * ny);
  for (let r = 0; r < ny; r++) {
    for (let c = 0; c < nx; c++) {
      let s = 0;
      for (let i = -R; i <= R; i++) s += k[i + R] * src[r * nx + clamp(c + i, 0, nx - 1)];
      t[r * nx + c] = s / w;
    }
  }
  for (let r = 0; r < ny; r++) {
    for (let c = 0; c < nx; c++) {
      let s = 0;
      for (let i = -R; i <= R; i++) s += k[i + R] * t[clamp(r + i, 0, ny - 1) * nx + c];
      o[r * nx + c] = s / w;
    }
  }
  return o;
}

/** Fill hollows from the outlets inward (a priority flood), so every cell has a way out. Equal levels leave in arrival order. */
function flood(z: Float32Array, outlet: Uint8Array, nx: number, ny: number): { filled: Float32Array; parent: Int32Array } {
  const n = nx * ny;
  const filled = new Float32Array(n);
  const parent = new Int32Array(n).fill(-1);
  const seen = new Uint8Array(n);
  const heap: { level: number; order: number; cell: number }[] = [];
  let order = 0;
  const before = (a: number, b: number) => heap[a].level < heap[b].level || (heap[a].level === heap[b].level && heap[a].order < heap[b].order);
  const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b], heap[a]]);
  const push = (level: number, cell: number) => {
    let i = heap.push({ level, order: order++, cell }) - 1;
    while (i && before(i, (i - 1) >> 1)) {
      swap(i, (i - 1) >> 1);
      i = (i - 1) >> 1;
    }
  };
  const pop = () => {
    swap(0, heap.length - 1);
    const { cell } = heap.pop()!;
    for (let i = 0; ; ) {
      const l = 2 * i + 1;
      let m = i;
      if (l < heap.length && before(l, m)) m = l;
      if (l + 1 < heap.length && before(l + 1, m)) m = l + 1;
      if (m === i) return cell;
      swap(i, m);
      i = m;
    }
  };
  for (let i = 0; i < n; i++) {
    if (!outlet[i]) continue;
    filled[i] = z[i];
    seen[i] = 1;
    push(z[i], i);
  }
  while (heap.length) {
    const i = pop();
    const c = i % nx;
    const r = Math.floor(i / nx);
    for (const [dc, dr] of NEIGHBORS) {
      if (c + dc < 0 || r + dr < 0 || c + dc >= nx || r + dr >= ny) continue;
      const j = (r + dr) * nx + c + dc;
      if (seen[j]) continue;
      seen[j] = 1;
      filled[j] = Math.max(z[j], filled[i]);
      parent[j] = i;
      push(filled[j], j);
    }
  }
  return { filled, parent };
}

/** The grid's geometry, with the page's rivers marked as the places water comes out. */
export class Ground {
  readonly nx: number;
  readonly ny: number;
  private readonly origin: XY;
  private readonly cell: XY;
  private readonly outlets: Uint8Array;
  /** Map units east per grid column, over map units north per row: a degree of longitude is shorter. */
  private readonly squeeze: number;

  /** `rivers`: points in map units where water can come out of the ground, each with its code (1 to 3). Later ones win. */
  constructor(readonly grid: GridSpec, rivers: { code: number; pts: Iterable<XY> }[]) {
    const { nx, ny, lon0, lat0, res } = grid;
    this.nx = nx;
    this.ny = ny;
    this.origin = project(lon0, lat0);
    const far = project(lon0 + res, lat0 + res);
    this.cell = [far[0] - this.origin[0], far[1] - this.origin[1]];
    this.squeeze = Math.abs(this.cell[0] / this.cell[1]);
    this.outlets = new Uint8Array(nx * ny);
    for (let c = 0; c < nx; c++) this.outlets[c] = this.outlets[(ny - 1) * nx + c] = EDGE;
    for (let r = 0; r < ny; r++) this.outlets[r * nx] = this.outlets[r * nx + nx - 1] = EDGE;
    for (const { code, pts } of rivers) {
      for (const p of pts) {
        const [c, r] = this.toGrid(p).map(Math.round);
        if (c > 0 && r > 0 && c < nx - 1 && r < ny - 1) this.outlets[r * nx + c] = code;
      }
    }
  }

  /** Map units to (column, row), fractional. */
  toGrid = ([x, y]: XY): XY => [(x - this.origin[0]) / this.cell[0], (y - this.origin[1]) / this.cell[1]];
  toMap = ([c, r]: XY): XY => [this.origin[0] + c * this.cell[0], this.origin[1] + r * this.cell[1]];
  inside = ([c, r]: XY): boolean => c >= 0 && r >= 0 && c <= this.nx - 1 && r <= this.ny - 1;
  /** 1 well inside the grid, falling to 0 at its edge, where the data stops. */
  edge = ([c, r]: XY): number => clamp(Math.min(c, r, this.nx - 1 - c, this.ny - 1 - r) / 6, 0, 1);

  /** Bilinear value of a grid at (column, row), clamped to the grid. */
  sample(a: Float32Array, [col, row]: XY): number {
    const { nx } = this;
    const c = clamp(col, 0, nx - 1);
    const r = clamp(row, 0, this.ny - 1);
    const c0 = Math.min(nx - 2, Math.floor(c));
    const r0 = Math.min(this.ny - 2, Math.floor(r));
    const u = c - c0;
    const v = r - r0;
    const i = r0 * nx + c0;
    return (a[i] * (1 - u) + a[i + 1] * u) * (1 - v) + (a[i + nx] * (1 - u) + a[i + nx + 1] * u) * v;
  }

  cellAt = ([c, r]: XY): number => clamp(Math.round(r), 0, this.ny - 1) * this.nx + clamp(Math.round(c), 0, this.nx - 1);

  prepare(levels: Float32Array): Flowing {
    const { nx, ny } = this;
    const n = nx * ny;
    const z = blur(levels, nx, ny, 1.1);
    const outlet = this.outlets.slice();
    let f = flood(z, outlet, nx, ny);
    const deep = new Uint8Array(n);
    let hollows = 0;
    for (let i = 0; i < n; i++) {
      if (f.filled[i] - z[i] < REAL_HOLLOW_FT || deep[i]) continue;
      const stack = [i];
      deep[i] = 1;
      let low = i;
      while (stack.length) {
        const q = stack.pop()!;
        if (z[q] < z[low]) low = q;
        const c = q % nx;
        const r = Math.floor(q / nx);
        for (const [dc, dr] of NEIGHBORS) {
          if (c + dc < 0 || c + dc >= nx || r + dr < 0 || r + dr >= ny) continue;
          const j = (r + dr) * nx + c + dc;
          if (deep[j] || f.filled[j] - z[j] < 2) continue;
          deep[j] = 1;
          stack.push(j);
        }
      }
      outlet[low] = HOLLOW;
      hollows++;
    }
    if (hollows) f = flood(z, outlet, nx, ny);
    const { filled, parent } = f;
    const next = new Int32Array(n);
    const fate = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (outlet[i]) {
        next[i] = -1;
        fate[i] = outlet[i];
        continue;
      }
      next[i] = parent[i];
      if (filled[i] - z[i] >= 1e-4) continue;
      let best = 0;
      const c = i % nx;
      const r = Math.floor(i / nx);
      for (const [dc, dr, d] of NEIGHBORS) {
        const j = (r + dr) * nx + c + dc;
        const s = (filled[i] - filled[j]) / d;
        if (s > best + 1e-6) {
          best = s;
          next[i] = j;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const path: number[] = [];
      let j = i;
      while (!fate[j] && path.length <= n) {
        path.push(j);
        j = next[j];
      }
      for (const q of path) fate[q] = fate[j];
    }
    // Straight down the slope, or along the way out where the surface is flat or was filled.
    let dx = new Float32Array(n);
    let dy = new Float32Array(n);
    const slope = new Float32Array(n);
    for (let r = 0; r < ny; r++) {
      for (let c = 0; c < nx; c++) {
        const i = r * nx + c;
        const c0 = Math.max(0, c - 1);
        const c1 = Math.min(nx - 1, c + 1);
        const r0 = Math.max(0, r - 1);
        const r1 = Math.min(ny - 1, r + 1);
        const gx = (z[r * nx + c1] - z[r * nx + c0]) / (c1 - c0) / this.squeeze;
        const gy = (z[r1 * nx + c] - z[r0 * nx + c]) / (r1 - r0);
        slope[i] = Math.hypot(gx, gy);
        let vx = -gx;
        let vy = -gy;
        if (filled[i] - z[i] > 0.02 || slope[i] < 0.12) [vx, vy] = this.toward(next, i, [c, r], 4);
        const L = Math.hypot(vx, vy) || 1;
        dx[i] = vx / L;
        dy[i] = vy / L;
      }
    }
    dx = blur(dx, nx, ny, 0.7);
    dy = blur(dy, nx, ny, 0.7);
    return { z, next, fate, outlet, dx, dy, slope };
  }

  /** Direction from a point to where its cell's water is a few cells on. */
  private toward(next: Int32Array, cell: number, [c, r]: XY, steps: number): XY {
    let j = cell;
    for (let k = 0; k < steps && next[j] >= 0; k++) j = next[j];
    return [((j % this.nx) - c) * this.squeeze, Math.floor(j / this.nx) - r];
  }

  /** Follow one drop down one surface from a map point: its track in map units, and where it came out. */
  trace(f: Flowing, from: XY): Trace {
    let [c, r] = this.toGrid(from);
    const pts: XY[] = [[c, r]];
    let fate = f.outlet[this.cellAt([c, r])];
    for (let s = 0; s < 900 && !fate; s++) {
      let vx = this.sample(f.dx, [c, r]);
      let vy = this.sample(f.dy, [c, r]);
      if (Math.hypot(vx, vy) < 0.25 || s > 600) [vx, vy] = this.toward(f.next, this.cellAt([c, r]), [c, r], 2);
      const L = Math.hypot(vx, vy) || 1;
      c += ((vx / L) * 0.4) / this.squeeze;
      r += (vy / L) * 0.4;
      if (!this.inside([c, r])) {
        fate = EDGE;
        c = clamp(c, 0, this.nx - 1);
        r = clamp(r, 0, this.ny - 1);
      }
      pts.push([c, r]);
      fate ||= f.outlet[this.cellAt([c, r])];
    }
    if (!fate) {
      // Going in circles on a flat stretch: finish along the cells' own way out.
      let j = this.cellAt([c, r]);
      while (f.next[j] >= 0) {
        j = f.next[j];
        pts.push([j % this.nx, Math.floor(j / this.nx)]);
      }
      fate = f.fate[j];
    }
    const smooth = pts.map((_, k): XY => {
      const w = Math.min(4, k, pts.length - 1 - k);
      let a = 0;
      let b = 0;
      for (let q = -w; q <= w; q++) {
        a += pts[k + q][0];
        b += pts[k + q][1];
      }
      return this.toMap([a / (2 * w + 1), b / (2 * w + 1)]);
    });
    let len = 0;
    for (let i = 1; i < smooth.length; i++) len += Math.hypot(smooth[i][0] - smooth[i - 1][0], smooth[i][1] - smooth[i - 1][1]);
    return { pts: smooth, fate, len };
  }

  /** The share of surfaces that send each cell's water to one of `codes`. */
  agreement(all: Flowing[], codes: number[]): Float32Array {
    const a = new Float32Array(this.nx * this.ny);
    for (const f of all) for (let i = 0; i < a.length; i++) if (codes.includes(f.fate[i])) a[i] += 1 / all.length;
    return a;
  }

}

// ---------- how it looks ----------

/** The blue: dark where the water stands low, pale where it stands high. Shared with the ocean page's sea. */
const RAMP: [at: number, r: number, g: number, b: number][] = [
  [0, 6, 42, 60], [0.2, 7, 56, 78], [0.4, 10, 82, 104], [0.58, 20, 117, 137], [0.75, 58, 160, 170], [0.9, 128, 204, 200], [1, 196, 238, 226],
];

export function water(t: number): [number, number, number] {
  let i = 0;
  while (i < RAMP.length - 2 && t > RAMP[i + 1][0]) i++;
  const a = RAMP[i];
  const b = RAMP[i + 1];
  const k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
}

export const waterCss = (t: number): string => `rgb(${water(t).map(Math.round).join()})`;

/** Cells of blue drawn past the data on every side, easing to a flat tint, so the map never shows as a box. */
export const PAD = 48;
const UP = 3;

/** Levels at the feet marked 0 and 1 on the color ramp. */
export interface LevelRange {
  lo: number;
  hi: number;
}

/** Position on the ramp of the flat tint past the data. */
export const TINT = 0.4;

/**
 * The surface as shaded water, `PAD` cells wider than the grid on every side. Past the
 * grid it's only a tint: the levels at the edge, blurred, easing to `TINT`.
 */
export function paintSurface(z: Float32Array, nx: number, ny: number, { lo, hi }: LevelRange): HTMLCanvasElement {
  const NX = nx + 2 * PAD;
  const NY = ny + 2 * PAD;
  const ext = new Float32Array(NX * NY);
  for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) ext[r * NX + c] = (z[clamp(r - PAD, 0, ny - 1) * nx + clamp(c - PAD, 0, nx - 1)] - lo) / (hi - lo);
  const soft = blur(ext, NX, NY, 9);
  for (let r = 0; r < NY; r++) {
    for (let c = 0; c < NX; c++) {
      const out = Math.hypot(Math.max(PAD - c, 0, c - PAD - nx + 1), Math.max(PAD - r, 0, r - PAD - ny + 1));
      if (!out) continue;
      const i = r * NX + c;
      const near = smooth(out / 14);
      const far = smooth(out / PAD);
      ext[i] = (ext[i] * (1 - near) + soft[i] * near) * (1 - far) + TINT * far;
    }
  }
  const w = (NX - 1) * UP + 1;
  const h = (NY - 1) * UP + 1;
  // Cubic between cells, so 0.01-degree steps don't show as facets when zoomed in.
  const cubic = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const rows = new Float32Array(w * NY);
  const v = new Float32Array(w * h);
  for (let r = 0; r < NY; r++) {
    for (let x = 0; x < w; x++) {
      const i = Math.min(NX - 2, Math.floor(x / UP));
      const o = r * NX;
      rows[r * w + x] = cubic(ext[o + Math.max(0, i - 1)], ext[o + i], ext[o + i + 1], ext[o + Math.min(NX - 1, i + 2)], x / UP - i);
    }
  }
  for (let y = 0; y < h; y++) {
    const i = Math.min(NY - 2, Math.floor(y / UP));
    const [a, b, c, d] = [Math.max(0, i - 1), i, i + 1, Math.min(NY - 1, i + 2)].map((q) => q * w);
    for (let x = 0; x < w; x++) v[y * w + x] = cubic(rows[a + x], rows[b + x], rows[c + x], rows[d + x], y / UP - i);
  }
  const lut = Array.from({ length: 401 }, (_, i) => water(i / 400));
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const cx = cv.getContext("2d")!;
  const img = cx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const gx = v[y * w + Math.min(w - 1, x + 1)] - v[y * w + Math.max(0, x - 1)];
      const gy = v[Math.min(h - 1, y + 1) * w + x] - v[Math.max(0, y - 1) * w + x];
      // Light from the northwest: slopes facing it brighten, the far sides darken.
      const shade = clamp(1 + (gx * 0.55 - gy * 0.75) * 30, 0.66, 1.42);
      const q = lut[clamp(Math.round(v[i] * 400), 0, 400)];
      const o = ((h - 1 - y) * w + x) * 4;
      img.data[o] = q[0] * shade;
      img.data[o + 1] = q[1] * shade;
      img.data[o + 2] = q[2] * shade;
      img.data[o + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  return cv;
}

export interface Contour {
  level: number;
  /** Joined lines, as (column, row) points. */
  lines: XY[][];
}

/** Contour lines by marching squares, joined end to end so they can be dashed and labeled. */
export function contourLines(z: Float32Array, nx: number, ny: number, step: number): Contour[] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of z) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const out: Contour[] = [];
  for (let level = Math.ceil(lo / step) * step; level <= hi; level += step) {
    // Nudged off the level itself, since a cell exactly on it would have no side.
    const T = level + 0.013;
    const segs: { a: number; b: number; used: boolean }[] = [];
    const ends = new Map<number, number[]>();
    /** An edge of the grid: h = 0 along the row, 1 up the column. */
    const edge = (c: number, r: number, h: 0 | 1) => (r * nx + c) * 2 + h;
    const at = (k: number): XY => {
      const i = k >> 1;
      const c = i % nx;
      const r = Math.floor(i / nx);
      return k & 1 ? [c, r + (T - z[i]) / (z[i + nx] - z[i])] : [c + (T - z[i]) / (z[i + 1] - z[i]), r];
    };
    const add = (a: number, b: number) => {
      const s = segs.push({ a, b, used: false }) - 1;
      for (const k of [a, b]) ends.set(k, [...(ends.get(k) ?? []), s]);
    };
    for (let r = 0; r < ny - 1; r++) {
      for (let c = 0; c < nx - 1; c++) {
        const i = r * nx + c;
        const cross: number[] = [];
        const [sw, se, nw, ne] = [z[i] > T, z[i + 1] > T, z[i + nx] > T, z[i + nx + 1] > T];
        if (sw !== nw) cross.push(edge(c, r, 1));
        if (sw !== se) cross.push(edge(c, r, 0));
        if (se !== ne) cross.push(edge(c + 1, r, 1));
        if (nw !== ne) cross.push(edge(c, r + 1, 0));
        if (cross.length === 2) add(cross[0], cross[1]);
        else if (cross.length === 4) {
          // A saddle: cut off the corners that are above the level.
          if (sw) {
            add(cross[0], cross[1]);
            add(cross[2], cross[3]);
          } else {
            add(cross[1], cross[2]);
            add(cross[0], cross[3]);
          }
        }
      }
    }
    const walk = (s0: number, k0: number): XY[] => {
      const line = [k0];
      let s: number | undefined = s0;
      let k = k0;
      while (s !== undefined) {
        segs[s].used = true;
        k = segs[s].a === k ? segs[s].b : segs[s].a;
        line.push(k);
        s = ends.get(k)!.find((q) => !segs[q].used);
      }
      return line.map(at);
    };
    const lines: XY[][] = [];
    for (const [k, ss] of ends) if (ss.length === 1 && !segs[ss[0]].used) lines.push(walk(ss[0], k));
    segs.forEach((s, i) => {
      if (!s.used) lines.push(walk(i, s.a));
    });
    out.push({ level, lines });
  }
  return out;
}
