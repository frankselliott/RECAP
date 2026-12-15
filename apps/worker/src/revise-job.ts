/**
 * Focused revision of an existing version: apply typed changes to the stored
 * editorial plan, re-assemble, validate and render. Uses the cached normalised
 * media and the existing transcript; nothing is re-uploaded or re-transcribed.
 * The new version gets its own approvals (earlier approvals do not carry over).
 */
import { objectStore } from "@studio/core/storage";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyRevision, assemble, normalise, produceBranded, renderEdl, validateEdl, type Asset, type Edl, type EditorialPlan } from "@studio/engine";
import { fetchObject, type WorkerConfig } from "./jobs.js";

const OUTPUTS = [
  { name: "landscape-16x9", width: 1920, height: 1080 },
  { name: "vertical-9x16", width: 1080, height: 1920 },
];

const exists = (p: string) => stat(p).then((s) => s.size > 0, () => false);

export async function reviseJob(sb: SupabaseClient, cfg: WorkerConfig, job: { id: string; story_id: string; payload: { renderId: string; ops: unknown[]; requestedBy: string } }) {
  const { data: story } = await sb.from("stories").select("id, association_id, title").eq("id", job.story_id).single();
  const { data: from } = await sb.from("renders").select("id, version, report").eq("id", job.payload.renderId).single();
  if (!story || !from) throw new Error("story or version not found");
  const rep = from.report as { files: Record<string, string>; disclosure?: string; planner?: unknown; mediaVersion?: string };
  if (!rep.files["editorial-plan.json"]) throw new Error("This version was made before revisions were supported; make a new first cut first.");
  const plan = JSON.parse(await readFile(await fetchObject(sb, cfg, rep.files["editorial-plan.json"]), "utf8")) as EditorialPlan;
  const r = applyRevision(plan, job.payload.ops);
  if (!r.ok) {
    await sb.from("stories").update({ next_action: `Revision not made: ${r.errors.join(" ")}`.slice(0, 300) }).eq("id", story.id);
    return { ok: false, errors: r.errors };
  }

  // Normalised media is a cache: if this worker does not have it, rebuild it from the preserved originals.
  const root = resolve(cfg.workDir);
  const { data: media } = await sb.from("media").select("id, storage_path").eq("story_id", story.id);
  for (const a of r.plan.assets as Asset[]) {
    if (await exists(resolve(root, a.path))) continue;
    const m = (media ?? []).find((x) => a.id === `m-${String(x.id).slice(0, 8)}`);
    if (!m) throw new Error(`Source for ${a.id} not found`);
    const n = await normalise(await fetchObject(sb, cfg, m.storage_path), join(root, ".cache", "mezz"));
    a.path = relative(root, n.path);
  }
  const logo = r.plan.brand.logoPath;
  if (logo?.startsWith("media/") && !(await exists(resolve(root, logo)))) await fetchObject(sb, cfg, logo.slice("media/".length));

  const outDir = join(root, "renders", job.id);
  await mkdir(outDir, { recursive: true });
  const files: Record<string, string> = {};
  const up = async (local: string, name: string) => {
    const key = `${story.association_id}/${story.id}/renders/${job.id}/${name}`;
    await objectStore(sb).put(key, await readFile(local), local.endsWith(".mp4") ? "video/mp4" : local.endsWith(".json") ? "application/json" : "text/plain");
    return key;
  };
  const renders = [];
  let landscape: { edl: Edl; video: string } | undefined;
  for (const out of OUTPUTS) {
    const v = validateEdl(assemble({ ...r.plan, output: { ...r.plan.output, width: out.width, height: out.height } }));
    if (!v.ok) throw new Error(`Revised edit failed validation: ${v.issues.map((i) => i.message).join("; ")}`);
    const dir = join(outDir, out.name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "edl.json"), JSON.stringify(v.edl, null, 2));
    const res = await renderEdl(v.edl, { mediaRoot: root, outDir: dir, preset: "veryfast" });
    files[`${out.name}.mp4`] = await up(res.videoPath, `${out.name}.mp4`);
    files[`${out.name}.srt`] = await up(res.srtPath, `${out.name}.srt`);
    if (out.name === "landscape-16x9") {
      files["edl.json"] = await up(join(dir, "edl.json"), "edl.json");
      landscape = { edl: v.edl, video: res.videoPath };
    }
    renders.push({ name: out.name, durationSec: res.probe.durationSec, edlHash: res.edlHash, method: "ffmpeg" as const });
  }
  const planPath = join(outDir, "editorial-plan.json");
  await writeFile(planPath, JSON.stringify(r.plan, null, 2));
  files["editorial-plan.json"] = await up(planPath, "editorial-plan.json");
  // A new thumbnail from this version's own cut, so it never shows a frame the revision removed.
  if (landscape) {
    const b = await produceBranded({ edl: landscape.edl, ffmpegFilm: landscape.video, mediaRoot: root, outDir: join(outDir, "branded"), fields: { title: story.title } }).catch(() => null);
    if (b) {
      const key = `${story.association_id}/${story.id}/renders/${job.id}/thumbnail.png`;
      const ok = await objectStore(sb).put(key, await readFile(b.thumbnail.path), "image/png").then(() => true, () => false);
      if (ok) files["thumbnail.png"] = key;
    }
  }
  if (!files["thumbnail.png"] && rep.files["thumbnail.png"]) files["thumbnail.png"] = rep.files["thumbnail.png"];

  const { data: last } = await sb.from("renders").select("version").eq("story_id", story.id).order("version", { ascending: false }).limit(1).single();
  const { data: render, error } = await sb
    .from("renders")
    .insert({
      story_id: story.id,
      job_id: job.id,
      version: (last?.version ?? from.version) + 1,
      method: "ffmpeg",
      report: { status: "rendered", files, renders, disclosure: rep.disclosure, planner: rep.planner, mediaVersion: rep.mediaVersion, verification: [], revision: { fromRenderId: from.id, fromVersion: from.version, changes: r.changes, ops: job.payload.ops, requestedBy: job.payload.requestedBy } },
    })
    .select("id, version")
    .single();
  if (error || !render) throw new Error(`could not record revised version: ${error?.message}`);
  // A corrected speaker name is a fact about the clip: keep the media record in step, so credits and drafts match the film.
  for (const op of job.payload.ops as Array<{ op?: string; assetId?: string; name?: string; role?: string }>) {
    if (op.op !== "rename-speaker" || !op.assetId || !op.name) continue;
    const m = (media ?? []).find((x) => op.assetId === `m-${String(x.id).slice(0, 8)}`);
    if (m) await sb.from("media").update({ speaker_name: op.name, ...(op.role !== undefined ? { speaker_role: op.role || null } : {}) }).eq("id", m.id);
  }
  // Fact checks travel with the same source audio; their confirmations are kept, and approvals start again.
  const { data: facts } = await sb.from("verification_items").select("kind, message, quote, at_sec, in_cut, brief_statement, resolution, resolved_by, resolved_at").eq("render_id", from.id);
  if (facts?.length) await sb.from("verification_items").insert(facts.map((f) => ({ ...f, story_id: story.id, render_id: render.id })));
  await sb.from("jobs").insert({ kind: "canva", story_id: story.id, dedupe_key: `canva:${render.id}`, payload: { renderId: render.id } });
  await sb.from("stories").update({ status: "first-cut-ready", next_action: `Review version ${render.version} (revised)`, updated_at: new Date().toISOString() }).eq("id", story.id);
  await rm(outDir, { recursive: true, force: true }); // uploaded above; keep the worker's disk clear
  return { ok: true, version: render.version, changes: r.changes };
}
