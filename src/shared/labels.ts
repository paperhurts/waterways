// Map lettering that finds its own room: labels beside their marks, clear of each
// other and of the rivers, and river names set along the river.

import type { Rect, XY } from "./geo";

export interface LabelLine {
  text: string;
  font: string;
  /** Line height, px. */
  h: number;
  color?: string;
  /** A dotted rule under it: the page's mark for an estimate. */
  estimated?: boolean;
}

export interface Safe {
  l: number;
  t: number;
  r: number;
  b: number;
}

type Box = [x0: number, y0: number, x1: number, y1: number];

/** Compass bearings to try, best first (sixteenths of a turn). */
const BEARINGS = [0, 8, 4, 12, 1, 15, 7, 9, 2, 14, 6, 10, 3, 13, 5, 11];

export class Labeler {
  private boxes: Box[] = [];
  /** Points to keep clear of (rivers), each with its half-width. */
  private keep: [x: number, y: number, half: number][] = [];

  constructor(private c: CanvasRenderingContext2D, private safe: Safe, private halo: string) {}

  block(...b: Box): void {
    this.boxes.push(b);
  }

  avoid(x: number, y: number, half: number): void {
    this.keep.push([x, y, half]);
  }

  /** Every box taken so far, for lettering drawn elsewhere to keep clear of. */
  get taken(): Rect[] {
    return this.boxes.map(([x, y, x1, y1]) => ({ x, y, w: x1 - x, h: y1 - y }));
  }

