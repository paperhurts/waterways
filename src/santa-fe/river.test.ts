import { describe, expect, it } from "vitest";
import { Known, SPACING, course, profile } from "./river";

describe("course", () => {
  it("spaces points evenly and keeps the underground stretch", () => {
    const step = SPACING * 10.3;
    const c = course([[0, 0], [step, 0], [2 * step, 0], [3 * step, 0]], [0, 1, 1, 0]);
    const gaps = c.pts.slice(1).map((p, i) => Math.hypot(p[0] - c.pts[i][0], p[1] - c.pts[i][1]));
    for (const g of gaps) expect(g).toBeCloseTo(SPACING, 6);
    expect([c.sink, c.rise]).toEqual([11, 20]);
  });
});

describe("profile", () => {
  const stations = [{ i: 10, q: 100 }, { i: 20, q: 200 }, { i: 30, q: 500 }];

  it("counts gains above the sink as rain and gains below it as groundwater", () => {
    const p = profile(41, stations, [], 20);
    expect(p.q[15]).toBeCloseTo(150);
    expect(p.ground[20]).toBe(0);
    expect(p.q[30]).toBeCloseTo(500);
    expect(p.ground[30]).toBeCloseTo(0.6);
  });

  it("knows nothing above the first gauge, and only guesses past the last", () => {
    const { known } = profile(41, stations, [], 20);
    expect([known[9], known[10], known[25], known[31]]).toEqual([Known.No, Known.Between, Known.Between, Known.Past]);
  });

  it("adds a joining river where it joins, and still meets the next gauge", () => {
    const p = profile(41, stations, [{ i: 25, q: 200 }], 20);
    expect(p.q[25] - p.q[24]).toBeCloseTo(210);
    expect(p.q[30]).toBeCloseTo(500);
  });

  it("takes losses from both kinds of water alike", () => {
    const p = profile(41, [...stations, { i: 40, q: 250 }], [], 20);
    expect(p.q[40]).toBeCloseTo(250);
    expect(p.ground[40]).toBeCloseTo(p.ground[30]);
  });
});
