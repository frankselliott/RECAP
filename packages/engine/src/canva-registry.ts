/**
 * Versioned registry of the Canva components Story Studio may use.
 *
 * The registry is configuration, not code: the default below records the
 * Canva Test account's V2 components as inspected on 2026-12-14, and a
 * deployment can replace it with a JSON file (CANVA_REGISTRY_PATH). Every
 * generated output records the registry version and component version it was
 * made from, so a change to the registry is traceable.
 *
 * Masters are listed in `protected`. Story Studio only ever creates NEW designs
 * from them (Canva `create_from_design` / `create_from_brand_template`); it
 * never overwrites, republishes or edits a master.
 */
import { readFile } from "node:fs/promises";
import { z } from "zod";

/** A rectangle (in exported-page pixels) that must stay plain background. Text found here means it overflowed. */
export const GuardZoneSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number(), note: z.string() });
export type GuardZone = z.infer<typeof GuardZoneSchema>;

/** Where a field's value comes from. Nothing is invented to fill a field. */
export const FIELD_SOURCES = [
  "storyHeadline",
  "storyLocation",
  "associationWebsite",
  "quoteText",
  "speakerName",
  "speakerRole",
  "impactHeading",
  "impactValue",
  "impactDescription",
  "impactSourcePeriod",
  "opportunityHeadline",
  "opportunityAction",
  "storyPhoto",
  "speakerPhoto",
  "projectPhoto",
  "partnerPhoto",
  "film",
] as const;
export type FieldSource = (typeof FIELD_SOURCES)[number];

export const FieldSpecSchema = z.object({
  type: z.enum(["text", "image", "video"]),
  source: z.enum(FIELD_SOURCES),
  /** Preflight limit. The layout check on the exported page is the real test. */
  maxChars: z.number().int().positive().optional(),
  /** Image box size in page pixels, for the crop check. */
  box: z.object({ w: z.number(), h: z.number() }).optional(),
});
export type FieldSpec = z.infer<typeof FieldSpecSchema>;

export const PageSpecSchema = z.object({
  index: z.number().int().positive(),
  role: z.string(),
  fields: z.array(z.string()),
  /** The page is left out (and its text fields blanked) unless all of these have values. */
  requires: z.array(z.string()).default([]),
  /** If this page cannot be built, the whole component is blocked. */
  essential: z.boolean().default(false),
  guardZones: z.array(GuardZoneSchema).default([]),
  /** Pixel sampled for the page's background colour. */
  backgroundSample: z.object({ x: z.number(), y: z.number() }),
});
export type PageSpec = z.infer<typeof PageSpecSchema>;

export const ComponentSchema = z.object({
  key: z.string(),
  version: z.number().int().positive(),
  label: z.string(),
  /** Internal classification only; never shown publicly. */
  kind: z.enum(["social-card", "video-composition", "component-library"]),
  size: z.object({ w: z.number(), h: z.number() }),
  /** "active" components are generated automatically; "reference" ones are listed for editors only. */
  status: z.enum(["active", "reference", "qa-only"]),
  master: z.object({ designId: z.string().optional(), brandTemplateId: z.string().optional() }),
  fields: z.record(z.string(), FieldSpecSchema).default({}),
  pages: z.array(PageSpecSchema).default([]),
  notes: z.string().optional(),
});
export type CanvaComponent = z.infer<typeof ComponentSchema>;

export const AssociationCanvaSchema = z.object({
  name: z.string(),
  fictional: z.boolean(),
  palette: z.object({ primary: z.string(), accent: z.string(), light: z.string() }),
  website: z.string().optional(),
  /** Per-association copy of a component's master, recoloured in Canva and confirmed by a person. */
  variants: z.record(
    z.string(),
    z.object({ designId: z.string(), editUrl: z.string().optional(), createdFrom: z.string(), confirmedBy: z.string().optional(), notes: z.string().optional() }),
  ),
});

export const CanvaRegistrySchema = z.object({
  version: z.string(),
  account: z.string(),
  folderId: z.string().optional(),
  protected: z.array(z.string()),
  components: z.array(ComponentSchema),
  associations: z.record(z.string(), AssociationCanvaSchema),
});
export type CanvaRegistry = z.infer<typeof CanvaRegistrySchema>;

