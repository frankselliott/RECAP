import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { probe, type ProbeInfo } from "./probe.js";
import { FFMPEG, runOk } from "./proc.js";
import { ffmpegThreads } from "./render.js";

export const NORMALISE_PROFILE = "mezz-v1";

export async function hashFile(path: string): Promise<string> {
  const h = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    createReadStream(path)
      .on("data", (c) => h.update(c))
      .on("end", () => resolve())
      .on("error", reject);
  });
  return h.digest("hex");
}

async function exists(p: string) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export interface NormalisedMedia {
  sourceHash: string;
  path: string;
  probe: ProbeInfo;
  cached: boolean;
}

/**
 * Produce an edit-friendly mezzanine: constant frame rate, rotation applied,
 * H.264 high profile with frequent keyframes, 48 kHz stereo AAC (or none).
 * The original file is never modified. Results are cached by content hash and
 * profile, so repeat renders and revisions never re-normalise.
 */
export async function normalise(
  srcPath: string,
  cacheDir: string,
  opts: { fps?: number; maxLongEdge?: number; timeoutMs?: number } = {},
): Promise<NormalisedMedia> {
  const { fps = 25, maxLongEdge = 1920, timeoutMs = 30 * 60_000 } = opts;
  const sourceHash = await hashFile(srcPath);
  const key = createHash("sha256")
    .update(`${sourceHash}:${NORMALISE_PROFILE}:${fps}:${maxLongEdge}`)
    .digest("hex")
    .slice(0, 32);
  await mkdir(cacheDir, { recursive: true });
  const out = join(cacheDir, `${key}.mp4`);
  if (await exists(out)) {
    return { sourceHash, path: out, probe: await probe(out), cached: true };
  }
  const info = await probe(srcPath);
  if (!info.video) throw new Error("normalise: source has no video stream");

  const scale = `scale='if(gte(iw,ih),min(${maxLongEdge},iw),-2)':'if(gte(iw,ih),-2,min(${maxLongEdge},ih))':flags=lanczos`;
  const args = [
    "-hide_banner", "-y", "-v", "error",
    "-threads", String(ffmpegThreads().decode), "-i", srcPath,
    "-map", "0:v:0",
    ...(info.audio ? ["-map", "0:a:0"] : []),
    "-vf", `${scale},fps=${fps},setsar=1,format=yuv420p`,
    "-c:v", "libx264", "-threads", String(ffmpegThreads().encode), "-preset", "veryfast", "-crf", "17", "-profile:v", "high",
    "-g", String(fps), "-bf", "0",
    ...(info.audio ? ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"] : []),
    "-movflags", "+faststart",
    "-map_metadata", "-1",
    `${out}.part.mp4`,
  ];
  await runOk(FFMPEG, args, { timeoutMs });
  await rename(`${out}.part.mp4`, out);
  return { sourceHash, path: out, probe: await probe(out), cached: false };
}
