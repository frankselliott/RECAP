/**
 * Pulls the concrete things a story is about (equipment, place, time of day) out of the
 * commissioner's own words, so the template brief can ask for them by name.
 *
 * It only finds words that are already in the request, and returns them as written
 * (lower-cased). It never adds a fact: if nothing matches, the brief stays generic.
 */

const EQUIPMENT = [
  "battery storage", "home battery", "community battery", "big battery", "battery", "batteries",
  "solar panels", "solar panel", "solar array", "solar farm", "rooftop solar", "solar pv", "pv system", "solar",
  "inverter", "inverters", "heat pump", "heat pumps", "ev charger", "ev chargers", "charging station", "charger", "chargers",
  "electric vehicle", "electric vehicles", "electric truck", "electric trucks", "electric bus", "electric buses", "e-bike", "forklift",
  "wind turbine", "wind turbines", "wind farm", "turbine", "turbines", "microgrid", "mini-grid", "mini grid",
  "generator", "diesel generator", "biogas digester", "biogas", "hydrogen electrolyser", "electrolyser", "hydro",
  "solar pump", "water pump", "irrigation pump", "pump", "pumps", "cool room", "coolroom", "cold room", "cold store", "cold storage",
  "freezer", "freezers", "fridge", "fridges", "refrigeration", "air conditioning", "chiller", "boiler", "kiln", "oven", "ovens",
  "smart meter", "meter", "meters", "switchboard", "control panel", "monitoring app", "led lighting", "lighting",
  "insulation", "power line", "transmission line", "substation", "grid connection",
];

const PLACES = [
  "winery", "vineyard", "brewery", "distillery", "dairy farm", "dairy", "farm", "orchard", "piggery", "greenhouse",
  "factory", "workshop", "warehouse", "mill", "rice mill", "bakery", "restaurant", "cafe", "café", "hotel", "resort", "shop", "store",
  "supermarket", "market", "food line", "processing plant", "plant", "mine", "port", "school", "hospital", "clinic", "council",
  "village", "island", "community hall", "office", "data centre", "depot", "fleet", "hostel", "office building", "apartment block",
];

const TIMES = [
  "evening peak", "morning peak", "peak pricing", "peak demand", "peak hours", "peak", "evening", "night", "overnight",
  "sunset", "sunrise", "morning", "afternoon", "heatwave", "summer", "winter", "harvest", "vintage", "blackout", "outage",
];

function find(text: string, terms: string[], limit: number): string[] {
  const lower = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ")} `;
  const hits: { term: string; at: number }[] = [];
  // Longest terms first, so "evening peak" wins over "evening" and "cool room" is one subject.
  for (const term of [...terms].sort((a, b) => b.length - a.length)) {
    const at = lower.indexOf(` ${term} `);
    if (at < 0) continue;
    if (hits.some((h) => h.term.includes(term) || (at >= h.at && at < h.at + h.term.length + 1))) continue;
    hits.push({ term, at });
  }
  return hits.sort((a, b) => a.at - b.at).slice(0, limit).map((h) => h.term);
}

export interface StorySubjects { equipment: string[]; place?: string; time?: string }

export function storySubjects(text: string): StorySubjects {
  const place = find(text, PLACES, 1)[0];
  const time = find(text, TIMES, 1)[0];
  return { equipment: find(text, EQUIPMENT, 3), ...(place && { place }), ...(time && { time }) };
}

/** "a", "b and c" */
export const listOf = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
export const the = (xs: string[]) => listOf(xs.map((x) => `the ${x}`));
