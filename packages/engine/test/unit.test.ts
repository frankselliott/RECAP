import { describe, expect, it } from "vitest";
import { assText, assTime, wrapBalanced, buildAss, buildSrt } from "../src/ass.js";
import { assemble, chunkCaptions } from "../src/assemble.js";
import { validateEdl } from "../src/validate.js";
import { fixturePlan, neutralBrand } from "./fixture-plan.js";
import type { Asset } from "../src/schema.js";

const assets: Asset[] = [
  { id: "int-owner", associationId: "assoc-demo-a", kind: "interview", path: "a.mp4", durationSec: 60, hasAudio: true, width: 1920, height: 1080, illustrative: true },
  { id: "br-wide", associationId: "assoc-demo-a", kind: "broll", path: "b.mp4", durationSec: 15, hasAudio: true, width: 1920, height: 1080, illustrative: true },
  { id: "br-vertical", associationId: "assoc-demo-a", kind: "broll", path: "c.mov", durationSec: 12, hasAudio: false, width: 1080, height: 1920, illustrative: true },
  { id: "br-detail", associationId: "assoc-demo-a", kind: "broll", path: "d.mp4", durationSec: 10, hasAudio: true, width: 1280, height: 720, illustrative: true },
];
const good = () => structuredClone(assemble(fixturePlan(assets))) as any;

describe("EDL validation", () => {
  it("accepts an assembled plan", () => {
    const r = validateEdl(good());
    expect(r.ok, JSON.stringify(!r.ok && r.issues)).toBe(true);
  });
  it("rejects out-of-range timecodes", () => {
    const e = good();
    e.tracks.dialogue[0].sourceOut = 99;
    const r = validateEdl(e);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toMatch(/beyond asset duration/);
  });
  it("rejects missing assets", () => {
    const e = good();
    e.tracks.video[1].assetId = "nope";
    expect(JSON.stringify(validateEdl(e))).toMatch(/unknown asset nope/);
  });
  it("rejects cross-association assets and brands", () => {
    const e = good();
    e.assets[1].associationId = "assoc-other";
    expect(JSON.stringify(validateEdl(e))).toMatch(/different association/);
    const f = good();
    f.brand.associationId = "assoc-other";
    expect(JSON.stringify(validateEdl(f))).toMatch(/brand profile belongs to a different association/);
  });
  it("rejects gaps in the picture", () => {
    const e = good();
    e.tracks.video[2].timelineStart += 0.5;
    expect(JSON.stringify(validateEdl(e))).toMatch(/gap or overlap/);
  });
  it("rejects b-roll placed outside the words it illustrates", () => {
    const e = good();
    const b = e.tracks.video.find((v: any) => v.supportsDialogueId);
    b.supportsDialogueId = e.tracks.dialogue[2].id;
    expect(JSON.stringify(validateEdl(e))).toMatch(/not within the dialogue it supports/);
  });
  it("rejects captions that do not sit on their source words", () => {
    const e = good();
    e.captions[0].dialogueId = e.tracks.dialogue[2].id;
    expect(JSON.stringify(validateEdl(e))).toMatch(/outside the dialogue it transcribes/);
  });
  it("rejects unexpected keys and unsafe ids (strict schema)", () => {
    const e = good();
    e.tracks.video[0].command = "rm -rf /";
    expect(validateEdl(e).ok).toBe(false);
    const f = good();
    f.assets[0].id = "../../etc";
    expect(validateEdl(f).ok).toBe(false);
  });
  it("rejects dialogue from a non-interview asset", () => {
    const e = good();
    e.tracks.dialogue[0].assetId = "br-wide";
    expect(JSON.stringify(validateEdl(e))).toMatch(/must come from an interview or voiceover asset/);
  });
});

