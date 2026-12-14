import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { assColour, assText, fontFor, wrapBalanced } from "./ass.js";
import { FFMPEG, runOk } from "./proc.js";
import type { BrandProfile } from "./schema.js";

/**
 * Deterministic branded thumbnail (FFmpeg fallback for a Canva graphic):
 * a frame from the film, a band in the association's primary colour, the
 * story title in the brand's heading font, and the logo.
 */
export async function renderThumbnail(o: {
  framePath: string;
  atSec: number;
  brand: BrandProfile;
  title: string;
  logoPath?: string;
  out: string;
  width?: number;
  height?: number;
  workDir: string;
}): Promise<string> {
  const W = o.width ?? 1280;
  const H = o.height ?? 720;
  const b = o.brand;
  const band = Math.round(H * 0.3);
  const size = Math.round(H * 0.075);
  const ass = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    "WrapStyle: 2",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Title,${b.typography.headingFont},${size},${assColour(b.colours.text)},${assColour(b.colours.text)},${assColour(b.colours.primary)},${assColour(b.colours.primary, 0xff)},-1,0,0,0,100,100,0,0,1,0,0,1,${Math.round(W * 0.05)},${Math.round(W * 0.3)},${Math.round(band * 0.28)},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    `Dialogue: 0,0:00:00.00,0:00:05.00,Title,,0,0,0,,{\\fn${fontFor(b, o.title, "heading")}}${wrapBalanced(assText(o.title), 34, 2).join("\\N")}`,
    "",
  ].join("\n");
  const assPath = join(o.workDir, "thumbnail.ass");
  await writeFile(assPath, ass);
  const hex = (c: string) => `0x${c.slice(1)}`;
  const base =
    `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},` +
    `drawbox=x=0:y=${H - band}:w=${W}:h=${band}:color=${hex(b.colours.primary)}@1.0:t=fill,` +
    `drawbox=x=0:y=${H - band}:w=${Math.round(W * 0.012)}:h=${band}:color=${hex(b.colours.accent)}:t=fill`;
  const args = ["-hide_banner", "-y", "-v", "error", "-nostdin", "-ss", o.atSec.toFixed(3), "-i", o.framePath];
  let filter: string;
  if (o.logoPath) {
    args.push("-i", o.logoPath);
    const lw = Math.round(W * 0.2);
    filter = `[0:v]${base}[bg];[1:v]scale=${lw}:-1,format=rgba[lg];[bg][lg]overlay=W-w-${Math.round(W * 0.04)}:H-${Math.round(band / 2)}-h/2,ass=${assPath}[out]`;
  } else {
    filter = `[0:v]${base},ass=${assPath}[out]`;
  }
  args.push("-filter_complex", filter, "-map", "[out]", "-frames:v", "1", o.out);
  await runOk(FFMPEG, args, { timeoutMs: 60_000 });
  return o.out;
}
