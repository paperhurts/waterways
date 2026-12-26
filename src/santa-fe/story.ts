// The Santa Fe page's words. What's true changes with the weather: springs supply most
// of this river on most days, but after heavy rain they don't, so every claim here is
// chosen from the readings, and each step says what was measured, estimated, or isn't known.

import { fmtCfs } from "../shared/live";
import type { SureLine, Telling } from "../shared/steps";
import type { Flows } from "../shared/types";
import { springShare } from "./flow";
import type { Model } from "./river";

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

/** The day on the map: the latest readings, or the dry day they're compared with. */
export interface Day {
  id: "now" | "dry";
  flows: Flows;
  model: Model;
  /** How a sentence names it: "Right now" or "On September 23". */
  when: string;
  /** False for live readings, which are told in the present. */
  past: boolean;
  /** Its name alone: "now", "September 23". */
  name: string;
}

// ---------- numbers ----------

/** A measured number, bold. */
export const measured = (n: number | null): string => (n == null ? "no reading" : `<b>${fmtCfs(n).replace("-", "−")}</b>`);

/** Rounded to what an estimate can support. */
export const roundish = (v: number): string => {
  const a = Math.abs(v);
  return fmtCfs(a >= 100 ? Math.round(v / 10) * 10 : a >= 20 ? Math.round(v / 5) * 5 : Math.round(v)).replace(/\.0$/, "");
};
const estimated = (v: number): string => `<span class="est">about ${roundish(v)}</span>`;
const cfs = (n: number) => `<b>${fmtCfs(n)} cfs</b>`;

/** "about 28 times as much"; under 10, one decimal unless it's a whole number. */
export const timesAsMuch = (ratio: number): string => `about ${times(ratio)} times as much`;
const times = (r: number): string => String(r >= 10 ? Math.round(r) : Number(r.toFixed(1)));

const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number) => COUNT[n] ?? String(n);

// ---------- the steps on the surface ----------

export function riverStep(day: Day, springs: number): Telling {
  const { O, H } = day.flows;
  const mix = day.model.mix;
  const key = "<p><b>Amber</b> is rain that ran off the land. <b>Bright water</b> is groundwater, up from the flooded limestone below.</p>";
  if (condition(day.flows) === "pulse") {
    return {
      title: "High water is moving down the river",
      body: `${key}<p>${day.when}, ${measured(O)} cubic feet a second passes O'Leno, but only ${measured(H)} near Hildreth, farther downstream. The rest is still on its way. On most days springs supply most of the flow.</p>`,
      sure: [
        ["measured", "flow at the filled dots."],
        ["estimated", "the colors. While a flood passes, they're rough."],
        ["unknown", `what ${springs - 1} of the ${springs} mapped springs are giving.`],
      ],
    };
  }
  if (!mix) {
    return {
      title: "Some of the river's gauges aren't reporting",
      body: `${key}<p>To tell where the water came from, the page needs a gauge above the River Sink and one well below it. ${day.when}, there's no telling how much of it is spring water.</p>`,
      sure: [["measured", "flow at the filled dots."], ["unknown", "the split between rain and groundwater."]],
    };
  }
  const { total, ground, land, share } = mix;
  const wet = share < 0.5;
  const part = wet ? 1 - share : share;
  const most = part >= 0.9 ? "nearly all" : part >= 0.55 ? "most" : "about half";
  const past = day.past;
  const secs = 88000 / total;
  const pool = secs < 100 ? `${Math.round(secs)} seconds` : `${Math.round(secs / 60)} minutes`;
  const place = H != null ? "near Hildreth" : "at the last gauge reporting";
  return {
    title: `${day.when}, ${most} of this river ${wet ? (past ? "was rain off the land" : "is rain off the land") : past ? "came up out of the ground" : "is coming up out of the ground"}`,
    body: `${key}${splitHtml(ground, land)}<p>${past ? "It ran" : "It's running"} ${measured(H ?? total)} cubic feet a second ${place}, an Olympic pool every ${pool}.</p>`,
    sure: [
      ["measured", `flow at the ${count(mix.stations.length)} filled dots on the Santa Fe.`],
      ["estimated", "the split between the two."],
      ["unknown", `what ${springs - 1} of the ${springs} mapped springs ${past ? "gave" : "are giving"}.`],
    ],
  };
}

