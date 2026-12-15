import { describe, expect, it } from "vitest";
import { assemble } from "../src/assemble.js";
import { translateCaptions, type FirstCutReport } from "../src/firstcut.js";
import { FakeTranslator, type Translator } from "../src/translate.js";
import { validateEdl } from "../src/validate.js";
import { fixtureAssets, fixturePlan } from "./fixture-plan.js";

const blank = (): FirstCutReport => ({ status: "needs-material", storyId: "s", needs: [], checks: [], transcripts: [], renders: [], verification: [], openingSkipped: [] });

describe("story language", () => {
  it("translates captions spoken in another language and marks them as machine translations", async () => {
    const edl = assemble(fixturePlan(await fixtureAssets()));
    const before = (edl.captions ?? []).map((c) => c.text);
    const report = blank();
    await translateCaptions(edl, { captionLanguage: "vi", translator: new FakeTranslator() } as never, report, new Map());
    expect(edl.captions!.every((c, i) => c.text === `[vi] ${before[i]}` && c.translation?.machine === true && c.translation.language === "vi")).toBe(true);
    expect(report.captions?.translated).toBe(before.length);
    expect(report.captions?.note).toMatch(/fluent speaker/);
    expect(validateEdl(edl).ok).toBe(true);
  });
  it("leaves captions as spoken, and says so, when there is no translator or it fails", async () => {
    const edl = assemble(fixturePlan(await fixtureAssets()));
    const before = (edl.captions ?? []).map((c) => c.text);
    const r1 = blank();
    await translateCaptions(edl, { captionLanguage: "bn" } as never, r1, new Map());
    expect(edl.captions!.map((c) => c.text)).toEqual(before);
    expect(r1.captions?.note).toMatch(/Translate them before publishing/);
    const broken: Translator = { name: "broken", translate: async () => { throw new Error("offline"); } };
    const r2 = blank();
    await translateCaptions(edl, { captionLanguage: "bn", translator: broken } as never, r2, new Map());
    expect(edl.captions!.map((c) => c.text)).toEqual(before);
    expect(r2.captions?.note).toMatch(/could not be translated/);
  });
  it("does nothing when the story is in the language people speak", async () => {
    const edl = assemble(fixturePlan(await fixtureAssets()));
    const before = JSON.stringify(edl.captions);
    const report = blank();
    await translateCaptions(edl, { captionLanguage: "en", translator: new FakeTranslator() } as never, report, new Map());
    expect(JSON.stringify(edl.captions)).toBe(before);
    expect(report.captions?.translated).toBe(0);
  });
});
