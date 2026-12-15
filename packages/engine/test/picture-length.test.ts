import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FFMPEG, runOk } from "../src/proc.js";
import { pictureEndSec, probe } from "../src/probe.js";
import { buildSegmentArgs, seekFor } from "../src/render.js";
import type { Edl } from "../src/schema.js";
import { ROOT } from "./fixture-plan.js";

const DIR = join(ROOT, ".cache", "test-picture-length");

/**
 * Regression: on the hosted site two first cuts had pictures that stopped 11 s and 19 s before the
 * sound, because a stand-in interview file's sound ran on after its picture. Each clip must now be
 * exactly as long as its slot on the timeline, holding the last frame if the picture runs out.
 */
describe("picture length", () => {
  it("holds the last frame when a clip's picture is shorter than its slot", async () => {
    await mkdir(DIR, { recursive: true });
    const src = join(DIR, "short-picture.mp4");
    // 2 s of picture with 5 s of sound: probe reports the file as 5 s long.
    await runOk(FFMPEG, ["-hide_banner", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=5", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", src]);
    const p = await probe(src);
    expect(p.durationSec).toBeGreaterThan(4.5);
    expect(p.video?.durationSec ?? 0).toBeLessThan(2.5);
    // Measured from the packets themselves, not the declared duration.
    const end = await pictureEndSec(src);
    expect(end).toBeGreaterThan(1.9);
    expect(end).toBeLessThan(2.1);

    const edl = {
      output: { width: 640, height: 360, fps: 25 },
      brand: { colours: { background: "#000000" } },
      assets: [{ id: "int", associationId: "a", kind: "interview", path: "short-picture.mp4", durationSec: p.durationSec, hasAudio: true, illustrative: true }],
    } as unknown as Edl;
    const clip = { id: "c1", assetId: "int", sourceIn: 0, sourceOut: 4.5, timelineStart: 0, timelineEnd: 4.5, framing: "fill", focusX: 0.5, focusY: 0.5, role: "interview" } as unknown as Edl["tracks"]["video"][number];
    const out = join(DIR, "segment.mp4");
    await runOk(FFMPEG, buildSegmentArgs(edl, clip, { mediaRoot: DIR, outDir: DIR }, out));
    const seg = await probe(out);
    expect(seg.video?.durationSec ?? seg.durationSec).toBeGreaterThan(4.4);
  }, 60_000);

  it("holds the last frame when a clip starts after the source's picture has ended", async () => {
    // The hosted v2 of the solar pumps film: interview clips read from 50 s onwards in a file whose
    // picture stops earlier. Seeking there gives FFmpeg no frames at all, and the clip came out empty.
    await mkdir(DIR, { recursive: true });
    const src = join(DIR, "short-picture-2.mp4");
    await runOk(FFMPEG, ["-hide_banner", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=4", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=10", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", src]);
    const p = await probe(src);
    const edl = {
      output: { width: 640, height: 360, fps: 25 },
      brand: { colours: { background: "#000000" } },
      assets: [{ id: "int", associationId: "a", kind: "interview", path: "short-picture-2.mp4", durationSec: p.durationSec, hasAudio: true, illustrative: true }],
    } as unknown as Edl;
    const clip = { id: "c2", assetId: "int", sourceIn: 6, sourceOut: 8, timelineStart: 10, timelineEnd: 12, framing: "fill", focusX: 0.5, focusY: 0.5, role: "interview" } as unknown as Edl["tracks"]["video"][number];
    expect(seekFor(clip, undefined)).toBe(6);
    expect(seekFor(clip, p.video?.durationSec)).toBeLessThan(4);
    const out = join(DIR, "segment-2.mp4");
    await runOk(FFMPEG, buildSegmentArgs(edl, clip, { mediaRoot: DIR, outDir: DIR, pictureEnds: { int: p.video!.durationSec! } }, out));
    const seg = await probe(out);
    expect(seg.video?.durationSec ?? 0).toBeGreaterThan(1.9);
  }, 60_000);
});