const W = 1080;
/** Guard zones measured on real exports of the 4:5 social card (1080×1350) on 2026-12-14. */
const SOCIAL_PAGES: z.input<typeof PageSpecSchema>[] = [
  {
    index: 1,
    role: "Story card: photo, location, headline, website",
    fields: ["story_photo", "story_location", "story_headline", "association_website"],
    requires: ["story_headline"],
    essential: true,
    backgroundSample: { x: 6, y: 1344 },
    guardZones: [
      { x: 72, y: 945, w: 936, h: 40, note: "location ran onto a second line" },
      { x: 0, y: 1205, w: W, h: 35, note: "headline ran past three lines into the website line" },
      { x: 0, y: 1280, w: W, h: 70, note: "text ran off the bottom of the card" },
    ],
  },
  {
    index: 2,
    role: "Quote card: verbatim quote, speaker name and role",
    fields: ["speaker_photo", "quote_text", "speaker_name", "speaker_attribution"],
    requires: ["quote_text", "speaker_name"],
    backgroundSample: { x: 6, y: 1344 },
    guardZones: [
      { x: 0, y: 1000, w: W, h: 120, note: "quote ran into the speaker name" },
      { x: 0, y: 1232, w: W, h: 118, note: "speaker role ran onto a second line or off the card" },
    ],
  },
  {
    index: 3,
    role: "Impact card: confirmed figure with source and period",
    fields: ["project_photo", "impact_heading", "impact_value", "impact_description", "impact_source_period"],
    requires: ["impact_value", "impact_description", "impact_source_period"],
    backgroundSample: { x: 6, y: 1344 },
    guardZones: [
      { x: 0, y: 600, w: W, h: 45, note: "impact heading ran onto a second line" },
      { x: 0, y: 935, w: W, h: 255, note: "impact description ran past one line" },
      { x: 0, y: 1240, w: W, h: 110, note: "source and period ran off the card" },
    ],
  },
  {
    index: 4,
    role: "Opportunity card: call to action and website",
    fields: ["partner_photo", "opportunity_headline", "opportunity_action", "association_website"],
    requires: ["opportunity_headline", "opportunity_action"],
    backgroundSample: { x: 6, y: 1344 },
    guardZones: [
      { x: 0, y: 835, w: W, h: 145, note: "opportunity headline ran onto a second line" },
      { x: 0, y: 1030, w: W, h: 190, note: "call to action ran past one line" },
      { x: 0, y: 1262, w: W, h: 88, note: "text ran off the bottom of the card" },
    ],
  },
];

const SOCIAL_FIELDS: Record<string, z.input<typeof FieldSpecSchema>> = {
  story_photo: { type: "image", source: "storyPhoto", box: { w: 1080, h: 850 } },
  story_location: { type: "text", source: "storyLocation", maxChars: 40 },
  story_headline: { type: "text", source: "storyHeadline", maxChars: 65 },
  association_website: { type: "text", source: "associationWebsite", maxChars: 40 },
  speaker_photo: { type: "image", source: "speakerPhoto", box: { w: 1080, h: 490 } },
  quote_text: { type: "text", source: "quoteText", maxChars: 115 },
  speaker_name: { type: "text", source: "speakerName", maxChars: 40 },
  speaker_attribution: { type: "text", source: "speakerRole", maxChars: 65 },
  project_photo: { type: "image", source: "projectPhoto", box: { w: 1080, h: 490 } },
  impact_heading: { type: "text", source: "impactHeading", maxChars: 30 },
  impact_value: { type: "text", source: "impactValue", maxChars: 8 },
  impact_description: { type: "text", source: "impactDescription", maxChars: 26 },
  impact_source_period: { type: "text", source: "impactSourcePeriod", maxChars: 60 },
  partner_photo: { type: "image", source: "partnerPhoto", box: { w: 1080, h: 490 } },
  opportunity_headline: { type: "text", source: "opportunityHeadline", maxChars: 34 },
  opportunity_action: { type: "text", source: "opportunityAction", maxChars: 50 },
};

