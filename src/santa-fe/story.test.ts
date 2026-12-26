import { describe, expect, it } from "vitest";
import type { Flows } from "../shared/types";
import { condition, fanningNote, fortWhiteNote, lede, riseNote, timesAsMuch } from "./story";

// Real readings from USGS on four kinds of day.
const rest = { B: 2680, Bl: 3620, Wx: 5950, Fn: 71.8 };
const dry: Flows = { W: 40.9, O: 87.9, R: 94.9, U: 110, F: 664, I: 216, H: 1140, ...rest }; // Sep 23, 2026
const rising: Flows = { W: 1470, O: 1130, R: 712, U: 768, F: 1220, I: 257, H: 2000, ...rest }; // Dec 15, 2026
const crest: Flows = { W: 4650, O: 3000, R: 2070, U: 1900, F: 2070, I: 273, H: 2260, ...rest }; // Dec 17, 2026
const high: Flows = { W: 1320, O: 2220, R: 2200, U: 2150, F: 2850, I: 299, H: 3020, ...rest }; // Dec 21, 2026
const MOSTLY = "Most of that rises from springs.";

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

describe("lede", () => {
  it("credits the springs only when they supply most of the river", () => {
    expect(lede(dry)).toContain("about 28 times as much");
    expect(lede(dry)).toContain(MOSTLY);
    for (const f of [rising, crest, high]) expect(lede(f)).not.toContain(MOSTLY);
  });

  it("says when most of the water comes from upstream, with both readings", () => {
    expect(lede(high)).toContain("mostly river water from upstream");
    expect(lede(high)).toContain("2,220 cfs");
    expect(lede(high)).toContain("3,020 cfs");
  });

  it("says when high water hasn't reached the lower river", () => {
    expect(lede(crest)).toContain("High water is moving down the river");
  });

  it("gives no ratio when Worthington Springs runs dry", () => {
    const s = lede({ ...dry, W: 0 });
    expect(s).toContain("all but stopped");
    expect(s).toContain(MOSTLY);
    expect(s).not.toMatch(/Infinity|NaN|times/);
  });

  it("never prints a missing reading", () => {
    for (const k of ["W", "O", "H"] as const) expect(lede({ ...dry, [k]: null }), k).not.toMatch(/NaN|Infinity|—/);
    for (const k of ["O", "H"] as const) expect(lede({ ...dry, [k]: null }), k).not.toContain(MOSTLY);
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
