// The ocean page's longer copy: where the live trackers are, how the page knows what it
// shows, and whose work it is.
//
// OCEARCH and the Sea Turtle Conservancy don't allow copying their tracks, so those are
// links. The rescued turtles' tracks are CC BY-NC: this site is noncommercial, and a
// commercial copy would have to drop them.

import type { AnimalTrack } from "../shared/types";

const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
const card = (href: string, title: string, text: string) => `<a class="go" href="${href}" target="_blank" rel="noopener">${title}<small>${text}</small></a>`;

/** How each tag works, for an animal's card. */
export const TAG_TEXT: Record<AnimalTrack["how"], string> = {
  gps: "A floating GPS tag kept track of it.",
  sat: "Its tag talked to a satellite.",
  light: "Its tag worked out where it was from sunrise, sunset, and the warmth of the water, so any one spot could be off by 100 miles.",
  ping: "Listening posts on the sea floor heard its tag as it swam by. Between them, we drew the shortest swim.",
};

export const LIVE_HTML =
  "<p>These animals are wearing tags, or swimming past a camera, right now. Each link opens the people who look after them.</p>" +
  card("https://www.ocearch.org/tracker/", "Sharks: OCEARCH tracker", "White sharks with names, and where each one last came up. Many head for Florida in winter.") +
  card("https://savethemanatee.org/manatees/webcams/", "Manatees: live underwater cameras", "Save the Manatee Club. Winter is the time: they crowd into the warm springs when it’s cold.") +
  card("https://conserveturtles.org/find-my-turtle/", "Sea turtles: Sea Turtle Conservancy", "Follow sea turtles wearing satellite tags.") +
  card("https://www.manateerescue.org/", "Rescued manatees", "Manatees that were nursed back to health and set free, and how they’re doing.") +
  "<p>Why aren’t they on our map? That tracking belongs to the groups who do the work, so we send you to them.</p>";

export const howWeKnowHtml = (stations: number, tidesEnd: string, currentsDay: string): string => `
<h3>Tides</h3>
<p>High and low tide times are NOAA’s predictions for ${stations} places, through ${tidesEnd}. Bathtub Beach uses Seminole Shores, the nearest one. Between a high and a low, the page draws a smooth curve. Heights are above the average of each day’s lowest tide. The glow along the shore blends the three nearest ocean places, so read the dots for real numbers. Don’t use this page to steer a boat.</p>
<h3>Currents</h3>
<p>Satellites measure the height of the sea. Water flows around its hills and valleys, so scientists can work out the currents from the shape. That comes from NOAA’s Atlantic lab in Miami. The map is from ${currentsDay}, the newest this page has. It misses currents made by wind and tide, and it can’t see close to shore. The moving streaks run much faster than the real water so you can see them.</p>
<h3>Bottles</h3>
<p>A bottle drifts in real time. Each time you open the page, it moves on by however long you were away, along the newest currents. Close to shore, where the satellites can’t see, it borrows the nearest current. A real bottle would feel the wind too, so this is a good story more than a forecast.</p>
<p>“See where it might go” lets one day’s currents run for up to 180 days. The real sea changes every day: think of it as a fair guess for the first week or two, and a story after that.</p>
<p>Your notes stay in this browser. Nobody else can read them, and clearing the browser’s data clears them. Safari also clears a site you haven’t opened in seven days of using it.</p>
<h3>Sharks and other animals</h3>
<p>Every animal here is real. We took the best year of each one’s tag and lined it up with the calendar. So the date is true but the years are mixed: these animals never all swam together. A faded animal hadn’t been heard from in more than three days. All 31 great whites in Canada’s files are here, and most were tagged up there. Not every one came to Florida, and two swam past the edge of our map. Great white tags can’t see a map: they record sunrise, sunset, and water temperature, and scientists work out the place from that, so a spot can be off by 100 miles. A dotted line is our guess at its path.</p>
<ul>
<li>Great white sharks: W. Joyce and H. Bowlby, ${link("https://open.canada.ca/data/en/dataset/d6944567-65f1-429d-8055-1102354967aa", "Fisheries and Oceans Canada")}. Contains information licensed under the ${link("https://open.canada.ca/en/open-government-licence-canada", "Open Government Licence – Canada")}.</li>
<li>Bull and blacktip sharks: M. Ogburn, Smithsonian Environmental Research Center. Spinner shark: R. Aguilar. Cownose rays: Smithsonian Environmental Research Center. Shared through the Ocean Tracking Network and ${link("https://obis.org", "OBIS")}, CC BY 4.0.</li>
<li>Manatees: Slone, Butler, and Reid, U.S. Geological Survey, ${link("https://doi.org/10.5066/P98C25SK", "2023")}, and its companion Crystal River release. Public domain.</li>
<li>Manta rays: Herman, Levenson, Hoopes, Hansen, and Dove, Georgia Aquarium and the Bureau of Ocean Energy Management. CC BY 4.0.</li>
<li>Rescued turtles: N. Robinson, 2020, ${link("https://doi.org/10.82144/4517674b", "OBIS-SEAMAP")}. CC BY-NC 4.0, for noncommercial use.</li>
<li>Blue marlin: Block Lab, Stanford, through the U.S. ${link("https://atn.ioos.us", "Animal Telemetry Network")}.</li>
</ul>
<p>We turned the tracks into one spot a day, dropped impossible jumps, and bent guessed paths around land. Great white spots wobble from day to day, so their miles follow a smoothed path. If one looks like it’s on land, it may be a manatee up a river or spring too small to draw here, or a tag that missed by a few miles.</p>
<h3>Coastline</h3>
<p>U.S. Census Bureau and Natural Earth, public domain. From Brevard to Palm Beach County we drew in the rivers and lagoons too.</p>`;