/** The Canva Test account's components, inspected through the Canva connector on 2026-12-14. */
export const DEFAULT_CANVA_REGISTRY: CanvaRegistry = CanvaRegistrySchema.parse({
  version: "2026-12-14.1",
  account: "Canva Test (Canva Pro)",
  folderId: "FAHdroCME8I",
  protected: [
    "EAHdrzic3Ic", // published brand template (12 text fields)
    "DAHdruEMxCY", // V2 landscape component library 16:9
    "DAHdrh8vKYA", // V2 vertical component library 9:16
    "DAHdriOMMPg", // V2 social cards 4:5
    "DAHdro82di4", // brand demo
    "DAHdrkE67D0", // QA01
    "DAHdriW_8DU", // QA02
    "DAHdrzGVgFg", // QA03 social 4:5 with story_photo
    "DAHdr7IOpUc", // QA04 overflow
    "DAHdr6QIdhc", // QA05
    "DAHdr3Alh20", // QA06 opening_video
    "DAHdr8QZatI", // QA07
    "DAHdr5FgZrg", // association variant (Coastal Renewables Network)
    "DAHdr-atytE", // association variant (Regional Clean Power Alliance)
  ],
  components: [
    {
      key: "social-card-4x5",
      version: 1,
      label: "Social cards 4:5 (story, quote, impact, opportunity)",
      kind: "social-card",
      size: { w: 1080, h: 1350 },
      status: "active",
      master: { designId: "DAHdrzGVgFg" },
      fields: SOCIAL_FIELDS,
      pages: SOCIAL_PAGES,
      notes:
        "Generated from each association's variant with create_from_design. Every text field is always sent (blank when unused) so no template sample text survives. Canva does not shrink long text, so preflight limits and guard zones apply.",
    },
    {
      key: "brand-template-social",
      version: 1,
      label: "Published brand template (12 text fields)",
      kind: "social-card",
      size: { w: 1080, h: 1350 },
      status: "reference",
      master: { brandTemplateId: "EAHdrzic3Ic" },
      fields: Object.fromEntries(Object.entries(SOCIAL_FIELDS).filter(([, f]) => f.type === "text")),
      notes: "Same 12 text fields as the social cards, no image field. Not recoloured per association (brand templates are not edited or republished by Story Studio).",
    },
    {
      key: "opening-video-9x16",
      version: 1,
      label: "Vertical video composition (opening_video)",
      kind: "video-composition",
      size: { w: 1080, h: 1920 },
      status: "qa-only",
      master: { designId: "DAHdr3Alh20" },
      fields: { opening_video: { type: "video", source: "film" } },
      notes:
        "Video autofill and MP4 export work (audio kept in sync), but the QA design carries fixed QA text and a placeholder second page, so it is not used for stories. A production video composition needs its own text fields first.",
    },
    {
      key: "landscape-library-16x9",
      version: 1,
      label: "V2 editorial components 16:9 (11 pages)",
      kind: "component-library",
      size: { w: 1920, h: 1080 },
      status: "reference",
      master: { designId: "DAHdruEMxCY" },
      notes:
        "No autofill fields. Pages: opening headline (title 65, location 40), interview strap shown 4 to 6 s (name 40, role 65), mirror strap, location label, clean footage, portrait-in-landscape framing, verified-outcome graphic (omit without evidence), verbatim quote, data chart (never export sample values), end card 2 to 4 s, QA-only RTL test.",
    },
    { key: "vertical-library-9x16", version: 1, label: "V2 editorial components 9:16 (11 pages)", kind: "component-library", size: { w: 1080, h: 1920 }, status: "reference", master: { designId: "DAHdrh8vKYA" }, notes: "No autofill fields; same page set as the 16:9 library." },
  ],
  associations: {
    "coastal-renewables-network": {
      name: "Coastal Renewables Network",
      fictional: true,
      palette: { primary: "#113D4B", accent: "#D6F269", light: "#EAF5F5" },
      website: "coastal-renewables.example.org",
      variants: { "social-card-4x5": { designId: "DAHdr5FgZrg", editUrl: "https://www.canva.com/d/a93Yhvf3bIIKrcS", createdFrom: "DAHdrzGVgFg", notes: "Accent not used on text: too little contrast on the light panel." } },
    },
    "regional-clean-power-alliance": {
      name: "Regional Clean Power Alliance",
      fictional: true,
      palette: { primary: "#542C56", accent: "#F0A549", light: "#FBF1E8" },
      website: "regional-clean-power.example.org",
      variants: { "social-card-4x5": { designId: "DAHdr-atytE", createdFrom: "DAHdrzGVgFg", notes: "Accent not used on text: too little contrast on the light panel." } },
    },
  },
});

/** Load the registry from CANVA_REGISTRY_PATH (JSON) if set, else the default. */
export async function loadCanvaRegistry(path = process.env.CANVA_REGISTRY_PATH): Promise<CanvaRegistry> {
  if (!path) return DEFAULT_CANVA_REGISTRY;
  return CanvaRegistrySchema.parse(JSON.parse(await readFile(path, "utf8")));
}

/** Problems with the registry itself (plain language). Empty means usable. */
export function checkRegistry(r: CanvaRegistry): string[] {
  const problems: string[] = [];
  const prot = new Set(r.protected);
  const keys = new Set(r.components.map((c) => c.key));
  for (const c of r.components) {
    for (const id of [c.master.designId, c.master.brandTemplateId]) if (id && !prot.has(id)) problems.push(`Master ${id} of ${c.key} is not listed as protected.`);
    for (const p of c.pages) for (const f of [...p.fields, ...p.requires]) if (!c.fields[f]) problems.push(`${c.key} page ${p.index} names unknown field ${f}.`);
  }
  for (const [slug, a] of Object.entries(r.associations)) {
    for (const [key, v] of Object.entries(a.variants)) {
      if (!keys.has(key)) problems.push(`${slug} has a variant for unknown component ${key}.`);
      if (!prot.has(v.designId)) problems.push(`${slug}'s variant ${v.designId} is not listed as protected.`);
    }
  }
  return problems;
}

/**
 * Compare a component's declared fields with the live dataset Canva reports for the design
 * that will be used. Returns plain-language problems; empty means the design matches.
 */
export function checkLiveDataset(c: CanvaComponent, dataset: Record<string, { type: string }>): string[] {
  const problems: string[] = [];
  for (const [name, spec] of Object.entries(c.fields)) {
    const live = dataset[name];
    if (!live) problems.push(`The Canva design has no field "${name}".`);
    else if (spec.type === "text" ? live.type !== "text" : live.type !== "image") problems.push(`Canva field "${name}" is ${live.type}; Story Studio expects ${spec.type === "video" ? "an image field (videos go in image fields)" : spec.type}.`);
  }
  return problems;
}
