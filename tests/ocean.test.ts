// Checks on the ocean page's data. The deploy runs these on freshly fetched currents and
// tides, and keeps the checked-in files if they fail.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeAnimal, isShark, tagEnds, whereIs } from "../src/ocean/animals";
import { decodeField, fastest, sample } from "../src/ocean/currents";
import { decodeTides, height } from "../src/ocean/tides";
import { ANIMAL_KINDS, type AnimalsFile, type CoastFile, type CurrentsFile, type TideStation, type TidesFile } from "../src/shared/types";

const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const currents = read<CurrentsFile>("public/data/ocean/currents.json");
const tideFile = read<TidesFile>("public/data/ocean/tides.json");
const coast = read<CoastFile>("public/data/ocean/coast.json");
const { animals } = read<AnimalsFile>("public/data/ocean/animals.json");
const field = decodeField(currents);
const tides = decodeTides(tideFile);

describe("currents", () => {
  it("fills its grid", () => {
    for (const a of [field.u, field.v, field.z]) expect(a.length).toBe(currents.rows * currents.cols);
    expect(field.z.every(Number.isFinite)).toBe(true);
    expect(field.time).toBeGreaterThan(Date.parse("2026-12-01"));
  });

  it("has a Gulf Stream running north off Florida, at a believable speed", () => {
    const { speed } = fastest(field, -82.5, 24, -78.6, 31);
    expect(speed).toBeGreaterThan(0.8);
    expect(speed).toBeLessThan(3.5);
    const north = [28, 28.6, 29.2].map((lat) => Math.max(...[-80, -79.8, -79.6, -79.4, -79.2, -79].map((lon) => sample(field, lon, lat)?.[1] ?? 0)));
    for (const v of north) expect(v).toBeGreaterThan(0.4);
  });

  it("knows no current in the middle of Florida", () => {
    expect(sample(field, -81.5, 28.2)).toBeNull();
  });
});

describe("tides", () => {
  it("covers every station in the config, in order: coast.json names them by position", () => {
    const config = read<{ stations: Omit<TideStation, "t" | "h">[] }>("config/tides.json").stations;
    expect(tideFile.stations.map(({ id, name }) => [id, name])).toEqual(config.map(({ id, name }) => [id, name]));
  });

  it("has a year of highs and lows that take turns, at Florida heights", () => {
    expect(tides.to - tides.from).toBeGreaterThan(360 * 86400e3);
    for (const s of tides.stations) {
      expect(s.h.length, s.name).toBe(s.times.length);
      expect(s.times.every((t, i) => !i || t > s.times[i - 1]), s.name).toBe(true);
      expect(Math.min(...s.h), s.name).toBeGreaterThan(-300);
      expect(Math.max(...s.h), s.name).toBeLessThan(900);
      expect(Number.isFinite(height(s, tides.from + 1e9)), s.name).toBe(true);
    }
  });
});

describe("coast", () => {
  it("blends the shore's tide from open-water stations only, with shares that add up", () => {
    for (const line of coast.coast) {
      expect(line.length % 8).toBe(0);
      for (let i = 0; i < line.length; i += 8) {
        const pairs = [2, 4, 6].map((o) => [line[i + o], line[i + o + 1]]);
        for (const [s, share] of pairs) if (share) expect(tideFile.stations[s]?.riv, `station ${s}`).toBeUndefined();
        expect(Math.abs(pairs.reduce((sum, p) => sum + p[1], 0) - 100)).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe("animals", () => {
  it("has whole tracks of known kinds, each with its own id", () => {
    expect(new Set(animals.map((a) => a.id)).size).toBe(animals.length);
    for (const a of animals) {
      expect(ANIMAL_KINDS, a.id).toContain(a.kind);
      expect(a.path.length % 4, a.id).toBe(0);
      expect(a.days, a.id).toBeLessThan(365);
      const d = decodeAnimal(a);
      expect(d.day.every((x, i) => !i || x >= d.day[i - 1]), a.id).toBe(true);
      // Two great whites swam off past Newfoundland, beyond the map's east and north edges.
      const far = a.id === "23P2361" || a.id === "24P2551";
      expect(d.lon.every((x) => x > field.lon0 && x < (far ? -40 : field.lonE)) && d.lat.every((y) => y > field.lat0 && y < (far ? 52 : field.latE)), a.id).toBe(true);
    }
  });

  it("has every great white in Canada's files, and tells all the animals apart by name", () => {
    const whites = animals.filter((a) => a.kind === "white");
    expect(whites.length).toBeGreaterThanOrEqual(31);
    expect(whites.filter((a) => a.nick).map((a) => a.nick)).toEqual(expect.arrayContaining(["Dustin", "Gaston", "Lucas", "Ayden", "Claudine", "Eve"]));
    const ends = tagEnds(animals);
    expect(new Set(animals.map((a) => `${a.kind} ${ends.get(a.id)}`)).size).toBe(animals.length);
  });

  it("always has a shark to track", () => {
    const sharks = animals.filter(isShark).map(decodeAnimal);
    for (let doy = 0; doy < 365; doy++) expect(sharks.some((a) => whereIs(a, doy)), `day ${doy}`).toBe(true);
  });
});
