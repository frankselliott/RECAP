import { join, relative, resolve } from "node:path";
import type { EditorialPlan } from "../src/assemble.js";
import { normalise } from "../src/normalize.js";
import type { Asset, BrandProfile } from "../src/schema.js";

export const ROOT = resolve(import.meta.dirname, "../../..");
export const MEDIA = join(ROOT, "fixtures/media");
export const CACHE = join(ROOT, ".cache/mezz");

export const neutralBrand: BrandProfile = {
  id: "brand-demo-a",
  version: 1,
  associationId: "assoc-demo-a",
  displayName: "Demo Clean Energy Association (fictional)",
  colours: { primary: "#0F3D3E", accent: "#E3B04B", text: "#FFFFFF", background: "#0F3D3E" },
  typography: { headingFont: "Inter", bodyFont: "Inter", scriptFallbackFont: "Noto Sans Bengali" },
  logoPath: "logo.png",
  lowerThird: { style: "bar", position: "bottom-left" },
  captions: { style: "boxed", maxCharsPerLine: 38, maxLines: 2 },
  endCard: { durationSec: 3.5, showLogo: true },
  approvedTerminology: {},
};

/** Normalise fixtures (cached) and return EDL assets relative to the media root. */
export async function fixtureAssets(): Promise<Asset[]> {
  const items: Array<[string, Asset["kind"], string]> = [
    ["interview.mp4", "interview", "int-owner"],
    ["broll-wide.mp4", "broll", "br-wide"],
    ["broll-vertical.mov", "broll", "br-vertical"],
    ["broll-detail.mp4", "broll", "br-detail"],
  ];
  const out: Asset[] = [];
  for (const [file, kind, id] of items) {
    const n = await normalise(join(MEDIA, file), CACHE);
    out.push({
      id,
      associationId: "assoc-demo-a",
      kind,
      path: relative(ROOT, n.path),
      durationSec: n.probe.durationSec,
      hasAudio: !!n.probe.audio,
      width: n.probe.video!.displayWidth,
      height: n.probe.video!.displayHeight,
      label: `FIXTURE ${file}`,
      illustrative: true,
    });
  }
  return out;
}

export function fixturePlan(assets: Asset[], output = { width: 1920, height: 1080, fps: 25 as const, maxDurationSec: 90 }): EditorialPlan {
  return {
    storyId: "story-fixture-1",
    associationId: "assoc-demo-a",
    title: "Fixture: engine test film",
    brand: { ...neutralBrand, logoPath: "fixtures/media/logo.png" },
    output,
    assets,
    speakers: [{ assetId: "int-owner", name: "Placeholder Speaker", role: "Fixture interview (synthetic tone)" }],
    coldOpen: { assetId: "br-wide", sourceIn: 0.5, sourceOut: 3.5, purpose: "Establish the place before anyone speaks" },
    excerpts: [
      { id: "ex1", assetId: "int-owner", sourceIn: 0.2, sourceOut: 5.5, purpose: "opening", transcript: "We wanted to put solar panels on the factory roof because power cuts were costing us.", language: "en" },
      { id: "ex2", assetId: "int-owner", sourceIn: 6.6, sourceOut: 12.0, purpose: "challenge", transcript: "The bank asked for two years of electricity bills and a quote from an installer.", language: "en" },
      { id: "ex3", assetId: "int-owner", sourceIn: 13.1, sourceOut: 18.5, purpose: "practical-advice", transcript: "My advice is to collect your bills before the first meeting. It saves weeks.", language: "en" },
    ],
    broll: [
      { id: "b1", assetId: "br-vertical", sourceIn: 1, sourceOut: 4, supportsExcerptId: "ex1", purpose: "Show the roof while the speaker describes it", framing: "fit" },
      { id: "b2", assetId: "br-detail", sourceIn: 2, sourceOut: 5, supportsExcerptId: "ex2", purpose: "Detail of documents while the bank's requests are described" },
    ],
    endCard: { title: "Preparing a solar project?", subtitle: "Share your financing questions with your association." },
    disclosure: "Synthetic test fixture · not real footage",
  };
}