  private hit = (b: Box): boolean => this.boxes.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);

  /** Label a mark of radius r. `must` tries farther out, with a leader line, before giving up. */
  put(x: number, y: number, r: number, lines: LabelLine[], color: string, must = false): boolean {
    const { c, safe } = this;
    const widths = lines.map((l) => {
      c.font = l.font;
      return c.measureText(l.text).width;
    });
    const w = Math.max(...widths);
    const h = lines.reduce((a, l) => a + l.h, 0);
    let best: { box: Box; dist: number; align: number } | null = null;
    let cost = must ? 34 : 5;
    for (const dist of must ? [5, 14, 26, 40, 58] : [5, 12]) {
      BEARINGS.forEach((bearing, n) => {
        const a = (bearing * Math.PI) / 8;
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        const reach = Math.min(Math.abs(ux) > 0.01 ? w / 2 / Math.abs(ux) : Infinity, Math.abs(uy) > 0.01 ? h / 2 / Math.abs(uy) : Infinity);
        const cx = x + ux * (r + dist + reach);
        const cy = y + uy * (r + dist + reach);
        const b: Box = [cx - w / 2 - 3, cy - h / 2 - 1, cx + w / 2 + 3, cy + h / 2 + 1];
        if (b[0] < safe.l + 4 || b[2] > safe.r - 4 || b[1] < safe.t || b[3] > safe.b || this.hit(b)) return;
        let s = n * 0.12 + (dist - 5) * 0.13;
        for (const [px, py, half] of this.keep) if (px > b[0] - half && px < b[2] + half && py > b[1] - half && py < b[3] + half) s += 1.6;
        if (s >= cost) return;
        cost = s;
        best = { box: b, dist, align: ux > 0.3 ? 0 : ux < -0.3 ? 1 : 0.5 };
      });
    }
    if (!best) return false;
    const { box, dist, align } = best as { box: Box; dist: number; align: number };
    this.boxes.push(box);
    c.save();
    c.lineJoin = "round";
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    if (dist > 12) {
      const px = Math.max(box[0] + 2, Math.min(box[2] - 2, x));
      const py = Math.max(box[1] + 2, Math.min(box[3] - 2, y));
      const L = Math.hypot(px - x, py - y) || 1;
      c.strokeStyle = color;
      c.globalAlpha = 0.6;
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(x + ((px - x) / L) * (r + 2), y + ((py - y) / L) * (r + 2));
      c.lineTo(px, py);
      c.stroke();
      c.globalAlpha = 1;
    }
    let base = box[1] + 1;
    lines.forEach((l, i) => {
      base += l.h;
      const lx = box[0] + 3 + (w - widths[i]) * align;
      this.text(l.text, lx, base - 3, l.font, l.color ?? color);
      if (!l.estimated) return;
      c.save();
      c.setLineDash([1.6, 2.6]);
      c.lineWidth = 1.5;
      c.strokeStyle = l.color ?? color;
      c.beginPath();
      c.moveTo(lx, base);
      c.lineTo(lx + widths[i], base);
      c.stroke();
      c.restore();
    });
    c.restore();
    return true;
  }

  /** Text with a halo, so it reads over moving water. */
  private text(t: string, x: number, y: number, font: string, color: string): void {
    const { c } = this;
    c.font = font;
    c.strokeStyle = this.halo;
    c.lineWidth = 4;
    c.strokeText(t, x, y);
    c.fillStyle = color;
    c.fillText(t, x, y);
  }

  /** A short centered label (a contour's level) at a point, if there's room for it. */
  at(x: number, y: number, t: string, font: string, color: string): boolean {
    const { c, safe } = this;
    c.save();
    c.font = font;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineJoin = "round";
    const w = c.measureText(t).width / 2 + 3;
    const b: Box = [x - w, y - 9, x + w, y + 9];
    const ok = b[0] > safe.l && b[2] < safe.r && b[1] > safe.t && b[3] < safe.b && !this.hit(b);
    if (ok) {
      this.boxes.push(b);
      this.text(t, x, y, font, color);
    }
    c.restore();
    return ok;
  }

  /**
   * Set a name along a line of evenly spaced screen points, on whichever stretch bends
   * least and is clear. `half` is the river's half-width at a point; `skip` rules out a stretch.
   */
  along(xs: Float32Array, ys: Float32Array, name: string, size: number, color: string, half: (i: number) => number, skip?: (a: number, b: number) => boolean): boolean {
    const { c, safe } = this;
    const n = xs.length;
    const font = `italic 400 ${size}px 'Spectral',serif`;
    c.save();
    c.font = font;
    const chars = [...name];
    const adv = chars.map((q) => c.measureText(q).width + size * 0.06);
    const spacing = Math.hypot(xs[Math.min(n - 1, 40)] - xs[0], ys[Math.min(n - 1, 40)] - ys[0]) / Math.min(n - 1, 40) || 1;
    const need = Math.ceil((adv.reduce((a, b) => a + b, 0) / spacing) * 1.05);
    c.restore();
    if (need >= n - 4) return false;
    const win = Math.max(8, Math.round(34 / spacing));
    /** The river smoothed over about a letter's width either side, so names don't follow every bend. */
    const mid = (i: number): XY => {
      const m = Math.min(win, i, n - 1 - i);
      let x = 0;
      let y = 0;
      for (let j = i - m; j <= i + m; j++) {
        x += xs[j];
        y += ys[j];
      }
      return [x / (2 * m + 1), y / (2 * m + 1)];
    };
    type Glyph = [x: number, y: number, angle: number];
    const lay = (from: number, side: number): { glyphs: Glyph[]; bend: number } | null => {
      const to = from + need;
      const dir = xs[to] < xs[from] ? -1 : 1;
      const off = side * (half((from + to) >> 1) + size * 0.62);
      const at = (i: number): XY => {
        const a = mid(Math.max(0, i - 6));
        const b = mid(Math.min(n - 1, i + 6));
        const p = mid(i);
        const dx = (b[0] - a[0]) * dir;
        const dy = (b[1] - a[1]) * dir;
        const L = Math.hypot(dx, dy) || 1;
        return [p[0] + (dy / L) * off, p[1] - (dx / L) * off];
      };
      let i = dir < 0 ? to : from;
      let prev = at(i);
      let bend = 0;
      let last: number | null = null;
      const glyphs: Glyph[] = [];
      for (const w of adv) {
        let q = prev;
        while (Math.hypot(q[0] - prev[0], q[1] - prev[1]) < w) {
          i += dir;
          if (i < 0 || i >= n) return null;
          q = at(i);
        }
        const a = Math.atan2(q[1] - prev[1], q[0] - prev[0]);
        if (last !== null) bend += Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last)));
        last = a;
        glyphs.push([(q[0] + prev[0]) / 2, (q[1] + prev[1]) / 2, a]);
        prev = q;
      }
      return { glyphs, bend };
    };
    let best: Glyph[] | null = null;
    let cost = 22;
    const cx = (safe.l + safe.r) / 2;
    const cy = (safe.t + safe.b) / 2;
    const on = (i: number) => xs[i] > safe.l && xs[i] < safe.r && ys[i] > safe.t && ys[i] < safe.b;
    for (let a = 0; a + need < n; a += Math.max(6, Math.round(need / 9))) {
      if (!on(a) || !on(a + need) || skip?.(a, a + need)) continue;
      for (const side of [1, -1]) {
        const l = lay(a, side);
        if (!l) continue;
        let bad = 0;
        for (const [x, y] of l.glyphs) {
          if (x < safe.l + 8 || x > safe.r - 8 || y < safe.t + 8 || y > safe.b - 4) bad += 5;
          if (this.hit([x - size * 0.3, y - size * 0.4, x + size * 0.3, y + size * 0.4])) bad += 3;
          for (const [px, py, h] of this.keep) if (Math.hypot(px - x, py - y) < size * 0.36 + h) bad += 0.3;
        }
        const s = bad * 4 + l.bend * 4.5 + (side < 0 ? 0.4 : 0) + Math.hypot(xs[a] - cx, ys[a] - cy) / 900;
        if (s < cost) {
          cost = s;
          best = l.glyphs;
        }
      }
    }
    if (!best) return false;
    c.save();
    c.font = font;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineJoin = "round";
    c.lineWidth = 4;
    c.strokeStyle = this.halo;
    c.fillStyle = color;
    for (const fill of [false, true]) {
      best.forEach(([x, y, a], k) => {
        c.save();
        c.translate(x, y);
        c.rotate(a);
        if (fill) c.fillText(chars[k], 0, 0);
        else c.strokeText(chars[k], 0, 0);
        c.restore();
      });
    }
    c.restore();
    for (const [x, y] of best) this.boxes.push([x - size * 0.3, y - size * 0.45, x + size * 0.3, y + size * 0.45]);
    return true;
  }
}
