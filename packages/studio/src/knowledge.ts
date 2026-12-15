/**
 * What Story Studio already knows about each organisation before anyone types a word.
 *
 * Every fact here is public and carries its source. Nothing is invented: where a source
 * gave no figure, there is no figure. Organisations are real partners named in RECAP's own
 * Clean Energy Deal Hub (its public titles and summaries only). They have not reviewed or
 * endorsed this concept, so the app shows no logos or brand colours for them and labels
 * every story made from this file illustrative.
 *
 * The profile does not choose the story. The person picks a broad kind of story first;
 * the profile then fills in the detail (facts, context, likely speakers, places, shots),
 * every suggestion marked as a suggestion for a person to confirm.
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
  /** One line on what featuring this adds to the story. */
  adds: string;
  description: Sourced;
  shots: ProductShot[];
  /** A best-guess filming location if this is featured, to be confirmed. */
  placeGuess: string;
}

/** Broad kinds of story. Deliberately not tied to any one organisation. */
export const STORY_IDEAS = [
  { id: "milestone", name: "A milestone", line: "Something switched on, signed, funded or finished." },
  { id: "customer", name: "A customer's experience", line: "Someone whose costs, work or day changed." },
  { id: "people", name: "People and skills", line: "Training, jobs and the people doing the work." },
  { id: "partnership", name: "A partnership", line: "Organisations working together, often across borders." },
  { id: "barrier", name: "A barrier worth fixing", line: "A rule, cost or process that is holding things back." },
  { id: "first", name: "Something new", line: "A new product, method, or a first for the country." },
  { id: "community", name: "Community impact", line: "What changed for a town, island, village or workplace." },
  { id: "explainer", name: "Explaining a change", line: "A policy or market shift and what it means for people." },
] as const;
export type StoryIdeaId = (typeof STORY_IDEAS)[number]["id"];

export interface OrganisationProfile {
  key: string;
  name: string;
  /** Name in the local script, where the organisation uses one. */
  localName?: string;
  country: string;
  /** Country name in the local language. */
  countryLocal: string;
  /** The language people are most likely to speak on camera. */
  language: { code: string; name: string; local: string };
  /** Languages the finished story can be made in, the organisation's own first. */
  storyLanguages: Array<{ code: string; name: string; local: string }>;
  city: string;
  website?: string;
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
  placeGuess: string;
  /** How the profile fills in each kind of story. Suggestions only. */
  ideaHints: Record<StoryIdeaId, string>;
  products: Product[];
}

const DEAL_HUB = { label: "RECAP Clean Energy Deal Hub", url: "https://clean-energy-deal-hub.vercel.app" };
const MERCOM = { label: "Mercom, Stride Series B", url: "https://mercomcapital.com/solar-financing-platform-stride-raises-15m-series-b-funding/" };
const TNGLOBAL = { label: "TNGlobal, 17 Sep 2026", url: "https://technode.global/2026/09/17/discover-vietnam-tech-vietnams-solar-push-needs-more-than-panels-stride-is-betting-on-finance/" };
const DECREE58 = { label: "Duane Morris, 27 Aug 2025", url: "https://blogs.duanemorris.com/vietnam/2025/08/27/vietnam-decree-58-on-development-of-renewable-energy-power-mechanisms-and-policies-for-self-production-and-self-consumption-rooftop-solar-power-systems/" };
const VOV = { label: "VOV, Decree 243/2026", url: "https://english.vov.vn/en/economy/vietnam-lifts-rooftop-solar-resale-cap-to-50-boosting-green-transition-post1333030.vov" };
const BDNEWS = { label: "bdnews24, 25 Sep 2026", url: "https://bdnews24.com/economy/07p8x3loyd" };
const CPD = { label: "CPD / The Daily Star, 21 Sep 2025", url: "https://cpd.org.bd/?p=52540" };

