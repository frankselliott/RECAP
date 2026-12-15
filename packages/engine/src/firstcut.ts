import { mkdir, writeFile } from "node:fs/promises";
import { checkConsistency, type VerificationItem } from "./consistency.js";
import { join, relative, resolve } from "node:path";
import { assemble } from "./assemble.js";
import { checkMaterial, type MaterialReport } from "./checks.js";
import { PlanningError, type Planner, type PlanResult, type StoryContext, type SupportingInput, type InterviewInput } from "./editorial.js";
import { normalise } from "./normalize.js";
import { renderEdl, type RenderResult } from "./render.js";
import { probe } from "./probe.js";
import { hashFile } from "./normalize.js";
import { FFMPEG, runOk } from "./proc.js";
import type { Asset, BrandProfile } from "./schema.js";
import { detectOpeningGraphic } from "./slate.js";
import { transcribeCached, type Transcriber, type Transcript } from "./transcribe.js";
import type { FitChecker, FitResult } from "./fit.js";
import { validateEdl } from "./validate.js";
import { languageLabel, type Translator } from "./translate.js";

/**
 * The automatic first-cut job: check → normalise → transcribe → select →
 * assemble → validate → render. Runs only when there is enough usable
 * material; otherwise it reports, in plain language, what is still needed.
 */

export interface UploadedFile {
  id: string;
  path: string;
  role: "interview" | "supporting" | "voiceover" | "music";
  /** Voiceover: which line of the script this recording is. */
  part?: "opening" | "closing";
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
  /** Language of the finished story. Captions in another language are machine-translated into it (marked for checking). */
  captionLanguage?: string;
  translator?: Translator;
  /** The brief's voiceover script, used for captions if a recording can't be transcribed. */
  voiceoverScript?: { opening?: string; closing?: string };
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
  /** Language of the captions, and how many were machine-translated (each must be checked by a fluent speaker). */
  captions?: { language: string; translated: number; translator?: string; note?: string };
  /** Voiceover lines and music used in the cut, and any sound file that couldn't be used. */
  sound?: { voiceover: Array<{ id: string; part: "opening" | "closing"; seconds: number; captions: "transcript" | "script" }>; music?: { id: string }; skipped: Array<{ id: string; reason: string }> };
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
      if (up.role === "voiceover" || up.role === "music") continue;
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
    await addSound(o, root, planned.plan, usable.filter((u) => u.up.role === "supporting").map((u) => u.asset), report);
    report.planner = { ...planned.provenance, issues: planned.issues, centralQuestion: planned.selection.centralQuestion, angle: planned.selection.angle };
    await writeFile(join(outRoot, "editorial-plan.json"), JSON.stringify(planned.plan, null, 2));
    report.verification = checkConsistency({
      ...(o.story.knownFacts ? { knownFacts: o.story.knownFacts } : {}),
      interviews: interviews.map((i) => ({ assetId: i.asset.id, words: i.transcript.words })),
      usedRanges: planned.plan.excerpts.map((e) => ({ assetId: e.assetId, start: e.sourceIn, end: e.sourceOut })),
    });

