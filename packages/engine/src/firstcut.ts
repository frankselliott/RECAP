import { mkdir, writeFile } from "node:fs/promises";
import { checkConsistency, type VerificationItem } from "./consistency.js";
import { join, relative, resolve } from "node:path";
import { assemble } from "./assemble.js";
import { checkMaterial, type MaterialReport } from "./checks.js";
import { PlanningError, type Planner, type PlanResult, type StoryContext, type SupportingInput, type InterviewInput } from "./editorial.js";
import { normalise } from "./normalize.js";
import { renderEdl, type RenderResult } from "./render.js";
import type { Asset, BrandProfile } from "./schema.js";
import { detectOpeningGraphic } from "./slate.js";
import { transcribeCached, type Transcriber, type Transcript } from "./transcribe.js";
import type { FitChecker, FitResult } from "./fit.js";
import { validateEdl } from "./validate.js";

/**
 * The automatic first-cut job: check → normalise → transcribe → select →
 * assemble → validate → render. Runs only when there is enough usable
 * material; otherwise it reports, in plain language, what is still needed.
 */

export interface UploadedFile {
  id: string;
  path: string;
  role: "interview" | "supporting";
  /** Interview: who is speaking. */
  speaker?: { name: string; role?: string };
  /** Supporting: what the clip shows / which shot-list item it answers. */
  description?: string;
  /** Staged, illustrative or synthetic material that must be disclosed on screen. */
  illustrative?: boolean;
  language?: string;
}

export interface FirstCutOptions {
  story: StoryContext;
  brand: BrandProfile;
  uploads: UploadedFile[];
  /** Storage root for this association; every media path must resolve inside it. */
  mediaRoot: string;
  workDir: string;
  transcriber: Transcriber;
  planner: Planner;
  outputs?: Array<{ name: string; width: number; height: number }>;
  fps?: 24 | 25 | 30;
  disclosure?: string;
  preset?: "ultrafast" | "veryfast" | "fast" | "medium";
  /** Minimum seconds of transcribed speech needed before a cut is attempted. */
  minSpeechSec?: number;
  /** Checks the interview is about this story before cutting. "no" holds the cut unless overridden. */
  fit?: { checker: FitChecker; organisation?: string; featuring?: string[]; override?: boolean };
}

export interface FirstCutReport {
  status: "rendered" | "needs-material" | "failed";
  storyId: string;
  /** Plain-language reasons when no cut was made. */
  needs: string[];
  checks: Array<{ id: string; role: UploadedFile["role"]; usable: boolean; findings: MaterialReport["findings"] }>;
  transcripts: Array<{ id: string; provider: string; model: string; language: string; words: number; speechSec: number }>;
  planner?: PlanResult["provenance"] & { issues: string[]; centralQuestion: string; angle: string };
  renders: Array<{ name: string; video: string; srt: string; durationSec: number; edlHash: string; method: "ffmpeg" }>;
  edlPath?: string;
  /** Figures that contradict the brief or are unsupported by it. Must be resolved before approval. */
  verification: VerificationItem[];
  /** Interview openings that were skipped because they looked like a title card, slate or black. */
  openingSkipped: Array<{ id: string; untilSec: number; reason: "black" | "title-card" }>;
  /** Whether the interview matches the brief, and whether an editor chose to cut it anyway. */
  fit?: FitResult & { overridden?: boolean };
  error?: string;
}

const DEFAULT_OUTPUTS = [
  { name: "landscape-16x9", width: 1920, height: 1080 },
  { name: "vertical-9x16", width: 1080, height: 1920 },
];

