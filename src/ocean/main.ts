import "./ocean.css";
import "../shared/nav";
import { escapeHtml, loadData } from "../shared/data";
import { fontsReady, prefersReducedMotion } from "../shared/theme";
import type { AnimalsFile, CoastFile, CurrentsFile, TidesFile } from "../shared/types";
import { type Animal, type Whereabouts, dateOf, dayName, dayOfYear, decodeAnimal, isShark, MONTHS, tagEnds, whereIs } from "./animals";
import { type Bottle, BOTTLES_MAX, catchUp, loadBottles, newBottle, NOTE_MAX, position, saveBottles } from "./bottles";
import { type Box, Camera, type Extent, worldX, worldY } from "./camera";
import { howWeKnowHtml, LIVE_HTML, TAG_TEXT } from "./content";
import { drawBottle, drawCreature, LOOKS } from "./creatures";
import { decodeField, fastest, type LonLat, type Ride, ride, sample, STEP_DAYS } from "./currents";
import { CITIES, nearestPlace, REGIONS } from "./places";
import { decodeTides, height, nextTurn, type Station } from "./tides";
import { Water } from "./water";

const TABS = ["tides", "bottles", "sharks", "animals"] as const;
type Tab = (typeof TABS)[number];
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const HOME: Extent = [-87.75, 24.1, -79, 31.05];
const GLOW = "#8ff2e2";
const SAND = "#ffd79a";
const INK = "#e8f8f5";
const EDGE = "#04202b";
const SANS = '"Barlow Semi Condensed","Avenir Next Condensed",sans-serif';
const SERIF = "Spectral,Georgia,serif";
const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 1l11 7-11 7z"/></svg>';
const STOP = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 1h4v14H2zM10 1h4v14h-4z"/></svg>';
/** Playing: hours of tide, and days of the calendar, a second. */
const TIDE_HOURS_PER_S = 1.9;
const DAYS_PER_S = 5.5;
/** How long "where it might go" floats a bottle. */
const GUESS_DAYS = 180;
/** Beaches labeled first where dots crowd, most wanted first. */
const FAVORITES = ["8720030", "8724580", "8729840", "8723214", "8727520", "8726724", "8721604", "8729210", "8725110", "8720587", "8728130", "8722670", "8725577", "8722213", "8722366", "8722495", "8722357"];
/** The beach menu's groups, in order; a beach goes in the first that fits. */
const COASTS: [string, (s: Station) => boolean, (s: Station) => number][] = [
  ["Northeast", (s) => s.lon > -81.5 && s.lat > 28.9, (s) => -s.lat],
  ["Space and Treasure Coasts", (s) => s.lon > -81.5 && s.lat > 26.9, (s) => -s.lat],
  ["Southeast", (s) => s.lon > -81.5 && s.lat > 25.2, (s) => -s.lat],
  ["The Keys", (s) => s.lat < 25.2, (s) => -s.lon],
  ["Southwest and Tampa Bay", (s) => s.lon < -81.5 && s.lon > -82.9 && s.lat < 28.7, (s) => s.lat],
  ["Big Bend and Panhandle", () => true, (s) => -s.lon],
];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const store = () => localStorage;
const recall = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Just won't be remembered. */
  }
};
const zone = (s: Station) => (s.lon < -85.1 ? "America/Chicago" : "America/New_York");
const clock = (t: number, tz: string) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(t).replace(/\s/g, "\u00a0");
const weekday = (t: number, tz: string) => new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: tz }).format(t);
const longDate = (t: number) => {
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};
const feet = (h: number) => {
  const v = Math.round(h * 10) / 10;
  return (v < 0 ? "−" : "") + Math.abs(v).toFixed(1);
};
const roughly = (miles: number) => (miles < 10 ? "under 10 miles" : `about ${(Math.round(miles / 10) * 10).toLocaleString("en-US")} miles`);
const today = () => {
  const d = new Date();
  return dayOfYear(d.getMonth(), d.getDate()) + d.getHours() / 24;
};

/** Florida's shore between two points of coast.json, with the tide stations it blends. */
interface Shore {
  ends: [LonLat, LonLat];
  mix: [station: number, share: number][][];
}

