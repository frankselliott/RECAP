import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ORGANISATIONS, SHOT_LIBRARY, type Brief, type ShotTypeId } from "@studio/core";
import { env } from "@/lib/env";
import { assessReadiness, enqueueFirstCut } from "@studio/core";
import { actorFor } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";
import { newLinkToken } from "@/lib/tokens";
import QRCode from "qrcode";
import { BriefSchema, StoryRequestSchema, voiceoverScript } from "@studio/core";
import { BriefEditor } from "@/components/brief-editor";
import { SendPanel } from "@/components/send-panel";
import { StageHeader, nextStep, stageIndex } from "@/components/story-stage";
import { AutoRefresh } from "@/components/auto-refresh";
import { SubmitButton } from "@/components/submit-button";
import { briefGenerator } from "@/lib/briefgen";

type Sb = Awaited<ReturnType<typeof requireUser>>["sb"];
/** Approving fixes the brief as the plan: its shots become the checklist uploads are matched to. Nothing is sent. */
async function approveLatestBrief(sb: Sb, userId: string, storyId: string, nextAction: string) {
  const { data: b } = await sb.from("briefs").select("id, story_id, content, approved_at").eq("story_id", storyId).order("version", { ascending: false }).limit(1).single();
  if (!b || b.approved_at) return;
  const brief = b.content as Brief;
  await sb.from("briefs").update({ approved_by: userId, approved_at: new Date().toISOString() }).eq("id", b.id);
  await sb.from("shot_requirements").insert(
    brief.shots.map((s, i) => ({ story_id: b.story_id, brief_id: b.id, key: s.id, shot_type: s.shotType, status: s.status, what_to_film: s.whatToFilm, editorial_purpose: s.editorialPurpose, supports_question_ids: s.supportsQuestionIds, position: i })),
  );
  await sb.from("stories").update({ status: "brief-approved", next_action: nextAction, updated_at: new Date().toISOString() }).eq("id", b.story_id);
}

async function approveBrief(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const briefId = String(form.get("briefId"));
  const { data: b } = await sb.from("briefs").select("story_id, approved_at").eq("id", briefId).single();
  if (!b || b.approved_at) redirect(`/stories/${b?.story_id ?? ""}`);
  const { data: st } = await sb.from("stories").select("capture_method").eq("id", b.story_id).single();
  await approveLatestBrief(sb, user.id, b.story_id, st?.capture_method === "existing-material" ? "Upload your footage" : "Get the footage: send the link, or upload it yourself");
  redirect(`/stories/${b.story_id}`);
}

/** After a failure (e.g. a transcription provider outage), run the same first cut again. No new uploads. */
/** Saves the editor's changes as a new, unapproved version. */
async function saveBrief(form: FormData) {
  "use server";
  const { sb } = await requireUser();
  const storyId = String(form.get("storyId"));
  const { data: cur } = await sb.from("briefs").select("version, content, approved_at, generator, model").eq("story_id", storyId).order("version", { ascending: false }).limit(1).single();
  if (!cur || cur.approved_at) redirect(`/stories/${storyId}`);
  let parsed;
  try {
    parsed = BriefSchema.safeParse({ ...(cur.content as Brief), ...JSON.parse(String(form.get("content"))) });
  } catch {
    redirect(`/stories/${storyId}?error=brief`);
  }
  if (!parsed?.success) redirect(`/stories/${storyId}?error=brief`);
  const content = parsed.data;
  content.interviewQuestions = content.interviewQuestions.filter((q) => q.question.trim());
  content.shots = content.shots.filter((s) => s.whatToFilm.trim());
  const ids = new Set(content.interviewQuestions.map((q) => q.id));
  for (const s of content.shots) s.supportsQuestionIds = s.supportsQuestionIds.filter((q) => ids.has(q));
  if (!content.shots.some((s) => s.shotType === "medium-interview" && s.status === "essential")) redirect(`/stories/${storyId}?error=interview`);
  await sb.from("briefs").insert({ story_id: storyId, version: cur.version + 1, content, generator: "edited", model: cur.model });
  redirect(`/stories/${storyId}?saved=brief`);
}

/** Asks the brief generator for a new draft, optionally with the editor's note. */
async function redraftBrief(form: FormData) {
  "use server";
  const { sb } = await requireUser();
  const storyId = String(form.get("storyId"));
  const { data: story } = await sb.from("stories").select("request").eq("id", storyId).single();
  const { data: cur } = await sb.from("briefs").select("version, approved_at").eq("story_id", storyId).order("version", { ascending: false }).limit(1).single();
  if (!story || !cur || cur.approved_at) redirect(`/stories/${storyId}`);
  const note = String(form.get("note") ?? "").trim().slice(0, 1000);
  const req = StoryRequestSchema.safeParse({ ...(story.request as object), ...(note ? { redraftNote: note } : {}) });
  if (!req.success) redirect(`/stories/${storyId}?error=redraft`);
  try {
    const { brief, generator, model } = await briefGenerator().generate(req.data);
    await sb.from("briefs").insert({ story_id: storyId, version: cur.version + 1, content: brief, generator, model });
  } catch {
    redirect(`/stories/${storyId}?error=redraft`);
  }
  redirect(`/stories/${storyId}?saved=redraft`);
}

