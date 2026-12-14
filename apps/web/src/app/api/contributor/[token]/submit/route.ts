import { z } from "zod";
import { resolveLink } from "@/lib/contributor";
import { fail, json } from "@/lib/http";
import { assessReadiness, enqueueFirstCut } from "@studio/core";
import { adminClient } from "@/lib/supabase/admin";

const Body = z.object({ consent: z.literal(true) });

/**
 * "I've finished". Records processing consent, then starts ONE first cut for
 * this exact set of material if every essential shot is covered. If not, says
 * exactly what is missing. Re-submitting the same material does nothing new.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const ctx = await resolveLink((await params).token);
  if (!ctx) return fail("This link has expired or is no longer active.", 404);
  if (!Body.safeParse(await req.json().catch(() => ({}))).success) return fail("Please confirm that the footage can be processed for this story.");
  const sb = adminClient();
  const now = new Date().toISOString();
  // One consent box covers the people filmed and the organisation featured, so the featured
  // organisation's agreement is recorded here at filming rather than as a later sign-off.
  await sb.from("contributor_links").update({ processing_consent_at: ctx.consentAt ?? now, featured_consent_at: now, submitted_at: now, submission_version: ctx.submissionVersion + 1 }).eq("id", ctx.linkId);
  const r = await assessReadiness(sb, ctx.storyId);
  if (!r.technicallyComplete) {
    const missing = r.missingEssential.map((m) => m.whatToFilm);
    await sb.from("stories").update({ status: "needs-material", next_action: `Missing: ${missing.join("; ")}`, updated_at: now }).eq("id", ctx.storyId);
    return json({ started: false, missing }, 200);
  }
  const started = await enqueueFirstCut(sb, ctx.storyId, r.mediaVersion);
  return json({ started, alreadyRunning: !started, pendingChecks: r.pendingChecks });
}
