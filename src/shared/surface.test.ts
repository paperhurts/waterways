import { describe, expect, it } from "vitest";
import { project } from "./geo";
import { EDGE, Ground, HOLLOW, contourLines } from "./surface";

const grid = { lon0: -83, lat0: 29.5, res: 0.01, nx: 41, ny: 31 };
const levels = (f: (c: number, r: number) => number) => Float32Array.from({ length: grid.nx * grid.ny }, (_, i) => f(i % grid.nx, Math.floor(i / grid.nx)));
const at = (c: number, r: number) => project(grid.lon0 + c * grid.res, grid.lat0 + r * grid.res);
/** A river running north to south at column 8. */
const river = { code: 1, pts: Array.from({ length: grid.ny }, (_, r) => at(8, r)) };

describe("Ground", () => {
  const ground = new Ground(grid, [river]);

  it("goes from the map to the grid and back", () => {
    const [c, r] = ground.toGrid(at(12, 5));
    expect(c).toBeCloseTo(12);
    expect(r).toBeCloseTo(5);
    expect(ground.inside([40.5, 3])).toBe(false);
  });

  it("runs water down the slope to the river", () => {
    const f = ground.prepare(levels((c) => 10 + c * 2));
    const t = ground.trace(f, at(30, 15));
    expect(t.fate).toBe(1);
    const [c, r] = ground.toGrid(t.pts[t.pts.length - 1]);
    expect(c).toBeCloseTo(8, 0);
    expect(r).toBeCloseTo(15, 0);
  });

  it("sends water off the edge when the ground slopes away from the river", () => {
    const f = ground.prepare(levels((c) => 100 - c * 2));
    expect(ground.trace(f, at(25, 15)).fate).toBe(EDGE);
  });

  it("fills a shallow dip as drawing noise but stops in a deep hollow", () => {
    const dip = (deep: number) => ground.prepare(levels((c, r) => 10 + c * 2 - deep * Math.exp(-((c - 25) ** 2 + (r - 15) ** 2) / 18)));
    expect(ground.trace(dip(12), at(27, 15)).fate).toBe(1);
    expect(ground.trace(dip(50), at(27, 15)).fate).toBe(HOLLOW);
  });

  it("gives every cell a way out", () => {
    const f = ground.prepare(levels((c, r) => 30 + 10 * Math.sin(c / 3) * Math.cos(r / 4)));
    expect(f.fate.every((x) => x > 0)).toBe(true);
  });

  it("counts the surfaces that agree", () => {
    const all = [ground.prepare(levels((c) => 10 + c * 2)), ground.prepare(levels((c) => 100 - c * 2))];
    expect(ground.agreement(all, [1])[ground.cellAt([30, 15])]).toBeCloseTo(0.5);
  });
});

describe("contourLines", () => {
  it("joins each level into whole lines", () => {
    const cone = levels((c, r) => 50 - 3 * Math.hypot(c - 20, r - 15));
    const [ring] = contourLines(cone, grid.nx, grid.ny, 10).filter((k) => k.level === 30);
    expect(ring.lines).toHaveLength(1);
    const [line] = ring.lines;
    expect(line[0]).toEqual(line[line.length - 1]);
    for (const [c, r] of line) expect(Math.hypot(c - 20, r - 15)).toBeCloseTo(20 / 3, 0);
  });
});