async function retryFirstCut(form: FormData) {
  "use server";
  const { sb } = await requireUser();
  const storyId = String(form.get("storyId"));
  // Row-level security: only someone who can see this story gets past this read.
  const { data: st } = await sb.from("stories").select("id, status").eq("id", storyId).maybeSingle();
  if (!st || st.status !== "failed") redirect(`/stories/${storyId}`);
  const admin = adminClient();
  const { data: job } = await admin.from("jobs").select("id").eq("story_id", storyId).eq("kind", "first-cut").eq("status", "failed").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!job) redirect(`/stories/${storyId}?error=retry`);
  await admin.from("jobs").update({ status: "queued", attempts: 0, run_after: new Date().toISOString(), last_error: null, locked_at: null }).eq("id", job.id);
  await admin.from("stories").update({ status: "first-cut-running", next_action: "Trying the first cut again", updated_at: new Date().toISOString() }).eq("id", storyId);
  redirect(`/stories/${storyId}`);
}

/** The editor has watched the interview and says it is the right file: cut it despite the fit warning. */
async function cutAnyway(form: FormData) {
  "use server";
  const { sb } = await requireUser();
  const storyId = String(form.get("storyId"));
  const { data: st } = await sb.from("stories").select("id, status").eq("id", storyId).maybeSingle();
  if (!st || st.status !== "needs-material") redirect(`/stories/${storyId}`);
  const actor = await actorFor((await requireUser()).user);
  if (!actor.recapEditor) redirect(`/stories/${storyId}`);
  const admin = adminClient();
  const { data: last } = await admin.from("renders").select("report").eq("story_id", storyId).order("version", { ascending: false }).limit(1).maybeSingle();
  const mediaVersion = (last?.report as { mediaVersion?: string } | null)?.mediaVersion;
  if (!mediaVersion) redirect(`/stories/${storyId}`);
  await admin.from("jobs").insert({ kind: "first-cut", story_id: storyId, dedupe_key: `first-cut:${storyId}:${mediaVersion}:fit-override:${Date.now()}`, payload: { mediaVersion, allowMismatch: true } });
  await admin.from("stories").update({ status: "first-cut-running", next_action: "First cut in production (the editor confirmed the interview)", updated_at: new Date().toISOString() }).eq("id", storyId);
  redirect(`/stories/${storyId}`);
}

async function createLink(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const storyId = String(form.get("storyId"));
  const { token, hash } = newLinkToken();
  const expires = new Date(Date.now() + env.linkTtlDays * 86400_000).toISOString();
  const { error } = await sb.from("contributor_links").insert({ story_id: storyId, token_hash: hash, label: String(form.get("label") || "Contributor"), expires_at: expires, created_by: user.id });
  if (error) redirect(`/stories/${storyId}?error=link`);
  await sb.from("stories").update({ status: "capturing", next_action: "Waiting for footage", updated_at: new Date().toISOString() }).eq("id", storyId);
  // The secret is shown once on the next page and never stored (only its hash is).
  redirect(`/stories/${storyId}?newLink=${token}&label=${encodeURIComponent(String(form.get("label") || "").slice(0, 60))}`);
}

/** An editor with the footage in hand: a short-lived upload link for themselves, opened straight away. */
async function uploadYourself(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const storyId = String(form.get("storyId"));
  // Uploading straight away needs no send step: a draft brief is approved as the plan first.
  await approveLatestBrief(sb, user.id, storyId, "Upload your footage");
  const { token, hash } = newLinkToken();
  const expires = new Date(Date.now() + 86400_000).toISOString();
  const { error } = await sb.from("contributor_links").insert({ story_id: storyId, token_hash: hash, label: "Editor upload", expires_at: expires, created_by: user.id });
  if (error) redirect(`/stories/${storyId}?error=link`);
  await sb.from("stories").update({ status: "capturing", next_action: "Waiting for footage", updated_at: new Date().toISOString() }).eq("id", storyId);
  redirect(`/c/${token}`);
}

async function revokeLink(form: FormData) {
  "use server";
  const { sb } = await requireUser();
  const id = String(form.get("linkId"));
  const { data } = await sb.from("contributor_links").update({ revoked_at: new Date().toISOString() }).eq("id", id).select("story_id").single();
  redirect(`/stories/${data?.story_id}`);
}

async function waiveShot(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const reason = String(form.get("reason") ?? "").trim();
  const id = String(form.get("requirementId"));
  const { data } = await sb.from("shot_requirements").update({ waived_by: user.id, waived_reason: reason || "Waived by editor" }).eq("id", id).select("story_id").single();
  redirect(`/stories/${data?.story_id}`);
}

async function startFirstCut(form: FormData) {
  "use server";
  const { sb } = await requireUser();
  const storyId = String(form.get("storyId"));
  const r = await assessReadiness(sb, storyId); // RLS-scoped read proves access
  if (!r.technicallyComplete) redirect(`/stories/${storyId}?error=missing`);
  await enqueueFirstCut(adminClient(), storyId, r.mediaVersion);
  redirect(`/stories/${storyId}`);
}

async function saveTracking(form: FormData) {
  "use server";
  const { sb } = await requireUser();
  const storyId = String(form.get("storyId"));
  const num = (k: string) => {
    const v = String(form.get(k) ?? "").trim();
    return v === "" ? null : Math.max(0, Number(v));
  };
  const currency = String(form.get("currency") ?? "").trim().toUpperCase();
  const { error } = await sb
    .from("stories")
    .update({ ...(/^[A-Z]{3}$/.test(currency) ? { currency } : {}), budget_agreed: num("budget_agreed"), contractor_committed: num("contractor_committed"), spend_actual: num("spend_actual"), processing_spend: num("processing_spend"), contributor_hours: num("contributor_hours"), editorial_hours: num("editorial_hours"), published_on: String(form.get("published_on") || "") || null })
    .eq("id", storyId);
  redirect(`/stories/${storyId}${error ? "?error=tracking" : ""}`);
}

