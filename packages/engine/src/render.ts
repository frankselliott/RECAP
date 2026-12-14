import { createHash } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { buildAss, buildSrt } from "./ass.js";
import { probe, type ProbeInfo } from "./probe.js";
import { FFMPEG, runOk } from "./proc.js";
import type { Edl } from "./schema.js";
import { validateEdl } from "./validate.js";

export interface RenderOptions {
  /** All asset paths must resolve inside this directory (tenant storage root). */
  mediaRoot: string;
  /** Output directory for this render. */
  outDir: string;
  /** Extra font directory (e.g. bundled Noto Sans Bengali). */
  fontsDir?: string;
  /** x264 preset; "veryfast" for previews, "medium" for deliverables. */
  preset?: "ultrafast" | "veryfast" | "fast" | "medium" | "slow";
  crf?: number;
  timeoutMs?: number;
}

export interface RenderResult {
  method: "ffmpeg";
  videoPath: string;
  srtPath: string;
  assPath: string;
  manifestPath: string;
  edlHash: string;
  probe: ProbeInfo;
  elapsedMs: number;
}

function safePath(root: string, p: string): string {
  const abs = isAbsolute(p) ? resolve(p) : resolve(root, p);
  const rel = relative(resolve(root), abs);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`asset path escapes media root: ${p}`);
  }
  return abs;
}

const f3 = (n: number) => n.toFixed(3);
const hex = (c: string) => `0x${c.slice(1)}`;

export function edlHash(edl: Edl): string {
  return createHash("sha256").update(JSON.stringify(edl)).digest("hex");
}

/**
 * Build the FFmpeg argument list for an EDL. Pure and deterministic, so the
 * exact command can be unit tested and recorded. Arguments are passed directly
 * to the binary; no shell is involved.
 */
