// Tagged animals' tracks, lined up with the calendar: each shows where it was on this day
// of the year it wore its tag.

import type { AnimalKind, AnimalTrack } from "../shared/types";

export interface Animal extends Omit<AnimalTrack, "path"> {
  /** Day of the year (0 = January 1) and the time the track starts. */
  doy0: number;
  t0: number;
  /** Per point: day of the track, position, miles so far, and whether the leg to it crosses a long gap. */
  day: number[];
  lon: number[];
  lat: number[];
  far: number[];
  guessed: boolean[];
  /** The days with a real position. */
  fixDays: number[];
}

export interface Whereabouts {
  /** Days into the track. */
  into: number;
  lon: number;
  lat: number;
  /** Miles swum so far. */
  miles: number;
  /** Heard from within SURE_DAYS. */
  sure: boolean;
  /** Days between the positions on either side of now. */
  quiet: number;
  /** 0 to 1: fades in and out at the track's ends. */
  fade: number;
}

const DAY = 86400e3;
const SURE_DAYS = 3;
/** A leg across more than this many days without a position is a guess. */
const GAP_DAYS = 6;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHARKS: ReadonlySet<AnimalKind> = new Set(["white", "bull", "blacktip", "spinner"]);

export const isShark = (a: { kind: AnimalKind }): boolean => SHARKS.has(a.kind);

/** Day of a 365-day year, 0 = January 1. February 29 counts as the 28th's next day, March 1. */
export const dayOfYear = (month: number, date: number): number => Math.min(364, MONTH_DAYS.slice(0, month).reduce((a, b) => a + b, 0) + date - 1);

export function dayName(doy: number): string {
  let n = Math.floor(((doy % 365) + 365) % 365);
  let m = 0;
  while (n >= MONTH_DAYS[m]) n -= MONTH_DAYS[m++];
  return `${MONTHS[m]} ${n + 1}`;
}

export function decodeAnimal({ path, ...a }: AnimalTrack): Animal {
  const t0 = Date.parse(a.start);
  const d = new Date(t0);
  const out: Animal = { ...a, t0, doy0: dayOfYear(d.getUTCMonth(), d.getUTCDate()), day: [], lon: [], lat: [], far: [], guessed: [], fixDays: [] };
  for (let i = 0; i < path.length; i += 4) {
    out.day.push(path[i]);
    out.lon.push(path[i + 1]);
    out.lat.push(path[i + 2]);
    if (path[i + 3]) out.fixDays.push(path[i]);
  }
  let far = 0;
  for (let i = 0; i < out.day.length; i++) {
    if (i) far += Math.hypot((out.lon[i] - out.lon[i - 1]) * 69.17 * Math.cos((out.lat[i] * Math.PI) / 180), (out.lat[i] - out.lat[i - 1]) * 69);
    out.far.push(far);
    const next = out.fixDays.find((q) => q >= out.day[i]);
    const last = out.fixDays.filter((q) => q < out.day[i]).pop();
    out.guessed.push(next !== undefined && last !== undefined && next - last > GAP_DAYS);
  }
  // Scaled to the file's own total, so the count ends where the card says.
  if (far) out.far = out.far.map((m) => (m / far) * a.miles);
  return out;
}

/** Where an animal was on a day of the year, or null if its tag wasn't on. */
export function whereIs(a: Animal, doy: number): Whereabouts | null {
  const into = (((doy - a.doy0) % 365) + 365) % 365;
  if (into > a.days) return null;
  let lo = 0;
  let hi = a.day.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (a.day[m] <= into) lo = m;
    else hi = m;
  }
  const span = a.day[hi] - a.day[lo];
  const f = span > 0 ? Math.min(1, Math.max(0, (into - a.day[lo]) / span)) : 0;
  const mix = (v: number[]) => v[lo] + (v[hi] - v[lo]) * f;
  return {
    into,
    lon: mix(a.lon),
    lat: mix(a.lat),
    miles: mix(a.far),
    quiet: (a.fixDays.find((q) => q >= into) ?? a.days) - (a.fixDays.filter((q) => q <= into).pop() ?? 0),
    sure: a.fixDays.some((q) => Math.abs(q - into) <= SURE_DAYS),
    fade: Math.min(1, (into + 0.4) / 2, (a.days - into + 0.4) / 2),
  };
}

/** What to call each animal nobody has named: the end of its tag number, as long as it takes to tell it from its own kind. */
export function tagEnds(all: { kind: AnimalKind; id: string }[]): Map<string, string> {
  // A marlin's number starts with its year and ends in zeros.
  const digits = (a: { kind: AnimalKind; id: string }) => (a.kind === "marlin" ? a.id.slice(0, 4) : a.id).replace(/\D/g, "");
  return new Map(all.map((a) => {
    const mine = digits(a);
    const others = all.filter((b) => b !== a && b.kind === a.kind).map(digits);
    let n = 2;
    while (n < mine.length && others.some((o) => o.slice(-n) === mine.slice(-n))) n++;
    return [a.id, mine.slice(-n)];
  }));
}

/** The real date `into` days along a track. */
export function dateOf(a: Animal, into: number): string {
  const d = new Date(a.t0 + Math.floor(into) * DAY);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}