async function addOutcome(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const storyId = String(form.get("storyId"));
  const note = String(form.get("note") ?? "").trim().slice(0, 1000);
  const { error } = await sb.from("story_outcomes").insert({ story_id: storyId, kind: String(form.get("kind")), count: Math.max(1, Number(form.get("count") || 1)), note, reported_by: String(form.get("reported_by") ?? "").trim() || user.email || "Unknown", created_by: user.id });
  redirect(`/stories/${storyId}${error ? "?error=outcome" : ""}`);
}

const OUTCOME_LABEL: Record<string, string> = { "membership-enquiry": "Membership enquiry", "policy-engagement": "Policy engagement", "business-conversation": "Business conversation", "media-pickup": "Media pick-up", other: "Other" };



const RESULT_FIELDS = [
  ["budget_agreed", "Budget", "money", "What the association agreed to spend on this story.", "number"],
  ["spend_actual", "Actual spend", "money", "Money actually paid out, including any film crew.", "number"],
  ["published_on", "Published on", "", "The date the story first went out.", "date"],
] as const;
const MORE_FIELDS = [
  ["contractor_committed", "Contractor commitments", "money", "Fees promised to a film crew or freelancer, paid or not.", "number"],
  ["processing_spend", "Processing spend", "money", "Transcription, AI and hosting costs for this story.", "number"],
  ["contributor_hours", "Local contributor hours", "hours", "Time the association's people spent filming and reviewing.", "number"],
  ["editorial_hours", "Central editorial hours", "hours", "Time RECAP editors spent on the brief, review and package.", "number"],
] as const;

const MESSAGES: Record<string, string> = {
  "music-link": "That music link can't be used. Paste a full https:// link to the audio file.",
  "music-rights": "Tick the box to confirm you have the right to use the music.",
  brief: "Those changes couldn't be saved. Check that no field is empty and try again.",
  interview: "The interview must stay as an essential shot.",
  redraft: "A new draft couldn't be made just now. Edit this one, or try again later.",
  link: "The link couldn't be created. Try again.",
  missing: "Essential shots are still missing.",
  tracking: "Those results couldn't be saved.",
  outcome: "That outcome couldn't be saved.",
  retry: "There was nothing to retry.",
};

const box = "border-t-2 border-ink pt-4";
const fold = "border-t border-line";

/** A link to music the team may use. The worker fetches it for the cut (https, audio only, size-capped). */
async function setMusicLink(form: FormData) {
  "use server";
  const { sb } = await requireUser();
  const storyId = String(form.get("storyId"));
  const raw = String(form.get("musicUrl") ?? "").trim();
  if (form.get("clear")) {
    await sb.from("stories").update({ music_url: null, music_rights: null, updated_at: new Date().toISOString() }).eq("id", storyId);
    redirect(`/stories/${storyId}?saved=music#sound`);
  }
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    url = null;
  }
  if (!url || url.protocol !== "https:" || raw.length > 1000) redirect(`/stories/${storyId}?error=music-link#sound`);
  if (!form.get("rights")) redirect(`/stories/${storyId}?error=music-rights#sound`);
  const { error } = await sb.from("stories").update({ music_url: url.toString(), music_rights: `Confirmed by the editor on ${new Date().toISOString().slice(0, 10)}`, updated_at: new Date().toISOString() }).eq("id", storyId);
  if (error) redirect(`/stories/${storyId}?error=music-link#sound`);
  redirect(`/stories/${storyId}?saved=music#sound`);
}

