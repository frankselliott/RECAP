/**
 * What Story Studio already knows about each organisation before anyone types a word.
 *
 * Every fact here is public and carries its source. Nothing is invented: where a source
 * gave no figure, there is no figure. Organisations are real partners named in RECAP's own
 * Clean Energy Deal Hub. They have not reviewed or endorsed this concept, so the app shows
 * no logos or brand colours for them and labels every story made from this file illustrative.
 * Best guesses offered as answers are marked as guesses and must be confirmed by a person.
 */
import type { ShotTypeId } from "./shots.js";

export interface Sourced {
  text: string;
  source: { label: string; url: string };
}

export interface ProductShot {
  shotType: ShotTypeId;
  whatToFilm: string;
  why: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  /** One line on what picking this adds to the story. */
  adds: string;
  description: Sourced;
  /** Pre-selected when the organisation is picked. */
  likely: boolean;
  shots: ProductShot[];
  /** A best-guess one-line story for this product, to be confirmed. */
  storyGuess: string;
  /** A best-guess filming location, to be confirmed. */
  placeGuess: string;
}

export interface OrganisationProfile {
  key: string;
  name: string;
  formerly?: string;
  country: string;
  website: string;
  oneLine: string;
  /** Short "we already know" chips shown on the organisation card. */
  knownChips: string[];
  facts: Sourced[];
  /** The deal that connects this organisation to RECAP's work. */
  recapLink: Sourced;
  /** Country and market context for the story. */
  context: { heading: string; facts: Sourced[] };
  /** People named in public sources with their public roles. */
  people: Array<{ name: string; role: string; source: { label: string; url: string } }>;
  audienceGuess: string;
  outcomeGuess: string;
  products: Product[];
}

const DEAL_HUB = { label: "RECAP Clean Energy Deal Hub", url: "https://clean-energy-deal-hub.vercel.app" };
const SCE_SITE = { label: "smartcommercialenergy.com.au", url: "https://www.smartcommercialenergy.com.au" };
const PV_NAURU = { label: "pv magazine Australia, 8 May 2026", url: "https://www.pv-magazine-australia.com/2026/05/08/smart-commercial-energy-plans-18-mw-solar-40-mwh-battery-solution-for-nauru/" };
const AAP_NAURU = { label: "AAP, 8 May 2026", url: "https://australian.museum/aap/pacific-island-nation-charts-path-to-diesel-freedom/" };
const PIT_NAURU = { label: "Pacific Island Times", url: "https://www.pacificislandtimes.com/post/nauru-flips-the-switch-on-new-6mw-solar-plant" };
const ECM_SITE = { label: "ecmarine.au", url: "https://ecmarine.au/" };
const CMFRI = { label: "CMFRI Marine Fisheries Census", url: "https://www.cmfri.org.in/marine-fisheries-census" };
const TN_2016 = { label: "Marine Fisheries Census 2016: Tamil Nadu", url: "https://ruralindiaonline.org/mr/library/resource/marine-fisheries-census-2016-tamil-nadu/" };

