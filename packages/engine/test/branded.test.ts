import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { assemble } from "../src/assemble.js";
import { produceBranded } from "../src/branded.js";
import { CanvaClient } from "../src/canva.js";
import { renderEdl } from "../src/render.js";
import type { BrandProfile, Edl } from "../src/schema.js";
import { validateEdl } from "../src/validate.js";
import { fakeCanva } from "./canva-fake.js";
import { MEDIA, ROOT, fixtureAssets, fixturePlan, neutralBrand } from "./fixture-plan.js";

/**
 * Gate 2, deterministic branded fallback: the same edit rendered for two
 * fictional associations must carry each association's own identity, with no
 * code change. Canva behaviour is exercised against a FAKE of the documented
 * API (see canva-fake.ts); no real Canva account is involved.
 */

const d = existsSync(join(MEDIA, "interview.mp4")) ? describe : describe.skip;
const OUT = join(ROOT, "out/branded-tests");

const brandA: BrandProfile = { ...neutralBrand, logoPath: "fixtures/media/logo.png" };
const brandB: BrandProfile = {
  id: "brand-demo-b",
  version: 3,
  associationId: "assoc-demo-a", // same tenant as the fixture assets; the identity is what differs
  displayName: "Sample Storage Alliance (fictional)",
  colours: { primary: "#7A2E1F", accent: "#F2C14E", text: "#FFFFFF", background: "#1E2A38" },
  typography: { headingFont: "Caladea", bodyFont: "Carlito" },
  logoPath: "fixtures/media/logo-b.png",
  lowerThird: { style: "minimal", position: "bottom-center" },
  captions: { style: "outline", maxCharsPerLine: 32, maxLines: 2 },
  endCard: { durationSec: 3, showLogo: true },
  approvedTerminology: {},
};

