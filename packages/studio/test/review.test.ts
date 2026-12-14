import { describe, expect, it } from "vitest";
import { decideRule, statusAfter, type Actor, type ReviewState } from "../src/review.js";

const base: ReviewState = { storyId: "s", associationId: "assoc-a", renderId: "r2", latestRenderId: "r2", openVerification: 0, openComments: 0, decisions: {} };
const editor: Actor = { label: "Editor", recapEditor: true, reviewerFor: [] };
const reviewerA: Actor = { label: "Reviewer A", recapEditor: false, reviewerFor: ["assoc-a"] };
const reviewerB: Actor = { label: "Reviewer B", recapEditor: false, reviewerFor: ["assoc-b"] };
const featured: Actor = { label: "Featured org", recapEditor: false, reviewerFor: [], featuredOrgLinkFor: "r2" };

describe("approval rules", () => {
  it("runs editorial, then association, then featured organisation", () => {
    expect(decideRule(base, "association", "approved", reviewerA)).toMatchObject({ ok: false, reason: /editorial/ });
    expect(decideRule(base, "editorial", "approved", editor).ok).toBe(true);
    const s1 = { ...base, decisions: { editorial: "approved" as const } };
    expect(decideRule(s1, "featured-org", "approved", featured)).toMatchObject({ ok: false, reason: /association/ });
    expect(decideRule(s1, "association", "approved", reviewerA).ok).toBe(true);
    const s2 = { ...base, decisions: { editorial: "approved" as const, association: "approved" as const } };
    expect(decideRule(s2, "featured-org", "approved", featured).ok).toBe(true);
    expect(statusAfter({ ...s2.decisions, "featured-org": "approved" })).toBe("approved");
  });
  it("blocks editorial approval while a contradiction or review note is open", () => {
    expect(decideRule({ ...base, openVerification: 1 }, "editorial", "approved", editor)).toMatchObject({ ok: false, reason: /1 fact still need/ });
    expect(decideRule({ ...base, openComments: 2 }, "editorial", "approved", editor)).toMatchObject({ ok: false, reason: /2 review notes are/ });
    // Asking for changes is always possible.
    expect(decideRule({ ...base, openVerification: 1 }, "editorial", "changes-requested", editor).ok).toBe(true);
  });
  it("keeps associations apart and limits roles", () => {
    expect(decideRule(base, "editorial", "approved", reviewerA).ok).toBe(false);
    const s1 = { ...base, decisions: { editorial: "approved" as const } };
    expect(decideRule(s1, "association", "approved", reviewerB)).toMatchObject({ ok: false, reason: /permission/ });
    // RECAP cannot approve on an association's behalf.
    expect(decideRule(s1, "association", "approved", editor)).toMatchObject({ ok: false, reason: /permission/ });
    expect(decideRule(s1, "featured-org", "approved", { ...featured, featuredOrgLinkFor: "r1" })).toMatchObject({ ok: false, reason: /not for this film/ });
  });
  it("only the latest render can be decided on", () => {
    expect(decideRule({ ...base, renderId: "r1" }, "editorial", "approved", editor)).toMatchObject({ ok: false, reason: /latest version/ });
  });
  it("changes requested sends the story back", () => {
    expect(statusAfter({ editorial: "approved", association: "changes-requested" })).toBe("changes-requested");
    expect(statusAfter({ editorial: "approved" })).toBe("awaiting-association");
  });
});
