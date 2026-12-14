import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Review and approval rules. Two stages by default, in order, each on the SAME render:
 *   1. editorial     – a RECAP editor; every flagged figure checked and every speaker named
 *   2. association   – a reviewer from the story's own association (not RECAP on its behalf)
 *   3. featured-org  – only when an editor asks for it: the organisation featured in the story,
 *                      through its own review link. Otherwise its agreement is captured at filming.
 * Open review notes are shown but do not block approval.
 * "Changes requested" at any stage sends the story back. A new render starts the stages again.
 * The rules are pure (decideRule) so they can be tested without a database.
 */
export type Stage = "editorial" | "association" | "featured-org";
export const STAGES: Stage[] = ["editorial", "association", "featured-org"];
export type Decision = "approved" | "changes-requested";

export interface Actor {
  userId?: string;
  label: string;
  /** recap_editor (all associations) and/or association_reviewer for these association ids. */
  recapEditor: boolean;
  reviewerFor: string[];
  /** Set only for a featured-organisation review link scoped to this render. */
  featuredOrgLinkFor?: string;
}

export interface ReviewState {
  storyId: string;
  associationId: string;
  renderId: string | null;
  latestRenderId: string | null;
  openVerification: number;
  openComments: number;
  /** Interview speakers with no name yet: a published film must name who is speaking. */
  unnamedSpeakers?: number;
  /** True when the featured organisation's own review was requested for this story. */
  featuredOrgReview?: boolean;
  /** Latest decision per stage for this render. */
  decisions: Partial<Record<Stage, Decision>>;
}

/** The stages this story needs, in order. */
export const stagesFor = (s: Pick<ReviewState, "featuredOrgReview">): Stage[] => (s.featuredOrgReview ? STAGES : ["editorial", "association"]);

export type RuleResult = { ok: true } | { ok: false; reason: string };

export function decideRule(s: ReviewState, stage: Stage, decision: Decision, a: Actor): RuleResult {
  if (!s.renderId || s.renderId !== s.latestRenderId) return { ok: false, reason: "Only the latest version of the film can be reviewed." };
  const allowed =
    stage === "editorial" ? a.recapEditor : stage === "association" ? a.reviewerFor.includes(s.associationId) : a.featuredOrgLinkFor === s.renderId;
  if (!allowed) return { ok: false, reason: stage === "featured-org" ? "This review link is not for this film." : "You do not have permission to make this decision." };
  if (stage === "featured-org" && !s.featuredOrgReview) return { ok: false, reason: "This story doesn't need the featured organisation's review." };
  if (decision === "changes-requested") return { ok: true };
  const order = stagesFor(s);
  const before = order.slice(0, order.indexOf(stage));
  const pending = before.find((b) => s.decisions[b] !== "approved");
  if (pending) return { ok: false, reason: `The ${pending === "featured-org" ? "featured organisation" : pending} approval is needed first.` };
  if (stage === "editorial") {
    if (s.openVerification) return { ok: false, reason: `${s.openVerification} fact${s.openVerification === 1 ? "" : "s"} still need checking before approval.` };
    if (s.unnamedSpeakers) return { ok: false, reason: "Name every speaker before approval: the film's captions show who is talking." };
  }
  return { ok: true };
}

/** Story status implied by the latest decisions on the latest render. */
export function statusAfter(decisions: Partial<Record<Stage, Decision>>, featuredOrgReview = false): string {
  if (Object.values(decisions).includes("changes-requested")) return "changes-requested";
  if (featuredOrgReview ? decisions["featured-org"] === "approved" : decisions.association === "approved") return "approved";
  if (decisions.association === "approved") return "awaiting-featured-org";
  if (decisions.editorial === "approved") return "awaiting-association";
  return "in-review";
}

