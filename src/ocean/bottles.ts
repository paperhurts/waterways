// Messages in bottles. Each is a note at a spot in the sea, kept in this browser only
// (localStorage). A bottle drifts in real time: whenever the page opens, it rides the
// newest currents for as long as it's been since the last look.

import { type Field, type LonLat, STEP_DAYS, ride } from "./currents";

export interface Bottle {
  id: string;
  note: string;
  /** When it went in, and when it had got as far as the trail's end: epoch ms. */
  thrown: number;
  at: number;
  /** Where it's been, oldest first; the last is where it is. */
  trail: LonLat[];
  miles: number;
  /** Set once it's washed ashore or left the map; it stays there. */
  end: "shore" | "edge" | null;
}

export const NOTE_MAX = 240;
export const BOTTLES_MAX = 12;
const KEY = "ocean-bottles";
const DAY = 86400e3;
/** Trail points kept: one every half day, for well over a year. */
const TRAIL_EVERY = Math.round(0.5 / STEP_DAYS);
const TRAIL_MAX = 1000;

type Land = (lon: number, lat: number) => boolean;
type Store = Pick<Storage, "getItem" | "setItem">;

export const position = (b: Bottle): LonLat => b.trail[b.trail.length - 1];

export function newBottle(note: string, at: LonLat, now: number): Bottle {
  return { id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, note: note.trim().slice(0, NOTE_MAX), thrown: now, at: now, trail: [at], miles: 0, end: null };
}

/** A long trail loses every other point, but keeps where it started and where it is. */
const thin = (trail: LonLat[]): LonLat[] => (trail.length <= TRAIL_MAX ? trail : trail.filter((_, i) => i % 2 === 0 || i === trail.length - 1));

/** Drift a bottle from its last known time to now. Returns it unchanged if there's nothing to do. */
export function catchUp(b: Bottle, field: Field, onLand: Land, now: number): Bottle {
  const days = (now - b.at) / DAY;
  if (b.end || days < STEP_DAYS) return b;
  const r = ride(field, onLand, position(b), days);
  // A new day's grid can lose the water a bottle near shore was floating in.
  if (!r) return { ...b, at: now, end: "shore" };
  const more = r.path.filter((_, i) => i > 0 && (i % TRAIL_EVERY === 0 || i === r.path.length - 1));
  return {
    ...b,
    at: b.at + r.days * DAY,
    trail: thin([...b.trail, ...more]),
    miles: b.miles + r.miles,
    end: r.end === "sea" ? null : r.end,
  };
}

function isBottle(x: unknown): x is Bottle {
  const b = x as Bottle | null;
  return (
    !!b && typeof b === "object" && typeof b.id === "string" && typeof b.note === "string" &&
    [b.thrown, b.at, b.miles].every(Number.isFinite) && [null, "shore", "edge"].includes(b.end) &&
    Array.isArray(b.trail) && b.trail.length > 0 && b.trail.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
  );
}

export function loadBottles(store: () => Store): Bottle[] {
  try {
    const list: unknown = JSON.parse(store().getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter(isBottle).slice(0, BOTTLES_MAX) : [];
  } catch {
    return [];
  }
}

/** False when the browser won't store it (private browsing, blocked, or full). */
export function saveBottles(store: () => Store, bottles: Bottle[]): boolean {
  try {
    store().setItem(KEY, JSON.stringify(bottles));
    return true;
  } catch {
    return false;
  }
}
