import { z } from "zod";
import { BrandProfileSchema, OutputSchema, type Asset, type EdlInput } from "./schema.js";

/**
 * Editorial plan: what the AI (or an editor) decides. Which excerpts, in what
 * order, and which supporting footage illustrates which words. The assembler
 * turns it into a precise EDL using fixed documentary conventions, so the AI
 * never computes timecodes for the timeline itself.
 */

const id = z.string().regex(/^[A-Za-z0-9_-]+$/).min(1).max(80);

const WordSchema = z.object({ start: z.number().nonnegative(), end: z.number().nonnegative(), text: z.string().min(1) }).strict();

export const ExcerptSchema = z
  .object({
    id,
    assetId: id,
    sourceIn: z.number().nonnegative(),
    sourceOut: z.number().positive(),
    purpose: z.enum(["opening", "context", "challenge", "evidence", "explanation", "outcome", "practical-advice"]),
    transcript: z.string().min(1),
    language: z.string().min(2),
    /** Word timings in SOURCE time, from the transcription provider. */
    words: z.array(WordSchema).optional(),
  })
  .strict();
export type Excerpt = z.infer<typeof ExcerptSchema>;

export const BrollPlacementSchema = z
  .object({
    id,
    assetId: id,
    sourceIn: z.number().nonnegative(),
    sourceOut: z.number().positive(),
    supportsExcerptId: id,
    /** Seconds after the excerpt starts. Defaults to a convention-based position. */
    offsetSec: z.number().nonnegative().optional(),
    purpose: z.string().min(1).max(300),
    framing: z.enum(["fill", "fit"]).default("fill"),
    focusX: z.number().min(0).max(1).default(0.5),
    focusY: z.number().min(0).max(1).default(0.5),
    natSound: z.boolean().default(true),
  })
  .strict();

/**
 * A recorded voiceover line: narration that opens the film (before the first interview answer)
 * or closes it (before the end card). It plays over the listed pictures, never over a face,
 * because nobody on screen is speaking it.
 */
export const VoiceoverPlacementSchema = z
  .object({
    id,
    assetId: id,
    sourceIn: z.number().nonnegative(),
    sourceOut: z.number().positive(),
    position: z.enum(["opening", "closing"]),
    transcript: z.string().min(1),
    language: z.string().min(2),
    words: z.array(WordSchema).optional(),
    /** Pictures under the narration, in order. With none, a plain brand card is shown. */
    cover: z
      .array(z.object({ assetId: id, sourceIn: z.number().nonnegative(), sourceOut: z.number().positive(), framing: z.enum(["fill", "fit"]).default("fill"), purpose: z.string().max(300).optional() }).strict())
      .default([]),
  })
  .strict();
export type VoiceoverPlacement = z.input<typeof VoiceoverPlacementSchema>;

export const EditorialPlanSchema = z
  .object({
    storyId: id,
    associationId: id,
    title: z.string().min(1),
    edlVersion: z.number().int().positive().default(1),
    brand: BrandProfileSchema,
    output: OutputSchema,
    assets: z.array(z.any()).min(1),
    speakers: z.array(z.object({ assetId: id, name: z.string().min(1), role: z.string().optional() }).strict()).default([]),
    coldOpen: z
      .object({ assetId: id, sourceIn: z.number().nonnegative(), sourceOut: z.number().positive(), purpose: z.string() })
      .strict()
      .optional(),
    excerpts: z.array(ExcerptSchema).min(1),
    broll: z.array(BrollPlacementSchema).default([]),
    pauseSec: z.number().min(0).max(2).default(0.4),
    endCard: z.object({ title: z.string().min(1), subtitle: z.string().optional() }).strict(),
    disclosure: z.string().max(120).optional(),
    claimSources: z.array(z.any()).default([]),
    voiceover: z.array(VoiceoverPlacementSchema).max(4).default([]),
    music: z.object({ assetId: id, sourceIn: z.number().nonnegative().default(0), gainDb: z.number().min(-40).max(0).default(-18), duckDb: z.number().min(-30).max(0).default(-10) }).strict().optional(),
  })
  .strict();
