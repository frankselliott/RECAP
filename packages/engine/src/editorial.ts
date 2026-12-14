import { z } from "zod";
import type { EditorialPlan } from "./assemble.js";
import { FORMATS, type FormatId } from "./formats.js";
import type { Asset, BrandProfile } from "./schema.js";
import type { Transcript, Word } from "./transcribe.js";

/**
 * Editorial selection.
 *
 * The planner (AI or rule-based) never writes quotes or timecodes. It sees each
 * interview as numbered speech units built from the timed transcript and
 * chooses RANGES OF UNITS. This module turns those choices into exact source
 * times and verbatim transcript text, so a first cut can only ever contain
 * words the speaker actually said, cut on word boundaries.
 */

export const PURPOSES = ["opening", "context", "challenge", "evidence", "explanation", "outcome", "practical-advice"] as const;

export interface StoryContext {
  storyId: string;
  associationId: string;
  title: string;
  format: FormatId;
  whatIsHappening: string;
  audience: string;
  desiredOutcome: string;
  knownFacts?: string;
  sensitivities?: string;
  /** The association's own confirmed call to action, used verbatim for the end card when given. */
  callToAction?: { title: string; subtitle?: string };
  language?: string;
}

export interface SpeechUnit {
  id: string;
  assetId: string;
  start: number;
  end: number;
  text: string;
  words: Word[];
}

export interface InterviewInput {
  asset: Asset;
  speaker: { name: string; role?: string };
  transcript: Transcript;
}

export interface SupportingInput {
  asset: Asset;
  /** What the contributor said the clip shows, or the shot-list item it answers. */
  description: string;
  shotType?: string;
}

/** Split a timed transcript into sentence-like units (sentence end, long pause, or length cap). */
export function speechUnits(assetId: string, words: Word[], opts: { pauseSec?: number; maxWords?: number } = {}): SpeechUnit[] {
  const { pauseSec = 0.7, maxWords = 28 } = opts;
  const units: SpeechUnit[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    units.push({
      id: `${assetId}--u${units.length + 1}`,
      assetId,
      start: cur[0]!.start,
      end: cur[cur.length - 1]!.end,
      text: cur.map((w) => w.text).join(" "),
      words: cur,
    });
    cur = [];
  };
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (prev && cur.length && w.start - prev.end >= pauseSec) flush();
    cur.push(w);
    if (/[.!?।]["')\]]?$/.test(w.text) || cur.length >= maxWords) flush();
  });
  flush();
  return units;
}

// ------------------------------------------------------------------ selection

/** What a planner returns. Kept simple so it can be used as a structured-output schema. */
export const SelectionSchema = z.object({
  centralQuestion: z.string().describe("The single question this film answers, in plain language."),
  angle: z.string().describe("The proposed editorial angle in one or two sentences."),
  excerpts: z
    .array(
      z.object({
        fromUnit: z.string().describe("First speech unit id of the excerpt, exactly as given."),
        toUnit: z.string().describe("Last speech unit id of the excerpt (same interview, same or later unit)."),
        purpose: z.enum(PURPOSES),
        why: z.string().describe("Why this excerpt is in the film."),
      }),
    )
    .describe("Excerpts in the order they should play."),
  broll: z
    .array(
      z.object({
        assetId: z.string(),
        excerptIndex: z.number().int().describe("0-based index into excerpts that this footage illustrates."),
        startSec: z.number().describe("Where in the clip to start, in seconds. Use 0 if unsure."),
        purpose: z.string().describe("What the viewer should understand from this shot while the words play."),
      }),
    )
    .describe("Supporting footage laid over the words it illustrates. Only use footage that matches what is being said."),
  coldOpenAssetId: z.string().nullable().describe("Optional supporting clip to establish the place before anyone speaks, or null."),
  endCard: z.object({
    title: z.string().describe("Short call to action that matches the stated desired outcome. No facts that are not in the transcript."),
    subtitle: z.string().nullable(),
  }),
  editorNotes: z
    .array(z.string())
    .describe("Accuracy concerns, missing evidence, claims that need a source, and anything the editor must check before approval."),
});
export type Selection = z.infer<typeof SelectionSchema>;

export interface PlanResult {
  plan: EditorialPlan;
  selection: Selection;
  /** Problems found turning the selection into a plan (dropped items etc.). */
  issues: string[];
  /** For the review screen: which planner produced this, and its caveats. */
  provenance: { planner: string; model?: string; editorNotes: string[] };
}

