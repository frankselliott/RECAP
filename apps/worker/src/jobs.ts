import { objectStore } from "@studio/core/storage";
import { createWriteStream } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assessReadiness, mediaRelease, socialCopyMarkdown, suggestClassification, writtenStory, type ShotTypeId } from "@studio/core";
import {
  AnthropicFitChecker,
  AnthropicPlanner,
  RuleBasedFitChecker,
  type FitChecker,
  BrandProfileSchema,
  RuleBasedPlanner,
  FallbackPlanner,
  checkMaterial,
  produceBranded,
  runFirstCut,
  transcriberFromEnv,
  type BrandProfile,
  type FormatId,
  type Planner,
  type UploadedFile,
  probe as probeMedia,
  AnthropicTranslator,
  FakeTranslator,
  type Translator,
} from "@studio/engine";
import { fetchMusicLink } from "./music-link.js";

export interface WorkerConfig {
  workDir: string;
  /** Neutral brand used only when an association has no confirmed profile yet. */
  fallbackBrand: BrandProfile;
}

export class RetryLater extends Error {
  constructor(public readonly delaySec: number, message: string) {
    super(message);
  }
}

/** Download a private object to the worker's media root (cached by storage path). */
export async function fetchObject(sb: SupabaseClient, cfg: WorkerConfig, path: string): Promise<string> {
  const dest = join(cfg.workDir, "media", path);
  try {
    if ((await stat(dest)).size > 0) return dest;
  } catch {
    /* not cached */
  }
  await mkdir(join(dest, ".."), { recursive: true });
  // Streamed through a short-lived signed URL, so a large original never sits in memory.
  const url = (await objectStore(sb).signedUrls([path], 600))[path];
  if (!url) throw new Error(`could not sign ${path}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`download failed for ${path} (${res.status})`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(dest));
  return dest;
}

export async function checkMediaJob(sb: SupabaseClient, cfg: WorkerConfig, payload: { mediaId: string }) {
  const { data: m } = await sb.from("media").select("id, story_id, storage_path, role, original_name, status").eq("id", payload.mediaId).single();
  if (!m || m.status === "replaced") return { skipped: true };
  await sb.from("media").update({ status: "checking" }).eq("id", m.id);
  const local = await fetchObject(sb, cfg, m.storage_path);
  if (m.role === "voiceover" || m.role === "music") {
    // Sound only: it needs a sound track and a sensible length; no picture checks, no reclassifying.
    const p = await probeMedia(local).catch(() => null);
    const findings = !p?.audio
      ? [{ code: "no-audio", severity: "failure", message: "This file has no sound we can use.", advice: "Upload the recording as an MP3, M4A or WAV file." }]
      : p.durationSec < 1
        ? [{ code: "too-short", severity: "failure", message: "This recording is shorter than a second.", advice: "Record the whole line and upload it again." }]
        : m.role === "voiceover" && p.durationSec > 60
          ? [{ code: "long-voiceover", severity: "warning", message: "This voiceover is longer than a minute; only the first minute is used.", advice: "Record each part of the script as its own short file." }]
          : [];
    const usable = !findings.some((f) => f.severity === "failure");
    await sb.from("media").update({ status: usable ? "checked" : "unusable", check_report: { usable, findings, metrics: {}, durationSec: p?.durationSec }, updated_at: new Date().toISOString() }).eq("id", m.id);
    return { usable, findings: findings.length };
  }
  const isDoc = /\.(pdf|png|jpe?g|heic)$/i.test(m.original_name);
  const report = isDoc ? { usable: true, findings: [], metrics: {} } : await checkMaterial(local, { expectSpeech: m.role === "interview" });
  const probe = "probe" in report ? report.probe : undefined;
  const classification = suggestClassification({
    name: m.original_name,
    durationSec: probe?.durationSec ?? 0,
    hasVideo: !!probe?.video,
    hasAudio: !!probe?.audio,
    ...(probe?.video ? { width: probe.video.displayWidth, height: probe.video.displayHeight } : {}),
  });
  // Bulk deliveries arrive without a shot: link to the best-matching requirement, marked as a suggestion.
  const { data: links } = await sb.from("media_requirements").select("requirement_id").eq("media_id", m.id);
  let role = m.role;
  if (!links?.length) {
    role = classification.role;
    const { data: reqs } = await sb.from("shot_requirements").select("id, shot_type, status").eq("story_id", m.story_id).is("waived_reason", null);
    const wanted = classification.shotType ?? (role === "interview" ? "medium-interview" : undefined);
    const match = (reqs ?? []).filter((r) => r.shot_type === wanted).sort((a, b) => (a.status === "essential" ? -1 : 1) - (b.status === "essential" ? -1 : 1))[0];
    if (match) await sb.from("media_requirements").insert({ media_id: m.id, requirement_id: match.id });
  }
  const { probe: _p, ...stored } = report as typeof report & { probe?: unknown };
  await sb
    .from("media")
    .update({ status: report.usable ? "checked" : "unusable", check_report: { ...stored, durationSec: probe?.durationSec, width: probe?.video?.displayWidth, height: probe?.video?.displayHeight }, classification: { ...classification, auto: !links?.length }, role, updated_at: new Date().toISOString() })
    .eq("id", m.id);
  return { usable: report.usable, findings: report.findings.length, classification };
}

function plannerFromEnv(): Planner {
  const e = process.env;
  const has = !!(e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN || (e.ANTHROPIC_FEDERATION_RULE_ID && e.ANTHROPIC_ORGANIZATION_ID));
  // A provider failure falls back to the rule-based draft (with a note) instead of failing the first cut.
  return has && e.PLANNER !== "rule-based" ? new FallbackPlanner(new AnthropicPlanner(), new RuleBasedPlanner(), (m) => console.warn(`[worker] ${m}`)) : new RuleBasedPlanner();
}

function translatorFromEnv(): Translator | undefined {
  const e = process.env;
  if (e.TRANSLATOR === "fake") return new FakeTranslator(); // local end-to-end tests only
  const has = !!(e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN || (e.ANTHROPIC_FEDERATION_RULE_ID && e.ANTHROPIC_ORGANIZATION_ID));
  return has && e.PLANNER !== "rule-based" && e.TRANSLATOR !== "off" ? new AnthropicTranslator() : undefined;
}

const LANGUAGE_NAMES: Record<string, string> = { en: "English", vi: "Vietnamese", bn: "Bangla" };

function fitCheckerFromEnv(): FitChecker {
  const e = process.env;
  const has = !!(e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN || (e.ANTHROPIC_FEDERATION_RULE_ID && e.ANTHROPIC_ORGANIZATION_ID));
  return has && e.PLANNER !== "rule-based" ? new AnthropicFitChecker() : new RuleBasedFitChecker();
}

export async function firstCutJob(sb: SupabaseClient, cfg: WorkerConfig, job: { id: string; story_id: string; payload: { mediaVersion: string; allowMismatch?: boolean } }) {
  const r = await assessReadiness(sb, job.story_id);
  if (r.pendingChecks > 0) throw new RetryLater(10, `${r.pendingChecks} file(s) still being checked`);
  const { data: story } = await sb.from("stories").select("id, association_id, title, format, request, illustrative, music_url, associations(name, cta_headline, cta_action)").eq("id", job.story_id).single();
  if (!story) throw new Error("story missing");
  const assocCta = story.associations as unknown as { name?: string; cta_headline?: string | null; cta_action?: string | null } | null;
  const cta = assocCta?.cta_headline ? { title: assocCta.cta_headline, ...(assocCta.cta_action ? { subtitle: assocCta.cta_action } : {}) } : undefined;
  const { data: brandRow } = await sb.from("brand_profiles").select("profile, version").eq("association_id", story.association_id).not("confirmed_at", "is", null).order("version", { ascending: false }).limit(1).maybeSingle();
  const brand = brandRow ? BrandProfileSchema.parse(brandRow.profile) : { ...cfg.fallbackBrand, associationId: story.association_id };
  if (brand.logoPath) {
    // Logos live in private storage; bring them inside the worker's media root.
    await fetchObject(sb, cfg, brand.logoPath);
    brand.logoPath = join("media", brand.logoPath);
  }
  const { data: media } = await sb.from("media").select("id, storage_path, role, original_name, speaker_name, speaker_role, description, classification, status").eq("story_id", story.id).in("status", ["checked"]);
  const { data: reqLinks } = await sb.from("media_requirements").select("media_id, shot_requirements(shot_type, editorial_purpose, what_to_film)").in("media_id", (media ?? []).map((m) => m.id));
  const uploads: UploadedFile[] = [];
  for (const m of media ?? []) {
    if (/\.(pdf|png|jpe?g|heic)$/i.test(m.original_name)) continue; // documents are for the editor, not the auto cut
    const local = await fetchObject(sb, cfg, m.storage_path);
    const reqs = (reqLinks ?? []).filter((l) => l.media_id === m.id).map((l) => l.shot_requirements as unknown as { shot_type: ShotTypeId; editorial_purpose: string; what_to_film: string });
    if (m.role === "voiceover" || m.role === "music") {
      const part = /closing$/.test(m.description ?? "") ? "closing" : "opening";
      uploads.push({ id: `m-${m.id.slice(0, 8)}`, path: local, role: m.role, ...(m.role === "voiceover" ? { part } : {}), illustrative: !!story.illustrative });
      continue;
    }
    const isInterview = m.role === "interview" || reqs.some((q) => q.shot_type.includes("interview"));
    uploads.push({
      id: `m-${m.id.slice(0, 8)}`,
      path: local,
      role: isInterview ? "interview" : "supporting",
      ...(isInterview ? { speaker: { name: m.speaker_name ?? "Speaker", ...(m.speaker_role ? { role: m.speaker_role } : {}) } } : { description: m.description ?? reqs.map((q) => `${q.what_to_film} (${q.editorial_purpose})`).join("; ") ?? m.original_name }),
      illustrative: !!story.illustrative,
    });
  }
  const req = story.request as { whatIsHappening: string; audience: string; desiredOutcome: string; knownFacts?: string; sensitivities?: string; language?: string; interviewLanguage?: string; products?: Array<{ name: string }>; voiceover?: boolean; music?: boolean; storyLanguage?: string };
  // Music from a link, when nobody uploaded a file. A link that can't be used doesn't stop the cut.
  const soundNotes: string[] = [];
  if (req.music && story.music_url && !uploads.some((u) => u.role === "music")) {
    const dest = join(cfg.workDir, "media", "music-links", `${story.id}.audio`);
    await mkdir(dirname(dest), { recursive: true });
    try {
      await fetchMusicLink(story.music_url, dest);
      uploads.push({ id: `ml-${story.id.slice(0, 8)}`, path: dest, role: "music", illustrative: !!story.illustrative });
    } catch (e) {
      soundNotes.push(`Music link not used: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!req.voiceover) for (let i = uploads.length - 1; i >= 0; i--) if (uploads[i]!.role === "voiceover") uploads.splice(i, 1);
  if (!req.music) for (let i = uploads.length - 1; i >= 0; i--) if (uploads[i]!.role === "music") uploads.splice(i, 1);
  const { data: approvedBrief } = await sb.from("briefs").select("content").eq("story_id", story.id).not("approved_at", "is", null).order("version", { ascending: false }).limit(1).maybeSingle();
  const voScript = (approvedBrief?.content as { voiceover?: { opening?: string; closing?: string } } | undefined)?.voiceover;
  // Transcribe in the language people speak on camera, not the language the brief is written in.
  const spoken = req.interviewLanguage ?? req.language;
  for (const u of uploads) if (u.role === "interview" && spoken) u.language = spoken;
  const report = await runFirstCut({
    story: { storyId: `s-${story.id.slice(0, 8)}`, associationId: story.association_id, title: story.title, format: story.format as FormatId, whatIsHappening: req.whatIsHappening, audience: req.audience, desiredOutcome: req.desiredOutcome, ...(req.knownFacts ? { knownFacts: req.knownFacts } : {}), ...(req.sensitivities ? { sensitivities: req.sensitivities } : {}), ...(req.language ? { language: req.language } : {}), ...(cta ? { callToAction: cta } : {}) },
    brand,
    uploads,
    mediaRoot: cfg.workDir,
    workDir: join(cfg.workDir, "renders", job.id),
    transcriber: transcriberFromEnv(),
    planner: plannerFromEnv(),
    fit: { checker: fitCheckerFromEnv(), ...(assocCta?.name ? { organisation: assocCta.name.replace(/\s*\((fictional|illustrative)\)$/i, "") } : {}), ...(req.products?.length ? { featuring: req.products.map((p) => p.name) } : {}), override: !!job.payload.allowMismatch },
    ...(story.illustrative ? { disclosure: "Illustrative demonstration" } : {}),
    ...(voScript ? { voiceoverScript: voScript } : {}),
    ...(req.storyLanguage ? { captionLanguage: req.storyLanguage } : {}),
    ...(req.storyLanguage && translatorFromEnv() ? { translator: translatorFromEnv()! } : {}),
  });
  if (soundNotes.length) {
    report.sound ??= { voiceover: [], skipped: [] };
    for (const n of soundNotes) report.sound.skipped.push({ id: "music-link", reason: n });
  }

  // A processing failure (as opposed to missing material) goes back to the queue,
  // which retries with backoff and marks the story failed only after the last attempt.
  if (report.status === "failed") throw new Error(report.error ?? "first cut failed");

  let method: "ffmpeg" | "canva" = "ffmpeg";
  let disclosure: string | undefined;
  const files: Record<string, string> = {};
  if (report.status === "rendered") {
    const edl = JSON.parse(await readFile(report.edlPath!, "utf8"));
    const branded = await produceBranded({ edl, ffmpegFilm: report.renders[0]!.video, mediaRoot: cfg.workDir, outDir: join(cfg.workDir, "renders", job.id, "branded"), fields: { title: story.title, callToAction: edl.graphics.find((g: { kind: string }) => g.kind === "end-card-text")?.primaryText } });
    method = branded.film.method;
    disclosure = branded.disclosure;
    // Name each stored file by its role: several renders share the same local file name.
    const up = async (local: string, name: string) => {
      const key = `${story.association_id}/${story.id}/renders/${job.id}/${name}`;
      await objectStore(sb).put(key, await readFile(local), local.endsWith(".mp4") ? "video/mp4" : local.endsWith(".png") ? "image/png" : local.endsWith(".json") ? "application/json" : "text/plain");
      return key;
    };
    for (const rr of report.renders) {
      files[`${rr.name}.mp4`] = await up(rr.video, `${rr.name}.mp4`);
      files[`${rr.name}.srt`] = await up(rr.srt, `${rr.name}.srt`);
    }
    files["thumbnail.png"] = await up(branded.thumbnail.path, "thumbnail.png");
    files["edl.json"] = await up(report.edlPath!, "edl.json");
    // The editorial plan is what focused revisions change (no re-upload, no re-transcription).
    files["editorial-plan.json"] = await up(join(dirname(dirname(report.edlPath!)), "editorial-plan.json"), "editorial-plan.json");
  }
  const { count } = await sb.from("renders").select("id", { count: "exact", head: true }).eq("story_id", story.id);
  const { data: render, error: rErr } = await sb.from("renders").insert({ story_id: story.id, job_id: job.id, version: (count ?? 0) + 1, method, report: { ...report, files, disclosure, mediaVersion: job.payload.mediaVersion } }).select("id").single();
  if (rErr || !render) throw new Error(`could not record render: ${rErr?.message}`);
  if (report.verification.length) {
    await sb.from("verification_items").insert(
      report.verification.map((v) => ({ story_id: story.id, render_id: render.id, kind: v.kind, message: v.message, quote: v.quote, at_sec: v.atSec, in_cut: v.inCut, brief_statement: v.briefStatement ?? null })),
    );
  }

  // Canva outputs for this render (never blocks the FFmpeg path; skipped quietly if Canva is off).
  if (report.status === "rendered") await sb.from("jobs").insert({ kind: "canva", story_id: story.id, dedupe_key: `canva:${render.id}`, payload: { renderId: render.id } });

  const status = report.status === "rendered" ? "first-cut-ready" : report.status === "needs-material" ? "needs-material" : "failed";
  // One story state drives every message: a fit hold says so, rather than "the first cut can start".
  const held = report.status === "needs-material" && report.fit?.fits === "no" && !report.fit.overridden;
  const next = report.status === "rendered" ? "Review the first cut" : held ? "Check the interview: it doesn't seem to match the story" : report.needs.join(" ") || report.error || "Check the first-cut report";
  await sb.from("stories").update({ status, next_action: next.slice(0, 300), updated_at: new Date().toISOString() }).eq("id", story.id);
  // Everything worth keeping is now in storage; the local render files would otherwise fill the worker's disk.
  await rm(join(cfg.workDir, "renders", job.id), { recursive: true, force: true });
  return { status: report.status, files };
}


