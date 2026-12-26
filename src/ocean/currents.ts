// The sea's surface currents: decoding NOAA's grid, sampling it, and riding it.

import type { CurrentsFile } from "../shared/types";

export type LonLat = [number, number];

export interface Field {
  lat0: number;
  lon0: number;
  latE: number;
  lonE: number;
  step: number;
  rows: number;
  cols: number;
  /** The day the grid is for, epoch ms. */
  time: number;
  /** Eastward and northward m/s, NaN where the satellites can't see. */
  u: Float32Array;
  v: Float32Array;
  /** The same, reaching three cells further into the gaps near shore, for things that drift. */
  uNear: Float32Array;
  vNear: Float32Array;
  /** Sea height in meters, gaps filled and smoothed, and the measured range. */
  z: Float32Array;
  low: number;
  high: number;
}

export interface Ride {
  /** A point every STEP_DAYS, from the start. */
  path: LonLat[];
  days: number;
  miles: number;
  /** Still at sea, carried in to shore, or off the edge of the map. */
  end: "sea" | "shore" | "edge";
}

/** A twentieth of a day: the fastest water moves about 6 miles, a third of a cell. */
export const STEP_DAYS = 0.05;
/** Things stop being tracked this close to the grid's edge, in degrees. */
const EDGE = 0.3;
const MISSING = -32768;
const M_PER_DEG = 111320;

function decode(b64: string): Float32Array {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return Float32Array.from(new Int16Array(bytes.buffer), (v) => (v === MISSING ? NaN : v / 1000));
}

/** Fill each gap cell that touches a known one with its neighbors' mean, `passes` cells deep. */
function spread(a: Float32Array, rows: number, cols: number, passes: number, fade: number, diagonal: boolean): Float32Array {
  const around = diagonal ? [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]] : [[0, 1], [0, -1], [1, 0], [-1, 0]];
  let from = a;
  for (let n = 0; n < passes; n++) {
    const to = from.slice();
    let left = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (!Number.isNaN(from[i])) continue;
        let sum = 0;
        let m = 0;
        for (const [dr, dc] of around) {
          const y = r + dr;
          const x = c + dc;
          if (y < 0 || x < 0 || y >= rows || x >= cols) continue;
          const v = from[y * cols + x];
          if (Number.isNaN(v)) continue;
          sum += v;
          m++;
        }
        if (m) to[i] = (sum / m) * fade;
        else left++;
      }
    }
    from = to;
    if (!left) break;
  }
  return from;
}

function smooth(a: Float32Array, rows: number, cols: number): Float32Array {
  const out = a.slice();
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const i = r * cols + c;
      out[i] =
        (a[i] * 4 + (a[i - 1] + a[i + 1] + a[i - cols] + a[i + cols]) * 2 + a[i - cols - 1] + a[i - cols + 1] + a[i + cols - 1] + a[i + cols + 1]) / 16;
    }
  }
  return out;
}

export function decodeField(f: CurrentsFile): Field {
  const { rows, cols, lat0, lon0, step } = f;
  const u = decode(f.u);
  const v = decode(f.v);
  const h = decode(f.h);
  let low = Infinity;
  let high = -Infinity;
  for (const x of h) {
    if (x < low) low = x;
    if (x > high) high = x;
  }
  const filled = smooth(smooth(spread(h, rows, cols, 60, 1, false), rows, cols), rows, cols);
  return {
    lat0, lon0, step, rows, cols, u, v, low, high,
    latE: lat0 + (rows - 1) * step,
    lonE: lon0 + (cols - 1) * step,
    time: Date.parse(f.time),
    uNear: spread(u, rows, cols, 3, 0.85, true),
    vNear: spread(v, rows, cols, 3, 0.85, true),
    z: filled.map((x) => (Number.isNaN(x) ? (low + high) / 2 : x)),
  };
}

/** The current at a spot, m/s east and north, or null where it isn't known. */
export function sample(f: Field, lon: number, lat: number, near = false): [number, number] | null {
  const c = (lon - f.lon0) / f.step;
  const r = (lat - f.lat0) / f.step;
  if (!(c >= 0 && r >= 0 && c < f.cols - 1 && r < f.rows - 1)) return null;
  const c0 = Math.floor(c);
  const i = Math.floor(r) * f.cols + c0;
  const fx = c - c0;
  const fy = r - Math.floor(r);
  const at = (a: Float32Array) =>
    (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + f.cols] * (1 - fx) + a[i + f.cols + 1] * fx) * fy;
  const x = at(near ? f.uNear : f.u);
  const y = at(near ? f.vNear : f.v);
  return Number.isNaN(x) || Number.isNaN(y) ? null : [x, y];
}

/** Miles between two spots, near enough at these distances. */
export function milesBetween(a: LonLat, b: LonLat): number {
  return Math.hypot((a[0] - b[0]) * 69.17 * Math.cos(((a[1] + b[1]) * Math.PI) / 360), (a[1] - b[1]) * 69);
}

/** Float from a spot for up to `maxDays`, as if the grid's currents held. Null if it isn't open water. */
export function ride(f: Field, onLand: (lon: number, lat: number) => boolean, from: LonLat, maxDays: number): Ride | null {
  let [lon, lat] = from;
  if (!sample(f, lon, lat, true) || onLand(lon, lat)) return null;
  const path: LonLat[] = [[lon, lat]];
  const perDay = 86400 / M_PER_DEG;
  const speed = (x: number, y: number): LonLat | null => {
    const q = sample(f, x, y, true);
    return q && [(q[0] * perDay) / Math.cos((y * Math.PI) / 180), q[1] * perDay];
  };
  let end: Ride["end"] = "sea";
  let miles = 0;
  const steps = Math.floor(maxDays / STEP_DAYS + 1e-9);
  let n = 0;
  while (n < steps) {
    const a = speed(lon, lat);
    if (!a) {
      end = "shore";
      break;
    }
    // Midpoint method: steer by the current halfway along the step.
    const b = speed(lon + (a[0] * STEP_DAYS) / 2, lat + (a[1] * STEP_DAYS) / 2) ?? a;
    const next: LonLat = [lon + b[0] * STEP_DAYS, lat + b[1] * STEP_DAYS];
    if (!sample(f, ...next) && onLand(...next)) {
      end = "shore";
      break;
    }
    miles += milesBetween([lon, lat], next);
    [lon, lat] = next;
    path.push(next);
    n++;
    if (lon < f.lon0 + EDGE || lon > f.lonE - EDGE || lat < f.lat0 + EDGE || lat > f.latE - EDGE) {
      end = "edge";
      break;
    }
  }
  return { path, days: n * STEP_DAYS, miles, end };
}

/** The fastest water in a box: its speed in m/s and where. */
export function fastest(f: Field, west: number, south: number, east: number, north: number): { speed: number; at: LonLat } {
  let best = { speed: 0, at: [west, south] as LonLat };
  for (let r = 0; r < f.rows; r++) {
    for (let c = 0; c < f.cols; c++) {
      const lon = f.lon0 + c * f.step;
      const lat = f.lat0 + r * f.step;
      if (lon <= west || lon >= east || lat <= south || lat >= north) continue;
      const speed = Math.hypot(f.u[r * f.cols + c], f.v[r * f.cols + c]);
      if (speed > best.speed) best = { speed, at: [lon, lat] };
    }
  }
  return best;
}