export async function loadReviewState(sb: SupabaseClient, storyId: string, renderId?: string): Promise<ReviewState> {
  const { data: story } = await sb.from("stories").select("id, association_id, featured_org_review").eq("id", storyId).single();
  if (!story) throw new Error("story not found");
  const { data: latest } = await sb.from("renders").select("id").eq("story_id", storyId).order("version", { ascending: false }).limit(1).maybeSingle();
  const rid = renderId ?? latest?.id ?? null;
  const decisions: ReviewState["decisions"] = {};
  let openVerification = 0;
  let openComments = 0;
  let unnamedSpeakers = 0;
  if (rid) {
    const { data: ap } = await sb.from("approvals").select("stage, decision, created_at").eq("render_id", rid).order("created_at");
    for (const a of ap ?? []) decisions[a.stage as Stage] = a.decision as Decision;
    // A later "changes requested" at an earlier stage voids later approvals.
    const firstChange = STAGES.findIndex((st) => decisions[st] === "changes-requested");
    if (firstChange >= 0) for (const st of STAGES.slice(firstChange + 1)) delete decisions[st];
    ({ count: openVerification } = await sb.from("verification_items").select("id", { count: "exact", head: true }).eq("render_id", rid).is("resolved_at", null).then((r) => ({ count: r.count ?? 0 })));
    ({ count: unnamedSpeakers } = await sb.from("media").select("id", { count: "exact", head: true }).eq("story_id", storyId).eq("role", "interview").neq("status", "replaced").or("speaker_name.is.null,speaker_name.eq.,speaker_name.eq.Speaker").then((r) => ({ count: r.count ?? 0 })));
    ({ count: openComments } = await sb.from("review_comments").select("id", { count: "exact", head: true }).eq("render_id", rid).is("resolved_at", null).then((r) => ({ count: r.count ?? 0 })));
  }
  return { storyId, associationId: story.association_id, renderId: rid, latestRenderId: latest?.id ?? null, openVerification, openComments, unnamedSpeakers, featuredOrgReview: !!story.featured_org_review, decisions };
}

/**
 * Record a decision after checking the rules. `sb` must be a service-role client: approvals
 * are never written directly by browsers. Approving the final stage queues the publication package.
 */
export async function recordDecision(sb: SupabaseClient, p: { storyId: string; renderId: string; stage: Stage; decision: Decision; note?: string; actor: Actor }): Promise<RuleResult & { status?: string }> {
  const state = await loadReviewState(sb, p.storyId, p.renderId);
  // A revision (or a re-cut) is on its way: decisions wait for the version they would apply to.
  const { data: pending } = await sb.from("jobs").select("id").eq("story_id", p.storyId).in("kind", ["revise", "first-cut"]).in("status", ["queued", "running"]).limit(1);
  if (pending?.length) return { ok: false, reason: "A new version is being made. Review that one when it's ready." };
  const rule = decideRule(state, p.stage, p.decision, p.actor);
  if (!rule.ok) return rule;
  if (p.decision === "changes-requested" && !p.note?.trim()) return { ok: false, reason: "Please say what needs to change." };
  const { error } = await sb.from("approvals").insert({ story_id: p.storyId, render_id: p.renderId, stage: p.stage, decision: p.decision, note: p.note ?? null, decided_by: p.actor.userId ?? null, decided_by_label: p.actor.label });
  if (error) throw new Error(error.message);
  const after = await loadReviewState(sb, p.storyId, p.renderId);
  const status = statusAfter(after.decisions, after.featuredOrgReview);
  const next: Record<string, string> = {
    "in-review": "Editorial review",
    "changes-requested": `Changes requested (${p.stage}): ${p.note ?? ""}`.slice(0, 300),
    "awaiting-association": "Waiting for the association's sign-off",
    "awaiting-featured-org": "Waiting for the featured organisation's approval",
    approved: "Preparing the publication package",
  };
  await sb.from("stories").update({ status, next_action: next[status], updated_at: new Date().toISOString() }).eq("id", p.storyId);
  if (status === "approved") {
    await sb.from("jobs").insert({ kind: "package", story_id: p.storyId, dedupe_key: `package:${p.renderId}`, payload: { renderId: p.renderId } });
  }
  return { ok: true, status };
}

/** Resolve a verification item; the resolution text is kept as the record of how it was checked. */
export async function resolveVerification(sb: SupabaseClient, p: { itemId: string; storyId: string; resolution: string; userId: string }): Promise<RuleResult> {
  const text = p.resolution.trim();
  if (text.length < 10) return { ok: false, reason: "Say how this was checked (for example who confirmed the figure)." };
  const { data } = await sb.from("verification_items").update({ resolution: text, resolved_by: p.userId, resolved_at: new Date().toISOString() }).eq("id", p.itemId).eq("story_id", p.storyId).is("resolved_at", null).select("id").maybeSingle();
  return data ? { ok: true } : { ok: false, reason: "That item was not found or is already resolved." };
}