export async function runFirstCut(o: FirstCutOptions): Promise<FirstCutReport> {
  const root = resolve(o.mediaRoot);
  const outRoot = join(o.workDir, o.story.storyId);
  await mkdir(outRoot, { recursive: true });
  const report: FirstCutReport = { status: "needs-material", storyId: o.story.storyId, needs: [], checks: [], transcripts: [], renders: [], verification: [], openingSkipped: [] };
  const finish = async () => {
    await writeFile(join(outRoot, "first-cut-report.json"), JSON.stringify(report, null, 2));
    return report;
  };

  try {
    // 1. Automatic material checks.
    const usable: Array<{ up: UploadedFile; asset: Asset }> = [];
    for (const up of o.uploads) {
      const chk = await checkMaterial(up.path, { expectSpeech: up.role === "interview" });
      report.checks.push({ id: up.id, role: up.role, usable: chk.usable, findings: chk.findings });
      if (!chk.usable) continue;
      // 2. Normalise into the association's cache (originals untouched).
      const n = await normalise(up.path, join(root, ".cache", "mezz"));
      const v = n.probe.video!;
      usable.push({
        up,
        asset: {
          id: up.id,
          associationId: o.story.associationId,
          kind: up.role === "interview" ? "interview" : "broll",
          path: relative(root, n.path),
          durationSec: n.probe.durationSec,
          hasAudio: !!n.probe.audio,
          width: v.displayWidth,
          height: v.displayHeight,
          ...(up.description ? { label: up.description.slice(0, 200) } : {}),
          illustrative: !!up.illustrative,
        },
      });
    }

    // 3. Transcribe usable interviews (cached by content hash + provider).
    const interviews: InterviewInput[] = [];
    for (const { up, asset } of usable.filter((u) => u.up.role === "interview")) {
      const tr: Transcript = await transcribeCached(o.transcriber, resolve(root, asset.path), join(root, ".cache", "transcripts"), { language: up.language ?? o.story.language });
      const speechSec = tr.words.reduce((s, w) => s + (w.end - w.start), 0);
      report.transcripts.push({ id: up.id, provider: tr.provider, model: tr.model, language: tr.language, words: tr.words.length, speechSec: Math.round(speechSec * 10) / 10 });
      // Never open on someone else's title card or a slate: words spoken over it are not used.
      const opening = await detectOpeningGraphic(resolve(root, asset.path)).catch(() => null);
      const kept = opening ? { ...tr, words: tr.words.filter((w) => w.start >= opening.endSec) } : tr;
      if (opening && kept.words.length < tr.words.length) {
        report.openingSkipped.push({ id: up.id, untilSec: opening.endSec, reason: opening.reason });
      }
      interviews.push({ asset, speaker: up.speaker ?? { name: "Speaker" }, transcript: kept });
    }

    // 4. Sufficiency: an honest cut needs at least one usable interview with enough speech.
    const minSpeech = o.minSpeechSec ?? 12;
    if (!o.uploads.some((u) => u.role === "interview")) report.needs.push("An interview is needed. Record the main speaker answering the brief's questions.");
    else if (!interviews.length) report.needs.push("The interview could not be used. See the check results for what to fix, then upload it again.");
    else if (!interviews.some((i) => i.transcript.words.reduce((s, w) => s + (w.end - w.start), 0) >= minSpeech)) {
      report.needs.push(`The interview has less than ${minSpeech} seconds of clear speech. A longer answer to the brief's main questions is needed.`);
    }
    if (report.needs.length) return await finish();

    // 4b. Fit: is this interview about this story? A clear "no" holds the cut for an editor.
    if (o.fit) {
      const text = (t: Transcript) => t.words.map((w) => w.text).join(" ");
      const res = await o.fit.checker.check({
        story: { title: o.story.title, whatIsHappening: o.story.whatIsHappening, ...(o.fit.organisation ? { organisation: o.fit.organisation } : {}), ...(o.fit.featuring ? { featuring: o.fit.featuring } : {}) },
        transcripts: interviews.map((i) => ({ text: text(i.transcript), language: i.transcript.language })),
      });
      report.fit = { ...res, ...(o.fit.override && res.fits === "no" ? { overridden: true } : {}) };
      if (res.fits === "no" && !o.fit.override) {
        report.needs.push(`Check the interview before the cut: ${res.reason}`);
        return await finish();
      }
    }

    const supporting: SupportingInput[] = usable
      .filter((u) => u.up.role === "supporting")
      .map(({ up, asset }) => ({ asset, description: up.description ?? "Supporting footage" }));

    // 5. Editorial selection, then deterministic assembly and validation.
    const fps = o.fps ?? 25;
    const anyIllustrative = usable.some((u) => u.up.illustrative);
    const outputs = o.outputs ?? DEFAULT_OUTPUTS;
    const first = outputs[0]!;
    const planned = await o.planner.plan({
      story: o.story,
      brand: o.brand,
      output: { width: first.width, height: first.height, fps, maxDurationSec: 300 },
      interviews,
      supporting,
      ...(o.disclosure || anyIllustrative ? { disclosure: o.disclosure ?? "Illustrative material" } : {}),
    });
    report.planner = { ...planned.provenance, issues: planned.issues, centralQuestion: planned.selection.centralQuestion, angle: planned.selection.angle };
    await writeFile(join(outRoot, "editorial-plan.json"), JSON.stringify(planned.plan, null, 2));
    report.verification = checkConsistency({
      ...(o.story.knownFacts ? { knownFacts: o.story.knownFacts } : {}),
      interviews: interviews.map((i) => ({ assetId: i.asset.id, words: i.transcript.words })),
      usedRanges: planned.plan.excerpts.map((e) => ({ assetId: e.assetId, start: e.sourceIn, end: e.sourceOut })),
    });

    // 6. Render each output from the same plan (the EDL is re-laid for each frame size).
    for (const out of outputs) {
      const edl = assemble({ ...planned.plan, output: { ...planned.plan.output, width: out.width, height: out.height } });
      const v = validateEdl(edl);
      if (!v.ok) throw new PlanningError(`The assembled edit failed validation: ${v.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`);
      const dir = join(outRoot, out.name);
      await mkdir(dir, { recursive: true });
      const edlPath = join(dir, "edl.json");
      await writeFile(edlPath, JSON.stringify(v.edl, null, 2));
      report.edlPath ??= edlPath;
      const r: RenderResult = await renderEdl(v.edl, { mediaRoot: root, outDir: dir, preset: o.preset ?? "veryfast" });
      report.renders.push({ name: out.name, video: r.videoPath, srt: r.srtPath, durationSec: r.probe.durationSec, edlHash: r.edlHash, method: r.method });
    }
    report.status = "rendered";
    return await finish();
  } catch (e) {
    report.status = "failed";
    report.error = e instanceof Error ? e.message : String(e);
    if (e instanceof PlanningError) report.needs.push(...e.issues);
    return await finish();
  }
}
