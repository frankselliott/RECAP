import { describe, expect, it } from "vitest";
import { mediaRelease, socialCopy, writtenStory, type WriteupInput } from "../src/writeups.js";

const input: WriteupInput = {
  title: "Illustrative: what did the bank ask for?",
  associationName: "Coastal Renewables Network (fictional)",
  summary: "A small food processor looked at rooftop solar to deal with power cuts.",
  lines: [
    { text: "Last year we looked at putting solar panels on the factory roof.", speaker: "Placeholder Speaker", role: "Owner (fictional)", purpose: "opening" },
    { text: "The bank asked for two years of electricity bills and a quote from a certified installer.", speaker: "Placeholder Speaker", role: "Owner (fictional)", purpose: "challenge" },
    { text: "My advice to other businesses is to collect your bills before the first meeting with the bank.", speaker: "Placeholder Speaker", role: "Owner (fictional)", purpose: "practical-advice" },
  ],
  callToAction: { title: "Preparing a solar project?", subtitle: "Share your financing questions with your association." },
  website: "coastal-renewables.example.org",
  illustrative: true,
};

describe("written story and social copy", () => {
  it("uses every quote word for word, attributes once per speaker run, and adds no figures", () => {
    const md = writtenStory(input);
    for (const l of input.lines) expect(md).toContain(`“${l.text}”`);
    expect(md.match(/Placeholder Speaker[^\n“]* said:/g)).toHaveLength(1);
    expect(md).toMatch(/Illustrative demonstration/);
    expect(md).not.toMatch(/\d+%/);
  });
  it("social posts quote verbatim, lead with the practical advice, and carry the call to action", () => {
    const posts = socialCopy(input);
    expect(posts[0]!.text).toContain("“My advice to other businesses is to collect your bills before the first meeting with the bank.”");
    for (const p of posts) {
      expect(p.text).toContain("Preparing a solar project?");
      expect(p.text).toContain("[Illustrative demonstration]");
      expect(p.chars).toBe([...p.text].length);
    }
  });
  it("only states a figure an editor confirmed, with its source", () => {
    const md = writtenStory({ ...input, confirmedImpact: { value: "6", description: "months running", sourcePeriod: "owner's records, 2026" } });
    expect(md).toContain("6 months running (owner's records, 2026).");
  });
  it("flags a missing speaker name instead of inventing one", () => {
    const md = writtenStory({ ...input, lines: [{ text: "We collected our bills first.", purpose: "practical-advice" }] });
    expect(md).toContain("The speaker (name to be added) said:");
  });
});

describe("media release", () => {
  it("quotes verbatim, leaves date, city and contact for a person, and invents no figures", () => {
    const md = mediaRelease(input);
    expect(md).toContain("“My advice to other businesses is to collect your bills before the first meeting with the bank.”");
    expect(md).toContain("[City], [date]");
    expect(md).toContain("[Name, role, phone, email]");
    expect(md).toContain("not for distribution");
    expect(md).not.toMatch(/\d+ ?%|\$\d/);
  });
});