    const cache = new Map<string, string>();
    // 6. Render each output from the same plan (the EDL is re-laid for each frame size).
    for (const out of outputs) {
      const edl = assemble({ ...planned.plan, output: { ...planned.plan.output, width: out.width, height: out.height } });
      await translateCaptions(edl, o, report, cache);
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

/**
 * Voiceover and music: sound-only files, converted to plain WAV in the association's cache.
 * Voiceover lines are transcribed for captions (the brief's script is the fallback) and play
 * over supporting pictures that the interview cut doesn't already use.
 */
async function addSound(o: FirstCutOptions, root: string, plan: PlanResult["plan"], pictures: Asset[], report: FirstCutReport) {
  const sound = o.uploads.filter((u) => u.role === "voiceover" || u.role === "music");
  if (!sound.length) return;
  report.sound = { voiceover: [], skipped: [] };
  const prepared: Array<{ up: UploadedFile; asset: Asset }> = [];
  for (const up of sound) {
    const info = await probe(up.path).catch(() => null);
    if (!info?.audio || info.durationSec < 1) {
      report.sound.skipped.push({ id: up.id, reason: "No usable sound in this file." });
      continue;
    }
    const dir = join(root, ".cache", "audio");
    await mkdir(dir, { recursive: true });
    const out = join(dir, `${(await hashFile(up.path)).slice(0, 32)}.wav`);
    await runOk(FFMPEG, ["-hide_banner", "-y", "-v", "error", "-nostdin", "-i", up.path, "-vn", "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", "-t", "600", out]);
    const p = await probe(out);
    prepared.push({ up, asset: { id: up.id, associationId: o.story.associationId, kind: up.role === "music" ? "music" : "voiceover", path: relative(root, out), durationSec: p.durationSec, hasAudio: true, ...(up.description ? { label: up.description.slice(0, 200) } : {}), illustrative: !!up.illustrative } });
  }
  const used = new Set((plan.broll ?? []).map((b) => b.assetId));
  // Pictures for narration: unused supporting clips first, then the rest, in short cuts.
  const order = [...pictures.filter((a) => !used.has(a.id)), ...pictures.filter((a) => used.has(a.id))].filter((a) => a.kind === "broll" || a.kind === "still");
  let next = 0;
  const cover = (seconds: number) => {
    const out: Array<{ assetId: string; sourceIn: number; sourceOut: number; framing: "fill" | "fit"; purpose: string }> = [];
    let left = seconds + 0.3;
    for (let guard = 0; left > 0.05 && order.length && guard < 40; guard++) {
      const a = order[next++ % order.length]!;
      const take = Math.min(4, left, a.durationSec);
      const from = a.kind === "still" ? 0 : Math.max(0, Math.min(a.durationSec - take, a.durationSec * 0.2));
      out.push({ assetId: a.id, sourceIn: Math.round(from * 1000) / 1000, sourceOut: Math.round((from + take) * 1000) / 1000, framing: (a.height ?? 0) > (a.width ?? 0) ? "fit" : "fill", purpose: "Pictures under the voiceover" });
      left -= take;
    }
    return out;
  };
  const vos = prepared.filter((x) => x.up.role === "voiceover");
  for (const [i, { up, asset }] of vos.entries()) {
    const part = up.part ?? (vos.length > 1 && i === vos.length - 1 ? "closing" : "opening");
    if (plan.voiceover?.some((v) => v.position === part)) {
      report.sound.skipped.push({ id: up.id, reason: `There is already a ${part} voiceover; the newest upload is used.` });
      continue;
    }
    const tr = await transcribeCached(o.transcriber, resolve(root, asset.path), join(root, ".cache", "transcripts"), { language: up.language ?? o.story.language }).catch(() => null);
    const words = tr?.words ?? [];
    const script = part === "opening" ? o.voiceoverScript?.opening : o.voiceoverScript?.closing;
    const text = words.length ? words.map((w) => w.text).join(" ") : script?.trim();
    // Trim silence before and after the line, keeping a little air.
    const sourceIn = words.length ? Math.max(0, words[0]!.start - 0.15) : 0;
    const sourceOut = words.length ? Math.min(asset.durationSec, words[words.length - 1]!.end + 0.35) : asset.durationSec;
    if (!text) {
      report.sound.skipped.push({ id: up.id, reason: "No words could be heard in this voiceover, and the brief has no script for it." });
      continue;
    }
    const len = Math.min(sourceOut - sourceIn, 60);
    plan.assets.push(asset);
    plan.voiceover = [...(plan.voiceover ?? []), { id: `vo${i + 1}`, assetId: asset.id, sourceIn, sourceOut: sourceIn + len, position: part, transcript: text, language: tr?.language ?? o.story.language ?? "en", ...(words.length ? { words: words.map((w) => ({ start: w.start, end: w.end, text: w.text })) } : {}), cover: cover(len) }];
    report.sound.voiceover.push({ id: up.id, part, seconds: Math.round(len * 10) / 10, captions: words.length ? "transcript" : "script" });
  }
  const music = prepared.filter((x) => x.up.role === "music").at(-1);
  if (music) {
    plan.assets.push(music.asset);
    plan.music = { assetId: music.asset.id, sourceIn: 0, gainDb: -18, duckDb: -10 };
    report.sound.music = { id: music.up.id };
  }
}

/**
 * Captions in the story's language. Lines spoken in another language are translated (once, shared by
 * every frame size) and marked as machine translations. Without a translator, or if translation fails,
 * the captions stay as spoken and the report says so: nothing is published in a language nobody wrote.
 */
export async function translateCaptions(edl: ReturnType<typeof assemble>, o: FirstCutOptions, report: FirstCutReport, cache: Map<string, string>) {
  const target = o.captionLanguage;
  if (!target) return;
  const langOf = new Map(edl.tracks.dialogue.map((d) => [d.id, d.language]));
  const captions = edl.captions ?? [];
  const foreign = captions.filter((c) => (langOf.get(c.dialogueId) ?? target) !== target);
  report.captions = { language: target, translated: 0 };
  if (!foreign.length) return;
  if (!o.translator) {
    report.captions = { language: foreign.length === captions.length ? (langOf.get(foreign[0]!.dialogueId) ?? target) : target, translated: 0, note: `Captions are in the language spoken on camera, not ${languageLabel(target)}: no translation service is set up. Translate them before publishing.` };
    return;
  }
  const byLang = new Map<string, string[]>();
  for (const c of foreign) {
    const from = langOf.get(c.dialogueId)!;
    if (cache.has(`${from}|${c.text}`)) continue;
    byLang.set(from, [...(byLang.get(from) ?? []), c.text]);
  }
  try {
    for (const [from, texts] of byLang) {
      const uniq = [...new Set(texts)];
      const out = await o.translator.translate(uniq, from, target);
      uniq.forEach((t, i) => cache.set(`${from}|${t}`, out[i]!));
    }
  } catch (e) {
    report.captions = { language: langOf.get(foreign[0]!.dialogueId) ?? target, translated: 0, note: `Captions could not be translated (${e instanceof Error ? e.message : String(e)}). They are in the language spoken on camera; translate them before publishing.` };
    return;
  }
  for (const c of foreign) {
    const t = cache.get(`${langOf.get(c.dialogueId)}|${c.text}`);
    if (!t) continue;
    c.text = t.length > 200 ? `${t.slice(0, 199)}…` : t;
    c.translation = { language: target, machine: true };
  }
  report.captions = { language: target, translated: foreign.length, translator: o.translator.name, note: `${foreign.length} caption${foreign.length === 1 ? " was" : "s were"} machine-translated into ${languageLabel(target)}. A fluent speaker must check them against the film before sign-off.` };
}