function splitHtml(ground: number, land: number): string {
  return `<div class="viz"><div class="split" role="img" aria-label="About ${roundish(ground)} cubic feet a second out of the ground, about ${roundish(land)} off the land"><i style="background:var(--chart-spring);flex:${ground.toFixed(1)}"></i><i style="background:var(--chart-tannin);flex:${land.toFixed(1)}"></i></div>
<div class="ends"><span>Out of the ground, ${estimated(ground)}</span><span>Off the land, ${estimated(land)}</span></div></div>`;
}

export function rainStep(now: Day, dry: Day): Telling {
  const a = dry.flows.W;
  const b = now.flows.W;
  let compare = "";
  if (b == null) compare = ` The gauge at Worthington Springs isn't reporting. On ${dry.name} it read ${measured(a)}.`;
  else if (a != null) {
    const ratio = b / a;
    const nowRan = now.past ? "it ran" : "it's running";
    compare =
      b < 1
        ? ` ${now.when}, it has all but stopped at Worthington Springs. On ${dry.name}, a dry day, it ran ${measured(a)}.`
        : ` At Worthington Springs it ran ${measured(a)} on ${dry.name}, a dry day. ${now.when}, ${nowRan} ${measured(b)}${ratio > 1.3 ? `, ${timesAsMuch(ratio)}` : ""}.`;
  }
  return {
    title: "It starts as rain on swamps and pine woods",
    body: `<p>Swamp plants stain the upper river as dark as tea. Up here it lives and dies by the weather.${compare}</p>`,
    sure: [["measured", "flow at Worthington Springs."], ["unknown", "flow on the thin dashed reaches. They have no gauge on this map."]],
  };
}

export function sinkStep(day: Day, dyeMiles: number): Telling {
  const { O, R } = day.flows;
  const both = O != null && R != null;
  const past = day.past;
  return {
    title: "Then the river goes down a hole",
    body: `<p>At O'Leno State Park the Santa Fe sinks into the limestone. It comes back up at River Rise, about three miles away.${both ? ` ${day.when}, ${measured(O)} ${past ? "went" : "is going"} in and ${measured(R)} ${past ? "came" : "is coming"} out.` : ""}</p>
<p>In 2005, dye put in Mill Creek Sink came up at Hornsby Spring, ${Math.round(dyeMiles)} miles off, <b>12 to 13 days</b> later.</p>`,
    sure: [
      ["measured", both ? "flow on both sides, and the dye's arrival." : "when the dye came up."],
      ["estimated", "the dotted routes. They're only sketches."],
      ["unknown", "the real paths, and how long the river is under."],
    ],
  };
}

export function springsStep(day: Day, passed: number): Telling {
  const { R, F, I } = day.flows;
  const past = day.past;
  const both = R != null && F != null;
  const up = both && F > R;
  return {
    title: up && F / R >= 2 ? "The ground gives back far more than it took" : up ? "The ground gives it back, and more" : "Springs line the lower river",
    body: `<p>${both ? `From River Rise to Fort White the river ${past ? "went" : "goes"} from ${measured(R)} to ${measured(F)}` : "Below River Rise the Santa Fe runs on toward Fort White"}, passing ${passed} mapped springs.${both && !up ? " High water upstream is hiding what they add." : ""}${I != null ? ` Then the Ichetucknee ${past ? "brought" : "brings"} ${measured(I)} more, spring water nearly from its first yard.` : ""}</p>
<p>In this year's drought, nine springs in north-central Florida stopped for a time, and Poe Spring was down to a trickle.</p>`,
    sure: [
      ["measured", "the change from gauge to gauge."],
      ["estimated", "that all of the gain is groundwater. In a flood, some is runoff."],
      ["unknown", "how much each spring gives. A hollow ring has no gauge."],
    ],
  };
}

