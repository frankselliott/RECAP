import { run } from "./proc.js";

/**
 * Opening graphics detection.
 *
 * A contributor's interview is usually one continuous shot. When the file instead opens on
 * black, a slate or a title card (someone else's graphics), the first cut must not start there.
 * We look at the first seconds only: leading black, and the first hard scene change. A change
 * within the first `windowSec` seconds means the opening shot is something other than the
 * interview itself (a title card, slate or logo sting), so speech over it is not used.
 */
export interface OpeningGraphic {
  /** Seconds from the start of the file to skip. */
  endSec: number;
  reason: "black" | "title-card";
}

export function parseOpening(stderr: string, windowSec: number): OpeningGraphic | null {
  let black = 0;
  const b = /black_start:(\d+(?:\.\d+)?)\s+black_end:(\d+(?:\.\d+)?)/.exec(stderr);
  if (b && Number(b[1]) <= 0.2) black = Number(b[2]);
  const cuts = [...stderr.matchAll(/lavfi\.scd\.score:\s*(\d+(?:\.\d+)?),\s*lavfi\.scd\.time:\s*(\d+(?:\.\d+)?)/g)]
    .map((m) => ({ score: Number(m[1]), t: Number(m[2]) }))
    .filter((c) => c.t > Math.max(black, 0) + 1.0 && c.t <= windowSec);
  const firstCut = cuts[0];
  if (firstCut) return { endSec: Math.round(firstCut.t * 1000) / 1000, reason: "title-card" };
  if (black >= 0.5) return { endSec: Math.round(black * 1000) / 1000, reason: "black" };
  return null;
}

export async function detectOpeningGraphic(path: string, opts: { windowSec?: number; threshold?: number } = {}): Promise<OpeningGraphic | null> {
  const windowSec = opts.windowSec ?? 12;
  const r = await run(
    "ffmpeg",
    ["-hide_banner", "-nostats", "-t", String(windowSec + 0.5), "-i", path, "-an", "-vf", `scale=320:-2,blackdetect=d=0.4:pix_th=0.08,scdet=threshold=${opts.threshold ?? 14}`, "-f", "null", "-"],
    { timeoutMs: 120_000 },
  );
  return parseOpening(r.stderr, windowSec);
}