async function main() {
  const [currents, tideFile, coast, animalFile] = await Promise.all([
    loadData<CurrentsFile>("ocean/currents.json"),
    loadData<TidesFile>("ocean/tides.json"),
    loadData<CoastFile>("ocean/coast.json"),
    loadData<AnimalsFile>("ocean/animals.json"),
  ]);
  const field = decodeField(currents);
  const tides = decodeTides(tideFile);
  const animals = animalFile.animals.map(decodeAnimal);
  const cam = new Camera([field.lon0, field.lat0, field.lonE, field.latE], HOME);
  const water = new Water(field, cam);
  const stream = fastest(field, -82.5, 24, -78.6, 31);

  const landPath = new Path2D();
  for (const ring of coast.land) {
    let x = 0;
    let y = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i];
      y += ring[i + 1];
      if (i) landPath.lineTo(worldX(x / 1e4), worldY(y / 1e4));
      else landPath.moveTo(worldX(x / 1e4), worldY(y / 1e4));
    }
    landPath.closePath();
  }
  const probe = document.createElement("canvas").getContext("2d")!;
  const onLand = (lon: number, lat: number) => probe.isPointInPath(landPath, worldX(lon), worldY(lat), "evenodd");
  const shore: Shore[] = coast.coast.flatMap((flat) => {
    const pts = Array.from({ length: flat.length / 8 }, (_, i) => flat.slice(i * 8, i * 8 + 8));
    const mix = (p: number[]): [number, number][] => [[p[2], p[3] / 100], [p[4], p[5] / 100], [p[6], p[7] / 100]];
    return pts.slice(1).map((q, i) => ({ ends: [[pts[i][0], pts[i][1]], [q[0], q[1]]] as [LonLat, LonLat], mix: [mix(pts[i]), mix(q)] }));
  });

  // ---------- state ----------
  let tab: Tab = "tides";
  let motion = !prefersReducedMotion();
  let playing = false;
  // Tides.
  let time = Date.now();
  let live = true;
  /** The opening replays the last 12 hours, then stops at this time. */
  let stopAt = 0;
  let chartFrom = 0;
  let chartTo = 0;
  const byId = new Map(tides.stations.map((s) => [s.id, s]));
  let beach = byId.get(recall("ocean-beach") ?? "") ?? byId.get("8727520") ?? tides.stations[0];
  // Animals.
  let doy = today();
  let picked: Animal | null = null;
  let following = false;
  const names: Record<string, string> = (() => {
    try {
      return JSON.parse(recall("ocean-names") ?? "{}") ?? {};
    } catch {
      return {};
    }
  })();
  // Bottles.
  let bottles = loadBottles(store).map((b) => catchUp(b, field, onLand, Date.now()));
  let saved = bottles.length ? saveBottles(store, bottles) : true;
  let open: Bottle | null = null;
  let guess: { ride: Ride; day: number } | null = null;
  let draft = "";
  /** What went wrong with the last try to drop one. */
  let trouble = "";

  /** Off Florida, or just past its borders. */
  const offFlorida = (p: { lon: number; lat: number }) => p.lat < 31.5 && p.lat > 23 && p.lon > -88.5 && p.lon < -78;
  const cameToFlorida = (a: Animal) => a.lon.some((lon, i) => offFlorida({ lon, lat: a.lat[i] }));
  const offMap = (p: { lon: number; lat: number }) => p.lon > field.lonE || p.lat > field.latE;
  /** Where to look for an animal: at it, or where its path crossed the map's edge if it's past that. */
  const lookAt = (a: Animal, w: Whereabouts): LonLat => {
    let at: Whereabouts | null = w;
    for (let back = 0.5; at && offMap(at) && back < w.into; back += 0.5) at = whereIs(a, doy - back);
    return at ? [at.lon, at.lat] : [w.lon, w.lat];
  };
  const isAnimalTab = () => tab === "sharks" || tab === "animals";
  const crowd = () => (tab === "sharks" ? animals.filter(isShark) : animals);
  const ends = tagEnds(animals);
  /** Soonest to see first: tracked today, then not lately heard from, then not today; a mix of kinds, and the ones that came to Florida ahead of the ones that didn't. */
  {
    const seen = new Map<string, number>();
    const rank = new Map(
      animals
        .map((a) => [a, whereIs(a, doy)] as const)
        .map(([a, w]) => [a, w ? (w.sure ? 0 : 1) : 9] as const)
        .sort((p, q) => p[1] - q[1] || Number(cameToFlorida(q[0])) - Number(cameToFlorida(p[0])))
        .map(([a, r]) => {
          const nth = (seen.get(a.kind) ?? 0) + 1;
          seen.set(a.kind, nth);
          return [a, r * 1000 + nth * 10 - (a.kind === "white" ? 5 : 0)];
        }),
    );
    animals.sort((a, b) => rank.get(a)! - rank.get(b)!);
  }

  // ---------- layers ----------
  const layer = (id: string, sharp = false) => {
    const el = $<HTMLCanvasElement>(id);
    const c = el.getContext("2d")!;
    const size = () => {
      const dpr = Math.min(devicePixelRatio || 1, sharp ? 3 : 2);
      el.width = cam.W * dpr;
      el.height = cam.H * dpr;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    return { c, size };
  };
  const layers = { sea: layer("sea"), flow: layer("flow"), land: layer("land"), names: layer("names", true), life: layer("life", true) };
  const dirty = { sea: true, land: true, names: true };

  /** What the panel and title leave of the map. */
  function measure() {
    const map = $("map").getBoundingClientRect();
    const panel = $("panel").getBoundingClientRect();
    cam.phone = panel.width > cam.W * 0.75;
    cam.safe = cam.phone
      ? { l: 0, t: $("title").getBoundingClientRect().bottom - map.top - 8, r: cam.W, b: panel.top - map.top }
      : { l: panel.right - map.left, t: 14, r: cam.W, b: cam.H - 14 };
  }
  function resize() {
    const map = $("map").getBoundingClientRect();
    // A phone's keyboard or toolbar changes only the height: leave the view where it is.
    const turned = map.width !== cam.W;
    cam.W = map.width;
    cam.H = map.height;
    for (const l of Object.values(layers)) l.size();
    measure();
    if (turned) {
      cam.setHomeScale();
      cam.goHome(true);
      water.seed();
    }
    update(true);
    redraw();
  }

  /** The tide glowing out from the shore: each foot of water is a set number of pixels wide. */
  const glow = document.createElement("canvas");
  const GLOW_SCALE = 1 / 3;
  const GLOW_RINGS = [[1, 0.1], [0.82, 0.1], [0.65, 0.12], [0.5, 0.14], [0.36, 0.18], [0.23, 0.24], [0.11, 0.4]];
  function drawLand() {
    const { c } = layers.land;
    c.clearRect(0, 0, cam.W, cam.H);
    const w = Math.ceil(cam.W * GLOW_SCALE);
    const h = Math.ceil(cam.H * GLOW_SCALE);
    if (glow.width !== w || glow.height !== h) {
      glow.width = w;
      glow.height = h;
    }
    const g = glow.getContext("2d")!;
    g.lineCap = g.lineJoin = "round";
    c.imageSmoothingQuality = "high";
    const size = cam.zoom ** 0.6 * (cam.phone ? 1 : 1.35);
    const level = tides.stations.map((s) => height(s, time));
    const rising = tides.stations.map((s) => (nextTurn(s, time).high ? 1 : 0));
    const blend = (of: number[], mix: [number, number][]) => mix.reduce((sum, [s, share]) => sum + share * of[s], 0);
    const strokes = shore.map(({ ends: [a, b], mix }) => {
      const up = blend(rising, mix[0]);
      return {
        a: [cam.X(a[0]), cam.Y(a[1])],
        b: [cam.X(b[0]), cam.Y(b[1])],
        width: (3 + 7.5 * Math.max(0, (blend(level, mix[0]) + blend(level, mix[1])) / 2)) * size * 2,
        // Rising water glows greener, falling bluer.
        color: `rgb(${Math.round(lerp(140, 182, up))},${Math.round(lerp(205, 255, up))},${Math.round(lerp(255, 240, up))})`,
      };
    });
    for (const [reach, alpha] of GLOW_RINGS) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      g.setTransform(GLOW_SCALE, 0, 0, GLOW_SCALE, 0, 0);
      for (const s of strokes) {
        g.lineWidth = s.width * reach;
        g.strokeStyle = s.color;
        g.beginPath();
        g.moveTo(s.a[0], s.a[1]);
        g.lineTo(s.b[0], s.b[1]);
        g.stroke();
      }
      c.globalAlpha = alpha * (tab === "tides" ? 1 : 0.5);
      c.drawImage(glow, 0, 0, w / GLOW_SCALE, h / GLOW_SCALE);
    }
    c.globalAlpha = 1;
    c.save();
    const v = cam.view;
    c.translate(v.ox - v.x * v.k, v.oy - v.y * v.k);
    c.scale(v.k, v.k);
    c.fillStyle = "#0a171b";
    c.fill(landPath, "evenodd");
    c.lineWidth = 1.1 / v.k;
    c.strokeStyle = "rgba(178,240,230,.5)";
    c.stroke(landPath);
    c.restore();
  }

  // ---------- labels ----------
  let taken: Box[] = [];
  let dots: { x: number; y: number; r: number; station: Station }[] = [];
  /** Where the animals sit, so labels keep clear of them. */
  let herd: Box[] = [];
  let herdKey = "";
  const collides = (b: Box) => taken.some((q) => b.l < q.r && b.r > q.l && b.t < q.b && b.b > q.t);
  const inView = (x: number, y: number) => x >= cam.safe.l && x <= cam.W && y >= cam.safe.t && y <= cam.safe.b;
  const AROUND = [[1, 0], [-1, 0], [0, -1], [0, 1], [0.8, -0.8], [-0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]];
  interface Line {
    text: string;
    font: string;
    height: number;
    color: string;
  }
  /** Set lines of text beside a point where there's room; `must` looks further out too. */
  function label(c: CanvasRenderingContext2D, x: number, y: number, r: number, lines: Line[], must = false): boolean {
    const widths = lines.map((l) => {
      c.font = l.font;
      return c.measureText(l.text).width;
    });
    const w = Math.max(...widths);
    const h = lines.reduce((sum, l) => sum + l.height, 0);
    for (const [ux, uy] of must ? AROUND.flatMap(([a, b]) => [[a, b], [a * 2, b * 2]]) : AROUND) {
      const cx = x + ux * (r + 5) + (Math.sign(ux) * w) / 2;
      const cy = y + uy * (r + 3) + (Math.sign(uy) * h) / 2;
      const box = { l: cx - w / 2 - 3, t: cy - h / 2 - 1, r: cx + w / 2 + 3, b: cy + h / 2 + 1 };
      if (box.l < cam.safe.l + 3 || box.r > cam.safe.r - 3 || box.t < cam.safe.t || box.b > cam.safe.b - 2 || collides(box)) continue;
      taken.push(box);
      let yy = box.t + 1;
      c.textAlign = "left";
      c.textBaseline = "alphabetic";
      c.lineJoin = "round";
      c.lineWidth = 4;
      c.strokeStyle = "rgba(4,28,40,.8)";
      lines.forEach((l, i) => {
        yy += l.height;
        const xx = ux > 0.3 ? box.l + 3 : ux < -0.3 ? box.r - 3 - widths[i] : cx - widths[i] / 2;
        c.font = l.font;
        c.strokeText(l.text, xx, yy - 3);
        c.fillStyle = l.color;
        c.fillText(l.text, xx, yy - 3);
      });
      return true;
    }
    return false;
  }

  function drawBeaches(c: CanvasRenderingContext2D) {
    const rank = (s: Station) => (s === beach ? -1 : (FAVORITES.indexOf(s.id) + 100) % 100);
    const shown = [...tides.stations].sort((a, b) => rank(a) - rank(b)).filter((s) => {
      const x = cam.X(s.lon);
      const y = cam.Y(s.lat);
      const r = s === beach ? 9 : 6.5;
      if (!inView(x, y) || dots.some((d) => Math.hypot(d.x - x, d.y - y) < d.r + r + 1)) return false;
      dots.push({ x, y, r, station: s });
      taken.push({ l: x - r, t: y - r, r: x + r, b: y + r });
      return true;
    });
    for (const { x, y, r, station } of dots) {
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fillStyle = station === beach ? SAND : INK;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = EDGE;
      c.stroke();
      // An arrow: up for a rising tide.
      const d = nextTurn(station, time).high ? 1 : -1;
      c.beginPath();
      c.moveTo(x, y - d * r * 0.58);
      c.lineTo(x + r * 0.55, y + d * r * 0.36);
      c.lineTo(x - r * 0.55, y + d * r * 0.36);
      c.closePath();
      c.fillStyle = EDGE;
      c.fill();
    }
    shown.forEach((s, i) => {
      const on = s === beach;
      if (!on && cam.phone && cam.zoom < 1.4 && rank(s) > 12) return;
      const lines: Line[] = [{ text: `${feet(height(s, time))} ft`, font: `600 16.5px ${SANS}`, height: 16, color: on ? SAND : INK }];
      if (on || cam.zoom > 1.5) lines.push({ text: s.name, font: `500 14px ${SANS}`, height: 14, color: "#cfe9e8" });
      label(c, dots[i].x, dots[i].y, dots[i].r, lines, on);
    });
  }

  /** The strongest water on screen in a box of the sea, if it's strong and has room for a name along it. */
  function strongest([west, south, east, north]: Extent): { at: LonLat; angle: number } | null {
    let best: { at: LonLat; angle: number } | null = null;
    let most = 0.7;
    for (let lat = south; lat <= north; lat += 0.2) {
      for (let lon = west; lon <= east; lon += 0.2) {
        const v = sample(field, lon, lat);
        const speed = v ? Math.hypot(...v) : 0;
        if (!v || speed <= most) continue;
        const x = cam.X(lon);
        const y = cam.Y(lat);
        const cos = v[0] / speed;
        const sin = -v[1] / speed;
        const ex = Math.abs(cos) * 54 + Math.abs(sin) * 12;
        const ey = Math.abs(sin) * 54 + Math.abs(cos) * 12;
        if (x - ex < cam.safe.l + 4 || x + ex > cam.W - 4 || y - ey < cam.safe.t + 4 || y + ey > cam.safe.b - 6) continue;
        if ([-1, 1].some((d) => !sample(field, ...cam.at(x + d * 54 * cos, y + d * 54 * sin)))) continue;
        most = speed;
        best = { at: [lon, lat], angle: Math.atan2(sin, cos) + (cos < 0 ? Math.PI : 0) };
      }
    }
    return best;
  }
  function drawStreams(c: CanvasRenderingContext2D) {
    for (const [name, box] of [["Gulf Stream", [-81.5, 27.2, -73, 36]], ["Loop Current", [-89.5, 24.4, -83.4, 28.6]]] as [string, Extent][]) {
      const spot = strongest(box);
      if (!spot) continue;
      const x = cam.X(spot.at[0]);
      const y = cam.Y(spot.at[1]);
      c.save();
      c.translate(x, y);
      c.rotate(spot.angle);
      c.font = `italic 400 21px ${SERIF}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.lineWidth = 4;
      c.lineJoin = "round";
      c.strokeStyle = "rgba(4,34,48,.7)";
      c.strokeText(name, 0, 0);
      c.fillStyle = "#f4fffb";
      c.fillText(name, 0, 0);
      c.restore();
      taken.push({ l: x - 45, t: y - 45, r: x + 45, b: y + 45 });
    }
  }

  function drawNames() {
    const { c } = layers.names;
    c.clearRect(0, 0, cam.W, cam.H);
    taken = [];
    dots = [];
    if (tab === "tides" && time >= tides.from && time <= tides.to) drawBeaches(c);
    if (tab === "bottles") drawStreams(c);
    c.font = `italic 400 17px ${SERIF}`;
    for (const { name, at, land } of REGIONS) {
      const x = cam.X(at[0]);
      const y = cam.Y(at[1]);
      c.font = `italic 400 17px ${SERIF}`;
      const w = c.measureText(name).width / 2;
      const box = { l: x - w - 4, t: y - 12, r: x + w + 4, b: y + 8 };
      if (box.l < cam.safe.l || box.r > cam.W || box.t < cam.safe.t || box.b > cam.safe.b || collides(box)) continue;
      taken.push(box);
      c.textAlign = "left";
      c.textBaseline = "alphabetic";
      c.fillStyle = land ? "#8fb1b3" : "rgba(225,250,245,.75)";
      c.fillText(name, x - w, y + 4);
    }
    if (isAnimalTab() && !playing) taken.push(...herd);
    if (tab === "tides") return;
    for (const [name, lon, lat] of CITIES) {
      const x = cam.X(lon);
      const y = cam.Y(lat);
      if (!inView(x, y) || !label(c, x, y, 2, [{ text: name, font: `500 14px ${SANS}`, height: 14, color: "#a9c6c8" }])) continue;
      c.fillStyle = "#a9c6c8";
      c.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
  }

  // ---------- what's alive ----------
  let phase = 0;
  interface Swimmer {
    a: Animal;
    w: Whereabouts;
    x: number;
    y: number;
    tx: number;
    ty: number;
    big: boolean;
  }
  /** Each animal's eased heading and nudge aside. */
  const poses = new Map<Animal, { dx: number; dy: number; ox: number; oy: number }>();
  let swimmers: { x: number; y: number; r: number; a: Animal }[] = [];

  function drawAnimals(c: CanvasRenderingContext2D) {
    const smooth = motion || playing;
    const size = 0.82 * clamp(cam.zoom ** 0.3, 0.9, 1.7) * (cam.phone ? 1 : 1.12);
    const list: Swimmer[] = [];
    swimmers = [];
    for (const a of crowd()) {
      const w = whereIs(a, doy);
      if (!w) continue;
      const x = cam.X(w.lon);
      const y = cam.Y(w.lat);
      if (x < -60 || x > cam.W + 60 || y < cam.safe.t - (cam.phone ? 6 : 60) || y > cam.H + 60) continue;
      const pose = poses.get(a) ?? { dx: 1, dy: 0, ox: 0, oy: 0 };
      poses.set(a, pose);
      const ahead = whereIs(a, doy + 0.7) ?? w;
      const behind = whereIs(a, doy - 0.7) ?? w;
      const dx = worldX(ahead.lon - behind.lon);
      const dy = behind.lat - ahead.lat;
      const n = Math.hypot(dx, dy);
      if (n > 0.012) {
        const e = smooth ? 0.12 : 1;
        pose.dx = lerp(pose.dx, dx / n, e);
        pose.dy = lerp(pose.dy, dy / n, e);
      }
      list.push({ a, w, x, y, tx: x, ty: y, big: a === picked });
    }

    // Nudge them apart, out to sea, so none hides another.
    const r = 21 * size;
    for (let n = 0; n < 30; n++) {
      for (const q of list) {
        if (q.w.lon > -81.7) q.tx = Math.max(q.tx, q.x - 3);
        else if (q.w.lat > 29.6) q.ty = Math.max(q.ty, q.y - 3);
        else q.tx = Math.min(q.tx, q.x + 3);
      }
      list.forEach((a, i) => {
        for (const b of list.slice(i + 1)) {
          const need = r * ((a.big ? 1.5 : 1) + (b.big ? 1.5 : 1));
          let dx = b.tx - a.tx;
          let dy = (b.ty - a.ty) * 1.35;
          let d = Math.hypot(dx, dy);
          if (d >= need) continue;
          if (d < 0.5) {
            // On the same spot: part in a direction of their own.
            dx = Math.cos(list.indexOf(b) * 2.4);
            dy = Math.sin(list.indexOf(b) * 2.4);
            d = 1;
          }
          const m = (need - d) / 2 / d;
          a.tx -= dx * m;
          a.ty -= (dy * m) / 1.35;
          b.tx += dx * m;
          b.ty += (dy * m) / 1.35;
        }
      });
    }
    if (!playing) {
      const key = list.map((q) => `${q.a.id}:${Math.round(q.tx / 6)},${Math.round(q.ty / 6)}`).join();
      if (key !== herdKey) {
        herdKey = key;
        herd = list.map((q) => ({ l: q.tx - r * (q.big ? 2 : 1), t: q.ty - r * (q.big ? 2.6 : 0.8), r: q.tx + r * (q.big ? 2 : 1), b: q.ty + r * (q.big ? 1.8 : 0.8) }));
        dirty.names = true;
      }
    }

    if (picked) drawTrack(c, picked);

    for (const q of list.sort((m, n) => Number(m.big) - Number(n.big))) {
      const pose = poses.get(q.a)!;
      const e = smooth ? 0.25 : 1;
      pose.ox = lerp(pose.ox, q.tx - q.x, e);
      pose.oy = lerp(pose.oy, q.ty - q.y, e);
      const x = q.x + pose.ox;
      const y = q.y + pose.oy;
      const s = size * (q.big ? 1.45 : 1);
      if (Math.hypot(pose.ox, pose.oy) > 14) {
        // Moved well aside: a line back to where it really was.
        c.globalAlpha = 0.55;
        c.lineWidth = 1.2;
        c.strokeStyle = c.fillStyle = INK;
        c.beginPath();
        c.moveTo(q.x, q.y);
        c.lineTo(x, y);
        c.stroke();
        c.beginPath();
        c.arc(q.x, q.y, 2, 0, 7);
        c.fill();
      }
      c.save();
      c.translate(x, y);
      if (q.big) {
        c.globalAlpha = 1;
        c.lineWidth = 2.5;
        c.strokeStyle = SAND;
        c.beginPath();
        c.arc(0, 0, 41 * size, 0, 7);
        c.stroke();
      }
      c.globalAlpha = q.w.fade * (q.w.sure ? 1 : q.big ? 0.75 : 0.5);
      const turn = Math.atan2(pose.dy, pose.dx);
      const side = LOOKS[q.a.kind].side;
      if (side) {
        c.scale(Math.cos(turn) < 0 ? -1 : 1, 1);
        c.rotate(clamp(Math.asin(clamp(Math.sin(turn), -1, 1)), -0.7, 0.7));
      } else c.rotate(turn);
      c.scale(s, s);
      drawCreature(c, q.a.kind, phase * (side ? 5 : 3) + animals.indexOf(q.a) * 1.7);
      c.restore();
      swimmers.push({ x, y, r: 24 * s, a: q.a });
      if (q.big) {
        c.globalAlpha = 1;
        c.font = `600 17px ${SANS}`;
        c.textAlign = "center";
        c.textBaseline = "alphabetic";
        c.lineWidth = 4.5;
        c.lineJoin = "round";
        c.strokeStyle = "rgba(4,28,40,.85)";
        c.strokeText(shortName(q.a), x, y - 52 * size);
        c.fillStyle = SAND;
        c.fillText(shortName(q.a), x, y - 52 * size);
      }
    }
    c.globalAlpha = 1;
  }

  /** An animal's whole path: faint, brighter for the part it's swum by this day, and dotted where it's a guess. */
  function drawTrack(c: CanvasRenderingContext2D, a: Animal) {
    const w = whereIs(a, doy);
    c.lineWidth = 2;
    c.lineCap = c.lineJoin = "round";
    c.strokeStyle = SAND;
    for (const swum of [false, true]) {
      for (const guessed of [true, false]) {
        c.globalAlpha = swum ? 0.85 : 0.35;
        c.setLineDash(guessed ? [1, 6] : []);
        c.beginPath();
        for (let i = 1; i < a.day.length; i++) {
          if (a.guessed[i] !== guessed || (!!w && a.day[i] <= w.into) !== swum) continue;
          c.moveTo(cam.X(a.lon[i - 1]), cam.Y(a.lat[i - 1]));
          c.lineTo(cam.X(a.lon[i]), cam.Y(a.lat[i]));
        }
        c.stroke();
      }
    }
    c.setLineDash([]);
    c.globalAlpha = 1;
  }

  function drawTrail(c: CanvasRenderingContext2D, trail: LonLat[], alpha: number, dash: number[] = []) {
    c.lineCap = c.lineJoin = "round";
    c.beginPath();
    trail.forEach((p, i) => (i ? c.lineTo(cam.X(p[0]), cam.Y(p[1])) : c.moveTo(cam.X(p[0]), cam.Y(p[1]))));
    c.setLineDash(dash);
    for (const [width, color, a] of [[6, EDGE, 0.45], [2.6, SAND, 1]] as const) {
      c.lineWidth = width;
      c.strokeStyle = color;
      c.globalAlpha = a * alpha;
      c.stroke();
    }
    c.setLineDash([]);
    c.globalAlpha = 1;
  }
  function drawBottleAt(c: CanvasRenderingContext2D, [lon, lat]: LonLat, alpha: number, rock: number, afloat = true) {
    const bob = afloat ? Math.sin(phase * 2.4 + rock) : 0;
    c.save();
    c.globalAlpha = alpha;
    c.translate(cam.X(lon), cam.Y(lat) + bob * 1.5);
    c.rotate((afloat ? -0.5 : -1.35) + bob * 0.14);
    c.scale(1.15, 1.15);
    drawBottle(c);
    c.restore();
  }
  function drawBottles(c: CanvasRenderingContext2D) {
    if (guess) {
      const n = Math.min(guess.ride.path.length - 1, Math.floor(guess.day / STEP_DAYS));
      drawTrail(c, guess.ride.path.slice(0, n + 1).filter((_, i) => i % 3 === 0 || i === n), 0.9, [2, 7]);
      drawBottleAt(c, guess.ride.path[n], 0.65, 1);
    }
    for (const b of bottles) {
      if (b === open || !open) drawTrail(c, b.trail, b === open ? 1 : 0.5);
    }
    bottles.forEach((b, i) => drawBottleAt(c, position(b), !open || b === open ? 1 : 0.5, i * 1.9, !b.end));
  }

  // ---------- the panel ----------
  const timeControls = (now: string, min: number, max: number, aria: string) =>
    `<div class="time"><button class="play" id="play" type="button"></button><output id="to"></output><button class="now" id="now" type="button">${now}</button></div>` +
    `${tab === "tides" ? '<svg class="curve" id="curve" height="74" role="img"></svg>' : ""}<input type="range" id="slider" min="${min}" max="${max}" step="1" aria-label="${aria}">`;

  function render() {
    for (const t of TABS) {
      $(`tab-${t}`).setAttribute("aria-selected", String(t === tab));
      $(`tab-${t}`).tabIndex = t === tab ? 0 : -1;
    }
    const body = $("body");
    body.setAttribute("aria-labelledby", `tab-${tab}`);
    body.scrollTop = 0;
    if (tab === "tides") {
      body.innerHTML =
        `<h2><span class="pick"><b id="beachName"></b><select id="beaches" aria-label="Pick a beach">${beachOptions()}</select></span></h2><p id="tideNow" aria-live="polite"></p>` +
        timeControls("Now", 0, (chartTo - chartFrom) / 6e5, "Time of day") +
        '<p class="s"><span id="tideHint"></span> Where the shore glows widest, the water is highest. Zero is an ordinary low tide. NOAA predicts these; wind and storms can change them.</p>';
    } else if (tab === "bottles") body.innerHTML = open ? bottleHtml(open) : writingHtml();
    else {
      body.innerHTML =
        '<h2 id="who"></h2><p id="whereNow" aria-live="polite"></p>' +
        timeControls("Today", 0, 364, "Day of the year") +
        `<div class="crew many" id="crew"></div><div id="about1"></div><p class="row"><button class="big" id="live" type="button">${tab === "sharks" ? "Track live sharks" : "Watch live ones"}</button><button class="plain" id="all" type="button"></button></p>`;
      drawCrew();
    }
    update(true);
    measure();
  }
  const beachOptions = () => {
    const left = new Set(tides.stations);
    return COASTS.map(([name, fits, order]) => {
      const group = [...left].filter(fits).sort((a, b) => order(a) - order(b));
      for (const s of group) left.delete(s);
      return `<optgroup label="${name}">${group.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join("")}</optgroup>`;
    }).join("");
  };

  const mph = stream.speed * 2.237;
  function writingHtml(): string {
    return (
      "<h2>Drop a message in a bottle</h2>" +
      `<p id="bottleHint" aria-live="polite">${trouble || "Write a note, then tap the sea. Come back tomorrow to see how far it got."}</p>` +
      `<textarea id="note" maxlength="${NOTE_MAX}" aria-label="Your note" placeholder="Dear whoever finds this…">${escapeHtml(draft)}</textarea>` +
      (bottles.length ? `<div class="crew">${bottles.map((b) => `<button type="button" data-bottle="${b.id}"><span>${escapeHtml(b.note.split("\n")[0] || "No note")}</span><small>${b.end === "shore" ? "ashore" : b.end === "edge" ? "off the map" : afloat(b)}</small></button>`).join("")}</div>` : "") +
      '<p class="row"><button class="big" id="toss" type="button">Drop it somewhere for me</button></p>' +
      (saved ? "" : '<p class="s">This browser isn’t saving your bottles, so they’ll be gone when you close the page.</p>') +
      `<p>The bright stripe by the east coast is the <b>Gulf Stream</b>. Its fastest spot near Florida, ${nearestPlace(stream.at)}, is going <b>${mph.toFixed(1)} miles an hour</b>, ${mph > 4.4 ? "as fast as a jog" : "a quick walk"}.</p>` +
      `<p>The sea has hills, too. Pale water stands up to ${Math.round((field.high - field.low) * 3.281)} feet higher than dark water, and currents curl around it.</p>` +
      `<p class="s">Currents worked out from satellites, ${longDate(field.time)}. They can’t see close to shore. Your notes stay on this device, and only you can read them.</p>`
    );
  }
  const daysOut = (b: Bottle) => Math.floor((Date.now() - b.thrown) / DAY);
  const afloat = (b: Bottle) => (daysOut(b) < 1 ? "just dropped" : daysOut(b) === 1 ? "1 day at sea" : `${daysOut(b)} days at sea`);
  function bottleHtml(b: Bottle): string {
    const where = nearestPlace(position(b));
    const status =
      b.end === "shore" ? `It <b>washed in toward land</b>, ${where}, after ${roughly(b.miles)}.`
      : b.end === "edge" ? `It <b>sailed right off this map</b>, ${where}, after ${roughly(b.miles)}.`
      : daysOut(b) < 1 && b.miles < 10 ? `It’s <b>${where}</b>, just starting out. It drifts in real time, so come back tomorrow to see how far it got.`
      : `It’s <b>${where}</b> now. It has drifted ${roughly(b.miles)}, starting ${nearestPlace(b.trail[0])}.`;
    return (
      `<h2>Your bottle, ${b.end ? (b.end === "shore" ? "ashore" : "far away") : afloat(b)}</h2><p>${status}</p>` +
      `<p class="paper${b.note ? "" : " blank"}">${b.note ? escapeHtml(b.note) : "You didn’t write a note in this one."}</p>` +
      '<p id="guess" aria-live="polite"></p>' +
      `<p class="row">${b.end ? "" : '<button class="big" id="ahead" type="button">See where it might go</button>'}<button class="plain" id="write" type="button">Write another</button><button class="plain" id="sink" type="button">Remove this one</button></p>`
    );
  }
  function guessText({ ride: r, day }: { ride: Ride; day: number }): string {
    const n = Math.min(r.path.length - 1, Math.floor(day / STEP_DAYS));
    const where = nearestPlace(r.path[n]);
    if (day < r.days) return `If today’s currents never changed, <b>day ${Math.floor(day)}</b>: ${where}.`;
    const end = r.end === "shore" ? `drift in toward land, ${where}, on about day ${Math.max(1, Math.floor(r.days))}` : r.end === "edge" ? `leave this map, ${where}, on about day ${Math.floor(r.days)}` : `still be floating on day ${Math.floor(r.days)}, ${where}`;
    return `If today’s currents never changed, it would ${end}. They do change, so that’s a guess.`;
  }

  const shortName = (a: Animal): string => {
    if (names[a.id] || a.nick) return names[a.id] || a.nick!;
    const kind = a.kind === "green" ? "Green turtle" : LOOKS[a.kind].name.replace(" turtle", "").replace(/^(Great white|Blacktip|Spinner) shark/, "$1");
    return `${kind} ${ends.get(a.id)}`;
  };
  function drawCrew() {
    const crew = $("crew");
    crew.innerHTML = crowd().map((a) => `<button type="button" data-animal="${escapeHtml(a.id)}"><canvas width="132" height="76"></canvas><span>${escapeHtml(shortName(a))}</span></button>`).join("");
    crew.querySelectorAll("canvas").forEach((el, i) => {
      const a = crowd()[i];
      const c = el.getContext("2d")!;
      c.scale(2, 2);
      c.translate(LOOKS[a.kind].side ? 32 : 36, 20);
      c.scale(1.12, 1.12);
      drawCreature(c, a.kind, 0.9);
    });
  }

  function updateTides() {
    const tz = zone(beach);
    $("beachName").textContent = beach.name;
    $<HTMLSelectElement>("beaches").value = beach.id;
    if (time < tides.from || time > tides.to) {
      $("tideNow").textContent = `This page has run out of tides. Its predictions end on ${longDate(tides.to)}, so it needs a fresh file from NOAA.`;
      return;
    }
    const turn = nextTurn(beach, time);
    const turning = Math.min(turn.time - time, time - turn.last) < 12 * 60e3;
    $("tideHint").textContent = beach.riv
      ? "The tide has to squeeze in through an inlet to get here, so it comes later and smaller than at the beach."
      : beach.id === "8722366" ? "NOAA’s spot is Seminole Shores, just down the beach." : "Tap a dot or the name to switch beaches. Zoom in for more.";
    $("tideNow").innerHTML = `The tide is <b>${turning ? "turning" : turn.high ? "coming in" : "going out"}</b>. It’s ${feet(height(beach, time))} feet, and ${turn.high ? "high" : "low"} tide is at ${clock(turn.time, tz)}, ${feet(turn.feet)} feet.`;
    $("to").innerHTML = `${clock(time, tz)}<small>${weekday(time, tz)}${live ? ", right now" : ""}</small>`;
    const slider = $<HTMLInputElement>("slider");
    slider.value = String((time - chartFrom) / 6e5);
    slider.setAttribute("aria-valuetext", `${weekday(time, tz)} ${clock(time, tz)}`);
    $("now").style.visibility = live ? "hidden" : "";
    drawCurve(tz);
  }
  /** Two days of tide at the picked beach. */
  function drawCurve(tz: string) {
    const w = Math.max(240, $("body").clientWidth - (cam.phone ? 32 : 52));
    const h = 74;
    const pts: [number, number][] = [];
    for (let t = chartFrom; t <= chartTo; t += 20 * 60e3) pts.push([t, height(beach, t)]);
    const low = Math.min(0, ...pts.map((p) => p[1]));
    const high = Math.max(1, ...pts.map((p) => p[1]));
    const X = (t: number) => 14 + ((w - 28) * (t - chartFrom)) / (chartTo - chartFrom);
    const Y = (v: number) => 20 + (h - 26) * (1 - (v - low) / (high - low));
    const line = `M${pts.map(([t, v]) => `${X(t).toFixed(1)} ${Y(v).toFixed(1)}`).join("L")}`;
    let out = `<path d="${line}L${X(chartTo)} ${h}L${X(chartFrom)} ${h}Z" fill="#1c7f8c" opacity=".55"/><path d="${line}" fill="none" stroke="${GLOW}" stroke-width="2"/>`;
    let last = -Infinity;
    beach.times.forEach((t, i) => {
      if (!i || t < chartFrom || t > chartTo || beach.h[i] <= beach.h[i - 1] || X(t) - last < 62) return;
      last = clamp(X(t), 26, w - 26);
      out += `<text x="${last}" y="13" text-anchor="middle">${clock(t, tz).replace(":00", "")}</text>`;
    });
    const now = Date.now();
    if (now > chartFrom && now < chartTo) out += `<line x1="${X(now)}" x2="${X(now)}" y1="18" y2="${h}" stroke="${SAND}" stroke-width="1.5" stroke-dasharray="3 3"/>`;
    out += `<circle cx="${X(time)}" cy="${Y(height(beach, time))}" r="6" fill="${SAND}" stroke="#052430" stroke-width="2.5"/>`;
    const svg = $("curve");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("aria-label", `Tide at ${beach.name} over two days`);
    svg.innerHTML = out;
  }

  function updateAnimals(full: boolean) {
    const isToday = Math.floor(doy) === Math.floor(today());
    $("to").innerHTML = `${dayName(doy)}<small>${isToday ? "today’s date" : "any day you like"}</small>`;
    const slider = $<HTMLInputElement>("slider");
    slider.value = String(Math.floor(doy));
    slider.setAttribute("aria-valuetext", dayName(doy));
    $("now").style.visibility = isToday ? "hidden" : "";
    $("all").textContent = picked ? "See everyone" : "Zoom out to all of them";
    const sharks = tab === "sharks";
    if (!picked) {
      const here = crowd().flatMap((a) => whereIs(a, doy) ?? []);
      const out = here.length;
      const near = here.filter(offFlorida).length;
      $("who").textContent = `${out} real ${sharks ? `shark${out === 1 ? "" : "s"}` : "animals"}, on ${dayName(doy)}`;
      $("whereNow").innerHTML = `Scientists tagged every one of these${sharks ? " sharks" : ""}. Each was about here on this day, in the year it wore its tag. <b>${near === out ? "All of them are" : near === 1 ? "One is" : `${near || "None"} are`} near Florida.</b> Faded ones are more of a guess. Tap one to follow it.`;
      if (full) $("about1").innerHTML = "";
    } else {
      const a = picked;
      const look = LOOKS[a.kind];
      const w = whereIs(a, doy);
      const name = names[a.id] || a.nick;
      $("who").textContent = name ? `${name} the ${look.name.toLowerCase().replace("kemp", "Kemp")}` : `${look.name} ${a.id}`;
      $("whereNow").innerHTML = w
        ? `On <b>${dateOf(a, w.into)}</b>, ${w.sure ? (a.how === "light" ? "it was somewhere" : "it was") : w.quiet > 30 ? `nobody had heard from it in weeks. Our guess is` : "nobody had heard from it lately. It was probably"} ${nearestPlace([w.lon, w.lat])}${offMap(w) ? ", <b>past the edge of our map</b>" : ""}. It had swum <b>${roughly(w.miles)}</b> since day one.`
        : `Its tag wasn’t working in ${dayName(doy).split(" ")[0]}. Slide to another month to find it.`;
      if (full) {
        $("about1").innerHTML =
          `<p>${look.fact}${a.src === "rehab" ? " <b>This one was rescued</b>, nursed back to health up north, and set free." : ""}</p>` +
          `<form class="name" id="naming"><input id="newName" maxlength="18" autocomplete="off" aria-label="Give it a name" placeholder="Give it a name" value="${escapeHtml(names[a.id] ?? "")}"><button class="big" type="submit">Save</button></form>` +
          `<p class="s">It swam about ${a.miles.toLocaleString("en-US")} miles in ${a.days} days. ${TAG_TEXT[a.how]}${a.nick ? ` The scientists’ own file calls it ${escapeHtml(a.nick)}.` : ""}${name ? ` Its tag is ${escapeHtml(a.id)}.` : ""}</p>`;
      }
    }
    $("crew").querySelectorAll("button").forEach((b, i) => {
      const a = crowd()[i];
      b.classList.toggle("away", !whereIs(a, doy));
      b.setAttribute("aria-pressed", String(a === picked));
    });
  }

  function update(full = false) {
    // The map can get its size before the panel is first drawn.
    if (!$("body").querySelector("#slider, #toss, #write")) return;
    const play = document.getElementById("play");
    if (play) {
      play.innerHTML = playing ? STOP : PLAY;
      play.setAttribute("aria-label", playing ? "Stop" : tab === "tides" ? "Play the tide" : "Play the year");
    }
    if (tab === "tides") updateTides();
    else if (tab === "bottles") {
      const el = document.getElementById("guess");
      if (el) el.innerHTML = guess ? guessText(guess) : "";
    } else updateAnimals(full);
  }

  // ---------- doing things ----------
  function span() {
    const now = Math.floor(Date.now() / HOUR) * HOUR;
    chartFrom = now - 12 * HOUR;
    chartTo = now + 36 * HOUR;
  }
  function resetTime() {
    time = Date.now();
    live = true;
    span();
  }
  function toNow() {
    resetTime();
    stopAt = 0;
    setPlaying(false);
    dirty.land = dirty.names = true;
  }
  function setPlaying(on: boolean) {
    playing = on;
    if (on && tab === "tides") {
      live = false;
      if (time >= chartTo) time = chartFrom;
    }
    // Following an animal through its year: a new play picks the camera back up.
    if (on && picked) following = true;
    dirty.names = true;
    update();
    wake();
  }
  function show(next: Tab) {
    if (next === tab) return;
    tab = next;
    playing = false;
    stopAt = 0;
    picked = open = guess = null;
    trouble = "";
    following = false;
    if (tab === "tides") resetTime();
    // So a bookmark, or the page added to a home screen, opens here.
    history.replaceState(null, "", `#${tab}`);
    render();
    home();
    redraw();
  }
  function home() {
    cam.goHome(!motion);
    redraw();
  }
  /** Every animal of the tab that's out today, however far it went. */
  function seeAll() {
    const at = crowd().flatMap((a) => whereIs(a, doy) ?? []);
    if (!at.length) return;
    const lon = at.map((w) => w.lon);
    const lat = at.map((w) => w.lat);
    const [w, s, e, n] = [field.lon0, field.lat0, field.lonE, field.latE];
    cam.goWide([Math.max(w, Math.min(HOME[0], ...lon)), Math.max(s, Math.min(HOME[1], ...lat)), Math.min(e, Math.max(HOME[2], ...lon)), Math.min(n, Math.max(HOME[3], ...lat))], !motion);
    redraw();
  }
  function setBeach(s: Station, flyThere: boolean) {
    beach = s;
    remember("ocean-beach", s.id);
    const x = cam.X(s.lon);
    const y = cam.Y(s.lat);
    // From the menu, fly in when its dot is off screen or hidden behind a neighbor's.
    const hidden = !inView(x, y) || tides.stations.some((q) => q !== s && Math.hypot(cam.X(q.lon) - x, cam.Y(q.lat) - y) < 15);
    if (flyThere && hidden) cam.go(cam.over([s.lon, s.lat], 11), !motion);
    update();
    redraw();
  }
  function pick(a: Animal | null, find = false) {
    picked = a;
    following = !!a;
    if (!a) {
      update(true);
      measure();
      return home();
    }
    let w = whereIs(a, doy);
    if (!w && find) {
      doy = (a.doy0 + 1) % 365;
      w = whereIs(a, doy);
    }
    update(true);
    const crew = $("crew");
    const chip = crew.children[crowd().indexOf(a)] as HTMLElement | undefined;
    // A phone's list scrolls sideways; a wide screen's is below the card, so go up to that.
    if (chip) crew.scrollTo({ left: chip.offsetLeft - crew.offsetLeft - (crew.clientWidth - chip.offsetWidth) / 2, behavior: motion ? "smooth" : "auto" });
    $("body").scrollTo({ top: 0, behavior: motion ? "smooth" : "auto" });
    measure();
    if (w) cam.go(cam.over(lookAt(a, w), 1.7), !motion);
    redraw();
  }
  const saveAll = () => {
    saved = saveBottles(store, bottles);
  };
  function openBottle(b: Bottle | null) {
    open = b;
    guess = null;
    trouble = "";
    render();
    redraw();
  }
  function drop(at: LonLat) {
    trouble = "";
    if (bottles.length >= BOTTLES_MAX) trouble = `That’s ${BOTTLES_MAX} bottles, all this sea can hold. Open an old one and remove it first.`;
    else if (!ride(field, onLand, at, STEP_DAYS)) trouble = "That’s land, or too tucked away for the satellites. Try farther out.";
    if (trouble) return render();
    const b = newBottle(draft, at, Date.now());
    bottles.push(b);
    saveAll();
    draft = "";
    openBottle(b);
  }
  /** Somewhere off Florida, in open water. */
  function anywhere(): LonLat {
    for (;;) {
      const at: LonLat = [lerp(HOME[0], HOME[2], Math.random()), lerp(HOME[1], HOME[3], Math.random())];
      if (sample(field, ...at) && !onLand(...at)) return at;
    }
  }
  function tap(x: number, y: number) {
    // Put a phone's keyboard away.
    (document.activeElement as HTMLElement | null)?.blur();
    const nearest = <T extends { x: number; y: number; r: number }>(all: T[]) =>
      all.map((q) => ({ q, d: Math.hypot(q.x - x, q.y - y) })).filter(({ q, d }) => d < Math.max(28, q.r)).sort((a, b) => a.d - b.d)[0]?.q;
    if (tab === "tides") {
      const dot = nearest(dots);
      if (dot) setBeach(dot.station, false);
    } else if (tab === "bottles") {
      const b = nearest(bottles.map((q) => ({ b: q, x: cam.X(position(q)[0]), y: cam.Y(position(q)[1]), r: 0 })))?.b;
      if (b) openBottle(b);
      // With one open, a tap on the sea puts it down rather than dropping another by accident.
      else if (open) openBottle(null);
      else drop(cam.at(x, y));
    } else {
      const s = nearest(swimmers);
      if (s) pick(s.a);
    }
  }

  function openDialog(title: string, html: string) {
    const d = $<HTMLDialogElement>("dialog");
    d.querySelector(".in")!.innerHTML = `<div class="bar"><h2 id="dialogTitle">${title}</h2><button class="plain" type="button" id="close">Close</button></div>${html}`;
    $("close").addEventListener("click", () => d.close());
    d.showModal();
    d.scrollTop = 0;
  }

  // ---------- the loop ----------
  let running = false;
  let lastT = 0;
  let labelsT = 0;
  let liveT = 0;
  let textT = 0;
  let slow = 16;
  let frames = 0;
  let moved = false;
  function redraw() {
    dirty.sea = dirty.land = dirty.names = true;
    wake();
  }
  function wake() {
    if (running || !cam.W) return;
    running = true;
    lastT = 0;
    requestAnimationFrame(tick);
  }
  const flowAlpha = () => (tab === "bottles" ? 1 : 0.8);
  function tick(t: number) {
    const raw = lastT ? t - lastT : 16;
    lastT = t;
    const dt = Math.min(0.05, raw / 1000);
    // Time in the world keeps up with slow frames.
    const real = Math.min(0.6, raw / 1000);
    // Thin the streaks on a device that can't keep up.
    if (raw < 400) slow += (raw - slow) * 0.02;
    if (++frames > 150 && slow > 38 && water.load > 0.5) {
      water.load -= 0.25;
      frames = 0;
      slow = 20;
    }
    let changed = false;
    if (cam.tick(real)) dirty.sea = dirty.land = dirty.names = true;
    if (playing && tab === "tides") {
      time += real * TIDE_HOURS_PER_S * HOUR;
      if (stopAt && time >= stopAt) toNow();
      else if (time > chartTo) time = chartFrom;
      changed = dirty.land = true;
      if (t - labelsT > 130) dirty.names = true;
    }
    if (playing && isAnimalTab()) {
      doy = (doy + real * DAYS_PER_S) % 365;
      changed = true;
      const w = following && picked && !cam.flying ? whereIs(picked, doy) : null;
      if (w) {
        cam.drift(lookAt(picked!, w), real * 2.6);
        dirty.sea = dirty.land = dirty.names = true;
      }
    }
    if (live && t - liveT > 20000) {
      time = Date.now();
      changed ||= tab === "tides";
      dirty.land = dirty.names = true;
      liveT = t;
    }
    if (guess && guess.day < guess.ride.days) {
      guess.day = Math.min(guess.ride.days, motion ? guess.day + real * Math.max(5, guess.ride.days / 11) : guess.ride.days);
      changed = true;
    }
    if (changed && t - textT > 90) {
      textT = t;
      update();
    }
    if (motion) phase += dt;
    if (dirty.sea) {
      water.drawSea(layers.sea.c, tab === "bottles");
      moved = true;
    }
    if (dirty.land) drawLand();
    if (dirty.names) {
      drawNames();
      labelsT = t;
      $("home").hidden = cam.flying || cam.isHome();
    }
    dirty.sea = dirty.land = dirty.names = false;
    water.drawFlow(layers.flow.c, motion ? dt : 0, flowAlpha());
    const { c } = layers.life;
    c.clearRect(0, 0, cam.W, cam.H);
    if (isAnimalTab()) drawAnimals(c);
    if (tab === "bottles") drawBottles(c);
    if (motion || cam.flying || playing || changed || dirty.names) requestAnimationFrame(tick);
    else {
      running = false;
      update();
      // Still water: lay streaks over the new view once it stops moving.
      if (moved) water.settle(layers.flow.c, flowAlpha());
      moved = false;
    }
  }

  // ---------- wiring ----------
  TABS.forEach((t, i) => {
    $(`tab-${t}`).addEventListener("click", () => show(t));
    $(`tab-${t}`).addEventListener("keydown", (e) => {
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!d) return;
      const next = TABS[(i + d + TABS.length) % TABS.length];
      show(next);
      $(`tab-${next}`).focus();
    });
  });
  const body = $("body");
  body.addEventListener("click", (e) => {
    const b = (e.target as Element).closest("button");
    if (!b) return;
    if (b.dataset.animal) return pick(animals.find((a) => a.id === b.dataset.animal)!, true);
    if (b.dataset.bottle) {
      const found = bottles.find((q) => q.id === b.dataset.bottle)!;
      openBottle(found);
      const [lon, lat] = position(found);
      if (!inView(cam.X(lon), cam.Y(lat))) cam.go(cam.over([lon, lat], 0), !motion);
      return wake();
    }
    const actions: Record<string, () => void> = {
      play: () => {
        stopAt = 0;
        setPlaying(!playing);
      },
      now: () => {
        if (tab === "tides") return toNow();
        setPlaying(false);
        doy = today();
        if (picked) pick(picked);
        else update();
        wake();
      },
      live: () => openDialog(tab === "sharks" ? "Track live sharks" : "Watch live ones", LIVE_HTML),
      all: () => (picked ? pick(null) : seeAll()),
      toss: () => drop(anywhere()),
      write: () => openBottle(null),
      ahead: () => {
        const r = ride(field, onLand, position(open!), GUESS_DAYS);
        if (r) guess = { ride: r, day: 0 };
        update();
        wake();
      },
      sink: () => {
        // A second tap, so a note isn't lost to a slip.
        if (!b.dataset.sure) {
          b.dataset.sure = "1";
          b.textContent = "Really remove it?";
          return;
        }
        bottles = bottles.filter((q) => q !== open);
        saveAll();
        openBottle(null);
      },
    };
    actions[b.id]?.();
  });
  body.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === "note") draft = el.value;
    if (el.id !== "slider") return;
    playing = false;
    stopAt = 0;
    if (tab === "tides") {
      live = false;
      time = chartFrom + Number(el.value) * 6e5;
      dirty.land = dirty.names = true;
    } else {
      doy = Number(el.value) + 0.5;
      const w = picked && following ? whereIs(picked, doy) : null;
      if (w) {
        cam.drift(lookAt(picked!, w), 1);
        redraw();
      }
    }
    update();
    wake();
  });
  body.addEventListener("change", (e) => {
    const el = e.target as HTMLSelectElement;
    if (el.id === "beaches") setBeach(byId.get(el.value)!, true);
  });
  body.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!picked) return;
    const field = $<HTMLInputElement>("newName");
    const name = field.value.trim();
    if (name) names[picked.id] = name;
    else delete names[picked.id];
    remember("ocean-names", JSON.stringify(names));
    field.blur();
    drawCrew();
    update(true);
    wake();
  });
  const pause = $("pause");
  const sayPause = () => {
    pause.textContent = motion ? "Pause" : "Move";
  };
  pause.addEventListener("click", () => {
    motion = !motion;
    sayPause();
    if (!motion) setPlaying(false);
    wake();
  });
  $("home").addEventListener("click", () => (picked ? pick(null) : home()));
  $("about").addEventListener("click", () => openDialog("How we know", howWeKnowHtml(tides.stations.length, longDate(tides.to), longDate(field.time))));
  cam.bind($("names"), () => {
    following = false;
    redraw();
  }, tap);
  new ResizeObserver(resize).observe($("map"));
  // A bottle drifts while the page sits open or in the background, too.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !bottles.length) return;
    const was = open?.id;
    bottles = bottles.map((b) => catchUp(b, field, onLand, Date.now()));
    saveAll();
    open = bottles.find((b) => b.id === was) ?? null;
    if (tab === "bottles" && open && !guess) render();
    wake();
  });

  // ---------- start ----------
  sayPause();
  span();
  await fontsReady();
  const fromHash = () => TABS.find((t) => t === location.hash.slice(1)) ?? "tides";
  addEventListener("hashchange", () => show(fromHash()));
  render();
  resize();
  if (fromHash() !== "tides") show(fromHash());
  else if (motion && time > tides.from + 12 * HOUR && time < tides.to) {
    // Open on the sea breathing: the last 12 hours of tide, up to now.
    stopAt = Date.now();
    time = stopAt - 12 * HOUR;
    setPlaying(true);
  }
}

main().catch((err) => {
  console.error(err);
  $("body").innerHTML = "<h2>The sea didn’t load</h2><p>Check your connection, then open the page again.</p>";
});