/** Compares the two days' water off the land and out of the ground. `chart` is their picture. */
export function daysStep(now: Day, dry: Day, chart: string): Telling {
  const a = dry.model.mix;
  const b = now.model.mix;
  if (!a || !b) return { title: "A dry day, for comparison", body: `<p>There aren't enough gauges reporting to set ${now.name} beside ${dry.name}.</p>`, sure: [["measured", "flow at the filled dots."]] };
  const land = b.land / Math.max(1, a.land);
  const ground = b.ground / Math.max(1, a.ground);
  const total = b.total / a.total;
  const steady = ground > 0.75 && ground < 1.33;
  const near = (r: number) => (r > 0.95 && r < 1.05 ? "about the same" : r > 1 ? `about ${times(r)} times as big` : `about ${Math.round(r * 100)}% as big`);
  const pulse = condition(now.flows) === "pulse";
  const same = steady && land > 0.67 && land < 1.5;
  const title = pulse ? "The high water hasn't reached the bottom yet" : same ? `${now.past ? now.name : "Today"} looks a lot like that dry day` : steady && land > 2 ? "Rain makes this river big. The ground keeps it running." : total > 1 ? "More water than on that dry day" : "Even less water than on that dry day";
  const notes: SureLine[] = [["measured", "the flow at each dot."], ["estimated", "the colors, and everything between the dots."]];
  const { F, I, H } = now.flows;
  const over = F != null && I != null && H != null ? F + I - H : 0;
  notes.push(["unknown", over > 20 ? `why the gauges don't add up. Fort White plus the Ichetucknee is ${fmtCfs(over)} more than Hildreth, downstream.` : "what a usual day looks like. This is only two."]);
  return {
    title,
    body: `<div class="viz">${chart}</div><p>Next to ${dry.name}, the rain's part is ${near(land)}, and the ground's part is ${near(ground)}.</p>`,
    sure: notes,
  };
}

export function endStep(day: Day, other: Day): Telling {
  const { B, Bl, H, Fn } = day.flows;
  const mix = day.model.mix;
  const past = day.past;
  const share = mix && Bl ? mix.total / Bl : null;
  const otherFn = other.flows.Fn;
  const fanning =
    Fn == null ? "Fanning Springs, by the river farther down, has no reading."
    : Fn < 0 ? `<b>Fanning Springs ${past ? "ran" : "is running"} backward.</b> Its gauge ${past ? "read" : "reads"} ${measured(Fn)}. The high river is pushing down into the spring.`
    : `Fanning Springs ${past ? "was adding" : "is adding"} ${measured(Fn)}.${otherFn != null && otherFn < 0 ? ` ${other.when}, it's running backward, at ${measured(otherFn)}: the high river is pushing down into the spring.` : " When the Suwannee is high enough, it pushes back down into the spring, and the gauge reads below zero."}`;
  const gap = B != null && Bl != null && H != null ? B + H - Bl : 0;
  return {
    title: "It ends in the Suwannee, on the way to the Gulf",
    body: `<p>${share != null && share < 1 ? `The Santa Fe ${past ? "was" : "is"} roughly <span class="est">${Math.max(1, Math.round(share * 100))} of every 100 gallons</span> passing Bell. ` : "The Santa Fe joins the Suwannee below Hildreth. "}The rest of the trip is off this map.</p><p>${fanning}</p>`,
    sure: [
      ["measured", "flow at the filled dots."],
      ...(share != null && share < 1 ? ([["estimated", "the Santa Fe's share of the Suwannee."]] as SureLine[]) : []),
      ["unknown", `the Suwannee's own mix, so it's gray.${gap > 200 ? ` Also where ${fmtCfs(gap)} went before Bell: soaked in, still on its way, or gauge error.` : ""}`],
    ],
  };
}

// ---------- the steps underground ----------

export function underStep(era: string, newest: string, rise: number, river: number): Telling {
  return {
    title: "Lift off the ground, and there is more water",
    body: `<p>This is the Floridan aquifer: limestone, full of water. The lines show how high it stood in ${era === "Before development" ? "the years before development" : era}, in feet above the sea. It creeps downhill, from the ${Math.floor(rise / 10) * 10}-foot rise in the east to about ${Math.round(river / 5) * 5} feet by the river at Fort White.</p>`,
    sure: [
      ["measured", "water levels in wells. This page has only the maps drawn from them."],
      ["estimated", "the lines, and all the color between them."],
      ["unknown", `how it looks now. The newest map is ${newest}.`],
    ],
  };
}