export type EditorialPlan = z.input<typeof EditorialPlanSchema>;

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Group words (or proportionally split text) into readable caption chunks. */
export function chunkCaptions(
  ex: Excerpt,
  timelineStart: number,
  maxChars: number,
  maxLines: number,
): Array<{ start: number; end: number; text: string }> {
  const limit = maxChars * maxLines;
  const minDur = 0.9;
  const maxDur = 4.5;
  const len = ex.sourceOut - ex.sourceIn;
  type W = { start: number; end: number; text: string };
  let words: W[];
  if (ex.words?.length) {
    words = ex.words
      .filter((w) => w.end > ex.sourceIn && w.start < ex.sourceOut)
      .map((w) => ({
        start: Math.max(0, w.start - ex.sourceIn),
        end: Math.min(len, w.end - ex.sourceIn),
        text: w.text.trim(),
      }));
  } else {
    // No word timings: distribute time proportionally to character count.
    const tokens = ex.transcript.split(/\s+/).filter(Boolean);
    const totalChars = tokens.reduce((s, t) => s + t.length + 1, 0);
    let t = 0;
    words = tokens.map((tok) => {
      const d = (len * (tok.length + 1)) / totalChars;
      const w = { start: t, end: t + d, text: tok };
      t += d;
      return w;
    });
  }
  const out: W[] = [];
  let cur: W[] = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({ start: cur[0]!.start, end: cur[cur.length - 1]!.end, text: cur.map((w) => w.text).join(" ") });
    cur = [];
  };
  for (const w of words) {
    const text = [...cur, w].map((x) => x.text).join(" ");
    const dur = cur.length ? w.end - cur[0]!.start : 0;
    if (cur.length && (text.length > limit || dur > maxDur)) flush();
    cur.push(w);
    if (/[.!?।]$/.test(w.text) && w.end - cur[0]!.start >= minDur) flush();
  }
  flush();
  // No orphans: a one-word or very short tail (e.g. "roof.") joins the caption before it when the
  // pair still fits on screen and stays readable, instead of flashing up on its own.
  for (let i = out.length - 1; i > 0; i--) {
    const c = out[i]!;
    const prev = out[i - 1]!;
    const short = !c.text.includes(" ") || c.end - c.start < minDur;
    const text = `${prev.text} ${c.text}`;
    if (short && text.length <= limit && c.end - prev.start <= maxDur + 1.5 && !/[.!?।]$/.test(prev.text)) {
      out.splice(i - 1, 2, { start: prev.start, end: c.end, text });
    }
  }
  // Make captions contiguous within the excerpt, never overlapping.
  return out.map((c, i) => {
    const next = out[i + 1];
    const end = next ? Math.min(next.start, Math.max(c.end, c.start + minDur)) : Math.min(len, Math.max(c.end, c.start + minDur));
    return { start: r3(timelineStart + c.start), end: r3(timelineStart + end), text: c.text };
  });
}

/**
 * Lay out an editorial plan as an EDL:
 *  - interview audio is continuous for each excerpt, separated by short natural pauses;
 *  - the speaker is seen first, B-roll covers the words it illustrates, and the
 *    edit returns to the speaker before the excerpt ends;
 *  - B-roll natural sound sits quietly under the voice;
 *  - one lower-third on the speaker's first on-camera appearance;
 *  - a brand end card carries the call to action.
 */
