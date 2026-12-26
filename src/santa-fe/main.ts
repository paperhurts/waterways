import "../shared/map.css";
import "../shared/nav";
import "../shared/water.css";
import "./santa-fe.css";
import gaugeConfig from "../../config/gauges.json";
import { InfoCard } from "../shared/card";
import { loadData, showLoadError } from "../shared/data";
import { KM_PER_UNIT, project, type XY } from "../shared/geo";
import { drawJournal, hitSighting, journalCardHtml, loadJournalOverlay, sightingCard, type JournalOverlay } from "../shared/journal-overlay";
import { Labeler, type LabelLine } from "../shared/labels";
import { decodeLakes, drawLakeLabels, drawLakes } from "../shared/lakes";
import { STALE_MS, fetchLatest, fmtCfs } from "../shared/live";
import { SeepLayer, type SeepStyle } from "../shared/seep";
import { StepNav, tellingHtml, type Telling } from "../shared/steps";
import { drawBoil } from "../shared/streaks";
import { EDGE, Ground, HOLLOW, PAD, TINT, blur, contourLines, paintSurface, water, waterCss, type Contour, type Flowing, type Trace } from "../shared/surface";
import { cssVar, fontsReady } from "../shared/theme";
import type { AquiferFile, FlowKey, Flows, GaugeConfig, LakesFile, RiversFile, Snapshot } from "../shared/types";
import { Viewport, startLoop } from "../shared/viewport";
import { decodeGrid } from "./aquifer";
import { levels, ribbons, tally } from "./charts";
import { DRY_DAY, SINKS, SPRINGS, TOWNS, TRACES, UNDERGROUND_TEXT, VIEWS, type Reach } from "./content";
import { reachInfo } from "./flow";
import { notesHtml } from "./notes";
import { Ribbons, mixCss } from "./ribbons";
import { SF_KEYS, SUW_KEYS, course, model, nearest, type Layout, type Model } from "./river";
import {
  daysStep, endStep, fanningNote, fortWhiteNote, pourStep, rainStep, riseNote, riverStep, sinkStep, springsStep, underStep, unknownStep, yearsStep,
  type Day,
} from "./story";

const MILES_PER_UNIT = KM_PER_UNIT / 1.609;
/** Where a drop comes out: the page's rivers, as the codes `Ground` marks them with. */
const SANTA_FE = 1;
const ICHETUCKNEE = 2;
const SUWANNEE = 3;
/** Feet at the dark and pale ends of the blue. */
const RANGE = { lo: 8, hi: 92 };
/** Seconds for the ground to open, a map to fade to the next, and a poured drop to run. */
const OPEN_S = 1.15;
const FADE_S = 0.45;
const POUR_S = 3.2;
const PLAY_MS = 1100;
/** The lettering is laid out once the map has held still this long. */
const LETTER_MS = 130;
const HALO = "rgba(4,34,48,.82)";
const DYE = "#b7f07a";

/** One aquifer map and what's worked out from it, each part when first needed. */
class Era {
  private parts: { flowing?: Flowing; picture?: HTMLCanvasElement; lines?: Contour[] } = {};
  constructor(readonly label: string, readonly levels: Float32Array, readonly flows: Flows | null, readonly est: ReadonlySet<FlowKey>, private ground: Ground) {}
  get flowing(): Flowing {
    return (this.parts.flowing ??= this.ground.prepare(this.levels));
  }
  get picture(): HTMLCanvasElement {
    return (this.parts.picture ??= paintSurface(this.flowing.z, this.ground.nx, this.ground.ny, RANGE));
  }
  get lines(): Contour[] {
    return (this.parts.lines ??= contourLines(this.flowing.z, this.ground.nx, this.ground.ny, 10));
  }
  /** Who drew it. */
  get by(): string {
    const year = Number(/\d{4}/.exec(this.label)?.[0]);
    return !year ? "a reconstruction, made later" : year < 2012 ? "drawn by USGS" : "drawn by the Florida Geological Survey";
  }
}

interface Pour {
  at: XY;
  tracks: Trace[];
  /** Seconds since it was poured. */
  t: number;
  longest: number;
  demo: string | null;
}

interface Hit {
  x: number;
  y: number;
  show: () => void;
  /** For sinks: pouring near one starts at it. */
  sink?: XY;
}

interface Step {
  id: string;
  name: string;
  view: keyof typeof VIEWS;
  deep: boolean;
  /** Labels this step can't do without, most important first. */
  focus: string[];
  tell: () => Telling;
}

