/**
 * Focused revisions on an existing editorial plan.
 *
 * Each change is a small, typed operation applied to the plan (never free-form
 * code). The result is re-assembled and validated before anything renders, and
 * uses the existing normalised media and transcripts: no re-upload, no
 * re-transcription.
 */
import { z } from "zod";
import { assemble, EditorialPlanSchema, type EditorialPlan } from "./assemble.js";
import { validateEdl } from "./validate.js";

const id = z.string().regex(/^[A-Za-z0-9_-]+$/).min(1).max(80);

export const RevisionOpSchema = z.discriminatedUnion("op", [
  /** Correct caption wording for an excerpt (the audio is unchanged). */
  z.object({ op: z.literal("correct-caption"), excerptId: id, text: z.string().trim().min(1).max(2000) }).strict(),
  /** Correct the speaker's name or role shown on screen. */
  z.object({ op: z.literal("rename-speaker"), assetId: id, name: z.string().trim().min(1).max(60), role: z.string().trim().max(80).optional() }).strict(),
  z.object({ op: z.literal("remove-excerpt"), excerptId: id }).strict(),
  /** Use this excerpt as the opening quote. */
  z.object({ op: z.literal("move-to-opening"), excerptId: id }).strict(),
  /** Shorten an excerpt to whole words inside its current range. */
  z.object({ op: z.literal("trim-excerpt"), excerptId: id, sourceIn: z.number().nonnegative(), sourceOut: z.number().positive() }).strict(),
  z.object({ op: z.literal("set-end-card"), title: z.string().trim().min(1).max(80), subtitle: z.string().trim().max(120).optional() }).strict(),
  /**
   * Swap one shot of supporting footage for another clip from the same story: the editor saw
   * something that must not be in the film (a stray watermark, a person who didn't agree to appear).
   */
  z.object({ op: z.literal("swap-shot"), brollId: id }).strict(),
  /**
   * Cover a moment of the interview picture with other footage from the story: the speaker looks
   * away, someone walks through, or a stand-in picture shows something it shouldn't. Seconds are
   * from the start of the excerpt; the sound is unchanged.
   */
  z.object({ op: z.literal("cover-moment"), excerptId: id, offsetSec: z.number().nonnegative(), lengthSec: z.number().min(1.5).max(8).default(3) }).strict(),
  /** Never use this clip again in this film: every shot from it is swapped, and an opening shot from it is dropped. */
  z.object({ op: z.literal("leave-out-clip"), assetId: id }).strict(),
]);
export type RevisionOp = z.infer<typeof RevisionOpSchema>;

export interface RevisionResult {
  ok: boolean;
  plan: EditorialPlan;
  /** Plain-language record of what changed (for the version history). */
  changes: string[];
  errors: string[];
}

const words = (s: string) => s.split(/\s+/).filter(Boolean);

/** “…context old → new context…” around the first changed words. */
function wordDiff(a: string, b: string): string {
  const x = words(a);
  const y = words(b);
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let j = 0;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  const pre = x.slice(Math.max(0, i - 3), i).join(" ");
  const old = x.slice(i, x.length - j).join(" ") || "(nothing)";
  const neu = y.slice(i, y.length - j).join(" ") || "(nothing)";
  return `“…${pre} ${old}…” → “…${pre} ${neu}…”`.replace(/… /g, "…").replace(/“…\s*/g, "“…");
}