export default async function StoryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ newLink?: string; label?: string; error?: string; saved?: string }> }) {
  const { id } = await params;
  const { newLink, label, error, saved } = await searchParams;
  const { sb } = await requireUser();
  const { data: story } = await sb.from("stories").select("*, associations(name)").eq("id", id).maybeSingle();
  if (!story) notFound();
  const { data: briefRow } = await sb.from("briefs").select("*").eq("story_id", id).order("version", { ascending: false }).limit(1).single();
  const brief = briefRow!.content as Brief;
  const approved = !!briefRow!.approved_at;
  const { data: links } = await sb.from("contributor_links").select("id, label, expires_at, revoked_at, submitted_at").eq("story_id", id).order("created_at");
  const { data: media } = await sb.from("media").select("id, original_name, role, status, check_report, classification, size_bytes, description").eq("story_id", id).neq("status", "replaced").order("created_at");
  const { data: renders } = await sb.from("renders").select("id, version, method, report, created_at").eq("story_id", id).order("version", { ascending: false });
  const readiness = approved ? await assessReadiness(sb, id) : null;
  const latestRendered = (renders ?? []).some((r) => (r.report as { status?: string }).status === "rendered");
  const lastFit = (renders?.[0]?.report as { fit?: { fits: string; reason: string; overridden?: boolean } } | undefined)?.fit;
  const fitHold = lastFit && lastFit.fits === "no" && !lastFit.overridden ? lastFit : null;
  const { data: outcomes } = await sb.from("story_outcomes").select("id, kind, count, note, reported_by, reported_on").eq("story_id", id).order("reported_on", { ascending: false });
  const assocName = (story.associations as { name: string }).name;
  const stage = stageIndex(story.status);
  const shotTitle = (t: string) => SHOT_LIBRARY[t as ShotTypeId]?.title ?? t;
  const missing = readiness?.missingEssential.map((r) => shotTitle(r.shotType)) ?? [];
  const step = nextStep({ id, status: story.status, nextAction: story.next_action, hasCut: latestRendered, missing, held: !!fitHold, ownFootage: story.capture_method === "existing-material" });
  const editorDraft = !approved;
  const hasOwnFootage = story.capture_method === "existing-material";
  const req = story.request as { organisation?: string; country?: string; storyLanguage?: string } | null;
  const storyLanguageName = req?.storyLanguage ? (ORGANISATIONS.flatMap((o) => o.storyLanguages).find((l) => l.code === req.storyLanguage)?.name ?? req.storyLanguage) : undefined;
  const country = req?.country ?? ORGANISATIONS.find((o) => o.key === req?.organisation || assocName.startsWith(o.name))?.country;
  // Held attempts made no film, so they don't count as versions: the first film is "First cut".
  const renderedCount = (renders ?? []).filter((r) => (r.report as { status?: string }).status === "rendered").length;
  const lastReport = renders?.[0]?.report as { status?: string; renders?: Array<{ durationSec: number }>; transcripts?: unknown[] } | undefined;
  const fullReq = story.request as { voiceover?: boolean; music?: boolean } | null;
  const wantsVoiceover = !!fullReq?.voiceover;
  const wantsMusic = !!fullReq?.music;
  const voScriptParsed = StoryRequestSchema.safeParse(story.request);
  const voScript = brief.voiceover ?? (voScriptParsed.success && wantsVoiceover ? voiceoverScript(voScriptParsed.data) : undefined);
  const voFor = (part: string) => (media ?? []).some((m) => m.role === "voiceover" && String((m as { description?: string | null }).description ?? "").endsWith(part) && m.status !== "unusable");
  const soundSkipped = ((renders?.[0]?.report as { sound?: { skipped?: Array<{ reason: string }> } } | undefined)?.sound?.skipped ?? []).slice(0, 4);
  const musicFile = (media ?? []).find((m) => m.role === "music" && m.status !== "unusable");
  const mmss = (s: number) => `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s`;
  const stats = [
    `Brief v${briefRow!.version}${approved ? " approved" : " draft"}`,
    `${brief.shots.filter((s) => s.status === "essential").length} essential shots`,
    `${(media ?? []).length} file${(media ?? []).length === 1 ? "" : "s"} in`,
    ...(lastReport?.status === "rendered" && lastReport.renders?.[0] ? [`${renderedCount > 1 ? `Version ${renderedCount}` : "First cut"} ${mmss(lastReport.renders[0].durationSec)}`] : []),
  ];

  // The send step: only right after a link is made, because the link itself is never stored.
  let send: { url: string; message: string; qrSvg: string; printHref: string } | null = null;
  if (newLink && /^[A-Za-z0-9_-]{20,}$/.test(newLink)) {
    const url = `${env.appUrl}/c/${newLink}`;
    const essentials = brief.shots.filter((s) => s.status === "essential").length;
    const message = [
      `Hi${label ? ` ${label}` : ""}, thanks for helping ${assocName} tell this story.`,
      `Open this link on your phone. It shows exactly what to film (${essentials} essential shot${essentials === 1 ? "" : "s"}, about ${Math.max(10, essentials * 5 + 5)} minutes) and you upload straight from there. No app or account needed.`,
      url,
    ].join("\n\n");
    send = { url, message, qrSvg: await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" }), printHref: `/stories/${id}/print?link=${encodeURIComponent(newLink)}` };
  }

  // The brief reads like a running order: what we need first, then the questions and the rest.
  const mustShots = brief.shots.filter((s) => s.status === "essential");
  const otherShots = brief.shots.filter((s) => s.status !== "essential");
  const shotRow = (s: (typeof brief.shots)[number], n: number) => (
    <li key={s.id} className="grid grid-cols-[2rem_72px_minmax(0,1fr)] items-start gap-3 border-t border-line py-3 text-sm">
      <span className="font-mono font-semibold text-ink-soft">{String(n).padStart(2, "0")}</span>
      <div className="shot-diagram" dangerouslySetInnerHTML={{ __html: SHOT_LIBRARY[s.shotType as ShotTypeId].diagram }} />
      <div>
        <p className="font-semibold">{shotTitle(s.shotType)}</p>
        <p>{s.whatToFilm}</p>
      </div>
    </li>
  );
  const briefReadOnly = (
    <div data-testid="brief-rows">
      <p className="text-lg">{brief.summary}</p>
      <dl className="mt-4 divide-y divide-line border-y border-line text-sm">
        <div className="grid gap-1 py-2 sm:grid-cols-[12rem_1fr]"><dt className="font-mono text-xs uppercase tracking-[0.08em] text-ink-soft">Central question</dt><dd>{brief.centralQuestion}</dd></div>
        <div className="grid gap-1 py-2 sm:grid-cols-[12rem_1fr]"><dt className="font-mono text-xs uppercase tracking-[0.08em] text-ink-soft">Why it matters</dt><dd>{brief.whyAudienceCares}</dd></div>
        <div className="grid gap-1 py-2 sm:grid-cols-[12rem_1fr]"><dt className="font-mono text-xs uppercase tracking-[0.08em] text-ink-soft">Angle</dt><dd>{brief.angle}</dd></div>
      </dl>
      <h3 className="mt-6 text-xs font-semibold uppercase tracking-[0.12em]" data-testid="shots-we-need">{mustShots.length} shot{mustShots.length === 1 ? "" : "s"} we need</h3>
      <ol className="mt-2 border-b border-line">{mustShots.map((s, i) => shotRow(s, i + 1))}</ol>
      <h3 className="mt-6 text-xs font-semibold uppercase tracking-[0.12em]">Interview questions</h3>
      <ol className="mt-2 border-b border-line text-sm">{brief.interviewQuestions.map((q, i) => <li key={q.id} className="grid grid-cols-[2rem_1fr] gap-3 border-t border-line py-2"><span className="font-mono font-semibold text-ink-soft">{String(i + 1).padStart(2, "0")}</span><span>{q.question}</span></li>)}</ol>
      {otherShots.length > 0 && (
        <>
          <h3 className="mt-6 text-xs font-semibold uppercase tracking-[0.12em]">If there&apos;s time</h3>
          <ol className="mt-2 border-b border-line">{otherShots.map((s, i) => shotRow(s, mustShots.length + i + 1))}</ol>
        </>
      )}
    </div>
  );

  const briefChecks = (
    <div className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
      <div><h3 className="font-medium">Facts to check</h3><ul className="mt-1 list-disc pl-5 text-ink-soft">{brief.evidenceRequirements.map((x) => <li key={x}>{x}</li>)}</ul></div>
      <div><h3 className="font-medium">Still unknown</h3><ul className="mt-1 list-disc pl-5 text-ink-soft">{brief.uncertainties.map((x) => <li key={x}>{x}</li>)}</ul></div>
      <div className="sm:col-span-2"><h3 className="font-medium">Safety and permissions</h3><ul className="mt-1 list-disc pl-5 text-ink-soft">{brief.safetyAndPermissions.map((x) => <li key={x}>{x}</li>)}</ul></div>
    </div>
  );

  const material = readiness && (
    <>
      <ul className="mt-3 divide-y divide-line text-sm">
        {readiness.requirements.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className={r.satisfied ? "text-ok" : r.status === "essential" ? "text-alert" : "text-ink-soft"}>{r.satisfied ? "✓" : "○"}</span>
            <span className="font-medium">{shotTitle(r.shotType)}</span>
            <span className="text-ink-soft">{r.status}{r.waived ? " · waived" : r.mediaIds.length ? ` · ${r.mediaIds.length} clip${r.mediaIds.length === 1 ? "" : "s"}` : " · not yet filmed"}</span>
            {!r.satisfied && r.status === "essential" && (
              <form action={waiveShot} className="flex w-full flex-wrap items-end gap-2 sm:ml-auto sm:w-auto">
                <input type="hidden" name="requirementId" value={r.id} />
                <label className="text-xs text-ink-soft">Reason to waive or substitute
                  <input name="reason" required className="mt-0.5 block w-56 max-w-full rounded border border-line px-2 py-1 text-sm text-ink" />
                </label>
                <button className="rounded-full border border-ink px-2 py-1">Waive</button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <h3 className="mt-4 font-medium">Files received</h3>
      <ul className="mt-2 space-y-1 text-sm">
        {(media ?? []).map((m) => {
          const findings = (m.check_report as { findings?: Array<{ severity: string; message: string }> } | null)?.findings ?? [];
          const state = m.status === "uploaded" || m.status === "checking" ? "being checked" : m.status === "ready" ? (findings.length ? "" : "looks good") : m.status === "rejected" ? "can't be used" : m.status === "uploading" ? "still uploading" : "";
          return (
            <li key={m.id}>
              <span className="font-medium">{m.original_name}</span>{state && <span className="text-ink-soft"> · {state}</span>}
              {findings.map((f, i) => <span key={i} className={`ml-2 ${f.severity === "failure" ? "text-alert" : "text-ochre-ink"}`}>{f.message}</span>)}
            </li>
          );
        })}
        {!media?.length && <li className="text-ink-soft">Nothing received yet.</li>}
      </ul>
      {stage <= 1 && (
        <form action={startFirstCut} className="mt-4">
          <input type="hidden" name="storyId" value={id} />
          <SubmitButton pending="Starting…" disabled={!readiness.technicallyComplete} aria-describedby="first-cut-why" className="rounded-full border border-ink px-3 py-1.5 text-sm disabled:opacity-40">Make first cut now</SubmitButton>
          <p id="first-cut-why" className="mt-2 text-xs text-ink-soft" data-testid="first-cut-why">
            {readiness.technicallyComplete
              ? "Normally starts by itself when the person filming taps “I've finished”."
              : [
                  readiness.missingEssential.length ? `Can't start yet. Still missing: ${missing.join(", ")}. Upload them or waive them above.` : "",
                  readiness.pendingChecks ? `${readiness.pendingChecks} file(s) still being checked.` : "",
                ].filter(Boolean).join(" ") || "Can't start yet."}
          </p>
        </form>
      )}
    </>
  );


  const uploadOwn = (
    <form action={uploadYourself} className="flex flex-col items-start gap-2" data-testid="upload-yourself">
      <input type="hidden" name="storyId" value={id} />
      <SubmitButton pending="Opening…" className={`rounded-full px-5 py-2.5 text-sm font-semibold ${hasOwnFootage ? "bg-night-900 text-white hover:bg-night-700" : "border-2 border-ink"}`}>Upload footage now</SubmitButton>
      <span className="text-sm text-ink-soft">{approved ? "Opens the upload page in this browser. Nothing is sent to anyone." : "Uses this brief as the checklist (you can still edit it first) and opens the upload page. Nothing is sent to anyone."}</span>
    </form>
  );

  const linksList = (
    <ul className="mt-3 space-y-2 text-sm">
      {(links ?? []).map((l) => (
        <li key={l.id} className="flex items-center justify-between gap-2">
          <span>
            {l.label} <span className="text-ink-soft">· {l.revoked_at ? "switched off" : new Date(l.expires_at) < new Date() ? "expired" : `works until ${l.expires_at.slice(0, 10)}`}{l.submitted_at ? " · finished" : ""}</span>
          </span>
          {!l.revoked_at && (
            <form action={revokeLink}>
              <input type="hidden" name="linkId" value={l.id} />
              <button className="text-xs underline">Switch off</button>
            </form>
          )}
        </li>
      ))}
    </ul>
  );

  // Two equal ways in: footage you already have, or a link for whoever is filming. Neither needs the other.
  const ownCol = (
    <div className="border-t border-line pt-3" data-testid="have-footage">
      <h3 className="font-semibold">You have the footage</h3>
      <p className="mb-3 text-sm text-ink-soft">The interview and any other clips: from a crew, a phone, or an earlier shoot.</p>
      {uploadOwn}
    </div>
  );
  const sendCol = (
    <div className="border-t border-line pt-3" data-testid="someone-filming">
      <h3 className="font-semibold">Someone else is filming</h3>
      <p className="mb-3 text-sm text-ink-soft">Send them a link with the shot list. They upload from their phone; no app or account.</p>
      {!approved ? (
        <form action={approveBrief} className="flex flex-col items-start gap-2">
          <input type="hidden" name="briefId" value={briefRow!.id} />
          <SubmitButton pending="Approving…" className="rounded-full border-2 border-ink px-5 py-2.5 text-sm font-semibold">Approve the brief, then send a link</SubmitButton>
          <span className="text-sm text-ink-soft">They see the approved brief, so finish any edits first.</span>
        </form>
      ) : send ? (
        <SendPanel {...send} label={label ?? ""} />
      ) : (
        <form action={createLink} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="storyId" value={id} />
          <label className="min-w-0 flex-1 text-xs text-ink-soft">Who is filming?
            <input name="label" placeholder="e.g. Sam, site manager" className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" />
          </label>
          <SubmitButton pending="Preparing…" className="rounded-full border-2 border-ink px-4 py-2 text-sm font-semibold">Prepare a link to send</SubmitButton>
        </form>
      )}
      {!!links?.length && linksList}
      <p className="mt-3 text-xs text-ink-soft">Film crew? Send the <a href={`/stories/${id}/print`} target="_blank" rel="noreferrer" className="underline">printable brief</a> too.</p>
    </div>
  );
  const sendSection = (
    <section id="share" className={`${box} scroll-mt-4`}>
      <h2 className="text-xl font-bold tracking-tight">Get the footage</h2>
      <div className={`mt-3 grid gap-6 ${send ? "" : "md:grid-cols-2"}`}>{hasOwnFootage ? <>{ownCol}{sendCol}</> : <>{sendCol}{ownCol}</>}</div>
    </section>
  );

  const results = (
    <section id="results" className={`${box} scroll-mt-4`} aria-labelledby="results-h">
      <h2 id="results-h" className="text-xl font-bold tracking-tight">Results</h2>
      <form action={saveTracking} className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
        <input type="hidden" name="storyId" value={id} />
        {RESULT_FIELDS.map(([k, l, unit, help, type]) => (
          <label key={k} className="text-xs text-ink-soft">{l}{unit === "money" ? ` (${story.currency})` : ""}
            <input name={k} type={type} step="any" min={type === "number" ? 0 : undefined} inputMode={type === "number" ? "decimal" : undefined} defaultValue={(story as Record<string, unknown>)[k] as string ?? ""} aria-describedby={`help-${k}`} className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" />
            <span id={`help-${k}`} className="mt-0.5 block">{help}</span>
          </label>
        ))}
        <details className="sm:col-span-3">
          <summary className="cursor-pointer text-xs text-ink-soft">More: currency, contractor fees, processing costs and hours</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-ink-soft">Currency
              <input name="currency" maxLength={3} pattern="[A-Za-z]{3}" defaultValue={story.currency ?? ""} className="mt-0.5 w-24 rounded border border-line px-2 py-1 text-sm uppercase text-ink" />
              <span className="mt-0.5 block">Three-letter code, from the association by default.</span>
            </label>
            {MORE_FIELDS.map(([k, l, unit, help, type]) => (
              <label key={k} className="text-xs text-ink-soft">{l}{unit === "money" ? ` (${story.currency})` : unit === "hours" ? " (hours)" : ""}
                <input name={k} type={type} step="any" min={0} inputMode="decimal" defaultValue={(story as Record<string, unknown>)[k] as string ?? ""} className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" />
                <span className="mt-0.5 block">{help}</span>
              </label>
            ))}
          </div>
        </details>
        <div className="sm:col-span-3"><SubmitButton pending="Saving…" className="rounded-full border border-ink px-3 py-1.5">Save results</SubmitButton></div>
      </form>
      <h3 className="mt-5 text-sm font-medium">What happened after publication</h3>
      <p className="text-xs text-ink-soft">Record what people reported. This does not claim the story caused it.</p>
      <ul className="mt-2 space-y-1 text-sm">{(outcomes ?? []).map((o) => <li key={o.id}>{o.reported_on}: {OUTCOME_LABEL[o.kind]} ×{o.count}. {o.note} <span className="text-ink-soft">({o.reported_by})</span></li>)}</ul>
      <form action={addOutcome} className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <input type="hidden" name="storyId" value={id} />
        <div className="flex gap-2 sm:col-span-2">
          <select name="kind" aria-label="Outcome type" className="flex-1 rounded border border-line px-2 py-1">{Object.entries(OUTCOME_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input name="count" type="number" min={1} defaultValue={1} aria-label="How many" className="w-16 rounded border border-line px-2 py-1" />
        </div>
        <label className="text-xs text-ink-soft">What was reported
          <input name="note" required minLength={3} className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" /></label>
        <label className="text-xs text-ink-soft">Reported by (person or organisation)
          <input name="reported_by" className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" /></label>
        <div><button className="rounded-full border border-ink px-3 py-1.5">Add outcome</button></div>
      </form>
    </section>
  );

  return (
    <main className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-ink-soft" data-testid="kicker">
          Story {id.slice(0, 4).toUpperCase()}{country ? ` · ${country}` : ""}{storyLanguageName ? ` · in ${storyLanguageName}` : ""} · {assocName}{story.illustrative ? " · illustrative" : ""}
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{story.title}</h1>
        <p className="mt-2 font-mono text-xs text-ink-soft" data-testid="stats-line">{stats.join(" · ")}</p>
      </header>

      <StageHeader status={story.status} association={assocName} held={!!fitHold} />
      {story.status === "first-cut-running" && <AutoRefresh />}
      <section className="flex flex-wrap items-center gap-3 border-y-2 border-ink py-4" aria-label="Next action" data-testid="next-action">
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-ink-soft">Next action</p>
          <p className="font-medium">{step.label}</p>
          {step.detail && <p className="text-sm text-ink-soft">{step.detail}</p>}
        </div>
        {/* In-page anchors are plain links: a client-side hash change stops the next server action redirect from refreshing the page. */}
        {step.href?.startsWith("#") && <a href={step.href} className="rounded-full bg-green-500 px-5 py-2.5 text-sm font-semibold text-ink hover:bg-green-600">{step.button}</a>}
        {step.href && !step.href.startsWith("#") && <Link href={step.href} className="rounded-full bg-green-500 px-5 py-2.5 text-sm font-semibold text-ink hover:bg-green-600">{step.button}</Link>}
      </section>
      {error && <p role="alert" className="rounded bg-alert-soft p-3 text-sm">{MESSAGES[error] ?? "Something went wrong. Try again."}</p>}
      {saved && <p role="status" className="rounded bg-ok-soft p-3 text-sm">{saved === "redraft" ? "Here's a new draft. The earlier one is kept." : saved === "music" ? "Music link saved." : "Saved. The earlier version is kept."}</p>}

      {story.status === "needs-material" && fitHold && (
        <section role="alert" className="border-l-4 border-ochre bg-ochre-soft p-4 text-sm" data-testid="fit-hold">
          <p className="font-semibold">Is this the right interview?</p>
          <p className="mt-1">{fitHold.reason}</p>
          <p className="mt-1 text-ink-soft">The cut is on hold so a wrong file doesn&apos;t become a confident-looking film. Upload the right interview through the filming link, or, if you&apos;ve watched it and it is right, make the cut anyway.</p>
          <form action={cutAnyway} className="mt-3">
            <input type="hidden" name="storyId" value={story.id} />
            <SubmitButton pending="Starting…" className="rounded-full border border-ink px-4 py-2 font-medium">It&apos;s the right file: make the cut</SubmitButton>
          </form>
        </section>
      )}

      {story.status === "failed" && (
        <section role="alert" className="rounded-lg border border-alert bg-alert-soft p-4 text-sm" data-testid="failed-banner">
          <p className="font-medium">The first cut could not be made.</p>
          <p className="mt-1">{story.next_action}</p>
          <p className="mt-1 text-ink-soft">The footage is safe. If a service was briefly unavailable, try again; nothing needs to be uploaded again.</p>
          <form action={retryFirstCut} className="mt-3">
            <input type="hidden" name="storyId" value={story.id} />
            <SubmitButton pending="Starting…" className="rounded-full bg-night-900 px-4 py-2 font-medium text-white">Try the first cut again</SubmitButton>
          </form>
        </section>
      )}

      {/* Current stage first; earlier stages fold into one line each. */}
      {editorDraft ? (
        <section id="brief" className={`${box} scroll-mt-4`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold tracking-tight">The brief</h2>
            <span className="text-xs text-ink-soft">Draft, not shared yet</span>
          </div>
          <p className="mt-1 text-sm text-ink-soft">Read it through, change anything under “Edit the brief”, then approve it. Only the approved brief goes to the person filming.</p>
          {brief.followUpQuestions.length > 0 && (
            <section className="mt-3 border-l-4 border-ochre bg-ochre-soft p-3 text-sm" data-testid="follow-ups">
              <p className="font-semibold">{brief.followUpQuestions.length} question{brief.followUpQuestions.length === 1 ? "" : "s"} to answer first</p>
              <ol className="mt-1 list-decimal pl-5">{brief.followUpQuestions.map((q) => <li key={q}>{q}</li>)}</ol>
            </section>
          )}
          <div className="mt-5">{briefReadOnly}</div>
          <details className="mt-5 border-t border-line" data-testid="edit-brief">
            <summary className="cursor-pointer py-3 font-semibold">Edit the brief</summary>
          <BriefEditor brief={brief as unknown as import("@/components/brief-editor").EditableBrief} storyId={id} save={saveBrief} shotOptions={Object.values(SHOT_LIBRARY).map((s) => ({ id: s.id, title: s.title, whatToFilm: s.whatToFilm }))} />
          </details>
          <details className="mt-5">
            <summary className="cursor-pointer text-sm font-medium">Facts to check, unknowns and safety notes</summary>
            {briefChecks}
          </details>
          <div className="mt-6 flex flex-wrap items-start gap-4 border-t border-line pt-4">
            <form action={approveBrief}>
              <input type="hidden" name="briefId" value={briefRow!.id} />
              <SubmitButton pending="Approving…" className="rounded-full bg-night-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-night-700 disabled:opacity-60">Approve the brief</SubmitButton>
            </form>
            <form action={redraftBrief} className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
              <input type="hidden" name="storyId" value={id} />
              <label className="min-w-0 flex-1 text-xs text-ink-soft">What should change? (optional)
                <input name="note" maxLength={1000} placeholder="e.g. focus on the bank loan, not the panels" className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" />
              </label>
              <SubmitButton pending="Redrafting…" className="rounded-full border border-ink px-3 py-1.5 text-sm">Redraft</SubmitButton>
            </form>
          </div>
          <p className="mt-2 text-xs text-ink-soft">Save your edits before approving: unsaved changes aren't approved.</p>
        </section>
      ) : (
        <details id="brief" className={`${fold} scroll-mt-4`} open={stage === 1 && !media?.length && !send}>
          <summary className="cursor-pointer py-3 font-medium"><h2 className="inline text-base font-medium">Brief · approved · {brief.shots.filter((s) => s.status === "essential").length} essential shots</h2></summary>
          <div className="pb-5">{briefReadOnly}{briefChecks}<p className="mt-4 text-sm"><a href={`/stories/${id}/print`} target="_blank" rel="noreferrer" className="underline">Printable brief</a></p></div>
        </details>
      )}

      {stage <= 1 && sendSection}

      {approved && readiness && (stage === 1 ? (
        <section id="material" className={`${box} scroll-mt-4`}>
          <h2 className="text-xl font-bold tracking-tight">Footage</h2>
          {material}
        </section>
      ) : (
        <details id="material" className={`${fold} scroll-mt-4`}>
          <summary className="cursor-pointer py-3 font-medium">Footage · {(media ?? []).length} file{(media ?? []).length === 1 ? "" : "s"} received</summary>
          <div className="pb-5">{material}</div>
        </details>
      ))}

      {(wantsVoiceover || wantsMusic) && (
        <section id="sound" className={`${box} scroll-mt-4`} data-testid="sound-panel">
          <h2 className="text-xl font-bold tracking-tight">Voiceover and music</h2>
          <p className="mt-1 text-sm text-ink-soft">Upload recordings and music on the footage page{approved ? "" : " once the brief is approved"}. The first cut puts the voiceover at the start and end, over pictures, and plays the music quietly under the film.</p>
          {soundSkipped.length > 0 && (
            <ul className="mt-3 border-l-4 border-ochre bg-ochre-soft p-3 text-sm" data-testid="sound-skipped">
              {soundSkipped.map((x, i) => <li key={i}>{x.reason}</li>)}
            </ul>
          )}
          {wantsVoiceover && (
            <div className="mt-4" data-testid="vo-panel">
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">Voiceover script · edit it in the brief</h3>
              <dl className="mt-2 divide-y divide-line border-y border-line text-sm">
                <div className="grid grid-cols-[8rem_1fr_auto] gap-3 py-2"><dt className="text-ink-soft">Opening</dt><dd>{voScript?.opening ?? "Not written yet"}</dd><dd className="text-ink-soft">{voFor("opening") ? "Recorded" : "Not recorded"}</dd></div>
                <div className="grid grid-cols-[8rem_1fr_auto] gap-3 py-2"><dt className="text-ink-soft">Closing</dt><dd>{voScript?.closing ?? "Not written yet"}</dd><dd className="text-ink-soft">{voFor("closing") ? "Recorded" : "Not recorded"}</dd></div>
              </dl>
            </div>
          )}
          {wantsMusic && (
            <div className="mt-4" data-testid="music-panel">
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">Music</h3>
              {musicFile && <p className="mt-1 text-sm">Uploaded: {musicFile.original_name}. This is used ahead of any link.</p>}
              {story.music_url ? (
                <form action={setMusicLink} className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                  <input type="hidden" name="storyId" value={id} />
                  <span className="min-w-0 break-all">Link: <a href={story.music_url} className="underline" rel="noreferrer noopener" target="_blank">{story.music_url}</a></span>
                  <SubmitButton name="clear" value="1" pending="Removing…" className="text-xs underline">Remove</SubmitButton>
                </form>
              ) : (
                <form action={setMusicLink} className="mt-2 grid gap-2 text-sm">
                  <input type="hidden" name="storyId" value={id} />
                  <label className="font-medium" htmlFor="musicUrl">Or paste a link to the track</label>
                  <input id="musicUrl" name="musicUrl" type="url" inputMode="url" placeholder="https://…/track.mp3" required pattern="https://.*" className="border border-line bg-card px-3 py-2" data-testid="music-url" />
                  <span className="text-xs text-ink-soft">A direct link to an audio file (MP3, M4A, WAV), or a shared file that downloads directly. Streaming pages such as YouTube or Spotify can&apos;t be used.</span>
                  <label className="flex items-start gap-2"><input type="checkbox" name="rights" required className="mt-0.5 size-4" data-testid="music-url-rights" /> We have the right to use this music in the film.</label>
                  <SubmitButton pending="Saving…" className="w-fit rounded-full border border-ink px-4 py-1.5 text-sm font-medium" data-testid="music-url-save">Save music link</SubmitButton>
                </form>
              )}
            </div>
          )}
        </section>
      )}

      {approved && stage > 1 && (
        <details className={fold}>
          <summary className="cursor-pointer py-3 font-medium">Links sent · {(links ?? []).length}</summary>
          <div className="pb-5">{linksList}</div>
        </details>
      )}

      {latestRendered && (
        <section id="first-cut" className={`${box} scroll-mt-4`}>
          <h2 className="text-xl font-bold tracking-tight">First cut</h2>
          <p className="mt-1 text-sm text-ink-soft">{renderedCount > 1 ? `Version ${renderedCount}` : "First cut"}, made {new Date(renders![0]!.created_at).toLocaleDateString("en-AU", { day: "numeric", month: "long" })}. {stage >= 4 ? "Signed off." : "Watch it, fix anything, and send it for sign-off."}</p>
          <Link href={`/stories/${id}/review`} className="mt-3 inline-block rounded-full bg-night-900 px-4 py-2 text-sm font-medium text-white">{stage >= 5 ? "Download the package" : stage >= 4 ? "Open the film and package" : stage === 3 ? "See sign-off" : "Watch and review"}</Link>
        </section>
      )}

      {stage >= 4 ? results : (
        <details className={fold}>
          <summary className="cursor-pointer p-4 text-sm text-ink-soft">Budget and results (filled in after publication)</summary>
          <div className="px-1 pb-1">{results}</div>
        </details>
      )}
    </main>
  );
}
