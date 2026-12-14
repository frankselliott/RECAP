import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { assemble } from "../src/assemble.js";
import { checkMaterial } from "../src/checks.js";
import { normalise } from "../src/normalize.js";
import { run } from "../src/proc.js";
import { renderEdl } from "../src/render.js";
import type { Asset } from "../src/schema.js";
import { CACHE, fixtureAssets, fixturePlan, MEDIA, ROOT } from "./fixture-plan.js";

const haveFixtures = existsSync(join(MEDIA, "interview.mp4"));
const d = haveFixtures ? describe : describe.skip;

async function silences(path: string) {
  const r = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", path, "-af", "silencedetect=noise=-45dB:d=0.25", "-f", "null", "-"]);
  const starts = [...r.stderr.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...r.stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  return starts.map((s, i) => ({ start: s, end: ends[i] ?? Infinity }));
}

d("material checks (synthetic fixtures)", () => {
  it("fails a damaged upload with a recovery action", async () => {
    const r = await checkMaterial(join(MEDIA, "truncated.mp4"), { expectSpeech: true });
    expect(r.usable).toBe(false);
    expect(r.findings.some((f) => f.severity === "failure" && f.advice)).toBe(true);
  });
  it("warns, in plain language, when the speaker is hard to hear", async () => {
    const r = await checkMaterial(join(MEDIA, "quiet.mp4"), { expectSpeech: true });
    expect(r.usable).toBe(true);
    const f = r.findings.find((x) => x.code === "quiet-speech");
    expect(f?.message).toBe("The speaker is difficult to hear.");
    expect(f?.advice).toMatch(/microphone closer/);
  });
  it("passes a clean interview with no meaningless scores", async () => {
    const r = await checkMaterial(join(MEDIA, "interview.mp4"), { expectSpeech: true });
    expect(r.usable).toBe(true);
    expect(r.findings.filter((f) => f.severity === "failure")).toHaveLength(0);
    expect(JSON.stringify(r)).not.toMatch(/score/i);
  });
  it("reads HEVC MOV phone footage", async () => {
    const r = await checkMaterial(join(MEDIA, "broll-vertical.mov"));
    expect(r.probe?.video?.codec).toBe("hevc");
    expect(r.probe?.video?.displayHeight).toBeGreaterThan(r.probe!.video!.displayWidth);
  });
});

d("normalisation cache", () => {
  it("never re-normalises the same source", async () => {
    await normalise(join(MEDIA, "broll-detail.mp4"), CACHE);
    const again = await normalise(join(MEDIA, "broll-detail.mp4"), CACHE);
    expect(again.cached).toBe(true);
  });
});

d("render (synthetic fixtures, not an editorial demonstration)", () => {
  let assets: Asset[];
  beforeAll(async () => {
    assets = await fixtureAssets();
  });

  for (const shape of [
    { name: "landscape 16:9", output: { width: 1920, height: 1080, fps: 25 as const, maxDurationSec: 90 } },
    { name: "vertical 9:16", output: { width: 1080, height: 1920, fps: 25 as const, maxDurationSec: 90 } },
  ]) {
    it(`renders a playable ${shape.name} film that matches its EDL`, async () => {
      const plan = fixturePlan(assets, shape.output);
      plan.storyId = `test-${shape.output.width}x${shape.output.height}`;
      const edl = assemble(plan);
      const r = await renderEdl(edl, { mediaRoot: ROOT, outDir: join(ROOT, "out", plan.storyId), preset: "ultrafast" });
      const frame = 1 / 25;
      expect(r.probe.video?.width).toBe(shape.output.width);
      expect(r.probe.video?.height).toBe(shape.output.height);
      expect(r.probe.audio?.sampleRate).toBe(48000);
      expect(Math.abs(r.probe.durationSec - edl.durationSec)).toBeLessThanOrEqual(frame + 0.03);

      // Interview audio is continuous: the only silences are the planned pauses and the end card.
      const sil = await silences(r.videoPath);
      for (const dlg of edl.tracks.dialogue) {
        const s = dlg.timelineStart + 0.1;
        const e = dlg.timelineStart + (dlg.sourceOut - dlg.sourceIn) - 0.1;
        // the synthetic "speech" has 0.9 s gaps every 6.5 s of source; allow those only
        const inside = sil.filter((x) => x.start < e && x.end > s && x.end - x.start > 1.0);
        expect(inside, `unexpected silence inside ${dlg.id}`).toHaveLength(0);
      }

      const manifest = JSON.parse(await readFile(r.manifestPath, "utf8"));
      expect(manifest.productionMethod).toBe("ffmpeg");
      expect(manifest.disclosure).toMatch(/Not a Canva export/);
      expect(manifest.sources).toHaveLength(3);
      const srt = await readFile(r.srtPath, "utf8");
      expect(srt).toMatch(/solar panels/);
    });
  }

  it("refuses asset paths outside the association's storage", async () => {
    const plan = fixturePlan(assets);
    const edl = assemble(plan) as any;
    edl.assets[0].path = "../../../../etc/passwd";
    await expect(renderEdl(edl, { mediaRoot: ROOT, outDir: join(ROOT, "out", "escape") })).rejects.toThrow(/escapes media root/);
  });

  it("refuses an invalid EDL without running FFmpeg", async () => {
    const edl = assemble(fixturePlan(assets)) as any;
    edl.tracks.dialogue[0].sourceOut = 500;
    await expect(renderEdl(edl, { mediaRoot: ROOT, outDir: join(ROOT, "out", "bad") })).rejects.toThrow(/EDL rejected/);
  });
});
