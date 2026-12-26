// The rivers as water: ribbons as wide as their flow, colored by where the water came
// from, with streaks running down them. Flows ease from one day or map to the next.

import { edgeRuns, type XY } from "../shared/geo";
import type { Viewport } from "../shared/viewport";
import { Known, SPACING, type Course, type Profile } from "./river";

type Rgb = [number, number, number];

/** One river on the map, with its water as it's drawn right now. */
export interface Strand {
  name: string;
  course: Course;
  /** Drawn gray: nobody has worked out its mix. */
  gray: boolean;
  /** Screen position and unit normal of every point. */
  x: Float32Array;
  y: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  shown: Profile;
  from: Profile;
  to: Profile;
}

interface Streak {
  on: Strand | null;
  i: number;
  /** Place across the river, -1 to 1. */
  lane: number;
  age: number;
  life: number;
  /** Screen px a second, and px long. */
  speed: number;
  len: number;
  water: Water;
  width: number;
}

const enum Water { Land, Ground, Gray }

/** Ribbon colors, and the streaks on them. The deep look sits under brighter seep, so it glows more. */
const LAND: Rgb = [214, 133, 54];
const GROUND: Rgb = [86, 214, 204];
const GRAY = "rgb(104,134,150)";
const STREAKS = ["#ffdba6", "#f0fffb", "#d3e2e9"];
const HALO = "rgba(4,30,43,.5)";
const NO_GAUGE = "rgba(240,176,104,.85)";
const EASE_S = 1.1;
const MAX_STREAKS = 700;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const mixCss = (ground: number): string => `rgb(${LAND.map((v, k) => Math.round(lerp(v, GROUND[k], ground))).join()})`;
const copy = (p: Profile): Profile => ({ q: p.q.slice(), ground: p.ground.slice(), known: p.known.slice() });

export class Ribbons {
  readonly strands: Strand[];
  /** Scale with the whole basin in view; zooming past it widens the rivers, but slower than the map. */
  homeScale = 500;
  phone = false;
  private ease = 1;
  private streaks: Streak[] = [];
  /** Where a new streak can start, weighted by the water there. */
  private births: { upTo: number; on: Strand; i: number }[] = [];
  private weight = 0;
  /** Share of the Suwannee that's Santa Fe water, per point, and how much of that is groundwater. */
  private guest: { on: Strand; share: Float32Array; ground: number } | null = null;

  constructor(private view: Viewport, rivers: { name: string; course: Course; gray: boolean }[]) {
    this.strands = rivers.map((r) => {
      const f = () => new Float32Array(r.course.n);
      const none = (): Profile => ({ q: f(), ground: f(), known: new Uint8Array(r.course.n) });
      return { ...r, x: f(), y: f(), nx: f(), ny: f(), shown: none(), from: none(), to: none() };
    });
  }

  /** Set each river's water, by name; a river left out has no gauge. */
  set(water: Record<string, Profile>, guest: { name: string; share: Float32Array; ground: number }, instant: boolean): void {
    for (const s of this.strands) {
      s.from = copy(s.shown);
      s.to = water[s.name] ?? s.to;
      s.shown.known = s.to.known;
    }
    this.guest = { on: this.strands.find((s) => s.name === guest.name)!, ...guest };
    this.ease = instant ? 1 : 0;
    this.settle(0);
  }

  get easing(): boolean {
    return this.ease < 1;
  }

  /** Ease toward the new flows. */
  settle(dt: number): void {
    this.ease = Math.min(1, this.ease + dt / EASE_S);
    const e = 1 - (1 - this.ease) ** 3;
    for (const { shown, from, to } of this.strands) {
      for (let i = 0; i < shown.q.length; i++) {
        shown.q[i] = lerp(from.q[i], to.q[i], e);
        shown.ground[i] = lerp(from.ground[i], to.ground[i], e);
      }
    }
  }

  /** Ribbon width in px for a flow: with its square root, so the Suwannee doesn't bury the rest. */
  width = (q: number): number => (q <= 0 ? 0 : Math.max(1.5, (this.phone ? 0.135 : 0.17) * (this.view.scale / this.homeScale) ** 0.55 * Math.sqrt(q)));

