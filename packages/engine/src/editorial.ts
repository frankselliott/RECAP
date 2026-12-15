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
    title: z.string().describe("ON-SCREEN text viewers will see: a short, warm line that matches the stated desired outcome, in the story's own words. No facts that are not in the transcript, and never a note to the editor."),
    subtitle: z.string().nullable(),
  }),
  editorNotes: z
    .array(z.string())
    .describe("PRIVATE notes for the editor, never shown on screen: accuracy concerns, missing evidence, claims that need a source, and anything the editor must check before approval."),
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
    // Whole sentences only: start where a sentence starts and stop where one ends, extending
    // into the next unused unit or trimming back when needed. Never end on "...that makes the".
    const span = wholeSentences(us, a.i, b.i, used);
    if (!span) return issues.push(`Excerpt ${k + 1} could not be cut on whole sentences; dropped.`);
    if (span.from !== a.i || span.to !== b.i) issues.push(`Excerpt ${k + 1} was adjusted to start and end on whole sentences.`);
    const range = us.slice(span.from, span.to + 1);
    if (range.some((u) => used.has(u.id))) return issues.push(`Excerpt ${k + 1} repeats words already used; dropped.`);
    range.forEach((u) => used.add(u.id));
    const words = range.flatMap((u) => u.words);
    const prevEnd = us[span.from - 1]?.end ?? 0;
    const nextStart = us[span.to + 1]?.start ?? interviewById.get(a.assetId)!.asset.durationSec;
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

  // The planner's suggestions first, then a hard rule: supporting footage over every join
  // between excerpts and for at least a third of the film, whenever footage was supplied.
  const wanted: Array<{ excerptId: string; s: SupportingInput; startSec?: number; purpose: string }> = [];
  sel.broll.forEach((b, k) => {
    const s = supportingById.get(b.assetId);
    const exId = excerptIdByIndex.get(b.excerptIndex);
    if (!s) return issues.push(`Supporting shot ${k + 1} refers to footage that was not supplied; dropped.`);
    if (!exId) return issues.push(`Supporting shot ${k + 1} points at an excerpt that was dropped; dropped.`);
    if (s.asset.durationSec < 1.2) return issues.push(`Supporting shot ${k + 1} is too short to use; dropped.`);
    wanted.push({ excerptId: exId, s, startSec: b.startSec, purpose: b.purpose });
  });
  const firstForSpeaker = new Set<string>();
  const seenSpeaker = new Set<string>();
  for (const e of excerpts) if (!seenSpeaker.has(e.assetId)) (seenSpeaker.add(e.assetId), firstForSpeaker.add(e.id));
  const broll = coverWithBroll(excerpts, firstForSpeaker, wanted, input.supporting.filter((s) => s.asset.durationSec >= 1.5));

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
    // Nothing written for the editor reaches the film: the planner's end card is used only when
    // every word passes the on-screen check; otherwise the story's own title stands in.
    endCard: (() => {
      if (input.story.callToAction) {
        const c = input.story.callToAction;
        return { title: clip(c.title, 80), ...(c.subtitle ? { subtitle: clip(c.subtitle, 120) } : {}) };
      }
      const allowed = onScreenVocabulary(input);
      const title = safeOnScreen(sel.endCard.title, allowed) ? sel.endCard.title : input.story.title;
      if (title !== sel.endCard.title) issues.push("The suggested end card read like a note for the editor, so the story title is used instead.");
      const sub = sel.endCard.subtitle && safeOnScreen(sel.endCard.subtitle, allowed) ? sel.endCard.subtitle : undefined;
      return { title: clip(title, 80), ...(sub ? { subtitle: clip(sub, 120) } : {}) };
    })(),
    ...(input.disclosure ? { disclosure: input.disclosure } : {}),
  };
  return { plan, selection: sel, issues, provenance: planner };
}

