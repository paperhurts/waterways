// NOAA's predicted highs and lows, and the curve between them.

import type { TideStation, TidesFile } from "../shared/types";

export interface Station extends Omit<TideStation, "t"> {
  /** Each high and low, epoch ms. */
  times: number[];
}

export interface Tides {
  /** When every station has predictions, epoch ms. */
  from: number;
  to: number;
  stations: Station[];
}

export function decodeTides(f: TidesFile): Tides {
  const start = Date.parse(f.from);
  const stations = f.stations.map(({ t, ...s }) => {
    let m = 0;
    return { ...s, times: t.map((d) => start + (m += d) * 60e3) };
  });
  return {
    from: Math.max(...stations.map((s) => s.times[0])),
    to: Math.min(...stations.map((s) => s.times[s.times.length - 1])),
    stations,
  };
}

/** Index of the first high or low after `t`, kept inside the list. */
function nextIndex(s: Station, t: number): number {
  let lo = 0;
  let hi = s.times.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (s.times[m] > t) hi = m;
    else lo = m + 1;
  }
  return Math.max(1, lo);
}

/** Feet above mean lower low water: a cosine between each high and low. */
export function height(s: Station, t: number): number {
  const i = nextIndex(s, t);
  const f = Math.min(1, Math.max(0, (t - s.times[i - 1]) / (s.times[i] - s.times[i - 1])));
  return (s.h[i - 1] + ((s.h[i] - s.h[i - 1]) * (1 - Math.cos(Math.PI * f))) / 2) / 100;
}

export interface Turn {
  /** When the tide next turns, how high it'll stand, and whether that's a high. */
  time: number;
  feet: number;
  high: boolean;
  /** When it last turned. */
  last: number;
}

export function nextTurn(s: Station, t: number): Turn {
  const i = nextIndex(s, t);
  return { time: s.times[i], feet: s.h[i] / 100, high: s.h[i] > s.h[i - 1], last: s.times[i - 1] };
}
