// "How we know": what the marks mean, how every number was worked out, and the sources.

import { fmtCfs } from "../shared/live";
import type { Day } from "./story";

const MARKS: [svg: string, html: string][] = [
  ['<circle cx="22" cy="12" r="5" fill="var(--ink)"/>', "<b>Measured.</b> Bold numbers and filled dots."],
  ['<circle cx="22" cy="12" r="5" fill="none" stroke="var(--ink)" stroke-width="2.2"/>', "<b>Estimated.</b> Hollow dots, and numbers that say “about” or sit on a dotted line."],
  ['<path d="M2 12h40" stroke="var(--tannin)" stroke-width="1.8" stroke-dasharray="5 4.5"/>', "<b>River with no gauge.</b> Thin, dashed, and still."],
  ['<path d="M5 12h36" stroke="var(--ink)" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="0.1 6"/>', "<b>Underground route.</b> Both ends are known. The path between is a sketch."],
  ['<circle cx="22" cy="12" r="4.2" fill="none" stroke="var(--spring)" stroke-width="2"/>', "<b>Spring with no gauge.</b> Where it is, not what it gives."],
];

export interface NotesFacts {
  days: Day[];
  gauges: { key: keyof Day["flows"]; name: string }[];
  /** How poured water does against the 2005 dye: tracks reaching the Santa Fe, tracks tried, and the middle miss in miles. */
  check: { ok: number; n: number; miles: number };
  newest: string;
  readings: string;
}

export function notesHtml({ days, gauges, check, newest, readings }: NotesFacts): string {
  const cell = (n: number | null) => (n == null ? "none" : fmtCfs(n).replace("-", "−"));
  return `<div class="top"><h2 id="notesTitle">How we know</h2><button type="button" class="plain" id="notesX">Close</button></div>
<h3>Reading the page</h3>
<ul class="marks">${MARKS.map(([svg, t]) => `<li><svg viewBox="0 0 44 24" aria-hidden="true">${svg}</svg><span>${t}</span></li>`).join("")}</ul>
<h3>Amber and bright water</h3>
<p>Water at the O'Leno gauge, and anything gained above the River Sink, counts as rain off the land. Anything gained after that counts as groundwater, and so does the whole Ichetucknee. Where the river shrinks between gauges, both shrink together. Between gauges the change is spread evenly.</p>
<p>It's a fair rule, not a perfect one. Some groundwater gets in above the sink, and in a flood some runoff gets in below it. Gauges in high water can be off by several percent, and 5 percent of 3,000 is 150. Trust the big picture and hold the exact split loosely.</p>
<h3>Width and speed</h3>
<p>A river's width grows with the square root of its flow. How fast the water moves is for show, not to scale. The dye dots do keep pace with each other: the slower one took longer.</p>
<h3>The aquifer maps</h3>
<p>The blue under everything is the Upper Floridan aquifer: dark where its water stands low, pale where it stands high. On the surface it's the newest map, ${newest}. Past the edge of the maps the blue is only a tint, because the data stops there.</p>
<p>Maps before 2012 were drawn by USGS and later ones by the Florida Geological Survey, from different wells and methods, at 10-foot steps. Compare the broad shape between years. A few feet of difference is within the noise. For drawing, the levels are smoothed slightly.</p>
<p>“Before development” is a reconstruction. No gauges existed then, so its flows are a typical May: the median of every May on record. Flows on the other maps are the average for the map's month. Hollow dots and bars are scaled from the Fort White gauge. The newest map has no matching flows here, so the rivers over it show the day you picked.</p>
<h3>Pouring water</h3>
<p>The tool walks downhill on each map from where you tap, until it meets the lower Santa Fe, the Ichetucknee, the Suwannee, or the edge. Hollows shallower than one 10-foot step are filled in first, because they're more likely drawing noise than real pits. Above River Rise it passes under the river.</p>
<p>We tried it on the two sinks where dye was used in 2005. ${check.ok} of ${check.n} tracks reach the Santa Fe, and half of those pass within ${check.miles.toFixed(1)} miles of Hornsby Spring, where the dye came up. That's a good sign, and it's only two sinks. The maps also slope from Alachua Sink and Haile Sink toward the Santa Fe, but no dye trace here has tested either one, so the page leaves them open.</p>
<h3>Every reading</h3>
<p>${readings} Cubic feet per second (cfs). One cubic foot is about 7.5 gallons, and an Olympic pool is about 88,000 cubic feet. Below zero, the Suwannee is pushing back into the spring. Readings are provisional.</p>
<div class="scroll"><table><thead><tr><th>Gauge</th>${days.map((d) => `<th>${d.id === "now" ? "Now" : d.name}</th>`).join("")}</tr></thead>
<tbody>${gauges.map((g) => `<tr><th scope="row">${g.name}</th>${days.map((d) => `<td>${cell(d.flows[g.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
<h3>Sources</h3>
<ul>
<li>River flow: USGS. Rivers and lakes: USGS's National Hydrography Dataset. Springs and sinks: the Florida Department of Environmental Protection and the Florida Geological Survey.</li>
<li>The dye: Karst Environmental Services, Mill Creek and Lee Sinks Dye Trace, for Alachua County, 2005.</li>
<li>Nine north-central Florida springs stopped for a time in 2026, and Poe Spring was a trickle: <a href="https://www.wusf.org/environment/2026-09-27/drought-dried-springs-already-suffered-from-low-flow-scientists-say">WUFT News, September 2026</a>.</li>
<li>The Ichetucknee lost an estimated 23 percent of its flow from 1900 to 2009, tied to pumping to the east: <a href="https://pubs.usgs.gov/publication/70156407">USGS</a>.</li>
</ul>`;
}
