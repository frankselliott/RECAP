import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SHOT_LIBRARY, type Brief, type ShotTypeId } from "@studio/core";
import { env } from "@/lib/env";
import { assessReadiness, enqueueFirstCut } from "@studio/core";
import { adminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";
import { newLinkToken } from "@/lib/tokens";
import { StageHeader, nextStep } from "@/components/story-stage";
import { SubmitButton } from "@/components/submit-button";

async function approveBrief(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const briefId = String(form.get("briefId"));
  const { data: b } = await sb.from("briefs").select("id, story_id, content, approved_at").eq("id", briefId).single();
  if (!b || b.approved_at) redirect(`/stories/${b?.story_id ?? ""}`);
  const brief = b.content as Brief;
  await sb.from("briefs").update({ approved_by: user.id, approved_at: new Date().toISOString() }).eq("id", b.id);
  await sb.from("shot_requirements").insert(
    brief.shots.map((s, i) => ({ story_id: b.story_id, brief_id: b.id, key: s.id, shot_type: s.shotType, status: s.status, what_to_film: s.whatToFilm, editorial_purpose: s.editorialPurpose, supports_question_ids: s.supportsQuestionIds, position: i })),
  );
  await sb.from("stories").update({ status: "brief-approved", next_action: "Share the brief with whoever is filming", updated_at: new Date().toISOString() }).eq("id", b.story_id);
  redirect(`/stories/${b.story_id}`);
}

/** After a failure (e.g. a transcription provider outage), run the same first cut again. No new uploads. */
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
  redirect(`/stories/${storyId}?newLink=${token}`);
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

const TRACKING_FIELDS = [
  ["budget_agreed", "Agreed budget", "money", "What the association agreed to spend on this story.", "number"],
  ["contractor_committed", "Contractor commitments", "money", "Fees promised to a film crew or freelancer, paid or not.", "number"],
  ["spend_actual", "Actual spend", "money", "Money actually paid out so far.", "number"],
  ["processing_spend", "Processing spend", "money", "Transcription, AI and hosting costs for this story.", "number"],
  ["contributor_hours", "Local contributor hours", "hours", "Time the association's people spent filming and reviewing.", "number"],
  ["editorial_hours", "Central editorial hours", "hours", "Time RECAP editors spent on the brief, review and package.", "number"],
  ["published_on", "Published on", "", "The date the story first went out.", "date"],
] as const;

const OUTCOME_LABEL: Record<string, string> = { "membership-enquiry": "Membership enquiry", "policy-engagement": "Policy engagement", "business-conversation": "Business conversation", "media-pickup": "Media pick-up", other: "Other" };

const box = "rounded-lg border border-line bg-card p-5";

export default async function StoryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ newLink?: string; error?: string }> }) {
  const { id } = await params;
  const { newLink, error } = await searchParams;
  const { sb } = await requireUser();
  const { data: story } = await sb.from("stories").select("*, associations(name)").eq("id", id).maybeSingle();
  if (!story) notFound();
  const { data: briefRow } = await sb.from("briefs").select("*").eq("story_id", id).order("version", { ascending: false }).limit(1).single();
  const brief = briefRow!.content as Brief;
  const approved = !!briefRow!.approved_at;
  const { data: links } = await sb.from("contributor_links").select("id, label, expires_at, revoked_at, submitted_at").eq("story_id", id).order("created_at");
  const { data: media } = await sb.from("media").select("id, original_name, role, status, check_report, classification, size_bytes").eq("story_id", id).neq("status", "replaced").order("created_at");
  const { data: jobs } = await sb.from("renders").select("id, version, method, report, created_at").eq("story_id", id).order("version", { ascending: false });
  const readiness = approved ? await assessReadiness(sb, id) : null;
  const latestRendered = (jobs ?? []).some((r) => (r.report as { status?: string }).status === "rendered");
  const { data: outcomes } = await sb.from("story_outcomes").select("id, kind, count, note, reported_by, reported_on").eq("story_id", id).order("reported_on", { ascending: false });

  return (
    <main className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-6">
        <div>
          <p className="text-sm text-ink-soft">{(story.associations as { name: string }).name}</p>
          <h1 className="font-serif text-3xl">{story.title}</h1>
          {story.illustrative && <p className="mt-2 inline-block rounded bg-ochre-soft px-2 py-0.5 text-xs">Illustrative demonstration</p>}
        </div>

        <StageHeader status={story.status} />
        {(() => {
          const step = nextStep({ id, status: story.status, nextAction: story.next_action, hasCut: latestRendered, missing: readiness?.missingEssential.map((r) => SHOT_LIBRARY[r.shotType as ShotTypeId].title) ?? [] });
          return (
            <section className="flex flex-wrap items-center gap-3 rounded-lg border border-ink bg-card p-4" aria-label="Next action" data-testid="next-action">
              <div className="min-w-0 flex-1">
                <p className="text-xs uppercase tracking-wide text-ink-soft">Next action</p>
                <p className="font-medium">{step.label}</p>
                {step.detail && <p className="text-sm text-ink-soft">{step.detail}</p>}
              </div>
              {/* In-page anchors are plain links: a client-side hash change stops the next server action redirect from refreshing the page. */}
              {step.href?.startsWith("#") && <a href={step.href} className="rounded bg-ink px-4 py-2 text-sm font-medium text-white">{step.button}</a>}
              {step.href && !step.href.startsWith("#") && <Link href={step.href} className="rounded bg-ink px-4 py-2 text-sm font-medium text-white">{step.button}</Link>}
            </section>
          );
        })()}

        {story.status === "failed" && (
          <section role="alert" className="rounded-lg border border-alert bg-alert-soft p-4 text-sm" data-testid="failed-banner">
            <p className="font-medium">The first cut could not be made.</p>
            <p className="mt-1">{story.next_action}</p>
            <p className="mt-1 text-ink-soft">The footage is safe. If a service was briefly unavailable, try again; nothing needs to be uploaded again.</p>
            <form action={retryFirstCut} className="mt-3">
              <input type="hidden" name="storyId" value={story.id} />
              <button className="rounded bg-ink px-4 py-2 font-medium text-white">Try the first cut again</button>
            </form>
          </section>
        )}

        <section id="brief" className={`${box} scroll-mt-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-xl">Production brief</h2>
            <span className="text-xs text-ink-soft">
              v{briefRow!.version} · {briefRow!.generator === "template" ? "format template (no AI)" : `drafted by ${briefRow!.model ?? "AI"}`} · {approved ? "approved" : "not yet approved"}
            </span>
          </div>
          <p className="mt-3">{brief.summary}</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-ink-soft">Central question</dt><dd>{brief.centralQuestion}</dd></div>
            <div><dt className="text-ink-soft">Audience and outcome</dt><dd>{brief.audience}. {brief.outcome}</dd></div>
            <div className="sm:col-span-2"><dt className="text-ink-soft">Angle</dt><dd>{brief.angle}</dd></div>
          </dl>
          <h3 className="mt-5 font-medium">Interview questions</h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            {brief.interviewQuestions.map((q) => (
              <li key={q.id}>{q.question} <span className="text-ink-soft">({q.purpose})</span></li>
            ))}
          </ol>
          <h3 className="mt-5 font-medium">What to film</h3>
          <ul className="mt-2 grid gap-3 sm:grid-cols-2">
            {brief.shots.map((s) => (
              <li key={s.id} className="grid grid-cols-[72px_1fr] gap-3 text-sm">
                <div className="shot-diagram" dangerouslySetInnerHTML={{ __html: SHOT_LIBRARY[s.shotType as ShotTypeId].diagram }} />
                <div>
                  <p className="font-medium">{SHOT_LIBRARY[s.shotType as ShotTypeId].title} <span className="font-normal text-ink-soft">· {s.status}</span></p>
                  <p>{s.whatToFilm}</p>
                  <p className="text-ink-soft">{s.editorialPurpose}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
            <div><h3 className="font-medium">Evidence to check</h3><ul className="mt-1 list-disc pl-5 text-ink-soft">{brief.evidenceRequirements.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h3 className="font-medium">Uncertainties</h3><ul className="mt-1 list-disc pl-5 text-ink-soft">{brief.uncertainties.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          {brief.followUpQuestions.length > 0 && <p className="mt-4 rounded bg-ochre-soft p-3 text-sm">Before approving: {brief.followUpQuestions.join(" ")}</p>}
          {!approved && (
            <form action={approveBrief} className="mt-5">
              <input type="hidden" name="briefId" value={briefRow!.id} />
              <SubmitButton pending="Approving…" className="rounded bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Approve brief</SubmitButton>
            </form>
          )}
        </section>

        {approved && readiness && (
          <section id="material" className={`${box} scroll-mt-4`}>
            <h2 className="font-serif text-xl">Material</h2>
            {error === "missing" && <p className="mt-2 text-sm text-alert">Essential shots are still missing.</p>}
            <ul className="mt-3 divide-y divide-line text-sm">
              {readiness.requirements.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className={r.satisfied ? "text-ok" : r.status === "essential" ? "text-alert" : "text-ink-soft"}>{r.satisfied ? "✓" : "○"}</span>
                  <span className="font-medium">{SHOT_LIBRARY[r.shotType as ShotTypeId].title}</span>
                  <span className="text-ink-soft">{r.status}{r.waived ? " · waived" : ""} · {r.mediaIds.length} clip(s)</span>
                  {!r.satisfied && r.status === "essential" && (
                    <form action={waiveShot} className="flex w-full flex-wrap items-end gap-2 sm:ml-auto sm:w-auto">
                      <input type="hidden" name="requirementId" value={r.id} />
                      <label className="text-xs text-ink-soft">Reason to waive or substitute
                        <input name="reason" required className="mt-0.5 block w-56 max-w-full rounded border border-line px-2 py-1 text-sm text-ink" />
                      </label>
                      <button className="rounded border border-ink px-2 py-1">Waive</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            <h3 className="mt-4 font-medium">Uploaded files</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {(media ?? []).map((m) => {
                const findings = ((m.check_report as { findings?: Array<{ severity: string; message: string }> } | null)?.findings ?? []);
                return (
                  <li key={m.id}>
                    <span className="font-medium">{m.original_name}</span> <span className="text-ink-soft">· {m.role} · {m.status}</span>
                    {findings.map((f, i) => <span key={i} className={`ml-2 ${f.severity === "failure" ? "text-alert" : "text-ochre"}`}>{f.message}</span>)}
                  </li>
                );
              })}
              {!media?.length && <li className="text-ink-soft">Nothing uploaded yet.</li>}
            </ul>
            <form action={startFirstCut} className="mt-4">
              <input type="hidden" name="storyId" value={id} />
              <SubmitButton pending="Starting…" disabled={!readiness.technicallyComplete} aria-describedby="first-cut-why" className="rounded border border-ink px-3 py-1.5 text-sm disabled:opacity-40">Make first cut now</SubmitButton>
              <p id="first-cut-why" className="mt-2 text-xs text-ink-soft" data-testid="first-cut-why">
                {readiness.technicallyComplete
                  ? "Normally starts automatically when the contributor finishes."
                  : [
                      readiness.missingEssential.length ? `Can't start yet. Still missing: ${readiness.missingEssential.map((r) => SHOT_LIBRARY[r.shotType as ShotTypeId].title).join(", ")}. Upload them or waive them above.` : "",
                      readiness.pendingChecks ? `${readiness.pendingChecks} file(s) still being checked.` : "",
                    ].filter(Boolean).join(" ") || "Can't start yet."}
              </p>
            </form>
          </section>
        )}

        {(jobs ?? []).length > 0 && (
          <section id="first-cut" className={`${box} scroll-mt-4`}>
            <h2 className="font-serif text-xl">First cut</h2>
            {(jobs ?? []).map((r) => {
              const rep = r.report as { status: string; needs?: string[]; planner?: { planner: string; editorNotes: string[] }; disclosure?: string };
              return (
                <div key={r.id} className="mt-3 text-sm">
                  <p className="font-medium">Version {r.version} · {rep.status} · made with {r.method === "canva" ? "Canva" : "FFmpeg"}</p>
                  {rep.needs?.length ? <p className="text-alert">{rep.needs.join(" ")}</p> : null}
                  {rep.planner && <p className="text-ink-soft">Selection: {rep.planner.planner}. {rep.planner.editorNotes.join(" ")}</p>}
                  {rep.status === "rendered" && r.id === jobs![0]!.id && <Link href={`/stories/${id}/review`} className="mt-1 inline-block rounded bg-ink px-3 py-1 text-white">Review and approve</Link>}
                </div>
              );
            })}
          </section>
        )}
      </div>

      <aside className="space-y-4">
        {approved && (
          <section id="share" className={`${box} scroll-mt-4`}>
            <h2 className="font-medium">Share the brief</h2>
            {newLink && (
              <div className="mt-3 rounded bg-ok-soft p-3 text-sm">
                <p className="font-medium">Copy this link now. It is shown only once.</p>
                <input readOnly value={`${env.appUrl}/c/${newLink}`} className="mt-2 w-full rounded border border-line bg-card px-2 py-1 font-mono text-xs" />
              </div>
            )}
            <form action={createLink} className="mt-3 flex items-end gap-2">
              <input type="hidden" name="storyId" value={id} />
              <label className="min-w-0 flex-1 text-xs text-ink-soft">Who is it for?
                <input name="label" placeholder="e.g. Site manager" className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" />
              </label>
              <SubmitButton pending="Creating…" className="rounded bg-ink px-3 py-1.5 text-sm text-white">Create link</SubmitButton>
            </form>
            <ul className="mt-3 space-y-2 text-sm">
              {(links ?? []).map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2">
                  <span>
                    {l.label} <span className="text-ink-soft">· {l.revoked_at ? "revoked" : new Date(l.expires_at) < new Date() ? "expired" : `until ${l.expires_at.slice(0, 10)}`}{l.submitted_at ? " · finished" : ""}</span>
                  </span>
                  {!l.revoked_at && (
                    <form action={revokeLink}>
                      <input type="hidden" name="linkId" value={l.id} />
                      <button className="text-xs underline">Revoke</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className={box} aria-labelledby="tracking">
          <h2 id="tracking" className="font-medium">Budget, time and outcomes</h2>
          <p className="mt-1 text-xs text-ink-soft">Optional. Used for the monthly report and the cost per story. Leave blank what you don't know.</p>
          <form action={saveTracking} className="mt-2 grid grid-cols-2 gap-3 text-sm">
            <input type="hidden" name="storyId" value={id} />
            <label className="col-span-2 text-xs text-ink-soft">Currency
              <input name="currency" maxLength={3} pattern="[A-Za-z]{3}" defaultValue={story.currency ?? ""} className="mt-0.5 w-24 rounded border border-line px-2 py-1 text-sm uppercase text-ink" aria-describedby="help-currency" />
              <span id="help-currency" className="mt-0.5 block">Three-letter code. All money below is in this currency. The default comes from the association.</span>
            </label>
            {TRACKING_FIELDS.map(([k, label, unit, help, type]) => (
              <label key={k} className="text-xs text-ink-soft">{label}{unit === "money" ? ` (${story.currency})` : unit === "hours" ? " (hours)" : ""}
                <input name={k} type={type} step="any" min={type === "number" ? 0 : undefined} inputMode={type === "number" ? "decimal" : undefined} defaultValue={(story as Record<string, unknown>)[k] as string ?? ""} aria-describedby={`help-${k}`} className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" />
                <span id={`help-${k}`} className="mt-0.5 block">{help}</span>
              </label>
            ))}
            <button className="col-span-2 rounded border border-ink px-3 py-1.5">Save</button>
          </form>
          <h3 className="mt-4 text-sm font-medium">Reported outcomes</h3>
          <p className="text-xs text-ink-soft">Record what people reported after publication. This does not claim the story caused it.</p>
          <ul className="mt-2 space-y-1 text-sm">{(outcomes ?? []).map((o) => <li key={o.id}>{o.reported_on}: {OUTCOME_LABEL[o.kind]} ×{o.count}. {o.note} <span className="text-ink-soft">({o.reported_by})</span></li>)}</ul>
          <form action={addOutcome} className="mt-2 grid gap-2 text-sm">
            <input type="hidden" name="storyId" value={id} />
            <div className="flex gap-2">
              <select name="kind" aria-label="Outcome type" className="flex-1 rounded border border-line px-2 py-1">{Object.entries(OUTCOME_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <input name="count" type="number" min={1} defaultValue={1} aria-label="How many" className="w-16 rounded border border-line px-2 py-1" />
            </div>
            <label className="text-xs text-ink-soft">What was reported
              <input name="note" required minLength={3} className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" /></label>
            <label className="text-xs text-ink-soft">Reported by (person or organisation)
              <input name="reported_by" className="mt-0.5 w-full rounded border border-line px-2 py-1 text-sm text-ink" /></label>
            <button className="rounded border border-ink px-3 py-1.5">Add outcome</button>
          </form>
        </section>
        <section className={box}>
          <h2 className="font-medium">Safety and permissions</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">{brief.safetyAndPermissions.map((s) => <li key={s}>{s}</li>)}</ul>
        </section>
      </aside>
    </main>
  );
}