const SENTENCE_END = /[.!?।]["')\]]?$/;

/** True when a transcript carries sentence punctuation (some providers return bare words). */
export function isPunctuated(words: Word[]): boolean {
  if (words.length < 20) return words.some((w) => SENTENCE_END.test(w.text));
  return words.filter((w) => SENTENCE_END.test(w.text)).length >= words.length / 60;
}

/**
 * Adjust a unit range so it starts at the beginning of a sentence and ends at the end of one.
 * With unpunctuated transcripts a clear pause stands in for the full stop.
 */
export function wholeSentences(us: SpeechUnit[], from: number, to: number, used: Set<string> = new Set()): { from: number; to: number } | null {
  const punct = isPunctuated(us.flatMap((u) => u.words));
  const ends = (i: number) => {
    const u = us[i]!;
    if (punct) return SENTENCE_END.test(u.text.trim());
    const next = us[i + 1];
    return !next || next.start - u.end >= 0.6;
  };
  const free = (i: number) => i >= 0 && i < us.length && !used.has(us[i]!.id);
  let a = from;
  let b = to;
  // Start: the unit before must end a sentence.
  if (a > 0 && !ends(a - 1)) {
    let k = a - 1;
    while (k > 0 && !ends(k - 1) && a - k < 3 && free(k)) k--;
    if (free(k) && (k === 0 || ends(k - 1))) a = k;
    else {
      let f = a;
      while (f <= b && !ends(f)) f++;
      if (f >= b) return null;
      a = f + 1;
    }
  }
  // End: extend forward up to three units, otherwise trim back.
  if (!ends(b)) {
    let k = b;
    while (k + 1 < us.length && k - b < 3 && free(k + 1) && !ends(k)) k++;
    if (ends(k)) b = k;
    else {
      let t = b - 1;
      while (t >= a && !ends(t)) t--;
      if (t < a) return null;
      b = t;
    }
  }
  return { from: a, to: b };
}

/** Lay out supporting footage inside one excerpt: windows of up to 4.5 s with speaker gaps between. */
function layoutWindows(len: number, startAt: number, n: number): Array<{ offset: number; len: number }> {
  const tail = 0.8;
  const gap = 2.0;
  const out: Array<{ offset: number; len: number }> = [];
  let at = startAt;
  for (let i = 0; i < n; i++) {
    const w = Math.min(4.5, len - tail - at);
    if (w < 1.5) break;
    out.push({ offset: r3(at), len: r3(w) });
    at += w + gap;
  }
  return out;
}

export function coverWithBroll(
  excerpts: EditorialPlan["excerpts"],
  firstForSpeaker: Set<string>,
  wanted: Array<{ excerptId: string; s: SupportingInput; startSec?: number; purpose: string }>,
  pool: SupportingInput[],
): NonNullable<EditorialPlan["broll"]> {
  if (!pool.length && !wanted.length) return [];
  const len = (e: (typeof excerpts)[number]) => e.sourceOut - e.sourceIn;
  // A new speaker is seen (and named) before anything covers them; later excerpts open on footage
  // so the join between two parts of an interview is never a jump cut.
  const startAt = (e: (typeof excerpts)[number]) => (firstForSpeaker.has(e.id) ? Math.max(Math.min(3.4, len(e) - 2.0), len(e) * 0.35) : 0);
  const slots = new Map<string, Array<{ s: SupportingInput; startSec?: number; purpose: string }>>(excerpts.map((e) => [e.id, []]));
  for (const w of wanted) slots.get(w.excerptId)!.push({ s: w.s, ...(w.startSec !== undefined ? { startSec: w.startSec } : {}), purpose: w.purpose });
  const uses = new Map<string, number>();
  const nextFiller = () => {
    const s = [...pool].sort((x, y) => (uses.get(x.asset.id) ?? 0) - (uses.get(y.asset.id) ?? 0))[0];
    return s ? { s, purpose: s.description } : undefined;
  };
  excerpts.forEach((e, k) => {
    if (k > 0 && !firstForSpeaker.has(e.id) && !slots.get(e.id)!.length) {
      const f = nextFiller();
      if (f) {
        slots.get(e.id)!.push(f);
        uses.set(f.s.asset.id, (uses.get(f.s.asset.id) ?? 0) + 1);
      }
    }
  });
  const covered = () => excerpts.reduce((sum, e) => sum + layoutWindows(len(e), startAt(e), slots.get(e.id)!.length).reduce((s, w) => s + w.len, 0), 0);
  const total = excerpts.reduce((s, e) => s + len(e), 0);
  for (let guard = 0; guard < 40 && pool.length && covered() < total / 3; guard++) {
    // Add to the excerpt with the most uncovered speaker time that still has room.
    const room = excerpts
      .map((e) => ({ e, fits: layoutWindows(len(e), startAt(e), slots.get(e.id)!.length + 1).length > slots.get(e.id)!.length }))
      .filter((r) => r.fits)
      .sort((x, y) => len(y.e) - slots.get(y.e.id)!.length * 6.5 - (len(x.e) - slots.get(x.e.id)!.length * 6.5));
    const target = room[0]?.e;
    const f = nextFiller();
    if (!target || !f) break;
    slots.get(target.id)!.push(f);
    uses.set(f.s.asset.id, (uses.get(f.s.asset.id) ?? 0) + 1);
  }
  const placed: NonNullable<EditorialPlan["broll"]> = [];
  const taken = new Map<string, number>();
  for (const e of excerpts) {
    const ws = layoutWindows(len(e), startAt(e), slots.get(e.id)!.length);
    ws.forEach((w, i) => {
      const slot = slots.get(e.id)![i]!;
      const dur = slot.s.asset.durationSec;
      const n = taken.get(slot.s.asset.id) ?? 0;
      taken.set(slot.s.asset.id, n + 1);
      const L = Math.min(w.len, dur);
      // Reuse of a clip moves on through it rather than repeating the same frames.
      const start = slot.startSec !== undefined && n === 0 ? slot.startSec : (n * 4.5) % Math.max(0.001, dur - L);
      const sIn = r3(Math.min(Math.max(0, start), Math.max(0, dur - L)));
      placed.push({ id: `b${placed.length + 1}`, assetId: slot.s.asset.id, sourceIn: sIn, sourceOut: r3(sIn + L), supportsExcerptId: e.id, offsetSec: w.offset, purpose: clip(slot.purpose, 300), framing: (slot.s.asset.height ?? 0) > (slot.s.asset.width ?? 0) ? "fit" : "fill" });
    });
  }
  return placed;
}

const EDITOR_WORDS = /\b(hold|holding|until|editor|editors|placeholder|todo|tbc|tbd|verify|verified|check|checking|interview|transcript|footage|stand-?in|re-?shoot|approval|approve|draft|note|replace|missing|correct|wrong|clip|excerpt|planner|brief)\b/i;
const CTA_WORDS = new Set("thinking considering ask association member members help support plan planning learn find more contact talk visit join discover read watch share story stories together next step steps today talk reach out speak with start started find your our how what why about could here".split(" "));

function onScreenVocabulary(input: PlanningInput): Set<string> {
  const text = [input.story.title, input.story.whatIsHappening, input.story.audience, input.story.desiredOutcome, input.story.knownFacts ?? "", ...input.interviews.map((i) => i.transcript.words.map((w) => w.text).join(" "))].join(" ");
  return new Set((text.toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) ?? []).map((w) => w.replace(/'s$/, "")));
}

/** On-screen text may only use words from the brief, the interview or plain call-to-action words. */
export function safeOnScreen(text: string, allowed: Set<string>): boolean {
  if (!text.trim() || EDITOR_WORDS.test(text)) return false;
  const words = (text.toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) ?? []).map((w) => w.replace(/'s$/, ""));
  // One unfamiliar word is fine ("finance"); a sentence of them is the planner talking to itself.
  const unknown = words.filter((w) => !(w.length < 4 || STOP.has(w) || CTA_WORDS.has(w) || allowed.has(w) || allowed.has(w.replace(/s$/, "")) || allowed.has(`${w}s`)));
  return unknown.length <= 1;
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
/** Shorten at a word boundary, never mid-word. */
const clip = (s: string, n: number) => {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > n * 0.5 ? cut.slice(0, sp) : cut).trimEnd().replace(/[,;:.-]+$/, "")}…`;
};

const STOP = new Set("about after again also because been before being between both could does doing during each from further have having here into just like made make more most much other over same should some such than that their them then there these they this those through under until very were what when where which while will with would your yours ours just story film filmed filming people illustrative demonstration fictional example".split(" "));
/** Distinctive lower-case words from the brief, used to rank passages and to check the footage fits. */
export function storyTerms(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[\p{L}][\p{L}'-]{3,}/gu) ?? []).map((w) => w.replace(/'s$/, "")).filter((w) => !STOP.has(w)));
}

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
- Lead with the clearest statement of the situation. Prefer concrete, first-hand statements over general ones. Keep each excerpt a complete thought that starts and ends on a whole sentence.
- Place supporting footage over words it illustrates. Footage will also cover every join between excerpts and at least a third of the film, so suggest the best match for each excerpt.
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
    // Shape a story rather than a sampler: an introduction first, then the passages that speak
    // most to the brief (kept in interview order and joined into runs where sentences follow on),
    // and a closing line that looks forward or gives advice. Aims for the format's ideal length.
    const purposes = f.structure.map((s) => s.purpose);
    const dur = (u: SpeechUnit) => u.end - u.start;
    const available = units.reduce((s, u) => s + dur(u), 0);
    const target = Math.min(f.targetDurationSec.ideal, available);
    const terms = storyTerms(`${input.story.title} ${input.story.whatIsHappening} ${input.story.desiredOutcome}`);
    const hits = (u: SpeechUnit) => [...terms].filter((t) => u.text.toLowerCase().includes(t)).length;
    const score = (u: SpeechUnit) => hits(u) * 2 + (dur(u) >= 3 && dur(u) <= 15 ? 1 : 0) - (/^(and|but|so|because|or)\b/i.test(u.text.trim()) ? 1 : 0);
    const INTRO = /\b(my name|i'm|i am|i work|we are|we're|our (company|business|team)|i run|i manage)\b/i;
    const CLOSE = /\b(advice|would tell|recommend|next|future|hope|plan to|going to|should|anyone)\b/i;
    const opening = units.slice(0, Math.max(1, Math.ceil(units.length / 3))).find((u) => INTRO.test(u.text)) ?? units[0]!;
    const late = units.slice(Math.floor(units.length / 2)).filter((u) => u !== opening);
    const closing = late.filter((u) => CLOSE.test(u.text)).sort((a, b) => score(b) - score(a))[0] ?? late[late.length - 1];
    const chosen = new Set<SpeechUnit>([opening, ...(closing ? [closing] : [])]);
    let total = [...chosen].reduce((s, u) => s + dur(u), 0);
    for (const u of units.filter((x) => !chosen.has(x)).sort((a, b) => score(b) - score(a) || a.start - b.start)) {
      if (total >= target) break;
      if (total + dur(u) > target * 1.15 && total >= f.targetDurationSec.min) continue;
      chosen.add(u);
      total += dur(u);
    }
    // Interview order in the middle, joined into runs where sentences follow each other.
    const middle = units.filter((u) => chosen.has(u) && u !== opening && u !== closing);
    const runs: SpeechUnit[][] = [];
    for (const u of middle) {
      const last = runs[runs.length - 1];
      const prev = last?.[last.length - 1];
      if (prev && units.indexOf(u) === units.indexOf(prev) + 1 && last!.length < 3) last!.push(u);
      else runs.push([u]);
    }
    const midPurposes = purposes.filter((p) => p !== "opening" && p !== "practical-advice" && p !== "outcome");
    const excerpts: Selection["excerpts"] = [
      { fromUnit: opening.id, toUnit: opening.id, purpose: "opening", why: INTRO.test(opening.text) ? "The speaker introduces themselves" : "Earliest complete statement" },
      ...runs.map((r, k) => ({ fromUnit: r[0]!.id, toUnit: r[r.length - 1]!.id, purpose: midPurposes[Math.min(k, midPurposes.length - 1)] ?? "explanation", why: hits(r[0]!) ? "Speaks directly to the brief" : "Complete passage that carries the story on" })),
      ...(closing ? [{ fromUnit: closing.id, toUnit: closing.id, purpose: /advice|recommend|would tell|should|anyone/i.test(closing.text) ? ("practical-advice" as const) : ("outcome" as const), why: CLOSE.test(closing.text) ? "Looks forward or gives advice: a natural ending" : "Last complete statement" }] : []),
    ];
    const picks = excerpts;
    const sel: Selection = {
      centralQuestion: f.centralQuestionPrompt,
      angle: "Rule-based draft: an introduction, the passages that mention the brief's subject most, and a closing line. An editor or the AI planner should refine the selection.",
      excerpts,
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
