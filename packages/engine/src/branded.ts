import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { CanvaClient, CanvaError, checkMapping, type AutofillValue, type SemanticField } from "./canva.js";
import { probe, type ProbeInfo } from "./probe.js";
import { FFMPEG, runOk } from "./proc.js";
import type { Edl } from "./schema.js";
import { renderThumbnail } from "./thumbnail.js";

/**
 * Branded production step. The FFmpeg render (already branded from the
 * association's confirmed brand profile) is always the master. Canva is used
 * when the association has a mapped template, a connection, and the result
 * passes inspection; otherwise the FFmpeg output is used and the reason is
 * recorded. A local render is never labelled as a Canva export.
 */

export interface BrandedOutputs {
  film: {
    method: "canva" | "ffmpeg";
    path: string;
    canvaDesignUrl?: string;
    /** Why Canva was not used for the film, if it wasn't. */
    fallbackReason?: string;
    inspection?: { durationSec: number; expectedSec: number; hasAudio: boolean; width: number; height: number };
  };
  thumbnail: { method: "canva" | "ffmpeg"; path: string; canvaDesignUrl?: string; fallbackReason?: string };
  /** One line for the review screen and the package README. */
  disclosure: string;
}

export interface BrandedInput {
  edl: Edl;
  /** Path to the FFmpeg-rendered film for this EDL. */
  ffmpegFilm: string;
  mediaRoot: string;
  outDir: string;
  canva?: CanvaClient;
  /** Text values for template fields. */
  fields: { title: string; speakerName?: string; speakerRole?: string; callToAction?: string; associationName?: string; disclosure?: string };
  /** Accept a Canva film only if its duration is within this many seconds of the edit (templates may add a branded intro/outro). */
  maxExtraSec?: number;
}

function safeJoin(root: string, p: string): string {
  const abs = resolve(root, p);
  const rel = relative(resolve(root), abs);
  if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(`asset path escapes media root: ${p}`);
  return abs;
}

function textValue(v?: string): AutofillValue | undefined {
  return v ? { type: "text", text: v } : undefined;
}

function buildData(mapping: Record<string, string>, values: Partial<Record<SemanticField, AutofillValue>>): Record<string, AutofillValue> {
  const data: Record<string, AutofillValue> = {};
  for (const [semantic, field] of Object.entries(mapping)) {
    const v = values[semantic as SemanticField];
    if (v) data[field] = v;
  }
  return data;
}

/** Accept a Canva export only if it keeps the edit's timing and audio. */
export function inspectCanvaFilm(p: ProbeInfo, expectedSec: number, maxExtraSec: number): string | undefined {
  if (!p.video) return "The Canva export has no video stream.";
  if (!p.audio) return "The Canva export lost the interview audio.";
  if (p.durationSec < expectedSec - 0.5) return `The Canva export is shorter than the edit (${p.durationSec.toFixed(1)}s vs ${expectedSec.toFixed(1)}s), so words would be cut.`;
  if (p.durationSec > expectedSec + maxExtraSec) return `The Canva export is ${(p.durationSec - expectedSec).toFixed(1)}s longer than the edit, more than the template should add.`;
  return undefined;
}

