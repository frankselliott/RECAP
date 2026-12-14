/**
 * Turning approved story material into Canva autofill data, and checking the
 * result.
 *
 * Rules (from the Canva integration supplement):
 *  - Nothing is invented to fill a field. A page whose required content is
 *    missing is left out, and its text fields are sent blank so no template
 *    sample text survives in the generated design.
 *  - Quotes must be verbatim from the transcript; quotes, figures and sources
 *    are never shortened or reworded to fit. Text over a limit blocks the
 *    output with a plain reason for the editor.
 *  - After generation, each exported page is checked for overflow (text in
 *    zones that must stay background). An output that fails is never marked
 *    ready.
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AutofillValue } from "./canva.js";
import type { CanvaComponent, FieldSource, GuardZone, PageSpec } from "./canva-registry.js";

const run = promisify(execFile);

export interface StoryCardContent {
  storyHeadline?: string;
  storyLocation?: string;
  associationWebsite?: string;
  /** A quote and the full transcript of the interview it came from (to prove it is verbatim). */
  quote?: { text: string; transcript: string; speakerName?: string; speakerRole?: string };
  /** Only a figure a person has confirmed, with its source and period. */
  impact?: { heading?: string; value: string; description: string; sourcePeriod: string; confirmedBy: string };
  opportunity?: { headline: string; action: string };
  /** Uploaded Canva asset ids plus the source size (for the crop check). Only approved material. */
  photos?: Partial<Record<"storyPhoto" | "speakerPhoto" | "projectPhoto" | "partnerPhoto", { assetId: string; width: number; height: number; sourceLabel: string }>>;
  film?: { assetId: string };
}

export interface BuiltComponentData {
  /** Every field of the component, text fields blank when unused. */
  data: Record<string, AutofillValue>;
  /** 1-based pages to export and check. */
  pages: number[];
  omitted: Array<{ page: number; role: string; reason: string }>;
  /** Preflight failures: nothing should be generated until these are fixed. */
  blocking: string[];
  /** Things a person must look at (e.g. crops). */
  warnings: string[];
  /** Hash of everything that affects the output; unchanged hash means no regeneration needed. */
  inputHash: string;
}

