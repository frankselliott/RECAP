/**
 * Canva step for one render: social cards in the association's Canva variant.
 *
 * Runs after the FFmpeg first cut, which stays the master. Every outcome is
 * recorded as a canva_outputs row tied to the story and render, including
 * "unavailable" and "blocked", so the review page can say plainly why there is
 * no Canva output. Nothing here can stop the FFmpeg path.
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canvaFromEnv } from "@studio/core";
import {
  CanvaError,
  buildComponentData,
  checkGuardZones,
  checkLiveDataset,
  decodeImage,
  loadCanvaRegistry,
  type Edl,
  type StoryCardContent,
} from "@studio/engine";
import { RetryLater, fetchObject, type WorkerConfig } from "./jobs.js";

const run = promisify(execFile);
const COMPONENT = "social-card-4x5";

type Row = Record<string, unknown>;

export async function canvaJob(sb: SupabaseClient, cfg: WorkerConfig, job: { id: string; story_id: string; attempts: number; payload: { renderId: string } }) {
  const registry = await loadCanvaRegistry();
  const component = registry.components.find((c) => c.key === COMPONENT)!;
  const { data: story } = await sb.from("stories").select("id, title, request, illustrative, confirmed_impact, association_id, associations(slug, website, cta_headline, cta_action)").eq("id", job.story_id).single();
  if (!story) throw new Error("story not found");
  const { data: render } = await sb.from("renders").select("id, version, report").eq("id", job.payload.renderId).single();
  if (!render) throw new Error("render not found");
  const assoc = story.associations as unknown as { slug: string; website: string | null; cta_headline: string | null; cta_action: string | null };
  const variant = registry.associations[assoc.slug]?.variants[COMPONENT];

  const base = { story_id: story.id, render_id: render.id, component_key: component.key, component_version: component.version, registry_version: registry.version, variant_design_id: variant?.designId ?? null };
  const record = async (row: Row) => {
    const { data, error } = await sb.from("canva_outputs").insert({ ...base, ...row }).select("id").single();
    if (error || !data) throw new Error(`could not record Canva output: ${error?.message}`);
    return data.id as string;
  };

  if (!variant) return { status: "unavailable", id: await record({ status: "unavailable", problems: [`No Canva variant is registered for ${assoc.slug} in registry ${registry.version}.`] }) };

  // ---- gather approved material (nothing invented)
  const report = render.report as { files: Record<string, string> };
  if (!report.files?.["edl.json"]) return { status: "blocked", id: await record({ status: "blocked", problems: ["This render has no edit decision list, so there is no approved material to use."] }) };
  const edl = JSON.parse(await readFile(await fetchObject(sb, cfg, report.files["edl.json"]), "utf8")) as Edl;
  const { data: media } = await sb.from("media").select("id, storage_path, speaker_name, speaker_role, original_name").eq("story_id", story.id);
  const mediaFor = (assetId: string | undefined) => (media ?? []).find((m) => assetId === `m-${String(m.id).slice(0, 8)}`);

  // Quote: a whole dialogue segment from the approved cut, short enough for the card, with a named speaker.
  const limit = component.fields.quote_text?.maxChars ?? 115;
  const candidates = edl.tracks.dialogue
    .map((d) => ({ d, m: mediaFor(d.assetId) }))
    .filter(({ d }) => d.transcript.trim().length <= limit && /[.!?]$/.test(d.transcript.trim()));
  const pref = ["practical-advice", "outcome", "challenge", "evidence", "explanation", "context", "opening"];
  candidates.sort((a, b) => pref.indexOf(a.d.editorialPurpose) - pref.indexOf(b.d.editorialPurpose));
  const pick = candidates[0];
  const speaker = pick?.m?.speaker_name && pick.m.speaker_name !== "Speaker" ? pick.m.speaker_name : undefined;

  // Photo: a clean frame from the middle of the first supporting shot in the cut (source file, no captions).
  const supportingIds = new Set(edl.assets.filter((a) => a.kind === "broll" || a.kind === "still").map((a) => a.id));
  const clip = edl.tracks.video.find((v) => v.role === "b-roll" && v.assetId && supportingIds.has(v.assetId));
  const shot = clip && { assetId: clip.assetId!, mid: clip.sourceIn + (clip.timelineEnd - clip.timelineStart) / 2 };
  const shotMedia = shot && mediaFor(shot.assetId);
  const req = story.request as { location?: string };
  const impact = story.confirmed_impact as StoryCardContent["impact"] | null;

  const content: StoryCardContent = {
    storyHeadline: story.title,
    ...(req.location ? { storyLocation: req.location } : story.illustrative ? { storyLocation: "Illustrative story" } : {}),
    ...(assoc.website ? { associationWebsite: assoc.website } : {}),
    ...(pick ? { quote: { text: pick.d.transcript.trim(), transcript: pick.d.transcript, ...(speaker ? { speakerName: speaker } : {}), ...(pick.m?.speaker_role ? { speakerRole: pick.m.speaker_role } : {}) } } : {}),
    ...(impact?.confirmedBy ? { impact } : {}),
    ...(assoc.cta_headline && assoc.cta_action ? { opportunity: { headline: assoc.cta_headline, action: assoc.cta_action } } : {}),
  };
  const shotKey = shot && shotMedia ? `${shotMedia.storage_path}@${shot.mid.toFixed(2)}` : undefined;
  let photo: { local: string; width: number; height: number } | undefined;
  if (shot && shotMedia) {
    const dir = join(cfg.workDir, "canva", job.id);
    await mkdir(dir, { recursive: true });
    const local = join(dir, "story-photo.png");
    const src = await fetchObject(sb, cfg, shotMedia.storage_path);
    await run("ffmpeg", ["-v", "error", "-y", "-ss", String(shot.mid), "-i", src, "-frames:v", "1", local]);
    const img = await decodeImage(local);
    photo = { local, width: img.width, height: img.height };
    content.photos = { storyPhoto: { assetId: shotKey!, width: img.width, height: img.height, sourceLabel: `A frame from ${shotMedia.original_name}` } };
  }

  // Hash with the photo's source identity (not its upload id) so unchanged inputs are not regenerated.
  const built = buildComponentData(component, content, { variant: variant.designId });
  if (built.pages.includes(2)) built.warnings.unshift(`Listen to the quote at ${pick!.d.timelineStart.toFixed(1)} s in the film before confirming: it is taken word for word from the transcript, and transcription can mishear words.`);
  const { data: prev } = await sb.from("canva_outputs").select("id, status, design_id, edit_url, pages, omitted, problems, warnings, previews, confirmed_by, confirmed_at").eq("story_id", story.id).eq("component_key", component.key).eq("input_hash", built.inputHash).in("status", ["needs-visual-review", "ready"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (prev) {
    const { id: prevId, ...rest } = prev;
    return { status: prev.status, reused: true, id: await record({ ...rest, input_hash: built.inputHash, reused_from: prevId }) };
  }
  if (built.blocking.length) return { status: "blocked", id: await record({ status: "blocked", input_hash: built.inputHash, problems: built.blocking, omitted: built.omitted, warnings: built.warnings }) };

  const canva = await canvaFromEnv(sb, undefined, registry);
  if (!canva.ok) return { status: "unavailable", id: await record({ status: "unavailable", input_hash: built.inputHash, problems: [canva.reason], omitted: built.omitted, warnings: built.warnings }) };

  try {
    const live = checkLiveDataset(component, await canva.client.getDesignDataset(variant.designId));
    if (live.length) return { status: "failed", id: await record({ status: "failed", input_hash: built.inputHash, problems: [`The Canva variant ${variant.designId} no longer matches registry ${registry.version}:`, ...live] }) };
    const data = { ...built.data };
    if (photo && data.story_photo) {
      const asset = await canva.client.uploadAsset(photo.local, `story-${story.id.slice(0, 8)}-v${render.version}-frame`);
      data.story_photo = { type: "image", asset_id: asset.id };
    }
    const title = `${story.illustrative ? "ILLUSTRATIVE · " : ""}${story.title} · v${render.version} · ${component.label}`;
    const design = await canva.client.autofill({ designId: variant.designId }, data, title);
    const urls = await canva.client.export(design.id, { type: "png", pages: built.pages });
    const dir = join(cfg.workDir, "canva", job.id);
    await mkdir(dir, { recursive: true });
    const outId = crypto.randomUUID();
    const previews: Record<string, string> = {};
    const problems: string[] = [];
    for (const [k, url] of urls.entries()) {
      const pageNo = built.pages[k]!;
      const local = join(dir, `page-${pageNo}.png`);
      await canva.client.download(url, local);
      const page = component.pages.find((p) => p.index === pageNo)!;
      for (const p of checkGuardZones(await decodeImage(local), page, component.size)) problems.push(`Page ${pageNo} (${page.role.split(":")[0]}): ${p.zone.note}.`);
      const keyPath = `${story.association_id}/${story.id}/canva/${outId}/page-${pageNo}.png`;
      const { error } = await sb.storage.from("media").upload(keyPath, await readFile(local), { upsert: true, contentType: "image/png" });
      if (error) throw new Error(`upload ${keyPath}: ${error.message}`);
      previews[String(pageNo)] = keyPath;
    }
    const { error } = await sb.from("canva_outputs").insert({
      ...base,
      id: outId,
      input_hash: built.inputHash,
      status: problems.length ? "failed-validation" : "needs-visual-review",
      design_id: design.id,
      edit_url: design.editUrl,
      pages: built.pages,
      omitted: built.omitted,
      problems,
      warnings: built.warnings,
      previews,
    });
    if (error) throw new Error(`could not record Canva output: ${error.message}`);
    await rm(dir, { recursive: true, force: true });
    return { status: problems.length ? "failed-validation" : "needs-visual-review", id: outId, design: design.id };
  } catch (e) {
    // A freshly uploaded asset can still be processing; Canva then fails to make the preview.
    if (e instanceof CanvaError && e.code === "thumbnail_generation_error" && job.attempts < 3) throw new RetryLater(60, e.message);
    const msg = e instanceof Error ? e.message : String(e);
    return { status: "failed", id: await record({ status: "failed", input_hash: built.inputHash, problems: [`Canva: ${msg}`.slice(0, 500)] }) };
  }
}
