import { describe, expect, it } from "vitest";
import { tellingHtml } from "../shared/steps";
import type { FlowKey, Flows } from "../shared/types";
import { model, type Course, type Layout } from "./river";
import { condition, daysStep, endStep, fanningNote, fortWhiteNote, rainStep, riseNote, riverStep, sinkStep, springsStep, timesAsMuch, type Day } from "./story";

// Real readings from USGS on four kinds of day.
const rest = { B: 2680, Bl: 3620, Wx: 5950, Fn: 71.8 };
const dry: Flows = { W: 40.9, O: 87.9, R: 94.9, U: 110, F: 664, I: 216, H: 1140, ...rest }; // Sep 23, 2026
const rising: Flows = { W: 1470, O: 1130, R: 712, U: 768, F: 1220, I: 257, H: 2000, ...rest }; // Dec 15, 2026
const crest: Flows = { W: 4650, O: 3000, R: 2070, U: 1900, F: 2070, I: 273, H: 2260, ...rest }; // Dec 17, 2026
const high: Flows = { W: 1320, O: 2220, R: 2200, U: 2150, F: 2850, I: 299, H: 3020, ...rest }; // Dec 21, 2026

describe("condition", () => {
  it("follows how much of Hildreth's flow joined below O'Leno", () => {
    expect([dry, rising, high, crest].map(condition)).toEqual(["springs", "even", "upstream", "pulse"]);
  });

  it("needs both gauges", () => {
    expect(condition({ ...dry, O: null })).toBeNull();
    expect(condition({ ...dry, H: null })).toBeNull();
    expect(condition({ ...dry, H: 0 })).toBeNull();
  });
});

const point = (n: number, under: [number, number] | null = null): Course => {
  const flags = new Uint8Array(n);
  if (under) flags.fill(1, under[0], under[1] + 1);
  const pts = Array.from({ length: n }, (_, i): [number, number] => [i, 0]);
  return { n, pts, under: flags, lod: [pts, pts, pts], sink: flags.indexOf(1), rise: flags.lastIndexOf(1) };
};
const layout: Layout = {
  santaFe: point(1000, [300, 340]), ichetucknee: point(60), suwannee: point(400), ichJoin: 850, sfJoin: 150,
  at: { W: 100, O: 280, R: 342, U: 380, F: 600, H: 900, I: 30, B: 50, Bl: 200, Wx: 380, Fn: 380 },
};
const day = (flows: Flows, past = false): Day => ({ id: past ? "dry" : "now", flows, model: model(flows, layout), past, when: past ? "On September 23" : "Right now", name: past ? "September 23" : "now" });
const dryDay = day(dry, true);

describe("steps", () => {
  it("says the river comes out of the ground only when it mostly does", () => {
    expect(riverStep(day(dry), 25).title).toBe("Right now, nearly all of this river is coming up out of the ground");
    expect(riverStep(day(high), 25).title).toBe("Right now, most of this river is rain off the land");
    expect(riverStep(day(crest), 25).title).toBe("High water is moving down the river");
  });

  it("tells a past day in the past", () => {
    expect(riverStep(dryDay, 25).title).toContain("On September 23, nearly all of this river came up");
    expect(endStep(dryDay, day(high)).body).toContain("Fanning Springs was adding <b>72</b>");
  });

  it("says when Fanning Springs runs backward, on either day", () => {
    const back = day({ ...high, Fn: -25.2 });
    expect(endStep(back, dryDay).body).toContain("Fanning Springs is running backward");
    expect(endStep(dryDay, back).body).toContain("−25");
  });

  it("compares the two days without calling a flood in progress a big river", () => {
    expect(daysStep(day(high), dryDay, "").title).toBe("Rain makes this river big. The ground keeps it running.");
    expect(daysStep(day(crest), dryDay, "").title).toBe("The high water hasn't reached the bottom yet");
    expect(daysStep(day(dry), dryDay, "").title).toBe("Today looks a lot like that dry day");
  });

  it("gives no ratio when Worthington Springs runs dry", () => {
    const s = rainStep(day({ ...dry, W: 0 }), dryDay).body;
    expect(s).toContain("all but stopped");
    expect(s).not.toMatch(/Infinity|NaN|times/);
  });

  it("never prints a missing reading", () => {
    const keys = Object.keys(dry) as FlowKey[];
    for (const gone of [...keys.map((k) => [k]), keys]) {
      const d = day({ ...dry, ...Object.fromEntries(gone.map((k) => [k, null])) });
      for (const t of [riverStep(d, 25), rainStep(d, dryDay), sinkStep(d, 6), springsStep(d, 15), daysStep(d, dryDay, ""), endStep(d, dryDay), endStep(dryDay, d)]) {
        expect(tellingHtml(t), gone.join()).not.toMatch(/NaN|Infinity|undefined|null|—/);
      }
    }
  });
});

describe("notes", () => {
  it("says when the Suwannee runs back into Fanning Springs", () => {
    expect(fanningNote(dry)).toBe("72 cfs, measured directly by USGS.");
    expect(fanningNote({ ...high, Fn: -25.2 })).toContain("Running backward");
    expect(fanningNote({ ...high, Fn: -25.2 })).toContain("about 25 cfs");
    expect(fanningNote({ ...high, Fn: null })).toContain("no reading");
  });

  it("compares River Rise with O'Leno either way", () => {
    expect(riseNote(dry)).toContain("carrying more water than went in");
    expect(riseNote(high)).toContain("but not now");
    expect(riseNote({ ...dry, O: null })).toBe("The river reappears here after running underground.");
  });

  it("doesn't give Fort White a spring share while high water passes", () => {
    expect(fortWhiteNote(dry)).toContain("87%");
    expect(fortWhiteNote(crest)).not.toContain("%");
    expect(fortWhiteNote({ ...dry, O: null })).toBe("Fort White: <b>664 cfs</b>.");
  });

  it("rounds ratios to what the gauges can support", () => {
    expect([27.87, 2.29, 3.01].map(timesAsMuch)).toEqual(["about 28 times as much", "about 2.3 times as much", "about 3 times as much"]);
  });
});