const norm = (s: string) => s.toLowerCase().replace(/[“”‘’"']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Is `quote` word-for-word inside `transcript` (ignoring case and punctuation)? */
export function isVerbatim(quote: string, transcript: string): boolean {
  const q = norm(quote);
  return q.length > 0 && ` ${norm(transcript)} `.includes(` ${q} `);
}

/** Fraction of the source image cut away when it fills a box of a different shape. */
export function cropLoss(srcW: number, srcH: number, boxW: number, boxH: number): number {
  const a = srcW / srcH;
  const b = boxW / boxH;
  return 1 - Math.min(a, b) / Math.max(a, b);
}

function textFor(source: FieldSource, c: StoryCardContent): string | undefined {
  switch (source) {
    case "storyHeadline": return c.storyHeadline;
    case "storyLocation": return c.storyLocation;
    case "associationWebsite": return c.associationWebsite;
    case "quoteText": return c.quote?.text;
    case "speakerName": return c.quote?.speakerName;
    case "speakerRole": return c.quote?.speakerRole;
    case "impactHeading": return c.impact?.heading;
    case "impactValue": return c.impact?.value;
    case "impactDescription": return c.impact?.description;
    case "impactSourcePeriod": return c.impact?.sourcePeriod;
    case "opportunityHeadline": return c.opportunity?.headline;
    case "opportunityAction": return c.opportunity?.action;
    default: return undefined;
  }
}

const LABEL: Partial<Record<FieldSource, string>> = {
  storyHeadline: "headline",
  storyLocation: "location",
  associationWebsite: "website",
  quoteText: "quote",
  speakerName: "speaker name",
  speakerRole: "speaker role",
  impactHeading: "impact heading",
  impactValue: "impact figure",
  impactDescription: "impact description",
  impactSourcePeriod: "impact source and period",
  opportunityHeadline: "call-to-action headline",
  opportunityAction: "call to action",
};
const NEVER_SHORTEN: FieldSource[] = ["quoteText", "impactValue", "impactDescription", "impactSourcePeriod", "speakerName"];

/** Max share of a photo that may be cropped away before a person has to supply a better-shaped one. */
export const MAX_CROP_LOSS = 0.4;

export function buildComponentData(component: CanvaComponent, content: StoryCardContent, salt: Record<string, unknown> = {}): BuiltComponentData {
  const data: Record<string, AutofillValue> = {};
  const blocking: string[] = [];
  const warnings: string[] = [];
  const omitted: BuiltComponentData["omitted"] = [];
  const pages: number[] = [];
  const fieldProblems = new Map<string, string>();

  // Resolve each field and run the preflight checks.
  const values = new Map<string, AutofillValue | undefined>();
  for (const [name, spec] of Object.entries(component.fields)) {
    if (spec.type === "text") {
      const v = textFor(spec.source, content)?.trim();
      if (!v) {
        values.set(name, undefined);
        continue;
      }
      if (spec.maxChars && v.length > spec.maxChars) {
        const what = LABEL[spec.source] ?? name;
        fieldProblems.set(
          name,
          NEVER_SHORTEN.includes(spec.source)
            ? `The ${what} is ${v.length} characters; this layout fits ${spec.maxChars}. It is not shortened automatically: choose a shorter ${what === "quote" ? "verbatim excerpt" : what} or leave this card out.`
            : `The ${what} is ${v.length} characters; this layout fits ${spec.maxChars}. Shorten it.`,
        );
      }
      if (spec.source === "quoteText" && content.quote && !isVerbatim(v, content.quote.transcript)) fieldProblems.set(name, "The quote does not appear word for word in the transcript. Only verbatim quotes are used.");
      values.set(name, { type: "text", text: v });
    } else if (spec.source === "film") {
      values.set(name, content.film ? { type: "video", asset_id: content.film.assetId } : undefined);
    } else {
      const p = content.photos?.[spec.source as keyof NonNullable<StoryCardContent["photos"]>];
      if (!p) {
        values.set(name, undefined);
        continue;
      }
      const loss = spec.box ? cropLoss(p.width, p.height, spec.box.w, spec.box.h) : 0;
      if (loss > MAX_CROP_LOSS) {
        warnings.push(`${p.sourceLabel} was not placed in ${name}: ${Math.round(loss * 100)}% of it would be cropped away. Supply a better-shaped photo.`);
        values.set(name, undefined);
        continue;
      }
      if (loss > 0.05) warnings.push(`${p.sourceLabel} is cropped by ${Math.round(loss * 100)}% to fit ${name}; check nothing important is cut off.`);
      values.set(name, { type: "image", asset_id: p.assetId });
    }
  }

  const keep = new Set<string>();
  for (const page of component.pages) {
    const missing = page.requires.filter((f) => !values.get(f));
    const problems = page.fields.map((f) => fieldProblems.get(f)).filter((x): x is string => !!x);
    if (missing.length || problems.length) {
      const reason = missing.length ? `No approved ${missing.map((f) => LABEL[component.fields[f]!.source] ?? f).join(", ")} for this story.` : problems.join(" ");
      if (page.essential) blocking.push(`${page.role}: ${reason}`);
      else omitted.push({ page: page.index, role: page.role, reason });
      if (problems.length && !page.essential) warnings.push(...problems);
      continue;
    }
    pages.push(page.index);
    for (const f of page.fields) keep.add(f);
  }

  // Every text field is sent: blank unless its page is kept. Images only when kept and present.
  for (const [name, spec] of Object.entries(component.fields)) {
    const v = values.get(name);
    if (spec.type === "text") data[name] = { type: "text", text: keep.has(name) && v?.type === "text" ? v.text : "" };
    else if (v && keep.has(name)) data[name] = v;
  }
  if (!component.pages.length) for (const [name, v] of values) if (v) data[name] = v;

  const inputHash = createHash("sha256")
    .update(JSON.stringify({ c: component.key, v: component.version, data: Object.entries(data).sort(([a], [b]) => a.localeCompare(b)), salt }))
    .digest("hex");
  return { data, pages, omitted, blocking, warnings, inputHash };
}

// ------------------------------------------------------------------ post-generation layout check

export interface RgbImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Decode a PNG/JPEG to raw RGB with the system FFmpeg (no image library needed). */
export async function decodeImage(path: string): Promise<RgbImage> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", path]);
  const [width, height] = stdout.trim().split(",").map(Number) as [number, number];
  const raw = await new Promise<Buffer>((resolve, reject) => {
    execFile("ffmpeg", ["-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: width * height * 3 + 1024 }, (e, out) => (e ? reject(e) : resolve(out)));
  });
  return { width, height, data: new Uint8Array(raw) };
}

export interface LayoutProblem {
  zone: GuardZone;
  /** Share of the zone's pixels that are not background. */
  coverage: number;
}

/**
 * Overflow check on one exported page: every guard zone must be (almost) plain background.
 * The image is scaled to the component size if it was exported at another size.
 */
export function checkGuardZones(img: RgbImage, page: PageSpec, size: { w: number; h: number }, tolerance = 60, maxCoverage = 0.002): LayoutProblem[] {
  const sx = img.width / size.w;
  const sy = img.height / size.h;
  const at = (x: number, y: number) => {
    const i = (Math.min(img.height - 1, Math.round(y * sy)) * img.width + Math.min(img.width - 1, Math.round(x * sx))) * 3;
    return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!] as const;
  };
  const bg = at(page.backgroundSample.x, page.backgroundSample.y);
  const out: LayoutProblem[] = [];
  for (const z of page.guardZones) {
    let n = 0;
    let off = 0;
    for (let y = z.y; y < z.y + z.h; y += 2)
      for (let x = z.x; x < z.x + z.w; x += 2) {
        const p = at(x, y);
        n++;
        if (Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > tolerance) off++;
      }
    const coverage = n ? off / n : 0;
    if (coverage > maxCoverage) out.push({ zone: z, coverage });
  }
  return out;
}
