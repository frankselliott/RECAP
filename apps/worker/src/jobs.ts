import { createWriteStream } from "node:fs";
import { mkdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assessReadiness, suggestClassification, type ShotTypeId } from "@studio/core";
import {
  AnthropicPlanner,
  BrandProfileSchema,
  RuleBasedPlanner,
  checkMaterial,
  produceBranded,
  runFirstCut,
  transcriberFromEnv,
  type BrandProfile,
  type FormatId,
  type Planner,
  type UploadedFile,
} from "@studio/engine";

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
async function fetchObject(sb: SupabaseClient, cfg: WorkerConfig, path: string): Promise<string> {
  const dest = join(cfg.workDir, "media", path);
  try {
    if ((await stat(dest)).size > 0) return dest;
  } catch {
    /* not cached */
  }
  await mkdir(join(dest, ".."), { recursive: true });
  const { data, error } = await sb.storage.from("media").createSignedUrl(path, 600);
  if (error || !data) throw new Error(`could not sign ${path}: ${error?.message}`);
  const res = await fetch(data.signedUrl);
  if (!res.ok || !res.body) throw new Error(`download failed for ${path} (${res.status})`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(dest));
  return dest;
}

export async function checkMediaJob(sb: SupabaseClient, cfg: WorkerConfig, payload: { mediaId: string }) {
  const { data: m } = await sb.from("media").select("id, story_id, storage_path, role, original_name, status").eq("id", payload.mediaId).single();
  if (!m || m.status === "replaced") return { skipped: true };
  await sb.from("media").update({ status: "checking" }).eq("id", m.id);
  const local = await fetchObject(sb, cfg, m.storage_path);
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
  return has && e.PLANNER !== "rule-based" ? new AnthropicPlanner() : new RuleBasedPlanner();
}

export async function firstCutJob(sb: SupabaseClient, cfg: WorkerConfig, job: { id: string; story_id: string; payload: { mediaVersion: string } }) {
  const r = await assessReadiness(sb, job.story_id);
  if (r.pendingChecks > 0) throw new RetryLater(10, `${r.pendingChecks} file(s) still being checked`);
  const { data: story } = await sb.from("stories").select("id, association_id, title, format, request, illustrative").eq("id", job.story_id).single();
  if (!story) throw new Error("story missing");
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
    const isInterview = m.role === "interview" || reqs.some((q) => q.shot_type.includes("interview"));
    uploads.push({
      id: `m-${m.id.slice(0, 8)}`,
      path: local,
      role: isInterview ? "interview" : "supporting",
      ...(isInterview ? { speaker: { name: m.speaker_name ?? "Speaker", ...(m.speaker_role ? { role: m.speaker_role } : {}) } } : { description: m.description ?? reqs.map((q) => `${q.what_to_film} (${q.editorial_purpose})`).join("; ") ?? m.original_name }),
      illustrative: !!story.illustrative,
    });
  }
  const req = story.request as { whatIsHappening: string; audience: string; desiredOutcome: string; knownFacts?: string; sensitivities?: string; language?: string };
  const report = await runFirstCut({
    story: { storyId: `s-${story.id.slice(0, 8)}`, associationId: story.association_id, title: story.title, format: story.format as FormatId, whatIsHappening: req.whatIsHappening, audience: req.audience, desiredOutcome: req.desiredOutcome, ...(req.knownFacts ? { knownFacts: req.knownFacts } : {}), ...(req.sensitivities ? { sensitivities: req.sensitivities } : {}), ...(req.language ? { language: req.language } : {}) },
    brand,
    uploads,
    mediaRoot: cfg.workDir,
    workDir: join(cfg.workDir, "renders", job.id),
    transcriber: transcriberFromEnv(),
    planner: plannerFromEnv(),
    ...(story.illustrative ? { disclosure: "Illustrative demonstration" } : {}),
  });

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
    const up = async (local: string) => {
      const key = `${story.association_id}/${story.id}/renders/${job.id}/${basename(local)}`;
      const { error } = await sb.storage.from("media").upload(key, await readFile(local), { upsert: true, contentType: local.endsWith(".mp4") ? "video/mp4" : local.endsWith(".png") ? "image/png" : "text/plain" });
      if (error) throw new Error(`upload ${key}: ${error.message}`);
      return key;
    };
    for (const rr of report.renders) {
      files[`${rr.name}.mp4`] = await up(rr.video);
      files[`${rr.name}.srt`] = await up(rr.srt);
    }
    files["thumbnail.png"] = await up(branded.thumbnail.path);
  }
  const { count } = await sb.from("renders").select("id", { count: "exact", head: true }).eq("story_id", story.id);
  await sb.from("renders").insert({ story_id: story.id, job_id: job.id, version: (count ?? 0) + 1, method, report: { ...report, files, disclosure, mediaVersion: job.payload.mediaVersion } });
  const status = report.status === "rendered" ? "first-cut-ready" : report.status === "needs-material" ? "needs-material" : "failed";
  const next = report.status === "rendered" ? "Review the first cut" : report.needs.join(" ") || report.error || "Check the first-cut report";
  await sb.from("stories").update({ status, next_action: next.slice(0, 300), updated_at: new Date().toISOString() }).eq("id", story.id);
  return { status: report.status, files };
}