export async function produceBranded(i: BrandedInput): Promise<BrandedOutputs> {
  await mkdir(i.outDir, { recursive: true });
  const brand = i.edl.brand;
  const c = brand.canva;
  const expected = i.edl.durationSec;
  const f = i.fields;
  const texts: Partial<Record<SemanticField, AutofillValue>> = {
    title: textValue(f.title),
    speakerName: textValue(f.speakerName),
    speakerRole: textValue(f.speakerRole),
    callToAction: textValue(f.callToAction),
    associationName: textValue(f.associationName ?? brand.displayName),
    disclosure: textValue(f.disclosure),
  };

  // ---------------- film
  let film: BrandedOutputs["film"] = { method: "ffmpeg", path: i.ffmpegFilm };
  if (!c?.brandTemplateId) film.fallbackReason = "No Canva video template is configured for this association.";
  else if (!c.videoTemplateVerifiedBy) film.fallbackReason = "The Canva video template has not been tested and confirmed by a person yet.";
  else if (!i.canva) film.fallbackReason = "Canva is not connected.";
  else {
    try {
      const dataset = await i.canva.getBrandTemplateDataset(c.brandTemplateId);
      const problems = checkMapping(c.fieldMappings, dataset, ["film"]);
      if (problems.length) throw new CanvaError(problems.join(" "), "mapping_invalid");
      const asset = await i.canva.uploadAsset(i.ffmpegFilm, `${i.edl.storyId}-v${i.edl.edlVersion}`);
      const design = await i.canva.autofill(c.brandTemplateId, buildData(c.fieldMappings, { ...texts, film: { type: "video", asset_id: asset.id } }), f.title);
      const quality = i.edl.output.height > i.edl.output.width ? "vertical_1080p" : "horizontal_1080p";
      const [url] = await i.canva.export(design.id, { type: "mp4", quality });
      const dest = join(i.outDir, `${i.edl.storyId}-v${i.edl.edlVersion}-canva.mp4`);
      await i.canva.download(url!, dest);
      const p = await probe(dest);
      const reject = inspectCanvaFilm(p, expected, i.maxExtraSec ?? 6);
      const inspection = { durationSec: p.durationSec, expectedSec: expected, hasAudio: !!p.audio, width: p.video?.displayWidth ?? 0, height: p.video?.displayHeight ?? 0 };
      film = reject
        ? { method: "ffmpeg", path: i.ffmpegFilm, canvaDesignUrl: design.editUrl, fallbackReason: reject, inspection }
        : { method: "canva", path: dest, canvaDesignUrl: design.editUrl, inspection };
    } catch (e) {
      film = { method: "ffmpeg", path: i.ffmpegFilm, fallbackReason: e instanceof Error ? e.message : String(e) };
    }
  }

  // ---------------- thumbnail: a clean SOURCE frame of the first speaker shot (no burned-in captions)
  // The longest speaker shot in the film as cut, taken from its middle: never a slate or title card at the head of the file.
  const aroll = i.edl.tracks.video.filter((v) => v.role === "a-roll" && v.assetId).sort((a, b) => b.timelineEnd - b.timelineStart - (a.timelineEnd - a.timelineStart))[0];
  const src = aroll ? i.edl.assets.find((a) => a.id === aroll.assetId) : undefined;
  const stillPath = join(i.outDir, "thumbnail-frame.png");
  const ffThumb = join(i.outDir, `${i.edl.storyId}-thumbnail.png`);
  const [stillSrc, stillAt] = src && aroll ? [safeJoin(i.mediaRoot, src.path), aroll.sourceIn + (aroll.timelineEnd - aroll.timelineStart) / 2] : [i.ffmpegFilm, 1];
  await runOk(FFMPEG, ["-hide_banner", "-y", "-v", "error", "-nostdin", "-ss", stillAt.toFixed(3), "-i", stillSrc, "-frames:v", "1", stillPath], { timeoutMs: 60_000 });
  let thumbnail: BrandedOutputs["thumbnail"];
  const renderFallback = async (reason: string, designUrl?: string): Promise<BrandedOutputs["thumbnail"]> => {
    await renderThumbnail({
      framePath: stillPath,
      atSec: 0,
      brand,
      title: f.title,
      ...(brand.logoPath ? { logoPath: safeJoin(i.mediaRoot, brand.logoPath) } : {}),
      out: ffThumb,
      workDir: i.outDir,
    });
    return { method: "ffmpeg", path: ffThumb, fallbackReason: reason, ...(designUrl ? { canvaDesignUrl: designUrl } : {}) };
  };
  if (!c?.thumbnailTemplateId) thumbnail = await renderFallback("No Canva thumbnail template is configured for this association.");
  else if (!i.canva) thumbnail = await renderFallback("Canva is not connected.");
  else {
    try {
      const dataset = await i.canva.getBrandTemplateDataset(c.thumbnailTemplateId);
      const problems = checkMapping(c.thumbnailFieldMappings, dataset, ["title"]);
      if (problems.length) throw new CanvaError(problems.join(" "), "mapping_invalid");
      const img = c.thumbnailFieldMappings.thumbnailImage ? await i.canva.uploadAsset(stillPath, `${i.edl.storyId}-frame`) : undefined;
      const design = await i.canva.autofill(c.thumbnailTemplateId, buildData(c.thumbnailFieldMappings, { ...texts, ...(img ? { thumbnailImage: { type: "image", asset_id: img.id } } : {}) }), `${f.title} thumbnail`);
      const [url] = await i.canva.export(design.id, { type: "png" });
      const dest = join(i.outDir, `${i.edl.storyId}-thumbnail-canva.png`);
      await i.canva.download(url!, dest);
      thumbnail = { method: "canva", path: dest, canvaDesignUrl: design.editUrl };
    } catch (e) {
      thumbnail = await renderFallback(e instanceof Error ? e.message : String(e));
    }
  }

  const disclosure =
    film.method === "canva"
      ? "Edited by Story Studio (FFmpeg); branded and exported in Canva."
      : `Edited and branded by Story Studio with FFmpeg from the association's confirmed brand profile${film.fallbackReason ? `; Canva was not used for the film (${canvaNote(film.fallbackReason)})` : ""}.`;
  const out: BrandedOutputs = { film, thumbnail, disclosure };
  await writeFile(join(i.outDir, "branded-outputs.json"), JSON.stringify(out, null, 2));
  return out;
}

/** The disclosure is published with the film: known reasons in plain words, anything else generic. */
function canvaNote(reason: string): string {
  if (/no canva video template/i.test(reason)) return "no Canva video template is set up for this association";
  if (/not been tested and confirmed/i.test(reason)) return "its Canva video template has not been checked by a person yet";
  if (/not connected/i.test(reason)) return "Canva is not connected";
  return "the Canva version did not pass the automatic checks";
}
