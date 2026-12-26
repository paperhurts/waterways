import { describe, expect, it } from "vitest";
import type { AnimalTrack, TidesFile } from "../shared/types";
import { dateOf, dayName, dayOfYear, decodeAnimal, isShark, tagEnds, whereIs } from "./animals";
import { contours } from "./contours";
import { decodeTides, height, nextTurn } from "./tides";

/** Tagged December 27, 2019, heard daily to day 4, then not until day 14. */
const track: AnimalTrack = {
  kind: "bull", id: "7", how: "ping", src: "bull", start: "2019-12-27", days: 14, fixes: 4, gap: 10, miles: 300, n: 30, s: 27, w: -80, e: -80,
  path: [0, -80, 27, 1, 2, -80, 27.5, 1, 4, -80, 28, 1, 9, -80, 29, 0, 14, -80, 30, 1],
};

describe("animals on the calendar", () => {
  const a = decodeAnimal(track);

  it("shows a track across New Year", () => {
    expect(a.doy0).toBe(dayOfYear(11, 27));
    expect(whereIs(a, dayOfYear(11, 26))).toBeNull();
    expect(whereIs(a, dayOfYear(11, 28))!.lat).toBeCloseTo(27.25);
    const jan = whereIs(a, dayOfYear(0, 5))!;
    expect(jan.into).toBe(9);
    expect(jan.lat).toBeCloseTo(29);
    expect(dateOf(a, jan.into)).toBe("January 5, 2020");
    expect(whereIs(a, dayOfYear(0, 11))).toBeNull();
  });

  it("knows when it's guessing", () => {
    expect(whereIs(a, dayOfYear(11, 30))!.sure).toBe(true);
    expect(whereIs(a, dayOfYear(0, 5))!.sure).toBe(false);
    expect(a.guessed).toEqual([false, false, false, true, true]);
  });

  it("says how long nobody heard from it", () => {
    expect(whereIs(a, dayOfYear(0, 5))!.quiet).toBe(10);
    expect(whereIs(a, dayOfYear(11, 28))!.quiet).toBe(2);
  });

  it("calls animals by the end of their tag numbers, longer where two match", () => {
    const ends = tagEnds([{ kind: "white", id: "09A0465" }, { kind: "white", id: "17P1065" }, { kind: "white", id: "87664" }, { kind: "bull", id: "1264" }, { kind: "marlin", id: "551500300" }]);
    expect([...ends.values()]).toEqual(["465", "065", "64", "64", "15"]);
  });

  it("counts miles up to the file's total", () => {
    expect(whereIs(a, dayOfYear(11, 27))!.miles).toBe(0);
    expect(whereIs(a, dayOfYear(11, 31))!.miles).toBeCloseTo(100);
    expect(whereIs(a, dayOfYear(0, 10))!.miles).toBeCloseTo(300);
  });

  it("names days and sharks", () => {
    expect([dayName(0), dayName(59), dayName(364), dayName(365), dayName(-1)]).toEqual(["January 1", "March 1", "December 31", "January 1", "December 31"]);
    expect(isShark(a)).toBe(true);
    expect(isShark({ kind: "manta" })).toBe(false);
  });
});

describe("tides", () => {
  const file: TidesFile = {
    from: "2026-12-20T00:00:00Z", to: "2026-12-21T00:00:00Z", units: "", source: "",
    stations: [{ id: "1", name: "A", lat: 0, lon: 0, t: [60, 360, 360], h: [0, 400, -20] }],
  };
  const { stations: [s] } = decodeTides(file);
  const at = (h: number) => Date.parse(file.from) + h * 3600e3;

  it("curves between each high and low", () => {
    expect(height(s, at(1))).toBeCloseTo(0);
    expect(height(s, at(4))).toBeCloseTo(2);
    expect(height(s, at(7))).toBeCloseTo(4);
    expect(height(s, at(99))).toBeCloseTo(-0.2);
  });

  it("knows the next turn", () => {
    expect(nextTurn(s, at(2))).toEqual({ time: at(7), feet: 4, high: true, last: at(1) });
    expect(nextTurn(s, at(8))).toMatchObject({ time: at(13), high: false });
  });
});

describe("contours", () => {
  it("joins a hill's contour into one closed loop", () => {
    const n = 21;
    const z = Float32Array.from({ length: n * n }, (_, i) => Math.max(0, 8 - Math.hypot((i % n) - 10, Math.floor(i / n) - 10)));
    const four = contours(z, n, n, 1).find((c) => c.level === 4)!;
    expect(four.lines).toHaveLength(1);
    const [line] = four.lines;
    expect(line[0]).toEqual(line[line.length - 1]);
    for (const [x, y] of line) expect(Math.hypot(x - 10, y - 10)).toBeCloseTo(3.87, 0);
  });
});
