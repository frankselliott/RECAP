import Link from "next/link";
import { store } from "@/lib/storage";
import { notFound, redirect } from "next/navigation";
import { loadReviewState, recordDecision, resolveVerification, stagesFor, type Stage } from "@studio/core";
import { applyRevision, type EditorialPlan, type RevisionOp } from "@studio/engine";
import { ReviewPlayer, SeekButton } from "@/components/review-player";
import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/lib/env";
import { actorFor, fmtTime, parseTime, signed } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";
import { newLinkToken } from "@/lib/tokens";

export const dynamic = "force-dynamic";

const STAGE_LABEL: Record<Stage, string> = { editorial: "RECAP editor", association: "Association", "featured-org": "Featured organisation" };
const back = (id: string, q = "") => redirect(`/stories/${id}/review${q}`);

/** Everything here re-checks access with the signed-in person's own client (row-level security) first. */
async function guard(storyId: string) {
  const { sb, user } = await requireUser();
  const { data } = await sb.from("stories").select("id").eq("id", storyId).maybeSingle();
  if (!data) notFound();
  return { user, actor: await actorFor(user) };
}

async function addNote(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user } = await guard(storyId);
  const body = String(form.get("body") ?? "").trim().slice(0, 2000);
  if (body) await adminClient().from("review_comments").insert({ story_id: storyId, render_id: String(form.get("renderId")), at_sec: parseTime(form.get("at")), body, author_id: user.id, author_label: user.email ?? "Reviewer" });
  back(storyId);
}

async function resolveNote(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user } = await guard(storyId);
  await adminClient().from("review_comments").update({ resolved_at: new Date().toISOString(), resolved_by: user.id }).eq("id", String(form.get("commentId"))).eq("story_id", storyId);
  back(storyId);
}

async function resolveFact(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user, actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can confirm facts."));
  const r = await resolveVerification(adminClient(), { itemId: String(form.get("itemId")), storyId, resolution: String(form.get("resolution") ?? ""), userId: user.id });
  back(storyId, r.ok ? "" : `?error=${encodeURIComponent(r.reason)}`);
}

async function decide(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { actor } = await guard(storyId);
  const r = await recordDecision(adminClient(), {
    storyId,
    renderId: String(form.get("renderId")),
    stage: String(form.get("stage")) as Stage,
    decision: form.get("decision") === "approved" ? "approved" : "changes-requested",
    note: String(form.get("note") ?? "").trim() || undefined,
    actor,
  });
  back(storyId, r.ok ? "" : `?error=${encodeURIComponent(r.reason)}`);
}

/**
 * The association's sign-off when nobody there has an account: the RECAP editor records the
 * answer they received (by email, WhatsApp, phone or in person), with the person's name and what
 * they said. The record says plainly that it was recorded on their behalf, and by whom.
 */
async function recordOnBehalf(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can record a sign-off."));
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const role = String(form.get("role") ?? "").trim().slice(0, 80);
  const via = String(form.get("via") ?? "");
  const said = String(form.get("said") ?? "").trim().slice(0, 1500);
  const VIA: Record<string, string> = { email: "email", whatsapp: "WhatsApp", phone: "phone", "in-person": "in person" };
  if (!name || !VIA[via]) back(storyId, "?error=" + encodeURIComponent("Give the name of the person who signed off and how they told you."));
  if (said.length < 5) back(storyId, "?error=" + encodeURIComponent("Paste or summarise what they said, so the record shows their actual answer."));
  const r = await recordDecision(adminClient(), {
    storyId,
    renderId: String(form.get("renderId")),
    stage: "association",
    decision: form.get("decision") === "approved" ? "approved" : "changes-requested",
    note: `By ${VIA[via]}: ${said}`,
    actor: { ...actor, reviewerFor: [...actor.reviewerFor, String(form.get("associationId"))], label: `${name}${role ? `, ${role}` : ""} (recorded by ${actor.label}, received by ${VIA[via]})` },
  });
  back(storyId, r.ok ? "" : `?error=${encodeURIComponent(r.reason)}`);
}

async function createReviewLink(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user, actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can send review links."));
  const organisation = String(form.get("organisation") ?? "").trim().slice(0, 200);
  if (!organisation) back(storyId, "?error=" + encodeURIComponent("Name the organisation that will review."));
  const { token, hash } = newLinkToken();
  await adminClient().from("review_links").insert({ story_id: storyId, render_id: String(form.get("renderId")), token_hash: hash, organisation, expires_at: new Date(Date.now() + 14 * 86400_000).toISOString(), created_by: user.id });
  back(storyId, `?reviewLink=${token}`);
}

/** Optional third sign-off: only when the editor asks for it, and only before the association has approved. */
async function requestFeaturedReview(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user, actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can ask the featured organisation to review."));
  const organisation = String(form.get("organisation") ?? "").trim().slice(0, 200);
  if (!organisation) back(storyId, "?error=" + encodeURIComponent("Name the organisation that will review."));
  const state = await loadReviewState(adminClient(), storyId);
  if (state.decisions.association === "approved") back(storyId, "?error=" + encodeURIComponent("The association has already signed off. Ask for a revised version first if the featured organisation must review."));
  await adminClient().from("stories").update({ featured_org_review: true }).eq("id", storyId);
  const { token, hash } = newLinkToken();
  await adminClient().from("review_links").insert({ story_id: storyId, render_id: String(form.get("renderId")), token_hash: hash, organisation, expires_at: new Date(Date.now() + 14 * 86400_000).toISOString(), created_by: user.id });
  back(storyId, `?reviewLink=${token}`);
}

async function confirmCanva(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user, actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can confirm the social cards."));
  // Only an output that passed the automatic layout check can be confirmed.
  await adminClient().from("canva_outputs").update({ status: "ready", confirmed_by: user.id, confirmed_at: new Date().toISOString() }).eq("id", String(form.get("outputId"))).eq("story_id", storyId).eq("status", "needs-visual-review");
  back(storyId);
}