export interface YearsFacts {
  /** Highest level in the east: on the first two maps, and on every map since. */
  early: number;
  late: number;
  /** Level under the ring now and on the first map. */
  level: number;
  first: number;
  isFirst: boolean;
}

export function yearsStep(k: YearsFacts, chart: string): Telling {
  const d = k.level - k.first;
  const sunk = k.late < k.early - 5;
  const cmp = k.isFirst ? "on the first map" : Math.abs(d) < 5 ? "too close to the first map to call" : `${Math.round(Math.abs(d))} ${d < 0 ? "below" : "above"} the first map`;
  return {
    title: sunk ? "The hill that pushes the water has sunk" : "Twenty maps of the same water",
    body: `<p>${sunk ? `The first two maps put the eastern rise near ${Math.round(k.early / 5) * 5} feet. No map since has it above ${Math.ceil(k.late / 5) * 5}.` : "Twenty maps, drawn by different hands from different wells."}</p>
<div class="viz">${chart}</div><p>Under the ring: <span class="est">about ${Math.round(k.level)} feet</span>, ${cmp}. Tap the map to move the ring.</p>
<p>USGS estimates the Ichetucknee lost about 23 percent of its flow from 1900 to 2009, and ties it to pumping farther east.</p>`,
    sure: [
      ["measured", "flow at Fort White. It swings with the rain."],
      ["estimated", "every level, give or take 5 feet, and the hollow flow bars."],
      ["unknown", "from these maps alone, why it sank."],
    ],
  };
}

export interface PourFacts {
  /** How many of the maps send it to each place. */
  santaFe: number;
  viaIchetucknee: number;
  maps: number;
  /** The dyed sink it was poured into for the demonstration, or null for a tap. */
  demo: string | null;
  /** An untraced sink within a few miles, or null. */
  nearLost: string | null;
}

export function pourStep(p: PourFacts, tally: string, check: { ok: number; n: number }): Telling {
  const { santaFe: sf, viaIchetucknee: ich, maps } = p;
  const where = `the Santa Fe${ich ? (ich < sf ? `, ${count(ich)} by way of the Ichetucknee` : ", by way of the Ichetucknee") : ""}`;
  const hint = p.nearLost ? ` You're by ${p.nearLost}. No trace here has followed that water, so take this as a hint.` : sf > maps * 0.3 && sf < maps * 0.7 ? " The maps disagree here, so nobody should be sure." : "";
  return {
    title: "Pour water anywhere and see where it goes",
    body: `<p>Tap the map. Your water follows the slope of all ${maps} maps at once, like hurricane tracks.</p>
<p>${p.demo ? `This went in at ${p.demo}, where real dye did in 2005. ` : ""}<b>${sf} of ${maps} maps</b> send it to ${where}.${hint}</p><div class="viz">${tally}</div>`,
    sure: [
      ["measured", `the 2005 dye, nothing else. From those two sinks, ${check.ok === check.n ? `all ${maps} maps agree with it` : `${check.ok} of ${check.n} tracks agree with it`}.`],
      ["estimated", "every track. Real water takes cracks no map shows."],
      ["unknown", "how long it takes. Caves take days; solid rock can take decades."],
    ],
  };
}

export const unknownStep = (): Telling => ({
  title: "Some of it nobody has followed",
  body: `<p>Hogtown Creek drains most of west Gainesville and ends at Haile Sink. Where that water comes back up hasn't been traced.</p>
<p>People say Alachua Sink feeds the Santa Fe. No dye study here has shown it.</p><p><button class="linkb" type="button" id="more">How every number here was worked out</button></p>`,
  sure: [["unknown", "where these three sinks lead, or the shape of nearly any route underground."]],
});

// ---------- cards ----------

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

/** What Fort White's card adds: how much of its water joined below O'Leno. */
export function fortWhiteNote(f: Flows): string {
  if (f.F == null) return "Fort White has no reading.";
  const fw = `Fort White: ${cfs(f.F)}`;
  if (f.O == null) return `${fw}.`;
  if (f.F <= f.O) return `${fw}, no more than at O'Leno (${fmtCfs(f.O)} cfs), because high water is still moving downstream.`;
  return `${fw}, with about <b>${Math.round(springShare(f) * 100)}%</b> of it entering below O'Leno, mostly through springs.`;
}

