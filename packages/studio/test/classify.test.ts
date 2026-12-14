import { describe, expect, it } from "vitest";
import { suggestClassification } from "../src/classify.js";

describe("bulk clip classification (suggestions only)", () => {
  it("recognises a crew's interview by name and speech", () => {
    const c = suggestClassification({ name: "A001_C003_INT_owner.MOV", durationSec: 420, hasVideo: true, hasAudio: true, speechSec: 300 });
    expect(c).toMatchObject({ role: "interview", confidence: "high" });
  });
  it("recognises supporting footage from common crew naming", () => {
    expect(suggestClassification({ name: "B002_GV_wide_factory.mp4", durationSec: 25, hasVideo: true, hasAudio: true }).shotType).toBe("wide-establishing");
    expect(suggestClassification({ name: "roof_solar_panels_02.mov", durationSec: 18, hasVideo: true, hasAudio: false }).shotType).toBe("infrastructure");
  });
  it("trusts detected speech over an ambiguous name", () => {
    const c = suggestClassification({ name: "IMG_4421.MOV", durationSec: 200, hasVideo: true, hasAudio: true, speechSec: 150 });
    expect(c.role).toBe("interview");
  });
  it("does not call a silent clip an interview just because it is named so", () => {
    expect(suggestClassification({ name: "interview_broll.mp4", durationSec: 30, hasVideo: true, hasAudio: true, speechSec: 0 }).role).toBe("supporting");
  });
  it("treats PDFs as documents and records reasons for every suggestion", () => {
    const c = suggestClassification({ name: "tariff-table.pdf", durationSec: 0, hasVideo: false, hasAudio: false });
    expect(c.role).toBe("document");
    expect(c.reasons.length).toBeGreaterThan(0);
  });
});

describe("ambiguous close-ups", () => {
  it("treats a silent close-up as detail, not an interview", () => {
    const c = suggestClassification({ name: "detail-closeup.mp4", durationSec: 10, hasVideo: true, hasAudio: true });
    expect(c.role).toBe("supporting");
    expect(c.shotType).toBe("detail");
  });
  it("treats a close-up with sustained speech as a close interview", () => {
    const c = suggestClassification({ name: "speaker_CU.mp4", durationSec: 60, hasVideo: true, hasAudio: true, speechSec: 45 });
    expect(c.role).toBe("interview");
    expect(c.shotType).toBe("close-interview");
  });
});