async function remakeCanva(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can remake the social cards."));
  const renderId = String(form.get("renderId"));
  if (!env.openDemo) await adminClient().from("jobs").insert({ kind: "canva", story_id: storyId, dedupe_key: `canva:${renderId}:${Date.now()}`, payload: { renderId } }); // Canva stays off in the open demo
  back(storyId);
}

async function saveImpact(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user, actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can confirm a figure."));
  const v = (k: string) => String(form.get(k) ?? "").trim();
  if (!v("value") || !v("description") || !v("sourcePeriod")) back(storyId, "?error=" + encodeURIComponent("A figure needs its value, what it measures, and its source and period."));
  await adminClient().from("stories").update({ confirmed_impact: { heading: v("heading") || undefined, value: v("value"), description: v("description"), sourcePeriod: v("sourcePeriod"), confirmedBy: user.email ?? user.id, confirmedAt: new Date().toISOString() } }).eq("id", storyId);
  const renderId = String(form.get("renderId"));
  if (!env.openDemo) await adminClient().from("jobs").insert({ kind: "canva", story_id: storyId, dedupe_key: `canva:${renderId}:${Date.now()}`, payload: { renderId } }); // Canva stays off in the open demo
  back(storyId);
}

async function loadPlan(path: string | undefined): Promise<EditorialPlan | null> {
  if (!path) return null;
  const data = await store().get(path).catch(() => null);
  return data ? (JSON.parse(new TextDecoder().decode(data)) as EditorialPlan) : null;
}

/** Turn the revision form into typed changes, check them, then queue the render. */
async function reviseVersion(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user, actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can revise the film."));
  const renderId = String(form.get("renderId"));
  const { data: render } = await adminClient().from("renders").select("report").eq("id", renderId).eq("story_id", storyId).single();
  const plan = await loadPlan((render?.report as { files?: Record<string, string> })?.files?.["editorial-plan.json"]);
  if (!plan) back(storyId, "?error=" + encodeURIComponent("This version cannot be revised: it was made before revisions were supported."));
  const ops: RevisionOp[] = [];
  const opening = String(form.get("opening") ?? "");
  for (const ex of plan!.excerpts) {
    const action = String(form.get(`action-${ex.id}`) ?? "keep");
    const text = String(form.get(`text-${ex.id}`) ?? "").replace(/\s+/g, " ").trim();
    if (action === "remove") {
      ops.push({ op: "remove-excerpt", excerptId: ex.id });
      continue;
    }
    if (text && text !== ex.transcript.replace(/\s+/g, " ").trim()) ops.push({ op: "correct-caption", excerptId: ex.id, text });
  }
  if (opening && opening !== plan!.excerpts[0]!.id) ops.push({ op: "move-to-opening", excerptId: opening });
  for (const sp of plan!.speakers ?? []) {
    const name = String(form.get(`speaker-${sp.assetId}`) ?? "").trim();
    const role = String(form.get(`role-${sp.assetId}`) ?? "").trim();
    if (name && (name !== sp.name || role !== (sp.role ?? ""))) ops.push({ op: "rename-speaker", assetId: sp.assetId, name, ...(role ? { role } : {}) });
  }
  const cta = String(form.get("ctaTitle") ?? "").trim();
  const ctaSub = String(form.get("ctaSubtitle") ?? "").trim();
  if (cta && (cta !== plan!.endCard.title || ctaSub !== (plan!.endCard.subtitle ?? ""))) ops.push({ op: "set-end-card", title: cta, ...(ctaSub ? { subtitle: ctaSub } : {}) });
  const check = applyRevision(plan!, ops);
  if (!check.ok) back(storyId, "?error=" + encodeURIComponent(check.errors.join(" ")));
  await adminClient().from("jobs").insert({ kind: "revise", story_id: storyId, dedupe_key: `revise:${renderId}:${Date.now()}`, payload: { renderId, ops, requestedBy: user.email ?? user.id } });
  await adminClient().from("stories").update({ status: "first-cut-running", next_action: "Revised version being made" }).eq("id", storyId);
  back(storyId, "?revising=1");
}

/**
 * "Replace the picture here": the editor pauses on something that must not be in the film and the
 * next version shows other footage from the same story at that moment. The sound never changes.
 * Footage laid over the interview is swapped for another clip; the interview picture itself is covered.
 */
