// Naming a spot at sea by the nearest place on shore, and the map's own labels.

import { type LonLat, milesBetween } from "./currents";

/** [name, lon, lat] */
type Place = [string, number, number];

const PLACES: Place[] = [
  ["Crystal River", -82.65, 28.9],
  ["Cedar Key", -83.05, 29.14],
  ["the mouth of the Suwannee", -83.17, 29.29],
  ["St. Marks", -84.18, 30.07],
  ["Apalachicola", -85, 29.7],
  ["Panama City", -85.74, 30.13],
  ["Destin", -86.5, 30.39],
  ["Pensacola", -87.25, 30.35],
  ["Mobile Bay, Alabama", -88, 30.45],
  ["Biloxi, Mississippi", -88.9, 30.38],
  ["Louisiana", -90, 29.6],
  ["Tampa Bay", -82.6, 27.75],
  ["Clearwater", -82.85, 27.97],
  ["Sarasota", -82.6, 27.3],
  ["Fort Myers", -82.05, 26.5],
  ["Naples", -81.82, 26.14],
  ["the Ten Thousand Islands", -81.5, 25.8],
  ["the Everglades coast", -81.2, 25.3],
  ["Key West", -81.8, 24.55],
  ["Marathon in the Keys", -81.05, 24.7],
  ["Key Largo", -80.35, 25.1],
  ["Miami", -80.12, 25.77],
  ["Fort Lauderdale", -80.08, 26.12],
  ["Palm Beach", -80.02, 26.7],
  ["Jupiter", -80.05, 26.94],
  ["Stuart", -80.15, 27.2],
  ["Fort Pierce", -80.27, 27.47],
  ["Sebastian", -80.44, 27.86],
  ["Melbourne", -80.55, 28.1],
  ["Cape Canaveral", -80.5, 28.46],
  ["Daytona Beach", -80.98, 29.2],
  ["St. Augustine", -81.27, 29.88],
  ["Jacksonville", -81.38, 30.38],
  ["Cumberland Island, Georgia", -81.4, 30.85],
  ["Brunswick, Georgia", -81.4, 31.13],
  ["Savannah, Georgia", -80.85, 31.95],
  ["Hilton Head, South Carolina", -80.7, 32.15],
  ["Charleston, South Carolina", -79.85, 32.75],
  ["Myrtle Beach, South Carolina", -78.9, 33.65],
  ["Wilmington, North Carolina", -77.85, 34],
  ["Cape Lookout, North Carolina", -76.5, 34.6],
  ["Cape Hatteras, North Carolina", -75.5, 35.25],
  ["Virginia Beach", -75.95, 36.85],
  ["Chesapeake Bay", -76.2, 37.9],
  ["Ocean City, Maryland", -75.05, 38.33],
  ["Delaware Bay", -75.1, 39],
  ["Atlantic City, New Jersey", -74.4, 39.35],
  ["New York City", -73.9, 40.5],
  ["Long Island, New York", -72.6, 40.75],
  ["Cape Cod", -69.95, 41.8],
  ["Boston", -70.8, 42.35],
  ["the coast of Maine", -69.8, 43.7],
  ["the southern tip of Nova Scotia", -65.6, 43.45],
  ["Halifax, Nova Scotia", -63.5, 44.55],
  ["Cape Breton, Nova Scotia", -59.8, 46.2],
  ["Prince Edward Island, Canada", -62.6, 46.45],
  ["the Magdalen Islands, Canada", -61.75, 47.45],
  ["Newfoundland, Canada", -59.3, 47.7],
  ["St. John’s, Newfoundland", -52.7, 47.57],
  ["Anticosti Island, Canada", -62.2, 49.2],
  ["Sable Island, Canada", -59.9, 43.95],
  ["Bimini in the Bahamas", -79.27, 25.73],
  ["Grand Bahama", -78.5, 26.6],
  ["Nassau in the Bahamas", -77.35, 25.06],
  ["Abaco in the Bahamas", -77.05, 26.5],
  ["Eleuthera in the Bahamas", -76.15, 25.1],
  ["Andros in the Bahamas", -78, 24.4],
  ["Exuma in the Bahamas", -75.9, 23.6],
  ["Havana, Cuba", -82.4, 23.15],
  ["the north coast of Cuba", -79.6, 22.7],
  ["Cancun, Mexico", -86.75, 21.2],
  ["Yucatan, Mexico", -89, 21.4],
  ["Texas", -95.8, 28.5],
  ["Bermuda", -64.8, 32.3],
  ["the Dry Tortugas", -82.9, 24.63],
];

const COMPASS = ["east", "northeast", "north", "northwest", "west", "southwest", "south", "southeast"];

/** "near Key West", or "120 miles east of Jacksonville". */
export function nearestPlace([lon, lat]: LonLat): string {
  let best = PLACES[0];
  let miles = Infinity;
  for (const p of PLACES) {
    const d = milesBetween([lon, lat], [p[1], p[2]]);
    if (d < miles) [best, miles] = [p, d];
  }
  if (miles < 28) return `near ${best[0]}`;
  const angle = (Math.atan2(lat - best[2], (lon - best[1]) * Math.cos((lat * Math.PI) / 180)) * 180) / Math.PI;
  const way = COMPASS[Math.round(((angle + 360) % 360) / 45) % 8];
  const round = miles > 60 ? 10 : 5;
  return `${Math.round(miles / round) * round} miles ${way} of ${best[0]}`;
}

/** Cities labeled on the map: Florida's first, then along the sharks' way north. */
export const CITIES: Place[] = [
  ["Miami", -80.25, 25.77], ["Tampa", -82.35, 27.95], ["Jacksonville", -81.7, 30.33], ["Orlando", -81.38, 28.54],
  ["Tallahassee", -84.28, 30.44], ["Pensacola", -87.2, 30.48], ["Gainesville", -82.33, 29.65], ["Havana", -82.35, 23.08],
  ["Nassau", -77.4, 25.03], ["Savannah", -81.15, 32.07], ["Charleston", -80, 32.82], ["New York", -73.98, 40.75],
  ["Cape Hatteras", -75.7, 35.35], ["Cape Cod", -70.1, 41.72], ["Halifax", -63.6, 44.65], ["Boston", -71.1, 42.36],
];

/** Waters and islands, in italics; `land` is drawn darker. */
export const REGIONS: { name: string; at: LonLat; land?: boolean }[] = [
  { name: "the Gulf", at: [-85.7, 27] },
  { name: "the Atlantic", at: [-77.4, 29.4] },
  { name: "Cuba", at: [-79.6, 22.35], land: true },
  { name: "Bahamas", at: [-76.2, 24.15] },
  { name: "Gulf of St. Lawrence", at: [-62.2, 48.3] },
  { name: "Nova Scotia", at: [-63, 45.15], land: true },
];