export function assemble(planInput: EditorialPlan): EdlInput {
  const plan = EditorialPlanSchema.parse(planInput);
  const assets = new Map((plan.assets as Asset[]).map((a) => [a.id, a]));
  const fps = plan.output.fps;
  const snap = (t: number) => Math.round(t * fps) / fps; // frame-align all cuts
  const video: EdlInput["tracks"]["video"] = [];
  const dialogue: EdlInput["tracks"]["dialogue"] = [];
  const ambience: NonNullable<EdlInput["tracks"]["ambience"]> = [];
  const captions: NonNullable<EdlInput["captions"]> = [];
  const graphics: NonNullable<EdlInput["graphics"]> = [];
  let n = 0;
  const nid = (p: string) => `${p}${++n}`;
  let t = 0;

  const pushVideo = (clip: Omit<EdlInput["tracks"]["video"][number], "id">) => {
    if (clip.timelineEnd - clip.timelineStart < 1 / fps - 1e-6) return;
    video.push({ id: nid("vc"), ...clip });
  };

  if (plan.coldOpen) {
    const c = plan.coldOpen;
    const len = snap(Math.min(3.5, c.sourceOut - c.sourceIn));
    pushVideo({ assetId: c.assetId, sourceIn: c.sourceIn, sourceOut: r3(c.sourceIn + len), timelineStart: 0, timelineEnd: len, role: "b-roll", editorialPurpose: c.purpose });
    if (assets.get(c.assetId)?.hasAudio) {
      ambience.push({ id: nid("nat"), assetId: c.assetId, sourceIn: c.sourceIn, sourceOut: r3(c.sourceIn + len), timelineStart: 0, gainDb: -8 });
    }
    t = len;
  }

  // Narration: its own dialogue segment, over pictures (or a brand card), then a short breath.
  const layVoiceover = (vo: z.infer<typeof VoiceoverPlacementSchema>) => {
    const len = snap(vo.sourceOut - vo.sourceIn);
    if (len < 0.5) return;
    const start = snap(t);
    const did = `vo-${vo.id}`;
    dialogue.push({
      id: did,
      assetId: vo.assetId,
      sourceIn: vo.sourceIn,
      sourceOut: r3(vo.sourceIn + len),
      timelineStart: start,
      editorialPurpose: vo.position === "opening" ? "opening" : "outcome",
      transcript: vo.transcript.slice(0, 2000),
      language: vo.language,
    });
    const pause = snap(0.3);
    const total = len + pause;
    let p = 0;
    for (const c of vo.cover) {
      if (p >= total - 1e-6) break;
      const asset = assets.get(c.assetId);
      if (!asset) continue;
      const room = Math.min(c.sourceOut, asset.durationSec) - c.sourceIn;
      const l = snap(Math.min(room, total - p));
      if (l < 1 / fps) continue;
      pushVideo({ assetId: c.assetId, sourceIn: c.sourceIn, sourceOut: r3(c.sourceIn + l), timelineStart: r3(start + p), timelineEnd: r3(start + p + l), role: "b-roll", framing: c.framing, editorialPurpose: c.purpose ?? "Pictures under the voiceover" });
      p = snap(p + l);
    }
    // Not enough pictures: the rest is a plain brand card rather than a face that isn't speaking.
    if (p < total - 1e-6) pushVideo({ timelineStart: r3(start + p), timelineEnd: r3(start + total), role: "title-card", sourceIn: 0 });
    chunkCaptions({ id: vo.id, assetId: vo.assetId, sourceIn: vo.sourceIn, sourceOut: vo.sourceIn + len, purpose: "context", transcript: vo.transcript, language: vo.language, ...(vo.words ? { words: vo.words } : {}) }, start, plan.brand.captions.maxCharsPerLine, plan.brand.captions.maxLines).forEach((c) =>
      captions.push({ id: nid("cap"), start: c.start, end: c.end, text: c.text, dialogueId: did }),
    );
    t = snap(start + total);
  };
  plan.voiceover.filter((v) => v.position === "opening").forEach(layVoiceover);

  const firstSeen = new Set<string>();
  plan.excerpts.forEach((ex, k) => {
    const len = snap(ex.sourceOut - ex.sourceIn);
    const start = snap(t);
    const did = `dl-${ex.id}`;
    dialogue.push({
      id: did,
      assetId: ex.assetId,
      sourceIn: ex.sourceIn,
      sourceOut: r3(ex.sourceIn + len),
      timelineStart: start,
      editorialPurpose: ex.purpose,
      transcript: ex.transcript,
      language: ex.language,
    });

    // B-roll windows inside this excerpt.
    const firstForSpeaker = !firstSeen.has(ex.assetId);
    firstSeen.add(ex.assetId);
    // A new speaker stays on screen long enough to be introduced (lower-third) before B-roll.
    const defaultOffset = firstForSpeaker ? Math.max(Math.min(3.4, len - 2.0), len * 0.35) : Math.min(1.2, len * 0.25);
    const tail = 0.8; // return to the speaker before they finish
    let cursor = 0;
    const windows: Array<{ s: number; e: number; b: z.infer<typeof BrollPlacementSchema> }> = [];
    plan.broll
      .filter((b) => b.supportsExcerptId === ex.id)
      .forEach((b, i) => {
        const s = snap(Math.max(cursor, b.offsetSec ?? (i === 0 ? defaultOffset : cursor)));
        const maxEnd = len - tail;
        const e = snap(Math.min(maxEnd, s + (b.sourceOut - b.sourceIn)));
        if (e - s >= 1.2) {
          windows.push({ s, e, b });
          cursor = e;
        }
      });

    // A-roll fills everything not covered by B-roll; source time tracks timeline time.
    let p = 0;
    const aroll = (from: number, to: number) =>
      pushVideo({
        assetId: ex.assetId,
        sourceIn: r3(ex.sourceIn + from),
        sourceOut: r3(ex.sourceIn + to),
        timelineStart: r3(start + from),
        timelineEnd: r3(start + to),
        role: "a-roll",
        editorialPurpose: ex.purpose,
      });
    for (const w of windows) {
      aroll(p, w.s);
      const blen = w.e - w.s;
      pushVideo({
        assetId: w.b.assetId,
        sourceIn: w.b.sourceIn,
        sourceOut: r3(w.b.sourceIn + blen),
        timelineStart: r3(start + w.s),
        timelineEnd: r3(start + w.e),
        role: "b-roll",
        framing: w.b.framing,
        focusX: w.b.focusX,
        focusY: w.b.focusY,
        editorialPurpose: w.b.purpose,
        supportsDialogueId: did,
      });
      if (w.b.natSound && assets.get(w.b.assetId)?.hasAudio) {
        ambience.push({ id: nid("nat"), assetId: w.b.assetId, sourceIn: w.b.sourceIn, sourceOut: r3(w.b.sourceIn + blen), timelineStart: r3(start + w.s), gainDb: -22 });
      }
      p = w.e;
    }
    aroll(p, len);

    // Lower third: first on-camera window of at least 2.5 s for a new speaker.
    const speaker = plan.speakers.find((s) => s.assetId === ex.assetId);
    if (firstForSpeaker && speaker) {
      const firstWindow = windows[0]?.s ?? len;
      const ltStart = start + 0.4;
      const ltEnd = start + Math.min(firstWindow - 0.2, 4.4);
      if (ltEnd - ltStart >= 2) {
        graphics.push({ id: nid("lt"), kind: "lower-third", start: r3(ltStart), end: r3(ltEnd), primaryText: speaker.name, secondaryText: speaker.role });
      }
    }

    chunkCaptions(ex, start, plan.brand.captions.maxCharsPerLine, plan.brand.captions.maxLines).forEach((c) =>
      captions.push({ id: nid("cap"), start: c.start, end: c.end, text: c.text, dialogueId: did }),
    );

    t = start + len;
    // Natural pause: keep the speaker on screen (they're listening/thinking) if the source allows.
    const isLast = k === plan.excerpts.length - 1;
    const pause = snap(isLast ? Math.max(plan.pauseSec, 0.6) : plan.pauseSec);
    if (pause > 0) {
      const asset = assets.get(ex.assetId)!;
      const srcFrom = ex.sourceIn + len;
      if (srcFrom + pause <= asset.durationSec) {
        pushVideo({ assetId: ex.assetId, sourceIn: r3(srcFrom), sourceOut: r3(srcFrom + pause), timelineStart: r3(t), timelineEnd: r3(t + pause), role: "a-roll" });
      } else {
        pushVideo({ assetId: ex.assetId, sourceIn: r3(Math.max(0, ex.sourceIn - pause)), sourceOut: r3(Math.max(0, ex.sourceIn - pause) + pause), timelineStart: r3(t), timelineEnd: r3(t + pause), role: "a-roll" });
      }
      t = snap(t + pause);
    }
  });

  plan.voiceover.filter((v) => v.position === "closing").forEach(layVoiceover);

  const endLen = snap(plan.brand.endCard.durationSec);
  pushVideo({ timelineStart: r3(t), timelineEnd: r3(t + endLen), role: "end-card", sourceIn: 0 });
  graphics.push({ id: nid("end"), kind: "end-card-text", start: r3(t), end: r3(t + endLen), primaryText: plan.endCard.title, secondaryText: plan.endCard.subtitle });
  const contentEnd = t;
  t = r3(t + endLen);

  const anyIllustrative = (plan.assets as Asset[]).some((a) => a.illustrative);
  if (plan.disclosure || anyIllustrative) {
    graphics.push({ id: nid("disc"), kind: "disclosure", start: 0, end: r3(contentEnd), primaryText: plan.disclosure ?? "Illustrative demonstration" });
  }

  return {
    schemaVersion: 1,
    edlVersion: plan.edlVersion,
    storyId: plan.storyId,
    associationId: plan.associationId,
    title: plan.title,
    brand: plan.brand,
    output: plan.output,
    assets: plan.assets as Asset[],
    tracks: { video, dialogue, ambience, music: plan.music ? [{ id: "music1", ...plan.music }] : [] },
    captions,
    graphics,
    claimSources: plan.claimSources,
    durationSec: t,
  };
}
