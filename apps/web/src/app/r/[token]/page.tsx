import type { Metadata } from "next";
import { store } from "@/lib/storage";
import { redirect } from "next/navigation";
import { loadReviewState, recordDecision } from "@studio/core";
import { ReviewPlayer } from "@/components/review-player";
import { fmtTime, parseTime, resolveReviewLink, signed } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Review a film", referrer: "no-referrer", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Review page for the organisation featured in a story. The link is scoped to one
 * film version, expires, and can be revoked. No account is needed.
 */
async function addNote(form: FormData) {
  "use server";
  const token = String(form.get("token"));
  const ctx = await resolveReviewLink(token);
  if (!ctx) redirect(`/r/${token}`);
  const body = String(form.get("body") ?? "").trim().slice(0, 2000);
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  if (body) await adminClient().from("review_comments").insert({ story_id: ctx.storyId, render_id: ctx.renderId, at_sec: parseTime(form.get("at")), body, author_label: `${name || "Reviewer"} (${ctx.organisation})` });
  redirect(`/r/${token}?noted=1`);
}

async function decide(form: FormData) {
  "use server";
  const token = String(form.get("token"));
  const ctx = await resolveReviewLink(token);
  if (!ctx) redirect(`/r/${token}`);
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  if (!name) redirect(`/r/${token}?error=${encodeURIComponent("Please add your name.")}`);
  const r = await recordDecision(adminClient(), {
    storyId: ctx.storyId,
    renderId: ctx.renderId,
    stage: "featured-org",
    decision: form.get("decision") === "approved" ? "approved" : "changes-requested",
    note: String(form.get("note") ?? "").trim() || undefined,
    actor: { label: `${name} (${ctx.organisation})`, recapEditor: false, reviewerFor: [], featuredOrgLinkFor: ctx.renderId },
  });
  redirect(`/r/${token}${r.ok ? "?done=1" : `?error=${encodeURIComponent(r.reason)}`}`);
}

export default async function FeaturedReview({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string; done?: string; noted?: string }> }) {
  const { token } = await params;
  const q = await searchParams;
  const ctx = await resolveReviewLink(token);
  if (!ctx) {
    return (
      <main className="mx-auto max-w-lg px-5 py-16">
        <h1 className="text-2xl font-bold tracking-tight">This review link is no longer active</h1>
        <p className="mt-3 text-ink-soft">It may have expired or been replaced. Please ask the person who sent it for a new link.</p>
      </main>
    );
  }
  const sb = adminClient();
  const { data: story } = await sb.from("stories").select("title, illustrative, associations(name)").eq("id", ctx.storyId).single();
  const { data: render } = await sb.from("renders").select("id, version, report").eq("id", ctx.renderId).single();
  const state = await loadReviewState(sb, ctx.storyId, ctx.renderId);
  const files = (render!.report as { files: Record<string, string> }).files;
  const urls = await signed(Object.values(files));
  const films = Object.entries(files).filter(([k]) => k.endsWith(".mp4")).sort(([a], [b]) => Number(b.startsWith("landscape")) - Number(a.startsWith("landscape"))).map(([k, p]) => ({ label: k.replace(".mp4", ""), url: urls[p]! }));
  const edlFile = await store().get(files["edl.json"]!).catch(() => null);
  const lines = edlFile ? (JSON.parse(new TextDecoder().decode(edlFile)) as { tracks: { dialogue: Array<{ transcript: string; timelineStart: number }> } }).tracks.dialogue : [];
  const decided = state.decisions["featured-org"];
  const superseded = state.latestRenderId !== ctx.renderId;

  return (
    <main className="mx-auto max-w-2xl px-5 py-8">
      <p className="font-mono text-xs uppercase tracking-[0.12em] text-ink-soft">{(story!.associations as unknown as { name: string }).name} · for {ctx.organisation}</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">Are you happy with how you appear?</h1>
      <p className="mt-1 text-lg font-semibold">{story!.title}</p>
      {story!.illustrative && <p className="mt-2 inline-block rounded bg-ochre-soft px-2 py-0.5 text-xs">Illustrative demonstration</p>}
      <p className="mt-3 text-sm">Please watch the film and check that what is said about {ctx.organisation} is accurate. You can leave notes at any moment in the film.</p>
      {q.error && <p role="alert" data-testid="page-error" className="mt-3 rounded bg-alert-soft p-3 text-sm text-alert">{q.error}</p>}
      {superseded && <p className="mt-3 rounded bg-ochre-soft p-3 text-sm">A newer version of this film exists. Your coordinator will send a new link.</p>}
      <div className="mt-5">
        <ReviewPlayer films={films} action={addNote} hidden={{ token }} />
        {q.noted && <p className="mt-2 text-sm text-ok">Note saved. Thank you.</p>}
      </div>
      <section className="mt-6 border-t border-line py-5">
        <h2 className="text-xs font-semibold uppercase tracking-[0.12em]">What is said in the film</h2>
        <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
          {lines.map((e, i) => <li key={i} className="grid grid-cols-[4rem_1fr] gap-2 py-2"><span className="font-mono text-xs text-ink-soft">{fmtTime(e.timelineStart)}</span> <span>“{e.transcript}”</span></li>)}
        </ul>
      </section>
      <section className="mt-6 border-t border-line py-5">
        {decided || q.done ? (
          <p className="text-sm">{decided === "approved" ? "You approved this film. Thank you." : "Thank you. Your requested changes have been sent to the team."}</p>
        ) : (
          <form action={decide} className="space-y-3">
            <input type="hidden" name="token" value={token} />
            <label className="block text-sm">Your name <input name="name" required maxLength={120} className="mt-1 w-full rounded border border-line px-2 py-1" /></label>
            <label className="block text-sm">Comments (needed if you ask for changes) <textarea name="note" rows={3} className="mt-1 w-full rounded border border-line px-2 py-1" /></label>
            <div className="grid gap-2">
              <button name="decision" value="approved" disabled={superseded} className="w-full rounded-full bg-green-500 px-5 py-3.5 text-base font-semibold text-ink hover:bg-green-600 disabled:opacity-40">Approve my part</button>
              <button name="decision" value="changes-requested" disabled={superseded} className="w-full rounded-full border-2 border-ink px-5 py-3 text-base font-semibold disabled:opacity-40">Ask for a change</button>
            </div>
            <p className="text-xs text-ink-soft">Approving says what is said about {ctx.organisation} is accurate. Nothing is published until everyone has signed off.</p>
          </form>
        )}
      </section>
    </main>
  );
}
