import { describe, expect, it } from "vitest";
import type { CurrentsFile } from "../shared/types";
import { BOTTLES_MAX, catchUp, loadBottles, newBottle, NOTE_MAX, position, saveBottles } from "./bottles";
import { decodeField, fastest, ride, sample } from "./currents";
import { nearestPlace } from "./places";

const ROWS = 20;
const COLS = 40;
const DAY = 86400e3;
const pack = (f: (r: number, c: number) => number | null) => {
  const a = Int16Array.from({ length: ROWS * COLS }, (_, i) => Math.round((f(Math.floor(i / COLS), i % COLS) ?? -32.768) * 1000));
  return btoa(String.fromCharCode(...new Uint8Array(a.buffer)));
};
/** Half a meter a second due east everywhere, with nothing known in the last ten columns. */
const file: CurrentsFile = {
  time: "2026-12-20T00:00:00Z", lat0: 24, lon0: -90, step: 0.2, rows: ROWS, cols: COLS, source: "",
  u: pack((_, c) => (c < 30 ? 0.5 : null)),
  v: pack((_, c) => (c < 30 ? 0 : null)),
  h: pack((r) => r / 10),
};
const field = decodeField(file);
const sea = () => false;
/** 0.5 m/s is 43.2 km a day: 0.425 degrees of longitude at 24.0–28° N, about 26.8 miles. */
const MILES_A_DAY = 26.8;

describe("currents", () => {
  it("decodes speeds, and leaves gaps as gaps", () => {
    expect(sample(field, -88, 26)).toEqual([0.5, 0]);
    expect(sample(field, -83.3, 26)).toBeNull();
    expect(sample(field, -100, 26)).toBeNull();
    // Drifting things feel a fading current a little way into the gap.
    expect(sample(field, -84, 26, true)![0]).toBeGreaterThan(0);
    expect([field.low, field.high]).toEqual([0, expect.closeTo(1.9)]);
  });

  it("carries things at the current's speed", () => {
    const r = ride(field, sea, [-89, 26], 2)!;
    expect(r.end).toBe("sea");
    expect(r.days).toBeCloseTo(2);
    expect(r.path).toHaveLength(41);
    expect(r.miles).toBeGreaterThan(2 * MILES_A_DAY - 1);
    expect(r.miles).toBeLessThan(2 * MILES_A_DAY + 1);
    expect(r.path[40][1]).toBeCloseTo(26);
  });

  it("stops at the shore, the map's edge, and land", () => {
    expect(ride(field, sea, [-89, 26], 100)!.end).toBe("shore");
    expect(ride(field, sea, [-89, 24.2], 100)!.end).toBe("edge");
    expect(ride(field, () => true, [-89, 26], 1)).toBeNull();
  });

  it("finds the fastest water in a box", () => {
    expect(fastest(field, -89, 25, -87, 26).speed).toBeCloseTo(0.5);
  });
});

describe("bottles", () => {
  const start = Date.parse("2026-12-26T12:00:00Z");
  const bottle = newBottle("  hello  ", [-89, 26], start);

  it("drifts in real time, however often you look", () => {
    const once = catchUp(bottle, field, sea, start + 2 * DAY);
    let often = bottle;
    for (let h = 1; h <= 48; h++) often = catchUp(often, field, sea, start + h * 3600e3);
    expect(once.miles).toBeCloseTo(often.miles, 0);
    expect(position(once)[0]).toBeCloseTo(position(often)[0], 1);
    expect(once.trail[0]).toEqual([-89, 26]);
    expect(once.at).toBeLessThanOrEqual(start + 2 * DAY + 1);
  });

  it("stays put once ashore, and before there's time to move", () => {
    expect(catchUp(bottle, field, sea, start + 60e3)).toBe(bottle);
    const ashore = catchUp(bottle, field, sea, start + 60 * DAY);
    expect(ashore.end).toBe("shore");
    expect(catchUp(ashore, field, sea, start + 90 * DAY)).toBe(ashore);
  });

  it("keeps where a long trail began", () => {
    const long = { ...bottle, trail: Array.from({ length: 1000 }, (_, i) => [-89 + i / 1e4, 26] as [number, number]) };
    const next = catchUp(long, field, sea, start + DAY);
    expect(next.trail.length).toBeLessThan(600);
    expect(next.trail[0]).toEqual([-89, 26]);
  });

  it("round-trips through storage, dropping anything damaged", () => {
    const kept = new Map<string, string>();
    const store = () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    expect(bottle.note).toBe("hello");
    expect(newBottle("x".repeat(999), [0, 0], 0).note).toHaveLength(NOTE_MAX);
    expect(saveBottles(store, [bottle, { ...bottle, trail: [] }, { ...bottle, at: NaN }])).toBe(true);
    expect(loadBottles(store)).toEqual([bottle]);
    saveBottles(store, Array(30).fill(bottle));
    expect(loadBottles(store)).toHaveLength(BOTTLES_MAX);
    kept.set("ocean-bottles", "{oops");
    expect(loadBottles(store)).toEqual([]);
  });

  it("copes with storage being blocked", () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    expect(loadBottles(blocked)).toEqual([]);
    expect(saveBottles(blocked, [bottle])).toBe(false);
  });
});

describe("places", () => {
  it("names a spot by the nearest shore", () => {
    expect(nearestPlace([-81.8, 24.5])).toBe("near Key West");
    expect(nearestPlace([-78.5, 30.38])).toMatch(/^\d+0 miles east of St. Augustine$/);
  });
});