  /** Place every river on screen for the current camera, smoother the farther out it is. */
  project(): void {
    const { X, Y, scale } = this.view;
    const zoom = Math.log2(scale / 620);
    const near = zoom <= 0 ? 2 : zoom < 1.3 ? 1 : 0;
    const far = Math.min(2, near + 1);
    const t = zoom <= 0 ? 0 : clamp(zoom < 1.3 ? zoom / 1.3 : (zoom - 1.3) / 1.3, 0, 1);
    this.births = [];
    this.weight = 0;
    for (const s of this.strands) {
      const { n, lod, under } = s.course;
      const a = lod[far];
      const b = lod[near];
      for (let i = 0; i < n; i++) {
        s.x[i] = X(lerp(a[i][0], b[i][0], t));
        s.y[i] = Y(lerp(a[i][1], b[i][1], t));
      }
      for (let i = 0; i < n; i++) {
        const u = Math.max(0, i - 2);
        const v = Math.min(n - 1, i + 2);
        const dx = s.x[v] - s.x[u];
        const dy = s.y[v] - s.y[u];
        const L = Math.hypot(dx, dy) || 1;
        s.nx[i] = -dy / L;
        s.ny[i] = dx / L;
      }
      for (let i = 2; i < n - 2; i += 2) {
        if (!s.shown.known[i] || under[i] || this.off(s.x[i], s.y[i], 4)) continue;
        this.weight += (this.width(s.shown.q[i]) + 2) * SPACING * scale * 2;
        this.births.push({ upTo: this.weight, on: s, i });
      }
    }
  }

  private off = (x: number, y: number, m: number): boolean => x < -m || y < -m || x > this.view.W + m || y > this.view.H + m;

  private line(c: CanvasRenderingContext2D, s: Strand, a: number, b: number): void {
    c.beginPath();
    c.moveTo(s.x[a], s.y[a]);
    for (let i = a + 1; i <= b; i++) c.lineTo(s.x[i], s.y[i]);
    c.stroke();
  }

  /** Short stretches of gauged, above-ground river on screen; each is drawn at one width and color. */
  private each(step: number, draw: (s: Strand, a: number, b: number, mid: number) => void): void {
    for (const s of this.strands) {
      const { n, under } = s.course;
      for (let a = 0; a < n - 1; a += step) {
        const b = Math.min(n - 1, a + step);
        const mid = (a + b) >> 1;
        if (!s.shown.known[mid] || under[mid] || (this.off(s.x[a], s.y[a], 90) && this.off(s.x[b], s.y[b], 90))) continue;
        draw(s, a, b, mid);
      }
    }
  }

  draw(c: CanvasRenderingContext2D): void {
    c.save();
    c.lineJoin = "round";
    // No gauge, no number: thin, dashed, and still.
    c.setLineDash([5, 4.5]);
    c.lineWidth = 1.5;
    for (const s of this.strands) {
      c.strokeStyle = s.gray ? GRAY : NO_GAUGE;
      const known = s.shown.known.map((k) => (k === Known.No ? 1 : 0));
      for (const run of edgeRuns(known)) if (run.flagged) this.line(c, s, run.from, run.to);
    }
    c.setLineDash([]);
    c.lineCap = "round";
    const color = (s: Strand, i: number) => (s.gray ? GRAY : mixCss(s.shown.ground[i]));
    c.strokeStyle = HALO;
    this.each(12, (s, a, b, m) => {
      c.lineWidth = this.width(s.shown.q[m]) + 5;
      this.line(c, s, a, b);
    });
    // A soft glow, in thin layers so its edge doesn't read as an outline.
    c.globalAlpha = 0.05;
    for (const spread of [18, 13, 9, 5]) {
      this.each(12, (s, a, b, m) => {
        c.strokeStyle = color(s, m);
        c.lineWidth = this.width(s.shown.q[m]) + spread;
        this.line(c, s, a, b);
      });
    }
    c.globalAlpha = 1;
    this.each(6, (s, a, b, m) => {
      c.strokeStyle = color(s, m);
      c.lineWidth = this.width(s.shown.q[m]);
      this.line(c, s, a, b);
    });
    c.setLineDash([0.1, 6]);
    c.lineWidth = 3;
    c.strokeStyle = "#e8f8f5";
    for (const s of this.strands) if (s.course.sink >= 0) this.line(c, s, s.course.sink, Math.min(s.course.n - 1, s.course.rise + 1));
    c.restore();
  }

