import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  DEFAULT_CANVA_REGISTRY,
  buildComponentData,
  checkGuardZones,
  checkLiveDataset,
  checkRegistry,
  cropLoss,
  decodeImage,
  isVerbatim,
  type StoryCardContent,
} from "../src/index.js";

const social = DEFAULT_CANVA_REGISTRY.components.find((c) => c.key === "social-card-4x5")!;
const FIX = join(import.meta.dirname, "fixtures", "canva");

const transcript =
  "Last year we looked at putting solar panels on the factory roof. The hardest part was finance. My advice to other businesses is to collect your bills before the first meeting with the bank. It saves weeks.";
const base: StoryCardContent = {
  storyHeadline: "Rooftop solar keeps a food factory running through power cuts",
  storyLocation: "Illustrative story · fictional",
  associationWebsite: "coastal-renewables.example.org",
  quote: { text: "My advice to other businesses is to collect your bills before the first meeting with the bank. It saves weeks.", transcript, speakerName: "Placeholder Speaker", speakerRole: "Food processing business owner (fictional)" },
  opportunity: { headline: "Planning rooftop solar?", action: "Ask us for the finance checklist" },
  photos: { storyPhoto: { assetId: "MA1", width: 1920, height: 1080, sourceLabel: "Frame from the approved film" } },
};

describe("component registry", () => {
  it("is internally consistent: every master and variant is protected, every page field exists", () => {
    expect(checkRegistry(DEFAULT_CANVA_REGISTRY)).toEqual([]);
  });
  it("matches the live dataset read from the Coastal variant on 2026-12-14", () => {
    // Recorded from Canva (get-design-dataset DAHdr5FgZrg) through the connector.
    const live = Object.fromEntries(
      ["partner_photo", "story_photo", "speaker_photo", "project_photo"].map((k) => [k, { type: "image" }]).concat(
        ["impact_source_period", "impact_heading", "story_location", "quote_text", "association_website", "opportunity_headline", "opportunity_action", "story_headline", "speaker_name", "speaker_attribution", "impact_description", "impact_value"].map((k) => [k, { type: "text" }]),
      ),
    );
    expect(checkLiveDataset(social, live)).toEqual([]);
    const { quote_text: _q, ...withoutQuote } = live;
    expect(checkLiveDataset(social, withoutQuote)).toEqual(['The Canva design has no field "quote_text".']);
  });
});