export function applyRevision(input: EditorialPlan, rawOps: unknown[]): RevisionResult {
  const plan = structuredClone(EditorialPlanSchema.parse(input)) as z.infer<typeof EditorialPlanSchema>;
  const changes: string[] = [];
  const errors: string[] = [];
  const ops: RevisionOp[] = [];
  for (const o of rawOps) {
    const p = RevisionOpSchema.safeParse(o);
    if (p.success) ops.push(p.data);
    else errors.push(`Not a supported change: ${JSON.stringify(o).slice(0, 120)}`);
  }
  const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}…` : s);

  // Supporting footage the plan can swap in: pictures from this story only, never an interview.
  type PlanAsset = { id: string; kind: string; durationSec: number; label?: string };
  const supportAssets = (plan.assets as PlanAsset[]).filter((a) => a.kind === "broll" || a.kind === "still");
  const banned = new Set<string>();
  const labelOf = (assetId: string) => (plan.assets as PlanAsset[]).find((a) => a.id === assetId)?.label ?? assetId;
  /** Put a different clip in shot `k`'s slot: the least-used one, moving on through it if it's used already. */
  const swap = (k: number): boolean => {
    const b = plan.broll[k]!;
    const len = b.sourceOut - b.sourceIn;
    const uses = (id: string) => plan.broll.filter((x) => x.assetId === id).length;
    const pick = supportAssets.filter((a) => a.id !== b.assetId && !banned.has(a.id) && a.durationSec >= Math.min(len, 1.5)).sort((x, y) => uses(x.id) - uses(y.id))[0];
    if (!pick) return false;
    const L = Math.min(len, pick.durationSec);
    const start = Math.min((uses(pick.id) * 4.5) % Math.max(0.001, pick.durationSec - L), Math.max(0, pick.durationSec - L));
    plan.broll[k] = { ...b, assetId: pick.id, sourceIn: Math.round(start * 1000) / 1000, sourceOut: Math.round((start + L) * 1000) / 1000, purpose: `Swapped in by the editor for ${labelOf(b.assetId)}` };
    return true;
  };

  for (const op of ops) {
    if (op.op === "swap-shot" || op.op === "leave-out-clip") {
      const targets = op.op === "swap-shot" ? plan.broll.map((b, k) => (b.id === op.brollId ? k : -1)).filter((k) => k >= 0) : plan.broll.map((b, k) => (b.assetId === op.assetId ? k : -1)).filter((k) => k >= 0);
      if (op.op === "leave-out-clip") banned.add(op.assetId);
      const dropOpen = op.op === "leave-out-clip" && plan.coldOpen?.assetId === op.assetId;
      if (!targets.length && !dropOpen) {
        errors.push(op.op === "swap-shot" ? `Shot ${op.brollId} is not in this version.` : `${labelOf(op.assetId)} is not used in this version.`);
        continue;
      }
      // Swap from the last shot back, so removing one never shifts the index of the next.
      let swapped = 0;
      let removed = 0;
      for (const k of [...targets].reverse()) {
        if (op.op === "leave-out-clip") banned.add(op.assetId);
        if (swap(k)) swapped++;
        else {
          plan.broll.splice(k, 1);
          removed++;
        }
      }
      if (dropOpen) delete plan.coldOpen;
      const what = op.op === "swap-shot" ? "one shot" : `every shot from ${labelOf(op.assetId)}`;
      changes.push(`Swapped ${what}${removed ? ` (${removed} left uncovered: no other clip to use)` : ""}${dropOpen ? "; dropped the opening shot that used it" : ""}`.replace(/Swapped (.*?) \(/, swapped ? "Swapped $1 (" : "Removed $1 ("));
      continue;
    }
    if (op.op === "cover-moment") {
      const ex = plan.excerpts.find((e) => e.id === op.excerptId);
      if (!ex) {
        errors.push(`Excerpt ${op.excerptId} is not in this version.`);
        continue;
      }
      const exLen = ex.sourceOut - ex.sourceIn;
      // Return to the speaker for the last 0.8 s, as the first cut does, and never cover less than 1.5 s.
      const from = Math.max(0, Math.min(op.offsetSec, exLen - 0.8 - 1.5));
      const to = Math.min(exLen - 0.8, from + op.lengthSec);
      if (to - from < 1.5) {
        errors.push("That moment is too close to the end of the sentence to cover. Cut or trim the sentence instead.");
        continue;
      }
      const mine = plan.broll.filter((b) => b.supportsExcerptId === ex.id);
      // Shots already overlapping the moment give way to the new one.
      const overlaps = (b: (typeof mine)[number]) => (b.offsetSec ?? 0) < to && (b.offsetSec ?? 0) + (b.sourceOut - b.sourceIn) > from;
      const others = plan.broll.filter((b) => b.supportsExcerptId !== ex.id);
      const keep = mine.filter((b) => !overlaps(b));
      const uses = (aid: string) => plan.broll.filter((x) => x.assetId === aid).length;
      const pick = supportAssets.filter((a) => !banned.has(a.id) && a.durationSec >= 1.5).sort((x, y) => uses(x.id) - uses(y.id))[0];
      if (!pick) {
        errors.push("There's no other footage in this story to cover that moment with.");
        continue;
      }
      const L = Math.min(to - from, pick.durationSec);
      const start = Math.min((uses(pick.id) * 4.5) % Math.max(0.001, pick.durationSec - L), Math.max(0, pick.durationSec - L));
      const added = { id: `b${plan.broll.length + 1}x`, assetId: pick.id, sourceIn: Math.round(start * 1000) / 1000, sourceOut: Math.round((start + L) * 1000) / 1000, supportsExcerptId: ex.id, offsetSec: Math.round(from * 1000) / 1000, purpose: "Covered by the editor", framing: "fill" as const, focusX: 0.5, focusY: 0.5, natSound: true };
      const sorted = [...keep, added].sort((a, b) => (a.offsetSec ?? 0) - (b.offsetSec ?? 0));
      plan.broll = [...others, ...sorted];
      changes.push(`Covered ${from.toFixed(1)}–${to.toFixed(1)} s of “${short(ex.transcript)}” with ${labelOf(pick.id)}`);
      continue;
    }
    const exIdx = "excerptId" in op ? plan.excerpts.findIndex((e) => e.id === op.excerptId) : -1;
    const ex = exIdx >= 0 ? plan.excerpts[exIdx]! : undefined;
    if ("excerptId" in op && !ex) {
      errors.push(`Excerpt ${op.excerptId} is not in this version.`);
      continue;
    }
    switch (op.op) {
      case "correct-caption": {
        const before = ex!.transcript;
        if (words(before).join(" ") === words(op.text).join(" ")) break;
        const newWords = words(op.text);
        // Keep word timings when the word count matches; otherwise captions are spread over the same audio.
        if (ex!.words?.length) {
          const inRange = ex!.words.filter((w) => w.end > ex!.sourceIn && w.start < ex!.sourceOut);
          if (inRange.length === newWords.length) ex!.words = inRange.map((w, i) => ({ ...w, text: newWords[i]! }));
          else delete ex!.words;
        }
        ex!.transcript = op.text;
        changes.push(`Caption corrected: ${wordDiff(before, op.text)}`);
        break;
      }
      case "rename-speaker": {
        const sp = plan.speakers.find((s) => s.assetId === op.assetId);
        if (!sp) {
          errors.push(`No speaker for ${op.assetId} in this version.`);
          break;
        }
        changes.push(`Speaker shown as “${op.name}${op.role ? `, ${op.role}` : ""}” (was “${sp.name}${sp.role ? `, ${sp.role}` : ""}”)`);
        sp.name = op.name;
        if (op.role) sp.role = op.role;
        else delete sp.role;
        break;
      }
      case "remove-excerpt": {
        if (plan.excerpts.length <= 1) {
          errors.push("The film needs at least one excerpt.");
          break;
        }
        plan.excerpts.splice(exIdx, 1);
        plan.broll = plan.broll.filter((b) => b.supportsExcerptId !== op.excerptId);
        changes.push(`Removed excerpt “${short(ex!.transcript)}”`);
        break;
      }
      case "move-to-opening": {
        if (exIdx === 0) break;
        plan.excerpts.splice(exIdx, 1);
        plan.excerpts.unshift({ ...ex!, purpose: "opening" });
        changes.push(`Opening quote is now “${short(ex!.transcript)}”`);
        break;
      }
      case "trim-excerpt": {
        if (op.sourceIn < ex!.sourceIn - 0.01 || op.sourceOut > ex!.sourceOut + 0.01 || op.sourceOut - op.sourceIn < 1.5) {
          errors.push("A trim must stay inside the excerpt and leave at least 1.5 seconds.");
          break;
        }
        const kept = (ex!.words ?? []).filter((w) => w.start >= op.sourceIn - 0.05 && w.end <= op.sourceOut + 0.05);
        if (!kept.length) {
          errors.push("A trim needs word timings so it can cut between words.");
          break;
        }
        // Cut only on word boundaries so no word is clipped.
        ex!.sourceIn = Math.max(ex!.sourceIn, kept[0]!.start - 0.08);
        ex!.sourceOut = Math.min(ex!.sourceOut, kept[kept.length - 1]!.end + 0.12);
        ex!.words = kept;
        ex!.transcript = kept.map((w) => w.text).join(" ");
        plan.broll = plan.broll.filter((b) => b.supportsExcerptId !== ex!.id || (b.offsetSec ?? 0) < ex!.sourceOut - ex!.sourceIn - 1);
        changes.push(`Shortened to “${short(ex!.transcript)}”`);
        break;
      }
      case "set-end-card": {
        changes.push(`Call to action: “${op.title}”${op.subtitle ? ` / “${op.subtitle}”` : ""}`);
        plan.endCard = { title: op.title, ...(op.subtitle ? { subtitle: op.subtitle } : {}) };
        break;
      }
    }
  }
  if (!changes.length && !errors.length) errors.push("No changes were requested.");
  plan.edlVersion = (plan.edlVersion ?? 1) + 1;
  // Validate the whole result before anything is rendered.
  if (!errors.length) {
    const v = validateEdl(assemble(plan));
    if (!v.ok) errors.push(...v.issues.map((i) => `${i.path}: ${i.message}`));
  }
  return { ok: errors.length === 0, plan, changes, errors };
}