describe("assembler", () => {
  const edl = validateEdl(assemble(fixturePlan(assets)));
  if (!edl.ok) throw new Error("fixture plan invalid");
  const e = edl.edl;
  it("keeps the speaker on screen first and introduces them", () => {
    const firstDialogue = e.tracks.dialogue[0]!;
    const atStart = e.tracks.video.find((v) => Math.abs(v.timelineStart - firstDialogue.timelineStart) < 0.01)!;
    expect(atStart.role).toBe("a-roll");
    expect(e.graphics.some((g) => g.kind === "lower-third")).toBe(true);
  });
  it("links every b-roll inside an excerpt to the dialogue it illustrates", () => {
    const inner = e.tracks.video.filter((v) => v.role === "b-roll" && v.timelineStart > 3.01);
    expect(inner.length).toBeGreaterThan(0);
    inner.forEach((v) => expect(v.supportsDialogueId).toBeTruthy());
  });
  it("keeps b-roll natural sound under the voice", () => {
    expect(e.tracks.ambience.every((a) => a.gainDb <= -8)).toBe(true);
  });
  it("completes a story without optional footage", () => {
    const p = fixturePlan(assets);
    p.broll = [];
    delete p.coldOpen;
    const r = validateEdl(assemble(p));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.edl.tracks.video.filter((v) => v.role === "b-roll")).toHaveLength(0);
  });
  it("reuses one interview recording across several excerpts", () => {
    expect(new Set(e.tracks.dialogue.map((d) => d.assetId)).size).toBe(1);
    expect(e.tracks.dialogue.length).toBe(3);
  });
  it("discloses illustrative material", () => {
    expect(e.graphics.some((g) => g.kind === "disclosure")).toBe(true);
  });
  it("produces a coherent caption track", () => {
    const srt = buildSrt(e.captions);
    expect(srt).toMatch(/00:00:03,000 --> /);
    for (let i = 1; i < e.captions.length; i++) expect(e.captions[i]!.start).toBeGreaterThanOrEqual(e.captions[i - 1]!.end - 1e-6);
  });
});

describe("captions and subtitle text", () => {
  it("neutralises ASS override injection from transcripts", () => {
    const t = assText("hello {\\fs200\\c&H0000FF&} world\\N");
    expect(t).not.toMatch(/[{}\\]/);
  });
  it("formats time", () => expect(assTime(3723.456)).toBe("1:02:03.46"));
  it("wraps into balanced lines", () => {
    const l = wrapBalanced("My advice is to collect your bills before the first meeting.", 38, 2);
    expect(l).toHaveLength(2);
    l.forEach((x) => expect(x.length).toBeLessThanOrEqual(38));
  });
  it("uses word timings when available", () => {
    const c = chunkCaptions(
      { id: "x", assetId: "a", sourceIn: 10, sourceOut: 14, purpose: "context", transcript: "One two. Three four.", language: "en",
        words: [ { start: 10, end: 10.5, text: "One" }, { start: 10.6, end: 11.2, text: "two." }, { start: 12, end: 12.5, text: "Three" }, { start: 12.6, end: 13.4, text: "four." } ] },
      100, 38, 2);
    expect(c).toEqual([ { start: 100, end: 101.2, text: "One two." }, { start: 102, end: 103.4, text: "Three four." } ]);
  });
  it("renders Bangla text with the script fallback font", () => {
    const r = validateEdl({ ...good(), captions: [] });
    if (!r.ok) throw new Error();
    const ass = buildAss({ ...r.edl, graphics: [{ id: "g1", kind: "lower-third", start: 3.2, end: 5, primaryText: "রহিম উদ্দিন" }] });
    expect(ass).toContain(`\\fn${neutralBrand.typography.scriptFallbackFont}`);
  });
});

describe("caption orphans", () => {
  it("joins a one-word tail to the caption before it instead of showing it alone", async () => {
    const { chunkCaptions } = await import("../src/assemble.js");
    const words = "Last year, we looked at putting solar panels on the factory roof.".split(" ").map((t, i) => ({ start: i * 0.4, end: i * 0.4 + 0.35, text: t }));
    const ex = { id: "e1", assetId: "a", sourceIn: 0, sourceOut: 5, transcript: words.map((w) => w.text).join(" "), words, purpose: "opening" } as never;
    const c = chunkCaptions(ex, 0, 38, 2);
    expect(c).toHaveLength(1);
    expect(c[0]!.text).toMatch(/factory roof\.$/);
  });
});
