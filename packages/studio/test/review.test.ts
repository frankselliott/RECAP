import { describe, expect, it } from "vitest";
import { decideRule, statusAfter, type Actor, type ReviewState } from "../src/review.js";

const base: ReviewState = { storyId: "s", associationId: "assoc-a", renderId: "r2", latestRenderId: "r2", openVerification: 0, openComments: 0, decisions: {} };
const editor: Actor = { label: "Editor", recapEditor: true, reviewerFor: [] };
const reviewerA: Actor = { label: "Reviewer A", recapEditor: false, reviewerFor: ["assoc-a"] };
const reviewerB: Actor = { label: "Reviewer B", recapEditor: false, reviewerFor: ["assoc-b"] };
const featured: Actor = { label: "Featured org", recapEditor: false, reviewerFor: [], featuredOrgLinkFor: "r2" };

describe("approval rules", () => {
  it("by default needs two approvals: the RECAP editor, then the association", () => {
    expect(decideRule(base, "association", "approved", reviewerA)).toMatchObject({ ok: false, reason: /editorial/ });
    const s1 = { ...base, decisions: { editorial: "approved" as const } };
    expect(decideRule(s1, "association", "approved", reviewerA).ok).toBe(true);
    expect(statusAfter({ editorial: "approved", association: "approved" })).toBe("approved");
    // The featured organisation's link is refused unless its review was requested.
    expect(decideRule({ ...s1, decisions: { editorial: "approved", association: "approved" } }, "featured-org", "approved", featured)).toMatchObject({ ok: false, reason: /doesn't need/ });
  });
  it("adds the featured organisation as a third stage when an editor asks for it", () => {
    const base3 = { ...base, featuredOrgReview: true };
    expect(decideRule(base3, "association", "approved", reviewerA)).toMatchObject({ ok: false, reason: /editorial/ });
    expect(decideRule(base3, "editorial", "approved", editor).ok).toBe(true);
    const s1 = { ...base3, decisions: { editorial: "approved" as const } };
    expect(decideRule(s1, "featured-org", "approved", featured)).toMatchObject({ ok: false, reason: /association/ });
    expect(decideRule(s1, "association", "approved", reviewerA).ok).toBe(true);
    const s2 = { ...base3, decisions: { editorial: "approved" as const, association: "approved" as const } };
    expect(statusAfter(s2.decisions, true)).toBe("awaiting-featured-org");
    expect(decideRule(s2, "featured-org", "approved", featured).ok).toBe(true);
    expect(statusAfter({ ...s2.decisions, "featured-org": "approved" }, true)).toBe("approved");
  });
  it("blocks editorial approval only on unchecked figures and unnamed speakers", () => {
    expect(decideRule({ ...base, openVerification: 1 }, "editorial", "approved", editor)).toMatchObject({ ok: false, reason: /1 fact still need/ });
    expect(decideRule({ ...base, unnamedSpeakers: 1 }, "editorial", "approved", editor)).toMatchObject({ ok: false, reason: /Name every speaker/ });
    // Open review notes are shown, but don't block.
    expect(decideRule({ ...base, openComments: 2 }, "editorial", "approved", editor).ok).toBe(true);
    // Asking for changes is always possible.
    expect(decideRule({ ...base, openVerification: 1 }, "editorial", "changes-requested", editor).ok).toBe(true);
  });
  it("keeps associations apart and limits roles", () => {
    expect(decideRule(base, "editorial", "approved", reviewerA).ok).toBe(false);
    const s1 = { ...base, featuredOrgReview: true, decisions: { editorial: "approved" as const } };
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