export interface PlanningInput {
  story: StoryContext;
  brand: BrandProfile;
  output: EditorialPlan["output"];
  interviews: InterviewInput[];
  supporting: SupportingInput[];
  disclosure?: string;
}

/**
 * Turn unit ranges into an assembler plan: exact source ranges with small,
 * neighbour-safe handles, verbatim transcript text and word timings.
 */
export function planFromSelection(input: PlanningInput, sel: Selection, planner: PlanResult["provenance"]): PlanResult {
  const issues: string[] = [];
  const unitsByAsset = new Map<string, SpeechUnit[]>();
  for (const iv of input.interviews) unitsByAsset.set(iv.asset.id, speechUnits(iv.asset.id, iv.transcript.words));
  const unitIndex = new Map<string, { assetId: string; i: number }>();
  for (const [assetId, us] of unitsByAsset) us.forEach((u, i) => unitIndex.set(u.id, { assetId, i }));
  const interviewById = new Map(input.interviews.map((iv) => [iv.asset.id, iv]));
  const supportingById = new Map(input.supporting.map((s) => [s.asset.id, s]));

  const used = new Set<string>();
  const excerpts: EditorialPlan["excerpts"] = [];
  const excerptIdByIndex = new Map<number, string>();
  sel.excerpts.forEach((ex, k) => {
    const a = unitIndex.get(ex.fromUnit);
    const b = unitIndex.get(ex.toUnit);
    if (!a || !b) return issues.push(`Excerpt ${k + 1} refers to a speech unit that does not exist; dropped.`);
    if (a.assetId !== b.assetId || b.i < a.i) return issues.push(`Excerpt ${k + 1} spans interviews or runs backwards; dropped.`);
    const us = unitsByAsset.get(a.assetId)!;
    const range = us.slice(a.i, b.i + 1);
    if (range.some((u) => used.has(u.id))) return issues.push(`Excerpt ${k + 1} repeats words already used; dropped.`);
    range.forEach((u) => used.add(u.id));
    const words = range.flatMap((u) => u.words);
    const prevEnd = us[a.i - 1]?.end ?? 0;
    const nextStart = us[b.i + 1]?.start ?? interviewById.get(a.assetId)!.asset.durationSec;
    // Handles: a breath before, a beat after, never into the neighbouring words.
    const sourceIn = r3(Math.max(prevEnd + 0.02, words[0]!.start - 0.12, 0));
    const sourceOut = r3(Math.min(nextStart - 0.02, words[words.length - 1]!.end + 0.18, interviewById.get(a.assetId)!.asset.durationSec));
    const id = `ex${excerpts.length + 1}`;
    excerptIdByIndex.set(k, id);
    excerpts.push({
      id,
      assetId: a.assetId,
      sourceIn,
      sourceOut,
      purpose: ex.purpose,
      transcript: words.map((w) => w.text).join(" "),
      language: interviewById.get(a.assetId)!.transcript.language,
      words: words.map((w) => ({ start: w.start, end: w.end, text: w.text })),
    });
  });
  if (!excerpts.length) throw new PlanningError("No usable excerpts were selected.", issues);

  const broll: NonNullable<EditorialPlan["broll"]> = [];
  sel.broll.forEach((b, k) => {
    const s = supportingById.get(b.assetId);
    const exId = excerptIdByIndex.get(b.excerptIndex);
    if (!s) return issues.push(`Supporting shot ${k + 1} refers to footage that was not supplied; dropped.`);
    if (!exId) return issues.push(`Supporting shot ${k + 1} points at an excerpt that was dropped; dropped.`);
    const dur = s.asset.durationSec;
    const len = Math.min(5, dur);
    if (len < 1.2) return issues.push(`Supporting shot ${k + 1} is too short to use; dropped.`);
    const start = r3(Math.min(Math.max(0, b.startSec), dur - len));
    const vertical = s.asset.height > s.asset.width;
    broll.push({ id: `b${broll.length + 1}`, assetId: s.asset.id, sourceIn: start, sourceOut: r3(start + len), supportsExcerptId: exId, purpose: b.purpose, framing: vertical ? "fit" : "fill" });
  });

  let coldOpen: EditorialPlan["coldOpen"];
  if (sel.coldOpenAssetId) {
    const s = supportingById.get(sel.coldOpenAssetId);
    if (s && s.asset.durationSec >= 2) coldOpen = { assetId: s.asset.id, sourceIn: 0, sourceOut: r3(Math.min(3.5, s.asset.durationSec)), purpose: "Establish the place before anyone speaks" };
    else issues.push("Opening shot was not usable; the film starts on the speaker.");
  }

  const assets = [...input.interviews.map((i) => i.asset), ...input.supporting.map((s) => s.asset)];
  const plan: EditorialPlan = {
    storyId: input.story.storyId,
    associationId: input.story.associationId,
    title: input.story.title,
    brand: input.brand,
    output: input.output,
    assets,
    speakers: input.interviews.map((i) => ({ assetId: i.asset.id, name: i.speaker.name, ...(i.speaker.role ? { role: i.speaker.role } : {}) })),
    ...(coldOpen ? { coldOpen } : {}),
    excerpts,
    broll,
    // A confirmed association call to action always wins over the planner's suggestion.
    endCard: (() => {
      const e = input.story.callToAction ?? { title: sel.endCard.title, subtitle: sel.endCard.subtitle ?? undefined };
      return { title: clip(e.title, 80), ...(e.subtitle ? { subtitle: clip(e.subtitle, 120) } : {}) };
    })(),
    ...(input.disclosure ? { disclosure: input.disclosure } : {}),
  };
  return { plan, selection: sel, issues, provenance: planner };
}