export const ORGANISATIONS: OrganisationProfile[] = [
  {
    key: "smart-commercial-energy",
    name: "Smart Commercial Energy",
    formerly: "Smart Commercial Solar",
    country: "Australia",
    website: "https://www.smartcommercialenergy.com.au",
    oneLine: "Commercial solar, batteries and power purchase agreements, working across every Australian state and territory.",
    knownChips: ["Founded 2012", "200 MW installed", "1,200 assets managed", "Nauru 18 MW solar + 40 MWh battery"],
    facts: [
      { text: "Founded in 2012 by Huon Hoogesteger.", source: SCE_SITE },
      { text: "Reports 200 MW of capacity installed and 1,200 assets under management.", source: SCE_SITE },
      { text: "Projects listed on its site include a 16.1 MW rollout across 100+ Bunnings sites and 6.3 MW across three Carlton & United Breweries sites under a 20-year PPA.", source: SCE_SITE },
      { text: "Offers solar finance and power purchase agreements, so customers can pay for power rather than equipment.", source: SCE_SITE },
    ],
    recapLink: {
      text: "Nauru Renewable Energy Transition: an MOU with Nauru Utilities Corporation, signed 7 May 2026 at the Smart Energy Conference in Sydney, for 18 MW of solar and a 40 MWh battery under a power purchase agreement, with no upfront capital from Nauru and an option for Nauru to own the system.",
      source: DEAL_HUB,
    },
    context: {
      heading: "Nauru",
      facts: [
        { text: "A 21 sq km island nation about 3,300 km north-east of Brisbane, 42 km south of the equator.", source: PV_NAURU },
        { text: "Uses about 40 GWh of electricity a year, with a standing load around 2 MW and a 4.5 MW peak.", source: PV_NAURU },
        { text: "Burns an estimated 7 to 8 million litres of imported diesel a year for power.", source: PV_NAURU },
        { text: "About 13,000 people; the new system is expected to bring Nauru close to 100% renewable power.", source: AAP_NAURU },
        { text: "A separate 6 MW solar plant was reported commissioned in December 2025.", source: PIT_NAURU },
      ],
    },
    people: [
      { name: "Huon Hoogesteger", role: "Managing Director and CEO, Smart Commercial Energy", source: PV_NAURU },
      { name: "Anthony Dimapilis", role: "CEO, Nauru Utilities Corporation", source: PV_NAURU },
    ],
    audienceGuess: "Pacific governments, utilities and investors weighing how to replace diesel power",
    outcomeGuess: "See that a whole country can move off diesel without upfront capital, and ask how a PPA could work for them",
    products: [
      {
        id: "battery-storage",
        name: "Battery Storage",
        category: "Storage",
        adds: "The 40 MWh battery is what lets solar run Nauru after dark.",
        description: { text: "Battery storage systems, including the 40 MWh battery planned for Nauru.", source: PV_NAURU },
        likely: true,
        shots: [
          { shotType: "infrastructure", whatToFilm: "The battery containers or cabinets, from a safe distance, with the site around them.", why: "Shows the battery that keeps the lights on after sunset." },
          { shotType: "detail", whatToFilm: "Close-up of the battery system's display or state-of-charge reading.", why: "A precise picture to place over the words about storage." },
        ],
        storyGuess: "Smart Commercial Energy plans 18 MW of solar and a 40 MWh battery so Nauru can move off imported diesel.",
        placeGuess: "Nauru's power station and the planned solar and battery site",
      },
      {
        id: "commercial-solar",
        name: "Commercial Solar",
        category: "Solar",
        adds: "The 18 MW of panels that replace most of the diesel.",
        description: { text: "Commercial and utility solar systems; 200 MW installed to date.", source: SCE_SITE },
        likely: true,
        shots: [
          { shotType: "wide-establishing", whatToFilm: "A wide shot of rows of solar panels with the island or site behind them.", why: "Establishes the scale of the solar." },
          { shotType: "activity", whatToFilm: "Installers fixing a panel or checking a string, filmed from the ground.", why: "Shows the local work and jobs behind the project." },
        ],
        storyGuess: "Smart Commercial Energy is building solar to replace diesel generation in Nauru.",
        placeGuess: "A solar site in Nauru, or a comparable Smart Commercial Energy installation in Australia",
      },
      {
        id: "ppa",
        name: "Power Purchase Agreements",
        category: "Finance",
        adds: "How Nauru gets the system with no upfront capital.",
        description: { text: "PPAs and solar finance: the customer buys power, not equipment.", source: SCE_SITE },
        likely: false,
        shots: [{ shotType: "document-graphic", whatToFilm: "A simple on-screen graphic of how the PPA works: who pays, who owns, when ownership passes.", why: "Explains the finance in seconds." }],
        storyGuess: "A power purchase agreement lets Nauru switch to solar and batteries without paying upfront.",
        placeGuess: "An office or signing venue, plus the project site",
      },
      {
        id: "micro-grids",
        name: "Micro-Grids",
        category: "Grid",
        adds: "How solar, batteries and the existing generators work as one island grid.",
        description: { text: "Micro-grid systems combining generation, storage and control.", source: SCE_SITE },
        likely: false,
        shots: [{ shotType: "detail", whatToFilm: "The control room screen showing solar, battery and diesel output together.", why: "Makes the grid visible." }],
        storyGuess: "A micro-grid lets an island run on solar and batteries, with diesel only as backup.",
        placeGuess: "Nauru Utilities Corporation's control room",
      },
      {
        id: "ev-chargers",
        name: "EV Chargers",
        category: "Transport",
        adds: "Charging for electric vehicles from the same solar.",
        description: { text: "EV charging installations for commercial sites.", source: SCE_SITE },
        likely: false,
        shots: [{ shotType: "detail", whatToFilm: "A vehicle plugged in at a charger, with the charger's display in shot.", why: "Shows solar power being used for transport." }],
        storyGuess: "Smart Commercial Energy installs EV chargers powered by commercial solar.",
        placeGuess: "A commercial site with chargers",
      },
    ],
  },
  {
    key: "ec-marine",
    name: "EC Marine",
    formerly: "EClass Outboards",
    country: "Australia",
    website: "https://ecmarine.au",
    oneLine: "Electric outboard motors, repower kits and electric hulls, designed, built and tested in Kiama, NSW.",
    knownChips: ["Kiama, NSW", "Building since 2015", "8 to 60 HP equivalents", "Australia–India electric marine partnership"],
    facts: [
      { text: "Describes itself as Australia's only commercial electric-outboard manufacturer; every outboard is designed, fabricated, assembled and tested in Kiama, NSW.", source: ECM_SITE },
      { text: "Building and testing in Kiama since 2015.", source: ECM_SITE },
      { text: "Customers include marina tenders, hire fleets, dive and tourism operators, councils, mining and aquaculture.", source: ECM_SITE },
      { text: "Banksia Technical Innovation finalist 2025; a member of the Smart Energy Council.", source: ECM_SITE },
    ],
    recapLink: {
      text: "Australia–India Electric Marine Partnership: a four-party agreement between EClass Outboards, the National Solar Energy Federation of India, RECAP and the Smart Energy Council, supported by Austrade, to replace small petrol outboard motors with electric ones in India and the wider Asia-Pacific.",
      source: DEAL_HUB,
    },
    context: {
      heading: "India's small-boat fishing coast",
      facts: [
        { text: "India's 2010 marine fisheries census counted 3,288 marine fishing villages and 864,550 fishing households.", source: CMFRI },
        { text: "In Tamil Nadu alone, the 2016 census counted 795,708 fisherfolk; 71% of motorised fishing craft there used outboard motors.", source: TN_2016 },
      ],
    },
    people: [],
    audienceGuess: "Fishing cooperatives, boat operators and state fisheries agencies in India, and investors in clean marine transport",
    outcomeGuess: "See what an electric outboard does on a working boat, and ask about a trial",
    products: [
      {
        id: "eclass-outboards",
        name: "EClass electric outboards",
        category: "Propulsion",
        adds: "The motor that replaces a petrol outboard: the heart of the story.",
        description: { text: "Electric outboards rated against the petrol motors they replace: 8, 15, 20, 30, 40 and 60 HP equivalents (5 to 20 kW).", source: ECM_SITE },
        likely: true,
        shots: [
          { shotType: "activity", whatToFilm: "A working boat leaving the shore under electric power, filmed from the beach or jetty.", why: "Shows the motor doing real work, quietly." },
          { shotType: "detail", whatToFilm: "Close-up of the electric outboard on the transom: the tiller, the display, a hand on the throttle.", why: "Lets viewers see what the motor is." },
          { shotType: "natural-sound", whatToFilm: "Ten seconds of the boat running, with nobody talking.", why: "The quiet is the point: let viewers hear it." },
        ],
        storyGuess: "EC Marine's electric outboards are replacing small petrol motors on working boats.",
        placeGuess: "A fishing harbour or boat ramp, with a boat fitted with an EClass outboard",
      },
      {
        id: "repower-kits",
        name: "RePower kits",
        category: "Conversion",
        adds: "Converting an existing petrol outboard rather than buying new.",
        description: { text: "Kits that convert an existing petrol outboard to electric, reusing its casing.", source: ECM_SITE },
        likely: true,
        shots: [{ shotType: "activity", whatToFilm: "A technician fitting a RePower kit to an old outboard casing in the workshop.", why: "Shows the conversion is practical for boats already in use." }],
        storyGuess: "RePower kits let boat owners convert the petrol outboard they already have to electric.",
        placeGuess: "EC Marine's workshop in Kiama, or a partner's workshop",
      },
      {
        id: "electric-hulls",
        name: "Electric hulls",
        category: "Boats",
        adds: "Lightweight boats built for electric power, 3 to 6 m.",
        description: { text: "Lightweight electric boat hulls from 3.0 to 6.0 m.", source: ECM_SITE },
        likely: false,
        shots: [{ shotType: "wide-establishing", whatToFilm: "A wide shot of an electric hull on the water with the coastline behind.", why: "Establishes the boat and the place." }],
        storyGuess: "EC Marine builds lightweight hulls designed for electric propulsion.",
        placeGuess: "A harbour or calm bay",
      },
      {
        id: "custom-builds",
        name: "Custom builds",
        category: "Engineering",
        adds: "Motors designed around a particular boat and route.",
        description: { text: "Outboards designed around a specific boat's transom, thrust and range targets.", source: ECM_SITE },
        likely: false,
        shots: [{ shotType: "detail", whatToFilm: "An engineer measuring a boat's transom or reviewing a drawing.", why: "Shows the engineering behind a custom build." }],
        storyGuess: "EC Marine designs electric propulsion around each operator's boat and route.",
        placeGuess: "EC Marine's workshop in Kiama",
      },
    ],
  },
];

export const findOrganisation = (key: string) => ORGANISATIONS.find((o) => o.key === key);

/** Facts the story can rely on, flattened for the brief's "known facts" (each with its source). */
export function knownFactsFor(org: OrganisationProfile, productIds: string[]): string {
  const prods = org.products.filter((p) => productIds.includes(p.id));
  const lines = [org.recapLink, ...org.facts, ...org.context.facts, ...prods.map((p) => p.description)].map((f) => `${f.text} (${f.source.label})`);
  return lines.join(" ").slice(0, 3900);
}
