import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { loadReviewState, recordDecision, resolveVerification, STAGES, type Stage } from "@studio/core";
import { ReviewPlayer, SeekButton } from "@/components/review-player";
import { env } from "@/lib/env";
import { actorFor, fmtTime, parseTime, signed } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";
import { newLinkToken } from "@/lib/tokens";

export const dynamic = "force-dynamic";

const STAGE_LABEL: Record<Stage, string> = { editorial: "Editorial (RECAP)", association: "Association", "featured-org": "Featured organisation" };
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
  await adminClient().from("jobs").insert({ kind: "canva", story_id: storyId, dedupe_key: `canva:${renderId}:${Date.now()}`, payload: { renderId } });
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
  await adminClient().from("jobs").insert({ kind: "canva", story_id: storyId, dedupe_key: `canva:${renderId}:${Date.now()}`, payload: { renderId } });
  back(storyId);
}

async function saveSpeaker(form: FormData) {
  "use server";
  const storyId = String(form.get("storyId"));
  const { actor } = await guard(storyId);
  if (!actor.recapEditor) back(storyId, "?error=" + encodeURIComponent("Only a RECAP editor can name a speaker."));
  const name = String(form.get("name") ?? "").trim().slice(0, 40);
  const role = String(form.get("role") ?? "").trim().slice(0, 65);
  if (!name) back(storyId, "?error=" + encodeURIComponent("Give the speaker's name as they want it shown."));
  await adminClient().from("media").update({ speaker_name: name, speaker_role: role || null }).eq("id", String(form.get("mediaId"))).eq("story_id", storyId);
  const renderId = String(form.get("renderId"));
  await adminClient().from("jobs").insert({ kind: "canva", story_id: storyId, dedupe_key: `canva:${renderId}:${Date.now()}`, payload: { renderId } });
  back(storyId);
}

const CANVA_STATUS: Record<string, string> = {
  unavailable: "Not made: Canva is not available",
  blocked: "Not made: something needs fixing first",
  failed: "Canva could not make the cards",
  "failed-validation": "Made, but the layout check failed",
  "needs-visual-review": "Made: check them and confirm",
  ready: "Checked and ready",
};

const box = "rounded-lg border border-line bg-card p-5";