export const ORGANISATIONS: OrganisationProfile[] = [
  {
    key: "stride",
    name: "Stride",
    country: "Vietnam",
    countryLocal: "Việt Nam",
    language: { code: "vi", name: "Vietnamese", local: "Tiếng Việt" },
    storyLanguages: [
      { code: "vi", name: "Vietnamese", local: "Tiếng Việt" },
      { code: "en", name: "English", local: "English" },
    ],
    city: "Ho Chi Minh City",
    website: "https://www.stride.vn",
    oneLine: "Finances rooftop solar and batteries for Vietnamese homes and small businesses, so they pay a small amount up front and the rest over time.",
    knownChips: ["Founded 2021", "Ho Chi Minh City", "75+ verified installers", "US$15M Series B"],
    facts: [
      { text: "Founded in 2021 and based in Ho Chi Minh City; led by CEO Andrew Fairthorne.", source: TNGLOBAL },
      { text: "An integrated platform combining financing, technology and quality assurance for rooftop solar and battery storage, for households and small and medium businesses.", source: MERCOM },
      { text: "Works with more than 75 verified engineering, procurement and construction (EPC) partners nationwide.", source: MERCOM },
      { text: "Raised a US$15 million Series B co-led by Lightrock and TRIREC; aims to help 200,000 more people benefit from clean energy by 2030.", source: MERCOM },
      { text: "Named on Forbes Asia's 100 to Watch list for 2026.", source: TNGLOBAL },
    ],
    recapLink: { text: "Vietnam Rooftop Solar Quality & Workforce Initiative (RECAP and Stride): raising quality standards for Vietnam's fast-growing rooftop solar market through installer training, accreditation and a quality assurance framework.", source: DEAL_HUB },
    context: {
      heading: "Rooftop solar in Vietnam",
      facts: [
        { text: "Decree 58/2025 recognised self-consumption rooftop solar in the energy mix and let households and businesses sell up to 20% of their surplus to the grid.", source: DECREE58 },
        { text: "Decree 243/2026/ND-CP (26 June 2026) raised the share of surplus that can be sold from 20% to 50% and moved applications to commune level.", source: VOV },
        { text: "Ho Chi Minh City counted 6,241 self-generation rooftop systems with 472 MW of peak capacity, up by nearly 3,000 systems in three months.", source: VOV },
      ],
    },
    people: [{ name: "Andrew Fairthorne", role: "CEO, Stride", source: TNGLOBAL }],
    audienceGuess: "Homeowners and small-business owners in Vietnam weighing up rooftop solar, and the installers who serve them",
    outcomeGuess: "Understand how to get quality rooftop solar without a large upfront cost, and what to ask an installer",
    placeGuess: "A home or small business in Ho Chi Minh City with a recently installed rooftop system",
    ideaHints: {
      milestone: "Stride has closed a US$15 million Series B to take rooftop solar and batteries to more Vietnamese homes and small businesses.",
      customer: "A family or small-business owner in Ho Chi Minh City got rooftop solar through Stride, paying a small amount up front and the rest monthly.",
      people: "Installers in Vietnam's fast-growing rooftop market are being trained and accredited, so every system is built to a known standard.",
      partnership: "RECAP and Stride are working together on installer training, accreditation and a quality framework for rooftop solar in Vietnam.",
      barrier: "Upfront cost keeps many Vietnamese households and small businesses from rooftop solar; Stride spreads the cost over time.",
      first: "Stride pairs rooftop solar with battery storage for Vietnamese homes and small businesses, financed in one package.",
      community: "Rooftop solar is spreading street by street in Ho Chi Minh City; what has changed for the households and shops that have it?",
      explainer: "Vietnam now lets rooftop solar owners sell up to half their surplus to the grid. What does that mean for a household?",
    },
    products: [
      {
        id: "solar-finance",
        name: "Rooftop solar on finance",
        category: "Finance",
        adds: "How a household pays a little up front and the rest over time.",
        description: { text: "Customers pay a small amount up front and the rest over time.", source: TNGLOBAL },
        shots: [{ shotType: "activity", whatToFilm: "The customer and a Stride adviser going through the monthly plan at the kitchen table or shop counter.", why: "Makes the finance model concrete without showing private figures." }],
        placeGuess: "A customer's home or shop",
      },
      {
        id: "battery",
        name: "Battery storage",
        category: "Storage",
        adds: "Keeping solar power for the evening and for outages.",
        description: { text: "Rooftop solar can be paired with battery storage.", source: MERCOM },
        shots: [{ shotType: "detail", whatToFilm: "Close-up of the battery unit and its display, showing charge level.", why: "Shows what the battery is and that it is working." }],
        placeGuess: "Where the battery is installed, filmed from a safe place",
      },
      {
        id: "installer-qa",
        name: "Installer quality assurance",
        category: "Quality",
        adds: "The checks and training behind every installation.",
        description: { text: "Quality assurance is part of the platform, with a network of verified installers.", source: MERCOM },
        shots: [
          { shotType: "activity", whatToFilm: "An installer working through a checklist on a finished system, filmed from the ground or a safe roof access.", why: "Shows quality is checked, not assumed." },
          { shotType: "detail", whatToFilm: "Hands checking a connection or label on the inverter.", why: "A precise shot to place over words about standards." },
        ],
        placeGuess: "A rooftop installation with safe access, or an installer training session",
      },
    ],
  },
  {
    key: "spd-energy",
    name: "SPD Energy",
    country: "Bangladesh",
    countryLocal: "বাংলাদেশ",
    language: { code: "bn", name: "Bangla", local: "বাংলা" },
    storyLanguages: [
      { code: "bn", name: "Bangla", local: "বাংলা" },
      { code: "en", name: "English", local: "English" },
    ],
    city: "Dhaka",
    oneLine: "Partner in a Bangladesh renewable energy programme spanning utility-scale solar, factory rooftops, solar irrigation and local manufacturing.",
    knownChips: ["500 MW utility-scale solar", "150 MW rooftop solar", "Solar irrigation", "US$652M est. value"],
    facts: [
      { text: "Named with Eclipse Engineering in the Bangladesh Integrated Renewable Energy Partnership.", source: DEAL_HUB },
      { text: "The partnership covers 500 MW of utility-scale solar, 150 MW of commercial and industrial rooftop solar, solar irrigation for agriculture and local manufacturing of rooftop solar components.", source: DEAL_HUB },
      { text: "Estimated project value: US$652 million.", source: DEAL_HUB },
    ],
    recapLink: { text: "Bangladesh Integrated Renewable Energy Partnership: 500 MW of utility-scale solar, 150 MW of commercial and industrial rooftop solar, solar irrigation for agriculture and local manufacturing of rooftop solar components.", source: DEAL_HUB },
    context: {
      heading: "Solar in Bangladesh",
      facts: [
        { text: "Daily gas demand is around 3,800 million cubic feet against supplies of 2,600 to 2,700 million, which is pushing factories towards rooftop solar.", source: BDNEWS },
        { text: "SREDA lists 5,028 net-metered solar systems totalling 338.06 MWp; the official rooftop total is 433.35 MWp. The national strategy targets 5,500 MW of rooftop and 4,500 MW of ground-mounted solar by 2030.", source: BDNEWS },
        { text: "In a study of 661 garment factories, 65% of those without renewables named high upfront cost as the main obstacle.", source: BDNEWS },
        { text: "IDCOL estimates 4,000 MWp of rooftop potential on garment, textile and other industrial buildings; grid power costs factories Tk 10 to 12 per kWh, rooftop solar about half that.", source: CPD },
      ],
    },
    people: [],
    audienceGuess: "Factory owners, farmers' groups and investors in Bangladesh, and the officials who set energy policy",
    outcomeGuess: "See that solar can cut costs and gas dependence in Bangladesh, and know who to talk to about it",
    placeGuess: "A garment factory rooftop near Dhaka, or a solar irrigation site in a farming district",
    ideaHints: {
      milestone: "A partnership with SPD Energy plans 500 MW of utility-scale solar and 150 MW of factory rooftop solar in Bangladesh.",
      customer: "A factory owner in Bangladesh facing gas shortages and grid costs of Tk 10 to 12 per kWh looks at rooftop solar at about half the price.",
      people: "Local manufacturing of rooftop solar components in Bangladesh could bring new skilled jobs. Who will do the work?",
      partnership: "SPD Energy and Eclipse Engineering are partners in a Bangladesh programme covering solar farms, factory rooftops, irrigation and local manufacturing.",
      barrier: "Upfront cost is the main reason most Bangladeshi garment factories haven't installed solar. What would change that?",
      first: "Rooftop solar components made in Bangladesh, rather than imported, as part of a national-scale solar programme.",
      community: "Solar irrigation pumps could change the season for farmers in rural Bangladesh. What does it mean for one village?",
      explainer: "Bangladesh is short of gas and aiming for 10,000 MW of solar by 2030. What does that mean for factories and farms?",
    },
    products: [
      {
        id: "utility-solar",
        name: "Utility-scale solar",
        category: "Generation",
        adds: "The scale of the programme: solar farms feeding the grid.",
        description: { text: "500 MW of utility-scale solar.", source: DEAL_HUB },
        shots: [{ shotType: "wide-establishing", whatToFilm: "A wide shot of the solar site or proposed land, with the landscape around it.", why: "Shows the scale of the project." }],
        placeGuess: "A solar farm site, filmed from the perimeter",
      },
      {
        id: "rooftop-ci",
        name: "Factory rooftop solar",
        category: "Commercial and industrial",
        adds: "What solar means for a factory facing gas shortages.",
        description: { text: "150 MW of commercial and industrial rooftop solar.", source: DEAL_HUB },
        shots: [
          { shotType: "infrastructure", whatToFilm: "Panels across a factory roof, filmed from a safe access point, with the factory below.", why: "Connects the panels to the work they power." },
          { shotType: "activity", whatToFilm: "The factory floor at work, machines running.", why: "Shows what the power is for." },
        ],
        placeGuess: "A garment or textile factory near Dhaka",
      },
      {
        id: "solar-irrigation",
        name: "Solar irrigation",
        category: "Agriculture",
        adds: "Pumping water for crops without diesel.",
        description: { text: "Solar irrigation for agriculture.", source: DEAL_HUB },
        shots: [
          { shotType: "activity", whatToFilm: "Water flowing from a solar pump into a field channel, with a farmer nearby.", why: "Shows the benefit in one picture." },
          { shotType: "natural-sound", whatToFilm: "Ten seconds of water running into the field, nobody talking.", why: "The quiet of a pump without a diesel engine." },
        ],
        placeGuess: "A rice-growing district with a solar irrigation pump",
      },
      {
        id: "local-manufacturing",
        name: "Local manufacturing",
        category: "Industry",
        adds: "Making rooftop solar components in Bangladesh.",
        description: { text: "Local manufacturing of rooftop solar components.", source: DEAL_HUB },
        shots: [{ shotType: "detail", whatToFilm: "Hands assembling or testing a component on the production line.", why: "Shows skills and jobs, not just hardware." }],
        placeGuess: "A component workshop or factory floor",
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