export function buildFfmpegArgs(edl: Edl, opts: RenderOptions, files: { ass: string; out: string; fontsDir?: string }) {
  const { width: W, height: H, fps } = edl.output;
  const D = edl.durationSec;
  const assets = new Map(edl.assets.map((a) => [a.id, a]));
  const args: string[] = ["-hide_banner", "-y", "-v", "error", "-nostdin"];
  const filters: string[] = [];
  let inputIndex = 0;
  const addInput = (inputArgs: string[]) => {
    args.push(...inputArgs);
    return inputIndex++;
  };

  // ---- video track ----------------------------------------------------------
  const vLabels: string[] = [];
  const video = [...edl.tracks.video].sort((a, b) => a.timelineStart - b.timelineStart);
  video.forEach((clip, i) => {
    const len = clip.timelineEnd - clip.timelineStart;
    const label = `v${i}`;
    if (!clip.assetId) {
      filters.push(`color=c=${hex(edl.brand.colours.background)}:s=${W}x${H}:r=${fps}:d=${f3(len)},setsar=1,format=yuv420p[${label}]`);
      vLabels.push(label);
      return;
    }
    const asset = assets.get(clip.assetId)!;
    const path = safePath(opts.mediaRoot, asset.path);
    const idx =
      asset.kind === "still" || asset.kind === "graphic"
        ? addInput(["-loop", "1", "-framerate", String(fps), "-t", f3(len), "-i", path])
        : addInput(["-ss", f3(clip.sourceIn), "-t", f3(len), "-i", path]);
    const norm = `fps=${fps},setsar=1,format=yuv420p,trim=duration=${f3(len)},setpts=PTS-STARTPTS`;
    if (clip.framing === "fill") {
      const x = `(iw-${W})*${clip.focusX}`;
      const y = `(ih-${H})*${clip.focusY}`;
      filters.push(`[${idx}:v]scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}:${x}:${y},${norm}[${label}]`);
    } else {
      // Fit: keep the whole frame, fill the remainder with a soft, dimmed version of itself.
      filters.push(
        `[${idx}:v]split=2[${label}bg][${label}fg]`,
        `[${label}bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:2,eq=brightness=-0.12[${label}bgb]`,
        `[${label}fg]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos[${label}fgs]`,
        `[${label}bgb][${label}fgs]overlay=(W-w)/2:(H-h)/2,${norm}[${label}]`,
      );
    }
    vLabels.push(label);
  });
  filters.push(`${vLabels.map((l) => `[${l}]`).join("")}concat=n=${vLabels.length}:v=1:a=0[vcat]`);

  // Logo on brand cards only: restrained branding.
  let vHead = "vcat";
  const cards = video.filter((c) => c.role === "end-card" || c.role === "title-card");
  if (edl.brand.logoPath && edl.brand.endCard.showLogo && cards.length) {
    const logoIdx = addInput(["-i", safePath(opts.mediaRoot, edl.brand.logoPath)]);
    const logoW = Math.round(Math.min(W, H) * 0.32);
    const enable = cards.map((c) => `between(t,${f3(c.timelineStart)},${f3(c.timelineEnd)})`).join("+");
    filters.push(`[${logoIdx}:v]scale=${logoW}:-1,format=rgba[logo]`);
    filters.push(`[vcat][logo]overlay=(W-w)/2:H*0.14:enable='${enable}'[vlogo]`);
    vHead = "vlogo";
  }
  const fontsOpt = files.fontsDir ? `:fontsdir=${files.fontsDir}` : "";
  filters.push(`[${vHead}]ass=${files.ass}${fontsOpt}[vout]`);

  // ---- audio ----------------------------------------------------------------
  const aLabels: string[] = [];
  // Each layer is built as [silence][clip][silence] with the concat filter, so every
  // layer is exactly the film's length and positions are sample-accurate. (adelay +
  // amix proved unreliable in FFmpeg 6.1 when layers start late.)
  const fmt = "aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
  const silence = (dur: number, label: string) =>
    filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${f3(dur)},${fmt}[${label}]`);
  const audioChain = (idx: number, len: number, startAt: number, gainDb: number, fadeIn: number, fadeOut: number, label: string) => {
    const parts: string[] = [];
    if (startAt > 0.0005) {
      silence(startAt, `${label}pre`);
      parts.push(`${label}pre`);
    }
    filters.push(
      `[${idx}:a]${fmt},atrim=duration=${f3(len)},asetpts=PTS-STARTPTS,` +
        `afade=t=in:d=${fadeIn},afade=t=out:st=${f3(Math.max(0, len - fadeOut))}:d=${fadeOut},volume=${gainDb}dB[${label}clip]`,
    );
    parts.push(`${label}clip`);
    const rest = D - startAt - len;
    if (rest > 0.0005) {
      silence(rest, `${label}post`);
      parts.push(`${label}post`);
    }
    filters.push(`${parts.map((p) => `[${p}]`).join("")}concat=n=${parts.length}:v=0:a=1,atrim=duration=${f3(D)}[${label}]`);
    aLabels.push(label);
  };
  edl.tracks.dialogue.forEach((d, i) => {
    const len = d.sourceOut - d.sourceIn;
    const idx = addInput(["-ss", f3(d.sourceIn), "-t", f3(len), "-i", safePath(opts.mediaRoot, assets.get(d.assetId)!.path)]);
    // Very short fades remove clicks without audibly clipping words.
    audioChain(idx, len, d.timelineStart, d.gainDb, 0.012, 0.025, `d${i}`);
  });
  edl.tracks.ambience.forEach((s, i) => {
    const len = s.sourceOut - s.sourceIn;
    const idx = addInput(["-ss", f3(s.sourceIn), "-t", f3(len), "-i", safePath(opts.mediaRoot, assets.get(s.assetId)!.path)]);
    audioChain(idx, len, s.timelineStart, s.gainDb, Math.min(0.4, len / 3), Math.min(0.6, len / 3), `n${i}`);
  });
  // A silent bed of exactly the film's length leads the mix. FFmpeg 6.1's amix can
  // otherwise stop at the first input's end when inputs begin with a delay.
  silence(D, "abed");
  filters.push(
    `[abed]${aLabels.map((l) => `[${l}]`).join("")}amix=inputs=${aLabels.length + 1}:normalize=0:duration=first:dropout_transition=0[amix]`,
  );
  filters.push(`[amix]loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,atrim=duration=${f3(D)}[aout]`);

  args.push(
    "-filter_complex", filters.join(";\n"),
    "-map", "[vout]",
    "-map", "[aout]",
    "-c:v", "libx264",
    "-preset", opts.preset ?? "medium",
    "-crf", String(opts.crf ?? 20),
    "-pix_fmt", "yuv420p",
    "-r", String(fps),
    "-c:a", "aac",
    "-b:a", "160k",
    "-ar", "48000",
    "-movflags", "+faststart",
    "-t", f3(D),
    "-metadata", `title=${edl.title.slice(0, 120)}`,
    "-metadata", `comment=Rendered by Story Studio FFmpeg engine (EDL v${edl.edlVersion}, brand ${edl.brand.id} v${edl.brand.version})`,
    files.out,
  );
  return args;
}

export async function renderEdl(input: unknown, opts: RenderOptions): Promise<RenderResult> {
  const v = validateEdl(input);
  if (!v.ok) {
    const msg = v.issues.map((i) => `${i.path}: ${i.message}`).join("\n");
    throw new Error(`EDL rejected:\n${msg}`);
  }
  const edl = v.edl;
  const started = Date.now();
  await mkdir(opts.outDir, { recursive: true });
  const hash = edlHash(edl);
  const base = `${edl.storyId}-v${edl.edlVersion}`;
  const assName = `${base}.ass`;
  const srtPath = join(opts.outDir, `${base}.srt`);
  const videoName = `${base}.mp4`;
  await writeFile(join(opts.outDir, assName), buildAss(edl), "utf8");
  await writeFile(srtPath, buildSrt(edl.captions), "utf8");

  const fontsRel = opts.fontsDir ? relative(opts.outDir, resolve(opts.fontsDir)) || "." : undefined;
  const args = buildFfmpegArgs(edl, opts, { ass: assName, out: `${videoName}.part.mp4`, fontsDir: fontsRel });
  // Run inside outDir so the subtitle filter only ever sees simple relative names.
  await runOk(FFMPEG, args, { cwd: opts.outDir, timeoutMs: opts.timeoutMs ?? 20 * 60_000 });
  const videoPath = join(opts.outDir, videoName);
  await rename(`${videoPath}.part.mp4`, videoPath);
  const info = await probe(videoPath);
  const elapsedMs = Date.now() - started;
  const manifestPath = join(opts.outDir, `${base}.manifest.json`);
  await writeFile(
    manifestPath,
    JSON.stringify(
      {
        productionMethod: "ffmpeg",
        disclosure: "Rendered locally by the Story Studio FFmpeg engine. Not a Canva export.",
        storyId: edl.storyId,
        associationId: edl.associationId,
        edlVersion: edl.edlVersion,
        edlSha256: hash,
        brand: { id: edl.brand.id, version: edl.brand.version },
        output: { ...edl.output, durationSec: info.durationSec },
        illustrativeAssets: edl.assets.filter((a) => a.illustrative).map((a) => a.id),
        sources: edl.tracks.dialogue.map((d) => ({
          dialogueId: d.id,
          assetId: d.assetId,
          sourceIn: d.sourceIn,
          sourceOut: d.sourceOut,
          transcript: d.transcript,
          language: d.language,
        })),
        claimSources: edl.claimSources,
        elapsedMs,
        renderedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  return { method: "ffmpeg", videoPath, srtPath, assPath: join(opts.outDir, assName), manifestPath, edlHash: hash, probe: info, elapsedMs };
}