export default async function ReviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; reviewLink?: string }> }) {
  const { id } = await params;
  const { error, reviewLink } = await searchParams;
  const { sb, user } = await requireUser();
  const actor = await actorFor(user);
  const { data: story } = await sb.from("stories").select("id, title, status, illustrative, associations(name)").eq("id", id).maybeSingle();
  if (!story) notFound();
  const state = await loadReviewState(sb, id);
  if (!state.renderId) return <main className={box}>No first cut yet. <Link href={`/stories/${id}`} className="underline">Back to the story</Link></main>;
  const { data: render } = await sb.from("renders").select("id, version, method, report, created_at").eq("id", state.renderId).single();
  const rep = render!.report as { status: string; files?: Record<string, string>; disclosure?: string; planner?: { planner: string; model?: string; editorNotes: string[]; centralQuestion: string; angle: string } };
  if (rep.status !== "rendered") return <main className={box}>The latest first cut did not render: {(rep as { needs?: string[] }).needs?.join(" ")} <Link href={`/stories/${id}`} className="underline">Back</Link></main>;
  const files = rep.files ?? {};
  const urls = await signed(Object.values(files));
  const films = Object.entries(files).filter(([k]) => k.endsWith(".mp4")).sort(([a], [b]) => Number(b.startsWith("landscape")) - Number(a.startsWith("landscape"))).map(([k, p]) => ({ label: k.replace(".mp4", ""), url: urls[p]! }));
  const { data: facts } = await sb.from("verification_items").select("*").eq("render_id", render!.id).order("at_sec");
  const { data: notes } = await sb.from("review_comments").select("*").eq("render_id", render!.id).order("at_sec", { nullsFirst: true });
  const { data: decisions } = await sb.from("approvals").select("stage, decision, note, decided_by_label, created_at").eq("render_id", render!.id).order("created_at");
  const { data: pkg } = await sb.from("packages").select("storage_path, created_at").eq("render_id", render!.id).maybeSingle();
  const pkgUrl = pkg ? (await signed([pkg.storage_path], 600))[pkg.storage_path] : undefined;
  const { data: canva } = await sb.from("canva_outputs").select("*").eq("render_id", render!.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: speakers } = await sb.from("media").select("id, original_name, speaker_name, speaker_role").eq("story_id", id).eq("role", "interview").neq("status", "replaced");
  const canvaPreviews = canva ? await signed(Object.values(canva.previews as Record<string, string>)) : {};
  const nextStage = STAGES.find((s) => state.decisions[s] !== "approved");

  return (
    <main className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <div>
          <Link href={`/stories/${id}`} className="text-sm text-ink-soft underline">← {story.title}</Link>
          <h1 className="font-serif text-3xl">Review version {render!.version}</h1>
          <p className="text-sm text-ink-soft">
            {(story.associations as unknown as { name: string }).name} · made with {render!.method === "canva" ? "Canva" : "FFmpeg (not a Canva export)"} · selection {rep.planner?.planner === "rule-based" ? "made without AI" : `by ${rep.planner?.model ?? "AI"}`}
          </p>
          {story.illustrative && <p className="mt-2 inline-block rounded bg-ochre-soft px-2 py-0.5 text-xs">Illustrative demonstration</p>}
          {error && <p role="alert" data-testid="page-error" className="mt-3 rounded bg-alert-soft p-3 text-sm text-alert">{error}</p>}
        </div>

        <section className={box}>
          <ReviewPlayer films={films} poster={files["thumbnail.png"] ? urls[files["thumbnail.png"]] : undefined} action={addNote} hidden={{ storyId: id, renderId: render!.id }} />
          {rep.planner && (
            <div className="mt-4 text-sm">
              <p><span className="text-ink-soft">Central question:</span> {rep.planner.centralQuestion}</p>
              <p><span className="text-ink-soft">Angle:</span> {rep.planner.angle}</p>
              {rep.planner.editorNotes.length > 0 && <ul className="mt-2 list-disc pl-5 text-ink-soft">{rep.planner.editorNotes.map((n) => <li key={n}>{n}</li>)}</ul>}
            </div>
          )}
        </section>

        <section className={box} aria-labelledby="facts">
          <h2 id="facts" className="font-serif text-xl">Facts to check</h2>
          {!facts?.length && <p className="mt-2 text-sm text-ink-soft">No figures in this cut contradict the brief or go beyond it.</p>}
          <ul className="mt-3 space-y-4">
            {(facts ?? []).map((f) => (
              <li key={f.id} className={`rounded border p-3 text-sm ${f.resolved_at ? "border-line" : f.kind === "contradiction" ? "border-alert" : "border-ochre"}`}>
                <p className="font-medium">{f.kind === "contradiction" ? "Contradicts the brief" : "Not in the brief"} {f.at_sec != null && <span className="font-mono text-xs font-normal text-ink-soft">{fmtTime(Number(f.at_sec))} into the interview recording</span>}</p>
                <p className="mt-1">{f.message}</p>
                <p className="mt-1 text-ink-soft">Said: “…{f.quote}…”</p>
                {f.brief_statement && <p className="text-ink-soft">Brief: “{f.brief_statement}”</p>}
                {f.resolved_at ? (
                  <p className="mt-2 text-ok">✓ Confirmed: {f.resolution}</p>
                ) : (
                  <form action={resolveFact} className="mt-2 flex gap-2">
                    <input type="hidden" name="storyId" value={id} />
                    <input type="hidden" name="itemId" value={f.id} />
                    <input name="resolution" required minLength={10} placeholder="How was this checked? e.g. 'Speaker confirmed 20% by email'" className="flex-1 rounded border border-line px-2 py-1" />
                    <button className="rounded border border-ink px-2 py-1">Confirm</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className={box} aria-labelledby="canva" data-testid="canva-section">
          <h2 id="canva" className="font-serif text-xl">Social cards</h2>
          {!canva ? (
            <p className="mt-2 text-sm text-ink-soft">Being prepared after the first cut.</p>
          ) : (
            <div className="mt-2 space-y-3 text-sm">
              <p data-testid="canva-status"><span className={canva.status === "ready" ? "text-ok" : canva.status === "needs-visual-review" ? "" : "text-alert"}>{CANVA_STATUS[canva.status] ?? canva.status}</span>{canva.reused_from && <span className="text-ink-soft"> (unchanged since the last version, so not remade)</span>}</p>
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
              {canva.edit_url && <p><a href={canva.edit_url} target="_blank" rel="noreferrer" className="underline">Open the editable design in Canva</a> <span className="text-ink-soft">(a new design for this version; the association's template is not changed)</span></p>}
              {actor.recapEditor && (
                <div className="flex flex-wrap gap-2">
                  {canva.status === "needs-visual-review" && (
                    <form action={confirmCanva}>
                      <input type="hidden" name="storyId" value={id} />
                      <input type="hidden" name="outputId" value={canva.id} />
                      <button className="rounded bg-ink px-3 py-1.5 text-white">I have checked the cards: text, crops and quote are right</button>
                    </form>
                  )}
                  <form action={remakeCanva}>
                    <input type="hidden" name="storyId" value={id} />
                    <input type="hidden" name="renderId" value={render!.id} />
                    <button className="rounded border border-ink px-3 py-1.5">Make the cards again</button>
                  </form>
                </div>
              )}
              {actor.recapEditor && (speakers ?? []).length > 0 && (
                <details className="rounded border border-line p-3" open={(speakers ?? []).some((m) => !m.speaker_name || m.speaker_name === "Speaker")}>
                  <summary className="cursor-pointer">Speaker names for the quote card</summary>
                  <p className="mt-2 text-ink-soft">Use the name and role the speaker agreed to. Without a name, the quote card is left out.</p>
                  {(speakers ?? []).map((m) => (
                    <form key={m.id} action={saveSpeaker} className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                      <input type="hidden" name="storyId" value={id} />
                      <input type="hidden" name="renderId" value={render!.id} />
                      <input type="hidden" name="mediaId" value={m.id} />
                      <input name="name" required maxLength={40} defaultValue={m.speaker_name && m.speaker_name !== "Speaker" ? m.speaker_name : ""} placeholder={`Name (${m.original_name})`} aria-label={`Speaker name for ${m.original_name}`} className="rounded border border-line px-2 py-1" />
                      <input name="role" maxLength={65} defaultValue={m.speaker_role ?? ""} placeholder="Role and organisation" aria-label={`Speaker role for ${m.original_name}`} className="rounded border border-line px-2 py-1" />
                      <button className="rounded border border-ink px-3 py-1.5">Save</button>
                    </form>
                  ))}
                </details>
              )}
              {actor.recapEditor && (
                <details className="rounded border border-line p-3">
                  <summary className="cursor-pointer">Add a confirmed figure for the impact card</summary>
                  <p className="mt-2 text-ink-soft">Only a figure someone has checked, with its source and period. Leave this empty and the impact card is left out.</p>
                  <form action={saveImpact} className="mt-2 grid gap-2 sm:grid-cols-2">
                    <input type="hidden" name="storyId" value={id} />
                    <input type="hidden" name="renderId" value={render!.id} />
                    <input name="heading" maxLength={30} placeholder="Heading, e.g. Verified outcome" className="rounded border border-line px-2 py-1" />
                    <input name="value" required maxLength={8} placeholder="Figure, e.g. 40%" className="rounded border border-line px-2 py-1" />
                    <input name="description" required maxLength={26} placeholder="What it measures" className="rounded border border-line px-2 py-1" />
                    <input name="sourcePeriod" required maxLength={60} placeholder="Source and period" className="rounded border border-line px-2 py-1" />
                    <button className="rounded border border-ink px-3 py-1.5 sm:col-span-2">Save and remake the cards</button>
                  </form>
                </details>
              )}
            </div>
          )}
        </section>

        <section className={box} aria-labelledby="notes">
          <h2 id="notes" className="font-serif text-xl">Review notes</h2>
          {!notes?.length && <p className="mt-2 text-sm text-ink-soft">No notes yet.</p>}
          <ul className="mt-3 divide-y divide-line text-sm">
            {(notes ?? []).map((n) => (
              <li key={n.id} className="flex items-start gap-3 py-2">
                <span className="w-12 shrink-0">{n.at_sec != null ? <SeekButton at={Number(n.at_sec)}>{fmtTime(Number(n.at_sec))}</SeekButton> : <span className="text-xs text-ink-soft">general</span>}</span>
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

      <aside className="space-y-4">
        <section className={box}>
          <h2 className="font-medium">Approvals</h2>
          <ol className="mt-3 space-y-2 text-sm">
            {STAGES.map((s) => (
              <li key={s} className="flex justify-between">
                <span>{STAGE_LABEL[s]}</span>
                <span className={state.decisions[s] === "approved" ? "text-ok" : state.decisions[s] ? "text-alert" : "text-ink-soft"}>{state.decisions[s] === "approved" ? "Approved" : state.decisions[s] ? "Changes requested" : "Waiting"}</span>
              </li>
            ))}
          </ol>
          {nextStage && nextStage !== "featured-org" && (
            <form action={decide} className="mt-4 space-y-2">
              <input type="hidden" name="storyId" value={id} />
              <input type="hidden" name="renderId" value={render!.id} />
              <input type="hidden" name="stage" value={nextStage} />
              <textarea name="note" rows={2} placeholder="Note (required when asking for changes)" className="w-full rounded border border-line px-2 py-1 text-sm" />
              <div className="flex gap-2">
                <button name="decision" value="approved" className="rounded bg-ink px-3 py-1.5 text-sm text-white">Approve ({STAGE_LABEL[nextStage]})</button>
                <button name="decision" value="changes-requested" className="rounded border border-ink px-3 py-1.5 text-sm">Request changes</button>
              </div>
              {nextStage === "editorial" && (state.openVerification > 0 || state.openComments > 0) && (
                <p className="text-xs text-alert">Resolve {state.openVerification} fact check(s) and {state.openComments} note(s) first.</p>
              )}
            </form>
          )}
          {nextStage === "featured-org" && actor.recapEditor && (
            <form action={createReviewLink} className="mt-4 space-y-2">
              <input type="hidden" name="storyId" value={id} />
              <input type="hidden" name="renderId" value={render!.id} />
              <p className="text-sm">Ask the organisation featured in the story to approve (no account needed).</p>
              <input name="organisation" required placeholder="Organisation name" className="w-full rounded border border-line px-2 py-1 text-sm" />
              <button className="rounded border border-ink px-3 py-1.5 text-sm">Create review link</button>
            </form>
          )}
          {reviewLink && (
            <div className="mt-3 rounded bg-ok-soft p-3 text-sm">
              <p className="font-medium">Copy this link now. It is shown only once and expires in 14 days.</p>
              <input readOnly value={`${env.appUrl}/r/${reviewLink}`} className="mt-2 w-full rounded border border-line bg-card px-2 py-1 font-mono text-xs" />
            </div>
          )}
          <ul className="mt-4 space-y-1 text-xs text-ink-soft">
            {(decisions ?? []).map((d, i) => (
              <li key={i}>{new Date(d.created_at).toLocaleString("en-AU")}: {STAGE_LABEL[d.stage as Stage]} {d.decision === "approved" ? "approved" : "asked for changes"} ({d.decided_by_label}){d.note ? `: ${d.note}` : ""}</li>
            ))}
          </ul>
        </section>
        <section className={box}>
          <h2 className="font-medium">Publication package</h2>
          {pkgUrl ? (
            <p className="mt-2 text-sm"><a href={pkgUrl} className="underline">Download the package</a> (films, subtitles, thumbnail, checked social cards, story sheet with verbatim quotes, approval record). Nothing is posted automatically.</p>
          ) : (
            <p className="mt-2 text-sm text-ink-soft">Built automatically once all three approvals are in.</p>
          )}
        </section>
      </aside>
    </main>
  );
}
