import { describe, expect, it } from "vitest";
import { checkConsistency, extractFigures } from "../src/consistency.js";
import type { Word } from "../src/transcribe.js";

/** Synthetic transcript: one word per 0.4 s. Fictional wording. */
const say = (text: string, from = 0): Word[] => text.split(" ").map((t, i) => ({ text: t, start: from + i * 0.4, end: from + i * 0.4 + 0.35 }));

describe("figure extraction", () => {
  it("reads digits, symbols and number words with units", () => {
    const f = extractFigures("We cut our bills by 35% and the bank wanted two years of records, about $40,000 and thirty-five panels");
    expect(f.map((x) => `${x.value} ${x.unit}`)).toEqual(["35 percent", "2 years", "40000 dollars", "35 panels"]);
  });
  it("ignores numbers without a recognisable unit", () => {
    expect(extractFigures("We have 3 sites and 2026 was busy")).toEqual([]);
  });
});

describe("contradicting interview", () => {
  const knownFacts = "The factory cut its electricity bills by 35 percent after installing rooftop solar.";
  const words = say("After the panels went on our electricity bills fell by about 20 percent which helped a lot");
  const all = [{ assetId: "int-a", start: 0, end: 100 }];

  it("flags a speaker figure that contradicts the brief, marked as in the cut", () => {
    const items = checkConsistency({ knownFacts, interviews: [{ assetId: "int-a", words }], usedRanges: all });
    expect(items).toHaveLength(1);
    expect(items[0]!.kind).toBe("contradiction");
    expect(items[0]!.inCut).toBe(true);
    expect(items[0]!.message).toMatch(/20 percent.*35 percent/);
    expect(items[0]!.quote).toContain("20 percent");
  });
  it("still flags the contradiction when the line is not in the cut, but says so", () => {
    const items = checkConsistency({ knownFacts, interviews: [{ assetId: "int-a", words }], usedRanges: [] });
    expect(items[0]!.inCut).toBe(false);
  });
  it("raises nothing when the speaker agrees with the brief", () => {
    const ok = say("our electricity bills fell by 35 percent");
    expect(checkConsistency({ knownFacts, interviews: [{ assetId: "int-a", words: ok }], usedRanges: all })).toEqual([]);
  });
  it("asks for confirmation of a figure in the cut that the brief does not mention", () => {
    const other = say("we employ forty people at the plant");
    const items = checkConsistency({ knownFacts, interviews: [{ assetId: "int-a", words: other }], usedRanges: all });
    expect(items.map((i) => i.kind)).toEqual(["unverified-figure"]);
  });
  it("does not treat unrelated figures with the same unit as a contradiction", () => {
    const facts = "Installation took 3 months.";
    const w = say("the bank asked for two years of electricity bills");
    const items = checkConsistency({ knownFacts: facts, interviews: [{ assetId: "int-a", words: w }], usedRanges: all });
    expect(items.every((i) => i.kind !== "contradiction")).toBe(true);
  });
});