describe("building autofill data", () => {
  it("sends every text field, and leaves out the impact card when there is no confirmed figure", () => {
    const b = buildComponentData(social, base);
    expect(b.blocking).toEqual([]);
    expect(b.pages).toEqual([1, 2, 4]);
    expect(b.omitted).toEqual([expect.objectContaining({ page: 3, reason: expect.stringContaining("No approved impact figure") })]);
    // Blank, not missing: otherwise Canva would keep the template's sample text ("24 Synthetic participants").
    expect(b.data.impact_value).toEqual({ type: "text", text: "" });
    expect(b.data.impact_heading).toEqual({ type: "text", text: "" });
    expect(Object.keys(b.data).filter((k) => social.fields[k]!.type === "text")).toHaveLength(12);
    expect(b.data.story_photo).toEqual({ type: "image", asset_id: "MA1" });
    expect(b.warnings.join(" ")).toMatch(/cropped by 29%/);
  });

  it("uses a confirmed impact figure with its source", () => {
    const b = buildComponentData(social, { ...base, impact: { heading: "Verified outcome", value: "6", description: "months of operation", sourcePeriod: "Owner's records, 2026", confirmedBy: "editor" } });
    expect(b.pages).toEqual([1, 2, 3, 4]);
    expect(b.data.impact_value).toEqual({ type: "text", text: "6" });
  });

  it("never shortens or rewords a quote to fit; the quote card is left out with a reason", () => {
    const long = "Last year we looked at putting solar panels on the factory roof. The hardest part was finance. My advice to other businesses is to collect your bills before the first meeting with the bank.";
    const b = buildComponentData(social, { ...base, quote: { ...base.quote!, text: long } });
    expect(b.pages).toEqual([1, 4]);
    expect(b.omitted[0]!.reason).toMatch(/not shortened automatically/);
    expect(b.data.quote_text).toEqual({ type: "text", text: "" });
  });

  it("rejects a quote that is not verbatim", () => {
    expect(isVerbatim("collect your bills before the first meeting", transcript)).toBe(true);
    expect(isVerbatim("collect all your bills before the meeting", transcript)).toBe(false);
    const b = buildComponentData(social, { ...base, quote: { ...base.quote!, text: "Collect your bills early. It saves weeks." } });
    expect(b.omitted.find((o) => o.page === 2)!.reason).toMatch(/word for word/);
  });

  it("leaves out the quote card when the speaker is not named", () => {
    const b = buildComponentData(social, { ...base, quote: { ...base.quote!, speakerName: undefined } });
    expect(b.omitted.find((o) => o.page === 2)!.reason).toMatch(/speaker name/);
  });

  it("blocks the whole component when the headline is too long or missing", () => {
    expect(buildComponentData(social, { ...base, storyHeadline: "x".repeat(80) }).blocking[0]).toMatch(/headline is 80 characters/);
    expect(buildComponentData(social, { ...base, storyHeadline: "" }).blocking[0]).toMatch(/No approved headline/);
  });

  it("refuses a photo that would lose too much to cropping", () => {
    expect(cropLoss(1080, 1920, 1080, 850)).toBeGreaterThan(0.5);
    const b = buildComponentData(social, { ...base, photos: { storyPhoto: { assetId: "MA2", width: 1080, height: 1920, sourceLabel: "Portrait frame" } } });
    expect(b.data.story_photo).toBeUndefined();
    expect(b.warnings[0]).toMatch(/would be cropped away/);
  });

  it("changes the input hash only when the output would change", () => {
    const a = buildComponentData(social, base).inputHash;
    expect(buildComponentData(social, { ...base }).inputHash).toBe(a);
    expect(buildComponentData(social, { ...base, storyLocation: "Illustrative story" }).inputHash).not.toBe(a);
    // A different variant (association) is a different output.
    expect(buildComponentData(social, base, { variant: "B" }).inputHash).not.toBe(a);
  });
});

describe("post-generation layout check on real Canva exports", () => {
  const page = (i: number) => social.pages.find((p) => p.index === i)!;
  it("passes the generated cards for both fictional brands", async () => {
    for (const [file, p] of [["coastal-p1", 1], ["coastal-p2", 2], ["coastal-p4", 4], ["regional-p1", 1]] as const) {
      expect(checkGuardZones(await decodeImage(join(FIX, `${file}.png`)), page(p), social.size), file).toEqual([]);
    }
  });
  it("catches the overflow Canva produced for a long headline and a long quote", async () => {
    const p1 = checkGuardZones(await decodeImage(join(FIX, "overflow-p1.png")), page(1), social.size);
    expect(p1.map((x) => x.zone.note)).toContain("headline ran past three lines into the website line");
    const p2 = checkGuardZones(await decodeImage(join(FIX, "overflow-p2.png")), page(2), social.size);
    expect(p2.map((x) => x.zone.note)).toContain("quote ran into the speaker name");
  });
  it("finds a blanked impact card empty (no template sample values left)", async () => {
    const img = await decodeImage(join(FIX, "coastal-p3.png"));
    const last = img.data.length - 3;
    const bg = [img.data[last], img.data[last + 1], img.data[last + 2]];
    let off = 0;
    for (let i = 500 * img.width * 3; i < img.data.length; i += 3) if (Math.abs(img.data[i]! - bg[0]!) + Math.abs(img.data[i + 1]! - bg[1]!) + Math.abs(img.data[i + 2]! - bg[2]!) > 30) off++;
    // Only the top photo panel differs; below it the card is plain.
    expect(off).toBe(0);
  });
});