async function replacePicture(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { user, actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can change the film."));
  const at = parseTime(form.get("at"));
  if (at == null) back(storyId, "?error=" + encodeURIComponent("Pause the film on the moment first, then press Replace the picture here."));
  const renderId = String(form.get("renderId"));
  const { data: render } = await adminClient().from("renders").select("report").eq("id", renderId).eq("story_id", storyId).single();
  const files = (render?.report as { files?: Record<string, string> })?.files ?? {};
  const plan = await loadPlan(files["editorial-plan.json"]);
  const edlBlob = files["edl.json"] ? await store().get(files["edl.json"]).catch(() => null) : null;
  if (!plan || !edlBlob) back(storyId, "?error=" + encodeURIComponent("This version was made before pictures could be replaced. Make a revised version first."));
  const edl = JSON.parse(new TextDecoder().decode(edlBlob!)) as { tracks: { video: Array<{ assetId?: string; sourceIn: number; timelineStart: number; timelineEnd: number; role: string }>; dialogue: Array<{ id: string; timelineStart: number }> } };
  const shot = edl.tracks.video.find((c) => at! >= c.timelineStart && at! < c.timelineEnd);
  let op: RevisionOp | undefined;
  if (shot?.role === "b-roll") {
    const b = plan!.broll?.find((x) => x.assetId === shot.assetId && Math.abs(x.sourceIn - shot.sourceIn) < 0.05);
    if (b) op = { op: "swap-shot", brollId: b.id };
  } else if (shot?.role === "a-roll") {
    const line = [...edl.tracks.dialogue].filter((d) => d.timelineStart <= at! && d.id.startsWith("dl-")).sort((a, b) => b.timelineStart - a.timelineStart)[0];
    if (line) op = { op: "cover-moment", excerptId: line.id.replace(/^dl-/, ""), offsetSec: Math.max(0, at! - line.timelineStart - 1), lengthSec: 3 };
  }
  if (!op) back(storyId, "?error=" + encodeURIComponent("There's no footage to replace at that moment (it's a title or the closing card)."));
  const check = applyRevision(plan!, [op!]);
  if (!check.ok) back(storyId, "?error=" + encodeURIComponent(check.errors.join(" ")));
  const why = String(form.get("body") ?? "").trim().slice(0, 2000);
  await adminClient().from("review_comments").insert({ story_id: storyId, render_id: renderId, at_sec: at, body: `Picture replaced${why ? `: ${why}` : ""}`, author_id: user.id, author_label: user.email ?? "Editor", resolved_at: new Date().toISOString() });
  await adminClient().from("jobs").insert({ kind: "revise", story_id: storyId, dedupe_key: `revise:${renderId}:picture:${Date.now()}`, payload: { renderId, ops: [op], requestedBy: user.email ?? user.id } });
  await adminClient().from("stories").update({ status: "first-cut-running", next_action: "Revised version being made" }).eq("id", storyId);
  back(storyId, "?revising=1");
}

async function saveSpeaker(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can name a speaker."));
  const name = String(form.get("name") ?? "").trim().slice(0, 40);
  const role = String(form.get("role") ?? "").trim().slice(0, 65);
  if (!name) back(storyId, "?error=" + encodeURIComponent("Give the speaker's name as they want it shown."));
  const mediaId = String(form.get("mediaId"));
  await adminClient().from("media").update({ speaker_name: name, speaker_role: role || null }).eq("id", mediaId).eq("story_id", storyId);
  const renderId = String(form.get("renderId"));
  // The film must show the agreed name: make a new version with it on screen (same footage, no re-upload).
  const { data: render } = await adminClient().from("renders").select("report").eq("id", renderId).eq("story_id", storyId).single();
  const plan = await loadPlan((render?.report as { files?: Record<string, string> })?.files?.["editorial-plan.json"]);
  const assetId = `m-${mediaId.slice(0, 8)}`;
  if (plan?.speakers?.some((sp) => sp.assetId === assetId)) {
    await adminClient().from("jobs").insert({ kind: "revise", story_id: storyId, dedupe_key: `revise:${renderId}:name:${Date.now()}`, payload: { renderId, ops: [{ op: "rename-speaker", assetId, name, ...(role ? { role } : {}) }], requestedBy: "speaker name" } });
    await adminClient().from("stories").update({ status: "first-cut-running", next_action: "Putting the speaker's name on screen" }).eq("id", storyId);
    back(storyId, "?revising=1");
  }
  if (!env.openDemo) await adminClient().from("jobs").insert({ kind: "canva", story_id: storyId, dedupe_key: `canva:${renderId}:${Date.now()}`, payload: { renderId } }); // Canva stays off in the open demo
  back(storyId);
}

const CANVA_STATUS: Record<string, string> = {
  unavailable: "Canva isn't connected yet, so no cards were made. The package uses the thumbnail and the films.",
  blocked: "Not made: something needs fixing first",
  failed: "Canva could not make the cards",
  "failed-validation": "Made, but the layout check failed",
  "needs-visual-review": "Made: check them and confirm",
  ready: "Checked and ready",
};

const PURPOSE: Record<string, string> = { opening: "Opening", context: "Context", challenge: "Challenge", evidence: "Evidence", explanation: "Explanation", outcome: "Outcome", "practical-advice": "Advice" };

const box = "border-t-2 border-ink pt-4";
/** Timecode in the style guide's mono form, hours:minutes:seconds:frames at 25 fps. */
const tc = (s: number) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.floor(s % 60), Math.floor((s % 1) * 25)].map((n) => String(n).padStart(2, "0")).join(":");
const mins = (s: number) => `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s`;
function Chip({ tone, children }: { tone: "ok" | "alert" | "you" | "wait"; children: React.ReactNode }) {
  const dot = { ok: "bg-green-500", alert: "bg-alert", you: "bg-ochre", wait: "bg-night-300" }[tone];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold" data-testid="chip">
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} />
      {children}
    </span>
  );
}

