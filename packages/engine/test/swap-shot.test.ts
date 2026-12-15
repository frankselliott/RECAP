import { describe, expect, it } from "vitest";
import { applyRevision, assemble } from "../src/index.js";
import type { Asset } from "../src/schema.js";
import { fixturePlan } from "./fixture-plan.js";

const asset = (id: string, kind: Asset["kind"], durationSec: number, label: string): Asset => ({ id, associationId: "assoc-demo-a", kind, path: `fixtures/${id}.mp4`, durationSec, hasAudio: true, width: 1920, height: 1080, label, illustrative: true });
const assets = [asset("int-owner", "interview", 20, "interview.mp4"), asset("br-wide", "broll", 12, "aerial-with-subscribe-screen.mp4"), asset("br-vertical", "broll", 8, "roof.mp4"), asset("br-detail", "broll", 10, "hands.mp4")];
const plan = () => fixturePlan(assets);

describe("editor swaps footage", () => {
  it("swaps one shot for a different clip from the same story and records it", () => {
    const r = applyRevision(plan(), [{ op: "swap-shot", brollId: "b2" }]);
    expect(r.errors).toEqual([]);
    const b2 = r.plan.broll!.find((b) => b.id === "b2")!;
    expect(b2.assetId).not.toBe("br-detail");
    expect(["br-wide", "br-vertical"]).toContain(b2.assetId);
    expect(b2.sourceOut - b2.sourceIn).toBeCloseTo(3, 3);
    expect(r.changes[0]).toMatch(/^Swapped one shot/);
    expect(r.plan.edlVersion).toBe(2);
    expect(() => assemble(r.plan)).not.toThrow();
  });

  it("leaves a clip out everywhere, including the opening shot, and never swaps it back in", () => {
    const r = applyRevision(plan(), [{ op: "leave-out-clip", assetId: "br-wide" }, { op: "swap-shot", brollId: "b1" }]);
    expect(r.errors).toEqual([]);
    expect(r.plan.coldOpen).toBeUndefined();
    expect(r.plan.broll!.every((b) => b.assetId !== "br-wide")).toBe(true);
    const edl = assemble(r.plan);
    expect(edl.tracks.video.every((c) => c.assetId !== "br-wide")).toBe(true);
  });

  it("refuses a shot that isn't in this version", () => {
    expect(applyRevision(plan(), [{ op: "swap-shot", brollId: "nope" }]).errors[0]).toMatch(/not in this version/);
  });
});

describe("editor covers a moment of the interview picture", () => {
  it("adds footage over that moment, keeps the sound and returns to the speaker before the sentence ends", () => {
    const r = applyRevision(plan(), [{ op: "cover-moment", excerptId: "ex3", offsetSec: 1, lengthSec: 3 }]);
    expect(r.errors).toEqual([]);
    const added = r.plan.broll!.filter((b) => b.supportsExcerptId === "ex3");
    expect(added).toHaveLength(1);
    expect(added[0]!.offsetSec).toBe(1);
    expect(r.changes[0]).toMatch(/^Covered 1\.0–4\.0 s/);
    const edl = assemble(r.plan);
    const dl = edl.tracks.dialogue.find((d) => d.id === "dl-ex3")!;
    const covered = edl.tracks.video.find((c) => c.role === "b-roll" && c.timelineStart >= dl.timelineStart && c.timelineEnd <= dl.timelineStart + 5.4)!;
    expect(covered).toBeTruthy();
    expect(covered.timelineStart).toBeCloseTo(dl.timelineStart + 1, 1);
  });

  it("replaces a shot already overlapping the moment instead of stacking on it", () => {
    const r = applyRevision(plan(), [{ op: "cover-moment", excerptId: "ex2", offsetSec: 0.5, lengthSec: 3 }]);
    expect(r.errors).toEqual([]);
    expect(r.plan.broll!.filter((b) => b.supportsExcerptId === "ex2")).toHaveLength(1);
  });
});
