// The page's small charts, as SVG: two days' water side by side, one spot's water level
// through every aquifer map, and where each map sends poured water. Every number they
// show is also in the text, the slider, or the "How we know" table.

import { fmtCfs } from "../shared/live";
import type { Mix, Profile } from "./river";
import { roundish } from "./story";

const GROUND = "var(--chart-spring)";
const LAND = "var(--chart-tannin)";

/** Half the slider's thumb: charts under it line up with where the thumb can go. */
export const THUMB = 14;
export const slot = (i: number, n: number, width: number): number => THUMB + ((width - 2 * THUMB) * i) / Math.max(1, n - 1);

export interface DayRibbon {
  name: string;
  mix: Mix;
  river: Profile;
}

/** Each day's Santa Fe drawn as thick as its flow, groundwater under rain, downstream on the left as on the map. */
export function ribbons(days: DayRibbon[], width: number, tall: number): string {
  const max = Math.max(...days.map((d) => Math.max(...d.river.q)));
  const k = tall / max;
  const from = Math.min(...days.map((d) => d.mix.stations[0].i));
  const to = Math.max(...days.map((d) => d.mix.end));
  const X = (i: number) => (6 + (width - 12) * (1 - (i - from) / (to - from))).toFixed(1);
  let y = 0;
  let svg = "";
  for (const d of days) {
    const { q, ground } = d.river;
    const base = y + 24 + Math.max(...q.slice(from, to + 1)) * k;
    const low: string[] = [];
    const mid: string[] = [];
    const top: string[] = [];
    for (let i = d.mix.stations[0].i; i <= d.mix.end; i += 4) {
      const g = base - q[i] * ground[i] * k;
      low.push(`${X(i)} ${g.toFixed(1)}`);
      // A sliver of the surface between the two fills keeps them apart.
      mid.push(`${X(i)} ${(g - (ground[i] ? 1.2 : 0)).toFixed(1)}`);
      top.unshift(`${X(i)} ${Math.min(base - q[i] * k, g - 0.4).toFixed(1)}`);
    }
    svg += `<text class="k" x="0" y="${y + 13}">${d.name}</text>
<text x="${width}" y="${y + 13}" text-anchor="end"><tspan fill="${GROUND}">■</tspan> about ${roundish(d.mix.ground)} ground <tspan fill="${LAND}">■</tspan> about ${roundish(d.mix.land)} land</text>
<path d="M${X(d.mix.stations[0].i)} ${base}L${low.join("L")}L${X(d.mix.end)} ${base}Z" fill="${GROUND}"/><path d="M${mid.join("L")}L${top.join("L")}Z" fill="${LAND}"/>
${d.mix.stations.map((s) => `<circle cx="${X(s.i)}" cy="${(base - s.q * k).toFixed(1)}" r="4" fill="var(--ink)" stroke="var(--sheet)" stroke-width="2"/>`).join("")}`;
    y = base + 10;
  }
  const h = (y + 14).toFixed(0);
  const told = days.map((d) => `${d.name}: about ${roundish(d.mix.ground)} cubic feet a second from the ground and about ${roundish(d.mix.land)} off the land.`).join(" ");
  return `<svg height="${h}" viewBox="0 0 ${width} ${h}" role="img" aria-label="${told}">${svg}<text x="0" y="${y + 9}">← downstream</text><text x="${width}" y="${y + 9}" text-anchor="end">upstream</text></svg>`;
}

export interface EraPoint {
  /** The map's name, like "May 1990". */
  label: string;
  /** Water level under the ring, feet. */
  level: number;
  /** Flow at Fort White, cfs; null when there's none for that map. */
  flow: number | null;
  /** The flow is a typical May or scaled, not that month's record. */
  estimated: boolean;
}

/** Years to print under the bars; the rest would collide. */
const YEARS = [0, 3, 6, 8, 13, 18];

export function levels(points: EraPoint[], at: number, width: number, tall: number): string {
  const n = points.length;
  const all = points.map((p) => p.level);
  const lo = Math.min(...all) - 6;
  const hi = Math.max(...all) + 6;
  const Y = (v: number) => 4 + tall * (1 - (v - lo) / (hi - lo));
  const barH = tall * 0.5;
  const foot = tall + 26 + barH;
  const most = Math.max(1, ...points.map((p) => p.flow ?? 0));
  const first = Y(all[0]).toFixed(1);
  let svg = `<line x1="0" x2="${width}" y1="${first}" y2="${first}" stroke="var(--muted)" stroke-dasharray="2 4" opacity=".7"/>`;
  points.forEach((p, i) => {
    const x = slot(i, n, width).toFixed(1);
    const on = i === at;
    // The pale bar is the give or take of a 10-ft contour map.
    svg += `<line x1="${x}" x2="${x}" y1="${Y(p.level - 5).toFixed(1)}" y2="${Y(p.level + 5).toFixed(1)}" stroke="${GROUND}" stroke-width="7" opacity="${on ? 0.55 : 0.25}"/><circle cx="${x}" cy="${Y(p.level).toFixed(1)}" r="${on ? 5 : 3}" fill="${on ? "var(--spring)" : GROUND}"/>`;
    if (p.flow == null) {
      svg += `<text x="${x}" y="${foot}" text-anchor="middle">?</text>`;
      return;
    }
    const h = Math.max(1.5, (barH * p.flow) / most);
    const look = p.estimated ? 'fill="none" stroke="var(--muted)" stroke-width="1.4"' : `fill="var(${on ? "--ink" : "--muted"})"`;
    svg += `<rect x="${(Number(x) - 4).toFixed(1)}" y="${(foot - h).toFixed(1)}" width="8" height="${h.toFixed(1)}" rx="1.5" ${look}/>`;
  });
  const now = points[at];
  svg += `<text x="0" y="${tall + 20}">Flow at Fort White: <tspan class="k">${now.flow == null ? "no number for this map" : `${now.estimated ? "about " : ""}${fmtCfs(now.flow)} cfs`}</tspan></text>`;
  for (const i of YEARS) {
    if (!points[i]) continue;
    svg += `<text x="${i ? slot(i, n, width).toFixed(1) : 0}" y="${foot + 15}" text-anchor="${i ? "middle" : "start"}">${/\d{4}/.exec(points[i].label)?.[0] ?? "Before"}</text>`;
  }
  const h = foot + 19;
  return `<svg height="${h}" viewBox="0 0 ${width} ${h}" role="img" aria-label="Water level under the ring on each map: ${points.map((p) => `${p.label} ${Math.round(p.level)} feet`).join(", ")}">${svg}</svg>`;
}

/** Where a drop can end up, and how the tally shows it. */
const ENDS: [name: string, cls: string, fates: number[]][] = [
  ["Santa Fe", "f-sf", [1, 2]],
  ["Suwannee", "f-suw", [3]],
  ["Off the map", "f-off", [4]],
  ["Stuck in a low spot", "f-low", [5]],
];

/** One square per map, under its place on the slider, and what the squares mean. */
export function tally(fates: number[], width: number): string {
  const end = (f: number) => ENDS.find((e) => e[2].includes(f))!;
  return `<div class="tally" aria-hidden="true">${fates.map((f, i) => `<i class="${end(f)[1]}" style="left:${slot(i, fates.length, width).toFixed(1)}px"></i>`).join("")}</div>
<div class="tkey">${ENDS.map(([name, cls, codes]) => [name, cls, fates.filter((f) => codes.includes(f)).length] as const).filter((e) => e[2]).map(([name, cls, n]) => `<span><i class="${cls}"></i>${name} ${n}</span>`).join("")}</div>`;
}
