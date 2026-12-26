// The ocean map's camera: Web Mercator, because it reaches from Mexico to Newfoundland.
// World units are degrees of longitude at Florida's scale; `ox, oy` is where on screen the
// camera's center sits, since the panel covers part of the map.

import type { LonLat } from "./currents";

const KX = Math.cos((28 * Math.PI) / 180);
const DEG = Math.PI / 180;
export const worldX = (lon: number): number => lon * KX;
export const worldY = (lat: number): number => (-Math.log(Math.tan((45 + lat / 2) * DEG)) / DEG) * KX;
export const latOf = (y: number): number => (Math.atan(Math.exp((-y / KX) * DEG)) / DEG) * 2 - 90;

export interface View {
  x: number;
  y: number;
  /** Pixels per world unit. */
  k: number;
  ox: number;
  oy: number;
}
/** Screen px. */
export interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}
/** Degrees: west, south, east, north. */
export type Extent = [number, number, number, number];

const FLY_S = 1.15;
const MAX_ZOOM = 16;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class Camera {
  view: View = { x: worldX(-83), y: worldY(27.8), k: 50, ox: 0, oy: 0 };
  W = 0;
  H = 0;
  /** The part of the map the panel and title leave clear. */
  safe: Box = { l: 0, t: 0, r: 1, b: 1 };
  phone = true;
  /** The scale of the home view, which sizes everything drawn. */
  k0 = 50;
  private flight: { from: View; to: View; t: number } | null = null;

  constructor(private grid: Extent, private home: Extent) {}

  X = (lon: number): number => (lon * KX - this.view.x) * this.view.k + this.view.ox;
  Y = (lat: number): number => (worldY(lat) - this.view.y) * this.view.k + this.view.oy;
  at = (x: number, y: number): LonLat => [((x - this.view.ox) / this.view.k + this.view.x) / KX, latOf((y - this.view.oy) / this.view.k + this.view.y)];

  get zoom(): number {
    return this.view.k / this.k0;
  }
  get flying(): boolean {
    return !!this.flight;
  }
  /** Where the map's visible part ends: at the panel on phones. */
  private get bottom(): number {
    return this.phone ? this.safe.b : this.H;
  }
  /** Where it starts: beside the panel on wide screens, so a short, wide one can still center on Florida. */
  private get left(): number {
    return this.phone ? 0 : this.safe.l;
  }
  private get minK(): number {
    const [w, s, e, n] = this.grid;
    return Math.max(this.bottom / (worldY(s) - worldY(n)), (this.W - this.left) / (worldX(e) - worldX(w))) * 1.03;
  }

  setHomeScale(): void {
    this.k0 = this.fitting(this.home).k;
  }
  private fitting([w, s, e, n]: Extent): View {
    const { l, t, r, b } = this.safe;
    const pad = this.phone ? 8 : 40;
    return {
      x: (worldX(w) + worldX(e)) / 2,
      y: (worldY(s) + worldY(n)) / 2,
      k: Math.min((r - l - 2 * pad) / (worldX(e) - worldX(w)), (b - t - 2 * pad) / (worldY(s) - worldY(n))),
      ox: (l + r) / 2,
      oy: (t + b) / 2,
    };
  }
  /** Centered on a spot, at least `zoom` times the home scale. */
  over([lon, lat]: LonLat, zoom: number): View {
    const { l, t, r, b } = this.safe;
    return { x: worldX(lon), y: worldY(lat), k: Math.max(this.view.k, this.k0 * zoom), ox: (l + r) / 2, oy: (t + b) / 2 };
  }
  /** Out far enough to see all of an area, or as much as fits. */
  goWide(area: Extent, instant = false): void {
    this.go(this.fitting(area), instant);
  }
  goHome(instant = false): void {
    this.go(this.fitting(this.home), instant);
  }
  go(to: View, instant = false): void {
    to.k = Math.max(to.k, this.minK);
    if (instant) {
      this.view = to;
      this.flight = null;
      this.bound();
    } else this.flight = { from: { ...this.view }, to, t: 0 };
  }
  isHome(): boolean {
    const h = this.fitting(this.home);
    const ratio = this.view.k / Math.max(h.k, this.minK);
    return ratio > 0.75 && ratio < 1.25 && Math.hypot(this.X(-83.4) - h.ox, this.Y(27.6) - h.oy) < 110;
  }
  /** Advance a flight; true while the view is changing. */
  tick(dt: number): boolean {
    const f = this.flight;
    if (!f) return false;
    f.t = Math.min(1, f.t + dt / FLY_S);
    const e = ease(f.t);
    for (const q of ["x", "y", "ox", "oy"] as const) this.view[q] = lerp(f.from[q], f.to[q], e);
    this.view.k = Math.exp(lerp(Math.log(f.from.k), Math.log(f.to.k), e));
    this.bound();
    if (f.t === 1) this.flight = null;
    return true;
  }
  /** Ease toward a spot, for following an animal. */
  drift([lon, lat]: LonLat, by: number): void {
    this.view.x = lerp(this.view.x, worldX(lon), Math.min(1, by));
    this.view.y = lerp(this.view.y, worldY(lat), Math.min(1, by));
    this.bound();
  }
  /** Keep the grid under everything the panel leaves clear. */
  private bound(): void {
    const v = this.view;
    const [w, s, e, n] = this.grid;
    v.x = clamp(v.x, worldX(w) + (v.ox - this.left) / v.k, worldX(e) - (this.W - v.ox) / v.k);
    v.y = clamp(v.y, worldY(n) + v.oy / v.k, worldY(s) - (this.bottom - v.oy) / v.k);
  }

  /** Pan, pinch, wheel, and tap on `el`. */
  bind(el: HTMLElement, onMove: () => void, onTap: (x: number, y: number) => void): void {
    const down = new Map<number, [number, number]>();
    let drag: { x: number; y: number; vx: number; vy: number } | null = null;
    let pinch: { d: number; k: number; x: number; y: number } | null = null;
    let moved = false;
    const spot = (e: MouseEvent): [number, number] => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const zoomTo = (k: number, mx: number, my: number, x: number, y: number) => {
      const v = this.view;
      v.k = clamp(k, this.minK, this.k0 * MAX_ZOOM);
      v.x = x - (mx - v.ox) / v.k;
      v.y = y - (my - v.oy) / v.k;
      this.flight = null;
      this.bound();
      onMove();
    };
    const middle = () => {
      const [a, b] = [...down.values()];
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 };
    };
    const startDrag = ([x, y]: [number, number]) => {
      drag = { x, y, vx: this.view.x, vy: this.view.y };
      pinch = null;
    };
    el.addEventListener("pointerdown", (e) => {
      // A primary pointer starts a new gesture: anything still listed lost its up event (iOS can drop it).
      if (e.isPrimary) down.clear();
      if (down.size >= 2) return;
      el.setPointerCapture(e.pointerId);
      down.set(e.pointerId, spot(e));
      if (down.size === 1) {
        startDrag(spot(e));
        moved = false;
      } else {
        const m = middle();
        const v = this.view;
        pinch = { d: m.d, k: v.k, x: (m.x - v.ox) / v.k + v.x, y: (m.y - v.oy) / v.k + v.y };
        moved = true;
      }
    });
    el.addEventListener("pointermove", (e) => {
      if (!down.has(e.pointerId)) return;
      const [x, y] = spot(e);
      down.set(e.pointerId, [x, y]);
      if (down.size === 2 && pinch) {
        const m = middle();
        zoomTo((pinch.k * m.d) / pinch.d, m.x, m.y, pinch.x, pinch.y);
      } else if (drag) {
        if (!moved && Math.hypot(x - drag.x, y - drag.y) < 8) return;
        moved = true;
        this.flight = null;
        this.view.x = drag.vx - (x - drag.x) / this.view.k;
        this.view.y = drag.vy - (y - drag.y) / this.view.k;
        this.bound();
        onMove();
      }
    });
    const up = (e: PointerEvent) => {
      if (!down.delete(e.pointerId)) return;
      const [left] = [...down.values()];
      if (left) return startDrag(left);
      drag = null;
      if (!moved && e.type === "pointerup") onTap(...spot(e));
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    // Safari's own pinch events: keep them from zooming the page under the map.
    el.addEventListener("gesturestart", (e) => e.preventDefault());
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      const v = this.view;
      const [x, y] = spot(e);
      zoomTo(v.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), x, y, (x - v.ox) / v.k + v.x, (y - v.oy) / v.k + v.y);
    }, { passive: false });
  }
}
