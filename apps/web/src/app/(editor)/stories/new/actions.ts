"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { findOrganisation, knownFactsFor, StoryRequestSchema } from "@studio/core";
import { briefGenerator } from "@/lib/briefgen";
import { actorFor } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";

const Flow = z.object({
  idempotencyKey: z.string().regex(/^[0-9a-f-]{36}$/),
  organisation: z.string().min(1),
  products: z.array(z.string()).min(1).max(6),
  capture: z.enum(["guided-phone", "film-crew"]),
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
 * The organisation-first flow: organisation, products, filming method, answers.
 * The organisation's public profile fills the known facts and the product shots,
 * so the brief starts from what is already known instead of a blank form.
 */
export async function createFromFlow(form: FormData) {
  const { sb, user } = await requireUser();
  const actor = await actorFor(user);
  if (!actor.recapEditor) redirect("/stories/new?error=" + encodeURIComponent("Only a RECAP editor can start a story."));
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
  const products = org.products.filter((p) => f.products.includes(p.id));
  if (!products.length) redirect("/stories/new?error=" + encodeURIComponent("Pick at least one product."));

  const existing = async () => (await sb.from("stories").select("id").eq("created_by", user.id).eq("idempotency_key", f.idempotencyKey).maybeSingle()).data;
  const before = await existing();
  if (before) redirect(`/stories/${before.id}`);

  // The organisation becomes a workspace on first use. Real organisations are always illustrative
  // here: none has reviewed or endorsed this concept, and no brand profile is created for them.
  const admin = adminClient();
  let { data: assoc } = await admin.from("associations").select("id, name, production_notes, default_currency").eq("slug", org.key).maybeSingle();
  if (!assoc) {
    const made = await admin.from("associations").insert({ slug: org.key, name: org.name, country: org.country, website: org.website.replace(/^https?:\/\//, ""), illustrative: true }).select("id, name, production_notes, default_currency").single();
    assoc = made.data ?? (await admin.from("associations").select("id, name, production_notes, default_currency").eq("slug", org.key).single()).data;
  }
  if (!assoc) redirect("/stories/new?error=" + encodeURIComponent("Couldn't set up the organisation. Try again."));

  const a = f.answers;
  const what = a.place ? `${a.story.replace(/[.\s]+$/, "")}. Filming at ${a.place.replace(/[.\s]+$/, "")}.` : a.story;
  const parsed = StoryRequestSchema.safeParse({
    associationId: assoc.id,
    associationName: assoc.name,
    format: "member-story",
    entryPoint: "recap-identified",
    captureMethod: f.capture,
    whatIsHappening: what,
    audience: a.audience,
    desiredOutcome: a.outcome,
    targetDate: a.due,
    knownFacts: knownFactsFor(org, f.products),
    interviewSubjects: a.speaker || undefined,
    sensitivities: a.sensitivities || undefined,
    associationNotes: assoc.production_notes ?? undefined,
    products: products.map((p) => ({ name: p.name, shots: p.shots })),
  });
  if (!parsed.success) redirect("/stories/new?error=" + encodeURIComponent("Some answers are too short or too long. Check them and try again."));
  const req = parsed.data;
  const title = `${org.name}: ${products.map((p) => p.name).join(" and ")}`.slice(0, 120);
  const { data: story, error } = await sb
    .from("stories")
    .insert({ association_id: assoc.id, title, format: req.format, entry_point: req.entryPoint, capture_method: req.captureMethod, request: req, due_date: req.targetDate, priority: "supporting", illustrative: true, created_by: user.id, idempotency_key: f.idempotencyKey, currency: assoc.default_currency, next_action: "Review and approve the brief" })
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