const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/**
 * Publication package for an APPROVED render: the films, subtitles, thumbnail, a story sheet
 * with verbatim quotes and credits, and the approval and consent record. Nothing is published
 * automatically; the package is for the association to post themselves.
 */
export async function packageJob(sb: SupabaseClient, cfg: WorkerConfig, job: { id: string; story_id: string; payload: { renderId: string } }) {
  const { data: story } = await sb.from("stories").select("id, title, status, association_id, illustrative, request, confirmed_impact, associations(name, website)").eq("id", job.story_id).single();
  if (!story) throw new Error("story not found");
  if (story.status !== "approved") throw new Error(`story is ${story.status}, not approved; package not built`);
  const { data: render } = await sb.from("renders").select("id, version, method, report").eq("id", job.payload.renderId).single();
  if (!render) throw new Error("render not found");
  const report = render.report as { files: Record<string, string>; disclosure?: string; planner?: { planner: string; model?: string; centralQuestion?: string }; verification?: unknown[] };
  const { data: approvals } = await sb.from("approvals").select("stage, decision, note, decided_by_label, created_at").eq("render_id", render.id).order("created_at");
  const { data: checks } = await sb.from("verification_items").select("kind, message, quote, resolution, resolved_at").eq("render_id", render.id);
  const { data: links } = await sb.from("contributor_links").select("label, processing_consent_at, submitted_at").eq("story_id", story.id);
  const { data: brief } = await sb.from("briefs").select("content, generator, model").eq("story_id", story.id).not("approved_at", "is", null).order("version", { ascending: false }).limit(1).single();
  const assocName = (story.associations as unknown as { name: string }).name;

  const dir = join(cfg.workDir, "packages", job.id);
  const root = join(dir, "story-package");
  await rm(dir, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  const included: string[] = [];
  for (const [name, path] of Object.entries(report.files)) {
    if (name === "edl.json" || name === "editorial-plan.json") continue;
    const local = await fetchObject(sb, cfg, path);
    await writeFile(join(root, name), await readFile(local));
    included.push(name);
  }
  // Canva social cards: only outputs a person has visually confirmed go in the package.
  const { data: canvaRows } = await sb.from("canva_outputs").select("status, design_id, edit_url, previews, problems, omitted, confirmed_at, component_key").eq("render_id", render.id).order("created_at", { ascending: false });
  const canva = canvaRows?.[0];
  const canvaLines: string[] = [];
  if (canva?.status === "ready") {
    await mkdir(join(root, "canva-social-cards"), { recursive: true });
    for (const [pageNo, path] of Object.entries(canva.previews as Record<string, string>)) {
      const name = `canva-social-cards/card-${pageNo}.png`;
      await writeFile(join(root, name), await readFile(await fetchObject(sb, cfg, path)));
      included.push(name);
    }
    canvaLines.push(`Social cards generated in Canva from the association's template and checked by a reviewer. Editable design: ${canva.edit_url}`);
    for (const o of canva.omitted as Array<{ role: string; reason: string }>) canvaLines.push(`- Not included: ${o.role.split(":")[0]}. ${o.reason}`);
  } else if (canva) {
    // The package goes to the association: plain words, no server settings or error text.
    canvaLines.push(canva.status === "unavailable" ? "No Canva social cards in this package: Canva isn't connected. Use the thumbnail and the films." : canva.status === "needs-visual-review" ? "No Canva social cards in this package: nobody has checked them yet. Use the thumbnail and the films." : "No Canva social cards in this package: they couldn't be made or didn't pass the checks. Use the thumbnail and the films.");
  }
  const edl = JSON.parse(await readFile(await fetchObject(sb, cfg, report.files["edl.json"]!), "utf8")) as { tracks: { dialogue: Array<{ transcript: string; timelineStart: number; assetId: string; editorialPurpose: string }> }; graphics: Array<{ kind: string; primaryText?: string; secondaryText?: string }> };
  // Credits come from the media records (the names agreed with the speakers), not only from the film's captions.
  const { data: named } = await sb.from("media").select("speaker_name, speaker_role").eq("story_id", story.id).eq("role", "interview").neq("status", "replaced");
  const fromMedia = (named ?? []).filter((m) => m.speaker_name && m.speaker_name !== "Speaker").map((m) => [m.speaker_name as string, (m.speaker_role as string | null) ?? undefined] as [string, string | undefined]);
  const speakers = fromMedia.length ? [...new Map(fromMedia).entries()] : [...new Map(edl.graphics.filter((g) => g.kind === "lower-third" && g.primaryText).map((g) => [g.primaryText!, g.secondaryText])).entries()];
  const summary = (brief?.content as { summary?: string } | undefined)?.summary ?? "";
  const md = [
    `# ${story.title}`,
    "",
    story.illustrative ? "**Illustrative demonstration. Not a real story.**\n" : "",
    `Association: ${assocName}`,
    `Film version: ${render.version} (${render.method === "canva" ? "Canva export" : "rendered with FFmpeg"})`,
    report.disclosure ? `Disclosure: ${report.disclosure}` : "",
    "",
    "## Summary (from the approved brief)",
    summary,
    "",
    "## Quotes used in the film (verbatim, as transcribed)",
    "Times are positions in this film version (minutes:seconds). Transcription can mishear words. Check each quote against the film before using it in text.",
    ...edl.tracks.dialogue.map((e) => `- ${fmtTime(e.timelineStart)} "${e.transcript}"`),
    "",
    "## Credits",
    ...speakers.map(([n, r]) => (n === "Speaker" ? "- Speaker name not provided: add it before posting." : `- ${n}${r ? `, ${r}` : ""}`)),
    ...[...new Set((links ?? []).filter((l) => l.submitted_at).map((l) => l.label ?? "Contributor"))].map((l) => `- Filmed by: ${l}`),
    "",
    ...(canvaLines.length ? ["## Social cards", ...canvaLines, ""] : []),
    "## Before posting",
    "- Post from the association's own accounts. This package is never published automatically.",
    "- Use the subtitle files (.srt) when uploading, so captions stay accurate.",
    "",
  ].filter((l) => l !== "").join("\n").replace(/\n## /g, "\n\n## ");
  await writeFile(join(root, "story.md"), md + "\n");

  // Written story and social copy: drafts built only from the approved film's verbatim lines.
  const { data: storyMedia } = await sb.from("media").select("id, speaker_name, speaker_role").eq("story_id", story.id);
  const speakerFor = (assetId: string) => {
    const m = (storyMedia ?? []).find((x) => assetId === `m-${String(x.id).slice(0, 8)}`);
    return m?.speaker_name && m.speaker_name !== "Speaker" ? { speaker: m.speaker_name, ...(m.speaker_role ? { role: m.speaker_role } : {}) } : {};
  };
  const endCard = edl.graphics.find((g) => g.kind === "end-card-text");
  const impact = story.confirmed_impact as { value: string; description: string; sourcePeriod: string; confirmedBy?: string } | null;
  const writeup = {
    title: story.title,
    associationName: assocName,
    summary,
    lines: (edl.tracks.dialogue as Array<{ transcript: string; assetId: string; editorialPurpose: string }>).map((d) => ({ text: d.transcript.trim(), purpose: d.editorialPurpose, ...speakerFor(d.assetId) })),
    callToAction: { title: endCard?.primaryText ?? "Contact the association", ...(endCard?.secondaryText ? { subtitle: endCard.secondaryText } : {}) },
    ...((story.associations as unknown as { website?: string }).website ? { website: (story.associations as unknown as { website: string }).website } : {}),
    illustrative: !!story.illustrative,
    ...(impact?.confirmedBy ? { confirmedImpact: impact } : {}),
  };
  // Only the outputs the commissioner asked for; older stories without a choice get all of them.
  const wanted = new Set<string>((story.request as { outputs?: string[] } | null)?.outputs ?? ["video", "social", "article", "release"]);
  const written: string[] = [];
  if (wanted.has("article")) written.push("written-story.md");
  if (wanted.has("social")) written.push("social-copy.md");
  if (wanted.has("release")) written.push("media-release.md");
  if (wanted.has("article")) await writeFile(join(root, "written-story.md"), writtenStory(writeup));
  if (wanted.has("social")) await writeFile(join(root, "social-copy.md"), socialCopyMarkdown(writeup));
  if (wanted.has("release")) await writeFile(join(root, "media-release.md"), mediaRelease(writeup));
  // A story made in another language gets each written piece in that language too, marked as a machine
  // translation to check; the English drafts stay alongside. Without a translator the package says so.
  const storyLanguage = (story.request as { storyLanguage?: string } | null)?.storyLanguage;
  const languageNotes: string[] = [];
  if (storyLanguage && storyLanguage !== "en" && written.length) {
    const tr = translatorFromEnv();
    const langName = LANGUAGE_NAMES[storyLanguage] ?? storyLanguage;
    if (!tr) languageNotes.push(`The written pieces are drafts in English. This story is in ${langName}: translate them before posting.`);
    else {
      for (const name of [...written]) {
        try {
          const [text] = await tr.translate([await readFile(join(root, name), "utf8")], "en", storyLanguage);
          const out = name.replace(/\.md$/, `.${storyLanguage}.md`);
          await writeFile(join(root, out), `> Machine translation into ${langName} of ${name}. A fluent speaker must check it, and every quote against the film, before posting.\n\n${text}\n`);
          written.push(out);
        } catch {
          languageNotes.push(`${name} couldn't be translated into ${langName}. Translate it before posting.`);
        }
      }
    }
  }
  if (languageNotes.length) await writeFile(join(root, "story.md"), `${md}\n\n## Language\n${languageNotes.map((n) => `- ${n}`).join("\n")}\n`);
  const record = {
    story: { id: story.id, title: story.title, association: assocName, illustrative: story.illustrative },
    render: { id: render.id, version: render.version, method: render.method },
    brief: { generator: brief?.generator, model: brief?.model ?? null },
    editorialSelection: report.planner ? { planner: report.planner.planner, model: report.planner.model ?? null } : null,
    approvals: approvals ?? [],
    factChecks: checks ?? [],
    contributorConsent: (links ?? []).map((l) => ({ label: l.label, consentAt: l.processing_consent_at, submittedAt: l.submitted_at })),
    files: [...included, "story.md", ...written],
    canva: canva ? { status: canva.status, designId: canva.design_id, confirmedAt: canva.confirmed_at } : null,
    builtAt: new Date().toISOString(),
  };
  await writeFile(join(root, "approval-record.json"), JSON.stringify(record, null, 2) + "\n");
  const zipPath = join(dir, `story-package-v${render.version}.zip`);
  await promisify(execFile)("zip", ["-q", "-r", "-X", zipPath, "story-package"], { cwd: dir });
  const key = `${story.association_id}/${story.id}/packages/${render.id}/${basename(zipPath)}`;
  await objectStore(sb).put(key, await readFile(zipPath), "application/zip");
  await sb.from("packages").insert({ story_id: story.id, render_id: render.id, storage_path: key, manifest: record });
  await sb.from("stories").update({ status: "packaged", next_action: "Download the publication package", updated_at: new Date().toISOString() }).eq("id", story.id);
  await rm(dir, { recursive: true, force: true });
  return { package: key, files: [...included, "story.md", "written-story.md", "social-copy.md", "approval-record.json"] };
}
