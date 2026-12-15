import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/components/submit-button";
import { FORMATS } from "@studio/engine";
import { StoryRequestSchema } from "@studio/core";
import { briefGenerator } from "@/lib/briefgen";
import { requireUser } from "@/lib/supabase/server";
import { openDemoStoryCapReached } from "@/lib/open-demo";

async function createStory(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  if (await openDemoStoryCapReached()) redirect("/stories/new/blank?error=" + encodeURIComponent("The open demo has made all the stories it allows today."));
  const assocId = String(form.get("associationId"));
  // A repeat submit (double click, back and resubmit) opens the story the first submit made.
  const key = String(form.get("idempotencyKey") ?? "");
  const idempotencyKey = /^[0-9a-f-]{36}$/.test(key) ? key : null;
  const existing = async () => (idempotencyKey ? (await sb.from("stories").select("id").eq("created_by", user.id).eq("idempotency_key", idempotencyKey).maybeSingle()).data : null);
  const before = await existing();
  if (before) redirect(`/stories/${before.id}`);
  // RLS: the person can only read associations they may work with.
  const { data: assoc } = await sb.from("associations").select("id, name, production_notes, illustrative, default_currency").eq("id", assocId).single();
  if (!assoc) redirect("/stories/new/blank?error=association");
  const opt = (k: string) => (String(form.get(k) ?? "").trim() || undefined);
  const parsed = StoryRequestSchema.safeParse({
    associationId: assoc.id,
    associationName: assoc.name,
    format: form.get("format"),
    // Inferred rather than asked: starting from existing footage is the only case that changes the brief.
    entryPoint: form.get("captureMethod") === "existing-material" ? "existing-material" : "association-proposed",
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
  if (!parsed.success) redirect("/stories/new/blank?error=fields");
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
  if (error || !story) redirect("/stories/new/blank?error=save");
  const { brief, generator, model } = await briefGenerator().generate(req);
  await sb.from("briefs").insert({ story_id: story.id, version: 1, content: brief, generator, model });
  redirect(`/stories/${story.id}`);
}

const field = "mt-1 w-full rounded border border-line bg-card px-3 py-2";

const svg = (body: string) => `<svg viewBox="0 0 64 48" width="64" height="48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const CAPTURE = [
  { id: "guided-phone", label: "On a phone", hint: "A member films, guided step by step", icon: svg('<rect x="22" y="4" width="20" height="40" rx="4"/><circle cx="32" cy="38" r="2"/>') },
  { id: "film-crew", label: "Film crew", hint: "A professional crew films it", icon: svg('<rect x="6" y="14" width="36" height="24" rx="3"/><path d="M42 22l14-8v24l-14-8z"/><circle cx="16" cy="8" r="5"/><circle cx="30" cy="8" r="5"/>') },
  { id: "remote-interview", label: "Video call", hint: "Interview over a call, plus local shots", icon: svg('<rect x="6" y="6" width="52" height="30" rx="3"/><path d="M22 44h20M32 36v8"/><circle cx="32" cy="18" r="5"/><path d="M24 30c2-4 14-4 16 0"/>') },
  { id: "existing-material", label: "Existing footage", hint: "Footage or an interview that already exists", icon: svg('<rect x="8" y="10" width="40" height="30" rx="3"/><path d="M16 4h40v30"/><path d="M24 20l10 6-10 6z"/>') },
];

export default async function NewStory({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { sb } = await requireUser();
  const { error } = await searchParams;
  const { data: assocs } = await sb.from("associations").select("id, name").order("name");
  const formats = Object.values(FORMATS);
  return (
    <main className="max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">New story from scratch</h1>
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

        <fieldset>
          <legend className="text-sm font-medium">How will it be filmed?</legend>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {CAPTURE.map((c, i) => (
              <label key={c.id} className="cursor-pointer border-t border-line py-3 text-sm has-[:checked]:border-ink has-[:checked]:ring-2 has-[:checked]:ring-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
                <input type="radio" name="captureMethod" value={c.id} defaultChecked={i === 0} className="sr-only" />
                <span aria-hidden className="block h-12 text-ink" dangerouslySetInnerHTML={{ __html: c.icon }} />
                <span className="mt-2 block font-medium">{c.label}</span>
                <span className="block text-xs text-ink-soft">{c.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-sm font-medium">What kind of story?</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {formats.filter((f) => f.enabled).map((f, i) => (
              <label key={f.id} className="cursor-pointer rounded-full border border-line bg-card px-3 py-1.5 text-sm has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
                <input type="radio" name="format" value={f.id} defaultChecked={i === 0} className="sr-only" />
                {f.name}
              </label>
            ))}
          </div>
        </fieldset>

        <details className="rounded border border-line bg-card p-4">
          <summary className="cursor-pointer text-sm font-medium">Optional details</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
        <SubmitButton pending="Drafting the brief…" className="rounded-full bg-night-900 px-5 py-2.5 font-medium text-white disabled:opacity-60">Create story and draft the brief</SubmitButton>
        <p className="text-xs text-ink-soft">Drafting the brief can take up to half a minute.</p>
      </form>
    </main>
  );
}
