// How much water is at every point of the river, and whose it is: rain off the land
// or groundwater. Worked out from the gauges, so everything here between two gauges
// is an estimate.

import type { XY } from "../shared/geo";
import type { FlowKey, Flows } from "../shared/types";

/** Spacing of the resampled rivers, map units (about 0.07 mile). */
export const SPACING = 0.07 / 68.9;

/** A river resampled to even spacing, smoothed three ways so it reads at any zoom. */
export interface Course {
  n: number;
  pts: XY[];
  /** Underground, per point. */
  under: Uint8Array;
  /** Lightly, middling, and well smoothed copies, for close-up to zoomed out. */
  lod: XY[][];
  /** First and last underground point, or -1. */
  sink: number;
  rise: number;
}

export function course(line: XY[], underground: ArrayLike<number>): Course {
  const pts: XY[] = [line[0]];
  const under: number[] = [underground[0] ? 1 : 0];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const dx = line[i][0] - ax;
    const dy = line[i][1] - ay;
    const L = Math.hypot(dx, dy);
    if (!L) continue;
    let d = SPACING - carry;
    for (; d <= L; d += SPACING) {
      pts.push([ax + (dx * d) / L, ay + (dy * d) / L]);
      under.push(underground[i - 1] && underground[i] ? 1 : 0);
    }
    carry = L - (d - SPACING);
  }
  return { n: pts.length, pts, under: Uint8Array.from(under), lod: [0.6, 2.2, 5].map((s) => smooth(pts, s)), sink: under.indexOf(1), rise: under.lastIndexOf(1) };
}

function smooth(pts: XY[], sigma: number): XY[] {
  const R = Math.ceil(sigma * 3);
  return pts.map((_, i) => {
    const r = Math.min(R, i, pts.length - 1 - i);
    let x = 0;
    let y = 0;
    let w = 0;
    for (let j = -r; j <= r; j++) {
      const q = Math.exp((-j * j) / (2 * sigma * sigma));
      x += pts[i + j][0] * q;
      y += pts[i + j][1] * q;
      w += q;
    }
    return [x / w, y / w];
  });
}

export function nearest(c: Course, [x, y]: XY): number {
  let b = 0;
  let bd = Infinity;
  c.pts.forEach((p, i) => {
    const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
    if (d < bd) {
      bd = d;
      b = i;
    }
  });
  return b;
}

/** What's known at a point: nothing (no gauge brackets it), a reading either side, or only one upstream. */
export const Known = { No: 0, Between: 1, Past: 2 } as const;

export interface Profile {
  /** Flow, cfs. */
  q: Float32Array;
  /** Share of it that's groundwater, 0 to 1. */
  ground: Float32Array;
  known: Uint8Array;
}

export interface Station {
  i: number;
  q: number;
}

const empty = (n: number): Profile => ({ q: new Float32Array(n), ground: new Float32Array(n), known: new Uint8Array(n) });

/**
 * Flow and mix along a river. Between two gauges the change is spread evenly, after any
 * river that joins there. Gains above `sinkAt` are rain off the land and gains below it
 * groundwater; losses take both in proportion.
 */
export function profile(n: number, stations: Station[], joins: { i: number; q: number }[], sinkAt: number): Profile {
  const out = empty(n);
  if (!stations.length) return out;
  let land = stations[0].q;
  let ground = 0;
  stations.forEach((a, s) => {
    const b = stations[s + 1];
    const end = b ? b.i : n - 1;
    const mid = joins.filter((j) => j.i > a.i && j.i <= end).sort((p, q) => p.i - q.i);
    const slope = b ? (b.q - a.q - mid.reduce((t, j) => t + j.q, 0)) / Math.max(1, b.i - a.i) : 0;
    let m = 0;
    for (let i = a.i; i <= end; i++) {
      if (i > a.i) {
        if (slope < 0) {
          const t = land + ground;
          const keep = t > 0 ? Math.max(0, (t + slope) / t) : 0;
          land *= keep;
          ground *= keep;
        } else if (i <= sinkAt) land += slope;
        else ground += slope;
        for (; m < mid.length && mid[m].i <= i; m++) ground += mid[m].q;
      }
      const t = land + ground;
      out.q[i] = t;
      out.ground[i] = t > 0 ? ground / t : 0;
      out.known[i] = b || i === a.i ? Known.Between : Known.Past;
    }
  });
  return out;
}

/** Where everything sits: the three rivers with gauges, and each gauge's place along its own. */
export interface Layout {
  santaFe: Course;
  ichetucknee: Course;
  suwannee: Course;
  /** Where the Ichetucknee meets the Santa Fe, and the Santa Fe the Suwannee. */
  ichJoin: number;
  sfJoin: number;
  at: Record<FlowKey, number>;
}

export const SF_KEYS = ["W", "O", "R", "U", "F", "H"] as const;
export const SUW_KEYS = ["B", "Bl", "Wx"] as const;

export interface Mix {
  /** Flow at the last Santa Fe gauge with a reading, and how it splits. */
  total: number;
  ground: number;
  land: number;
  share: number;
  stations: Station[];
  /** The last gauge with a reading. */
  end: number;
}

export interface Model {
  santaFe: Profile;
  ichetucknee: Profile;
  suwannee: Profile;
  /** Share of the Suwannee's water that came down the Santa Fe, per point. */
  fromSantaFe: Float32Array;
  /** Null when no gauge above the River Sink and one well below it both have readings. */
  mix: Mix | null;
}

export function model(f: Flows, at: Layout): Model {
  const { santaFe: sf, ichetucknee: ich, suwannee: suw } = at;
  const stations = (keys: readonly FlowKey[]): Station[] =>
    keys.flatMap((k) => {
      const q = f[k];
      return q == null ? [] : [{ i: at.at[k], q: Math.max(0, q) }];
    });
  const ichetucknee = empty(ich.n);
  if (f.I != null) {
    // The head springs feed it nearly from its first yard, so it fills on the way to its gauge.
    const g = Math.max(1, at.at.I);
    for (let i = 0; i < ich.n; i++) {
      ichetucknee.q[i] = i < g ? f.I * (0.15 + (0.85 * i) / g) : f.I;
      ichetucknee.ground[i] = 1;
      ichetucknee.known[i] = Known.Between;
    }
  }
  const s = stations(SF_KEYS);
  const santaFe = profile(sf.n, s, f.I ? [{ i: at.ichJoin, q: f.I }] : [], sf.sink);
  let mix: Mix | null = null;
  const last = s[s.length - 1];
  const farEnough = sf.rise + 0.25 * (sf.n - sf.rise);
  if (s.length > 1 && s[0].i <= sf.sink && last.i >= farEnough && santaFe.q[last.i] > 0) {
    const total = santaFe.q[last.i];
    const share = santaFe.ground[last.i];
    mix = { total, share, ground: total * share, land: total * (1 - share), stations: s, end: last.i };
  }
  const fromSantaFe = new Float32Array(suw.n);
  let suwannee = empty(suw.n);
  const b = stations(SUW_KEYS);
  if (b.length) {
    const q = mix ? santaFe.q[sf.n - 1] : 0;
    suwannee = profile(suw.n, b, q ? [{ i: at.sfJoin, q }] : [], -1);
    for (let i = 0; i < b[0].i; i++) {
      suwannee.q[i] = b[0].q;
      suwannee.known[i] = Known.Past;
    }
    if (q) for (let i = at.sfJoin; i < suw.n; i++) fromSantaFe[i] = Math.min(1, q / Math.max(1, suwannee.q[i]));
  }
  return { santaFe, ichetucknee, suwannee, fromSantaFe, mix };
}
