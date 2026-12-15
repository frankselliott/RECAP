import { describe, expect, it } from "vitest";
import { coverWithBroll, safeOnScreen, speechUnits, wholeSentences } from "../src/editorial.js";
import { parseOpening } from "../src/slate.js";
import { punctuateFromSegments } from "../src/transcribe.js";
import type { Asset } from "../src/schema.js";

const words = (text: string, from = 0, gap = 0.05) => {
  let t = from;
  return text.split(" ").map((w) => {
    const r = { start: t, end: t + 0.3, text: w };
    t += 0.3 + gap;
    return r;
  });
};

describe("whole sentences", () => {
  it("extends an excerpt that would stop mid-sentence to the full stop", () => {
    // Long sentence split by the word cap: unit 1 ends on "the", unit 2 finishes the sentence.
    const long = `${"Everything that makes a mission what it is and what makes the spacecraft smart and what allows us to investigate is the".split(" ").join(" ")} power system. Next sentence here.`;
    const us = speechUnits("iv", words(long), { maxWords: 22 });
    expect(us[0]!.text.endsWith("the")).toBe(true);
    const span = wholeSentences(us, 0, 0)!;
    expect(us[span.to]!.text.trim().endsWith(".")).toBe(true);
  });
  it("trims back when the following words are already used", () => {
    const us = speechUnits("iv", words("One whole sentence. And then a part that"), { maxWords: 3 });
    const used = new Set(us.slice(2).map((u) => u.id));
    const last = us.length - 1;
    const span = wholeSentences(us, 0, Math.min(1, last), used);
    expect(span).not.toBeNull();
    expect(us[span!.to]!.text.trim().endsWith(".")).toBe(true);
  });
  it("uses clear pauses as sentence ends when the transcript has no punctuation", () => {
    const w = [...words("we built the plant last year"), ...words("it cut our bills in half", 3)];
    const us = speechUnits("iv", w, { maxWords: 4 });
    const span = wholeSentences(us, 0, 0)!;
    expect(us[span.to]!.end).toBeCloseTo(w[5]!.end, 3);
  });
});

describe("on-screen text", () => {
  const allowed = new Set("rooftop solar factory owners consider bangladesh".split(" "));
  it("never lets a note for the editor reach the film", () => {
    expect(safeOnScreen("Hold until the correct member interview is in place.", allowed)).toBe(false);
    expect(safeOnScreen("Check the figures before approval", allowed)).toBe(false);
  });
  it("accepts a plain call to action in the story's words", () => {
    expect(safeOnScreen("Considering rooftop solar for your factory? Talk to us.", allowed)).toBe(true);
  });
});

describe("supporting footage", () => {
  const asset = (id: string, d: number): Asset => ({ id, associationId: "a", kind: "broll", path: `${id}.mp4`, durationSec: d, hasAudio: false, width: 1920, height: 1080 }) as Asset;
  const ex = (id: string, a: number, b: number) => ({ id, assetId: "iv", sourceIn: a, sourceOut: b, purpose: "context" as const, transcript: "x", language: "en" });
  it("covers every join between excerpts and at least a third of the film", () => {
    const excerpts = [ex("ex1", 0, 12), ex("ex2", 20, 35), ex("ex3", 40, 52)];
    const pool = [{ asset: asset("b1", 12), description: "hall" }, { asset: asset("b2", 14), description: "panels" }];
    const placed = coverWithBroll(excerpts, new Set(["ex1"]), [], pool);
    for (const id of ["ex2", "ex3"]) expect(placed.some((p) => p.supportsExcerptId === id && p.offsetSec === 0)).toBe(true);
    const covered = placed.reduce((s, p) => s + (p.sourceOut - p.sourceIn), 0);
    expect(covered).toBeGreaterThanOrEqual((12 + 15 + 12) / 3);
    // The first excerpt keeps the speaker on screen long enough to be named.
    expect(placed.filter((p) => p.supportsExcerptId === "ex1").every((p) => (p.offsetSec ?? 0) >= 3)).toBe(true);
  });
  it("places nothing when no footage was supplied", () => {
    expect(coverWithBroll([ex("ex1", 0, 10), ex("ex2", 12, 20)], new Set(["ex1"]), [], [])).toEqual([]);
  });
});

describe("transcription punctuation", () => {
  it("carries segment punctuation onto whisper-1 word timings", () => {
    const w = [
      { start: 0, end: 0.3, text: "everything" },
      { start: 0.3, end: 0.6, text: "works" },
      { start: 0.7, end: 0.9, text: "we" },
      { start: 0.9, end: 1.2, text: "think" },
    ];
    const out = punctuateFromSegments(w, [{ start: 0, end: 1.2, text: " Everything works. We think!" }]);
    expect(out.map((x) => x.text)).toEqual(["Everything", "works.", "We", "think!"]);
  });
});

describe("opening graphics", () => {
  it("skips a title card that cuts to the speaker in the first seconds", () => {
    expect(parseOpening("[scdet] lavfi.scd.score: 16.450, lavfi.scd.time: 9.56667\n[scdet] lavfi.scd.score: 30.6, lavfi.scd.time: 13.5", 12)).toEqual({ endSec: 9.567, reason: "title-card" });
  });
  it("skips leading black, and leaves a continuous interview alone", () => {
    expect(parseOpening("[blackdetect] black_start:0 black_end:1.2 black_duration:1.2", 12)).toEqual({ endSec: 1.2, reason: "black" });
    expect(parseOpening("", 12)).toBeNull();
  });
});

describe("film size cap", () => {
  it("keeps a 93 s film's video bitrate low enough for a 22 MB file", async () => {
    const { videoBitrateCap } = await import("../src/render.js");
    const k = videoBitrateCap(93, {});
    expect(((k + 160) * 1000 * 93) / 8).toBeLessThan(22 * 1024 * 1024);
    expect(videoBitrateCap(5, {})).toBe(8000);
    expect(videoBitrateCap(3000, {})).toBe(600);
    expect(videoBitrateCap(60, { RENDER_MAX_BYTES: String(100 * 1024 * 1024) })).toBe(8000);
  });
});

describe("film size cap on R2", () => {
  it("allows sharper films when storage is R2", async () => {
    const { videoBitrateCap } = await import("../src/render.js");
    expect(videoBitrateCap(93, { STORAGE_DRIVER: "r2" })).toBeGreaterThan(videoBitrateCap(93, {}) * 3);
    expect(((videoBitrateCap(93, { STORAGE_DRIVER: "r2" }) + 160) * 1000 * 93) / 8).toBeLessThan(80 * 1024 * 1024);
  });
});

describe("stalled process watchdog", () => {
  it("stops a process whose progress hasn't moved, long before its timeout", async () => {
    const { run } = await import("../src/proc.js");
    const t = Date.now();
    await expect(run("sleep", ["60"], { timeoutMs: 60_000, stallMs: 2_000 })).rejects.toThrow(/made no progress for 2 s/);
    expect(Date.now() - t).toBeLessThan(15_000);
  }, 20_000);
});
