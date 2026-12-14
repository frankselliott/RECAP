import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/components/submit-button";
import { FORMATS } from "@studio/engine";
import { StoryRequestSchema } from "@studio/core";
import { briefGenerator } from "@/lib/briefgen";
import { requireUser } from "@/lib/supabase/server";

async function createStory(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const assocId = String(form.get("associationId"));
  // A repeat submit (double click, back and resubmit) opens the story the first submit made.
  const key = String(form.get("idempotencyKey") ?? "");
  const idempotencyKey = /^[0-9a-f-]{36}$/.test(key) ? key : null;
  const existing = async () => (idempotencyKey ? (await sb.from("stories").select("id").eq("created_by", user.id).eq("idempotency_key", idempotencyKey).maybeSingle()).data : null);
  const before = await existing();
  if (before) redirect(`/stories/${before.id}`);
  // RLS: the person can only read associations they may work with.
  const { data: assoc } = await sb.from("associations").select("id, name, production_notes, illustrative, default_currency").eq("id", assocId).single();
  if (!assoc) redirect("/stories/new?error=association");
  const opt = (k: string) => (String(form.get(k) ?? "").trim() || undefined);
  const parsed = StoryRequestSchema.safeParse({
    associationId: assoc.id,
    associationName: assoc.name,
    format: form.get("format"),
    entryPoint: form.get("entryPoint"),
    captureMethod: form.get("captureMethod"),
    whatIsHappening: form.get("whatIsHappening"),
    audience: form.get("audience"),
    desiredOutcome: form.get("desiredOutcome"),
    targetDate: form.get("targetDate"),
    knownFacts: opt("knownFacts"),
    existingFootage: opt("existingFootage"),
    interviewSubjects: opt("interviewSubjects"),
    language: opt("language") ?? "en",
    sensitivities: opt("sensitivities"),
    associationNotes: assoc.production_notes ?? undefined,
  });
  if (!parsed.success) redirect("/stories/new?error=fields");
  const req = parsed.data;
  const title = String(form.get("title") || req.whatIsHappening.split(/[.!?]/)[0]).slice(0, 120);
  const { data: story, error } = await sb
    .from("stories")
    .insert({ association_id: assoc.id, title, format: req.format, entry_point: req.entryPoint, capture_method: req.captureMethod, request: req, due_date: req.targetDate, responsible: opt("responsible"), priority: form.get("priority") === "lead" ? "lead" : "supporting", illustrative: assoc.illustrative, created_by: user.id, idempotency_key: idempotencyKey, currency: assoc.default_currency, next_action: "Review and approve the brief" })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const dup = await existing();
    if (dup) redirect(`/stories/${dup.id}`);
  }
  if (error || !story) redirect("/stories/new?error=save");
  const { brief, generator, model } = await briefGenerator().generate(req);
  await sb.from("briefs").insert({ story_id: story.id, version: 1, content: brief, generator, model });
  redirect(`/stories/${story.id}`);
}

const field = "mt-1 w-full rounded border border-line bg-card px-3 py-2";

export default async function NewStory({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { sb } = await requireUser();
  const { error } = await searchParams;
  const { data: assocs } = await sb.from("associations").select("id, name").order("name");
  const formats = Object.values(FORMATS);
  return (
    <main className="max-w-2xl">
      <h1 className="font-serif text-3xl">New story</h1>
      <p className="mt-2 text-ink-soft">Five things are needed. Everything else is optional and makes the brief better.</p>
      {error && <p className="mt-4 rounded bg-alert-soft p-3 text-sm">Please check the required fields.</p>}
      <form action={createStory} className="mt-6 space-y-5">
        <input type="hidden" name="idempotencyKey" value={randomUUID()} />
        <label className="block text-sm font-medium">
          Association
          <select name="associationId" required className={field}>
            {(assocs ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          What is happening?
          <textarea name="whatIsHappening" required minLength={10} rows={3} className={field} />
        </label>
        <label className="block text-sm font-medium">
          Who needs to hear about it?
          <input name="audience" required className={field} />
        </label>
        <label className="block text-sm font-medium">
          What should happen as a result?
          <input name="desiredOutcome" required className={field} />
        </label>
        <label className="block text-sm font-medium">
          Target publication date
          <input name="targetDate" type="date" required className={field} />
        </label>

        <details className="rounded border border-line bg-card p-4">
          <summary className="cursor-pointer text-sm font-medium">Format, capture and optional details</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              Story format
              <select name="format" className={field} defaultValue="member-story">
                {formats.map((f) => (
                  <option key={f.id} value={f.id} disabled={!f.enabled}>
                    {f.name}
                    {f.enabled ? "" : " (coming later)"}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              How it started
              <select name="entryPoint" className={field} defaultValue="association-proposed">
                <option value="association-proposed">Association proposed it</option>
                <option value="recap-identified">RECAP identified it</option>
                <option value="existing-material">Existing footage or interview</option>
              </select>
            </label>
            <label className="block text-sm">
              How it will be filmed
              <select name="captureMethod" className={field} defaultValue="guided-phone">
                <option value="guided-phone">Phone or camera, guided</option>
                <option value="film-crew">Professional film crew</option>
                <option value="remote-interview">Remote interview (+ optional local footage)</option>
                <option value="existing-material">Existing or archive material</option>
              </select>
            </label>
            <label className="block text-sm">
              Lead or supporting
              <select name="priority" className={field} defaultValue="supporting">
                <option value="supporting">Supporting story</option>
                <option value="lead">Lead story</option>
              </select>
            </label>
            <label className="block text-sm">
              Working title
              <input name="title" className={field} />
            </label>
            <label className="block text-sm">
              Responsible person
              <input name="responsible" className={field} />
            </label>
            <label className="block text-sm sm:col-span-2">
              Known facts (with sources if possible)
              <textarea name="knownFacts" rows={2} className={field} />
            </label>
            <label className="block text-sm">
              Possible interview subjects
              <input name="interviewSubjects" className={field} />
            </label>
            <label className="block text-sm">
              Existing footage
              <input name="existingFootage" className={field} />
            </label>
            <label className="block text-sm">
              Language of the brief
              <select name="language" className={field} defaultValue="en">
                <option value="en">English</option>
                <option value="bn">Bangla</option>
              </select>
            </label>
            <label className="block text-sm sm:col-span-2">
              Sensitivities
              <textarea name="sensitivities" rows={2} className={field} />
            </label>
          </div>
        </details>
        <SubmitButton pending="Drafting the brief…" className="rounded bg-ink px-5 py-2.5 font-medium text-white disabled:opacity-60">Create story and draft the brief</SubmitButton>
        <p className="text-xs text-ink-soft">Drafting the brief can take up to half a minute.</p>
      </form>
    </main>
  );
}
