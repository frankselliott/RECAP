import { mkdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble } from "../src/assemble.js";
import { FFMPEG, run, runOk } from "../src/proc.js";
import { duckFilter, renderEdl } from "../src/render.js";
import type { Asset } from "../src/schema.js";
import { validateEdl } from "../src/validate.js";
import { fixtureAssets, fixturePlan, ROOT } from "./fixture-plan.js";

const DIR = join(ROOT, ".cache", "test-sound");

async function tone(name: string, freq: number, seconds: number) {
  await mkdir(DIR, { recursive: true });
  const out = join(DIR, name);
  await runOk(FFMPEG, ["-hide_banner", "-y", "-v", "error", "-f", "lavfi", "-i", `sine=frequency=${freq}:sample_rate=48000:duration=${seconds}`, "-ac", "2", "-c:a", "pcm_s16le", out]);
  return out;
}

/** Mean volume (dB) of a file between two times. */
async function meanDb(file: string, from: number, to: number) {
  const r = await run(FFMPEG, ["-hide_banner", "-nostats", "-ss", String(from), "-t", String(to - from), "-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"]);
  const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(r.stderr);
  return m ? Number(m[1]) : -Infinity;
}

describe("music ducking", () => {
  it("dips the music by about duckDb while someone speaks, with short ramps", async () => {
    const src = await tone("duck-src.wav", 330, 6);
    const out = join(DIR, "duck-out.wav");
    await runOk(FFMPEG, ["-hide_banner", "-y", "-v", "error", "-i", src, "-af", duckFilter([[2, 4]], -10), "-c:a", "pcm_s16le", out]);
    const before = await meanDb(out, 0.5, 1.5);
    const during = await meanDb(out, 2.5, 3.5);
    const after = await meanDb(out, 4.6, 5.6);
    expect(before - during).toBeGreaterThan(9);
    expect(before - during).toBeLessThan(11);
    expect(Math.abs(after - before)).toBeLessThan(0.5);
  });
  it("leaves the sound untouched when there is no speech", () => {
    expect(duckFilter([], -10)).toBe("anull");
  });
});

describe("voiceover and music in the cut", () => {
  it("opens and closes with narration over pictures (never a face) and keeps music under the whole film", async () => {
    const assets = await fixtureAssets();
    const vo1 = await tone("vo-open.wav", 440, 3);
    const vo2 = await tone("vo-close.wav", 520, 2.5);
    const music = await tone("music.wav", 220, 4); // shorter than the film: it must loop
    const sound = (id: string, kind: Asset["kind"], path: string, durationSec: number): Asset => ({ id, associationId: "assoc-demo-a", kind, path: relative(ROOT, path), durationSec, hasAudio: true, illustrative: true });
    const plan = fixturePlan(assets);
    plan.assets = [...plan.assets, sound("vo-a", "voiceover", vo1, 3), sound("vo-b", "voiceover", vo2, 2.5), sound("mus", "music", music, 4)];
    plan.voiceover = [
      { id: "v1", assetId: "vo-a", sourceIn: 0, sourceOut: 3, position: "opening", transcript: "Out on the factory roof, the panels are already working.", language: "en", cover: [{ assetId: "br-detail", sourceIn: 0, sourceOut: 2 }, { assetId: "br-wide", sourceIn: 0, sourceOut: 3 }] },
      { id: "v2", assetId: "vo-b", sourceIn: 0, sourceOut: 2.5, position: "closing", transcript: "Find out more on the website.", language: "en" },
    ];
    plan.music = { assetId: "mus", gainDb: -18, duckDb: -10 };
    const edl = assemble(plan);
    const v = validateEdl(edl);
    expect(v.ok, JSON.stringify(!v.ok && v.issues)).toBe(true);
    if (!v.ok) return;
    const e = v.edl;
    const open = e.tracks.dialogue.find((d) => d.id === "vo-v1")!;
    const close = e.tracks.dialogue.find((d) => d.id === "vo-v2")!;
    const firstInterview = e.tracks.dialogue.filter((d) => d.assetId === "int-owner").sort((a, b) => a.timelineStart - b.timelineStart)[0]!;
    expect(open.timelineStart).toBeLessThan(firstInterview.timelineStart);
    const end = e.tracks.video.find((c) => c.role === "end-card")!;
    expect(close.timelineStart + 2.5).toBeLessThanOrEqual(end.timelineStart + 1e-3);
    // Under narration: supporting pictures or a brand card, never the interview.
    const under = (d: typeof open) => e.tracks.video.filter((c) => c.timelineEnd > d.timelineStart + 1e-3 && c.timelineStart < d.timelineStart + (d.sourceOut - d.sourceIn) - 1e-3);
    expect(under(open).every((c) => c.assetId !== "int-owner")).toBe(true);
    expect(under(open).some((c) => c.assetId === "br-detail")).toBe(true);
    expect(under(close).every((c) => c.role === "title-card")).toBe(true);
    expect(e.captions.some((c) => c.dialogueId === "vo-v1")).toBe(true);
    expect(e.tracks.music).toHaveLength(1);

    const outDir = join(ROOT, "out", "sound-test");
    const r = await renderEdl(e, { mediaRoot: ROOT, outDir, preset: "ultrafast" });
    expect(r.probe.durationSec).toBeCloseTo(e.durationSec, 0);
    // Music is still playing over the end card, well after its 4 s file ran out.
    expect(await meanDb(r.videoPath, end.timelineStart + 0.5, end.timelineEnd - 0.5)).toBeGreaterThan(-45);
  }, 240_000);
});
