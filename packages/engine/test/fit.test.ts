import { describe, expect, it } from "vitest";
import { RuleBasedFitChecker } from "../src/fit.js";
import { wrapBalanced } from "../src/ass.js";

const story = { title: "SPD Energy: A customer's experience", whatIsHappening: "A garment factory owner near Dhaka puts solar panels on the factory roof to cope with gas shortages.", organisation: "SPD Energy", featuring: ["Factory rooftop solar"] };

describe("footage fits the story", () => {
  it("says no, and what the interview is about, when the interview is about something else", async () => {
    const text = "The Psyche spacecraft will travel to the asteroid. The asteroid is metal. Our spacecraft uses electric propulsion to reach the asteroid, and the spacecraft team tested it for years.";
    const r = await new RuleBasedFitChecker().check({ story, transcripts: [{ text, language: "en" }] });
    expect(r.fits).toBe("no");
    expect(r.reason).toMatch(/never mentions Factory rooftop solar/);
    expect(r.reason).toMatch(/asteroid|spacecraft/);
  });
  it("says yes when the interview talks about the brief's subject", async () => {
    const text = "We run a garment factory outside Dhaka. The gas shortages stopped our machines, so we put solar panels on the roof.";
    const r = await new RuleBasedFitChecker().check({ story, transcripts: [{ text, language: "en" }] });
    expect(r.fits).toBe("yes");
  });
  it("doesn't guess in a language it can't read", async () => {
    const r = await new RuleBasedFitChecker().check({ story, transcripts: [{ text: "আমরা কারখানার ছাদে সোলার প্যানেল বসিয়েছি", language: "bn" }] });
    expect(r.fits).toBe("unknown");
  });
});

describe("end card title", () => {
  it("wraps a long title for the vertical film", () => {
    const lines = wrapBalanced("SPD Energy: A customer's experience with factory rooftop solar", 18, 4);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(22);
  });
});
