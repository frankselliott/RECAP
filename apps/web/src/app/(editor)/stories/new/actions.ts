"use server";
import { openDemoStoryCapReached } from "@/lib/open-demo";
import { redirect } from "next/navigation";
import { z } from "zod";
import { findOrganisation, knownFactsFor, OUTPUTS, STORY_IDEAS, StoryRequestSchema } from "@studio/core";
import { briefGenerator } from "@/lib/briefgen";
import { actorFor } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";

const Flow = z.object({
  idempotencyKey: z.string().regex(/^[0-9a-f-]{36}$/),
  role: z.enum(["recap", "member"]),
  headline: z.string().trim().min(3).max(120).optional(),
  organisation: z.string().min(1),
  outputs: z.array(z.enum(OUTPUTS)).min(1).max(4),
  voiceover: z.boolean().default(false),
  music: z.boolean().default(false),
  idea: z.string().min(1),
  products: z.array(z.string()).max(6),
  // Written-in things to feature that aren't in the organisation's profile.
  custom: z.array(z.string().trim().min(2).max(80)).max(3).default([]),
  interviewLanguage: z.string().regex(/^[a-z]{2,3}$/),
  storyLanguage: z.string().regex(/^[a-z]{2,3}$/).optional(),
  capture: z.enum(["guided-phone", "film-crew", "existing-material"]),
  answers: z.object({
    story: z.string().trim().min(10).max(2000),
    audience: z.string().trim().min(3).max(500),
    outcome: z.string().trim().min(3).max(500),
    speaker: z.string().trim().max(1000).optional(),
    place: z.string().trim().max(300).optional(),
    due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    sensitivities: z.string().trim().max(2000).optional(),
  }),
});

/**
 * The new-story flow: who you are acting as, organisation, outputs, a broad kind of story,
 * anything to feature, filming method and language, answers. The organisation's public
 * profile fills the known facts and suggested answers only after the story type is chosen.
 */
export async function createFromFlow(form: FormData) {
  const { sb, user } = await requireUser();
  const actor = await actorFor(user);
  if (!actor.recapEditor) redirect("/stories/new?error=" + encodeURIComponent("Only a RECAP editor can start a story."));
  if (await openDemoStoryCapReached()) redirect("/stories/new?error=" + encodeURIComponent("The open demo has made all the stories it allows today. Try again tomorrow, or look at the stories already in progress."));
  let payload: unknown;
  try {
    payload = JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    payload = null;
  }
  const flow = Flow.safeParse(payload);
  if (!flow.success) redirect("/stories/new?error=" + encodeURIComponent("Something is missing. Check the answers and try again."));
  const f = flow.data;
  const org = findOrganisation(f.organisation);
  if (!org) redirect("/stories/new?error=" + encodeURIComponent("That organisation isn't in Story Studio yet."));
  const listed = org.products.filter((p) => f.products.includes(p.id));
  // A written-in item gets generic shots that name it, so the brief still asks for it by name.
  const written = f.custom.map((name) => ({
    name,
    shots: [
      { shotType: "detail" as const, whatToFilm: `${name}: a close, steady shot that shows clearly what it is.`, why: `So viewers can see ${name} while the speaker talks about it.` },
      { shotType: "activity" as const, whatToFilm: `${name} in use, or people working with it.`, why: `Shows ${name} doing its job, not just sitting there.` },
    ],
  }));
  const products = [...listed, ...written].slice(0, 6);
  const idea = STORY_IDEAS.find((x) => x.id === f.idea);
  if (!idea) redirect("/stories/new?error=" + encodeURIComponent("Pick the kind of story."));
  const interviewLanguage = [org.language.code, "en"].includes(f.interviewLanguage) ? f.interviewLanguage : org.language.code;
  // The story is made in one of the organisation's own languages; anything else falls back to its first.
  const storyLanguage = org.storyLanguages.some((l) => l.code === f.storyLanguage) ? f.storyLanguage! : org.storyLanguages[0]!.code;

  const existing = async () => (await sb.from("stories").select("id").eq("created_by", user.id).eq("idempotency_key", f.idempotencyKey).maybeSingle()).data;
  const before = await existing();
  if (before) redirect(`/stories/${before.id}`);

  // The organisation becomes a workspace on first use. Real organisations are always illustrative
  // here: none has reviewed or endorsed this concept, and no brand profile is created for them.
  const admin = adminClient();
  let { data: assoc } = await admin.from("associations").select("id, name, production_notes, default_currency").eq("slug", org.key).maybeSingle();
  if (!assoc) {
    const made = await admin.from("associations").insert({ slug: org.key, name: org.name, country: org.country, website: org.website?.replace(/^https?:\/\//, "") ?? null, illustrative: true }).select("id, name, production_notes, default_currency").single();
    assoc = made.data ?? (await admin.from("associations").select("id, name, production_notes, default_currency").eq("slug", org.key).single()).data;
  }
  if (!assoc) redirect("/stories/new?error=" + encodeURIComponent("Couldn't set up the organisation. Try again."));

  const a = f.answers;
  const what = a.place ? `${a.story.replace(/[.\s]+$/, "")}. Filming at ${a.place.replace(/[.\s]+$/, "")}.` : a.story;
  const parsed = StoryRequestSchema.safeParse({
    associationId: assoc.id,
    associationName: assoc.name,
    format: "member-story",
    // Acting as a member is a demonstration of the member's side: the story is recorded as
    // member-proposed, and a RECAP editor still approves the brief before anyone films.
    entryPoint: f.role === "member" ? "association-proposed" : "recap-identified",
    captureMethod: f.capture,
    whatIsHappening: what,
    audience: a.audience,
    desiredOutcome: a.outcome,
    targetDate: a.due,
    knownFacts: knownFactsFor(org, f.products),
    interviewSubjects: a.speaker || undefined,
    sensitivities: a.sensitivities || undefined,
    associationNotes: assoc.production_notes ?? undefined,
    ...(products.length ? { products: products.map((p) => ({ name: p.name, shots: p.shots })) } : {}),
    outputs: f.outputs,
    ...(f.outputs.includes("video") && f.voiceover ? { voiceover: true } : {}),
    ...(f.outputs.includes("video") && f.music ? { music: true } : {}),
    storyIdea: idea.name,
    interviewLanguage,
    storyLanguage,
  });
  if (!parsed.success) redirect("/stories/new?error=" + encodeURIComponent("Some answers are too short or too long. Check them and try again."));
  const req = parsed.data;
  const title = f.headline ?? `${org.name}: ${idea.name.replace(/^An? /, "")}${products.length ? `, ${products.map((p) => p.name).join(" and ")}` : ""}`.replace(/: (\w)/, (_, c: string) => `: ${c.toUpperCase()}`).slice(0, 120);
  const { data: story, error } = await sb
    .from("stories")
    .insert({ association_id: assoc.id, title, format: req.format, entry_point: req.entryPoint, capture_method: req.captureMethod, request: req, due_date: req.targetDate, priority: "supporting", illustrative: true, created_by: user.id, idempotency_key: f.idempotencyKey, currency: assoc.default_currency, next_action: f.capture === "existing-material" ? "Check the brief, then upload your footage" : "Review and approve the brief" })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const dup = await existing();
    if (dup) redirect(`/stories/${dup.id}`);
  }
  if (error || !story) redirect("/stories/new?error=" + encodeURIComponent("Couldn't save the story. Try again."));
  const { brief, generator, model } = await briefGenerator().generate(req);
  await sb.from("briefs").insert({ story_id: story.id, version: 1, content: brief, generator, model });
  redirect(`/stories/${story.id}`);
}