export class PlanningError extends Error {
  constructor(
    message: string,
    public readonly issues: string[] = [],
  ) {
    super(message);
  }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

// ------------------------------------------------------------------ planners

export interface Planner {
  readonly name: string;
  plan(input: PlanningInput): Promise<PlanResult>;
}

/** Build the material the planner sees: numbered units per interview and described footage. */
export function plannerBriefing(input: PlanningInput): string {
  const f = FORMATS[input.story.format];
  const lines: string[] = [];
  lines.push(`STORY FORMAT: ${f.name}. ${f.summary}`);
  lines.push(`Central question for this format: ${f.centralQuestionPrompt}`);
  lines.push(`Suggested shape (adapt to what was actually said; skip optional parts if the material does not support them):`);
  f.structure.forEach((s) => lines.push(`- ${s.purpose}${s.optional ? " (optional)" : ""}: ${s.guidance}`));
  lines.push(`Accuracy risks for this format: ${f.accuracyRisks.join(" ")}`);
  lines.push(`Target length: about ${f.targetDurationSec.ideal}s of speech, no more than ${f.targetDurationSec.max}s.`);
  lines.push("");
  lines.push(`WHAT IS HAPPENING: ${input.story.whatIsHappening}`);
  lines.push(`WHO NEEDS TO HEAR IT: ${input.story.audience}`);
  lines.push(`WHAT SHOULD HAPPEN AS A RESULT: ${input.story.desiredOutcome}`);
  if (input.story.knownFacts) lines.push(`KNOWN FACTS (supplied by the association, not yet verified by RECAP): ${input.story.knownFacts}`);
  if (input.story.sensitivities) lines.push(`SENSITIVITIES: ${input.story.sensitivities}`);
  if (input.story.callToAction) lines.push(`END CARD (the association's confirmed call to action; use it exactly): ${input.story.callToAction.title}${input.story.callToAction.subtitle ? ` / ${input.story.callToAction.subtitle}` : ""}`);
  lines.push("");
  for (const iv of input.interviews) {
    lines.push(`INTERVIEW ${iv.asset.id}: ${iv.speaker.name}${iv.speaker.role ? `, ${iv.speaker.role}` : ""} (language ${iv.transcript.language})`);
    for (const u of speechUnits(iv.asset.id, iv.transcript.words)) {
      lines.push(`[${u.id}] (${u.start.toFixed(1)}-${u.end.toFixed(1)}s) ${u.text}`);
    }
    lines.push("");
  }
  lines.push("SUPPORTING FOOTAGE:");
  if (!input.supporting.length) lines.push("(none supplied; the film will use the interview only)");
  for (const s of input.supporting) {
    lines.push(`- ${s.asset.id}: ${s.description}${s.shotType ? ` [${s.shotType}]` : ""}, ${s.asset.durationSec.toFixed(1)}s, ${s.asset.width}x${s.asset.height}`);
  }
  return lines.join("\n");
}

export const PLANNER_SYSTEM = `You are an experienced documentary producer and editor preparing a private FIRST CUT for an editor to review. You work for a national clean energy association; the film is told in the association's own voice.

Your job is selection and order only:
- Choose excerpts as ranges of the numbered speech units provided. Never paraphrase, merge or rewrite what people said; the system will use their exact words.
- Lead with the clearest statement of the situation. Prefer concrete, first-hand statements over general ones. Keep each excerpt a complete thought.
- Place supporting footage only over words it genuinely illustrates. If no footage fits, use none. Do not use the same clip twice.
- Do not invent facts. The end card must be a modest call to action consistent with the stated desired outcome and must not introduce new claims, figures or names.
- Anything a speaker states as a figure, a result, or a criticism of a named organisation goes in editorNotes as needing verification.
- If the material cannot support an honest film (e.g. the speaker never addresses the central question), say so clearly in editorNotes and choose the most honest short selection available.`;

/** Rule-based planner: no AI, deterministic. Used when no AI key is configured and in tests. */
export class RuleBasedPlanner implements Planner {
  readonly name = "rule-based";
  async plan(input: PlanningInput): Promise<PlanResult> {
    const f = FORMATS[input.story.format];
    if (!input.interviews.length) throw new PlanningError("At least one interview is needed for a first cut.");
    // Use the interview with the most usable speech (a mislabelled silent clip must not win by coming first).
    const usable = (iv: (typeof input.interviews)[number]) => speechUnits(iv.asset.id, iv.transcript.words).filter((u) => u.words.length >= 4 && u.end - u.start >= 1.5);
    const units = input.interviews.map(usable).reduce((best, u) => (u.reduce((s, x) => s + x.end - x.start, 0) > best.reduce((s, x) => s + x.end - x.start, 0) ? u : best), [] as SpeechUnit[]);
    if (!units.length) throw new PlanningError("The interview has no complete statements long enough to use.");
    // Spread picks across the interview to follow its arc, staying near the ideal length.
    const purposes = f.structure.map((s) => s.purpose);
    const target = Math.min(f.targetDurationSec.ideal, units.reduce((s, u) => s + (u.end - u.start), 0));
    const picks: SpeechUnit[] = [];
    let total = 0;
    const n = Math.max(1, Math.min(purposes.length, units.length));
    for (let k = 0; k < n && total < target; k++) {
      const u = units[Math.round((k * (units.length - 1)) / Math.max(1, n - 1))]!;
      if (picks.includes(u)) continue;
      picks.push(u);
      total += u.end - u.start;
    }
    const sel: Selection = {
      centralQuestion: f.centralQuestionPrompt,
      angle: "Rule-based draft: evenly spaced complete statements in interview order. An editor or the AI planner should refine the selection.",
      excerpts: picks.map((u, k) => ({ fromUnit: u.id, toUnit: u.id, purpose: purposes[Math.min(k, purposes.length - 1)] ?? "explanation", why: "Evenly spaced complete statement" })),
      broll: input.supporting
        .filter((s) => s.asset.durationSec >= 1.5)
        .slice(0, Math.max(0, picks.length - 1))
        .map((s, k) => ({ assetId: s.asset.id, excerptIndex: Math.min(k + 1, picks.length - 1), startSec: 0, purpose: s.description })),
      coldOpenAssetId: null,
      endCard: input.story.callToAction ? { title: clip(input.story.callToAction.title, 80), subtitle: input.story.callToAction.subtitle ? clip(input.story.callToAction.subtitle, 120) : null } : { title: clip(input.story.title, 80), subtitle: null },
      editorNotes: ["Rule-based selection made without AI: it does not judge relevance or accuracy. Review every excerpt."],
    };
    return planFromSelection(input, sel, { planner: this.name, editorNotes: sel.editorNotes });
  }
}

/**
 * Uses the primary planner (Claude) and, if it fails for any reason (outage, rate limit, bad key,
 * refusal, cut-off answer), makes the rule-based draft instead and says so in the editor notes,
 * so a provider problem delays nothing. Missing material is not a provider problem: when the
 * rule-based planner also cannot plan, its PlanningError is what the editor sees.
 */
export class FallbackPlanner implements Planner {
  readonly name: string;
  constructor(
    private readonly primary: Planner,
    private readonly fallback: Planner = new RuleBasedPlanner(),
    private readonly log: (msg: string) => void = () => {},
  ) {
    this.name = `${primary.name}|${fallback.name}`;
  }
  async plan(input: PlanningInput): Promise<PlanResult> {
    try {
      return await this.primary.plan(input);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      this.log(`primary planner ${this.primary.name} failed, using ${this.fallback.name}: ${why}`);
      const r = await this.fallback.plan(input);
      const note = `AI selection was unavailable (${why.replace(/\s+/g, " ").slice(0, 160)}), so this is the rule-based draft. Make the first cut again later for an AI selection, or edit this one.`;
      return { ...r, provenance: { ...r.provenance, editorNotes: [note, ...r.provenance.editorNotes] } };
    }
  }
}
