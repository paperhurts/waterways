// The Santa Fe map's sentences about the flow. What's true changes with the
// weather: springs supply most of this river on most days, but after heavy rain
// they don't, so every claim here is chosen from the readings.

import { fmtCfs } from "../shared/live";
import type { Flows } from "../shared/types";
import { springShare } from "./flow";

/**
 * Where the river's water is coming from, by how much of the flow near Hildreth
 * joined below O'Leno. Every mapped spring that feeds the Santa Fe is below
 * O'Leno, so that gain is mostly spring water.
 * - springs: most of it joined below O'Leno (about nine days in ten since 2018)
 * - even: about half did
 * - upstream: most of it was already in the river at O'Leno
 * - pulse: O'Leno carries more than Hildreth, because high water is still moving down
 */
export type Condition = "springs" | "even" | "upstream" | "pulse";

/** Null when either gauge has no reading. */
export function condition(f: Flows): Condition | null {
  if (f.O == null || f.H == null || f.H <= 0) return null;
  const joined = (f.H - f.O) / f.H;
  return joined >= 0.6 ? "springs" : joined >= 0.4 ? "even" : joined > 0 ? "upstream" : "pulse";
}

const cfs = (n: number) => `<b>${fmtCfs(n)} cfs</b>`;

/** "about 28 times as much"; under 10, one decimal unless it's a whole number. */
export const timesAsMuch = (ratio: number): string =>
  `about ${ratio >= 10 ? Math.round(ratio) : Number(ratio.toFixed(1))} times as much`;

/** The sentences under the title. */
export function lede(f: Flows): string {
  const { W, O, H } = f;
  const how = condition(f);
  const tap = "Tap anything on the map.";
  if (how === null || O == null || H == null) return `Some of the river's gauges aren't reporting, so there's no telling how much of it is spring water right now. ${tap}`;
  if (how === "pulse") return `High water is moving down the river: ${cfs(O)} at O'Leno, but only ${cfs(H)} near Hildreth, farther downstream. On most days springs supply most of the flow. ${tap}`;
  if (how === "upstream") return `Right now this is mostly river water from upstream. O'Leno, above the springs, already carries ${cfs(O)} of the ${cfs(H)} near Hildreth. On most days springs supply most of the flow. ${tap}`;
  // Worthington Springs drops to nothing in dry years, so there may be no ratio to give.
  const carries =
    W == null ? `The river carries ${cfs(H)} near Hildreth.`
    : W < 1 ? `The river has all but stopped at Worthington Springs, yet ${cfs(H)} passes Hildreth.`
    : `The river carries ${cfs(W)} past Worthington Springs and ${cfs(H)} near Hildreth, ${timesAsMuch(H / W)}.`;
  const from = how === "springs" ? "Most of that rises from springs." : "About half of that was already in the river at O'Leno, above the springs. Most of the rest rises from them.";
  return `${carries} ${from} ${tap}`;
}

/** What the River Rise gauge's card says about the underground stretch. */
export function riseNote(f: Flows): string {
  const back = "The river reappears here after running underground";
  if (f.O == null || f.R == null) return `${back}.`;
  if (f.R > f.O) return `${back}, carrying more water than went in at O'Leno.`;
  return `${back}. It usually carries more water than went in at O'Leno, but not now: O'Leno reads ${fmtCfs(f.O)} cfs.`;
}

/** What Fanning Springs' card says. It's gauged itself, and a high Suwannee can run back into it (a negative reading). */
export function fanningNote(f: Flows): string {
  if (f.Fn == null) return "USGS measures this spring directly, but there's no reading for it here, so there's no telling whether it's flowing.";
  if (f.Fn < 0) return `<b>Running backward.</b> The Suwannee is high enough to push river water down into the spring, about ${fmtCfs(-f.Fn)} cfs of it. USGS measures this directly.`;
  return `${fmtCfs(f.Fn)} cfs, measured directly by USGS.`;
}

/** The aquifer panel's line about Fort White, for any step on the slider. */
export function fortWhiteNote(f: Flows): string {
  if (f.F == null) return "Fort White has no reading.";
  const fw = `Fort White: ${cfs(f.F)}`;
  if (f.O == null) return `${fw}.`;
  if (f.F <= f.O) return `${fw}, no more than at O'Leno (${fmtCfs(f.O)} cfs), because high water is still moving downstream.`;
  return `${fw}, with about <b>${Math.round(springShare(f) * 100)}%</b> of it entering below O'Leno, mostly through springs.`;
}