export default async function ReviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; reviewLink?: string; revising?: string }> }) {
  const { id } = await params;
  const { error, reviewLink, revising } = await searchParams;
  const { sb, user } = await requireUser();
  const actor = await actorFor(user);
  const { data: story } = await sb.from("stories").select("id, title, status, illustrative, association_id, associations(name, reviewer_emails)").eq("id", id).maybeSingle();
  if (!story) notFound();
  const assoc = story.associations as unknown as { name: string; reviewer_emails?: string[] | null };
  // Who can sign off for the association inside the app (accounts), and who RECAP would ask outside it.
  const { count: reviewerAccounts } = await adminClient().from("memberships").select("user_id", { count: "exact", head: true }).eq("association_id", story.association_id).contains("roles", ["association_reviewer"]);
  const askEmails = (assoc.reviewer_emails ?? []).filter(Boolean);
  const state = await loadReviewState(sb, id);
  if (!state.renderId)
    return (
      <main className={box}>
        <h1 className="text-2xl font-bold tracking-tight">Review</h1>
        <p className="mt-2">There's no first cut to review yet. It appears here as soon as one is made.</p>
        <Link href={`/stories/${id}`} className="mt-3 inline-block underline">Back to the story</Link>
      </main>
    );
  const { data: render } = await sb.from("renders").select("id, version, method, report, created_at").eq("id", state.renderId).single();
  const rep = render!.report as { status: string; files?: Record<string, string>; disclosure?: string; planner?: { planner: string; model?: string; editorNotes: string[]; centralQuestion: string; angle: string }; fit?: { fits: string; reason: string; checker: string; overridden?: boolean }; captions?: { language: string; translated: number; note?: string } };
  if (rep.status !== "rendered")
    return (
      <main className={box}>
        <h1 className="text-2xl font-bold tracking-tight">Review</h1>
        <p className="mt-2">The latest first cut could not be made: {(rep as { needs?: string[] }).needs?.join(" ")}</p>
        <Link href={`/stories/${id}`} className="mt-3 inline-block underline">Back to the story</Link>
      </main>
    );
  const files = rep.files ?? {};
  const urls = await signed(Object.values(files));
  const films = Object.entries(files).filter(([k]) => k.endsWith(".mp4")).sort(([a], [b]) => Number(b.startsWith("landscape")) - Number(a.startsWith("landscape"))).map(([k, p]) => ({ label: k.replace(".mp4", ""), url: urls[p]! }));
  const { data: facts } = await sb.from("verification_items").select("*").eq("render_id", render!.id).order("at_sec");
  const { data: notes } = await sb.from("review_comments").select("*").eq("render_id", render!.id).order("at_sec", { nullsFirst: true });
  const { data: decisions } = await sb.from("approvals").select("stage, decision, note, decided_by_label, created_at").eq("render_id", render!.id).order("created_at");
  const { data: pkg } = await sb.from("packages").select("storage_path, created_at").eq("render_id", render!.id).maybeSingle();
  const pkgUrl = pkg ? (await signed([pkg.storage_path], 600))[pkg.storage_path] : undefined;
  const { data: canva } = await sb.from("canva_outputs").select("*").eq("render_id", render!.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const plan = await loadPlan(files["editorial-plan.json"]);
  // Where each excerpt starts in the film, so a sentence in the transcript can jump the player there.
  const filmAt = new Map<string, number>();
  if (files["edl.json"]) {
    const edlBlob = await store().get(files["edl.json"]).catch(() => null);
    if (edlBlob) {
      const edl = JSON.parse(new TextDecoder().decode(edlBlob)) as { tracks?: { dialogue?: Array<{ id: string; timelineStart: number }> } };
      for (const d of edl.tracks?.dialogue ?? []) filmAt.set(d.id.replace(/^dl-/, ""), d.timelineStart);
    }
  }
  const { data: versions } = await sb.from("renders").select("id, version, created_at, report").eq("story_id", id).order("version", { ascending: false });
  const { data: speakers } = await sb.from("media").select("id, original_name, speaker_name, speaker_role").eq("story_id", id).eq("role", "interview").neq("status", "replaced");
  const canvaPreviews = canva ? await signed(Object.values(canva.previews as Record<string, string>)) : {};
  const stages = stagesFor(state);
  const nextStage = stages.find((s) => state.decisions[s] !== "approved");
  // Never offer a button that would only answer "you do not have permission".
  const canDecide = nextStage === "editorial" ? actor.recapEditor : nextStage === "association" ? actor.reviewerFor.includes(story.association_id) : false;
  const openFacts = (facts ?? []).filter((f) => !f.resolved_at);
  const doneFacts = (facts ?? []).filter((f) => f.resolved_at);
  const unnamed = (speakers ?? []).filter((m) => !m.speaker_name || m.speaker_name === "Speaker");
  const openNotes = (notes ?? []).filter((n) => !n.resolved_at).length;
  const canEdit = actor.recapEditor && !!plan;
  // Held attempts made no film: number versions only once there's a revision.
  const renderedVersions = (versions ?? []).filter((v) => (v.report as { status?: string }).status === "rendered");
  const renderedCount = renderedVersions.length;
  const thisNumber = renderedVersions.filter((v) => v.version <= render!.version).length;
  const versionLabel = thisNumber > 1 ? `Version ${thisNumber}` : "First cut";
  const filmSec = (rep as { renders?: Array<{ durationSec: number }> }).renders?.[0]?.durationSec ?? 0;
  const supportClips = plan ? new Set((plan.broll ?? []).map((b) => b.assetId)).size : 0;
  const statsLine = [`${versionLabel} ${mins(filmSec)}`, plan ? `${plan.excerpts.length} excerpts` : "", plan ? `${supportClips} supporting clip${supportClips === 1 ? "" : "s"}` : "", `${openNotes} open note${openNotes === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  const markers = [
    ...[...filmAt.entries()].map(([exId, at], i) => ({ at, kind: "cut" as const, label: `Excerpt ${i + 1}`, id: exId })),
    ...(notes ?? []).filter((n) => n.at_sec != null && !n.resolved_at).map((n) => ({ at: Number(n.at_sec), kind: "note" as const, label: n.body.slice(0, 60) })),
  ];

  return (
    <main className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-ink-soft" data-testid="kicker">
          <Link href={`/stories/${id}`} className="underline">Story {id.slice(0, 4).toUpperCase()}</Link> · {assoc.name} · {versionLabel}{render!.method === "canva" ? " · made with Canva" : ""}
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{story.title}</h1>
        <p className="mt-2 font-mono text-xs text-ink-soft" data-testid="stats-line">{statsLine}</p>
        <p className={`mt-2 border-l-4 p-2 text-sm ${rep.planner?.planner === "anthropic" ? "border-green-500 bg-card" : "border-ochre bg-ochre-soft"}`} data-testid="cut-method">
          {rep.planner?.planner === "anthropic"
            ? <span title={`Selected with ${rep.planner.model ?? "Claude"}`}>Story Studio chose these sentences to answer the brief. You decide what stays: read each one against the brief.</span>
            : rep.planner
              ? "For this version, sentences were chosen by simple rules that can't judge what matters. Read every one against the brief."
              : "Quotes chosen before this record was kept."}
          {rep.fit && <> {rep.fit.overridden ? "The interview didn't seem to match the brief; an editor confirmed it is the right file." : rep.fit.fits === "unknown" ? rep.fit.reason : rep.fit.fits === "partly" ? `Fit check: ${rep.fit.reason}` : ""}</>}
        </p>
        {(revising || story.status === "first-cut-running") && <p role="status" className="mt-3 border-l-4 border-green-500 bg-card p-3 text-sm">Making {renderedCount > 0 ? `version ${renderedCount + 1}` : "the first cut"} from the same footage. It usually takes about two minutes; this page updates when it is ready, and sign-off starts again for it.</p>}
        {(revising || story.status === "first-cut-running") && <AutoRefresh />}
        {error && <p role="alert" data-testid="page-error" className="mt-3 rounded bg-alert-soft p-3 text-sm text-alert">{error}</p>}
        {rep.captions?.note && <p className="mt-3 border-l-4 border-ochre bg-ochre-soft p-3 text-sm" data-testid="caption-language">{rep.captions.note}</p>}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <section aria-label="Film" className="bg-night-950 p-0">
            <ReviewPlayer films={films} poster={files["thumbnail.png"] ? urls[files["thumbnail.png"]] : undefined} action={addNote} replaceAction={canEdit ? replacePicture : undefined} hidden={{ storyId: id, renderId: render!.id }} durationSec={filmSec} markers={markers} />
          </section>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">

            <section className={box} aria-labelledby="transcript" data-testid="transcript">
              <h2 id="transcript" className="text-xs font-semibold uppercase tracking-[0.12em]">Running order</h2>
              {!plan && <p className="mt-2 text-sm text-ink-soft">This version was made before the transcript view existed.</p>}
              {plan && (
                <form action={reviseVersion} className="mt-2 space-y-3 text-sm" data-testid="revise-section">
                  <input type="hidden" name="storyId" value={id} />
                  <input type="hidden" name="renderId" value={render!.id} />
                  {canEdit && <p className="text-ink-soft">Click a time to play that sentence. Fix a caption, cut a sentence or pick a different opening, then make a revised version. Captions must match what is said.</p>}
                  <ol className="border-b border-line">
                    {plan.excerpts.map((ex, i) => (
                      <li key={ex.id} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 border-t border-line py-3" data-testid="excerpt">
                        <span className="font-mono text-sm font-semibold text-ink-soft">{String(i + 1).padStart(2, "0")}</span>
                        <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                          {filmAt.has(ex.id) && <SeekButton at={filmAt.get(ex.id)!}>{tc(filmAt.get(ex.id)!)}</SeekButton>}
                          <span className="font-mono">{tc(ex.sourceOut - ex.sourceIn)}</span>
                          <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.08em] text-ink"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-night-700" />{PURPOSE[ex.purpose] ?? ex.purpose}</span>
                          {canEdit && <label className="flex items-center gap-1"><input type="radio" name="opening" value={ex.id} defaultChecked={i === 0} /> Opening</label>}
                          {canEdit && <label className="flex items-center gap-1"><input type="checkbox" name={`action-${ex.id}`} value="remove" /> Cut</label>}
                        </div>
                        {canEdit ? (
                          <>
                            <label className="sr-only" htmlFor={`text-${ex.id}`}>Caption for sentence {i + 1}</label>
                            <textarea id={`text-${ex.id}`} name={`text-${ex.id}`} defaultValue={ex.transcript} rows={2} className="mt-1 w-full rounded border border-line px-2 py-1" />
                          </>
                        ) : (
                          <p className="mt-1">{ex.transcript}</p>
                        )}
                        </div>
                      </li>
                    ))}
                  </ol>
                  {canEdit && (
                    <details className="rounded border border-line p-2">
                      <summary className="cursor-pointer">Names on screen and the closing card</summary>
                      <div className="mt-2 space-y-2">
                        {(plan.speakers ?? []).map((sp) => (
                          <div key={sp.assetId} className="grid gap-2 sm:grid-cols-2">
                            <label>Speaker name<input name={`speaker-${sp.assetId}`} defaultValue={sp.name} maxLength={60} className="mt-1 w-full rounded border border-line px-2 py-1" /></label>
                            <label>Role<input name={`role-${sp.assetId}`} defaultValue={sp.role ?? ""} maxLength={80} className="mt-1 w-full rounded border border-line px-2 py-1" /></label>
                          </div>
                        ))}
                        <label className="block">Closing line<input name="ctaTitle" defaultValue={plan.endCard.title} maxLength={80} className="mt-1 w-full rounded border border-line px-2 py-1" /></label>
                        <label className="block">Second line<input name="ctaSubtitle" defaultValue={plan.endCard.subtitle ?? ""} maxLength={120} className="mt-1 w-full rounded border border-line px-2 py-1" /></label>
                      </div>
                    </details>
                  )}
                  {canEdit && <button className="rounded-full bg-night-900 px-3 py-1.5 text-white">Make the next version</button>}
                </form>
              )}
            </section>
            <section aria-labelledby="notes" data-testid="notes">
              <h2 id="notes" className="text-xs font-semibold uppercase tracking-[0.12em]">Notes on this cut</h2>
              {!notes?.length && <p className="mt-1 text-sm text-ink-soft">No notes yet. Pause the film and add one under it.</p>}
              <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
                {(notes ?? []).map((n) => (
                  <li key={n.id} className="flex items-start gap-3 py-2">
                    <span className="w-16 shrink-0">{n.at_sec != null ? <SeekButton at={Number(n.at_sec)}>{tc(Number(n.at_sec))}</SeekButton> : <span className="text-xs text-ink-soft">general</span>}</span>
                    <span className={n.resolved_at ? "flex-1 text-ink-soft line-through" : "flex-1"}>{n.body} <span className="text-xs text-ink-soft">· {n.author_label}</span></span>
                    {!n.resolved_at && (
                      <form action={resolveNote}>
                        <input type="hidden" name="storyId" value={id} />
                        <input type="hidden" name="commentId" value={n.id} />
                        <button className="text-xs underline">Done</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <details className={box} data-testid="more">
            <summary className="cursor-pointer font-medium">More: social cards, checked facts, what the cut aims for, versions</summary>

            <section aria-labelledby="canva" data-testid="canva-section" className="mt-6 text-sm">
              <h2 id="canva" className="font-bold tracking-tight text-lg">Social cards</h2>
              {!canva ? (
                <p className="mt-1 text-ink-soft">Being prepared after the first cut.</p>
              ) : (
                <div className="mt-1 space-y-3">
                  <p data-testid="canva-status"><span className={canva.status === "ready" ? "text-ok" : canva.status === "needs-visual-review" || canva.status === "unavailable" ? "" : "text-alert"}>{CANVA_STATUS[canva.status] ?? canva.status}</span>{canva.reused_from && <span className="text-ink-soft"> (unchanged since the last version)</span>}</p>
                  {canva.status !== "unavailable" && (
                    <>
                      {(canva.problems as string[]).length > 0 && <ul className="list-disc pl-5 text-alert">{(canva.problems as string[]).map((p) => <li key={p}>{p}</li>)}</ul>}
                      {(canva.warnings as string[]).length > 0 && <ul className="list-disc pl-5 text-ink-soft">{(canva.warnings as string[]).map((p) => <li key={p}>{p}</li>)}</ul>}
                      {(canva.omitted as Array<{ page: number; role: string; reason: string }>).map((o) => <p key={o.page} className="text-ink-soft">Left out: {o.role.split(":")[0]}. {o.reason}</p>)}
                      {Object.keys(canva.previews as object).length > 0 && (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {Object.entries(canva.previews as Record<string, string>).map(([page, path]) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={page} src={canvaPreviews[path]} alt={`Social card ${page} preview`} className="w-full rounded border border-line" />
                          ))}
                        </div>
                      )}
                      {canva.edit_url && <p><a href={canva.edit_url} target="_blank" rel="noreferrer" className="underline">Edit in Canva</a> <span className="text-ink-soft">(a copy for this version; the association's template is not changed)</span></p>}
                      {actor.recapEditor && (
                        <div className="flex flex-wrap gap-2">
                          {canva.status === "needs-visual-review" && (
                            <form action={confirmCanva}>
                              <input type="hidden" name="storyId" value={id} />
                              <input type="hidden" name="outputId" value={canva.id} />
                              <button className="rounded-full bg-night-900 px-3 py-1.5 text-white">I have checked the cards: text, crops and quote are right</button>
                            </form>
                          )}
                          <form action={remakeCanva}>
                            <input type="hidden" name="storyId" value={id} />
                            <input type="hidden" name="renderId" value={render!.id} />
                            <button className="rounded-full border border-ink px-3 py-1.5">Make the cards again</button>
                          </form>
                        </div>
                      )}
                    </>
                  )}
                  {actor.recapEditor && (
                    <details className="rounded border border-line p-3">
                      <summary className="cursor-pointer">Add a confirmed figure for the impact card</summary>
                      <p className="mt-2 text-ink-soft">Only a figure someone has checked, with its source and period. Leave this empty and the impact card is left out.</p>
                      <form action={saveImpact} className="mt-2 grid gap-2 sm:grid-cols-2">
                        <input type="hidden" name="storyId" value={id} />
                        <input type="hidden" name="renderId" value={render!.id} />
                        <input name="heading" maxLength={30} placeholder="Heading, e.g. Verified outcome" aria-label="Heading" className="rounded border border-line px-2 py-1" />
                        <input name="value" required maxLength={8} placeholder="Figure, e.g. 40%" aria-label="Figure" className="rounded border border-line px-2 py-1" />
                        <input name="description" required maxLength={26} placeholder="What it measures" aria-label="What it measures" className="rounded border border-line px-2 py-1" />
                        <input name="sourcePeriod" required maxLength={60} placeholder="Source and period" aria-label="Source and period" className="rounded border border-line px-2 py-1" />
                        <button className="rounded-full border border-ink px-3 py-1.5 sm:col-span-2">Save and remake the cards</button>
                      </form>
                    </details>
                  )}
                </div>
              )}
            </section>

            {doneFacts.length > 0 && (
              <section className="mt-6 text-sm">
                <h2 className="font-bold tracking-tight text-lg">Facts already checked</h2>
                <ul className="mt-1 space-y-1">{doneFacts.map((f) => <li key={f.id}>“…{f.quote}…” <span className="text-ok">✓ {f.resolution}</span></li>)}</ul>
              </section>
            )}

            {rep.planner && (
              <section className="mt-6 text-sm">
                <h2 className="font-bold tracking-tight text-lg">What this cut is aiming for</h2>
                <p className="mt-1"><span className="text-ink-soft">Question:</span> {rep.planner.centralQuestion}</p>
                <p><span className="text-ink-soft">Angle:</span> {rep.planner.angle}</p>
                {rep.planner.editorNotes.length > 0 && <ul className="mt-2 list-disc pl-5 text-ink-soft">{rep.planner.editorNotes.map((n) => <li key={n}>{n}</li>)}</ul>}
              </section>
            )}

            <section aria-labelledby="versions" className="mt-6 text-sm">
              <h2 id="versions" className="font-bold tracking-tight text-lg">Versions</h2>
              <ol className="mt-1 space-y-2">
                {(versions ?? []).map((v) => {
                  const rv = (v.report as { revision?: { fromVersion: number; changes: string[]; requestedBy: string } }).revision;
                  return (
                    <li key={v.id} className={v.id === render!.id ? "font-medium" : "text-ink-soft"}>
                      Version {v.version} · {new Date(v.created_at).toLocaleString("en-AU")}
                      {rv ? <ul className="ml-4 list-disc text-xs font-normal">{rv.changes.map((c) => <li key={c}>{c}</li>)}<li>from version {rv.fromVersion}, by {rv.requestedBy}</li></ul> : <span className="text-xs font-normal"> · first cut</span>}
                    </li>
                  );
                })}
              </ol>
            </section>
          </details>
        </div>

        <aside className="space-y-4">
          {openFacts.length > 0 && (
            <section className={`${box} border-ochre`} aria-labelledby="facts">
              <h2 id="facts" className="font-medium">Check before sign-off</h2>
              <p className="mt-1 text-xs text-ink-soft">Figures in the film that differ from the brief or go beyond it.</p>
              <ul className="mt-3 space-y-4">
                {openFacts.map((f) => (
                  <li key={f.id} className="text-sm">
                    <p className="font-medium">{f.kind === "contradiction" ? "Differs from the brief" : "Not in the brief"}</p>
                    <p className="mt-1">{f.message}</p>
                    <p className="mt-1 text-ink-soft">Said: “…{f.quote}…”</p>
                    {f.brief_statement && <p className="text-ink-soft">Brief: “{f.brief_statement}”</p>}
                    {actor.recapEditor && (
                      <form action={resolveFact} className="mt-2 space-y-1">
                        <input type="hidden" name="storyId" value={id} />
                        <input type="hidden" name="itemId" value={f.id} />
                        <input name="resolution" required minLength={10} aria-label="How was this checked?" placeholder="How was it checked? e.g. 'Speaker confirmed 20% by email'" className="w-full rounded border border-line px-2 py-1" />
                        <button className="rounded-full border border-ink px-2 py-1">Confirm</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {actor.recapEditor && unnamed.length > 0 && (
            <section className={`${box} border-ochre`} aria-labelledby="names">
              <h2 id="names" className="font-medium">Name every speaker</h2>
              <p className="mt-1 text-xs text-ink-soft">Use the name and role the speaker agreed to.</p>
              {unnamed.map((m) => (
                <form key={m.id} action={saveSpeaker} className="mt-3 space-y-1 text-sm">
                  <input type="hidden" name="storyId" value={id} />
                  <input type="hidden" name="renderId" value={render!.id} />
                  <input type="hidden" name="mediaId" value={m.id} />
                  <input name="name" required maxLength={40} placeholder="Name, as they agreed" aria-label={`Speaker name for ${m.original_name}`} className="w-full rounded border border-line px-2 py-1" />
                  <input name="role" maxLength={65} defaultValue={m.speaker_role ?? ""} placeholder="Role and organisation" aria-label={`Speaker role for ${m.original_name}`} className="w-full rounded border border-line px-2 py-1" />
                  <button className="rounded-full border border-ink px-3 py-1">Save</button>
                </form>
              ))}
            </section>
          )}

          <section className={box} data-testid="sign-off">
            <h2 className="text-xs font-semibold uppercase tracking-[0.12em]">Sign-off</h2>
            <ol className="mt-3 space-y-2 text-sm">
              {stages.map((s) => (
                <li key={s} className="flex items-center justify-between gap-2 border-t border-line pt-2">
                  <span>{STAGE_LABEL[s]}</span>
                  <Chip tone={state.decisions[s] === "approved" ? "ok" : state.decisions[s] ? "alert" : s === nextStage ? (canDecide || (s === "association" && actor.recapEditor) ? "you" : "wait") : "wait"}>
                    {state.decisions[s] === "approved" ? "Cleared" : state.decisions[s] ? "Changes asked" : s === nextStage ? (canDecide ? "Needs you" : `Waiting on ${s === "association" ? assoc.name : "them"}`) : "Not yet"}
                  </Chip>
                </li>
              ))}
            </ol>
            {nextStage === "editorial" && actor.recapEditor && !reviewerAccounts && (
              <p className="mt-3 border-l-4 border-ochre bg-ochre-soft p-2 text-xs" data-testid="no-reviewer-warning">
                Nobody at {assoc.name} has a Story Studio account. After you approve, ask them yourself (email or WhatsApp) and record their answer here.
              </p>
            )}
            {nextStage === "association" && !canDecide && actor.recapEditor && (
              <div className="mt-4 space-y-2 text-sm" data-testid="record-signoff">
                <p>
                  {reviewerAccounts
                    ? `Waiting for ${assoc.name}'s reviewer to sign off in Story Studio. If they answered by email or WhatsApp instead, record it here.`
                    : `Nobody at ${assoc.name} has a Story Studio account, so ask them directly and record their answer here.`}
                </p>
                {askEmails.length > 0 && (
                  <p className="text-xs">
                    <a className="underline" href={`mailto:${askEmails.join(",")}?subject=${encodeURIComponent(`Sign-off needed: ${story.title}`)}&body=${encodeURIComponent(`Hello,\n\nThe film "${story.title}" (version ${render!.version}) is ready for your sign-off. Please reply to say it is approved, or what should change.\n\nThank you`)}`}>Email {askEmails.join(", ")}</a> (opens your email app; nothing is sent from Story Studio)
                  </p>
                )}
                <form action={recordOnBehalf} className="space-y-2">
                  <input type="hidden" name="storyId" value={id} />
                  <input type="hidden" name="renderId" value={render!.id} />
                  <input type="hidden" name="associationId" value={story.association_id} />
                  <div className="grid grid-cols-2 gap-2">
                    <input name="name" required maxLength={80} placeholder="Their name" aria-label="Name of the person who signed off" className="rounded border border-line px-2 py-1" />
                    <input name="role" maxLength={80} placeholder="Their role" aria-label="Their role" className="rounded border border-line px-2 py-1" />
                  </div>
                  <label className="block text-xs text-ink-soft">How they told you
                    <select name="via" required defaultValue="email" className="mt-0.5 block w-full rounded border border-line px-2 py-1 text-sm text-ink">
                      <option value="email">Email</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="phone">Phone</option>
                      <option value="in-person">In person</option>
                    </select>
                  </label>
                  <label className="block text-xs text-ink-soft">What they said
                    <textarea name="said" required minLength={5} rows={2} placeholder="Paste their reply, or summarise it" className="mt-0.5 block w-full rounded border border-line px-2 py-1 text-sm text-ink" />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button name="decision" value="approved" className="rounded-full bg-green-500 px-4 py-1.5 text-sm font-semibold text-ink">Record their approval</button>
                    <button name="decision" value="changes-requested" className="rounded-full border border-ink px-3 py-1.5 text-sm">Record changes they asked for</button>
                  </div>
                  <p className="text-xs text-ink-soft">The sign-off record shows it was recorded by you on their behalf.</p>
                </form>
              </div>
            )}
            {nextStage === "association" && !canDecide && !actor.recapEditor && <p className="mt-4 text-sm text-ink-soft">Waiting for {assoc.name}&apos;s sign-off.</p>}
            {nextStage && nextStage !== "featured-org" && canDecide && (
              <form action={decide} className="mt-4 space-y-2">
                <input type="hidden" name="storyId" value={id} />
                <input type="hidden" name="renderId" value={render!.id} />
                <input type="hidden" name="stage" value={nextStage} />
                <label className="sr-only" htmlFor="decision-note">Note</label>
                <textarea id="decision-note" name="note" rows={2} placeholder="Note (needed when asking for changes)" className="w-full rounded border border-line px-2 py-1 text-sm" />
                <div className="flex flex-wrap gap-2">
                  <button name="decision" value="approved" className="rounded-full bg-green-500 px-5 py-2.5 text-sm font-semibold text-ink hover:bg-green-600">Approve ({STAGE_LABEL[nextStage]})</button>
                  <button name="decision" value="changes-requested" className="rounded-full border border-ink px-3 py-1.5 text-sm">Request changes</button>
                </div>
                {nextStage === "editorial" && (state.openVerification > 0 || (state.unnamedSpeakers ?? 0) > 0) && (
                  <p className="text-xs text-alert">Before approving: {[state.openVerification > 0 ? `check ${state.openVerification} figure(s)` : "", (state.unnamedSpeakers ?? 0) > 0 ? `name ${state.unnamedSpeakers} speaker(s)` : ""].filter(Boolean).join(" and ")}.</p>
                )}
              </form>
            )}
            {nextStage === "featured-org" && <p className="mt-4 text-sm text-ink-soft">Waiting for the featured organisation to answer through their review link.</p>}
            {!nextStage && <p className="mt-4 text-sm text-ok">Signed off.</p>}
            {actor.recapEditor && !state.featuredOrgReview && state.decisions.association !== "approved" && (
              <details className="mt-4 text-sm" data-testid="featured-review">
                <summary className="cursor-pointer text-ink-soft">Also ask the featured organisation to review</summary>
                <p className="mt-2 text-ink-soft">Optional. They agreed to take part when filming; use this only if they asked to see the film first. No account needed.</p>
                <form action={requestFeaturedReview} className="mt-2 space-y-2">
                  <input type="hidden" name="storyId" value={id} />
                  <input type="hidden" name="renderId" value={render!.id} />
                  <input name="organisation" required placeholder="Organisation name" aria-label="Organisation name" className="w-full rounded border border-line px-2 py-1" />
                  <button className="rounded-full border border-ink px-3 py-1.5">Create review link</button>
                </form>
              </details>
            )}
            {actor.recapEditor && state.featuredOrgReview && nextStage === "featured-org" && !reviewLink && (
              <form action={createReviewLink} className="mt-3 flex gap-2 text-sm">
                <input type="hidden" name="storyId" value={id} />
                <input type="hidden" name="renderId" value={render!.id} />
                <input name="organisation" required placeholder="Organisation name" aria-label="Organisation name" className="min-w-0 flex-1 rounded border border-line px-2 py-1" />
                <button className="rounded-full border border-ink px-2 py-1">New link</button>
              </form>
            )}
            {reviewLink && (
              <div className="mt-3 rounded bg-ok-soft p-3 text-sm">
                <p className="font-medium">Copy this link now. It is shown only once and expires in 14 days.</p>
                <input readOnly aria-label="Review link" value={`${env.appUrl}/r/${reviewLink}`} className="mt-2 w-full rounded border border-line bg-card px-2 py-1 font-mono text-xs" />
              </div>
            )}
            {(decisions ?? []).length > 0 && (
              <ul className="mt-4 space-y-1 text-xs text-ink-soft">
                {(decisions ?? []).map((d, i) => (
                  <li key={i}>{new Date(d.created_at).toLocaleString("en-AU")}: {STAGE_LABEL[d.stage as Stage]} {d.decision === "approved" ? "approved" : "asked for changes"} ({d.decided_by_label}){d.note ? `: ${d.note}` : ""}</li>
                ))}
              </ul>
            )}
          </section>

          <section className={box}>
            <h2 className="font-medium">Package</h2>
            {pkgUrl ? (
              <p className="mt-2 text-sm"><a href={pkgUrl} className="underline">Download the package</a>: films, subtitles, thumbnail, social cards, story sheet and the sign-off record. Nothing is posted automatically.</p>
            ) : (
              <p className="mt-2 text-sm text-ink-soft">Made automatically after the last sign-off.</p>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