  private birth(k: Streak, midlife: boolean): void {
    k.on = null;
    if (!this.births.length) return;
    const r = Math.random() * this.weight;
    let lo = 0;
    let hi = this.births.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.births[m].upTo < r) lo = m + 1;
      else hi = m;
    }
    const { on, i } = this.births[lo];
    const w = this.width(on.shown.q[i]);
    k.on = on;
    k.i = i + Math.random() * 2;
    k.lane = (Math.random() * 2 - 1) * 0.74;
    k.life = 1.5 + Math.random() * 2.2;
    k.age = midlife ? Math.random() * k.life : 0;
    k.speed = (13 + Math.random() * 17) * (0.8 + Math.min(1.3, w / 14)) * (this.view.scale / this.homeScale) ** 0.25 * (1 - 0.35 * Math.abs(k.lane));
    k.len = 9 + Math.random() * 15 + w * 0.5;
    k.width = w;
    const g = this.guest;
    const ground = (share: number) => (Math.random() < share ? Water.Ground : Water.Land);
    k.water = !on.gray ? ground(on.shown.ground[i]) : g?.on === on && Math.random() < g.share[i] ? ground(g.ground) : Water.Gray;
  }

  /** Scatter streaks afresh, partway through their lives. */
  seed(): void {
    while (this.streaks.length < MAX_STREAKS) this.streaks.push({ on: null, i: 0, lane: 0, age: 9, life: 0, speed: 0, len: 0, water: Water.Land, width: 0 });
    for (const k of this.streaks) this.birth(k, true);
  }

  run(c: CanvasRenderingContext2D, dt: number): void {
    const px = SPACING * this.view.scale;
    const n = Math.min(this.streaks.length, Math.round(this.weight / 44));
    const groups = new Map<number, Path2D>();
    for (let j = 0; j < n; j++) {
      const k = this.streaks[j];
      k.age += dt;
      if (!k.on || k.age > k.life) this.birth(k, false);
      if (!k.on) continue;
      k.i += (k.speed / px) * dt;
      const s = k.on;
      const at = Math.floor(k.i);
      if (k.i >= s.course.n - 2 || s.course.under[at] || !s.shown.known[at]) {
        this.birth(k, false);
        continue;
      }
      const alpha = Math.sin(Math.PI * clamp(k.age / k.life, 0, 1));
      const fade = alpha > 0.75 ? 3 : alpha > 0.45 ? 2 : alpha > 0.2 ? 1 : 0;
      const key = k.water * 100 + fade * 10 + (k.width > 10 ? 2 : k.width > 4 ? 1 : 0);
      let p = groups.get(key);
      if (!p) groups.set(key, (p = new Path2D()));
      const side = (this.width(s.shown.q[at]) / 2) * k.lane;
      for (let q = 0; q <= 4; q++) {
        const f = Math.max(0, k.i - (k.len / px) * (1 - q / 4));
        const i = Math.floor(f);
        const x = lerp(s.x[i], s.x[i + 1], f - i) + s.nx[i] * side;
        const y = lerp(s.y[i], s.y[i + 1], f - i) + s.ny[i] * side;
        if (q) p.lineTo(x, y);
        else p.moveTo(x, y);
      }
    }
    c.save();
    c.lineCap = "round";
    c.lineJoin = "round";
    for (const [key, p] of groups) {
      c.strokeStyle = STREAKS[Math.floor(key / 100)];
      c.globalAlpha = [0.12, 0.3, 0.52, 0.76][Math.floor(key / 10) % 10];
      c.lineWidth = [0.9, 1.3, 1.8][key % 10];
      c.stroke(p);
    }
    c.restore();
  }

  /** A point `f` of the way (0 to 1) along a river's underground stretch. */
  underground(s: Strand, f: number): XY {
    const i = s.course.sink + f * (s.course.rise - s.course.sink);
    const a = Math.floor(i);
    return [lerp(s.x[a], s.x[a + 1], i - a), lerp(s.y[a], s.y[a + 1], i - a)];
  }
}