/** Average RGB of a small patch of one frame. */
function pixel(video: string, t: number, x: number, y: number): [number, number, number] {
  const buf = execFileSync("ffmpeg", ["-v", "error", "-ss", t.toFixed(3), "-i", video, "-frames:v", "1", "-vf", `crop=8:8:${x}:${y},scale=1:1:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  return [buf[0]!, buf[1]!, buf[2]!];
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const near = (a: number[], b: number[], tol = 14) => a.every((v, i) => Math.abs(v - b[i]!) <= tol);

d("branded FFmpeg production for two different associations", () => {
  const films: Record<string, { edl: Edl; video: string; ass: string }> = {};
  beforeAll(async () => {
    await rm(OUT, { recursive: true, force: true });
    const assets = await fixtureAssets();
    for (const [name, brand] of [["a", brandA], ["b", brandB]] as const) {
      const plan = { ...fixturePlan(assets), storyId: `story-brand-${name}`, brand };
      const v = validateEdl(assemble(plan));
      if (!v.ok) throw new Error(JSON.stringify(v.issues));
      const r = await renderEdl(v.edl, { mediaRoot: ROOT, outDir: join(OUT, name), preset: "ultrafast" });
      films[name] = { edl: v.edl, video: r.videoPath, ass: await readFile(r.assPath, "utf8") };
    }
  });

  it("paints each end card in its own association's background colour", () => {
    for (const [name, brand] of [["a", brandA], ["b", brandB]] as const) {
      const { edl, video } = films[name]!;
      const end = edl.tracks.video.find((c) => c.role === "end-card")!;
      const t = (end.timelineStart + end.timelineEnd) / 2;
      expect(near(pixel(video, t, 20, 1040), rgb(brand.colours.background))).toBe(true);
    }
  });

  it("uses each brand's fonts, colours, caption and lower-third treatment", () => {
    expect(films.a!.ass).toMatch(/Style: Caption,Inter,/);
    expect(films.b!.ass).toMatch(/Style: LTName,Caladea,/);
    expect(films.b!.ass).toMatch(/Style: Caption,Carlito,/);
    // Brand B: outline captions (BorderStyle 1) and centred lower-thirds (alignment 2).
    expect(films.b!.ass).toMatch(/Style: Caption,Carlito,\d+,[^,]+,[^,]+,[^,]+,[^,]+,0,0,0,0,100,100,0,0,1,/);
    expect(films.b!.ass).toMatch(/Style: LTName,Caladea,\d+(,[^,]+){12},1,\d+,0,2,/);
    expect(films.a!.ass).not.toEqual(films.b!.ass);
  });

  it("records the brand profile version in the render manifest", async () => {
    const m = JSON.parse(await readFile(join(OUT, "b", "story-brand-b-v1.manifest.json"), "utf8"));
    expect(JSON.stringify(m)).toContain("brand-demo-b");
    expect(m.method ?? m.productionMethod).toBe("ffmpeg");
  });

  it("falls back to FFmpeg, says why, and makes a branded thumbnail when Canva is not configured", async () => {
    const r = await produceBranded({ edl: films.b!.edl, ffmpegFilm: films.b!.video, mediaRoot: ROOT, outDir: join(OUT, "b-pkg"), fields: { title: "Storing solar for the night shift" } });
    expect(r.film.method).toBe("ffmpeg");
    expect(r.film.fallbackReason).toMatch(/No Canva video template/);
    expect(r.disclosure).toMatch(/FFmpeg/);
    expect(r.disclosure).not.toMatch(/exported in Canva/);
    expect(r.thumbnail.method).toBe("ffmpeg");
    // The title band uses the association's primary colour.
    expect(near(pixel(r.thumbnail.path, 0, 640, 690), rgb(brandB.colours.primary), 20)).toBe(true);
  });

  it("refuses an untested Canva template even when Canva is connected", async () => {
    const fake = fakeCanva({ dataset: { VIDEO: { type: "image" } } });
    const edl = { ...films.a!.edl, brand: { ...brandA, canva: { brandTemplateId: "TPL", fieldMappings: { film: "VIDEO" }, thumbnailFieldMappings: {} } } };
    const r = await produceBranded({ edl, ffmpegFilm: films.a!.video, mediaRoot: ROOT, outDir: join(OUT, "a-untested"), canva: new CanvaClient({ token: async () => "t", fetch: fake.fetch, sleep: async () => {} }), fields: { title: "T" } });
    expect(r.film.method).toBe("ffmpeg");
    expect(r.film.fallbackReason).toMatch(/not been tested/);
    expect(fake.log.some((l) => l.path.includes("asset-uploads"))).toBe(false);
  });

  it("[fake Canva] accepts an export only after inspecting its timing and audio", async () => {
    const film = films.a!;
    const canvaBrand = { ...brandA, canva: { brandTemplateId: "TPL", fieldMappings: { film: "VIDEO", title: "HEADLINE" }, thumbnailTemplateId: "TPL-T", thumbnailFieldMappings: { title: "HEADLINE", thumbnailImage: "BG" }, videoTemplateVerifiedBy: "test" } };
    const edl = { ...film.edl, brand: canvaBrand };
    // The fake "exports" our own film back, standing in for a template that preserves timing.
    const good = fakeCanva({ dataset: { VIDEO: { type: "image" }, HEADLINE: { type: "text" }, BG: { type: "image" } }, exportBytes: async () => new Uint8Array(await readFile(film.video)) });
    const r = await produceBranded({ edl, ffmpegFilm: film.video, mediaRoot: ROOT, outDir: join(OUT, "a-canva"), canva: new CanvaClient({ token: async () => "t", fetch: good.fetch, sleep: async () => {} }), fields: { title: "T" } });
    expect(r.film.method).toBe("canva");
    expect(r.film.canvaDesignUrl).toMatch(/canva\.com\/design/);
    expect(r.film.inspection!.hasAudio).toBe(true);
    expect(r.disclosure).toMatch(/exported in Canva/);
    const af = good.log.find((l) => l.path.endsWith("/autofills") && l.method === "POST")!;
    expect(af.body).toMatchObject({ brand_template_id: "TPL", data: { VIDEO: { type: "video" }, HEADLINE: { type: "text", text: "T" } } });

    // A template that drops the audio and truncates the film is rejected.
    const short = join(OUT, "short.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", film.video, "-t", "4", "-an", "-c:v", "copy", short]);
    const bad = fakeCanva({ dataset: { VIDEO: { type: "image" }, HEADLINE: { type: "text" }, BG: { type: "image" } }, exportBytes: async () => new Uint8Array(await readFile(short)) });
    const r2 = await produceBranded({ edl, ffmpegFilm: film.video, mediaRoot: ROOT, outDir: join(OUT, "a-canva-bad"), canva: new CanvaClient({ token: async () => "t", fetch: bad.fetch, sleep: async () => {} }), fields: { title: "T" } });
    expect(r2.film.method).toBe("ffmpeg");
    expect(r2.film.fallbackReason).toMatch(/lost the interview audio/);
    expect(r2.film.canvaDesignUrl).toBeDefined();
  });

  it("[fake Canva] falls back cleanly when the export job fails", async () => {
    const film = films.a!;
    const edl = { ...film.edl, brand: { ...brandA, canva: { brandTemplateId: "TPL", fieldMappings: { film: "VIDEO" }, thumbnailFieldMappings: {}, videoTemplateVerifiedBy: "test" } } };
    const fake = fakeCanva({ dataset: { VIDEO: { type: "image" } }, exportError: { code: "approval_required", message: "Design needs approval before export" } });
    const r = await produceBranded({ edl, ffmpegFilm: film.video, mediaRoot: ROOT, outDir: join(OUT, "a-canva-fail"), canva: new CanvaClient({ token: async () => "t", fetch: fake.fetch, sleep: async () => {} }), fields: { title: "T" } });
    expect(r.film).toMatchObject({ method: "ffmpeg", path: film.video });
    expect(r.film.fallbackReason).toMatch(/approval/);
    await copyFile(r.thumbnail.path, join(OUT, "thumb-check.png"));
  });
});
