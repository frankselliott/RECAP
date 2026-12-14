import { describe, expect, it } from "vitest";
import { applyRevision, assemble } from "../src/index.js";
import { fixtureAssets, fixturePlan } from "./fixture-plan.js";

const assets = await fixtureAssets();
const base = () => ({ ...fixturePlan(assets), excerpts: fixturePlan(assets).excerpts.map((e) => e.id === "ex3" ? { ...e, transcript: "My advice is to correct your bills before the first meeting. It saves weeks.", words: [
  { start: 13.2, end: 13.5, text: "My" }, { start: 13.5, end: 14.0, text: "advice" }, { start: 14.0, end: 14.2, text: "is" }, { start: 14.2, end: 14.4, text: "to" },
  { start: 14.4, end: 14.9, text: "correct" }, { start: 14.9, end: 15.1, text: "your" }, { start: 15.1, end: 15.6, text: "bills" }, { start: 15.6, end: 15.9, text: "before" },
  { start: 15.9, end: 16.0, text: "the" }, { start: 16.0, end: 16.3, text: "first" }, { start: 16.3, end: 16.9, text: "meeting." }, { start: 17.3, end: 17.5, text: "It" },
  { start: 17.5, end: 17.8, text: "saves" }, { start: 17.8, end: 18.3, text: "weeks." } ] } : e) });

describe("focused revisions", () => {
  it("corrects a misheard caption word, keeping word timings, and bumps the version", () => {
    const r = applyRevision(base(), [{ op: "correct-caption", excerptId: "ex3", text: "My advice is to collect your bills before the first meeting. It saves weeks." }]);
    expect(r.errors).toEqual([]);
    const ex = r.plan.excerpts.find((e) => e.id === "ex3")!;
    expect(ex.words![4]).toEqual({ start: 14.4, end: 14.9, text: "collect" });
    expect(r.plan.edlVersion).toBe(2);
    const edl = assemble(r.plan);
    expect(edl.captions!.map((c) => c.text).join(" ")).toContain("collect your bills");
    // Audio is the same source range: no new recording, no re-transcription.
    expect(edl.tracks.dialogue.find((d) => d.id === "dl-ex3")).toMatchObject({ sourceIn: 13.1, sourceOut: 18.5 });
    expect(r.changes[0]).toBe("Caption corrected: “…advice is to correct…” → “…advice is to collect…”");
  });

  it("renames a speaker, swaps the opening quote, removes an excerpt with its B-roll, and revises the call to action", () => {
    const r = applyRevision(base(), [
      { op: "rename-speaker", assetId: "int-owner", name: "A. Placeholder", role: "Owner (fictional)" },
      { op: "move-to-opening", excerptId: "ex3" },
      { op: "remove-excerpt", excerptId: "ex2" },
      { op: "set-end-card", title: "Share your finance questions" },
    ]);
    expect(r.errors).toEqual([]);
    expect(r.plan.excerpts.map((e) => e.id)).toEqual(["ex3", "ex1"]);
    expect(r.plan.excerpts[0]!.purpose).toBe("opening");
    expect(r.plan.broll!.map((b) => b.supportsExcerptId)).toEqual(["ex1"]);
    const edl = assemble(r.plan);
    expect(edl.graphics!.find((g) => g.kind === "lower-third")!.primaryText).toBe("A. Placeholder");
    expect(edl.graphics!.find((g) => g.kind === "end-card-text")!.primaryText).toBe("Share your finance questions");
    expect(r.changes).toHaveLength(4);
  });

  it("shortens an excerpt only on word boundaries", () => {
    const r = applyRevision(base(), [{ op: "trim-excerpt", excerptId: "ex3", sourceIn: 13.1, sourceOut: 16.95 }]);
    expect(r.errors).toEqual([]);
    const ex = r.plan.excerpts.find((e) => e.id === "ex3")!;
    expect(ex.transcript).toBe("My advice is to correct your bills before the first meeting.");
    expect(ex.sourceOut).toBeCloseTo(17.02, 2);
  });

  it("refuses unsupported or impossible changes instead of guessing", () => {
    expect(applyRevision(base(), [{ op: "run-shell", cmd: "rm -rf /" }]).errors[0]).toMatch(/Not a supported change/);
    expect(applyRevision(base(), [{ op: "remove-excerpt", excerptId: "nope" }]).errors[0]).toMatch(/not in this version/);
    const one = { ...base(), excerpts: base().excerpts.slice(0, 1), broll: [] };
    expect(applyRevision(one, [{ op: "remove-excerpt", excerptId: "ex1" }]).errors[0]).toMatch(/at least one excerpt/);
    expect(applyRevision(base(), [{ op: "trim-excerpt", excerptId: "ex3", sourceIn: 10, sourceOut: 18 }]).ok).toBe(false);
    expect(applyRevision(base(), []).errors[0]).toMatch(/No changes/);
  });
});