const $ = (id: string) => document.getElementById(id)!;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clockTime = (d: Date) => d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function main() {
  const [riversFile, aq, snapshot, lakesFile] = await Promise.all([
    loadData<RiversFile>("rivers.json"),
    loadData<AquiferFile>("aquifer.json"),
    loadData<Snapshot>("snapshot.json"),
    loadData<LakesFile>("lakes-santa-fe.json"),
    fontsReady(),
  ]);
  const lakes = decodeLakes(lakesFile);

  // ---------- rivers, gauges, springs, sinks ----------
  const courses = Object.fromEntries(Object.entries(riversFile.rivers).map(([name, r]) => [name, course(r.p.map(([x, y]) => project(x, y)), r.u)]));
  const SF = courses["Santa Fe River"];
  const ICH = courses["Ichetucknee River"];
  const SUW = courses["Suwannee River"];

  const mine = (g: GaugeConfig): g is GaugeConfig & { key: FlowKey } => g.page === "santa-fe";
  const gauges = (gaugeConfig as GaugeConfig[]).filter(mine).map((g) => {
    const xy = project(g.lon, g.lat);
    const name = g.short.replace("Spgs", "Springs").replace(/^(Ichetucknee) @ .*/, "$1").replace(/^Suwannee (?:@|nr) /, "");
    return { ...g, xy, name };
  });
  type Gauge = (typeof gauges)[number];
  const along = { W: SF, O: SF, R: SF, U: SF, F: SF, H: SF, I: ICH, B: SUW, Bl: SUW, Wx: SUW, Fn: SUW };
  const layout: Layout = {
    santaFe: SF,
    ichetucknee: ICH,
    suwannee: SUW,
    ichJoin: nearest(SF, ICH.pts[ICH.n - 1]),
    sfJoin: nearest(SUW, SF.pts[SF.n - 1]),
    at: Object.fromEntries(gauges.map((g) => [g.key, nearest(along[g.key], g.xy)])) as Record<FlowKey, number>,
  };
  const springs = SPRINGS.map(([name, lon, lat, reach], k) => ({ name, lon, lat, reach, xy: project(lon, lat), phase: (k * 0.618) % 1 }));
  type Spring = (typeof springs)[number];
  const springCounts: Partial<Record<Reach, number>> = {};
  for (const s of springs) springCounts[s.reach] = (springCounts[s.reach] ?? 0) + 1;
  const sinks = SINKS.map((s) => ({ ...s, xy: project(s.lon, s.lat) }));
  const riverSink = sinks.find((s) => s.name === "Santa Fe River Sink")!;
  const traces = TRACES.map((t) => {
    const a = sinks.find((s) => s.name === t.from)!.xy;
    const b = project(...t.to);
    const [fast, slow] = t.days.match(/\d+/g)!.map(Number);
    return { ...t, a, b, meanDays: (fast + slow) / 2, miles: Math.hypot(b[0] - a[0], b[1] - a[1]) * MILES_PER_UNIT };
  });
  const towns = TOWNS.map(([name, lon, lat]) => ({ name, xy: project(lon, lat) }));

  // ---------- the aquifer ----------
  const ground = new Ground(aq.grid, [
    { code: SUWANNEE, pts: SUW.pts },
    { code: ICHETUCKNEE, pts: ICH.pts },
    // Above River Rise the Santa Fe rides over the aquifer, so only the river below it takes water in.
    { code: SANTA_FE, pts: SF.pts.slice(SF.rise) },
  ]);
  const eras = [...aq.steps.map((s) => ({ label: s.label, grid: s.grid, flows: s.flows, est: s.typical ? [...SF_KEYS, ...SUW_KEYS, "I", "Fn"] as FlowKey[] : s.est })), { label: aq.now.grid, grid: aq.now.grid, flows: null, est: [] as FlowKey[] }].map(
    (s) => new Era(s.label, decodeGrid(aq.grids[s.grid]), s.flows, new Set(s.est), ground),
  );
  const newest = eras.length - 1;
  /** The top of the eastern rise on the first map; the ring starts there. */
  const hill: XY = (() => {
    const z = eras[0].levels;
    const top = z.indexOf(z.reduce((a, b) => Math.max(a, b)));
    return [top % ground.nx, Math.floor(top / ground.nx)];
  })();
  const eastTop = (e: Era) => e.levels.reduce((a, v, i) => (i % ground.nx >= hill[0] - 20 ? Math.max(a, v) : a), 0);
  const eastTops = eras.map(eastTop);

  // ---------- the two days ----------
  const snapTime = new Date(snapshot.time);
  const snapName = snapTime.toLocaleString([], { month: "long", day: "numeric" });
  /** Current readings: the saved snapshot until live ones arrive. */
  const current: Flows = { ...snapshot.cfs };
  let liveTime: Date | null = null;
  const liveMeta = new Map<FlowKey, { time: Date; stale: boolean }>();
  const dry: Day = { id: "dry", flows: DRY_DAY.flows, model: model(DRY_DAY.flows, layout), when: `On ${DRY_DAY.name}`, past: true, name: DRY_DAY.name };
  const asNow = (): Day => ({
    id: "now",
    flows: current,
    model: model(current, layout),
    when: liveTime ? "Right now" : `On ${snapName}`,
    past: !liveTime,
    name: liveTime ? "now" : snapName,
  });
  let now = asNow();

  // ---------- state ----------
  let stepAt = 0;
  let dayId: Day["id"] = "now";
  let eraAt = newest;
  let spot: XY = hill;
  let pour: Pour | null = null;
  let paused = false;
  let deep = false;
  /** The last step above ground, to come back up to. */
  let surfaceStep = 0;
  /** How far the ground is open, 0 to 1, heading for `deep`; and how far this map has faded in over the last. */
  let open = 0;
  let openT = 1;
  let openFrom = 0;
  let openAt: XY = [0, 0];
  let fadeT = 1;
  let fadeFrom = newest;
  const day = (): Day => (dayId === "now" ? now : dry);
  const other = (): Day => (dayId === "now" ? dry : now);
  const era = () => eras[eraAt];

  let journal: JournalOverlay | null = null;
  let showJournal = true;
  let journalSprings: { xy: XY; id: string }[] = [];

  // ---------- the map ----------
  const wide = matchMedia("(min-width: 900px), (orientation: landscape) and (max-height: 520px) and (min-width: 640px)");
  const names = $("names") as HTMLCanvasElement;
  const deepCanvas = $("deep") as HTMLCanvasElement;
  const nctx = names.getContext("2d")!;
  const dctx = deepCanvas.getContext("2d")!;
  /** Something the still layers show has changed. */
  let dirty = true;
  let lettersDue = true;
  let movedAt = 0;
  const touch = () => {
    dirty = true;
    lettersDue = true;
  };
  const card = new InfoCard();
  /** Screen height the header covers on a phone; it floats over the map there. */
  const headroom = () => (wide.matches ? 14 : $("wrap").querySelector("header")!.getBoundingClientRect().bottom - view.stage.getBoundingClientRect().top - 6);
  const legendHeight = () => $("legend").offsetHeight;
  const view = new Viewport({
    minScale: 260,
    maxScale: 22000,
    padding: () => (wide.matches ? { x: 48, top: 48, bottom: legendHeight() + 20 } : { x: 10, top: headroom() + 4, bottom: legendHeight() }),
    drawBase: () => {
      movedAt = performance.now();
      touch();
    },
    onTap: tap,
  });
  const { X, Y } = view;
  const river = new Ribbons(view, Object.entries(courses).map(([name, c]) => ({ name, course: c, gray: c === SUW })));
  const sf = river.strands.find((s) => s.course === SF)!;
  let seep = new SeepLayer(ground, view, 1);
  const zoom = () => view.scale / river.homeScale;

  const colors = { sea: cssVar("--sea"), lake: cssVar("--lake"), shore: cssVar("--shore"), marsh: cssVar("--marsh"), label: cssVar("--muted") };
  const C = Object.fromEntries(["ink", "muted", "spring", "tannin", "slate", "bg"].map((n) => [n, cssVar(`--${n}`)]));

  function flow(m: Model, instant: boolean) {
    river.set(
      { "Santa Fe River": m.santaFe, "Ichetucknee River": m.ichetucknee, "Suwannee River": m.suwannee },
      { name: "Suwannee River", share: m.fromSantaFe, ground: m.santaFe.ground[SF.n - 1] },
      instant,
    );
    touch();
  }
  /** The rivers' water: the day's on the surface, the map's month below it. The newest map has no flows, so the day's stay. */
  const shownFlows = (): Flows => (deep && era().flows) || day().flows;
  const reflow = (instant = false) => flow(deep && era().flows ? model(era().flows!, layout) : day().model, instant || paused);

  const cellBox = (c0: number, r0: number, c1: number, r1: number): [number, number, number, number] => {
    const a = ground.toMap([c0, r1]);
    const b = ground.toMap([c1, r0]);
    return [X(a[0]), Y(a[1]), X(b[0]) - X(a[0]), Y(b[1]) - Y(a[1])];
  };
  function drawBlue(c: CanvasRenderingContext2D, e: Era) {
    c.imageSmoothingQuality = "high";
    c.drawImage(e.picture, ...cellBox(-PAD, -PAD, ground.nx - 1 + PAD, ground.ny - 1 + PAD));
  }

  function drawSurface() {
    const c = view.bctx;
    c.setTransform(view.DPR, 0, 0, view.DPR, 0, 0);
    c.fillStyle = waterCss(TINT);
    c.fillRect(0, 0, view.W, view.H);
    drawBlue(c, eras[newest]);
    // Quieted a little, so the rivers stand out and going underground is a change.
    c.fillStyle = "rgba(5,38,54,.18)";
    c.fillRect(0, 0, view.W, view.H);
    drawLakes(c, lakes, X, Y, view.cam, colors);
    river.draw(c);
    c.save();
    c.lineCap = "round";
    c.setLineDash([0.1, 6]);
    c.lineWidth = 2.6;
    c.strokeStyle = DYE;
    for (const t of traces) {
      c.beginPath();
      c.moveTo(X(t.a[0]), Y(t.a[1]));
      c.lineTo(X(t.b[0]), Y(t.b[1]));
      c.stroke();
    }
    c.restore();
    if (journal && showJournal) drawJournal(c, journal, X, Y, journalSprings, C.ink, true);
  }

  function drawContours(c: CanvasRenderingContext2D, e: Era, alpha: number, then = false) {
    c.save();
    c.lineJoin = "round";
    c.strokeStyle = then ? "#ffd79a" : "#dff6ef";
    c.lineWidth = then ? 1.5 : 1.1;
    c.globalAlpha = alpha * (then ? 0.85 : 0.6);
    if (then) c.setLineDash([4, 4]);
    for (const { level, lines } of e.lines) {
      if (then && level < 50) continue;
      for (const line of lines) {
        if (line.length < 12) continue;
        c.beginPath();
        let pen = false;
        for (const q of line) {
          const on = ground.edge(q) >= 0.35;
          const [x, y] = ground.toMap(q);
          if (on && pen) c.lineTo(X(x), Y(y));
          else if (on) c.moveTo(X(x), Y(y));
          pen = on;
        }
        c.stroke();
      }
    }
    c.restore();
  }

  function drawDeep() {
    const c = dctx;
    const id = steps[stepAt].id;
    c.setTransform(view.DPR, 0, 0, view.DPR, 0, 0);
    c.fillStyle = waterCss(TINT);
    c.fillRect(0, 0, view.W, view.H);
    if (fadeT < 1) drawBlue(c, eras[fadeFrom]);
    c.globalAlpha = fadeT;
    drawBlue(c, era());
    c.globalAlpha = 1;
    if (id === "pour" && agreement) c.drawImage(agreement, ...cellBox(-0.5 - PAD, -0.5 - PAD, ground.nx - 0.5 + PAD, ground.ny - 0.5 + PAD));
    if (id === "years" && eraAt > 0) drawContours(c, eras[0], 1, true);
    const strength = id === "pour" ? 0.45 : 1;
    if (fadeT < 1) drawContours(c, eras[fadeFrom], (1 - fadeT) * strength);
    drawContours(c, era(), fadeT * strength);
    river.draw(c);
  }

  /** Shade over the ground whose water most maps send elsewhere, for the pouring step. */
  let agreement: HTMLCanvasElement | null = null;
  function prepareAgreement() {
    let i = 0;
    const next = () => {
      const t = performance.now();
      while (i < eras.length && performance.now() - t < 12) void eras[i++].flowing;
      if (i < eras.length) return void setTimeout(next, 8);
      const a = blur(ground.agreement(eras.map((e) => e.flowing), [SANTA_FE, ICHETUCKNEE]), ground.nx, ground.ny, 0.9);
      const cv = document.createElement("canvas");
      cv.width = ground.nx + 2 * PAD;
      cv.height = ground.ny + 2 * PAD;
      const cx = cv.getContext("2d")!;
      const img = cx.createImageData(cv.width, cv.height);
      for (let y = 0; y < cv.height; y++) {
        for (let x = 0; x < cv.width; x++) {
          const col = x - PAD;
          const row = cv.height - 1 - y - PAD;
          // Past the grid nothing is known, so the shade there eases to an even one.
          const inside = clamp(row, 0, ground.ny - 1) * ground.nx + clamp(col, 0, ground.nx - 1);
          img.data.set([4, 26, 38, 165 * (1 - clamp(a[inside], 0, 1)) ** 1.2], (y * cv.width + x) * 4);
        }
      }
      cx.putImageData(img, 0, 0);
      agreement = cv;
      touch();
    };
    next();
  }

  // ---------- lettering ----------
  let hits: Hit[] = [];
  let laidFor: { s: number; tx: number; ty: number } | null = null;
  const NUMBER = "600 17px 'Barlow Semi Condensed',sans-serif";
  const NAME = "500 14.5px 'Barlow Semi Condensed',sans-serif";

  function letter() {
    const c = nctx;
    const { W, H } = view;
    const step = steps[stepAt];
    const z = zoom();
    const phone = !wide.matches;
    c.setTransform(view.DPR, 0, 0, view.DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    names.style.transform = "none";
    laidFor = { ...view.cam };
    hits = [];
    const safe = { l: 0, t: phone ? headroom() : 12, r: W, b: H - legendHeight() + 4 };
    const lab = new Labeler(c, safe, HALO);
    const off = (x: number, y: number) => x < -10 || y < -10 || x > W + 10 || y > H + 10;
    for (const s of river.strands) {
      for (let i = 0; i < s.course.n; i += 3) if (!off(s.x[i], s.y[i])) lab.avoid(s.x[i], s.y[i], s.to.known[i] ? river.width(s.to.q[i]) / 2 : 1);
    }
    lab.block(W - 176, safe.t - 6, W, safe.t + 32);
    if (step.id === "pour" && pour) lab.block(X(pour.at[0]) - 9, Y(pour.at[1]) - 17, X(pour.at[0]) + 9, Y(pour.at[1]) + 9);
    const rank = (name: string) => {
      const i = step.focus.indexOf(name);
      return i < 0 ? 50 : i;
    };
    const jobs: { rank: number; put: () => void }[] = [];
    const place = (order: number, xy: XY, r: number, lines: LabelLine[], color: string, must: boolean) => jobs.push({ rank: order, put: () => lab.put(X(xy[0]), Y(xy[1]), r, lines, color, must) });
    const mark = (x: number, y: number, r: number, color: string, filled: boolean, line = 1.8) => {
      c.beginPath();
      c.arc(x, y, filled ? r + 1.8 : r, 0, 7);
      c.fillStyle = HALO;
      c.fill();
      if (filled) {
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.fillStyle = color;
        c.fill();
      } else {
        c.lineWidth = line;
        c.strokeStyle = color;
        c.stroke();
      }
      lab.block(x - r - 1, y - r - 1, x + r + 1, y + r + 1);
    };
    const small = (text: string, color = C.muted): LabelLine => ({ text, font: NAME, h: 15, color });

    for (const s of springs) {
      const [x, y] = [X(s.xy[0]), Y(s.xy[1])];
      if (off(x, y) || s.reach === "fan") continue;
      const r = z > 1.8 ? 4 : z > 1.25 ? 3.2 : 2.4;
      mark(x, y, r, C.spring, false, z > 1.8 ? 1.9 : 1.5);
      hits.push({ x, y, show: () => showSpring(s) });
      if (z > 1.9 || step.focus.includes(s.name)) place(rank(s.name) + 8, s.xy, r + 1, [small(s.name.replace(/ \([A-Z]{3}\d+\)$/, ""), C.spring)], C.spring, step.focus.includes(s.name) && deep);
    }
    for (const s of sinks) {
      const [x, y] = [X(s.xy[0]), Y(s.xy[1])];
      if (off(x, y)) continue;
      const poured = step.id === "pour" && pour?.at === s.xy;
      if (!poured) mark(x, y, 5.5, C.ink, false, 1.6);
      hits.push({ x, y, sink: s.xy, show: () => card.show({ title: s.name, kind: s.kind, body: s.text }) });
      const wanted = step.focus.includes(s.name);
      if (wanted || z > 1.8) {
        const lines = [small(s === riverSink ? "River Sink" : s.name, C.ink)];
        if (s.q && !deep) lines.push(small("leads where?"));
        place(rank(s.name) + (wanted ? 0 : 20), s.xy, deep ? 8 : 12, lines, C.ink, wanted);
      }
    }
    const flows = shownFlows();
    for (const g of gauges) {
      const [x, y] = [X(g.xy[0]), Y(g.xy[1])];
      if (off(x, y) || (deep && (g.spring || eraAt === newest))) continue;
      const v = flows[g.key];
      if (deep && v == null) continue;
      const est = deep && era().est.has(g.key);
      if (!g.spring || v == null) mark(x, y, v == null ? 4 : 4.4, v == null ? C.muted : C.ink, v != null && !est);
      hits.push({ x, y, show: () => showGauge(g) });
      if (deep && step.id === "pour") continue;
      const order = deep ? { F: 1, W: 2, H: 3 }[g.key as string] ?? 40 : rank(g.name);
      if (order > 9 && z < (deep ? 1.5 : v == null ? 1.6 : 0)) continue;
      const lines = v == null ? [small(g.name), small("no reading")] : [{ text: fmtCfs(v).replace("-", "−"), font: NUMBER, h: 17, estimated: est, color: v < 0 ? C.tannin : C.ink }, small(g.name)];
      place(order, g.xy, 5, lines, C.ink, order < 9);
    }
    if (!deep) {
      for (const t of traces) {
        const mid: XY = [t.a[0] * 0.55 + t.b[0] * 0.45, t.a[1] * 0.55 + t.b[1] * 0.45];
        if (z > 1.25 || step.id === "sink") place(3.5, mid, 4, [{ text: t.days, font: NAME, h: 15 }], DYE, step.id === "sink");
      }
    } else {
      if (step.id === "years" && eraAt > 0) contourLevels(lab, eras[0], "#ffd79a", (l) => l === 80 || l === 60, " ft then", safe.t);
      contourLevels(lab, era(), "#eafaf5", () => true, " ft", safe.t);
    }
    jobs.sort((a, b) => a.rank - b.rank);
    for (const j of jobs) if (j.rank < 9) j.put();
    if (!deep) {
      const size = phone ? 17 : 20;
      const name = (course_: typeof SF, text: string, px: number, color: string) => {
        const s = river.strands.find((q) => q.course === course_)!;
        const sunk = (a: number, b: number) => SF.sink >= 0 && course_ === SF && a < SF.rise + 4 && b > SF.sink - 4;
        lab.along(s.x, s.y, text, px, color, (i) => (s.to.known[i] ? river.width(s.to.q[i]) / 2 : 1), sunk);
      };
      name(SF, "Santa Fe River", size + 2, "#ffe0b0");
      name(SUW, "Suwannee River", size, "#cfdde4");
      if (z > 1.5) name(ICH, "Ichetucknee", size - 1, C.spring);
      if (z > 1.4) for (const [n, q] of Object.entries(courses)) if (q !== SF && q !== SUW && q !== ICH) name(q, n, size - 2, "#ffe0b0");
      if (step.id === "end") toGulf(c, lab);
    }
    for (const j of jobs) if (j.rank >= 9) j.put();
    for (const t of towns) {
      const [x, y] = [X(t.xy[0]), Y(t.xy[1])];
      if (off(x, y)) continue;
      const alsoGauge = gauges.some((g) => g.name === t.name);
      if (!lab.put(x, y, 2, [small(t.name + (alsoGauge ? " (town)" : ""))], C.muted, step.focus.includes(t.name))) continue;
      c.fillStyle = C.muted;
      c.fillRect(x - 2, y - 2, 4, 4);
    }
    if (!deep) drawLakeLabels(c, lakes, X, Y, view.scale, C.muted, [...view.keyBoxes(), ...lab.taken]);
    if (step.id === "years" && deep) {
      const at = ground.toMap(spot);
      for (const [r, w, col] of [[11, 1, C.bg], [9, 2.5, "#fff"]] as const) {
        c.lineWidth = w;
        c.strokeStyle = col;
        c.beginPath();
        c.arc(X(at[0]), Y(at[1]), r, 0, 7);
        c.stroke();
      }
    }
    scaleBar(c, W - 16, safe.t + (phone ? 12 : 10));
  }

  function contourLevels(lab: Labeler, e: Era, color: string, pick: (level: number) => boolean, unit: string, top: number) {
    for (const { level, lines } of e.lines) {
      if (!pick(level)) continue;
      let left = wide.matches ? 2 : 1;
      for (const line of [...lines].sort((a, b) => b.length - a.length)) {
        if (line.length < 34 || !left) break;
        for (const f of [0.5, 0.32, 0.68, 0.2, 0.8, 0.12, 0.9]) {
          const q = line[Math.floor(line.length * f)];
          const [x, y] = ground.toMap(q);
          if (ground.edge(q) < 1 || Y(y) < top + 34 || !lab.at(X(x), Y(y), `${level}${unit}`, "600 13.5px 'Barlow Semi Condensed',sans-serif", color)) continue;
          left--;
          break;
        }
      }
    }
  }

  /** An arrow off the end of the Suwannee. */
  function toGulf(c: CanvasRenderingContext2D, lab: Labeler) {
    const s = river.strands.find((q) => q.course === SUW)!;
    const n = SUW.n - 1;
    const a = Math.atan2(s.y[n] - s.y[n - 14], s.x[n] - s.x[n - 14]);
    const w = river.width(s.to.q[n]) / 2 + 8;
    const [x, y] = [s.x[n] + Math.cos(a) * w, s.y[n] + Math.sin(a) * w];
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.lineCap = c.lineJoin = "round";
    c.lineWidth = 3;
    c.strokeStyle = C.slate;
    c.beginPath();
    for (const k of [0, 7]) {
      c.moveTo(k - 5, -6);
      c.lineTo(k, 0);
      c.lineTo(k - 5, 6);
    }
    c.stroke();
    c.restore();
    // Water's italic, with space above, so it never reads as the end of a neighbor's name.
    const gulf = "italic 400 16px 'Spectral',serif";
    lab.put(x, y, 8, [{ text: "", font: gulf, h: 9 }, { text: "to the Gulf", font: gulf, h: 17 }], "#cfdde4", true);
  }

  function scaleBar(c: CanvasRenderingContext2D, right: number, y: number) {
    const mile = view.scale / MILES_PER_UNIT;
    const mi = [20, 10, 5, 2, 1, 0.5].find((m) => m * mile < 90) ?? 0.5;
    const w = mi * mile;
    const text = `${mi} ${mi === 1 ? "mile" : "miles"}, north is up`;
    c.save();
    c.lineWidth = 1.5;
    c.strokeStyle = C.muted;
    c.beginPath();
    c.moveTo(right - w, y - 4);
    c.lineTo(right - w, y);
    c.lineTo(right, y);
    c.lineTo(right, y - 4);
    c.stroke();
    c.font = NAME;
    c.textAlign = "right";
    c.lineJoin = "round";
    c.lineWidth = 3;
    c.strokeStyle = HALO;
    c.strokeText(text, right, y + 15);
    c.fillStyle = C.muted;
    c.fillText(text, right, y + 15);
    c.restore();
  }

  /** Lay the lettering out again once the map settles; until then the old layout rides along with it. */
  function letters(t: number) {
    const cam = view.cam;
    const moving = t - movedAt < LETTER_MS && laidFor !== null;
    const k = laidFor ? cam.s / laidFor.s : 1;
    names.style.opacity = openT < 1 || (lettersDue && Math.abs(Math.log(k)) > 0.16) ? "0" : "1";
    if (!lettersDue || openT < 1) return;
    if (moving) names.style.transform = `matrix(${k},0,0,${k},${cam.tx - k * laidFor!.tx},${cam.ty - k * laidFor!.ty})`;
    else {
      lettersDue = false;
      letter();
      if (paused) still();
    }
  }

  // ---------- moving water ----------
  let clock = 0;
  const seepStyle = (): SeepStyle => {
    const speed = 19 * zoom() ** 0.3;
    if (!deep && open === 0) return { alpha: 0.34, speed: speed * 0.7, bright: null, share: 0.5 };
    return { alpha: steps[stepAt].id === "pour" ? 0.55 : 1, speed, bright: [SANTA_FE, ICHETUCKNEE] };
  };

  /** Little movements above ground: water going down holes, dye, the river underground, and the one gauged spring. */
  function surfaceExtras(c: CanvasRenderingContext2D) {
    c.save();
    c.lineCap = "round";
    const reach = zoom() > 1.6 ? 15 : 10;
    c.strokeStyle = C.ink;
    c.lineWidth = 1.3;
    c.globalAlpha = 0.55;
    c.beginPath();
    for (const s of sinks) {
      for (let k = 0; k < 3; k++) {
        for (let j = 0; j <= 14; j++) {
          const a = clock * -1.5 + k * 2.094 + (j / 14) * 2.6;
          const r = 6.5 + ((reach - 6.5) * j) / 14;
          const x = X(s.xy[0]) + Math.cos(a) * r;
          const y = Y(s.xy[1]) + Math.sin(a) * r;
          if (j) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
      }
    }
    c.stroke();
    const bead = (x: number, y: number, r: number, alpha: number) => {
      c.globalAlpha = alpha;
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fill();
    };
    c.fillStyle = DYE;
    for (const t of traces) {
      const [ax, ay, bx, by] = [X(t.a[0]), Y(t.a[1]), X(t.b[0]), Y(t.b[1])];
      for (let k = 0; k < 3; k++) {
        const f = (clock / (t.meanDays * 0.42) + k / 3) % 1;
        for (let j = 0; j < 5 && f > j * 0.012; j++) {
          const g = f - j * 0.012;
          bead(ax + (bx - ax) * g, ay + (by - ay) * g, 4 - j * 0.55, Math.sin(Math.PI * f) * 0.95 * (1 - j / 5));
        }
      }
    }
    c.fillStyle = mixCss(sf.shown.ground[SF.sink]);
    for (let k = 0; k < 4; k++) {
      const f = (clock * 0.13 + k / 4) % 1;
      const [x, y] = river.underground(sf, f);
      bead(x, y, 3.4, Math.sin(Math.PI * f));
    }
    c.restore();
    const fan = day().flows.Fn;
    if (fan != null) for (const s of springs) if (s.reach === "fan") drawBoil(c, X(s.xy[0]), Y(s.xy[1]), zoom() > 1.6 ? 13 : 8, s.phase, clock, fan < 0 ? C.tannin : C.spring, fan < 0);
  }

  const END_COLOR: Record<number, string> = { [SANTA_FE]: "#8ff2e2", [ICHETUCKNEE]: "#8ff2e2", [SUWANNEE]: "#a9bfca", [EDGE]: "#a9bfca", [HOLLOW]: "#f0a350" };
  function drawPour(c: CanvasRenderingContext2D, p: Pour) {
    const [x, y] = [X(p.at[0]), Y(p.at[1])];
    const reach = (1 - (1 - clamp((p.t - 0.35) / POUR_S, 0, 1)) ** 1.6) * p.longest;
    c.save();
    c.lineCap = c.lineJoin = "round";
    const track = (t: Trace, dot: number) => {
      let left = Math.min(reach, t.len);
      let q = t.pts[0];
      c.beginPath();
      c.moveTo(X(q[0]), Y(q[1]));
      for (let i = 1; i < t.pts.length && left > 0; i++) {
        const [a, b] = [t.pts[i - 1], t.pts[i]];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const f = d ? Math.min(1, left / d) : 1;
        q = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
        c.lineTo(X(q[0]), Y(q[1]));
        left -= d;
      }
      c.stroke();
      c.beginPath();
      c.arc(X(q[0]), Y(q[1]), dot, 0, 7);
      c.fill();
    };
    if (p.t > 0.35) {
      c.globalAlpha = 0.6;
      c.lineWidth = 1.5;
      p.tracks.forEach((t, i) => {
        if (i === eraAt) return;
        c.strokeStyle = c.fillStyle = END_COLOR[t.fate];
        c.setLineDash(t.fate === EDGE ? [3, 4] : []);
        track(t, 2.6);
      });
      c.setLineDash([]);
      c.globalAlpha = 1;
      const mine_ = p.tracks[eraAt];
      c.lineWidth = 6.5;
      c.strokeStyle = c.fillStyle = "rgba(4,30,43,.7)";
      track(mine_, 2.6);
      c.lineWidth = 3;
      c.strokeStyle = c.fillStyle = mine_.fate <= ICHETUCKNEE ? "#f0fffb" : END_COLOR[mine_.fate];
      track(mine_, 4.5);
    }
    c.strokeStyle = "#f0fffb";
    c.lineWidth = 2;
    for (let k = 0; k < 3; k++) {
      const a = p.t - k * 0.22;
      if (a <= 0 || a >= 1.3) continue;
      c.globalAlpha = (1 - a / 1.3) * 0.9;
      c.beginPath();
      c.arc(x, y, a * 34, 0, 7);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.translate(x, y - 2 - Math.max(0, 0.35 - Math.max(0, p.t)) * 160);
    c.fillStyle = "#f0fffb";
    c.strokeStyle = C.bg;
    c.beginPath();
    c.moveTo(0, -13);
    c.bezierCurveTo(2, -7, 7, -3, 7, 2);
    c.arc(0, 2, 7, 0, Math.PI);
    c.bezierCurveTo(-7, -3, -2, -7, 0, -13);
    c.stroke();
    c.fill();
    c.restore();
  }

  function drawMoving(dt: number) {
    const c = view.fctx;
    const { W, H } = view;
    c.setTransform(view.DPR, 0, 0, view.DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    const above = () => {
      river.run(c, dt);
      surfaceExtras(c);
    };
    if (open <= 0 || open >= 1) {
      seep.draw(c, open ? era().flowing : eras[newest].flowing, seepStyle(), dt);
      if (!open) return above();
      river.run(c, dt);
      if (pour && steps[stepAt].id === "pour") drawPour(c, pour);
      return;
    }
    // The ground opening: the surface outside the circle, the aquifer inside.
    const r = openRadius();
    c.save();
    c.beginPath();
    c.rect(0, 0, W, H);
    c.arc(...openAt, r, 0, 7);
    c.clip("evenodd");
    above();
    c.restore();
    c.save();
    c.beginPath();
    c.arc(...openAt, r, 0, 7);
    c.clip();
    seep.draw(c, era().flowing, seepStyle(), dt);
    c.restore();
    c.lineWidth = 2.5;
    c.strokeStyle = C.spring;
    c.beginPath();
    c.arc(...openAt, r, 0, 7);
    c.stroke();
  }
  const openRadius = () => open * (Math.hypot(Math.max(openAt[0], view.W - openAt[0]), Math.max(openAt[1], view.H - openAt[1])) + 10);

  /** With motion off, run the water ahead so its trails still show which way it goes. */
  function still() {
    river.project();
    river.seed();
    seep.warm(view.fctx, open ? era().flowing : eras[newest].flowing, seepStyle());
    dirty = true;
  }

  function frame(dt: number, t: number) {
    view.tick(t);
    if (river.easing) {
      river.settle(dt);
      dirty = true;
    }
    if (fadeT < 1) {
      fadeT = Math.min(1, fadeT + dt / FADE_S);
      dirty = true;
    }
    if (openT < 1) {
      openT = Math.min(1, openT + dt / OPEN_S);
      open = openFrom + (Number(deep) - openFrom) * easeInOut(openT);
      dirty = true;
      if (openT === 1) reflow();
    }
    if (pour && steps[stepAt].id === "pour" && open === 1 && pour.t < 9) {
      pour.t = paused ? 9 : pour.t + dt;
      if (paused) dirty = true;
    }
    if (dirty) {
      river.project();
      if (open < 1) drawSurface();
      if (open > 0) drawDeep();
      deepCanvas.style.visibility = open > 0 ? "visible" : "hidden";
      deepCanvas.style.clipPath = open < 1 ? `circle(${openRadius()}px at ${openAt[0]}px ${openAt[1]}px)` : "none";
    }
    if (dirty || !paused) {
      if (!paused) clock += dt;
      drawMoving(paused ? 0 : dt);
    }
    dirty = false;
    letters(t);
  }

  // ---------- taps and cards ----------
  function tap(x: number, y: number) {
    const id = steps[stepAt].id;
    const at: XY = [(x - view.cam.tx) / view.scale, (y - view.cam.ty) / view.scale];
    let near: Hit | null = null;
    let best = wide.matches ? 18 : 26;
    for (const h of hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < best) {
        best = d;
        near = h;
      }
    }
    const cell = ground.toGrid(at);
    if (deep && id === "pour") {
      if (ground.inside(cell)) pourAt(near?.sink ?? at, null);
      return;
    }
    if (deep && id === "years") {
      if (!ground.inside(cell)) return;
      spot = cell;
      renderStory(true);
      touch();
      return;
    }
    const seen = !deep && journal && showJournal ? hitSighting(journal, X, Y, x, y) : null;
    if (seen) card.show(sightingCard(seen));
    else if (near) near.show();
    else if (deep && ground.inside(cell)) {
      card.show({ title: `About ${Math.round(ground.sample(era().levels, cell))} feet`, kind: "Water level above the sea", body: `From the ${era().label === "Before development" ? "before-development" : era().label} map, read between its lines, so give or take 5 feet.` });
    } else card.hide();
  }

  function showGauge(g: Gauge) {
    const kind = `USGS gauge ${g.id}`;
    const title = g.spring || along[g.key] !== SF ? (g.spring ? g.name : g.key === "I" ? "Ichetucknee at US 27" : `Suwannee at ${g.name}`) : `Santa Fe at ${g.name}`;
    const v = shownFlows()[g.key];
    if (deep && era().flows) {
      const how = era().est.has(g.key) ? (eraAt === 0 ? "a typical May from later records. No gauge existed yet." : "scaled from the Fort White gauge for the month of this map.") : "measured, and averaged over the month of this map.";
      card.show({ title, kind, body: v == null ? "No daily record for this map's month." : `${fmtCfs(v)} cubic feet per second, ${how}` });
      return;
    }
    const d = day();
    const meta = d.id === "now" ? liveMeta.get(g.key) : undefined;
    const when = meta ? `, ${clockTime(meta.time)}` : ` on ${d.id === "now" ? snapName : d.name}`;
    let body = g.spring ? fanningNote(d.flows) : v == null ? "No recent reading at this gauge." : `${fmtCfs(v)} cubic feet per second${when}.`;
    if (g.spring && v != null) body += ` Read${meta ? ` ${clockTime(meta.time)}` : when}.`;
    if (meta?.stale) body += " This gauge hasn't reported recently, so treat it as old.";
    if (g.key === "R") body += ` ${riseNote(d.flows)}`;
    if (g.key === "F" && v != null) body = `${fortWhiteNote(d.flows)}`;
    const o = other();
    const before = o.flows[g.key];
    if (before != null) body += ` ${o.id === "dry" ? `On ${o.name}, a dry day` : o.when}, it ${o.past ? "read" : "reads"} ${fmtCfs(before).replace("-", "−")}.`;
    const spring = g.spring ? springs.find((s) => s.reach === "fan") : null;
    card.show({ title, kind, body: spring ? body + springLog(spring) : body });
  }

  const springLog = (s: Spring): string => {
    const id = journal?.nearestSpring(s.lon, s.lat)?.[0];
    return journal && id ? ` ${journalCardHtml(journal, id)}` : "";
  };

  function showSpring(s: Spring) {
    const ri = reachInfo(day().flows, springCounts)[s.reach];
    if (!ri) return;
    card.show({
      title: s.name,
      kind: "Spring with no gauge",
      body: `The ${s.reach === "ich" ? "Ichetucknee" : "Santa Fe"} gained ${fmtCfs(ri.gain)} cfs between ${ri.a} and ${ri.b}${ri.note ? `, ${ri.note}` : ""}. That's shared by ${ri.n} mapped springs and whatever seeps in between them, so nobody can say from here how much this one gives.${springLog(s)}`,
    });
  }

  // ---------- pouring ----------
  function pourAt(at: XY, demo: string | null) {
    const tracks = eras.map((e) => ground.trace(e.flowing, at));
    pour = { at, tracks, t: demo ? -0.5 : 0, longest: Math.max(0.05, ...tracks.map((t) => t.len)), demo };
    if (steps[stepAt].id === "pour") renderStory(true);
    touch();
  }

  /** How poured water does at the two sinks where real dye was used. */
  let dyeCheck: { ok: number; n: number; miles: number } | null = null;
  function checkDye() {
    if (dyeCheck) return dyeCheck;
    const misses: number[] = [];
    for (const t of traces) {
      for (const e of eras) {
        const track = ground.trace(e.flowing, t.a);
        if (track.fate <= ICHETUCKNEE) misses.push(Math.min(...track.pts.map((p) => Math.hypot(p[0] - t.b[0], p[1] - t.b[1]))) * MILES_PER_UNIT);
      }
    }
    misses.sort((a, b) => a - b);
    return (dyeCheck = { ok: misses.length, n: traces.length * eras.length, miles: misses[misses.length >> 1] ?? 0 });
  }

  // ---------- the steps ----------
  const storyWidth = () => Math.max(250, $("story").clientWidth);
  const roomy = () => innerHeight >= 800;
  const steps: Step[] = [
    { id: "river", name: "The river", view: "whole", deep: false, focus: ["Hildreth", "Worthington Springs", "Fort White", "Bell", "O'Leno", "Ichetucknee"], tell: () => riverStep(day(), springs.length) },
    { id: "rain", name: "Rain", view: "rain", deep: false, focus: ["Worthington Springs", "O'Leno"], tell: () => rainStep(now, dry) },
    { id: "hole", name: "The hole", view: "sink", deep: false, focus: ["O'Leno", "River Rise", "Santa Fe River Sink", "Hornsby Spring", "Mill Creek Sink", "Lee Sink", "High Springs"], tell: () => sinkStep(day(), traces[0].miles) },
    { id: "springs", name: "The springs", view: "springs", deep: false, focus: ["Fort White", "River Rise", "Ichetucknee", "Hildreth", "Ginnie Spring", "Poe Spring", "Ichetucknee Head Spring", "Hornsby Spring", "Blue Hole Spring"], tell: () => springsStep(day(), (springCounts.r441 ?? 0) + (springCounts.rFW ?? 0)) },
    { id: "days", name: "Two days", view: "days", deep: false, focus: ["Hildreth", "Fort White", "O'Leno", "Worthington Springs", "Ichetucknee"], tell: () => daysStep(now, dry, daysChart()) },
    { id: "end", name: "The end", view: "end", deep: false, focus: ["Bell", "Branford", "Wilcox", "Hildreth", "Fanning Springs"], tell: () => endStep(day(), other()) },
    { id: "underground", name: "Underneath", view: "aquifer", deep: true, focus: [], tell: () => underStep(era().label, eras[newest].label, eastTops[eraAt], ground.sample(era().levels, ground.toGrid(gauges.find((g) => g.key === "F")!.xy))) },
    { id: "years", name: "Ninety years", view: "aquifer", deep: true, focus: [], tell: tellYears },
    { id: "pour", name: "Pour some", view: "pour", deep: true, focus: ["Hornsby Spring", "Mill Creek Sink", "Alachua Sink", "Haile Sink"], tell: tellPour },
    { id: "unknown", name: "Not known", view: "unknown", deep: false, focus: ["Haile Sink", "Alachua Sink", "Devil's Millhopper", "Gainesville", "Alachua", "Hornsby Spring", "Mill Creek Sink", "Lee Sink"], tell: unknownStep },
  ];

  function daysChart(): string {
    const both = [dry, now].flatMap((d) => (d.model.mix ? [{ name: d.id === "now" && liveTime ? "Now" : d.name, mix: d.model.mix, river: d.model.santaFe }] : []));
    return both.length === 2 ? ribbons(both, storyWidth(), roomy() ? 74 : 58) : "";
  }

  function tellYears(): Telling {
    const at = (e: Era) => ground.sample(e.levels, spot);
    const points = eras.map((e, i) => ({ label: e.label, level: at(e), flow: e.flows?.F ?? null, estimated: i === 0 || e.est.has("F") }));
    const facts = { early: Math.max(...eastTops.slice(0, 2)), late: Math.max(...eastTops.slice(2)), level: at(era()), first: at(eras[0]), isFirst: eraAt === 0 };
    return yearsStep(facts, levels(points, eraAt, storyWidth(), roomy() ? 60 : 46));
  }

  function tellPour(): Telling {
    const fates = pour!.tracks.map((t) => t.fate);
    const count = (code: number) => fates.filter((f) => f === code).length;
    const lost = sinks.filter((s) => s.q).map((s) => ({ name: s.name, miles: Math.hypot(s.xy[0] - pour!.at[0], s.xy[1] - pour!.at[1]) * MILES_PER_UNIT })).sort((a, b) => a.miles - b.miles)[0];
    return pourStep(
      { santaFe: count(SANTA_FE) + count(ICHETUCKNEE), viaIchetucknee: count(ICHETUCKNEE), maps: eras.length, demo: pour!.demo, nearLost: lost.miles < 3 ? lost.name : null },
      tally(fates, storyWidth()),
      checkDye(),
    );
  }

  // ---------- the panel ----------
  const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1l12 7-12 7z"/></svg>';
  const STOP = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 1h4v14H2zM10 1h4v14h-4z"/></svg>';
  let playing: ReturnType<typeof setInterval> | undefined;
  const foot = $("foot");
  const timeEl = $("time");
  const story = $("story");
  const nav = new StepNav(steps.map((s) => s.name), (i) => goTo(i));

  function renderTime() {
    if (!deep) {
      const nowNote = liveTime ? liveTime.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : `saved ${snapTime.toLocaleString([], { month: "short", day: "numeric" })}`;
      const button = (id: Day["id"], label: string, note: string) => `<button type="button" data-day="${id}" aria-pressed="${id === dayId}">${label}<small>${note}</small></button>`;
      timeEl.innerHTML = `<div class="bar"><div class="days" role="group" aria-label="Day">${button("now", "Now", nowNote)}${button("dry", DRY_DAY.short, "a dry day")}</div><button id="dive" type="button">Go underground</button></div>`;
      return;
    }
    if (!document.getElementById("eraAt")) {
      timeEl.innerHTML = `<div class="bar"><button class="play" type="button" id="play"></button><output for="eraAt"><b></b><small></small></output><button id="dive" type="button">Come up</button></div><input type="range" id="eraAt" min="0" max="${newest}" step="1" aria-label="Aquifer map">`;
    }
    const slider = $("eraAt") as HTMLInputElement;
    slider.value = String(eraAt);
    slider.setAttribute("aria-valuetext", era().label);
    timeEl.querySelector("output b")!.textContent = era().label;
    timeEl.querySelector("output small")!.textContent = era().by;
    $("play").innerHTML = playing ? STOP : PLAY;
    $("play").setAttribute("aria-label", playing ? "Stop" : "Play the maps in order");
  }

  function renderStory(keepPlace = false) {
    const top = story.scrollTop;
    story.innerHTML = tellingHtml(steps[stepAt].tell());
    // The gauge strip sits under the map on a wide screen, and in the first step's scroll on a phone.
    if (wide.matches) $("wrap").append(foot);
    else if (steps[stepAt].id === "river") story.append(foot);
    else foot.remove();
    story.scrollTop = keepPlace ? top : 0;
  }

  function renderLegend() {
    const swatch = (color: string, text: string) => `<span><i style="background:${color}"></i>${text}</span>`;
    const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${water(t).map(Math.round).join()})`).join();
    $("legend").innerHTML =
      steps[stepAt].id === "pour" ? swatch(`linear-gradient(90deg,${waterCss(0.1)},${waterCss(0.8)});width:44px`, "brighter: more maps say Santa Fe")
      : deep ? `<span>10 ft<i class="ramp" style="background:linear-gradient(90deg,${stops})"></i>90 ft</span>${swatch("#d8fff6;height:3px", "heading for the Santa Fe")}`
      : swatch(mixCss(0), "off the land") + swatch(mixCss(1), "out of the ground") + swatch(C.slate, "can't tell");
  }

  function renderStrip() {
    const el = foot.querySelector("#profile")!;
    el.replaceChildren();
    const button = (cls: string, html: string, onClick: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.innerHTML = html;
      b.addEventListener("click", () => {
        if (deep) goTo(surfaceStep);
        onClick();
      });
      el.appendChild(b);
    };
    const d = day();
    for (const g of gauges) {
      if (g.spring) continue;
      const stale = d.id === "now" && liveMeta.get(g.key)?.stale;
      button(`gauge${stale ? " stale" : ""}`, `<div class="v">${fmtCfs(d.flows[g.key])}</div><div class="n">${g.name}</div>`, () => {
        view.flyTo(g.xy, river.homeScale * (along[g.key] === SUW ? 1.6 : 3));
        showGauge(g);
      });
      // The river vanishes between O'Leno and River Rise.
      if (g.key === "O") {
        button("gauge under", `<div class="v">underground</div><div class="n">River Sink to Rise</div>`, () => {
          view.flyTo(SF.pts[(SF.sink + SF.rise) >> 1], river.homeScale * 4);
          card.show({ title: "River Sink to River Rise", kind: "Underground reach", body: UNDERGROUND_TEXT });
        });
      }
    }
  }

  let liveState: "checking" | "live" | "saved" = "checking";
  const snapLabel = snapTime.toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const readingsNote = () =>
    liveState === "live" ? `Live USGS readings, updated ${clockTime(liveTime!)}.`
    : liveState === "checking" ? `USGS readings from ${snapLabel}. Checking for live readings…`
    : `USGS readings from ${snapLabel}. Live readings didn't load, so “Now” is a saved snapshot.`;
  function renderStatus() {
    foot.querySelector("#status")!.textContent = `${dayId === "now" ? readingsNote() : `USGS readings from about 9 PM on ${DRY_DAY.name}, 2026.`} Cubic feet per second (cfs).`;
  }

  function describe() {
    const mix = day().model.mix;
    view.stage.setAttribute(
      "aria-label",
      deep ? `Map of the aquifer, ${era().label}. Water stands highest in the east and flows down toward the rivers.`
      : `Map of the Santa Fe River, its springs, and the Suwannee.${mix ? ` About ${Math.round(mix.share * 100)}% of the river near its mouth is groundwater.` : ""} Every reading is in the table under How we know.`,
    );
  }

  // ---------- moving between steps, days, and maps ----------
  function remember() {
    const tokens = [dayId === "dry" ? DRY_DAY.id : "", stepAt ? steps[stepAt].id : ""].filter(Boolean);
    history.replaceState(null, "", tokens.length ? `#${tokens.join(",")}` : location.pathname + location.search);
  }

  function goTo(i: number, { instant = false, keepView = false } = {}) {
    stepAt = clamp(i, 0, steps.length - 1);
    const step = steps[stepAt];
    if (!step.deep) surfaceStep = stepAt;
    stopPlay();
    card.hide();
    if (step.id === "years") spot = hill;
    if (step.id === "pour" && !pour) pourAt(traces[0].a, traces[0].from);
    if (step.deep !== deep || instant) {
      deep = step.deep;
      openFrom = open;
      const [x, y] = [X(riverSink.xy[0]), Y(riverSink.xy[1])];
      openAt = x > 0 && y > 0 && x < view.W && y < view.H ? [x, y] : [view.W / 2, view.H / 2];
      openT = instant || paused ? 1 : 0;
      if (openT === 1) {
        open = Number(deep);
        reflow(instant);
      } else if (!deep) reflow();
      if (deep && !agreement) prepareAgreement();
    }
    renderTime();
    renderLegend();
    renderStory();
    nav.render(stepAt);
    describe();
    if (!keepView) view.fit(VIEWS[step.view], !instant && !paused);
    if (!instant) remember();
    touch();
  }

  function setDay(id: Day["id"]) {
    dayId = id;
    card.hide();
    refresh();
    remember();
  }

  /** Redraw everything that shows a day's readings. */
  function refresh() {
    reflow();
    renderTime();
    renderStory(true);
    renderStrip();
    renderStatus();
    describe();
    if (paused) still();
  }

  function setEra(i: number) {
    if (i === eraAt) return;
    card.hide();
    fadeFrom = eraAt;
    fadeT = paused ? 1 : 0;
    eraAt = i;
    reflow();
    renderTime();
    renderStory(true);
    describe();
    if (paused) still();
  }

  function stopPlay() {
    clearInterval(playing);
    if (playing === undefined) return;
    playing = undefined;
    if (document.getElementById("play")) renderTime();
  }
  function togglePlay() {
    if (playing !== undefined) return stopPlay();
    if (eraAt === newest) setEra(0);
    playing = setInterval(() => (eraAt < newest ? setEra(eraAt + 1) : stopPlay()), PLAY_MS);
    renderTime();
  }

  timeEl.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("button");
    if (!b) return;
    if (b.dataset.day) {
      setDay(b.dataset.day as Day["id"]);
      timeEl.querySelector<HTMLElement>(`[data-day="${dayId}"]`)?.focus({ preventScroll: true });
    } else if (b.id === "play") togglePlay();
    else if (b.id === "dive") {
      goTo(deep ? surfaceStep : steps.findIndex((s) => s.deep));
      $("dive").focus({ preventScroll: true });
    }
  });
  timeEl.addEventListener("input", (e) => {
    stopPlay();
    setEra(Number((e.target as HTMLInputElement).value));
  });

  const notes = $("notes") as HTMLDialogElement;
  function openNotes() {
    notes.querySelector(".in")!.innerHTML = notesHtml({
      days: [now, dry],
      gauges: gauges.map((g) => ({ key: g.key, name: along[g.key] === SUW && !g.spring ? `Suwannee at ${g.name}` : g.name })),
      check: checkDye(),
      newest: eras[newest].label,
      readings: `“Now” is ${liveTime ? `the latest reading from each gauge, up to ${clockTime(liveTime)}` : `a saved reading from ${snapLabel}`}.`,
    });
    notes.showModal();
    notes.scrollTop = 0;
    $("notesX").addEventListener("click", () => notes.close());
  }
  $("bNotes").addEventListener("click", openNotes);
  story.addEventListener("click", (e) => {
    if ((e.target as Element).closest("#more")) openNotes();
  });

  const bPause = $("bPause");
  function setPaused(p: boolean) {
    paused = p;
    bPause.textContent = p ? "Play" : "Pause";
    bPause.setAttribute("aria-label", p ? "Play the moving water" : "Pause the moving water");
    touch();
  }
  bPause.addEventListener("click", () => setPaused(!paused));

  function readHash() {
    const tokens = decodeURIComponent(location.hash.slice(1)).split(",");
    dayId = tokens.includes(DRY_DAY.id) ? "dry" : "now";
    return Math.max(0, steps.findIndex((s) => tokens.includes(s.id)));
  }
  addEventListener("hashchange", () => {
    goTo(readHash());
    refresh();
  });

  // ---------- live readings ----------
  async function tryLive() {
    const signed = new Set(gauges.filter((g) => g.signed).map((g) => g.id));
    const readings = await fetchLatest(gauges.map((g) => g.id), signed);
    let latest: Date | null = null;
    for (const g of gauges) {
      const r = readings.get(g.id);
      if (!r) continue;
      current[g.key] = r.cfs;
      liveMeta.set(g.key, { time: r.time, stale: Date.now() - r.time.getTime() > STALE_MS });
      if (!latest || r.time > latest) latest = r.time;
    }
    if (!latest) throw new Error("USGS returned no readings");
    liveTime = latest;
    liveState = "live";
    now = asNow();
    refresh();
  }

  // ---------- boot ----------
  function resize() {
    view.resize();
    for (const cv of [names, deepCanvas]) {
      cv.width = view.base.width;
      cv.height = view.base.height;
    }
    river.phone = !wide.matches;
    view.fit(VIEWS.whole);
    river.homeScale = view.scale;
    view.fit(VIEWS[steps[stepAt].view]);
    seep = new SeepLayer(ground, view, wide.matches ? 1500 : 760);
    seep.seed();
    river.project();
    river.seed();
    laidFor = null;
  }
  setPaused(view.reduceMotion);
  renderStrip();
  renderStatus();
  const first = readHash();
  // Lay the page out before measuring the map: the panel, the legend, and the header take their room first.
  goTo(first, { instant: true });
  resize();
  renderStory();
  if (paused) still();
  startLoop(frame);
  let width = innerWidth;
  let height = innerHeight;
  addEventListener("resize", () => {
    if (innerWidth === width && innerHeight === height) return;
    [width, height] = [innerWidth, innerHeight];
    renderStory(true);
    resize();
  });

  void loadJournalOverlay().then((o) => {
    if (!o) return;
    journal = o;
    journalSprings = springs.flatMap((s) => {
      const hit = o.nearestSpring(s.lon, s.lat);
      return hit ? [{ xy: s.xy, id: hit[0] }] : [];
    });
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = "Journal<span> marks</span>";
    b.setAttribute("aria-label", "Journal marks");
    b.setAttribute("aria-pressed", "true");
    b.addEventListener("click", () => {
      showJournal = !showJournal;
      b.setAttribute("aria-pressed", String(showJournal));
      touch();
    });
    bPause.after(b);
    touch();
  });
  tryLive().catch((err) => {
    console.warn("Live USGS readings unavailable; using snapshot.", err);
    liveState = "saved";
    renderStatus();
  });
}

main().catch(showLoadError);
