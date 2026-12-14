import { resolveLink } from "@/lib/contributor";
import { loadAssignment } from "@/lib/assignment";
import { fail, json } from "@/lib/http";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const ctx = await resolveLink((await params).token);
  if (!ctx) return fail("This link has expired or is no longer active.", 404);
  const a = await loadAssignment(ctx);
  return json({ media: a.media, links: a.links, readiness: { technicallyComplete: a.readiness.technicallyComplete, missing: a.readiness.missingEssential.map((r) => r.whatToFilm), pendingChecks: a.readiness.pendingChecks }, submittedAt: a.link.submittedAt, lastJob: a.lastJob ? { status: a.lastJob.status } : null });
}
